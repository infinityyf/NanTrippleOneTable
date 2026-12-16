import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { WebSocket } from 'ws'
import { platform } from '../server/app.js'
import { install } from '../server/catalog.js'
import { packet } from '../server/packages.js'
import { verifyRelease } from '../server/preflight.js'
import { stream } from '../server/runtime.js'

const game = { id: 'clock-test', version: '1.0.0' }
const worker = `
function run({op,state={tick:0,n:0},inputs=[],seats,hostSeat}){
 const out={}
 if(op==='act')out.running=true
 if(op==='frame'){
   if(inputs.length && hostSeat!==1)throw Error('missing authoritative host')
   state.tick++
   for(const input of inputs){
     if(Object.keys(input).sort().join()!=='action,received,seat')throw Error('untrusted context')
     state.n++
     if(input.action.done)out.scores=[12,15]
   }
 }
 return {state,out,views:[{tick:state.tick},...seats.map(seat=>({...state,seat}))]}
}
if(globalThis.nanInput.op==='stream')globalThis.nanFrame=run
else console.log(JSON.stringify(run(globalThis.nanInput)))
`
const candidate = packet.parse({
  format: 1,
  manifest: { ...game, name: '测试', genre: '测试', description: '测试', sdk: 1, driver: 'test-v1' },
  files: { 'index.html': 'test', 'client.js': 'test' },
  worker,
  contract: { min: 2, max: 2, realtime: 1, action: {}, view: {} },
})
async function until(check) {
  for (let i = 0; i < 150; i++) {
    if (await check()) return
    await delay(30)
  }
  assert.fail('clock timeout')
}

test('独立时钟、并发输入、席位私密投影、幂等、接管、重启与原子结算', async (t) => {
  const sandbox = mkdtempDisposableSync(join(tmpdir(), 'nan-clock-'))
  const settings = {
    port: 14751,
    gamePort: 14752,
    path: join(sandbox.path, 'test.db'),
  }
  let app = platform(settings)
  t.after(async () => {
    await app.close()
    sandbox.remove()
  })
  app.db.transaction(() => install(app.db, candidate, { seed: true }))
  await verifyRelease(app.db, game.id, game.version)
  await app.start()
  const client = async (login) => {
    let cookie = ''
    const request = async (op, body, status = 200) => {
      const res = await fetch(app.origin + '/api/v1/' + op, {
        headers: { origin: app.origin, cookie, connection: 'close', 'content-type': 'application/json' },
        ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      })
      if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
      const data = await res.json()
      assert.equal(res.status, status, op + ' ' + JSON.stringify(data))
      return data
    }
    request.room = async () => (await request('state')).room
    request.guard = async () => {
      const { id, revision } = await request.room()
      return { roomId: id, revision }
    }
    await request('register', { login, name: login, password: 'test-only-42' })
    request.live = async (matchId, controller) => {
      const messages = []
      const ws = new WebSocket(app.origin.replace('http', 'ws') + '/api/v1/live?match=' + matchId, {
        origin: app.origin,
        headers: { cookie },
      })
      ws.on('message', (raw) => messages.push(JSON.parse(raw)))
      await once(ws, 'open')
      const send = (body) => ws.send(JSON.stringify(body))
      send({ type: 'watch', controller })
      await until(() => messages.some((m) => m.type === 'snapshot'))
      return { messages, send: (body) => send({ type: 'input', controller, ...body }) }
    }
    return request
  }
  const a = await client('host'),
    b = await client('viewer')
  const { roomId } = await a('rooms/create', { game })
  const { token } = await a('rooms/invite', { roomId })
  await b('invites/accept', { token })

  await b('rooms/seat', { ...(await b.guard()), seat: 2 })
  const match = await a('rooms/start', await a.guard())
  const ca = await a('matches/claim', match),
    cb = await b('matches/claim', match)
  const va = await a('matches/view', { ...match, ...ca })
  assert.equal(va.game.realtime, 1)
  const x = await a.live(match.matchId, ca.controller),
    y = await b.live(match.matchId, cb.controller)
  const start = { ...match, ...ca, commandId: randomUUID(), action: { start: true }, window: va.window }
  await a('matches/act', start)
  await a('matches/act', { ...start, commandId: randomUUID() }, 409)
  const cmd = { commandId: randomUUID(), action: { move: 1 } }
  x.send(cmd)
  x.send(cmd)
  y.send(cmd)
  const acks = (x) => x.messages.filter((r) => r.type === 'inputAck')
  await until(() => acks(x).length === 2 && acks(y).length === 1)
  assert.deepEqual(acks(x)[0], acks(x)[1])
  assert.ok(acks(y)[0].result.window)
  assert.deepEqual(await a('matches/receipt', { ...match, commandId: cmd.commandId }), acks(x)[0].result)
  const views = (x) => x.messages.filter((r) => r.type === 'snapshot').map((r) => r.view)
  await until(() => views(x).at(-1).data.tick > 4)
  assert.equal(views(x).at(-1).data.n, 2)
  assert.ok(views(x).every((v) => v.data.seat === 1))
  assert.ok(views(y).every((v) => v.data.seat === 2))
  x.send({ ...cmd, action: { move: 2 } })
  await until(() => acks(x).length === 3)
  assert.equal(acks(x)[2].error.code, 'ID_REUSED')
  const next = await a('matches/claim', match)
  x.send({ ...cmd, commandId: randomUUID() })
  await until(() => acks(x).length === 4)
  assert.equal(acks(x)[3].error.code, 'CONTROL_LOST')
  const tick = views(x).at(-1).data.tick
  await app.close()
  app = platform(settings)
  await app.start()
  await until(async () => (await a('matches/view', match)).data.tick > tick)
  const z = await a.live(match.matchId, next.controller)
  z.send({ commandId: randomUUID(), action: { done: true } })
  await until(() => views(z).at(-1).status === 'finished')
  assert.deepEqual(
    views(z)
      .at(-1)
      .results.map((p) => p.score),
    [12, 15],
  )
  assert.equal(app.db.one('SELECT count(*) n FROM match_clocks').n, 0)
})

