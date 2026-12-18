import { gzip, gzipSync } from 'node:zlib'
import { hash, uid } from './security.js'
import { advance } from './operations.js'
import { publisherRequest } from './sync.js'
import { createLogger } from './logger.js'
import { querySignedLogs, ingestClientLog, activeInfoGames, parseEd25519PublicKey } from './logs.js'
import { resourceView, sendResource, route as resourceRoute, immutable } from '../sdk/resource-pack.mjs'
import { createServer } from 'node:http'
import { readFileSync, existsSync, realpathSync, statSync } from 'node:fs'
import { stat, readFile, realpath } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { promisify } from 'node:util'
import { WebSocketServer } from 'ws'
import { ZodError } from 'zod'
import { root, openStore } from './db.js'
import { api } from './schema.js'
import { signIn, ensure, Problem, principal, sessionKey, duration } from './security.js'
import { sweep } from './lobby.js'
import { generations } from './versions.js'
import { SWEEP_MS } from './rooms.js'
import { bundlePrefix, templates } from './catalog.js'
import { createRuntime } from './runtime.js'
import { realtime } from './realtime.js'
import { feedbackInbox } from './feedback.js'
import { voiceRelay } from './voice.js'
import { scheduleBots } from './bots.js'

const mime = {
  html: 'text/html',
  js: 'text/javascript',
  mjs: 'text/javascript',
  ts: 'text/plain',
  css: 'text/css',
  json: 'application/json',
  md: 'text/plain',
  svg: 'image/svg+xml',
  png: 'image/png',
}
const json = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}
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
  return html.replace('</head>', hints.join('') + '</head>')
}
function wantsGzip(req) {
  const items = (req.headers['accept-encoding'] ?? '').toLowerCase().split(',').map((s) => s.trim())
  const item = items.find((s) => /^gzip(?:\s*;|$)/.test(s)) ?? items.find((s) => /^\*(?:\s*;|$)/.test(s))
  if (!item) return false
  const weight = item.match(/;\s*q\s*=\s*([\d.]+)/)
  return !weight || Number(weight[1]) > 0
}

