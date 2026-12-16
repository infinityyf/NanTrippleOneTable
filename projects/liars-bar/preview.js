// Zero-platform standalone multi-seat realtime + voice-matrix preview server (`npm start`).
// Open multiple tabs with ?seat=1, ?seat=2, ?seat=3, ?seat=4, or ?seat=spectator to test live sync!
import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import driver from './rules.js'
import { run } from './runtime.js'

const pack = JSON.parse(readFileSync('dist/release.json', 'utf8'))
const port = Number(process.env.PORT) || JSON.parse(readFileSync('preview.json', 'utf8')).port
const seats = [1, 2, 3, 4]
const bots = [2, 3, 4] // Seat 1 human + 3 AI patrons by default; any tab can also take over seats 2-4!

const names = { 1: '你 (1号)', 2: '黑牛阿杰', 3: '老猎犬', 4: '酒鬼阿猪' }
const playersMeta = seats.map((s, i) => ({
  id: 'p' + s,
  name: names[s],
  avatar: i,
  seat: s,
  ...(bots.includes(s) ? { bot: true } : {}),
}))

let snap = run(driver, { op: 'setup', seats, bots })
let win = 1
let running = false
let queue = []
const saves = new Map()
const sseClients = new Set()

function buildGameView(seat) {
  const idx = seat === null ? 0 : seats.indexOf(seat) + 1
  const me = seat === null ? { id: 'spec', name: '旁观者', avatar: 0, seat: null } : playersMeta[idx - 1]
  return {
    matchId: 'preview-match',
    roomId: 'preview-room',
    gameId: pack.manifest.id,
    version: pack.manifest.version,
    window: win,
    game: {
      ...pack.manifest,
      resourceFormat: pack.resources ? 1 : undefined,
      realtime: 1,
      voice: 1,
      bot: 1,
      minPlayers: driver.min,
      maxPlayers: driver.max,
    },
    me,
    players: playersMeta,
    status: snap.views[0].phase === 'finished' ? 'finished' : 'active',
    canAct: seat !== null,
    data: snap.views[idx] ?? snap.views[0],
    results: snap.out.scores ? seats.map((s, i) => ({ seat: s, score: snap.out.scores[i] })) : [],
  }
}

function broadcast() {
  for (const res of sseClients) {
    const gv = buildGameView(res.seat)
    const voiceIdx = res.seat === null ? -1 : seats.indexOf(res.seat)
    const canSpeak = voiceIdx >= 0 && Array.isArray(snap.voice?.rows?.[voiceIdx])
    res.write(`data: ${JSON.stringify({ view: gv, voice: { status: 'ready', canSpeak, transmitting: false, receiving: false }, matrix: snap.voice })}\n\n`)
  }
}

setInterval(() => {
  if (!running || snap.views[0].phase === 'finished') return
  const batch = queue.splice(0, queue.length)
  snap = run(driver, { op: 'frame', seats, state: snap.state, now: Date.now(), inputs: batch })
  win++
  broadcast()
}, 50)

const resourceMap = new Map()
for (const e of pack.resources?.entries ?? []) {
  resourceMap.set(e.path, join('dist', 'resources', e.sha256 + '.' + e.path.split('.').at(-1)))
}
const mime = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  webp: 'image/webp',
  png: 'image/png',
  ogg: 'audio/ogg',
}

