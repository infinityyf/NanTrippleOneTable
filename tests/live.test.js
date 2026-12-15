import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { WebSocket } from 'ws'
import { platform } from '../server/app.js'
import { IDLE_MS } from '../server/rooms.js'
import { createRuntime, execute } from '../server/runtime.js'
import { dispatch } from '../server/lobby.js'
import { install } from '../server/catalog.js'
import { createRoom, until } from './voice-lab.js'

async function connect(app, match, user, modern = true) {
  const messages = []
  const ws = new WebSocket(
    app.origin.replace('http', 'ws') + '/api/v1/live?match=' + match.matchId,
    modern ? ['nan.live.v2'] : [],
    { origin: app.origin, headers: { cookie: user.cookie } },
  )
  ws.on('message', (raw) => messages.push(JSON.parse(raw)))
  await once(ws, 'open')
  await until(() => messages.length)
  const send = (body) => ws.send(JSON.stringify(body))
  const views = () => messages.filter((m) => m.type === 'snapshot').map((m) => m.view)
  const current = () => views().at(-1)
  if (modern) {
    assert.equal(messages[0].push, 1)
    send({ type: 'watch', controller: user.controller, push: 1 })
    await until(current)
  } else assert.deepEqual(messages[0], { type: 'sync' })
  return { messages, views, ws, current, send }
}

test('回合制直接推送按席脱敏，私密动作同窗口、心跳、旧客户端、接管与撤权', async (t) => {
  const tmp = mkdtempDisposableSync(join(tmpdir(), 'nan-live-'))
  const app = platform({ path: join(tmp.path, 'test.sqlite'), port: 15671, gamePort: 15672 })
  t.after(async () => {
    await app.close()
    tmp.remove()
  })
  const game = { id: 'push-lab', version: '1.0.0' }
  const worker = `
    const {seats,seat,state={n:0,hand:{}},action}=globalThis.nanInput
    const out={}
    if(action?.secret){
      state.hand[seat]=action.secret
      out.private=true
    }else if(action){
      state.n++
      if(action.finish)out.scores=seats.map(()=>0)
    }
    console.log(JSON.stringify({state,out,views:[null,...seats].map(s=>({n:state.n,hand:state.hand[s]??null}))}))
  `
  app.db.transaction(() =>
    install(
      app.db,
      {
        manifest: {
          ...game,
          name: '测试',
          genre: '测试',
          description: '测试',
          driver: 'push-lab-v1',
          sdk: 1,
        },
        worker,
        files: { 'index.html': 'test', 'client.js': 'test' },
        contract: { min: 2, max: 2, action: {}, view: {} },
      },
      { seed: true },
    ),
  )
  await app.start()
  const {
    users: [a, b, observer],
    match,
    roomId,
  } = await createRoom(app, 2, 'push', 1, game)
  const x = await connect(app, match, a)
  const y = await connect(app, match, b)
  const z = await connect(app, match, observer)
  const legacy = await connect(app, match, b, false)
  const activity = () => app.db.one('SELECT last_activity t FROM rooms WHERE id=?', roomId).t
  const stamp = activity()
  assert.equal(x.current().canAct, true)
  assert.equal(z.current().canAct, false)
  assert.equal(z.current().me.seat, null)
  x.send({ type: 'ping', seq: 1 })
  await until(() => x.messages.find((m) => m.type === 'pong' && m.seq === 1))
  assert.equal(activity(), stamp)
  const command = (action) => ({
    ...match,
    window: 1,
    commandId: randomUUID(),
    controller: a.controller,
    action,
  })
  const secret = command({ secret: 'pear' })
  const base = [y, z].map((c) => c.views().length)
  await a.call('matches/act', secret)
  await until(() => x.current().data.hand === 'pear')
  assert.equal(x.current().window, 1)
  assert.deepEqual(
    [y, z].map((c) => c.views().length),
    base,
  )
  await a.call('matches/act', secret)
  const count = legacy.messages.length
  await a.call('matches/act', command({ public: true }))
  await until(() => [x, y, z].every((c) => c.current().window === 2) && legacy.messages.length > count)
  assert.deepEqual(legacy.messages.at(-1), { type: 'sync' })
  for (const c of [y, z, legacy]) assert.ok(!JSON.stringify(c.messages).includes('pear'))
  await a.reclaim()
  await until(() => !x.current().canAct)
  assert.equal(x.current().window, 2)
  x.send({ type: 'watch', push: 1, controller: a.controller })
  await until(() => x.current().canAct)
  const closed = once(y.ws, 'close')
  await b.call('logout', { all: true })
  assert.equal((await closed)[0], 4001)
  await a.call('matches/act', { ...command({ finish: true }), window: 2 })
  await until(() => z.current().status === 'finished')
  assert.equal(z.current().data.hand, null)
  assert.equal(z.current().results.length, 2)
  // Released or revoked membership must force an authoritative HTTP check.
  app.db.run('UPDATE rooms SET last_activity=? WHERE id=?', Date.now() - IDLE_MS - 1, roomId)
  app.sweep()
  await until(() => z.messages.some((m) => m.type === 'sync' && m.recover))
  await observer.call('matches/view', match, 410)
})

