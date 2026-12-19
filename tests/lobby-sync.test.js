import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as settle } from 'node:timers/promises'
import { createLobbySync } from '../web/network/lobby.js'
import { applyRoomChange } from '../web/network/room.js'
import { WebSocket } from 'ws'
import { install } from '../server/catalog.js'
import { canNotifyPeople } from '../server/people.js'
import { gamePage } from '../web/game-connection.js'
import { platform } from '../server/app.js'
import { seed, game, until } from './voice-lab.js'

function harness() {
  const reads = [], states = [], writes = [], catalogs = [], errors = [], rooms = []
  const sync = createLobbySync({
    state: value => states.push(value),
    onRoom: room => rooms.push(room),
    failure: () => errors.push(1),
    counts: () => {},
    catalog: () => {},
  }, (op, body, options) => {
    const job = { ...Promise.withResolvers(), op, body, options }
    if (op === 'state') reads.push(job)
    else if (op === 'games/status') catalogs.push(job)
    else writes.push(job)
    return job.promise
  })
  return { sync, reads, states, writes, catalogs, errors, rooms }
}

test('双通道去重，迟到的快照不覆盖新聊天或座位，断档补读', async () => {
  const { sync, reads, writes, states, rooms } = harness()
  const room = { id: 'a', members: [{ id: 'u', seat: 1 }], messages: [], revision: 11 }
  const initial = sync.refresh()
  reads[0].resolve({ room })
  await initial
  const inFlight = sync.refresh()
  const sent = sync.mutate('rooms/chat', { roomId: 'a', text: 'hi' })
  const update = { kind: 'chat', roomId: 'a', previous: null, message: { id: 55, text: 'hi' } }
  sync.refresh({ type: 'room', update })
  writes[0].resolve({ ok: true, update })
  await sent
  assert.equal(rooms.length, 1)
  sync.refresh({ type: 'room', update: { kind: 'seat', roomId: 'a', uid: 'u', seat: 2, previous: 11, revision: 18 } })
  reads[1].resolve({ room })
  await inFlight
  assert.deepEqual(states.at(-1).room, rooms.at(-1))
  assert.equal(rooms.at(-1).members[0].seat, 2)
  assert.deepEqual(rooms.at(-1).messages, [update.message])
  assert.equal(reads.length, 2)
  const repair = sync.refresh({ type: 'room', update: { ...update, previous: 60, message: { id: 90 } } })
  assert.equal(reads.length, 3)
  reads[2].resolve({ room: null })
  await repair
  assert.equal(states.at(-1).room, null)
  assert.equal(applyRoomChange({ ...room, id: 'different' }, update), null)
  assert.equal(applyRoomChange(room, { kind: 'bots', roomId: 'a', previous: 12, revision: 13, bots: [] }), null)
})

test('只保留本房最近 60 条，允许全站消息编号不连续和重复回执', () => {
  let room = { id: 'a', messages: [] }
  for (let i = 1; i <= 70; i++) {
    const update = { kind: 'chat', roomId: 'a', previous: (i - 1) * 3 || null, message: { id: i * 3 } }
    room = applyRoomChange(room, update)
    assert.equal(applyRoomChange(room, update), room)
  }
  assert.equal(room.messages.length, 60)
  assert.equal(room.messages[0].id, 33)
})

test('操作回执不等待连续通知的后台读取，最后一次通知仍补读', async () => {
  const { sync, reads, writes, states } = harness()
  const done = sync.mutate('rooms/seat', { seat: 2 })
  for (let i = 0; i < 12; i++) sync.refresh({ type: 'sync' })
  assert.equal(reads.length, 0)
  writes[0].resolve({ ok: true })
  await settle()
  assert.equal(reads.length, 1)
  for (let i = 0; i < 12; i++) sync.refresh({ type: 'sync' })
  reads[0].resolve({ n: 1 })
  await done
  assert.equal(reads.length, 2)
  assert.equal(sync.busy, true)
  sync.refresh({ type: 'counts', gameCounts: [3] })
  reads[1].resolve({ n: 2, gameCounts: [1] })
  await settle()
  assert.deepEqual(states, [{ n: 1 }, { n: 2, gameCounts: [3] }])
  assert.equal(sync.busy, false)
})

test('建房成功立即展示，迟到读取和后台超时不能覆盖成功回执或重放建房', async () => {
  const { sync, reads, writes, states, errors } = harness()
  sync.refresh()
  let snapshot
  const done = sync.mutate('rooms/create', {}, result => { snapshot = result.room })
  assert.equal(writes[0].options.representation, true)
  writes[0].resolve({ room: { id: 'new' } })
  await done
  assert.deepEqual(snapshot, { id: 'new' })
  reads[0].resolve({ room: null })
  reads[1].reject(Error('timeout'))
  await settle()
  assert.deepEqual(errors, [1])
  assert.deepEqual(states, [])
  assert.equal(writes.length, 1)
})

test('前台恢复取代旧请求，目录失效独立刷新', async () => {
  const { sync, reads, catalogs, states, errors } = harness()
  sync.refresh()
  sync.refresh({ type: 'catalog' })
  const latest = sync.refresh({ type: 'resume' })
  assert.equal(catalogs.length, 2)
  reads[1].resolve({ n: 2 })
  await latest
  reads[0].reject(Error('aborted'))
  await settle()
  assert.deepEqual(states, [{ n: 2 }])
  assert.deepEqual(errors, [])
  assert.equal(reads.length, 2)
})