const HOST_HTML = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>骗子酒馆 · 本地联调预览</title>
<style>html,body{margin:0;height:100%;background:#090808;color:#e8dcc6;font:12px system-ui;overflow:hidden;display:flex;flex-direction:column}
#bar{display:flex;gap:8px;align-items:center;padding:5px 10px;background:#141110;border-bottom:1px solid #3c3022;flex-wrap:wrap}
#bar a,#bar button{color:#e6c07b;background:#241c14;border:1px solid #59442a;border-radius:5px;padding:3px 8px;text-decoration:none;cursor:pointer;font-size:12px}
#vmat{margin-left:auto;font-family:ui-monospace,monospace;color:#9cc99b}
iframe{flex:1;border:0;width:100%}</style>
<div id="bar">
  <b>骗子酒馆 本地实时预览</b>
  <a href="?seat=1">1号席</a><a href="?seat=2">2号席</a><a href="?seat=3">3号席</a><a href="?seat=4">4号席</a><a href="?seat=spectator">旁观</a>
  <button id="rst">重置开桌</button>
  <span id="vmat">语音矩阵: 就绪</span>
</div>
<iframe id="f" src="/game/index.html"></iframe>
<script>
const sp = new URLSearchParams(location.search);
const seatParam = sp.get('seat') || '1';
const seat = seatParam === 'spectator' ? null : Number(seatParam);
const frame = document.getElementById('f');
let port = null, latest = null;
document.getElementById('rst').onclick = () => fetch('/api/reset', { method: 'POST' });
function post(msg) { if (port) port.postMessage(msg); }
window.addEventListener('message', (ev) => {
  if (ev.source !== frame.contentWindow || ev.data?.type !== 'nan.ready' || port) return;
  const ch = new MessageChannel();
  port = ch.port1;
  port.onmessage = async (msgEv) => {
    const { id, method, body } = msgEv.data || {};
    const reply = (result, error) => post({ type: 'reply', id, ...(error ? { error } : { result }) });
    if (method === 'view') return reply(latest);
    if (method === 'openVoice') return reply({ ok: true });
    if (method === 'back') return reply({ ok: true });
    if (method === 'read' || method === 'write' || method === 'list' || method === 'remove') {
      const r = await fetch('/api/save', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({ type: method, seat, ...body }) }).then(x => x.json());
      return reply(r);
    }
    if (method === 'act' || method === 'input') {
      const r = await fetch('/api/' + method, { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({ seat, action: body.action }) }).then(x => x.json());
      if (r.error) return reply(null, r.error);
      return reply(r);
    }
    reply({ ok: true });
  };
  frame.contentWindow.postMessage({ type: 'nan.connect', sdk: 1 }, location.origin, [ch.port2]);
  if (latest) post({ type: 'view', view: latest });
});
const es = new EventSource('/api/events?seat=' + encodeURIComponent(seatParam));
es.onmessage = (ev) => {
  const d = JSON.parse(ev.data);
  latest = d.view;
  post({ type: 'view', view: d.view });
  post({ type: 'voice', state: d.voice });
  const rows = (d.matrix?.rows || []).map((r, i) => 'S'+(i+1)+':'+(r ? '麦开' : '禁言')).join(' | ');
  document.getElementById('vmat').textContent = '语音(' + (d.matrix?.channel||'-') + '): ' + rows;
};
</script>`

const server = createServer(async (req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${port}`)
  if (u.pathname === '/favicon.ico') {
    res.writeHead(204)
    return res.end()
  }
  if (u.pathname === '/') {
    res.writeHead(200, { 'content-type': mime.html })
    return res.end(HOST_HTML)
  }
  if (u.pathname === '/config.js') {
    const manifestMap = Object.fromEntries(
      (pack.resources?.entries ?? []).map((e) => [e.path, `/assets/${e.path}`]),
    )
    res.writeHead(200, { 'content-type': mime.js })
    return res.end(
      `export default ${JSON.stringify(`http://127.0.0.1:${port}`)}\nexport const resources = ${JSON.stringify(manifestMap)}\n`,
    )
  }
  if (u.pathname === '/game/index.html') {
    res.writeHead(200, { 'content-type': mime.html })
    return res.end(pack.files['index.html'])
  }
  if (u.pathname === '/game/game.css') {
    res.writeHead(200, { 'content-type': mime.css })
    return res.end(pack.files['game.css'])
  }
  if (u.pathname === '/game/client.js') {
    res.writeHead(200, { 'content-type': mime.js })
    return res.end(pack.files['client.js'])
  }
  if (u.pathname.startsWith('/assets/')) {
    const lp = u.pathname.slice('/assets/'.length)
    const fp = resourceMap.get(lp)
    if (!fp || !existsSync(fp)) { res.writeHead(404); return res.end('Not found') }
    const ext = lp.split('.').at(-1)
    res.writeHead(200, { 'content-type': mime[ext] || 'application/octet-stream' })
    return res.end(readFileSync(fp))
  }
  if (u.pathname === '/api/events') {
    const sp = u.searchParams.get('seat')
    res.seat = sp === 'spectator' ? null : Number(sp || 1)
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    sseClients.add(res)
    req.on('close', () => sseClients.delete(res))
    broadcast()
    return
  }
  if (req.method === 'POST') {
    let raw = ''
    for await (const c of req) raw += c
    const body = raw ? JSON.parse(raw) : {}
    if (u.pathname === '/api/reset') {
      snap = run(driver, { op: 'setup', seats, bots })
      win = 1; running = false; queue = []
      broadcast()
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end('{"ok":true}')
    }
    if (u.pathname === '/api/act') {
      const next = run(driver, { op: 'act', seats, seat: body.seat, state: snap.state, action: body.action })
      if (next.error) {
        res.writeHead(200, { 'content-type': 'application/json' })
        return res.end(JSON.stringify({ error: next.error }))
      }
      snap = next
      win++
      if (snap.out.running) running = true
      broadcast()
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ commandId: 'ok', window: win, finished: false }))
    }
    if (u.pathname === '/api/input') {
      queue.push({ seat: body.seat, received: Date.now(), action: body.action })
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ commandId: 'ok', window: win, finished: false }))
    }
    if (u.pathname === '/api/save') {
      const k = `${body.seat}:${body.slot}`
      if (body.type === 'read') {
        const cur = saves.get(k) ?? { revision: 0, data: null, updated: null }
        res.writeHead(200, { 'content-type': 'application/json' })
        return res.end(JSON.stringify(cur))
      }
      if (body.type === 'write') {
        const next = { revision: (saves.get(k)?.revision ?? 0) + 1, data: body.data, updated: Date.now() }
        saves.set(k, next)
        res.writeHead(200, { 'content-type': 'application/json' })
        return res.end(JSON.stringify(next))
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end('{"ok":true}')
    }
  }
  res.writeHead(404); res.end('Not found')
})

server.listen(port, '127.0.0.1', () => {
  console.log(`《骗子酒馆》本地实时预览已启动：http://127.0.0.1:${port}/?seat=1`)
})
