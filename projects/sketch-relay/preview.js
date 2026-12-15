// Loopback-only SDK v1 + realtime v1 + saves preview host. No platform credentials or DB.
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

const shellHtml = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>画语接龙 · 本机联调</title>
<style>
  body{margin:0;background:#1e2330;color:#fff;font:14px/1.4 system-ui;display:flex;flex-direction:column;height:100dvh}
  header{display:flex;align-items:center;gap:10px;padding:7px 12px;background:#141824;border-bottom:1px solid #30384c;flex-wrap:wrap}
  header select,header button{padding:4px 9px;border-radius:7px;border:1px solid #49536e;background:#242b3d;color:#fff;cursor:pointer}
  header a{color:#93c5fd;text-decoration:none;font-size:13px}
  iframe{flex:1;width:100%;border:0;background:#f6f1e7}
</style>
</head>
<body>
<header>
  <strong>🎨 画语接龙 · 本机试玩</strong>
  <label>人数 <select id="sizeSel"></select></label>
  <label>当前席位 <select id="seatSel"></select></label>
  <button id="openTab" type="button">新标签开下个席位</button>
  <button id="resetBtn" type="button">重新开局</button>
  <span id="roomTag"></span>
</header>
<iframe title="画语接龙" src="/index.html"></iframe>
<script type="module" src="/lab.js"></script>
</body>
</html>`

const pages = {
  ...pkg.files,
  'index.html': media.html(pkg.files['index.html']),
  'game.css': media.expand(pkg.files['game.css']),
  'config.js': media.module + 'export default ' + JSON.stringify(origin),
  'lab.js': readFileSync('lab.js', 'utf8'),
  '': shellHtml,
}

const rooms = new Map()
const savesBySeat = new Map() // seatKey -> Map<slot, { revision, data, updated }>

function seatSaves(seat) {
  const key = 'local-seat-' + seat
  if (!savesBySeat.has(key)) savesBySeat.set(key, new Map())
  return savesBySeat.get(key)
}

function createRoom(key, size) {
  const seats = Array.from({ length: size }, (_, i) => i + 1)
  const names = ['小满', '阿洛', '薄荷', '月牙', '奶盖', '北辰', '苏打', '橘子', '小七', '青柠', '星屑', '星河']
  const players = seats.map((seat, i) => ({
    seat,
    id: String(seat),
    avatar: i % 8,
    name: `${names[i] ?? '玩家' + seat}(${seat}号)`,
  }))
  return {
    key,
    matchId: randomUUID(),
    players,
    seats,
    step: run(driver, { op: 'setup', seats }),
    window: 1,
    streams: new Set(),
    controls: new Map(),
    receipts: new Map(),
    queue: [],
    last: Date.now(),
  }
}

function snapshot(room, client) {
  const { players, matchId, window, step, seats } = room
  const seat = client.seat
  const scores = step.out.scores
  const me = players.find((p) => p.seat === seat) ?? { id: '0', seat: null, name: '旁观者', avatar: 0 }
  const viewIdx = seat ? seats.indexOf(seat) + 1 : 0
  return {
    gameId: pkg.manifest.id,
    roomId: room.key,
    matchId,
    window,
    me,
    players,
    version: pkg.manifest.version,
    game: { ...pkg.manifest, minPlayers: driver.min, maxPlayers: driver.max, realtime: 1 },
    data: step.views[viewIdx],
    status: scores ? 'finished' : 'active',
    canAct: !!seat && room.controls.get(seat) === client.key && !scores,
    results: scores ? seats.map((s, i) => ({ seat: s, score: scores[i] })) : [],
  }
}

function publish(room) {
  for (const c of room.streams) {
    if (!c.res.writableNeedDrain) c.res.write('data: ' + JSON.stringify(snapshot(room, c)) + '\n\n')
  }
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
    if (r.step.state.phase === 'setup' || r.step.out.scores) continue
    const requests = r.queue.splice(0)
    const inputs = requests.filter((q) => r.controls.get(q.seat) === q.controller)
    for (const q of requests) {
      if (!inputs.includes(q)) {
        for (const send of q.waiters) send({ error: { code: 'CONTROL_LOST', message: '控制权已交接' } })
      }
    }
    r.step = run(driver, { op: 'frame', state: r.step.state, seats: r.seats, now, inputs })
    r.window++
    for (const q of inputs) commit(r, q)
    publish(r)
  }
}, 50)

createServer(async (req, res) => {
  if (req.headers.host !== '127.0.0.1:' + port) return res.writeHead(403).end()
  const url = new URL(req.url, origin)
  const path = url.pathname.slice(1)
  const p = url.searchParams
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
  if (resource && resource[1] === pkg.manifest.id) {
    return sendResource(req, res, 'dist/resources', resource[2], media.keys.get(resource[2]))
  }

  const key = p.get('room') || 'default'
  const seat = Number(p.get('seat') ?? 1)
  const token = p.get('client')
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(key) || !token || !Number.isInteger(seat) || seat < 0 || seat > 12) {
    return res.writeHead(400).end()
  }

  if (path === 'events') {
    if (!rooms.has(key)) {
      const sizeRaw = Number(p.get('size') || 4)
      const size = Number.isInteger(sizeRaw) && sizeRaw >= driver.min && sizeRaw <= driver.max ? sizeRaw : 4
      rooms.set(key, createRoom(key, size))
    }
    const r = rooms.get(key)
    const activeSeat = seat >= 1 && seat <= r.seats.length ? seat : 0
    const c = { key: token, seat: activeSeat, res }
    if (c.seat) r.controls.set(c.seat, token)
    r.streams.add(c)
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
    res.on('close', () => {
      r.streams.delete(c)
      r.last = Date.now()
    })
    return publish(r)
  }

  if (path !== 'cmd' || req.method !== 'POST' || req.headers.origin !== origin) {
    return res.writeHead(403).end()
  }
  const send = (x) => res.end(JSON.stringify(x))
  const fail = (code, message = code) => send({ error: { code, message } })

  try {
    const r = rooms.get(key)
    const client = r && [...r.streams].find((c) => c.key === token)
    if (!client) return fail('SPECTATOR', '未连接')
    let raw = ''
    for await (const part of req) {
      raw += part
      if (raw.length > 32768) throw Error()
    }
    const { method, body } = JSON.parse(raw)
    if (method === 'view') return send({ result: snapshot(r, client) })

    // Local saves simulation
    if (method === 'list' || method === 'read' || method === 'write' || method === 'remove') {
      if (!client.seat) return fail('SPECTATOR', '观众无权访问个人存档')
      const store = seatSaves(client.seat)
      if (method === 'list') {
        const slots = [...store.entries()].map(([slot, v]) => ({ slot, revision: v.revision, updated: v.updated }))
        return send({ result: { slots } })
      }
      const slot = body?.slot
      if (typeof slot !== 'string' || !/^[A-Za-z0-9_-]{1,48}$/.test(slot)) return fail('INVALID', '槽位名不合法')
      const cur = store.get(slot)
      if (method === 'read') {
        return send({
          result: cur
            ? { revision: cur.revision, data: structuredClone(cur.data), updated: cur.updated }
            : { revision: 0, data: null, updated: null },
        })
      }
      if (r.controls.get(client.seat) !== token) return fail('CONTROL_LOST', '控制权已交接')
      if ((cur?.revision ?? 0) !== body.revision) return fail('SAVE_CHANGED', '存档版本已变化')
      if (method === 'remove') {
        store.delete(slot)
        return send({ result: { ok: true } })
      }
      const serialized = JSON.stringify(body.data)
      if (!serialized || Buffer.byteLength(serialized) > 16384) return fail('SAVE_LIMIT', '单槽最多 16 KiB')
      if (!cur && store.size >= 16) return fail('SAVE_LIMIT', '最多 16 个存档槽')
      const next = { revision: (cur?.revision ?? 0) + 1, data: JSON.parse(serialized), updated: Date.now() }
      store.set(slot, next)
      return send({ result: next })
    }

    const id = body?.commandId
    if (!id || !client.seat) return fail('SPECTATOR', '观众不可操作')
    const prior = r.receipts.get(id)
    const pending = r.queue.find((q) => q.id === id)
    if (method === 'receipt') {
      return prior?.seat === client.seat ? send({ result: prior.result }) : fail('NO_RECEIPT', '未找到回执')
    }
    if (r.controls.get(client.seat) !== token) return fail('CONTROL_LOST', '控制权已交接')
    if (prior || pending) {
      const q = prior || pending
      if (JSON.stringify(body) !== JSON.stringify(q.body) || q.seat !== client.seat) return fail('ID_REUSED')
      return prior ? send({ result: q.result }) : q.waiters.push(send)
    }
    if (r.step.out.scores) return fail('ENDED', '对局已结束')
    const q = {
      id,
      seat: client.seat,
      body,
      controller: token,
      action: body.action,
      received: Date.now(),
      waiters: [send],
    }
    if (method === 'act' && body.window === r.window && r.step.state.phase === 'setup') {
      const step = run(driver, { op: 'act', state: r.step.state, seats: r.seats, seat: client.seat, action: body.action })
      if (step.error) return send(step)
      r.step = step
      r.window++
      commit(r, q)
      return publish(r)
    }
    if (method === 'input' && r.step.state.phase !== 'setup') {
      return r.queue.push(q)
    }
    fail('STALE_WINDOW', '局面已更新')
  } catch {
    fail('INVALID', '请求格式错误')
  }
}).listen(port, '127.0.0.1', () => console.log('画语接龙 · 本机试玩', origin))
