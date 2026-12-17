// Local 3–6 seat workbench. No platform, account, database or network dependency.
import { route, resourceView, sendResource } from './sdk/resource-pack.mjs'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import driver from './rules.js'
import { run } from './runtime.js'
const pkg = JSON.parse(readFileSync('dist/release.json', 'utf8'))
const port = Number(process.env.PORT || JSON.parse(readFileSync('preview.json', 'utf8')).port)
const origin = 'http://127.0.0.1:' + port
let step,
  windowId,
  seats,
  hostSeat,
  stamp = Date.now(),
  matchId
const receipts = new Map()
const reset = (n = driver.min) => {
  if (!Number.isInteger(n) || n < driver.min || n > driver.max) throw Error()
  seats = Array.from({ length: n }, (_, i) => i + 1)
  hostSeat = seats[0]
  step = run(driver, { op: 'setup', seats, hostSeat })
  matchId = String(++stamp)
  receipts.clear()
  windowId = 1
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
  if (req.url === '/stamp') return res.end(String(stamp))
  if (req.url === '/')
    return res
      .writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' })
      .end(
        '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>卡坦岛 · 本机联调</title><body style="margin:0;background:#061e28;color:white;font:13px/36px system-ui;text-align:center">本机试玩　<select aria-label="视角" id="seat"></select>　<select id="count" aria-label="人数"><option value="3">3人</option><option value="4">4人</option><option value="5">5人</option><option value="6">6人</option></select> <button>重新开局</button><iframe title="牌桌" style="display:block;width:100%;height:calc(100dvh - 36px);border:0" src="/index.html"></iframe><script type="module" src="/lab.js"></script></body></html>',
      )
  if (req.url === '/step' && req.method === 'POST' && req.headers.origin === origin) {
    try {
      let text = ''
      for await (const chunk of req) {
        text += chunk
        if (text.length > 32768) throw Error()
      }
      const { seat, action, window, commandId, receipt, resetGame } = JSON.parse(text)
      if (resetGame) reset(resetGame)
      const error = (code, message) => res.end(JSON.stringify({ error: { code, message } }))
      const key = seat + '/' + (receipt || commandId)
      const old = receipts.get(key)
      if (receipt)
        return old ? res.end(JSON.stringify({ result: old.result })) : error('NO_RECEIPT', '没有回执')
      if (action) {
        if (!seats.includes(seat) || !commandId) return error('INVALID', '无效席位或指令')
        if (old) {
          if (old.body !== text) return error('ID_REUSED', '请勿重复使用命令号')
        } else {
          if (window !== windowId || step.out.scores) return error('STALE_WINDOW', '局面已更新')
          const next = run(driver, { op: 'act', state: step.state, seats, seat, hostSeat, action })
          if (next.error) return res.end(JSON.stringify(next))
          step = next
          stamp++
          if (!step.out.private) windowId++
          receipts.set(key, {
            body: text,
            result: { window: windowId, commandId, finished: !!step.out.scores },
          })
        }
      }
      const players = seats.map((s) => ({ id: String(s), seat: s, name: s + ' 号位', avatar: s }))
      const scores = step.out.scores
      res.end(
        JSON.stringify({
          stamp,
          result: receipts.get(key)?.result,
          view: {
            matchId,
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
          },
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
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'",
  )
  res.writeHead(200, {
    'Content-Type':
      { js: 'text/javascript', html: 'text/html', css: 'text/css' }[file.split('.').pop()] + ';charset=utf-8',
  })
  res.end(pages[file])
})
server.listen(port, '127.0.0.1', () => console.log(pkg.manifest.name, origin))
