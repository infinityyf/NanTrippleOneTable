// A loopback-only SDK test host. No accounts, platform credentials or platform storage.
import { route, resourceView, sendResource } from './sdk/resource-pack.mjs'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import driver from './rules.js'
import { run } from './runtime.js'
const pkg = JSON.parse(readFileSync('dist/release.json', 'utf8'))
const port = Number(process.env.PORT || JSON.parse(readFileSync('preview.json', 'utf8')).port)
const origin = 'http://127.0.0.1:' + port
const media = resourceView(pkg.manifest.id, pkg.resources)
const pages = {
  ...pkg.files,
  'index.html': media.html(pkg.files['index.html']),
  'game.css': media.expand(pkg.files['game.css']),
  'config.js': media.module + 'export default ' + JSON.stringify(origin),
  'lab.js': readFileSync('lab.js', 'utf8'),
  '': '<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>失联轨道 · 本机试玩</title><body style="margin:0;background:#05091f"><iframe title="失联轨道" style="display:block;width:100%;height:100dvh;border:0" src="/index.html"></iframe><script type="module" src="/lab.js"></script></body></html>',
}
const rooms = new Map()
function create(key, size, human) {
  const seats = Array.from({ length: size }, (_, i) => i + 1),
    bots = seats.slice(human)
  const players = seats.map((seat, i) => ({
    seat,
    id: String(seat),
    bot: bots.includes(seat),
    avatar: i % 8,
    name: bots.includes(seat)
      ? 'AI·' +
        ['小满', '阿洛', '薄荷', '月牙', '奶盖', '北辰', '苏打', '橘子', '小七', '青柠', '星屑', '星河'][i]
      : i
        ? '队员' + seat
        : '领航员',
  }))
  return {
    key,
    matchId: randomUUID(),
    players,
    seats,
    human,
    step: run(driver, { op: 'setup', seats, bots }),
    window: 1,
    streams: new Set(),
    controls: new Map(),
    receipts: new Map(),
    queue: [],
    last: Date.now(),
  }
}
function snapshot(room, client) {
  const { players, matchId, window, step, seats } = room,
    seat = client.seat
  const scores = step.out.scores
  const me = players.find((p) => p.seat === seat) ?? { id: '0', seat: null, name: '旁观者', avatar: 0 }
  return {
    gameId: pkg.manifest.id,
    roomId: room.key,
    matchId,
    window,
    me,
    players,
    version: pkg.manifest.version,
    game: { ...pkg.manifest, minPlayers: 4, maxPlayers: 12, bot: 1, realtime: 1 },
    data: step.views[seat],
    status: scores ? 'finished' : 'active',
    canAct: !!seat && room.controls.get(seat) === client.key && !scores,
    results: scores ? seats.map((seat, i) => ({ seat, score: scores[i] })) : [],
  }
}
function publish(room) {
  for (const c of room.streams)
    if (!c.res.writableNeedDrain) c.res.write('data: ' + JSON.stringify(snapshot(room, c)) + '\n\n')
}
function commit(room, q) {
  const result = { commandId: q.id, window: room.window, finished: !!room.step.out.scores }
  room.receipts.set(q.id, { seat: q.seat, body: q.body, result })
  for (const send of q.waiters) send({ result })
}
setInterval(() => {
  const now = Date.now()
  for (const [key, r] of rooms) {
    if (!r.streams.size && now - r.last > 300000) {
      rooms.delete(key)
      continue
    }
    if (r.step.state.phase === 'pick' || r.step.out.scores) continue
    const requests = r.queue.splice(0)
    const inputs = requests.filter((q) => r.controls.get(q.seat) === q.controller)
    for (const q of requests)
      if (!inputs.includes(q))
        for (const send of q.waiters) send({ error: { code: 'CONTROL_LOST', message: '控制权已交接' } })
    r.step = run(driver, { op: 'frame', state: r.step.state, seats: r.seats, now, inputs })
    r.window++
    for (const q of inputs) commit(r, q)
    publish(r)
  }
}, 50)
createServer(async (req, res) => {
  if (req.headers.host !== '127.0.0.1:' + port) return res.writeHead(403).end()
  const url = new URL(req.url, origin),
    path = url.pathname.slice(1),
    p = url.searchParams
  if (path === 'favicon.ico') return res.writeHead(204).end()
  if (Object.hasOwn(pages, path)) {
    res.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Type':
        (path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html') +
        ';charset=utf-8',
    })
    return res.end(pages[path])
  }
  const resource = route.exec(req.url)
  if (resource && resource[1] === pkg.manifest.id)
    return sendResource(req, res, 'dist/resources', resource[2], media.keys.get(resource[2]))
  const key = p.get('room') || 'default',
    seat = Number(p.get('seat') ?? 1),
    token = p.get('client')
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(key) || !token || !Number.isInteger(seat) || seat < 0 || seat > 12)
    return res.writeHead(400).end()
  if (path === 'events') {
    if (!rooms.has(key)) {
      const safe = (n, max, min) => (Number.isInteger(n) && n >= min && n <= max ? n : min)
      const size = safe(Number(p.get('size') || 6), 12, 4)
      rooms.set(key, create(key, size, safe(Number(p.get('humans') || 1), size, 1)))
    }
    const r = rooms.get(key)
    const c = { key: token, seat: seat <= r.human ? seat : 0, res }
    if (c.seat) r.controls.set(c.seat, token)
    r.streams.add(c)
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
    res.on('close', () => {
      r.streams.delete(c)
      r.last = Date.now()
    })
    return publish(r)
  }
  if (path !== 'cmd' || req.method !== 'POST' || req.headers.origin !== origin)
    return res.writeHead(403).end()
  const send = (x) => res.end(JSON.stringify(x)),
    fail = (code) => send({ error: { code, message: code } })
  try {
    const r = rooms.get(key)
    const client = [...r.streams].find((c) => c.key === token && c.seat === seat)
    if (!client) return fail('SPECTATOR')
    let raw = ''
    for await (const part of req) {
      raw += part
      if (raw.length > 8192) throw Error()
    }
    const { method, body } = JSON.parse(raw),
      id = body.commandId
    if (method === 'view') return send({ result: snapshot(r, client) })
    if (!id || !seat) return fail('SPECTATOR')
    const prior = r.receipts.get(id),
      pending = r.queue.find((q) => q.id === id)
    if (method === 'receipt')
      return prior?.seat === seat ? send({ result: prior.result }) : fail('NO_RECEIPT')
    if (r.controls.get(seat) !== token) return fail('CONTROL_LOST')
    if (prior || pending) {
      const q = prior || pending
      if (JSON.stringify(body) !== JSON.stringify(q.body) || q.seat !== seat) return fail('ID_REUSED')
      return prior ? send({ result: q.result }) : q.waiters.push(send)
    }
    if (r.step.out.scores) return fail('ENDED')
    const q = {
      id,
      seat,
      body,
      controller: token,
      action: body.action,
      received: Date.now(),
      waiters: [send],
    }
    if (method === 'act' && body.window === r.window && r.step.state.phase === 'pick') {
      const step = run(driver, { op: 'act', state: r.step.state, seats: r.seats, seat, action: body.action })
      if (step.error) return send(step)
      r.step = step
      r.window++
      commit(r, q)
      return publish(r)
    }
    if (method === 'input' && r.step.state.phase !== 'pick' && driver.action.safeParse(body.action).success)
      return r.queue.push(q)
    fail('STALE_WINDOW')
  } catch {
    fail('INVALID')
  }
}).listen(port, '127.0.0.1', () => console.log('失联轨道 · 本机试玩', origin))
