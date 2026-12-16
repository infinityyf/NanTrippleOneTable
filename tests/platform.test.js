import { promote } from './promote-fixture.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { platform } from '../server/app.js'
import { mkdtempSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { sweep } from '../server/lobby.js'
import { stageWeb } from '../server/catalog.js'
import { hash } from '../server/security.js'
import { samples } from '../tools/samples.js'
import { execute } from '../server/runtime.js'
let leak = false
import { api } from '../server/schema.js'
import { readFileSync } from 'node:fs'
import { WebSocket } from 'ws'
import { once } from 'node:events'

const settings = {
  path: join(mkdtempSync(join(tmpdir(), 'nantest-')), 'test.db'),
  port: 14671,
  gamePort: 14672,
  runtime: {
    run: async (...args) => {
      const result = await execute(...args)
      if (leak) result.views[0].pick = 5
      return result
    },
  },
}
const game = (id) => ({ id, version: '1.0.0' })
const guard = (room) => ({ roomId: room.id, revision: room.revision })
const credentials = (login) => ({ login, password: 'Temporary!42' })
let app

function client() {
  let cookie = ''
  const call = async (op, data = {}, expected = 200, origin = app.origin) => {
    const r = await fetch(app.origin + '/api/v1/' + op, {
      headers: { origin, cookie, connection: 'close', 'content-type': 'application/json' },
      ...(op === 'state' ? {} : { method: 'POST', body: JSON.stringify(data) }),
    })
    if (r.headers.has('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]
    const result = await r.json()
    assert.equal(r.status, expected, op + ' ' + JSON.stringify(result).slice(0, 350))
    return result
  }
  call.room = async () => (await call('state')).room
  call.user = async () => (await call('state')).me
  call.live = () =>
    new WebSocket(app.origin.replace('http', 'ws') + '/api/v1/live', {
      headers: { Cookie: cookie, Origin: app.origin },
    })
  call.guards = async () => guard(await call.room())
  call.select = async (id) => call('rooms/select', { ...(await call.guards()), game: game(id) })
  return call
}

test('跨站桌游平台 · HTTP 和 SQLite 集成', {skip: !existsSync('samples/index.json') && '此套测试需选装预置版本'}, async (t) => {
  app = platform(settings)
  assert.deepEqual(samples(app.db), [])
  await app.start()
  t.after(async () => app.close())
  const [a, b, c, d] = Array.from({ length: 4 }, client)
  let roomId, code, alice, bob, charlie
  await t.test('契约与实际路由一致，所有非公开接口拒绝匿名调用', async () => {
    const spec = await (await fetch(app.origin + '/openapi.json')).json()
    assert.equal(Object.keys(spec.paths).length, Object.keys(api).length)
    for (const [op, s] of Object.entries(api)) {
      const url = '/api/v1/' + op
      assert.ok(spec.paths[url][s.method.toLowerCase()])
      if (!['optional', 'public'].includes(s.access)) {
        const r = await fetch(app.origin + url, {
          method: 'POST',
          headers: { origin: app.origin, 'Content-Type': 'application/json' },
          body: '{}',
        })
        assert.equal(r.status, ['publisher', 'signed'].includes(s.access) ? 503 : 401, op)
      }
    }
    const info = await (await fetch(app.origin + '/.well-known/nan-platform.json')).json()
    assert.equal(info.drivers.length, 3)
    for (const { id: name } of info.drivers) {
      assert.ok(spec.components.schemas['View_' + name])
      assert.ok(spec.components.schemas['Action_' + name])
    }
  })
  await t.test('注册、唯一约束、来源、身份、好友申请与资料', async () => {
    await a('rooms/create', {}, 401)
    await a('login', credentials('alice'), 403, 'https://example.invalid')
    for (const [call, login] of [
      [a, 'alice'],
      [b, 'bob'],
      [c, 'charlie'],
      [d, 'delta'],
    ])
      await call('register', { ...credentials(login), name: login })
    await a('register', { ...credentials('ALICE'), name: 'repeat' }, 409)
    alice = await a.user()
    bob = await b.user()
    charlie = await c.user()
    const socket = a.live()
    const connected = once(socket, 'message')
    assert.deepEqual(JSON.parse((await connected)[0]), { type: 'sync' })
    const pushed = once(socket, 'message')
    await a('profile', { avatar: 4, name: '阿甲' })
    assert.deepEqual(JSON.parse((await pushed)[0]), { type: 'sync' })
    socket.close()
    await b('friends/request', { login: 'alice' })
    await a('friends/accept', { userId: bob.id })
    assert.equal((await b('state')).friends[0].name, '阿甲')
    await a('rooms/create', { other: true }, 400)
  })
  await t.test('好友邀请、链接、防盗用、审批与非房主限制', async () => {
    const created = await a('rooms/create', { game: game('duel') })
    roomId = created.roomId
    code = created.code
    const i = await a('rooms/invite', { roomId, target: bob.id })
    await c('invites/accept', { inviteId: i.id }, 403)
    await b('invites/accept', { inviteId: i.id })
    const link = await b('rooms/invite', { roomId })
    assert.equal((await c('invites/preview', { token: link.token })).code, code)
    await c('invites/accept', { token: link.token })
    await c('invites/accept', { token: link.token })
    await d('invites/accept', { token: link.token }, 410)
    await d('rooms/apply', { code })
    const req = (await a.room()).requests[0]
    await a('rooms/review', { roomId, userId: req.id, allow: true })
    await b('rooms/start', await b.guards(), 403)
    await a('rooms/chat', { roomId, text: '原房继续' })
    assert.equal((await d.room()).members.length, 4)
    await a('rooms/start', await a.guards(), 409)
  })
  await t.test('抢座、旧请求、落座自动就绪', async () => {
    const base = await b.guards()
    await b('rooms/seat', { ...base, seat: 2 })
    await c('rooms/seat', { ...base, seat: 2 }, 409)
    await c('rooms/seat', { ...(await c.guards()), seat: 2 }, 409)
    await a('rooms/ready', { ...(await a.guards()), ready: false })
    assert.ok((await a.room()).members.every((p) => p.ready === !!p.seat))
    await a('rooms/bot', { ...(await a.guards()), seat: 3, add: true }, 409)
  })
  let ma, mb, first, old, matchId
  await t.test('重复开局、密选投影、动作去重、旁观和存档隔离', async () => {
    const base = await a.guards()
    matchId = (await a('rooms/start', base)).matchId
    await a('rooms/start', base, 409)
    ma = { matchId, ...(await a('matches/claim', { matchId })) }
    mb = { matchId, ...(await b('matches/claim', { matchId })) }
    const other = await b('matches/view', mb)
    const liveContract = await fetch(app.origin + '/contracts/duel/1.0.0.json')
    assert.equal((await liveContract.json()).max, 6)
    app.db.run("UPDATE engines SET paused=1 WHERE game='duel'")
    assert.deepEqual(await b('matches/view', mb), other)
    await a(
      'matches/act',
      { ...ma, window: 1, commandId: randomUUID(), action: { type: 'pick', card: 5 } },
      503,
    )
    app.db.run("UPDATE engines SET paused=0 WHERE game='duel'")
    first = { ...ma, commandId: randomUUID(), window: 1, action: { type: 'pick', card: 5 } }
    try {
      leak = true
      assert.equal((await a('matches/act', first, 500)).error.code, 'PRIVATE_LEAK')
      await a('matches/receipt', { matchId, commandId: first.commandId }, 404)
    } finally {
      leak = false
    }
    // A direct action can arrive before the first view after a v1 restore.
    app.db.run('UPDATE matches SET views=NULL WHERE id=?',matchId)
    const ack = await a('matches/act', first)
    assert.deepEqual(await a('matches/act', first), ack)
    await a('matches/act', { ...first, action: { type: 'pick', card: 2 } }, 409)
    await c('matches/act', first, 403)
    assert.deepEqual(await b('matches/view', mb), other)
    assert.equal((await c('matches/view', { matchId })).data.pick, null)
    const save = { ...ma, slot: 'ui', revision: 0, data: { sort: 1 } }
    await a('saves/write', save)
    await a('saves/write', save, 409)
    assert.equal((await a('saves/list', { matchId })).slots[0].slot, 'ui')
    await a('saves/delete', { ...ma, slot: 'ui', revision: 1 })
    const again = await a('saves/write', save)
    assert.equal(again.revision, 2)
    await a('saves/delete', { ...ma, slot: 'ui', revision: 1 }, 409)
    assert.equal((await b('saves/read', { matchId, slot: 'ui' })).data, null)
    old = ma
  })
  await t.test('重启后恢复、其他设备接管、结算一次', async () => {
    await app.close()
    app = platform(settings)
    await app.start()
    assert.equal((await a('matches/view', ma)).data.pick, 5)
    const device = client()
    await device('login', credentials('alice'))
    assert.deepEqual(await device('matches/claim', { matchId, ifFree: true }), { controller: null })
    assert.equal((await a('matches/view', ma)).canAct, true)
    const newSeat = { matchId, ...(await device('matches/claim', { matchId })) }
    await a('matches/act', first, 403)
    assert.equal((await device('matches/view', newSeat)).canAct, true)
    ma = { matchId, ...(await a('matches/claim', { matchId })) }
    assert.equal((await device('matches/view', newSeat)).canAct, false)
    await device('logout')
    const play = (fn, ctrl, card, window) =>
      fn('matches/act', { ...ctrl, commandId: randomUUID(), window, action: { type: 'pick', card } })
    await play(b, mb, 1, 1)
    const cards = [1, 2, 3, 4, 6]
    for (let i = 2; i <= 6; i++) {
      await Promise.all([play(a, ma, cards[i - 2], i), play(b, mb, i, i)])
    }
    assert.equal((await a('matches/view', ma)).status, 'finished')
    assert.equal((await a('state')).history.length, 1)
    assert.equal((await a('matches/receipt', { matchId, commandId: first.commandId })).window, 1)
    await a('matches/abort', { matchId }, 409)
  })
  await t.test('原房换游戏，保留聊天，隔离存档与旧操作', async () => {
    await a.select('gomoku')
    assert.equal((await b.room()).members.find((m) => m.id === bob.id).seat, 2)
    await b('rooms/seat', { ...(await b.guards()), seat: null })
    assert.equal((await a.room()).messages[0].text, '原房继续')
    await c('rooms/seat', { ...(await c.guards()), seat: 2 })
    const m = await a('rooms/start', await a.guards())
    assert.notEqual(m.matchId, matchId)
    assert.equal((await a('saves/read', { ...m, slot: 'ui' })).revision, 0)
    await a('matches/act', { ...first, commandId: randomUUID() }, 403)
    const pa = { ...m, ...(await a('matches/claim', m)) },
      pc = { ...m, ...(await c('matches/claim', m)) }
    for (let j = 0; j < 9; j++) {
      const body = {
        ...(j % 2 ? pc : pa),
        window: j + 1,
        commandId: randomUUID(),
        action: { type: 'place', x: Math.floor(j / 2), y: j % 2 },
      }
      await (j % 2 ? c : a)('matches/act', body)
    }
    assert.equal((await b('matches/view', m)).results[0].score, 1)
    await a.select('dice')
    await c('rooms/seat', { ...(await c.guards()), seat: null })
    const solo = await a('rooms/start', await a.guards())
    const seat = await a('matches/claim', solo)
    await a('matches/act', {
      ...seat,
      ...solo,
      action: { type: 'roll', sides: 20 },
      commandId: randomUUID(),
      window: 1,
    })
    await a('matches/abort', solo)
  })
  await t.test('大厅关闭投稿入口，GitHub 网页候选须预检后开放', async () => {
    const manifest = {
      ...game('new-table'),
      name: '新桌',
      description: '验证',
      genre: '工具',
      driver: 'dice-v1',
      sdk: 1,
      entry: 'https://game.example.org/v1/',
    }
    const { entry, ...local } = manifest
    const files = { 'index.html': 'hello', 'client.js': '// ok' }
    for (const [op, body] of [
      ['games/submit', manifest],
      ['games/upload', { manifest: local, files }],
    ]) {
      await a(op, body, 404)
      await client()(op, body, 404)
      assert(!Object.hasOwn(api, op))
    }
    assert.equal(app.db.one('SELECT count(*) n FROM applications').n, 0)
    assert(!Object.hasOwn(await a('state'), 'applications'))
    assert.equal((await a('state')).games.length, 3)
    const commit = '1'.repeat(40)
    const pack = (m, files = null) => Buffer.from(JSON.stringify({ commit, manifest: m, files }))
    const stage = (m, files = null) => stageWeb(app.db, m.id, commit, hash(pack(m, files)), pack(m, files))
    assert.throws(() => stageWeb(app.db, manifest.id, commit, 'wrong', pack(manifest)), {
      code: 'BAD_DIGEST',
    })
    assert.throws(() => stageWeb(app.db, 'other-id', commit, hash(pack(manifest)), pack(manifest)), {
      code: 'WRONG_PROJECT',
    })
    assert.throws(() => stage(local, { ...files, 'server.js': 'void 0' }))
    assert.throws(() => stage(manifest, files), { code: 'INVALID' })
    assert.throws(() => stage({ ...manifest, id: 'dice' }), { code: 'NOT_OWNER' })
    stage({ ...local, id: 'new-local' }, files)
    stage(manifest)
    assert.equal((await a('state')).games.length, 3)
    await promote(app.db, manifest.id, manifest.version)
    assert.equal((await a('state')).games.length, 4)
    assert.throws(() => stage({ ...manifest, name: '其他' }), { code: 'IMMUTABLE' })
  })
  await t.test('持续离线转让房主、退房、会话撤销与完整性', async () => {
    app.db.transaction(() =>
      sweep({ db: app.db, online: (id) => id === bob.id, now: Date.now() + 95000, notify: { room() {} } }),
    )
    assert.equal((await a.room()).host, bob.id)
    await b('rooms/transfer', { ...(await b.guards()), userId: charlie.id })
    await b('rooms/leave', await b.guards())
    await c('rooms/close', await c.guards())
    assert.equal(await a.room(), null)
    await a('logout', { all: true })
    assert.equal(await a.user(), null)
    assert.deepEqual(app.db.all('PRAGMA foreign_key_check'), [])
    assert.equal(app.db.one('PRAGMA integrity_check').integrity_check, 'ok')
  })
})
