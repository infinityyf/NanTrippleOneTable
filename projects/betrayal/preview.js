// Loopback-only SDK harness. Not part of the release and never accepts a remote connection.
import { route, resourceView, sendResource } from './sdk/resource-pack.mjs'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import driver from './rules.js'
import { run } from './runtime.js'
import { reveal, chart } from './engine/haunts.js'
import { bring } from './engine/map.js'
import { take } from './engine/core.js'
const pkg = JSON.parse(readFileSync('dist/release.json', 'utf8'))
const port = Number(process.env.PORT || JSON.parse(readFileSync('preview.json', 'utf8')).port)
const origin = 'http://127.0.0.1:' + port,
  tables = new Map()
const media = resourceView(pkg.manifest.id, pkg.resources)
const pages = {
  ...pkg.files,
  'index.html': media.html(pkg.files['index.html']),
  'game.css': media.expand(pkg.files['game.css']),
  'config.js': media.module + 'export default ' + JSON.stringify(origin),
  'lab.js': readFileSync('lab.js', 'utf8'),
}
const html =
  '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>山中小屋 · 本地试玩</title><body style="margin:0;background:#091420"><iframe title="山中小屋" style="display:block;width:100%;height:100dvh;border:0" src="/index.html"></iframe><script type="module" src="/lab.js"></script></body>'