test('预连接和进局按同一发布版本生成独立来源', () => {
  const bundleId = 'a'.repeat(32)
  const item = { id: 'example', bundleId, resourceFormat: 1 }
  assert.equal(gamePage(item, { gameOrigin: 'http://localhost:4311' }),
    'http://' + bundleId + '.game-example.localhost:4311/index.html')
  assert.equal(gamePage(item, { gameOrigin: 'https://g.example.com', bundlePrefix: 'b-' }),
    'https://b-' + bundleId + '.g.example.com/index.html')
  assert.equal(gamePage({ entry: 'https://example.org/v1/' }, { gameOrigin: 'https://g.example.com' }),
    'https://example.org/v1/')
})

test('建房快照与同一会话的 state 一致，旧请求保留原返回格式', async t => {
  const app = platform({ port: 15963, gamePort: 15964, path: ':memory:' })
  t.after(() => app.close())
  seed(app.db)
  await app.start()
  const headers = { origin: app.origin, 'content-type': 'application/json' }
  async function post(op, body) {
    const res = await fetch(app.origin + '/api/v1/' + op, { method: 'POST', headers, body: JSON.stringify(body) })
    assert.equal(res.status, 200)
    if (res.headers.has('set-cookie')) headers.cookie = res.headers.get('set-cookie').split(';')[0]
    return res.json()
  }
  await post('register', { login: 'roomsync', name: 'room', password: 'only-for-lab' })
  const legacy = await post('rooms/create', {})
  assert.deepEqual(Object.keys(legacy).sort(), ['code', 'roomId'])
  headers.prefer = 'return=representation'
  const result = await post('rooms/create', { game, fromRoomId: legacy.roomId })
  const state = await (await fetch(app.origin + '/api/v1/state', { headers })).json()
  assert.equal(result.room.id, result.roomId)
  assert.equal(result.room.members[0].seat, 1)
  assert.deepEqual(result.room, state.room)
})

test('同房增量只发给协商过的大厅，旧端补读，开局控制仅给本席', async t => {
  const app = platform({ port: 15967, gamePort: 15968, path: ':memory:' })
  t.after(() => app.close())
  const selected = { id: 'seat-lab', version: '1.0.0' }
  app.db.transaction(() => install(app.db, {
    manifest: { ...selected, driver: 'seat-v1', name: '房间测试', description: '测试', genre: '测试', sdk: 1 },
    contract: { min: 1, max: 4, bot: 1, action: {}, view: {} },
    files: { 'index.html': 'test', 'client.js': 'test' },
    worker: 'console.log(JSON.stringify({state:{},out:{},views:[{},...nanInput.seats.map(()=>({}))]}))',
  }, { seed: true }))
  await app.start()
  async function account(login) {
    const headers = { origin: app.origin, 'content-type': 'application/json' }
    async function call(op, body, prefer = 'return=representation') {
      const response = await fetch(app.origin + '/api/v1/' + op, {
        headers: { ...headers, prefer },
        ...(body && { method: 'POST', body: JSON.stringify(body) }),
      })
      if (response.headers.has('set-cookie')) headers.cookie = response.headers.get('set-cookie').split(';')[0]
      assert.equal(response.status, 200, op)
      return response.json()
    }
    await call('register', { login, name: login, password: 'only-for-lab' })
    async function connect(modern = true) {
      const ws = new WebSocket(app.origin.replace('http', 'ws') + '/api/v1/live',
        modern ? ['nan.live.v2', 'nan.room.v1'] : 'nan.live.v2', { origin: app.origin, headers })
      t.after(() => ws.close())
      const events = []
      ws.on('message', data => events.push(JSON.parse(data)))
      await until(() => events.length)
      assert.deepEqual(events[0], { type: 'sync', push: 1 })
      return events
    }
    return { call, connect }
  }
  const host = await account('host1'), guest = await account('guest1'), outsider = await account('outsider1')
  const { roomId } = await host.call('rooms/create', { game: selected })
  const { token } = await host.call('rooms/invite', { roomId })
  await guest.call('invites/accept', { token })
  const legacy = await guest.connect(false)
  const live = await guest.connect()
  const away = await outsider.connect()
  const guard = async () => ({ roomId, revision: (await host.call('state')).room.revision })
  const seat = await guest.call('rooms/seat', { ...await guard(), seat: 2 })
  const bot = await host.call('rooms/bot', { ...await guard(), seat: 3, add: true })
  assert.equal(bot.update.bots[0].seat, 3)
  const chat = await host.call('rooms/chat', { roomId, text: 'hello' })
  await until(() => live.filter(e => e.type === 'room').length === 3)
  assert.deepEqual(live.filter(e => e.type === 'room').map(e => e.update), [seat.update, bot.update, chat.update])
  assert.equal(legacy.some(e => e.type === 'room'), false)
  assert(legacy.filter(e => e.type === 'sync').length >= 4)
  assert(!away.some(e => e.type === 'room'))
  await host.call('rooms/bot', { ...await guard(), seat: 3, add: false })
  const { matchId, controller } = await host.call('rooms/start', await guard(), 'nan-claim-if-free')
  assert(controller)
  assert((await host.call('matches/view', { matchId, controller })).canAct)
  assert(!(await guest.call('matches/view', { matchId, controller })).canAct)
  assert.equal((await host.call('matches/claim', { matchId, ifFree: true })).controller, null)
  assert(!JSON.stringify(live).includes(controller))
  await host.call('matches/abort', { matchId })
  await host.call('rooms/seat', { ...await guard(), seat: null })
  const spectator = await host.call('rooms/start', await guard(), 'nan-claim-if-free')
  assert.deepEqual(Object.keys(spectator), ['matchId'])
  const uid = (await host.call('state')).me.id
  assert(canNotifyPeople(app.db, uid, spectator.matchId))
  await host.call('matches/abort', spectator)
  assert(!canNotifyPeople(app.db, uid, spectator.matchId))
})
