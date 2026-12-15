import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { packet } from '../server/packages.js'
import { install } from '../server/catalog.js'

const worker = `
function run({op,seats,inputs=[],state={n:0},action={}}){
 const out={}
 if(op==='act') out.running=true
 if(op==='frame') {
  state.n++
  for(const {action} of inputs) {
    if(action.end) out.scores=seats.map(()=>0)
    else Object.assign(state,action)
  }
 }
 const voice=state.invalid?null:{channel:state.meeting?'meeting':'floor',
   rows:seats.map(s=>s===state.mute?null:seats.map(t=>s===t || (!state.meeting && t===state.far)?0:75))}
 return {voice,out,state,views:[null,...seats].map(()=>({n:state.n}))}
}
if(globalThis.nanInput.op==='stream')globalThis.nanFrame=run
else console.log(JSON.stringify(run(globalThis.nanInput)))`
export const game = { id: 'audio-lab', version: '1.0.0' }
export function seed(db) {
  const pack = packet.parse({
    format: 1,
    manifest: {
      ...game,
      driver: 'audio-lab-v1',
      name: '隔离测试',
      genre: '测试',
      description: '测试',
      sdk: 1,
    },
    files: {
      'index.html': '<script type="module" src="/client.js"></script>',
      'client.js':
        "import {connect} from '/sdk/client.js';import host from '/config.js';window.api=connect({host,onView:v=>window.view=v,onVoice:v=>window.voice=v})",
    },
    worker,
    contract: { min: 2, max: 12, realtime: 1, voice: 1, view: {}, action: {} },
  })
  db.transaction(() => install(db, pack, { seed: true }))
}
export async function until(check) {
  for (let n = 0; n < 200; n++) {
    if (await check()) return
    await delay(20)
  }
  assert.fail('voice timeout: ' + check)
}
export async function createRoom(app, n, prefix = 'lab', extra = 0, selection = game) {
  const users = []
  let roomId, token
  for (let i = 0; i < n + extra; i++) {
    const user = { login: prefix + i }
    user.call = async (op, body, status = 200) => {
      const res = await fetch(app.origin + '/api/v1/' + op, {
        headers: { cookie: user.cookie || '', origin: app.origin, 'content-type': 'application/json' },
        ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      })
      if (res.headers.has('set-cookie')) user.cookie = res.headers.get('set-cookie').split(';')[0]
      const data = await res.json()
      assert.equal(res.status, status, op + ' ' + JSON.stringify(data))
      return data
    }
    user.guard = async () => ({ roomId, revision: (await user.call('state')).room.revision })
    await user.call('register', { login: user.login, name: user.login, password: 'only-for-lab' })
    if (!i) {
      roomId = (await user.call('rooms/create', { game: selection })).roomId
      token = (await user.call('rooms/invite', { roomId, uses: n + extra - 1 })).token
    } else {
      await user.call('invites/accept', { token })
      if (i < n) await user.call('rooms/seat', { ...(await user.guard()), seat: i + 1 })
    }
    users.push(user)
  }
  const [host] = users
  const match = await host.call('rooms/start', await host.guard())
  for (const user of users) {
    user.reclaim = async () => Object.assign(user, await user.call('matches/claim', match))
    await user.reclaim()
    user.ws = async (kind, controller = user.controller) => {
      const ws = new WebSocket(
        app.origin.replace('http', 'ws') + '/api/v1/' + kind + '?match=' + match.matchId,
        { origin: app.origin, headers: { cookie: user.cookie } },
      )
      ws.messages = []
      ws.audio = []
      ws.on('message', (b, binary) => (binary ? ws.audio.push(b) : ws.messages.push(JSON.parse(b))))
      await once(ws, 'open')
      ws.send(JSON.stringify(kind === 'live' ? { type: 'watch', controller } : { controller }))
      await until(
        () =>
          ws.messages.some((m) => m.type === (kind === 'live' ? 'snapshot' : 'grant')) || ws.readyState === 3,
      )
      return ws
    }
  }
  const start = async (action = { start: true }) =>
    host.call('matches/act', {
      ...match,
      controller: host.controller,
      window: 1,
      commandId: randomUUID(),
      action,
    })
  const input = async (ws, action, controller = host.controller) => {
    const commandId = randomUUID()
    ws.send(JSON.stringify({ type: 'input', controller, commandId, action }))
    await until(() => ws.messages.find((m) => m.commandId === commandId)?.result)
  }
  return { match, users, roomId, input, start }
}
