import { createGameServer } from './game-assets.js'
import { json, mime, publicResponses, wantsGzip } from './responses.js'
import { createConnections } from './connections.js'
import { gzip, gzipSync } from 'node:zlib'
import { hash, uid } from './security.js'
import { advance } from './operations.js'
import { publisherRequest } from './sync.js'
import { createLogger } from './logger.js'
import { querySignedLogs, ingestClientLog, activeInfoGames, parseEd25519PublicKey } from './logs.js'
import { sendResource } from '../sdk/resource-pack.mjs'
import { createServer } from 'node:http'
import { readFileSync, existsSync, realpathSync, statSync } from 'node:fs'
import { stat, readFile, realpath } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { promisify } from 'node:util'
import { z, ZodError } from 'zod'
import { root, openStore } from './db.js'
import { api } from './schema.js'
import { signIn, ensure, Problem, principal, sessionKey, duration } from './security.js'
import { sweep } from './lobby.js'
import { generations } from './versions.js'
import { SWEEP_MS } from './rooms.js'
import { bundlePrefix, templates } from './catalog.js'
import { createRuntime } from './runtime.js'
import { feedbackInbox } from './feedback.js'
import { voiceRelay } from './voice.js'
import { scheduleBots } from './bots.js'

// Keep the shell and personal responses uncached. Only the exact public bytes
// named by a digest get long-lived caching, including after a game hot update.
function publicAssets(dir){
 let html=readFileSync(join(dir,'web/index.html'),'utf8')
 const files=new Map()
 for(const name of ['app.js','app.css','icons.svg']){
   const src=join(dir,'dist',name)
   if(!existsSync(src))continue
   const bytes=readFileSync(src)
   const path='/static/'+hash(bytes)+'/'+name
   html=html.replace('/'+name,path)
   files.set(path,{bytes,gzip:gzipSync(bytes),type:mime[name.split('.').pop()],src})
 }
 return {files,html,dir}
}

