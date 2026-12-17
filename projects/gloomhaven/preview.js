// Local seat-switching workbench. No platform account or database.
import {route,resourceView,sendResource} from './sdk/resource-pack.mjs'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import driver from './rules.js'
import { run } from './runtime.js'
const pkg = JSON.parse(readFileSync('dist/release.json', 'utf8'))
const port = Number(process.env.PORT || JSON.parse(readFileSync('preview.json', 'utf8')).port)
const origin = 'http://127.0.0.1:' + port
let seats = [1]
let step, windowId, hostSeat
const reset = (count = seats.length) => {
  if(!Number.isInteger(count)||count<1||count>4)throw Error('席位数错误')
  seats = Array.from({length:count}, (_,i)=>i+1)
  hostSeat = 1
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
        '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>幽港迷城 · 本地试玩</title><body style="background:#080f14;color:#cfb796;margin:0;font:13px/34px system-ui">　试玩　<select aria-label="切换座位"></select>　<select id="count" aria-label="人数"><option value="1">单人</option><option value="2">双人</option><option value="3">三人</option><option value="4">四人</option></select> <select id="host" aria-label="转让房主"></select> <button>重新开局</button><iframe title="游戏" style="display:block;width:100%;height:calc(100dvh - 34px);border:0" src="/index.html"></iframe><script type="module" src="/lab.js"></script></body>',
      )
  if (req.url === '/step' && req.method === 'POST' && req.headers.origin === origin) {
    try {
      let text = ''
      for await (const chunk of req) {
        text += chunk
        if (text.length > 32768) throw Error()
      }
      const { seat, action, resetGame, count, transfer } = JSON.parse(text)
      if (resetGame) reset(count)
      if (transfer !== undefined) {
        if (transfer !== null && !seats.includes(transfer)) throw Error()
        hostSeat = transfer
      }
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
