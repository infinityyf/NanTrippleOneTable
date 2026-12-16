// Local two-seat workbench. No platform, account, database or network dependency.
import { route, resourceView, sendResource } from './sdk/resource-pack.mjs'
import { createRuleLogger } from './sdk/log.js'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import driver from './rules.js'
import { run } from './runtime.js'
const pkg = JSON.parse(readFileSync('dist/release.json', 'utf8'))
const port = Number(process.env.PORT || JSON.parse(readFileSync('preview.json', 'utf8')).port)
const origin = 'http://127.0.0.1:' + port
const seats = Array.from({ length: driver.min }, (_, n) => n + 1)
let step,
  windowId,
  hostSeat = seats[0]
const collect = (fn) => {
  const entries = []
  const log = createRuleLogger({
    level: 'debug',
    maxPerRun: 32,
    sink: (frame) => {
      entries.push({ ts: Date.now(), side: 'rule', ...frame })
      console.error('NAN_LOG', JSON.stringify(frame))
    },
  })
  return { result: fn(log), entries }
}
const reset = () => {
  const { result, entries } = collect((log) => run(driver, { op: 'setup', seats, hostSeat }, { log }))
  step = result
  windowId = 1
  return entries
}
reset()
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
        '<meta charset="utf-8"><title>本机联调</title><body style="background:#183931;color:white;font:16px system-ui;margin:8px">单机联调　<select></select> 房主 <select id="host"></select> <button id="reset">重新开局</button> <details id="logbox" style="display:inline-block;margin-left:12px"><summary style="cursor:pointer">日志 (<span id="logcount">0</span>)</summary><div style="position:fixed;left:8px;right:8px;bottom:8px;max-height:34vh;overflow:auto;background:#101c19;border:1px solid #3c6b5e;padding:8px;font:12px/1.5 ui-monospace,monospace;z-index:10"><div style="margin-bottom:6px"><button id="logclear" type="button">清空</button> <button id="logcopy" type="button">复制 JSONL</button></div><pre id="logs" style="margin:0;white-space:pre-wrap"></pre></div></details><iframe style="display:block;width:100%;height:90vh;border:0;margin-top:8px" src="/index.html"></iframe><script type="module" src="/lab.js"></script></body>',
      )
  if (req.url === '/step' && req.method === 'POST' && req.headers.origin === origin) {
    try {
      let text = ''
      for await (const chunk of req) {
        text += chunk
        if (text.length > 32768) throw Error()
      }
      const { seat, action, resetGame, transfer } = JSON.parse(text)
      let logs = []
      if (transfer !== undefined) {
        if (action || (transfer !== null && !seats.includes(transfer))) throw Error()
        hostSeat = transfer
      }
      if (resetGame) logs = logs.concat(reset())
      if (action) {
        if (!seats.includes(seat) || step.out.scores) throw Error()
        const runOut = collect((log) =>
          run(driver, { op: 'act', state: step.state, seats, seat, hostSeat, action }, { log }),
        )
        logs = logs.concat(runOut.entries)
        if (runOut.result.error) return res.end(JSON.stringify({ ...runOut.result, _logs: logs }))
        step = runOut.result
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
          _logs: logs,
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