// The host atomically points its trusted link at a verified release. Health checks
// change the shell and the verified platform handlers together. No game code is loaded.
const compress = promisify(gzip)
const matchId = z.uuid()
function platformShell(link, db) {
  let current = publicAssets(link ? realpathSync(link) : root)
  const logic = generations(db, current, !!link)
  let loading
  const retired = new Map()
  async function refresh() {
    const dir = await realpath(link)
    if (dir === current.dir) return
    let html = await readFile(join(dir, 'web/index.html'), 'utf8')
    const files = new Map()
    for (const name of ['app.js', 'app.css', 'icons.svg']) {
      const src = join(dir, 'dist', name)
      const bytes = await readFile(src)
      const path = '/static/' + hash(bytes) + '/' + name
      html = html.replace('/' + name, path)
      files.set(path, { bytes, gzip: await compress(bytes), type: mime[name.split('.').pop()], src })
    }
    if (await realpath(link) !== dir) throw Error('Release moved during refresh')
    // Install synchronously after all asynchronous reads, before exposing the new HTML.
    logic.install({dir, html})
    // Keep only paths on disk for old tabs, not an extra bundle in memory per deploy.
    for (const [path, file] of current.files) if (!files.has(path)) retired.set(path, file.src)
    for (const path of files.keys()) retired.delete(path)
    current = { dir, html, files }
  }
  return {
    logic,
    get active() { return current },
    reload() {
      if (link) return loading ??= refresh().finally(() => { loading = undefined })
    },
    async old(path) {
      const src = retired.get(path)
      if (!src) return
      const bytes = await readFile(src)
      if (hash(bytes) !== path.split('/')[2]) throw Error('Retired asset digest mismatch')
      return { bytes, type: mime[path.split('.').pop()] }
    },
  }
}
// Start only the first row while the client is loading. Never preload game art on /play.
function lobbyDocument(db, html, onlineGames) {
  const hints = onlineGames(db, 3).map(({ id, cover }, index) => {
    if (!cover || !/^[a-z][a-z0-9-]{1,39}$/.test(id) || !/^[a-f0-9]{64}$/.test(cover)) return ''
    const media = index ? ' media="(min-width: 741px)"' : ''
    return '<link rel="preload" as="image" fetchpriority="low" href="/game-covers/' + id + '/' + cover + '.webp"' + media + '>'
  })
  // Start the authenticated, no-store read while the deferred app bundle downloads.
  const preload = '<link rel="preload" as="fetch" crossorigin="anonymous" href="/api/v1/state">'
  return html.replace('</head>', preload + hints.join('') + '</head>')
}
function asset(res, path) {
  const file = join(root, path)
  if (!existsSync(file)) return json(res, 404, { error: { code: 'NOT_FOUND', message: '资源不存在' } })
  res.writeHead(200, { 'Content-Type': mime[path.split('.').pop()] + '; charset=utf-8' })
  res.end(readFileSync(file))
}
async function readBody(req, limitBytes) {
  ensure(
    req.headers['content-type']?.split(';')[0] === 'application/json',
    'JSON_REQUIRED',
    '需要 JSON 请求',
    415,
  )
  const chunks = []
  let size = 0
  for await (const part of req) {
    size += part.length
    ensure(size <= limitBytes, 'TOO_LARGE', '请求体过大', 413)
    chunks.push(part)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    throw new Problem(400, 'BAD_JSON', 'JSON 格式错误')
  }
}
function fail(res, e, logger, ctx) {
  if (e instanceof ZodError) {
    ctx.code = 'INVALID'
    ctx.status = 400
    return json(res, 400, {
      error: { code: 'INVALID', message: '请检查输入格式', fields: e.issues.map((i) => i.path.join('.')) },
    })
  }
  if (e instanceof Problem) {
    ctx.code = e.code
    ctx.status = e.status
    return json(res, e.status, { error: { code: e.code, message: e.message } })
  }
  ctx.code = e.code ?? 'INTERNAL'
  ctx.status = 500
  const stack = e.stack
    ?.split('\n')
    .filter((s) => s.startsWith('    at '))
    .slice(0, 6)
  if (logger) {
    ctx.logged = true
    logger.error('http', 'internal_error', {
      scope: 'ops',
      op: ctx.op || undefined,
      code: ctx.code,
      status: 500,
      reqId: ctx.reqId,
      userId: ctx.user,
      msg: e.name + ': ' + (e.message || 'internal error'),
      meta: { name: e.name, stack },
    })
  } else {
    console.error(e.name, e.code ?? 'INTERNAL', stack?.slice(0, 4))
  }
  json(res, 500, { error: { code: 'INTERNAL', message: '服务暂时不可用' } })
}
export function platform({
  path,
  releaseLink,
  delivery = process.env.NAN_DELIVERY === '1',
  runtime,
  logger: injectedLogger,
  feedback,
  logs = {},
  voice = {
    daily: Number(process.env.NAN_VOICE_DAY_MIB ?? 100),
    monthly: Number(process.env.NAN_VOICE_MONTH_MIB ?? 1024),
    kbps: Number(process.env.NAN_VOICE_KBPS || 0),
    talkers: Number(process.env.NAN_VOICE_TALKERS || 3),
    rooms: Number(process.env.NAN_VOICE_ROOMS || 4),
  },
  port = 4310,
  gamePort = 4311,
  origin = 'http://127.0.0.1:' + port,
  gameOrigin = 'http://localhost:' + gamePort,
} = {}) {
  const reservation = releaseLink && join(dirname(releaseLink), '.switching')
  const sendPublic = publicResponses()
  const prefix = bundlePrefix(gameOrigin)
  const db = openStore(path)
  const shell = platformShell(releaseLink, db)
  const { logic } = shell
  const dbPath = path ?? process.env.NAN_DB ?? join(root, 'data/platform.sqlite')
  const logger = injectedLogger ?? createLogger({ source: 'site', dbPath, ...(logs.logger ?? {}) })
  const opsKeyPem =
    logs.opsKey !== undefined
      ? logs.opsKey
      : process.env.NAN_LOG_KEY
        ? readFileSync(process.env.NAN_LOG_KEY, 'utf8')
        : null
  const opsKey = opsKeyPem ? parseEd25519PublicKey(opsKeyPem) : null
  const gamePull = logs.gamePull !== undefined ? Boolean(logs.gamePull) : process.env.NAN_LOG_GAME_PULL === '1'
  const clientLogLevel =
    logs.clientLevel ?? (process.env.NAN_LOG_CLIENT_LEVEL === 'info' ? 'info' : 'warn')
  const seenLogNonces = new Map()
  const transact = createRuntime(db, { ...(runtime ?? {}), logger })
  const automaticKey=delivery && process.env.NAN_AUTOMATIC_KEY ? readFileSync(process.env.NAN_AUTOMATIC_KEY) : null
  const discovery = JSON.parse(readFileSync(join(root, 'docs/discovery.json'), 'utf8'))
  const url = new URL(origin),
    front = new URL(gameOrigin)
  if (
    url.origin !== origin ||
    front.origin !== gameOrigin ||
    url.hostname === front.hostname ||
    url.hostname.endsWith('.' + front.hostname)
  )
    throw Error('Separate canonical site and game hosts required')
  for (const u of [url, front])
    if (
      u.protocol !== 'https:' &&
      !(u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))
    )
      throw Error('HTTPS required')
  if (front.protocol === 'https:') db.run('INSERT OR REPLACE INTO release_site VALUES(1,?)', gameOrigin)
  const cookie = (value, ttl) =>
    'nan_session=' +
    value +
    '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
    ttl +
    (url.protocol === 'https:' ? '; Secure' : '')
  const audio = voiceRelay(db, voice, limit, logger)
  const inbox = feedback?.path ? feedbackInbox(db, feedback) : null
  let heicWorker
  let roomsChanged = false, lastCounts
  const counts = new Map()
  const logThrottle = new Map()
  function allowEventLog(key, maxPerMin = 1) {
    const now = Date.now()
    const item = logThrottle.get(key)
    if (!item || now >= item.until) {
      if (logThrottle.size >= 128) {
        for (const [k, v] of logThrottle) if (now >= v.until) logThrottle.delete(k)
        if (logThrottle.size >= 128) return false
      }
      logThrottle.set(key, { n: 1, until: now + 60000 })
      return true
    }
    if (item.n >= maxPerMin) return false
    item.n++
    return true
  }
  function limit(key, n) {
    const item = counts.get(key)
    const now = Date.now()
    if (!item || now >= item.until) counts.set(key, { n: 1, until: now + 60000, warned: false })
    else {
      if (++item.n > n) {
        if (!item.warned) {
          item.warned = true
          logger.warn('http', 'rate_limit', {
            scope: 'ops',
            code: 'RATE_LIMIT',
            status: 429,
            msg: '触发频率限制',
            meta: { bucket: key.split(':')[0], limit: n },
          })
        }
        ensure(false, 'RATE_LIMIT', '操作过于频繁，请稍后再试', 429)
      }
    }
  }
  const connections = createConnections({
    db, transact, limit, logger, logic, audio, origin, url, allowEventLog,
    onRoomChange() { roomsChanged = true },
  })
  const { batch, online } = connections
  const gameSite = { gameOrigin, bundlePrefix: prefix }
  function clientConfig() {
    return {
      ...gameSite,
      voice: audio.enabled,
      feedbackMotion: !!inbox && feedback.motion === true,
      logLevel: clientLogLevel,
      infoGames: activeInfoGames(db),
    }
  }

  async function route(req, res, ctx) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    ensure(req.headers.host === url.host, 'HOST', '请使用配置的大厅地址', 403)
    const pathname = new URL(req.url, origin).pathname
    ctx.path = pathname
    const playPath = /^\/play\/[a-f0-9-]{36}$/.test(pathname)
    const isPlay = playPath && matchId.safeParse(pathname.slice(6)).success
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; object-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; connect-src 'self' ${origin.replace(/^http/, 'ws')}; frame-src ${isPlay ? gameOrigin + ' ' + front.protocol + '//*.' + front.host + ' https:' : "'none'"}`,
    )
    if (isPlay && audio.enabled) {
      const key = sessionKey(req.headers.cookie)
      const user = principal(db, key)
      if (
        user &&
        db.one(
          'SELECT 1 FROM room_voice v JOIN participants p ON p.match=v.match JOIN members b ON b.room=v.room AND b.uid=p.uid AND b.seat=p.seat WHERE v.match=? AND p.uid=?',
          pathname.slice(6),
          user,
        )
      )
        res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()')
    }
    const portrait=/^\/avatars\/([0-9a-f-]{36})\.png$/.exec(pathname)
    if(portrait){
      ensure(req.method==='GET' && principal(db,sessionKey(req.headers.cookie)),'UNAUTHORIZED','请先登录',401)
      const image=db.one('SELECT png FROM portraits WHERE token=?',portrait[1])
      ensure(image,'NOT_FOUND','头像已更新',404)
      res.writeHead(200,{'Content-Type':'image/png','Cross-Origin-Resource-Policy':'same-origin','Cache-Control':'private, max-age=3600, immutable'})
      return res.end(image.png)
    }
    if (pathname === '/mic.js') return asset(res, 'web/mic.js')
    if (inbox && pathname === '/feedback-heic.js') {
      ensure(req.method === 'GET' && principal(db, sessionKey(req.headers.cookie)), 'UNAUTHORIZED', '请先登录', 401)
      const path = existsSync(join(root, 'server/feedback-heic.js')) ? 'server' : 'dist'
      heicWorker ??= readFile(join(root, path, 'feedback-heic.js'))
      const bytes = await heicWorker
      res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'wasm-unsafe-eval'")
      res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'private, max-age=86400' })
      return res.end(bytes)
    }
    if (pathname === '/voice.md') return asset(res, 'docs/voice.md')
    const assets = shell.active
    if (pathname === '/' || playPath) {
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
      const feedbackTag = inbox ? '<meta name="nan-feedback" content="1">' : ''
      // A non-UUID path has no match context. Serve the current static shell
      // that the host verifies byte for byte, including its feedback opt-in.
      if (playPath && !isPlay) return res.end(assets.html.replace('</head>', feedbackTag + '</head>'))
      const html = isPlay ? logic.page(pathname.slice(6)) : lobbyDocument(db, assets.html, logic.latest.onlineGames)
      // This no-store shell already knows the game host. On /play, include
      // the same public settings as /config.json so the iframe need not wait.
      const config = encodeURIComponent(JSON.stringify(isPlay ? clientConfig() : gameSite))
      return res.end(html.replace('</head>', '<meta name="nan-config" content="' + config + '">' + feedbackTag + '</head>'))
    }
    const file = assets.files.get(pathname) ?? (pathname.startsWith('/static/') && await shell.old(pathname))
    if(file){
      const compressed = file.gzip && wantsGzip(req)
      res.writeHead(200,{'Vary':'Accept-Encoding','Cache-Control':'public, max-age=31536000, immutable','Content-Type':file.type+'; charset=utf-8',...(compressed?{'Content-Encoding':'gzip'}:{})})
      return res.end(compressed?file.gzip:file.bytes)
    }
    if (['/app.js', '/app.css', '/icons.svg'].includes(pathname)) {
      const entry = [...assets.files].find(([path]) => path.endsWith(pathname))
      if (!entry) return res.writeHead(404).end()
      res.writeHead(200, { 'Content-Type': entry[1].type + '; charset=utf-8' })
      return res.end(entry[1].bytes)
    }
    const custom = /^\/game-covers\/([a-z][a-z0-9-]{1,39})\/([a-f0-9]{64})\.webp$/.exec(pathname)
    if (custom) {
      const [, id, key] = custom
      const found = db.one(
        'SELECT bytes FROM resource_objects WHERE game=? AND name=? AND EXISTS (SELECT 1 FROM release_checks WHERE game=? AND exposed IS NOT NULL AND cover=?)',
        id,
        key + '.webp',
        id,
        key,
      )
      if (!found || !db.resourceRoot) return res.writeHead(404).end()
      return sendResource(req, res, join(db.resourceRoot, id), key + '.webp', found.bytes)
    }
    const cover = /^\/covers\/([a-f0-9]{64}\.webp)$/.exec(pathname)
    if (cover) {
      const dir = join(root, 'dist/covers')
      const file = await stat(join(dir, cover[1])).catch(() => null)
      return sendResource(req, res, dir, cover[1], file?.size)
    }
    if (pathname === '/openapi.json') {
      const spec = JSON.parse(readFileSync(join(root, 'docs/openapi.json'), 'utf8'))
      for (const t of templates(db)) {
        spec.components.schemas['View_' + t.id] = t.view
        spec.components.schemas['Action_' + t.id] = t.action
      }
      return json(res, 200, spec)
    }
    if (
      [
        '/sdk/resources.js',
        '/sdk/resources.d.ts',
        '/sdk/resource-pack.mjs',
        '/sdk/cover.mjs',
        '/sdk/log.js',
        '/sdk/log.d.ts',
      ].includes(pathname)
    )
      return asset(res, pathname.slice(1))
    if (['/resources.md', '/resources.schema.json'].includes(pathname)) return asset(res, 'docs' + pathname)
    if (pathname === '/sdk/driver.d.ts') return asset(res, 'sdk/driver.d.ts')
    if (pathname === '/boundaries.md') return asset(res, 'docs/boundaries.md')
    if (pathname === '/release.schema.json') return asset(res, 'docs/release.schema.json')
    const contract = pathname.match(/^\/contracts\/([a-z][a-z0-9-]{1,39})\/(\d+\.\d+\.\d+)\.json$/)
    if (contract) {
      const row = db.one(
        'SELECT contract FROM engines JOIN release_checks USING(game,version) WHERE game=? AND version=? AND exposed IS NOT NULL',
        contract[1],
        contract[2],
      )
      ensure(row, 'RELEASE_UNAVAILABLE', '未安装该版本', 404)
      return json(res, 200, JSON.parse(row.contract))
    }
    if (pathname === '/game-updates.md') return asset(res, 'docs/game-updates.md')
    if (pathname === '/integration.md') return asset(res, 'docs/integration.md')
    if (pathname === '/sdk/client.js') return asset(res, 'sdk/client.js')
    if (pathname === '/sdk/client.d.ts') return asset(res, 'sdk/client.d.ts')
    if (pathname === '/game.schema.json') return asset(res, 'docs/game.schema.json')
    if (pathname === '/.well-known/nan-platform.json')
      return json(res, 200, {
        ...discovery,
        voice: { ...discovery.voice, enabled: audio.enabled },
        updates: { ...discovery.updates, enabled: delivery, automatic: Boolean(automaticKey) },
        logs: {
          ...discovery.logs,
          enabled: Boolean(opsKey || gamePull),
          gamePull,
        },
        drivers: templates(db).map(({ id, min, max }) => ({
          id,
          minPlayers: min,
          maxPlayers: max,
          action: '/openapi.json#/components/schemas/Action_' + id,
          view: '/openapi.json#/components/schemas/View_' + id,
        })),
      })
    if (pathname === '/health') {
      await shell.reload()
      const idle = db.one(`SELECT NOT EXISTS(SELECT 1 FROM rooms WHERE closed IS NULL)
        AND NOT EXISTS(SELECT 1 FROM matches WHERE ended IS NULL)
        AND NOT EXISTS(SELECT 1 FROM site_maintenance) AS ready`)
      return json(res, 200, {
        ok: true, api: 'v1', platformIdle: !!idle.ready, platformHot: !!releaseLink,
        platformLogic: logic.digest, platformCanRoll: logic.ready(), platformDraining: logic.draining,
      })
    }
    if (pathname === '/config.json') return json(res, 200, clientConfig())
    const op = pathname.startsWith('/api/v1/') ? pathname.slice(8) : ''
    ctx.op = op
    const spec = Object.hasOwn(api, op) ? api[op] : null
    ensure(spec, 'NOT_FOUND', '接口不存在', 404)
    ensure(req.method === spec.method, 'METHOD', '请求方法错误', 405)
    const key = sessionKey(req.headers.cookie)
    const ip = req.socket.remoteAddress
    const mutation = req.method === 'POST'
    if (mutation) ensure(req.headers.origin === origin, 'BAD_ORIGIN', '页面来源不匹配', 403)
    if (spec.access === 'publisher') {
      limit('publisher:' + ip, 60)
      ensure(delivery, 'SYNC_DISABLED', '本站未配置更新服务', 503)
      const input = spec.input.parse(await readBody(req, 1024))
      ctx.gameId = input.gameId
      return json(res, 200, spec.output.parse(publisherRequest(db, origin, input, Date.now(), automaticKey, logger)))
    }
    if (spec.access === 'signed') {
      limit('logs:' + ip, 60)
      ensure(opsKey || gamePull, 'LOGS_DISABLED', '本站未启用远程日志查询', 503)
      const input = spec.input.parse(await readBody(req, 4096))
      ctx.gameId = input.gameId
      return json(
        res,
        200,
        spec.output.parse(
          querySignedLogs(db, logger, origin, input, Date.now(), {
            opsKey,
            gamePull,
            seenNonces: seenLogNonces,
            onAuthenticated() {
              if (input.role === 'ops') limit('logs:ops', 120)
              else if (input.gameId) limit('logs:game:' + input.gameId, 30)
            },
          }),
        ),
      )
    }
    if (!['public', 'optional'].includes(spec.access))
      ensure(principal(db, key), 'UNAUTHORIZED', '请先登录', 401)
    limit('network:' + ip, 6000)
    if (['login', 'register'].includes(op)) limit('auth:' + ip, 30)
    if (op === 'feedback' || op === 'feedback/images') {
      const user = principal(db, key)
      ensure(user, 'UNAUTHORIZED', '请先登录', 401)
      ctx.user = user
      ensure(inbox, 'FEEDBACK_DISABLED', '本站暂未开放反馈', 503)
      limit('feedback:network:' + ip, 90)
      limit('feedback:user:' + user, 8)
      const result = await inbox.accept(req, user, key, op)
      return json(res, 200, spec.output.parse(result))
    }
    const b = spec.input.parse(mutation ? await readBody(req, op === 'logs/client' ? 8192 : 32768) : {})
    const user = principal(db, key)
    ctx.user = user
    if (op === 'logs/client') {
      limit('clientlog:ip:' + ip, 60)
      limit('clientlog:user:' + user, 20)
      return json(
        res,
        200,
        spec.output.parse(
          ingestClientLog(db, logger, user, b, Date.now(), { clientLevel: clientLogLevel, reqId: ctx.reqId }),
        ),
      )
    }
    let notify = batch()
    if (spec.access === 'public') {
      const token = await signIn(db, op, b)
      if (user) {
        db.run('DELETE FROM sessions WHERE digest=?', key)
        notify.user(user)
        notify.flush()
      }
      res.setHeader('Set-Cookie', cookie(token, duration))
      return json(res, 200, { ok: true })
    }
    ensure(user || spec.access === 'optional', 'UNAUTHORIZED', '请先登录', 401)
    if (user) {
      limit('user:' + user, 1200)
      if (op==='profile' && b.photo) limit('portrait:'+user,10)
      if (['rooms/chat', 'rooms/apply', 'rooms/invite', 'friends/request'].includes(op)) limit(op + user, 30)
    }
    const result = await transact((compute) => {
      ensure(!user || principal(db, key) === user, 'UNAUTHORIZED', '请先登录', 401)
      notify = batch()
      if (reservation && op === 'rooms/create') {
        const marker = statSync(reservation, { throwIfNoEntry: false })
        ensure(!marker || Date.now() - marker.mtimeMs > 300000, 'BUSY', '平台正在升级，请稍后重试', 503)
      }
      const prefer = spec.prefer && req.headers.prefer === spec.prefer ? spec.prefer : null
      const out = logic.dispatch({ db, op, b, user, key, online, notify, compute,
        representation: prefer === 'return=representation', claimIfFree: prefer === 'nan-claim-if-free', now: Date.now() })
      const checked = spec.output.safeParse(out)
      if (!checked.success)
        throw Error('Response mismatch ' + op + ' ' + checked.error.issues.map((i) => i.path.join('.')))
      return checked.data
    })
    if (op === 'logout') res.setHeader('Set-Cookie', cookie('', 0))
    notify.flush(spec.roomUpdate ? result.update : undefined)
    if (op === 'games/status' || (op === 'state' && !user)) return sendPublic(req, res, op, result)
    json(res, 200, result)
  }
  const site = createServer((req, res) => {
    const started = performance.now()
    const ctx = {
      reqId: uid().slice(0, 12),
      path: '',
      op: '',
      code: null,
      status: null,
      user: null,
      gameId: null,
      logged: false,
    }
    res.on('finish', () => {
      const ms = performance.now() - started
      const status = ctx.status ?? res.statusCode
      if (ctx.logged || ctx.code === 'RATE_LIMIT') return // already logged with stack in fail() or coalesced in limit()
      if ((ctx.code === 'LOGS_DISABLED' || ctx.code === 'SYNC_DISABLED') && !allowEventLog('disabled:' + ctx.code, 1))
        return
      if (!ctx.user && status >= 400 && status < 500 && !allowEventLog('http4xx:' + status + ':' + (ctx.code ?? ''), 20))
        return
      const isApi = Boolean(ctx.op)
      const slow = ms >= logger.slowHttpMs
      const noisyStatic = !isApi && status < 400 && !slow
      if (noisyStatic) return
      const warnStatus = status === 429 || status === 403 || (status === 401 && ctx.code === 'BAD_LOGIN')
      const lvl = status >= 500 ? 'error' : slow || warnStatus ? 'warn' : 'info'
      logger.write(lvl, 'http', slow ? 'slow_http' : 'http_request', {
        scope: 'ops',
        op: ctx.op || ctx.path || req.method,
        gameId: ctx.gameId || undefined,
        code: ctx.code || undefined,
        status,
        ms,
        reqId: ctx.reqId,
        userId: ctx.user || undefined,
        meta: { method: req.method, path: ctx.path },
      })
    })
    route(req, res, ctx).catch((e) => fail(res, e, logger, ctx))
  })
  site.on('upgrade', connections.upgrade)
  const games = createGameServer({ db, origin, front, prefix })
  let closing = false
  // Only a single site process owns presence. Reset lost sockets, never the idle clock.
  db.run('UPDATE members SET seen=? WHERE seen=0', Date.now())
  let continuation
  function maintainRooms() {
    if (closing) return
    clearImmediate(continuation)
    const notify = batch()
    const started = performance.now()
    try {
      const more = db.transaction(() => sweep({ db, online, notify, now: Date.now() }))
      notify.flush()
      const ms = performance.now() - started
      if (ms >= 200) logger.warn('room', 'slow_sweep', { scope: 'ops', ms, msg: '房间巡检耗时过长' })
      logic.ready()
      if (more) continuation = setImmediate(maintainRooms)
    } catch (e) {
      logger.error('room', 'sweep_error', {
        scope: 'ops',
        code: e.code ?? e.name,
        msg: '房间巡检失败',
        meta: { error: e },
      })
    }
  }
  maintainRooms()
  const stopBots = scheduleBots(db, transact, batch, logger, logic.bot)
  let cursor = db.one('SELECT coalesce(max(seq),0) AS seq FROM deployment_events').seq
  const changes = setInterval(() => {
    try {
      advance(db)
      const events = db.all(
        'SELECT seq,game,kind,revision FROM deployment_events WHERE seq>? ORDER BY seq LIMIT 256',
        cursor,
      )
      const dirty = new Map()
      for (const event of events) {
        cursor = event.seq
        if (!['stage', 'verify'].includes(event.kind)) dirty.set(event.game, event.revision)
      }
      // Coalesce room notifications. Other lobbies only need the public totals,
      // never a site-wide refetch of every member's private state.
      if (roomsChanged || dirty.size) {
        const payload = JSON.stringify({ type: 'counts', gameCounts: logic.latest.gameCounts(db, Date.now()) })
        if (payload !== lastCounts) {
          connections.broadcast(payload)
          lastCounts = payload
        }
        roomsChanged = false
      }
      for (const [gameId, revision] of dirty) {
        const payload = JSON.stringify({ type: 'catalog', gameId, revision })
        connections.broadcast(payload, gameId)
      }
    } catch (e) {
      logger.error('delivery', 'catalog_tick_error', {
        scope: 'ops',
        code: e.code ?? e.name,
        msg: '目录定时同步失败',
        meta: { error: e },
      })
    }
  }, 750).unref()

  const timer = setInterval(() => {
    connections.heartbeat()
    for (const [k, item] of counts) if (Date.now() >= item.until) counts.delete(k)
    for (const [k, item] of logThrottle) if (Date.now() >= item.until) logThrottle.delete(k)
    maintainRooms()
  }, SWEEP_MS).unref()
  function listen(server, p) {
    return new Promise((done, fail) => {
      server.once('error', fail)
      server.listen(p, '127.0.0.1', done)
    })
  }
  return {
    db,
    logger,
    origin,
    gameOrigin,
    sweep: maintainRooms,
    async start() {
      await listen(site, port)
      await listen(games, gamePort)
      logger.info('system', 'server_started', {
        scope: 'ops',
        msg: '平台服务已启动',
        meta: { origin, gameOrigin, delivery, voice: audio.enabled, logPull: Boolean(opsKey || gamePull) },
      })
    },
    async close() {
      closing = true
      logger.info('system', 'server_stopping', { scope: 'ops', msg: '平台服务正在关闭' })
      audio.close()
      clearImmediate(continuation)
      clearInterval(changes)
      clearInterval(timer)
      connections.disconnectAll()
      await Promise.all(
        [site, games].map(
          (s) =>
            new Promise((done) => {
              s.close(done)
              s.closeAllConnections()
            }),
        ),
      )
      await stopBots()
      await connections.close()
      await inbox?.close()
      logger.close()
      db.db.close()
    },
  }
}