function table(q) {
  const get = (k) => Number(q.get(k)),
    id = q.get('table') || 'home'
  if (!/^[a-z0-9_-]{1,28}$/i.test(id)) throw Error()
  if (!tables.has(id)) {
    if (tables.size >= 16) {
      const free = [...tables.values()].find((x) => !x.clients.size)
      if (!free) throw Error()
      tables.delete(free.id)
    }
    const total = get('players') || 3,
      count = get('humans') || 1,
      demo = get('demo')
    if (
      ![3, 4, 5, 6].includes(total) ||
      !Number.isInteger(count) ||
      count < 1 ||
      count > total ||
      !Number.isInteger(demo) ||
      demo < 0 ||
      demo > 50
    )
      throw Error()
    const seats = Array.from({ length: total }, (_, i) => i + 1),
      bots = seats.slice(count)
    const players = seats.map((seat) => ({
      id: 'local-' + seat,
      seat,
      name: bots.includes(seat)
        ? ['阿槐', '雾灯', '小满', '北辰', '沙棠'][seat - count - 1]
        : count === 1
          ? '夜行者'
          : '玩家 ' + seat,
      avatar: seat,
      bot: bots.includes(seat),
    }))
    const t = {
      id,
      seats,
      bots,
      players,
      demo,
      clients: new Set(),
      window: 0,
      receipts: new Map(),
      hostSeat: 1,
    }
    tables.set(id, t)
    reset(t)
  }
  const t = tables.get(id)
  const seat = get('seat') || 1
  if (seat !== -1 && (!t.seats.includes(seat) || t.bots.includes(seat))) throw Error()
  return [t, seat]
}
function reset(t) {
  clearTimeout(t.timer)
  t.timer = null
  t.receipts.clear()
  t.step = run(driver, { op: 'setup', seats: t.seats, bots: t.bots, hostSeat: t.hostSeat })
  t.start = t.window + 1
  notify(t)
}
function notify(t) {
  t.window++
  for (const res of t.clients) res.write('data: ' + t.window + '\n\n')
  schedule(t)
}
function schedule(t) {
  if (!t.clients.size || t.timer || t.step.out.scores) return
  const { state } = t.step
  if (state.phase === 'draft' && t.seats.some((i) => !t.bots.includes(i) && !state.people[i].hero)) return
  const seat = t.bots.find((i) => t.step.views[i].actions.length)
  if (!seat) return
  t.timer = setTimeout(
    () => {
      t.timer = null
      if (!t.clients.size) return
      const { action } = run(driver, { op: 'bot', view: t.step.views[seat], seat })
      if (action) act(t, seat, action)
    },
    state.phase === 'draft' ? 460 : 850,
  )
}
function act(t, seat, action) {
  const { seats, hostSeat } = t
  if (!seats.includes(seat) || t.step.out.scores) throw Error()
  const was = t.step.state.phase
  let step = run(driver, { op: 'act', seats, hostSeat, seat, action, state: t.step.state })
  if (step.error) return step
  if (t.demo && was === 'draft' && step.state.phase === 'explore') {
    const s = step.state,
      roomId = Object.keys(chart).find((id) => Object.values(chart[id]).includes(t.demo))
    const card = Object.keys(chart[roomId]).find((id) => chart[roomId][id] === t.demo)
    const tile = bring(s, roomId)
    if (tile) s.people[1].at = tile.id
    take(s, s.people[1], 'omen', card)
    s.omens = 1
    reveal(s, t.demo, 1)
    step = run(driver, { op: 'view', state: step.state, seats, hostSeat })
  }
  t.step = step
  notify(t)
  return { window: t.window, finished: !!step.out.scores }
}
function view(t, seat) {
  const { players, step } = t,
    scores = step.out.scores
  return {
    matchId: t.id + '-' + t.start,
    roomId: t.id,
    gameId: pkg.manifest.id,
    game: { ...pkg.manifest, minPlayers: driver.min, maxPlayers: driver.max },
    version: pkg.manifest.version,
    me: players.find((p) => p.seat === seat) ?? { id: '0', seat: null, name: '观众', avatar: 0 },
    players,
    hostSeat: t.hostSeat,
    window: t.window,
    canAct: t.seats.includes(seat) && !scores,
    status: scores ? 'finished' : 'active',
    data: step.views[Math.max(seat, 0)],
    results: scores ? t.seats.map((s, i) => ({ seat: s, score: scores[i] })) : [],
  }
}
const server = createServer(async (req, res) => {
  try {
    if (req.headers.host !== '127.0.0.1:' + port) return res.writeHead(403).end()
    const { pathname: path, searchParams: q } = new URL(req.url, origin)
    if (path === '/favicon.ico') return res.writeHead(204).end()
    if (path === '/') return res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' }).end(html)
    if (path === '/events' && req.method === 'GET') {
      const [t] = table(q)
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
      t.clients.add(res)
      res.write('data: ' + t.window + '\n\n')
      res.on('close', () => t.clients.delete(res))
      schedule(t)
      return
    }
    if (path === '/step' && req.method === 'POST' && req.headers.origin === origin) {
      let text = ''
      for await (const chunk of req) {
        text += chunk
        if (text.length > 16384) throw Error()
      }
      const [t, seat] = table(q),
        { method, body = {} } = JSON.parse(text)
      const key = seat + '/' + body.commandId
      let result
      if (method === 'back' && seat === 1) reset(t)
      else if (method === 'act' && seat > 0 && typeof body.commandId === 'string') {
        result = t.receipts.get(key)
        if (!result) {
          result =
            body.window === t.window
              ? act(t, seat, body.action)
              : { error: { code: 'STALE', message: '局面已变更' } }
          if (!result.error) {
            t.receipts.set(key, result)
            if (t.receipts.size > 256) t.receipts.delete(t.receipts.keys().next().value)
          }
        }
      } else if (method === 'receipt') result = t.receipts.get(key) || { error: { message: '没有这条操作' } }
      else if (method !== 'view') result = { error: { message: '本机试玩仅限房主重开，语音需在平台开启' } }
      return res
        .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        .end(JSON.stringify({ view: view(t, seat), result }))
    }
    const resource = route.exec(path)
    if (resource && resource[1] === pkg.manifest.id)
      return sendResource(req, res, 'dist/resources', resource[2], media.keys.get(resource[2]))
    const file = path.slice(1)
    if (!Object.hasOwn(pages, file)) return res.writeHead(404).end()
    res.writeHead(200, {
      'Content-Type':
        { js: 'text/javascript', html: 'text/html', css: 'text/css' }[file.split('.').pop()] + ';charset=utf-8',
    })
    res.end(pages[file])
  } catch {
    res.writeHead(400).end()
  }
})
server.listen(port, '127.0.0.1', () => console.log(pkg.manifest.name, origin))
