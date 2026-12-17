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
  bots,
  botTimer,
  stamp = Date.now(),
  matchId
const receipts = new Map()
const reset = (n = driver.min, count = 0) => {
  if (
    !Number.isInteger(n) ||
    n < driver.min ||
    n > driver.max ||
    !Number.isInteger(count) ||
    count < 0 ||
    count >= n
  )
    throw Error()
  clearTimeout(botTimer)
  seats = Array.from({ length: n }, (_, i) => i + 1)
  bots = seats.slice(n - count)
  hostSeat = seats[0]
  step = run(driver, { op: 'setup', seats, bots, hostSeat })
  matchId = String(++stamp)
  receipts.clear()
  windowId = 1
}
function apply(seat, action) {
  const next = run(driver, { op: 'act', state: step.state, seats, seat, hostSeat, action })
  if (next.error) return next.error
  step = next
  stamp++
  if (!step.out.private) windowId++
  clearTimeout(botTimer)
  if (!step.out.scores && bots.length) botTimer = setTimeout(tick, 450)
}
// Only the local workbench schedules actions. Production scheduling belongs to the host.
function tick() {
  for (const seat of bots) {
    const view = step.views[seats.indexOf(seat) + 1]
    const { action } = run(driver, { op: 'bot', seats, seat, view })
    if (!action) continue
    const error = apply(seat, action)
    if (error) console.error('预览 AI 动作被拒绝', seat, action.type, error.code)
    return
  }
}
reset(4, 3)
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
        '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>卡坦岛 · 本机联调</title><body style="margin:0;background:#061e28;color:white;font:13px/36px system-ui;text-align:center"><span style="display:inline-block">本机试玩 <select aria-label="视角" id="seat"></select></span> <select id="count" aria-label="人数"><option value="3">3人</option><option value="4">4人</option><option value="5">5人</option><option value="6">6人</option></select> <select id="bots" aria-label="AI 数量"></select> <button>重新开局</button><iframe title="牌桌" style="display:block;width:100%;height:calc(100dvh - 36px);border:0" src="/index.html"></iframe><script type="module" src="/lab.js"></script></body></html>',
      )
  if (req.url === '/step' && req.method === 'POST' && req.headers.origin === origin) {
    try {
      let text = ''
      for await (const chunk of req) {
        text += chunk
        if (text.length > 32768) throw Error()
      }
      const { seat: requested, action, window, commandId, receipt, resetGame, ai } = JSON.parse(text)
      if (resetGame) reset(resetGame, ai)
      const seat = seats.includes(requested) && !bots.includes(requested) ? requested : null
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
          const rejected = apply(seat, action)
          if (rejected) return res.end(JSON.stringify({ error: rejected }))
          receipts.set(key, {
            body: text,
            result: { window: windowId, commandId, finished: !!step.out.scores },
          })
        }
      }
      const players = seats.map((s) => ({
        id: String(s),
        seat: s,
        name: s + ' 号位',
        avatar: s,
        ...(bots.includes(s) ? { bot: true } : {}),
      }))
      const scores = step.out.scores
      res.end(
        JSON.stringify({
          stamp,
          result: receipts.get(key)?.result,
          view: {
            matchId,
            roomId: 'local',
            gameId: pkg.manifest.id,
            game: { ...pkg.manifest, bot: pkg.contract.bot, minPlayers: driver.min, maxPlayers: driver.max },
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
