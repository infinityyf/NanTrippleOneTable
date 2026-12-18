// Loopback-only SDK harness. Nothing in this file is shipped in release.json.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { WebSocketServer } from 'ws'
import driver, { frame } from './rules.js'
import { run } from './runtime.js'
import { resourceView, sendResource } from './sdk/resource-pack.mjs'
const pkg = JSON.parse(readFileSync('dist/release.json', 'utf8'))
const port = Number(process.env.PORT || 29237),
  origin = 'http://127.0.0.1:' + port
const media = resourceView(pkg.manifest.id, pkg.resources)
const pages = {
  '': '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>超级鸡马 · 本地试玩</title><body style="margin:0;background:#87dded"><iframe title="超级鸡马" src="/index.html" style="display:block;border:0;width:100%;height:100dvh"></iframe><script type="module" src="/lab.js"></script></body></html>',
  'index.html': media.html(pkg.files['index.html']),
  'game.css': media.expand(pkg.files['game.css']),
  'client.js': pkg.files['client.js'],
  'config.js': media.module + 'export default ' + JSON.stringify(origin),
  'lab.js': readFileSync('lab.js', 'utf8'),
}
const server = createServer(async (req, res) => {
  if (req.headers.host !== '127.0.0.1:' + port) return res.writeHead(403).end()
  const path = new URL(req.url, origin).pathname
  if (path === '/favicon.ico') return res.writeHead(204).end()
  if (path.startsWith(media.prefix)) {
    const key = path.slice(media.prefix.length)
    return sendResource(req, res, 'dist/resources', key, media.keys.get(key))
  }
  if (!Object.hasOwn(pages, path.slice(1))) return res.writeHead(404).end()
  const type = path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html'
  res.writeHead(200, { 'Content-Type': type + ';charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(pages[path.slice(1)])
})
const rooms = new Map()
function roomFor(id, n, h) {
  if (rooms.has(id)) return rooms.get(id)
  const seats = Array.from({ length: n }, (_, i) => i + 1),
    bots = seats.slice(h)
  const players = seats.map((seat) => ({
    seat,
    id: String(seat),
    name: seat > h ? '电脑 ' + seat : '玩家 ' + seat,
    avatar: seat,
    ...(seat > h ? { bot: true } : {}),
  }))
  const r = {
    id,
    seats,
    bots,
    players,
    window: 1,
    clients: new Set(),
    owners: new Map(),
    receipts: new Map(),
    queue: [],
    step: run(driver, { op: 'setup', seats, bots, hostSeat: 1 }),
  }
  rooms.set(id, r)
  return r
}
function can(r, c) {
  return c.seat !== null && r.owners.get(c.seat) === c && !r.step.out.scores
}
function snapshot(r, c) {
  const { players, step } = r
  return {
    matchId: r.id,
    roomId: r.id,
    hostSeat: 1,
    gameId: pkg.manifest.id,
    game: { ...pkg.manifest, realtime: 1, bot: 1, minPlayers: 1, maxPlayers: 4 },
    version: pkg.manifest.version,
    window: r.window,
    me: players.find((p) => p.seat === c.seat) ?? { id: '0', seat: null, name: '观众', avatar: 0 },
    players,
    canAct: can(r, c),
    status: step.out.scores ? 'finished' : 'active',
    data: step.views[0],
    results: players.map((p, i) => ({ seat: p.seat, score: step.out.scores?.[i] ?? null })),
  }
}
const send = (c, data) => {
  if (c.readyState === 1) c.send(JSON.stringify(data))
}
const reply = (c, id, result) => send(c, { type: 'reply', id, result })
const fail = (c, id, code, message) => send(c, { type: 'reply', id, error: { code, message } })
function broadcast(r) {
  for (const c of r.clients) if (c.bufferedAmount < 32768) send(c, { type: 'view', view: snapshot(r, c) })
}
function commit(r, { c, id, key, action, commandId }) {
  const ack = { commandId, window: r.window, finished: !!r.step.out.scores }
  r.receipts.set(key, { action, ack })
  if (r.receipts.size > 2048) r.receipts.delete(r.receipts.keys().next().value)
  reply(c, id, ack)
}
function receive(r, c, { id, method, body = {} }) {
  const { action, commandId } = body,
    seat = c.seat,
    key = seat + '-' + commandId
  if (method === 'view') {
    send(c, { type: 'view', view: snapshot(r, c) })
    return reply(c, id, snapshot(r, c))
  }
  if (method === 'log') return reply(c, id, { ok: true })
  const old = r.receipts.get(key)
  if (method === 'receipt') return old ? reply(c, id, old.ack) : fail(c, id, 'NO_RECEIPT', '未收到指令')
  if (old)
    return JSON.stringify(old.action) === JSON.stringify(action)
      ? reply(c, id, old.ack)
      : fail(c, id, 'ID_REUSED', '指令编号重复')
  if (!can(r, c)) return fail(c, id, 'CONTROL_LOST', '当前为旁观状态')
  const msg = { c, id, key, commandId, seat, action, received: Date.now() }
  if (method === 'act' && r.step.state.phase === 'lobby') {
    if (body.window !== r.window) return fail(c, id, 'STALE_WINDOW', '选项已更新，请重试')
    const result = run(driver, { op: 'act', state: r.step.state, hostSeat: 1, seats: r.seats, seat, action })
    if (result.error) return fail(c, id, result.error.code, result.error.message)
    r.step = result
    r.window++
    commit(r, msg)
    broadcast(r)
  } else if (method === 'input' && r.step.state.phase !== 'lobby') {
    if (r.queue.filter((m) => m.seat === seat).length >= 12) return fail(c, id, 'BUSY', '输入太快')
    if (r.queue.some((m) => m.key === key)) return fail(c, id, 'BUSY', '等待确认')
    r.queue.push(msg)
  } else fail(c, id, 'INVALID', '操作不可用')
}
const ws = new WebSocketServer({
  server,
  maxPayload: 4096,
  verifyClient: (info) => info.origin === origin && info.req.headers.host === '127.0.0.1:' + port,
})
ws.on('connection', (c, req) => {
  const q = new URL(req.url, origin).searchParams
  const number = (k, d) => Math.max(1, Math.min(4, Number.parseInt(q.get(k)) || d))
  const id = q.get('room') || 'demo'
  if (!/^[a-zA-Z0-9_-]{1,50}$/.test(id) || (!rooms.has(id) && rooms.size >= 24)) return c.close()
  const r = roomFor(id, number('n', 4), number('human', 1))
  const seat = q.has('seat') ? Number(q.get('seat')) : 1
  c.seat = r.seats.includes(seat) && !r.bots.includes(seat) ? seat : null
  if (c.seat) r.owners.set(c.seat, c)
  r.clients.add(c)
  broadcast(r)
  c.on('message', (buf) => {
    try {
      receive(r, c, JSON.parse(buf))
    } catch {
      c.close()
    }
  })
  c.on('error', () => c.close())
  c.on('close', () => {
    r.clients.delete(c)
    if (r.owners.get(c.seat) === c) r.owners.delete(c.seat)
    r.last = Date.now()
  })
})
setInterval(() => {
  const now = Date.now()
  for (const [key, r] of rooms) {
    if (!r.clients.size) {
      if (now - r.last > 60000) rooms.delete(key)
      continue
    }
    if (r.step.state.phase === 'lobby' || r.step.out.scores) continue
    const inputs = r.queue.splice(0).filter((m) => can(r, m.c))
    r.step = frame({ state: r.step.state, seats: r.seats, now, inputs })
    r.window++
    for (const m of inputs) commit(r, m)
    broadcast(r)
  }
}, 50).unref()
export { server, rooms, ws }
server.listen(port, '127.0.0.1', () => console.log(origin))