// Check exposure and maintenance before serving even cached representations.
// Compression runs off the main thread, with a bounded cache per platform instance.
function gameText() {
  const cache = new Map()
  return (req, res, name, body, policy, key) => {
    res.setHeader('Content-Type', mime[name.split('.').pop()] + '; charset=utf-8')
    res.setHeader('Vary', 'Accept-Encoding')
    res.setHeader('Cache-Control', policy)
    if (policy === 'no-cache') {
      const etag = 'W/"' + hash(body) + '"'
      res.setHeader('ETag', etag)
      if (req.headers['if-none-match'] === etag) return res.writeHead(304).end()
    }
    if (!wantsGzip(req)) return res.end(body)
    const send = (bytes) => {
      res.setHeader('Content-Encoding', 'gzip')
      res.end(bytes)
    }
    if (key && cache.has(key)) return send(cache.get(key))
    gzip(body, (err, bytes) => {
      if (err) return res.end(body)
      if (key) {
        if (cache.size >= 64) cache.delete(cache.keys().next().value)
        cache.set(key, bytes)
      }
      if (!res.destroyed) send(bytes)
    })
  }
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
  const sendGameText = gameText()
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
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 2048,
    // Compress large projections independently, never share a dictionary across messages.
    perMessageDeflate: {
      serverNoContextTakeover: true,
      clientNoContextTakeover: true,
      threshold: 1024,
      concurrencyLimit: 4,
      zlibDeflateOptions: { level: 1 },
    },
  })
  const audio = voiceRelay(db, voice, limit, logger)
  const inbox = feedback?.path ? feedbackInbox(db, feedback) : null
  let heicWorker
  const clients = new Map()
  const online = (u) => !!clients.get(u)?.size
  let roomsChanged = false, lastCounts
  const batch = () => {
    let checkCounts = false
    const people = new Set()
    const lobby = new Set()
    const users = new Set()
    const changed = new Set()
    const released = new Set()
    return {
      people:(id)=>people.add(id),
      voice: (id) => changed.add(id),
      release: (id) => released.add(id),
      user: (id) => users.add(id),
      room(id) {
        checkCounts = true
        for (const p of db.all('SELECT uid FROM members WHERE room=?', id)) users.add(p.uid)
      },
      // A match transition changes friends' lobby displays, not their game views.
      playing(u) {
        if (!online(u) || db.one('SELECT 1 FROM offline_users WHERE uid=?', u)) return
        for (const f of db.all('SELECT sender,recipient FROM friends WHERE accepted=1 AND (sender=? OR recipient=?)', u, u))
          lobby.add(f.sender === u ? f.recipient : f.sender)
      },
      related(u, connection = false) {
        users.add(u)
        if (connection && db.one('SELECT 1 FROM offline_users WHERE uid=?', u)) return
        // The first live message must remain the capability handshake.
        if (!connection) people.add(u)
        for (const p of db.all('SELECT uid FROM members WHERE room=(SELECT room FROM members WHERE uid=?)', u)) {
          users.add(p.uid)
          if (p.uid !== u) people.add(p.uid)
        }
        for (const f of db.all('SELECT sender,recipient FROM friends WHERE sender=? OR recipient=?', u, u))
          users.add(f.sender === u ? f.recipient : f.sender)
      },
      flush() {
        if (checkCounts) roomsChanged = true
        for (const match of released) {
          live.release(match)
          changed.add(match)
        }
        for (const match of changed) audio.sync(match)
        for (const id of lobby) {
          if (users.has(id)) continue
          for (const s of clients.get(id) ?? [])
            if (!s.match && s.readyState === 1 && principal(db, s.key)) live.sync(s)
        }
        for (const id of users)
          for (const s of clients.get(id) ?? []) {
            if (!principal(db, s.key)) s.close(4001, 'signed out')
            else if (s.readyState === 1) {
              if (people.has(id) && s.match && s.protocol === 'nan.live.v2') s.send(JSON.stringify({ type: 'people' }))
              live.sync(s)
            }
          }
      },
    }
  }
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
  async function route(req, res, ctx) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    ensure(req.headers.host === url.host, 'HOST', '请使用配置的大厅地址', 403)
    const pathname = new URL(req.url, origin).pathname
    ctx.path = pathname
    const isPlay = /^\/play\/[a-f0-9-]{36}$/.test(pathname)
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
    if (pathname === '/' || isPlay){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
      const html = isPlay ? logic.page(pathname.slice(6)) : lobbyDocument(db, assets.html, logic.latest.onlineGames)
      return res.end(inbox ? html.replace('</head>', '<meta name="nan-feedback" content="1"></head>') : html)
    }
    const file = assets.files.get(pathname) ?? (pathname.startsWith('/static/') && await shell.old(pathname))
    if(file){
      const compressed=file.gzip && /(?:^|,)\s*gzip\s*(?:,|$)/i.test(req.headers['accept-encoding']??'')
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
    if (pathname === '/config.json')
      return json(res, 200, {
        gameOrigin,
        bundlePrefix: prefix,
        voice: audio.enabled,
        feedbackMotion: !!inbox && feedback.motion === true,
        logLevel: clientLogLevel,
        infoGames: activeInfoGames(db),
      })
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
      const out = logic.dispatch({ db, op, b, user, key, online, notify, compute, now: Date.now() })
      const checked = spec.output.safeParse(out)
      if (!checked.success)
        throw Error('Response mismatch ' + op + ' ' + checked.error.issues.map((i) => i.path.join('.')))
      return checked.data
    })
    if (op === 'logout') res.setHeader('Set-Cookie', cookie('', 0))
    notify.flush()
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
  site.on('upgrade', (req, socket, head) => {
    const key = sessionKey(req.headers.cookie)
    const user = principal(db, key)
    const voiceMatch = /^\/api\/v1\/voice\?match=([0-9a-f-]{36})$/.exec(req.url)
    if (voiceMatch && user && req.headers.origin === origin && req.headers.host === url.host)
      return audio.upgrade(req, socket, head, user, key, voiceMatch[1])
    const watch = /^\/api\/v1\/live\?match=([0-9a-f-]{36})$/.exec(req.url)
    if (
      (!watch && req.url !== '/api/v1/live') ||
      req.headers.origin !== origin ||
      req.headers.host !== url.host ||
      !user ||
      clients.get(user)?.size >= 10
    ) {
      const code = !user ? 'UNAUTHORIZED' : clients.get(user)?.size >= 10 ? 'WS_LIMIT' : 'BAD_UPGRADE'
      if (allowEventLog('ws_reject:' + code, 1)) {
        logger.warn('ws', 'ws_upgrade_rejected', {
          scope: 'ops',
          code,
          userId: user || undefined,
          meta: { path: req.url?.split('?')[0] },
        })
      }
      return socket.destroy()
    }
    sockets.handleUpgrade(req, socket, head, (ws) => {
      ws.game = watch ? db.one('SELECT game FROM matches WHERE id=?', watch[1])?.game : null
      ws.key = key
      ws.alive = true
      const first = !online(user)
      if (first) clients.set(user, new Set())
      clients.get(user).add(ws)
      if (first) db.run('UPDATE members SET seen=0 WHERE uid=?', user)
      ws.on('error', () => ws.terminate())
      live.connect(ws, user, watch?.[1])
      ws.on('pong', () => {
        ws.alive = true
      })
      ws.on('close', () => {
        clients.get(user)?.delete(ws)
        if (!online(user)) {
          clients.delete(user)
          if (!closing) {
            db.run('UPDATE members SET seen=? WHERE uid=?', Date.now(), user)
            const n = batch()
            n.related(user, true)
            n.flush()
          }
        }
      })
      const n = batch()
      if (first) n.related(user, true)
      else n.user(user)
      n.flush()
    })
  })
  const games = createServer((req, res) => {
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'self'; frame-ancestors ${origin}; object-src 'none'; base-uri 'none'; connect-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'`,
    )
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    const host = req.headers.host ?? ''
    const sub = host.endsWith('.' + front.host) ? host.slice(0, -front.host.length - 1) : ''
    const site =
      front.hostname === 'localhost' ? sub.match(/^([a-f0-9]{32})\.game-([a-z][a-z0-9-]{1,39})$/) : null
    // Existing unprefixed URLs remain valid for tabs opened before the switch.
    const bundle = site ? site[1] : prefix && sub.startsWith(prefix) ? sub.slice(prefix.length) : sub
    if (host !== front.host && !/^[a-f0-9]{32}$/.test(bundle)) return res.writeHead(403).end()
    const resource = resourceRoute.exec(req.url)
    if (resource && !bundle) {
      const [, id, key] = resource
      const obj = db.one('SELECT bytes FROM resource_objects WHERE game=? AND name=?', id, key)
      if (!obj || !db.resourceRoot) return res.writeHead(404).end()
      return void sendResource(req, res, join(db.resourceRoot, id), key, obj.bytes)
    }
    if (bundle) {
      const row = db.one(
        'SELECT b.files,b.game,c.exposed,o.mode,o.deadline,p.manifest AS pack FROM bundles b JOIN release_checks c USING(game,version) JOIN game_ops o ON o.game=b.game LEFT JOIN resource_packs p ON p.bundle=b.id WHERE b.id=?',
        bundle,
      )
      if (!row || (site && (!row.pack || site[2] !== row.game))) return res.writeHead(404).end()
      if (req.url === '/.well-known/nan-bundle') return json(res, 200, { bundleId: bundle })
      if (!row.exposed || row.mode === 'offline') return res.writeHead(404).end()
      if (row.mode === 'maintenance' || (row.mode === 'draining' && Date.now() >= row.deadline))
        return res.writeHead(503).end()
      const name = req.url.slice(1)
      const files = JSON.parse(row.files)
      if (row.pack) {
        const media = resourceView(row.game, JSON.parse(row.pack), gameOrigin)
        const src = "'self' " + media.prefix
        res.setHeader(
          'Content-Security-Policy',
          res.getHeader('Content-Security-Policy') +
            '; img-src ' +
            src +
            '; media-src ' +
            src +
            '; font-src ' +
            src,
        )
        if (name === 'index.html') files[name] = media.html(files[name])
        if (name === 'game.css' && files[name]) files[name] = media.expand(files[name])
        if (name === 'config.js') {
          return sendGameText(req, res, name, media.module + 'export default ' + JSON.stringify(origin), immutable, bundle + '/' + name)
        }
      }
      if (name === 'index.html') {
        // Discover the module dependency with the document, before client.js has arrived.
        if (files['client.js'].includes('/config.js'))
          res.setHeader('Link', '</config.js>; rel=modulepreload; fetchpriority=high')
        return sendGameText(req, res, name, files[name], 'no-store')
      }
      if (Object.hasOwn(files, name))
        return sendGameText(req, res, name, files[name], immutable, bundle + '/' + name)
    }
    if (req.url === '/sdk/client.js' || req.url === '/sdk/log.js' || (bundle && req.url === '/sdk/resources.js')) {
      // These are platform files, not part of the signed bundle digest.
      const name = req.url.slice(1)
      return sendGameText(req, res, name, readFileSync(join(root, name)), 'no-cache')
    }
    if (req.url === '/config.js')
      return sendGameText(req, res, 'config.js', 'export default ' + JSON.stringify(origin), 'no-cache')
    res.writeHead(404).end()
  })
  let closing = false
  // Only a single site process owns presence. Reset lost sockets, never the idle clock.
  db.run('UPDATE members SET seen=? WHERE seen=0', Date.now())
  const live = realtime({ db, transact, batch, limit, logger, logic })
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
          for (const ws of sockets.clients) {
            if (ws.match || ws.protocol !== 'nan.live.v2' || ws.readyState !== 1) continue
            if (ws.bufferedAmount > 262144) ws.terminate()
            else ws.send(payload)
          }
          lastCounts = payload
        }
        roomsChanged = false
      }
      for (const [gameId, revision] of dirty) {
        const payload = JSON.stringify({ type: 'catalog', gameId, revision })
        for (const ws of sockets.clients)
          if (ws.readyState === 1 && (!ws.game || ws.game === gameId)) {
            if (ws.bufferedAmount > 262144) {
              logger.warn('ws', 'ws_backpressure_drop', { scope: 'ops', gameId, userId: ws.user })
              ws.terminate()
            } else ws.send(payload)
          }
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
    for (const socket of sockets.clients) {
      if (!socket.alive || !principal(db, socket.key)) socket.terminate()
      else {
        socket.alive = false
        socket.ping()
      }
    }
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
      for (const s of sockets.clients) s.terminate()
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
      await live.close()
      await inbox?.close()
      logger.close()
      db.db.close()
    },
  }
}
