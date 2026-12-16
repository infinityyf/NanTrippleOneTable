import { install } from '../server/catalog.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempDisposableSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { platform } from '../server/app.js'
import { seed, createRoom } from './voice-lab.js'
import { playPulse } from '../server/people.js'
import { sessionKey } from '../server/security.js'
import { finish } from '../server/matches.js'

async function lab(t, port) {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'nan-social-'))
  const app = platform({ path: join(dir.path, 'test.sqlite'), port, gamePort: port + 1 })
  t.after(async () => {
    await app.close()
    dir.remove()
  })
  seed(app.db)
  await app.start()
  const {
    users: [a, b, c],
    match,
    roomId,
  } = await createRoom(app, 2, 'together', 1)
  return { app, db: app.db, a, b, c, match, roomId }
}
test('同桌身份与账号隔离，重复、串座、拒绝、接受与结算', async (t) => {
  const { a, b, c, match, roomId } = await lab(t, 15940)
  const me = (await a.call('state')).me
  const peer = (await b.call('state')).me
  const people = async (user) => (await user.call('matches/people', match)).players
  const [first, second] = await people(a)
  assert.equal(first.status, 'self')
  assert.notEqual(second.id, peer.id)
  assert(!('login' in second))
  const target = { ...match, seat: 2, playerId: second.id },
    source = { ...match, seat: 1, playerId: first.id }
  await a.call('friends/request', { ...target, seat: 1 }, 404)
  await a.call('friends/request', { ...target, seat: 12 }, 404)
  await a.call('friends/request', source, 404)
  await a.call('friends/request', { ...target, matchId: roomId }, 404)
  await a.call('friends/request', { roomId: match.matchId, userId: peer.id }, 404)
  await a.call('friends/request', target)
  await a.call('friends/request', target, 409)
  await b.call('friends/request', source, 409)
  assert.equal((await people(b))[0].status, 'incoming')
  await b.call('friends/remove', source)
  await a.call('friends/request', { roomId, userId: peer.id })
  await b.call('friends/accept', source)
  await b.call('friends/remove', source, 404)
  assert.equal((await people(a))[1].status, 'accepted')
  assert.equal((await b.call('state')).friends[0].id, me.id)
  await a.call('friends/remove', { userId: peer.id })
  await a.call('friends/request', { login: b.login })
  await a.call('matches/abort', match)
  assert.equal((await people(b))[0].status, 'incoming')
  await c.call('matches/people', match, 404)
})
test('头像仅接受定长像素、重新编码 PNG、限制匿名访问、换图和恢复默认', async (t) => {
  const { app, a, b, match } = await lab(t, 15942)
  const state = () => a.call('state')
  const base = { name: '小明', avatar: 4 }
  await a.call('profile', { ...base, photo: 'data:image/svg+xml,...' }, 400)
  await a.call('profile', { ...base, photo: '-'.repeat(30976) }, 400)
  const photo = Buffer.alloc(88 * 88 * 3, 123).toString('base64')
  await a.call('profile', { ...base, photo })
  const token = (await state()).me.portrait
  assert.ok(token)
  assert.equal((await b.call('matches/people', match)).players[0].portrait, token)
  assert.equal((await b.call('state')).room.members.find((p) => p.name === base.name).portrait, token)
  const url = app.origin + '/avatars/' + token + '.png'
  assert.equal((await fetch(url)).status, 401)
  const read = () => fetch(url, { headers: { cookie: b.cookie } })
  const r = await read()
  assert.equal(r.headers.get('content-type'), 'image/png')
  const bytes = Buffer.from(await r.arrayBuffer())
  assert.equal(bytes.readUInt32BE(16), 88)
  assert.equal(bytes.readUInt32BE(20), 88)
  await a.call('profile', base)
  assert.equal((await state()).me.portrait, token)
  await a.call('profile', { ...base, photo: null })
  assert.equal((await state()).me.portrait, undefined)
  assert.equal((await read()).status, 404)
})
test('前台游玩计时只认控制端，后台、挂起、重复和接管不补时，不续房间寿命', async (t) => {
  const { a, b, c, db, match, roomId } = await lab(t, 15944)
  const { id: user } = (await a.call('state')).me
  const before = () => db.one('select last_activity from rooms where id=?', roomId).last_activity
  const initial = before()
  const key = sessionKey(a.cookie),
    start = Date.now()
  const pulse = (n, event = 'pulse') =>
    playPulse({ db, user, key, b: { ...match, controller: a.controller, event }, now: start + n })
  const ms = async () => (await a.call('account/time', {})).ms
  pulse(0, 'start')
  pulse(5000)
  pulse(5000)
  pulse(7000, 'stop')
  assert.equal(await ms(), 7000)
  pulse(50000, 'start')
  pulse(115000)
  pulse(120000)
  assert.equal(await ms(), 12000)
  assert.equal(before(), initial)
  await c.call('matches/time', { ...match, controller: a.controller, event: 'pulse' }, 403)
  const old = a.controller
  await a.reclaim()
  await a.call('matches/time', { ...match, controller: old, event: 'pulse' }, 403)
  pulse(125000)
  assert.equal(await ms(), 12000)
  finish(db, { id: match.matchId, room: roomId }, 'aborted', start + 129000)
  assert.equal(await ms(), 16000)
  assert.equal((await a.call('state')).history[0].playedMs, 16000)
  assert.equal((await b.call('state')).history[0].playedMs, null)
  assert.equal((await b.call('account/time', {})).ms, 0)
  await a.call('matches/time', { ...match, controller: a.controller, event: 'pulse' }, 403)
})
test('大厅与游戏共用带内容摘要的压缩静态资源，用户状态不可缓存', async (t) => {
  const { app, match } = await lab(t, 15946)
  const page = await fetch(app.origin + '/')
  assert.equal(page.headers.get('cache-control'), 'no-store')
  const html = await page.text()
  const path = html.match(/src="(\/static\/[a-f0-9]{64}\/app.js)"/)[1]
  assert((await (await fetch(app.origin + '/play/' + match.matchId)).text()).includes(path))
  const asset = await fetch(app.origin + path, { headers: { 'accept-encoding': 'gzip' } })
  assert.match(asset.headers.get('cache-control'), /immutable/)
  assert.equal(asset.headers.get('content-encoding'), 'gzip')
  assert.equal((await fetch(app.origin + '/api/v1/state')).headers.get('cache-control'), 'no-store')
})

