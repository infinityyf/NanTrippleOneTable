import { route, resourceView, sendResource } from './sdk/resource-pack.mjs'
import { createServer } from 'node:http'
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
  'game.css': media.expand(pkg.files['game.css'] ?? ''),
  'config.js': media.module + 'export default ' + JSON.stringify(origin),
  'lab.js': readFileSync('lab.js', 'utf8'),
}
let seats, step, windowId, match, receipts, running, inputs, bots
function reset(n = 8, human = 1) {
  seats = Array.from({ length: n }, (_, i) => i + 1)
  bots = seats.slice(human)
  step = run(driver, { op: 'setup', seats, bots, hostSeat: 1 })
  receipts = new Map()
  inputs = []
  windowId = 1
  running = false
  match = crypto.randomUUID()
}
reset()
setInterval(() => {
  if (!running) return
  const out = driver.frame(step.state, { inputs, now: Date.now(), hostSeat: 1 })
  inputs = []
  step.out = out
  if (out.scores) running = false
}, 50)
function processStep({ seat, method, body = {}, resetGame, human }) {
  if (Number.isInteger(resetGame) && resetGame >= 4 && resetGame <= 12)
    reset(resetGame, human === 0 ? resetGame : 1)
  const command = body.commandId
  if (method === 'back') return { ok: true }
  if (method === 'receipt') return receipts.get(command) || { error: { code: 'NO_RECEIPT', message: '没有回执' } }
  if (['act', 'input'].includes(method)) {
    if (receipts.has(command)) return receipts.get(command)
    if (!seats.includes(seat) || bots.includes(seat) || step.out.scores)
      return { error: { code: 'CONTROL_LOST', message: '当前没有控制权' } }
    if (method === 'act') {
      if (running || body.window !== windowId) return { error: { code: 'STALE_WINDOW', message: '请刷新后重试' } }
      const next = run(driver, { op: 'act', state: step.state, seat, seats, hostSeat: 1, action: body.action })
      if (next.error) return next
      step = next
      windowId++
      running = !!next.out.running
    } else if (running) inputs.push({ seat, received: Date.now(), action: body.action })
    const result = { commandId: command, window: windowId, finished: false }
    receipts.set(command, result)
    if (receipts.size > 1024) receipts.delete(receipts.keys().next().value)
    return result
  }
  const players = seats.map((s) => ({
    seat: s,
    id: String(s),
    name: ['白桃', '青柠', '橘子', '小麦', '雪团', '栗子', '阿蓝', '苏打', '松子', '可可', '小雨', '椰青'][s - 1],
    avatar: s % 8,
    ...(bots.includes(s) ? { bot: true } : {}),
  }))
  const scores = step.out.scores
  const me = players.find((p) => p.seat === seat) ?? { id: '0', seat: null, name: '观众', avatar: 0 }
  return {
    matchId: match,
    roomId: 'local',
    gameId: pkg.manifest.id,
    game: { ...pkg.manifest, minPlayers: 4, maxPlayers: 12, realtime: 1, bot: 1 },
    version: pkg.manifest.version,
    me,
    players,
    hostSeat: 1,
    window: windowId,
    canAct: !!me.seat && !me.bot && !scores,
    status: scores ? 'finished' : 'active',
    data: driver.project(step.state, me.seat),
    results: scores ? seats.map((s, i) => ({ seat: s, score: scores[i] })) : [],
  }
}
createServer(async (req, res) => {
  if (req.headers.host !== '127.0.0.1:' + port) return res.writeHead(403).end()
  if (req.url === '/favicon.ico') return res.writeHead(204).end()
  if (req.url === '/')
    return res
      .writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' })
      .end(
        '<meta name="viewport" content="width=device-width,initial-scale=1"><title>鹅鸭杀 · 本机试玩</title><body style="margin:0;background:#081826;color:#cce;font:13px system-ui"><div style="height:36px;display:flex;align-items:center;gap:6px;padding:0 6px">试玩<select id="seat"></select><select id="n"></select><select id="bots"><option value="1">陪练</option><option value="0">手动切席</option></select><button>重开</button></div><iframe style="display:block;width:100%;height:calc(100dvh - 36px);border:0" src="/index.html"></iframe><script type="module" src="/lab.js"></script></body>',
      )
  if (req.url === '/step' && req.method === 'POST' && req.headers.origin === origin) {
    try {
      let text = ''
      for await (const chunk of req) {
        text += chunk
        if (text.length > 32768) throw Error()
      }
      return res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify(processStep(JSON.parse(text))))
    } catch (e) {
      console.error(e)
      return res.writeHead(400).end()
    }
  }
  const resource = route.exec(req.url)
  if (resource && resource[1] === pkg.manifest.id)
    return sendResource(req, res, 'dist/resources', resource[2], media.keys.get(resource[2]))
  const file = req.url.slice(1)
  if (!Object.hasOwn(pages, file)) return res.writeHead(404).end()
  res
    .writeHead(200, {
      'Content-Type':
        { js: 'text/javascript', html: 'text/html', css: 'text/css' }[file.split('.').pop()] + ';charset=utf-8',
    })
    .end(pages[file])
}).listen(port, '127.0.0.1', () => console.log(pkg.manifest.name, origin))
