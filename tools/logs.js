import { createPrivateKey, generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { appendFileSync, chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { defaultLogDir, queryLogDir } from '../server/logger.js'
import { logSignMessage } from '../server/logs.js'

const USAGE = `NanTrippleOne 日志命令行工具

用法:
  node tools/logs.js keygen <输出目录>
  node tools/logs.js pull  --origin <URL> --key <private.pem> [过滤选项]
  node tools/logs.js tail  --origin <URL> --key <private.pem> [--interval 3000] [过滤选项]
  node tools/logs.js local [--dir <日志目录>] [过滤选项]

过滤与输出选项:
  --role <ops|game>         查询角色（默认 ops）
  --game <gameId>           按游戏 ID 过滤（role=game 时必填）
  --version <x.y.z>         按游戏版本过滤
  --match <uuid>            按对局 ID 过滤
  --source <site|delivery>  按日志源过滤
  --level <a,b>             按级别过滤（debug,info,warn,error）
  --cat <a,b>               按分类过滤（system,http,ws,voice,rule,bot,room,delivery,client）
  --code <CODE>             按错误码过滤
  --event <name>            按事件名过滤
  --search <text>           安全子串搜索
  --since <15m|2h|1d|ISO|ms> 起始时间
  --until <ISO|ms>          截止时间
  --limit <1..200>          单页条数（默认 50）
  --order <desc|asc>        排序方向（pull 默认 desc，tail 默认 asc）
  --cursor <token>          分页游标
  --format <pretty|jsonl>   输出格式（默认 pretty）
  --out <path>              同时写入文件（JSONL）
`

export function parseTime(raw, now = Date.now()) {
  if (raw === undefined || raw === null || raw === '') return undefined
  const s = String(raw).trim()
  if (/^\d{10,16}$/.test(s)) return Number(s)
  const rel = /^(\d+)([smhd])$/i.exec(s)
  if (rel) {
    const mult = { s: 1000, m: 60000, h: 3600000, d: 86400000 }[rel[2].toLowerCase()]
    return now - Number(rel[1]) * mult
  }
  const ms = Date.parse(s)
  if (!Number.isFinite(ms)) throw Error('无效时间参数: ' + raw)
  return ms
}

function parseArgs(argv) {
  const opts = {}
  const pos = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const eq = a.indexOf('=')
      if (eq !== -1) opts[a.slice(2, eq)] = a.slice(eq + 1)
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) opts[a.slice(2)] = argv[++i]
      else opts[a.slice(2)] = 'true'
    } else pos.push(a)
  }
  return { opts, pos }
}

function buildQuery(opts, defaultOrder) {
  const query = {}
  if (opts.since) query.since = parseTime(opts.since)
  if (opts.until) query.until = parseTime(opts.until)
  if (opts.level) query.levels = opts.level.split(',').map((s) => s.trim()).filter(Boolean)
  if (opts.cat) query.categories = opts.cat.split(',').map((s) => s.trim()).filter(Boolean)
  if (opts.source) query.source = opts.source
  if (opts.game) query.gameId = opts.game
  if (opts.version) query.version = opts.version
  if (opts.match) query.matchId = opts.match
  if (opts.code) query.code = opts.code
  if (opts.event) query.event = opts.event
  if (opts.search) query.search = opts.search
  if (opts.limit) query.limit = Number(opts.limit)
  if (opts.cursor) query.cursor = opts.cursor
  query.order = opts.order || defaultOrder
  return query
}

export function buildTailQuery(baseQuery, cursor) {
  return { ...baseQuery, order: 'asc', ...(cursor ? { cursor } : {}) }
}

function formatLine(entry, format) {
  if (format === 'jsonl') return JSON.stringify(entry)
  const time = new Date(entry.ts).toISOString().replace('T', ' ').replace('Z', '')
  const parts = [
    time,
    entry.level.toUpperCase().padEnd(5),
    `${entry.source}/${entry.cat}`,
    entry.event,
  ]
  if (entry.gameId) parts.push(`game=${entry.gameId}${entry.version ? '@' + entry.version : ''}`)
  if (entry.op) parts.push(`op=${entry.op}`)
  if (entry.status !== undefined) parts.push(`status=${entry.status}`)
  if (entry.code) parts.push(`code=${entry.code}`)
  if (entry.ms !== undefined) parts.push(`${entry.ms}ms`)
  if (entry.msg) parts.push(`"${entry.msg}"`)
  if (entry.meta && Object.keys(entry.meta).length) parts.push(JSON.stringify(entry.meta))
  return parts.join(' ')
}

function emitEntries(entries, format, outPath) {
  for (const entry of entries) {
    console.log(formatLine(entry, format))
    if (outPath) appendFileSync(outPath, JSON.stringify(entry) + '\n', 'utf8')
  }
}

