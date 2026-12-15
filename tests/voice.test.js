import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { platform } from '../server/app.js'
import { verifyRelease } from '../server/preflight.js'
import { allowance, routing } from '../server/voice.js'
import { seed, game, until, createRoom } from './voice-lab.js'

const grant = (ws) => ws.messages.findLast((m) => m.type === 'grant')?.grant
function send(ws, token = grant(ws)) {
  const frame = Buffer.alloc(60, 1)
  frame.writeUInt32BE(token)
  frame.writeUInt32BE(Date.now() >>> 0, 4)
  ws.send(frame)
}
test('策略矩阵使用实际席号，缺项、越界和错误对角线禁言', () => {
  assert.deepEqual(JSON.parse(routing([3, 7], { channel: 'a', rows: [null, [60, 0]] })).routes, {
    7: { 3: 60, 7: 0 },
  })
  for (const rows of [[], [null, [4]], [[0, 105], null], [[1, 2], null]]) {
    assert.equal(routing([1, 3], { channel: 'a', rows }), '{}')
    assert.throws(() => routing([1, 3], { channel: 'a', rows }, true))
  }
})
test('服务端撤销、距离、会议隔离、旧设备、只听、重开和旁观权限', async (t) => {
  const app = platform({ port: 14801, gamePort: 14802, path: ':memory:', voice: { kbps: 2000, talkers: 1 } })
  t.after(() => app.close())
  seed(app.db)
  await verifyRelease(app.db, game.id, game.version)
  await app.start()
  const {
    match,
    users: [a, b, c, d],
    roomId,
    start,
    input,
  } = await createRoom(app, 3, 'lab', 1)
  const policy = async (user, path = '/play/' + match.matchId) =>
    (await fetch(app.origin + path, { headers: { cookie: user.cookie } })).headers.get('permissions-policy')
  assert.match(await policy(a), /microphone=\(self\)/)
  assert.match(await policy(a, '/'), /microphone=\(\)/)
  assert.match(await policy(d), /microphone=\(\)/)
  assert.equal((await d.ws('voice', a.controller)).readyState, 3)
  const live = await a.ws('live')
  assert.equal(live.messages.find((m) => m.view).view.game.voice, 1)
  assert.equal(live.messages.find((m) => m.view).view.voice, undefined)
  await start()
  const x = await a.ws('voice'),
    y = await b.ws('voice'),
    z = await c.ws('voice')
  const first = grant(y)
  send(y)
  await until(() => x.audio.length === 1 && z.audio.length === 1)
  assert.equal(x.audio[0][1], 75)
  send(z)
  await until(() => z.messages.some((m) => m.type === 'busy'))
  await input(live, { far: 3 })
  send(y)
  await until(() => x.audio.length === 2)
  assert.equal(z.audio.length, 1)
  await input(live, { mute: 2 })
  await until(() => grant(y) === 0)
  assert.ok(x.messages.some((m) => m.type === 'cut'))
  assert.equal(x.messages.filter((m) => m.type === 'grant').length, 1)
  send(y, first)
  await b.call('rooms/chat', { roomId, text: 'test' }, 403)
  await input(live, { meeting: true })
  await until(() => grant(x) !== x.messages[0].grant)
  send(x)
  await until(() => y.audio.length === 1 && z.audio.length === 2)
  assert.equal(x.audio.length, 2)
  const prior = b.controller
  await b.reclaim()
  await until(() => y.readyState === 3)
  assert.equal((await b.ws('voice', prior)).readyState, 3)
  const y2 = await b.ws('voice')
  assert.equal(grant(y2), 0)
  await input(live, { invalid: true })
  await until(() => !grant(x))
  await input(live, { end: true })
  await until(() => grant(y2) > 0)
  send(y2, first)
  await delay(100)
  assert.equal(x.audio.length, 2)
  send(y2)
  await until(() => x.audio.length === 3)
  await b.call('rooms/chat', { roomId, text: 'test' })
  await a.call('rooms/start', await a.guard())
  send(y2)
  await until(() => x.readyState === 3 && y2.readyState === 3)
  assert.equal((await b.ws('voice')).readyState, 3)
})

test('预算按香港日/月切换，重启不能重用已预留额度', async () => {
  const app = platform({ path: ':memory:' })
  try {
    const now = Date.parse('2026-12-30T15:59:59Z')
    let use = allowance(app.db, 1, 2)
    const consume = (t) => {
      for (let i = 0; i < 4; i++) assert.ok(use(262144, t))
    }
    consume(now)
    use = allowance(app.db, 1, 2)
    assert.equal(use(1, now), false)
    consume(now + 1000)
    assert.equal(use(1, now + 2000), false)
    assert.equal(allowance(app.db, 2, 2)(1, now + 2000), false)
    assert.ok(use(1, now + 86401000))
  } finally {
    await app.close()
  }
})