test('房主席位随转让同步，观众无权，在途旧房主动作不能提交', async (t) => {
  const tmp = mkdtempDisposableSync(join(tmpdir(), 'nan-host-'))
  const app = platform({ path: join(tmp.path, 'test.sqlite'), port: 15673, gamePort: 15674 })
  t.after(async () => {
    await app.close()
    tmp.remove()
  })
  const game = { id: 'host-lab', version: '1.0.0' }
  const worker = `
    const {op, seat, hostSeat, seats, state = { original:hostSeat }} = globalThis.nanInput
    if(op==='act' && seat!==hostSeat) console.log(JSON.stringify({error:{code:'HOST_ONLY',message:'仅房主'}}))
    else {
      if(op==='act')state.chosenBy=seat
      console.log(JSON.stringify({state,out:{},views:[null,...seats].map(()=>state)}))
    }`
  app.db.transaction(() =>
    install(app.db, {
      manifest: { ...game, name: '测试', genre: '测试', description: '测试', driver: 'host-lab-v1', sdk: 1 },
      worker,
      files: { 'index.html': 'test', 'client.js': 'test' },
      contract: { min: 2, max: 2, action: {}, view: {} },
    }, { seed: true }),
  )
  await app.start()
  const { users, match } = await createRoom(app, 2, 'seat', 1, game)
  const [a, b, watcher] = users
  const ids = await Promise.all(users.map(async u => (await u.call('state')).me.id))
  const clients = await Promise.all(users.map(u => connect(app, match, u)))
  const expectHost = async seat => {
    await until(() => clients.every(c => c.current().hostSeat === seat))
    for (const [i, u] of users.entries()) {
      const v = await u.call('matches/view', { ...match, controller: u.controller })
      assert.equal(v.hostSeat, seat)
      assert.equal(v.window, 1)
      assert.equal(v.data.original, 1)
      assert.equal(v.canAct, i < 2)
      assert.ok(!ids.some(id => JSON.stringify(v).includes(id)))
    }
  }
  const transfer = async (from, i) =>
    from.call('rooms/transfer', { ...(await from.guard()), userId: ids[i] })
  const command = user => ({
    ...match, controller: user.controller, window: 1, commandId: randomUUID(), action: { hostSeat: 1 },
  })
  await expectHost(1)
  const actor = app.db.one('SELECT uid,session FROM participants WHERE match=? AND seat=1', match.matchId)
  const attempts = []
  const transact = createRuntime(app.db, {
    run: async (source, input, options) => {
      attempts.push(input.hostSeat)
      const result = await execute(source, input, options)
      if (attempts.length === 1) await transfer(a, 1)
      return result
    },
  })
  const bdy = command(a)
  await assert.rejects(
    transact(compute => dispatch({
      db: app.db, compute, op: 'matches/act', b: bdy, key: actor.session, user: actor.uid,
      now: Date.now(), notify: { room: () => assert.fail('old host committed') },
    })),
    { code: 'HOST_ONLY' },
  )
  assert.deepEqual(attempts, [1, 2])
  await expectHost(2)
  assert.equal((await a.call('matches/act', command(a), 409)).error.code, 'HOST_ONLY')
  await transfer(b, 2)
  await expectHost(null)
  assert.equal((await b.call('matches/act', command(b), 409)).error.code, 'HOST_ONLY')
  await transfer(watcher, 1)
  await expectHost(2)
  await b.call('matches/act', command(b))
  await until(() => clients.every(c => c.current().data.chosenBy === 2))
  for (const c of clients) c.ws.close()
})