test('异常帧隔离与超时回收', async () => {
  for (const worker of [
    'globalThis.nanFrame=()=>{while(true){}}',
    'globalThis.nanFrame=()=>({state:{},views:[{},{}],out:{private:true}})',
  ]) {
    const child = stream(worker, { timeout: 280 })
    try {
      await assert.rejects(child.run({ op: 'frame', seats: [1] }))
    } finally {
      child.close()
    }
  }
})

test('长帧仅复用相同的上一帧，输入字段顺序不变，旧请求重试会重新传输', async (t) => {
  const worker = `
    globalThis.nanFrame = (req) => {
      req.state.tick++
      return {state:req.state,views:[{}, {keys:Object.keys(req)}],out:{}}
    }
  `
  const live = stream(worker)
  t.after(() => live.close())
  const req = {
    op: 'frame',
    seats: [1],
    state: { tick: 0, map: '水'.repeat(16000) },
    inputs: [],
    now: 100,
  }
  const start = live.inputBytes
  const first = await live.run(req)
  const full = live.inputBytes
  const second = await live.run({
    ...req,
    state: structuredClone(first.state),
    now: 150,
  })
  const delta = live.inputBytes - full
  assert.ok(full - start >= 48000 && delta > 0 && delta < 200)
  assert.deepEqual(second.views[1].keys, Object.keys(req))
  assert.equal(first.state.tick, 1)
  assert.equal(second.state.tick, 2)
  const retry = await live.run(req)
  assert.ok(live.inputBytes - full - delta >= 48000)
  assert.deepEqual(retry, first)
  // The match scheduler passes the committed JSON alongside a null placeholder.
  const fromDB = { ...req, state: null }
  const startDB = live.inputBytes
  assert.deepEqual(await live.run(fromDB, JSON.stringify(first.state)), second)
  assert.ok(live.inputBytes - startDB < 200)
  const rollback = await live.run(fromDB, JSON.stringify(req.state))
  assert.deepEqual(rollback, first)
  assert.ok(live.inputBytes - startDB >= 48000)
})
