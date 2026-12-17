import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { advance, plan } from '../server/operations.js'
import { execute } from '../server/runtime.js'
import { game, lab, other } from './update-lab.js'
import { createRoom, until } from './voice-lab.js'

const at = (n) => ({ ...game, version: n + '.0.0' })
const view = ({ users: [a], match }) => a.call('matches/view', { ...match, controller: a.controller })
const play = (room, action) => ({
  ...room.match,
  controller: room.users[0].controller,
  commandId: randomUUID(),
  window: 1,
  action,
})
async function checkVersion(room, n) {
  const v = await view(room)
  assert.equal(v.game.version, at(n).version)
  assert.equal(v.data.rule, v.game.version)
  assert(v.canAct)
  return v
}
test('定时检查和开发者签名检查连续发布，原局、语音、观众、跨游戏、重连、结算后再开', async (t) => {
  const { app, db, prepare, close } = await lab(15620)
  t.after(close)
  assert.equal(await prepare(1, other.id)(), 0)
  const b = await createRoom(app, 2, 'beta', 0, other)
  const room = await createRoom(app, 2, 'first', 1, game)
  const [a, p, spec] = room.users
  const live = await a.ws('live'),
    watch = await spec.ws('live')
  await room.start()
  const x = await a.ws('voice'),
    y = await p.ws('voice')
  const grant = x.messages[0].grant
  const sockets = [live, watch, x, y]
  async function probe() {
    assert(sockets.every((ws) => ws.readyState === 1))
    const packet = Buffer.alloc(60, 1)
    packet.writeUInt32BE(grant)
    packet.writeUInt32BE(Date.now() >>> 0, 4)
    const count = y.audio.length
    x.send(packet)
    await until(() => y.audio.length === count + 1)
    await room.input(live, { move: true })
    await checkVersion(room, 1)
    assert.equal(x.messages.filter((m) => m.type === 'grant').length, 1)
    assert(watch.messages.filter((m) => m.view).every((m) => m.view.data.seat === null))
  }
  await probe()
  const v2 = prepare(2)
  assert.equal(await v2('poll'), 0)
  assert.equal(await v2('poll'), 0)
  assert.equal(plan(db, game.id).revision, 3)
  assert.equal(plan(db, game.id).mode, 'online')
  advance(db, Date.now() + 601000)
  assert.equal(db.one('SELECT count(*) n FROM maintenance_plans').n, 0)
  await probe()
  const second = await createRoom(app, 2, 'second', 0, at(2))
  await checkVersion(second, 2)
  assert.equal(await prepare(3)('developer'), 0)
  await probe()
  await checkVersion(second, 2)
  const third = await createRoom(app, 2, 'third', 0, at(3))
  await checkVersion(third, 3)
  const rejoined = await p.ws('live')
  assert.equal(rejoined.messages.find((m) => m.view).view.data.rule, '1.0.0')
  assert.equal((await view(b)).game.id, other.id)
  await b.start()
  await b.input(await b.users[0].ws('live'), { end: true })
  assert.equal((await view(b)).status, 'finished')
  await room.input(live, { end: true })
  assert.equal((await view(room)).status, 'finished')
  const next = await a.call('rooms/start', await a.guard())
  assert.equal((await a.call('matches/view', next)).version, '3.0.0')
  assert.equal(db.one('SELECT count(*) n FROM matches WHERE termination IS NOT NULL').n, 0)
  assert.deepEqual(db.all('PRAGMA foreign_key_check'), [])
})

test('切换恰好穿过规则计算，重试及回执只能有一次提交，下一局保留机器人', async (t) => {
  const begun = Promise.withResolvers(),
    go = Promise.withResolvers()
  const runtime = {
    run: async (worker, input, opts) => {
      if (input.op === 'act') {
        begun.resolve()
        await go.promise
      }
      return execute(worker, input, opts)
    },
  }
  const { app, prepare, db, close } = await lab(15622, { runtime })
  t.after(close)
  const room = await createRoom(app, 2, 'race', 0, game)
  const a = room.users[0],
    cmd = play(room, { move: 1 })
  const response = a.call('matches/act', cmd)
  await Promise.race([begun.promise, response])
  try {
    assert.equal(await prepare(2)(), 0)
  } finally {
    go.resolve()
  }
  const ack = await response
  assert.deepEqual(await a.call('matches/act', cmd), ack)
  assert.deepEqual(await a.call('matches/receipt', { ...room.match, commandId: cmd.commandId }), ack)
  assert.equal((await view(room)).data.n, 1)
  await a.call('matches/act', { ...play(room, { end: true }), window: ack.window })
  await a.call('rooms/bot', { ...(await a.guard()), seat: 3, add: true })
  const next = await a.call('rooms/start', await a.guard())
  assert.equal((await a.call('matches/view', next)).version, '2.0.0')
  assert.equal(db.one('SELECT seat FROM room_bots WHERE room=?', room.roomId).seat, 3)
})