test('同一账号跨游戏、跨局按游戏 ID 累加，总时长等于全部分项且不影响他人', async (t) => {
  const { a, b, match, db } = await lab(t, 15948)
  const g = { id: 'second-table', version: '1.0.0' }
  db.transaction(() =>
    install(
      db,
      {
        manifest: {
          ...g,
          name: '第二个游戏',
          genre: '测试',
          description: '测试',
          driver: g.id + '-v1',
          sdk: 1,
        },
        files: { 'index.html': 'test', 'client.js': 'void 0' },
        worker:
          'console.log(JSON.stringify({state:{},views:[{},...globalThis.nanInput.seats.map(()=>({}))],out:{}}))',
        contract: { min: 2, max: 2, action: {}, view: {} },
      },
      { seed: true },
    ),
  )
  const user = (await a.call('state')).me.id
  async function record(m, seconds) {
    const { controller } = await a.call('matches/claim', m)
    const time = Date.now()
    for (const [event, now] of [
      ['start', time],
      ['stop', time + seconds * 1000],
    ]) {
      playPulse({ db, user, key: sessionKey(a.cookie), b: { ...m, controller, event }, now })
    }
    await a.call('matches/abort', m)
  }
  await record(match, 8)
  await a.call('rooms/select', { ...(await a.guard()), game: g })
  await record(await a.call('rooms/start', await a.guard()), 9)
  await record(await a.call('rooms/start', await a.guard()), 6)
  const summary = await a.call('account/time', {})
  assert.deepEqual(summary, {
    ms: 23000,
    games: [
      { game: g.id, ms: 15000, sessions: 2 },
      { game: 'audio-lab', ms: 8000, sessions: 1 },
    ],
  })
  assert.equal(
    summary.ms,
    summary.games.reduce((total, g) => total + g.ms, 0),
  )
  assert.deepEqual(
    (await a.call('state')).history.map((m) => m.playedMs).sort((x, y) => x - y),
    [6000, 8000, 9000],
  )
  assert.deepEqual(await b.call('account/time', {}), { ms: 0, games: [] })
})