export async function remoteQuery({ origin, keyPem, role = 'ops', gameId, query = {} }) {
  const url = new URL(origin)
  if (url.origin !== origin) throw Error('需要规范来源地址，例如 https://play.example.com')
  const key = createPrivateKey(keyPem)
  if (key.asymmetricKeyType !== 'ed25519') throw Error('仅支持 Ed25519 私钥')
  const issuedAt = Date.now()
  const nonce = randomUUID()
  const payload = {
    role,
    ...(gameId ? { gameId } : {}),
    query,
    issuedAt,
    nonce,
  }
  const msg = logSignMessage(origin, payload)
  const signature = sign(null, Buffer.from(msg), key).toString('base64')
  const res = await fetch(origin + '/api/v1/logs/query', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ ...payload, signature }),
  })
  const body = await res.json()
  if (!res.ok) {
    const err = new Error(body?.error?.message || 'HTTP ' + res.status)
    err.code = body?.error?.code || 'HTTP_' + res.status
    err.status = res.status
    throw err
  }
  return body
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2)
  if (!cmd || ['-h', '--help', 'help'].includes(cmd)) {
    console.log(USAGE)
    return
  }
  const { opts, pos } = parseArgs(rest)

  if (cmd === 'keygen') {
    const dir = resolve(pos[0] || opts.dir || '')
    if (!pos[0] && !opts.dir) throw Error('请指定密钥输出目录，例如 node tools/logs.js keygen ./.signing/log-ops')
    mkdirSync(dir, { recursive: true })
    const { privateKey, publicKey } = generateKeyPairSync('ed25519')
    const privPath = join(dir, 'private.pem')
    const pubPath = join(dir, 'public.pem')
    writeFileSync(privPath, privateKey.export({ format: 'pem', type: 'pkcs8' }), { flag: 'wx', mode: 0o600 })
    try {
      chmodSync(privPath, 0o600)
    } catch {
      /* Windows ignores POSIX chmod */
    }
    writeFileSync(pubPath, publicKey.export({ format: 'pem', type: 'spki' }), { flag: 'wx' })
    console.log(JSON.stringify({ privateKey: privPath, publicKey: pubPath }, null, 2))
    return
  }

  const format = opts.format === 'jsonl' ? 'jsonl' : 'pretty'
  const outPath = opts.out ? resolve(opts.out) : null

  if (cmd === 'local') {
    const dir = opts.dir ? resolve(opts.dir) : defaultLogDir(process.env.NAN_DB || resolve('data/platform.sqlite'))
    if (!dir) throw Error('请通过 --dir 或 NAN_DB 指定日志目录')
    const query = buildQuery(opts, 'desc')
    const result = queryLogDir(dir, query)
    emitEntries(result.entries, format, outPath)
    if (result.hasMore) console.error(`# 还有更多日志，下次可传 --cursor ${result.nextCursor}`)
    return
  }

  if (cmd === 'pull' || cmd === 'tail') {
    const origin = opts.origin || process.env.NAN_ORIGIN
    const keyPath = opts.key || process.env.NAN_LOG_PRIVATE_KEY
    const role = opts.role === 'game' ? 'game' : 'ops'
    const gameId = opts.game
    if (!origin || !keyPath) throw Error('需要 --origin <URL> 和 --key <private.pem>')
    if (role === 'game' && !gameId) throw Error('--role game 时必须指定 --game <gameId>')
    const keyPem = readFileSync(keyPath, 'utf8')

    if (cmd === 'pull') {
      const query = buildQuery(opts, 'desc')
      if (role === 'game') delete query.gameId
      const result = await remoteQuery({ origin, keyPem, role, gameId, query })
      emitEntries(result.entries, format, outPath)
      if (result.hasMore && result.nextCursor)
        console.error(`# 还有更多日志 (truncated=${result.truncated})，下一页: --cursor ${result.nextCursor}`)
      return
    }

    const interval = Math.max(1000, Math.min(60000, Number(opts.interval) || 3000))
    let cursor = opts.cursor
    const baseQuery = buildQuery(opts, 'asc')
    delete baseQuery.cursor
    if (role === 'game') delete baseQuery.gameId
    if (!cursor && baseQuery.since === undefined) baseQuery.since = Date.now() - 60000
    let stopped = false
    for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => (stopped = true))
    while (!stopped) {
      const q = buildTailQuery(baseQuery, cursor)
      try {
        const result = await remoteQuery({ origin, keyPem, role, gameId, query: q })
        if (result.entries.length) emitEntries(result.entries, format, outPath)
        if (result.nextCursor && (result.entries.length || result.hasMore)) cursor = result.nextCursor
      } catch (e) {
        console.error(`[tail] ${e.code ?? 'ERR'}: ${e.message}`)
      }
      if (!stopped) await new Promise((r) => setTimeout(r, interval))
    }
    return
  }

  throw Error('未知子命令: ' + cmd + '\n\n' + USAGE)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e.code ? `${e.code}: ${e.message}` : e.message)
    process.exitCode = 1
  })
}
