import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { platform } from '../server/app.js'
import { install } from '../server/catalog.js'
import { playBot } from '../server/matches.js'
import { scheduleBots } from '../server/bots.js'
import { createRuntime, execute } from '../server/runtime.js'
import { packet } from '../server/packages.js'
import { verifyRelease } from '../server/preflight.js'

const game = { id: 'bot-test', version: '1.0.0' }
const worker = `
const {op, seat, seats, action, view} = globalThis.nanInput
if (op === 'bot') {
  if (Object.keys(globalThis.nanInput).sort().join() !== 'op,seat,seats,view' ||
      view.hand !== seat * 10 || 'secret' in view) throw Error('wrong projection')
  console.log(JSON.stringify({action: view.chosen ? null : {pick:view.hand}}))
} else {
  const state = globalThis.nanInput.state ?? {secret:'hidden', picks:{}}
  let out = {}
  if (op === 'act') {
    if (state.picks[seat] || action.pick !== seat * 10) throw Error()
    state.picks[seat] = action.pick
    out = seats.every(s=>state.picks[s]) ? {scores:seats.map(s=>state.picks[s])} : {private:true}
  }
  console.log(JSON.stringify({state,views:[{},...seats.map(s=>({hand:s*10,chosen:!!state.picks[s]}))],out}))
}`
const candidate = packet.parse({
  format: 1,
  manifest: { ...game, name: '测试', genre: '测试', description: '测试', sdk: 1, driver: 'test-v1' },
  files: { 'index.html': 'test', 'client.js': 'test' },
  worker,
  contract: { min: 2, max: 4, bot: 1, action: { type: 'object' }, view: { type: 'object' } },
})
async function until(check) {
  for (let i = 0; i < 150; i++) {
    if (await check()) return
    await delay(40)
  }
  assert.fail('timed out waiting for bot')
}

test('机器人独立席位、并发保护、私密动作、重启续局及回房', async (t) => {
  const sandbox = mkdtempDisposableSync(join(tmpdir(), 'nan-bots-'))
  const settings = {
    port: 14741,
    gamePort: 14742,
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
    return request
  }
  const a = await client('host'),
    b = await client('viewer')
  const { roomId } = await a('rooms/create', { game })
  const { token } = await a('rooms/invite', { roomId })
  await b('invites/accept', { token })
  const modify = async (seat, add, status) => b('rooms/bot', { ...(await b.guard()), seat, add }, status)
  await modify(5, true, 409)
  await modify(1, true, 409)
  await modify(1, false, 409)
  const old = await a.guard()
  await modify(4, true)
  await a('rooms/seat', { ...old, seat: 4 }, 409)
  await a('rooms/seat', { ...(await a.guard()), seat: 4 }, 409)
  await modify(4, false)
  await modify(4, true)
  await modify(3, true)
  const r = await a.room()
  assert.deepEqual(
    r.bots.map((p) => [p.seat, p.ready]),
    [
      [3, true],
      [4, true],
    ],
  )
  assert.equal(r.members.length, 2)
  await b('rooms/start', await b.guard(), 403)
  const first = await a('rooms/start', await a.guard())
  await modify(4, false, 409)
  assert.equal((await b('matches/claim', first)).controller, null)
  const watch = await b('matches/view', first)
  assert.deepEqual(watch.data, {})
  assert.deepEqual(
    watch.players.map((p) => [p.seat, !!p.bot]),
    [
      [1, false],
      [3, true],
      [4, true],
    ],
  )
  assert.equal(new Set(watch.players.map((p) => p.id)).size, 3)
  await app.close()
  app = platform(settings)
  await app.start()
  await until(() => app.db.one('SELECT count(*) n FROM match_bots WHERE due IS NULL').n === 2)
  const me = await a('matches/claim', first)
  const view = await a('matches/view', { ...first, ...me })
  assert.equal(view.window, 1)
  assert.deepEqual(view.data, { hand: 10, chosen: false })
  assert.deepEqual(view.players, watch.players)
  const cmd = { ...me, ...first, commandId: randomUUID(), window: 1, action: { pick: 10 } }
  const ack = await a('matches/act', cmd)
  assert.equal(ack.finished, true)
  assert.deepEqual(await a('matches/act', cmd), ack)
  assert.deepEqual(
    (await b('matches/view', first)).results.map((r) => r.score),
    [10, 30, 40],
  )
  assert.equal((await a('state')).history[0].score, 10)
  assert.equal((await b('state')).history.length, 0)
  assert.equal((await a.room()).bots.length, 2)
  assert.equal(app.db.one('SELECT count(*) n FROM users').n, 2)
  const second = await a('rooms/start', await a.guard())
  // Simulate an in-flight decision without letting the timer take the seat.
  app.db.run('UPDATE match_bots SET due=? WHERE match=?', Date.now() + 60000, second.matchId)
  const job = app.db.one('SELECT * FROM match_bots WHERE match=? AND seat=3', second.matchId)
  const gate = Promise.withResolvers()
  const started = Promise.withResolvers()
  const transact = createRuntime(app.db, {
    run: async (...args) => {
      const result = await execute(...args)
      if (args[1].op === 'act') {
        started.resolve()
        await gate.promise
      }
      return result
    },
  })
  const decide = () =>
    transact((compute) =>
      playBot({ db: app.db, compute, now: Date.now(), notify: { room: () => assert.fail() } }, job),
    )
  app.db.run('UPDATE engines SET paused=1')
  await assert.rejects(decide, { code: 'RULE_UNAVAILABLE' })
  app.db.run('UPDATE engines SET paused=0')
  const pending = decide()
  await started.promise
  await a('matches/abort', second)
  gate.resolve()
  await pending
  assert.deepEqual(
    JSON.parse(app.db.one('SELECT state FROM matches WHERE id=?', second.matchId).state).picks,
    {},
  )
  assert.equal(app.db.one('SELECT count(*) n FROM match_bots WHERE due IS NOT NULL').n, 0)
  await a('rooms/select', { ...(await a.guard()), game })
  assert.deepEqual((await a.room()).bots, [])
  await modify(2, true)
  await a('rooms/close', await a.guard())
  assert.equal(app.db.one('SELECT count(*) n FROM room_bots').n, 0)
  assert.deepEqual(app.db.all('PRAGMA foreign_key_check'), [])
})

test('策略进程只能返回单个动作或等待，拒绝完整局面和过大动作', async () => {
  const input = { op: 'bot', seats: [1, 2], seat: 1, view: {} }
  for (const value of [
    { state: {}, views: [{}, {}, {}], out: {} },
    { action: {}, other: true },
    { action: 'roll' },
    { action: { text: 'x'.repeat(33000) } },
  ])
    await assert.rejects(execute('console.log(JSON.stringify(' + JSON.stringify(value) + '))', input), {
      code: 'RULE_UNAVAILABLE',
    })
})

test('每款游戏最多并行两桌机器人，其他游戏和真人保留计算容量', async () => {
  const gate = Promise.withResolvers()
  const started = []
  const jobs = ['a1', 'a1', 'a2', 'a3', 'a4', 'b1'].map((match, i) => ({
    game: match[0],
    match,
    seat: i + 1,
  }))
  const db = {
    all: () => jobs,
    one: (_, match) => {
      started.push(match)
      return null
    },
  }
  const stop = scheduleBots(
    db,
    async (fn) => {
      fn()
      await gate.promise
    },
    () => ({ flush() {} }),
  )
  try {
    await until(() => started.includes('b1'))
    assert.deepEqual(started, ['a1', 'a2', 'b1'])
  } finally {
    gate.resolve()
    await stop()
  }
})