test('高负载推迟和重试、存档不兼容、签名包损坏、上线健康失败回退，旧局仍可操作', async (t) => {
  const { app, prepare, db, trial, close } = await lab(15624)
  t.after(close)
  const room = await createRoom(app, 2, 'safe', 0, game)
  const run = prepare(2)
  trial.overloaded = () => true
  assert.equal(await run('developer'), 1)
  const detail = () => db.one('SELECT detail FROM delivery_jobs').detail
  assert.equal(detail(), 'LOCAL_LOAD')
  assert.equal(plan(db, game.id).releases.length, 1)
  trial.overloaded = () => false
  assert.equal(await run('retry'), 0)
  assert.equal(await prepare(3, game.id, { saveSchema: 2, reads: [1, 2] })(), 0)
  assert.equal(detail(), 'SAVE_OVERLAP')
  assert.equal(plan(db, game.id).current, '2.0.0')
  assert.equal(await prepare(4)('poll', { downloadAutomatic: async () => Buffer.from('changed') }), 1)
  assert.equal(detail(), 'BAD_SIGNATURE')
  assert.equal(await prepare(5)('poll', { healthy: async (_, version) => version !== '5.0.0' }), 1)
  assert.equal(detail(), 'POST_CHECK')
  assert.equal(plan(db, game.id).current, '2.0.0')
  await checkVersion(room, 1)
  await room.start()
  await room.input(await room.users[0].ws('live'), { move: 1 })
  assert.equal(db.one('SELECT count(*) n FROM maintenance_plans').n, 0)
})

test('开局计算期间切换，丢弃旧版计算结果，按最新版本只开一局', { timeout: 20000 }, async (t) => {
  const begun = Promise.withResolvers()
  const go = Promise.withResolvers()
  let setups = 0
  const runtime = {
    run: async (worker, input, opts) => {
      if (input.op === 'setup' && ++setups === 1) {
        begun.resolve()
        await go.promise
      }
      return execute(worker, input, opts)
    },
  }
  const { app, db, prepare, close } = await lab(15626, { runtime })
  t.after(close)
  const starting = createRoom(app, 2, 'setup', 0, game)
  await Promise.race([begun.promise, starting])
  try {
    assert.equal(await prepare(2)('developer'), 0)
  } finally {
    go.resolve()
  }
  const room = await starting
  await checkVersion(room, 2)
  assert.equal(setups, 2)
  assert.equal(db.one('SELECT count(*) n FROM matches').n, 1)
})

test('上线后检查失败，回退只改变新局入口，期间已开的两代对局均可继续', async (t) => {
  const { app, prepare, db, close } = await lab(15628)
  t.after(close)
  const first = await createRoom(app, 2, 'old', 0, game)
  let second
  const healthy = async (id, version) => {
    if (version !== '2.0.0') return true
    second = await createRoom(app, 2, 'new', 0, at(2))
    return false
  }
  assert.equal(await prepare(2)('developer', { healthy }), 1)
  assert.equal(db.one('SELECT state FROM delivery_jobs').state, 'rolled-back')
  assert.equal(plan(db, game.id).current, '1.0.0')
  await first.start({ move: true })
  await second.start({ move: true })
  await checkVersion(first, 1)
  await checkVersion(second, 2)
  await checkVersion(await createRoom(app, 2, 'back', 0, game), 1)
})

test('无法双向读档时等待原局正常结束，保留房间并由队列重新核验', async (t) => {
  const { app, prepare, db, close } = await lab(15632)
  t.after(close)
  const room = await createRoom(app, 2, 'save', 0, game)
  const promote = prepare(2, game.id, { saveSchema: 2, reads: [1, 2] })
  assert.equal(await promote('developer'), 0)
  assert.equal(db.one('SELECT state FROM delivery_jobs').state, 'waiting')
  await checkVersion(room, 1)
  await room.start({ end: true })
  assert.equal(await promote('retry'), 0)
  assert.equal(plan(db, game.id).current, '2.0.0')
  assert.equal(plan(db, game.id).rooms, 1)
})
