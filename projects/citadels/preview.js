// Local multi-seat workbench with 2-7 player selector & auto-bot play mode.
import { route, resourceView, sendResource } from './sdk/resource-pack.mjs'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import driver from './rules.js'
import { run } from './runtime.js'

const pkg = JSON.parse(readFileSync('dist/release.json', 'utf8'))
const port = Number(process.env.PORT || JSON.parse(readFileSync('preview.json', 'utf8')).port)
const origin = 'http://127.0.0.1:' + port

let playerCount = 4
let autoBots = false
let seats = []
let step, windowId, hostSeat

const reset = (count = playerCount) => {
  playerCount = Math.min(driver.max, Math.max(driver.min, Number(count) || 4))
  seats = Array.from({ length: playerCount }, (_, n) => n + 1)
  hostSeat = seats[0]
  const bots = autoBots ? seats.slice(1) : []
  step = run(driver, { op: 'setup', seats, hostSeat, bots })
  windowId = 1
}
reset(4)

const media = resourceView(pkg.manifest.id, pkg.resources)
const pages = {
  ...pkg.files,
  'index.html': media.html(pkg.files['index.html']),
  'game.css': media.expand(pkg.files['game.css'] ?? ''),
  'config.js': media.module + 'export default ' + JSON.stringify(origin),
  'lab.js': readFileSync('lab.js', 'utf8'),
}

const server = createServer(async (req, res) => {
  if (req.headers.host !== '127.0.0.1:' + port) return res.writeHead(403).end()
  if (req.url === '/favicon.ico') return res.writeHead(204).end()
  if (req.url === '/')
    return res
      .writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' })
      .end(
        '<meta charset="utf-8"><title>富饶之城 · 本机联调台</title><body style="margin:0;padding:8px 12px;background:#102a21;color:#f4ead5;font:14px system-ui">单机联调　人数 <select id="count"><option value="2">2人</option><option value="3">3人</option><option value="4" selected>4人</option><option value="5">5人</option><option value="6">6人</option><option value="7">7人</option></select>　视角 <select id="seat"></select>　房主 <select id="host"></select>　<label style="cursor:pointer"><input id="autoBot" type="checkbox"> AI自动托管其他席</label>　<button id="botStep">AI 走当前步</button>　<button id="follow">跟随行动席</button>　<button id="reset">重新开局</button><iframe style="display:block;width:100%;height:92vh;border:0;margin-top:8px;border-radius:8px" src="/index.html"></iframe><script type="module" src="/lab.js"></script></body>',
      )

  if (req.url === '/step' && req.method === 'POST' && req.headers.origin === origin) {
    try {
      let text = ''
      for await (const chunk of req) {
        text += chunk
        if (text.length > 32768) throw Error()
      }
      const { seat, action, resetGame, count, transfer, botStep, setAutoBots } = JSON.parse(text)
      if (typeof setAutoBots === 'boolean') autoBots = setAutoBots
      if (transfer !== undefined) {
        if (action || (transfer !== null && !seats.includes(transfer))) throw Error()
        hostSeat = transfer
      }
      if (resetGame || count !== undefined) reset(count ?? playerCount)
      if (botStep && !step.out.scores) {
        const activeSeat = step.views[0].activeSeat
        if (seats.includes(activeSeat)) {
          const activeView = step.views[seats.indexOf(activeSeat) + 1]
          const botRes = run(driver, { op: 'bot', seats, seat: activeSeat, view: activeView })
          if (botRes.action) {
            const next = run(driver, { op: 'act', state: step.state, seats, seat: activeSeat, hostSeat, action: botRes.action })
            if (next.error) return res.end(JSON.stringify(next))
            step = next
            if (!step.out.private) windowId++
          }
        }
      }
      if (action) {
        if (!seats.includes(seat) || step.out.scores) throw Error()
        const next = run(driver, { op: 'act', state: step.state, seats, seat, hostSeat, action })
        if (next.error) return res.end(JSON.stringify(next))
        step = next
        if (!step.out.private) windowId++
      }
      const viewSeat = seats.includes(seat) ? seat : -1
      const players = seats.map((s) => ({
        id: String(s),
        seat: s,
        name: autoBots && s !== 1 ? '机器人 ' + s : s + ' 号位',
        avatar: s,
        ...(autoBots && s !== 1 ? { bot: true } : {}),
      }))
      const scores = step.out.scores
      res.end(
        JSON.stringify({
          matchId: 'local',
          roomId: 'local',
          gameId: pkg.manifest.id,
          game: { ...pkg.manifest, minPlayers: driver.min, maxPlayers: driver.max, bot: 1 },
          version: pkg.manifest.version,
          me: players.find((p) => p.seat === viewSeat) ?? { id: '0', seat: null, name: '观众', avatar: 0 },
          players,
          hostSeat,
          window: windowId,
          canAct: seats.includes(viewSeat) && !scores && !(autoBots && viewSeat !== 1),
          status: scores ? 'finished' : 'active',
          data: step.views[viewSeat === -1 ? 0 : seats.indexOf(viewSeat) + 1],
          results: scores ? seats.map((s, i) => ({ seat: s, score: scores[i] })) : [],
        }),
      )
    } catch {
      res.writeHead(400).end()
    }
    return
  }

  const resource = route.exec(req.url)
  if (resource && resource[1] === pkg.manifest.id)
    return sendResource(req, res, 'dist/resources', resource[2], media.keys.get(resource[2]))
  const file = req.url.slice(1)
  if (!Object.hasOwn(pages, file)) return res.writeHead(404).end()
  res.writeHead(200, {
    'Content-Type':
      { js: 'text/javascript', html: 'text/html', css: 'text/css' }[file.split('.').pop()] + ';charset=utf-8',
  })
  res.end(pages[file])
})

server.listen(port, '127.0.0.1', () => console.log(pkg.manifest.name, origin))
