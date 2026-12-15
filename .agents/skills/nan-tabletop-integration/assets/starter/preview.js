// Local two-seat workbench. No platform, account, database or network dependency.
import {route,resourceView,sendResource} from './sdk/resource-pack.mjs'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import driver from './rules.js'
import { run } from './runtime.js'
const pkg = JSON.parse(readFileSync('dist/release.json', 'utf8'))
const port = Number(process.env.PORT || JSON.parse(readFileSync('preview.json', 'utf8')).port)
const origin = 'http://127.0.0.1:' + port
const seats = Array.from({ length: driver.min }, (_, n) => n + 1)
let step, windowId, hostSeat = seats[0]
const reset = () => {
  step = run(driver, { op: 'setup', seats, hostSeat })
  windowId = 1
}
reset()
const media=resourceView(pkg.manifest.id,pkg.resources)
const pages = {
  ...pkg.files,
  'index.html':media.html(pkg.files['index.html']),
  'game.css':media.expand(pkg.files['game.css']??''),
  'config.js': media.module+'export default ' + JSON.stringify(origin),
  'lab.js': readFileSync('lab.js', 'utf8'),
}
const server = createServer(async (req, res) => {
  if (req.headers.host !== '127.0.0.1:' + port) return res.writeHead(403).end()
  if (req.url === '/favicon.ico') return res.writeHead(204).end()
  if (req.url === '/')
    return res
      .writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' })
      .end(
        '<meta charset="utf-8"><title>本机联调</title><body style="background:#183931;color:white;font:16px system-ui">单机联调　<select></select> 房主 <select id="host"></select> <button>重新开局</button><iframe style="display:block;width:100%;height:92vh;border:0;margin-top:10px" src="/index.html"></iframe><script type="module" src="/lab.js"></script></body>',
      )
  if (req.url === '/step' && req.method === 'POST' && req.headers.origin === origin) {
    try {
      let text = ''
      for await (const chunk of req) {
        text += chunk
        if (text.length > 32768) throw Error()
      }
      const { seat, action, resetGame, transfer } = JSON.parse(text)
      if (transfer !== undefined) {
        if (action || (transfer !== null && !seats.includes(transfer))) throw Error()
        hostSeat = transfer
      }
      if (resetGame) reset()
      if (action) {
        if (!seats.includes(seat) || step.out.scores) throw Error()
        const next = run(driver, { op: 'act', state: step.state, seats, seat, hostSeat, action })
        if (next.error) return res.end(JSON.stringify(next))
        step = next
        if (!step.out.private) windowId++
      }
      const players = seats.map((s) => ({ id: String(s), seat: s, name: s + ' 号位', avatar: s }))
      const scores = step.out.scores
      res.end(
        JSON.stringify({
          matchId: 'local',
          roomId: 'local',
          gameId: pkg.manifest.id,
          game: { ...pkg.manifest, minPlayers: driver.min, maxPlayers: driver.max },
          version: pkg.manifest.version,
          me: players.find((p) => p.seat === seat) ?? { id: '0', seat: null, name: '观众', avatar: 0 },
          players,
          hostSeat,
          window: windowId,
          canAct: seats.includes(seat) && !scores,
          status: scores ? 'finished' : 'active',
          data: step.views[seats.indexOf(seat) + 1],
          results: scores ? seats.map((s, i) => ({ seat: s, score: scores[i] })) : [],
        }),
      )
    } catch {
      res.writeHead(400).end()
    }
    return
  }
  const resource=route.exec(req.url)
  if(resource&&resource[1]===pkg.manifest.id)return sendResource(req,res,'dist/resources',resource[2],media.keys.get(resource[2]))
  const file = req.url.slice(1)
  if (!Object.hasOwn(pages, file)) return res.writeHead(404).end()
  res.writeHead(200, {
    'Content-Type':
      { js: 'text/javascript', html: 'text/html', css: 'text/css' }[file.split('.').pop()] + ';charset=utf-8',
  })
  res.end(pages[file])
})
server.listen(port, '127.0.0.1', () => console.log(pkg.manifest.name, origin))
