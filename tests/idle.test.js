import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempDisposableSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { platform } from '../server/app.js'
import { install } from '../server/catalog.js'
import { openStore } from '../server/db.js'
import { plan, switchIdle } from '../server/operations.js'
import { verifyRelease } from '../server/preflight.js'
import { IDLE_MS, sweep } from '../server/rooms.js'
import { execute } from '../server/runtime.js'

const game = { id: 'idle-alpha', version: '1.0.0' }
const other = { ...game, id: 'idle-beta' }
const base = Date.now()
const candidate = (g) => ({
  manifest: { ...g, name: '测试', genre: '测试', description: '测试', sdk: 1, driver: g.id + '-v1' },
  contract: { min: 1, max: 2, bot: 1, realtime: 1, action: {}, view: {} },
  compatibility: { saveSchema: 1, reads: [1] },
  files: { 'index.html': 'test', 'client.js': 'test' },
  worker: `
function run({op,state={n:0},seats,action,inputs=[]}){
  if(op==='bot') return {action:{bot:true}}
  if(action?.reject) return {error:{code:'INVALID',message:'无效'}}
  if(op==='frame'||op==='act') state.n++
  const out=action?.clock?{running:true}:action?.done?{scores:seats.map(()=>17)}:{}
  return {state,views:[{},...seats.map(seat=>({...state,seat}))],out}
}
if(globalThis.nanInput.op==='stream')globalThis.nanFrame=run
else console.log(JSON.stringify(run(globalThis.nanInput)))`,
})
const action = (grant, window, data = {}) => ({ ...grant, commandId: randomUUID(), window, action: data })
async function until(check) {
  for (let i = 0; i < 150; i++) {
    if (check()) return
    await delay(20)
  }
  assert.fail('timeout')
}
async function host(t, runtime) {
  t.mock.timers.enable({ apis: ['Date'], now: base })
  const sandbox = mkdtempDisposableSync(join(tmpdir(), 'nan-idle-'))
  const config = { path: join(sandbox.path, 'isolated.sqlite'), port: 14781, gamePort: 14782, runtime }
  const ctx = {
    app: platform(config),
    time(offset) {
      t.mock.timers.setTime(base + offset)
    },
    async restart() {
      await ctx.app.close()
      ctx.app = platform(config)
      await ctx.app.start()
    },
    async client(login) {
      let cookie = ''
      const request = async (op, body, status = 200) => {
        const { origin } = ctx.app
        const res = await fetch(origin + '/api/v1/' + op, {
          headers: { origin, cookie, connection: 'close', 'content-type': 'application/json' },
          ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
        })
        if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
        const data = await res.json()
        assert.equal(res.status, status, op + ' ' + JSON.stringify(data).slice(0, 200))
        return data
      }
      request.guard = async () => {
        const { room } = await request('state')
        return { roomId: room.id, revision: room.revision }
      }
      request.start = async () => {
        const match = await request('rooms/start', await request.guard())
        return { ...match, ...(await request('matches/claim', match)) }
      }
      request.live = async (match) => {
        const { origin } = ctx.app
        const ws = new WebSocket(origin.replace('http', 'ws') + '/api/v1/live' + (match ? '?match=' + match : ''), {
          origin, headers: { cookie },
        })
        ws.messages = []
        ws.on('message', (raw) => ws.messages.push(JSON.parse(raw)))
        await once(ws, 'message')
        return ws
      }
      await request('register', { login, name: login, password: 'test-only-42' })
      return request
    },
    last(id) {
      return ctx.app.db.one('SELECT last_activity FROM rooms WHERE id=?', id).last_activity - base
    },
  }
  t.after(async () => {
    await ctx.app.close()
    sandbox.remove()
  })
  for (const g of [game, other]) ctx.app.db.transaction(() => install(ctx.app.db, candidate(g), { seed: true }))
  await ctx.app.start()
  return ctx
}

test('在线挂机、等待、只读轮询和无效请求不续期，临界聊天与入座续期，旧房不挡新房', async (t) => {
  const ctx = await host(t)
  const { app, time, last } = ctx
  const a = await ctx.client('idlehost')
  const b = await ctx.client('guest')
  const c = await ctx.client('other')
  const socket = await a.live()
  const { roomId, code } = await a('rooms/create', { game })
  const guard = await a.guard()
  const second = await b('rooms/create', {})
  const { token } = await a('rooms/invite', { roomId })
  time(1000)
  await c('invites/preview', { token })
  await c('rooms/apply', { code })
  await a('rooms/ready', { ...guard, ready: true })
  await a('rooms/seat', { ...guard, seat: 1 })
  await a('rooms/select', { ...guard, game })
  await a('rooms/seat', { ...guard, seat: 15 }, 409)
  await a('rooms/chat', { roomId, text: '' }, 400)
  assert.equal(last(roomId), 0)
  app.sweep()
  const changes = () => app.db.one('SELECT total_changes() n').n
  const before = changes()
  app.sweep()
  await a('state')
  assert.equal(changes(), before)
  time(IDLE_MS - 1)
  app.sweep()
  assert.deepEqual(await a.guard(), guard)
  await b('rooms/chat', { roomId: second.roomId, text: '还在' })
  assert.equal(last(second.roomId), IDLE_MS - 1)
  assert.equal((await b.guard()).revision, base + 1)
  time(IDLE_MS)
  assert.equal((await a('rooms/chat', { roomId, text: '晚了' }, 410)).error.code, 'ROOM_EXPIRED')
  await c('rooms/apply', { code }, 410)
  const synced = once(socket, 'message')
  app.sweep()
  assert.equal(JSON.parse((await synced)[0]).type, 'sync')
  assert.equal((await a('state')).expiredRoomId, roomId)
  assert.equal((await b('state')).room.id, second.roomId)
  assert.equal(app.db.one('SELECT id FROM rooms WHERE code=?', code), undefined)
  assert.equal(app.db.one('SELECT count(*) n FROM requests').n, 0)
  await c('invites/accept', { token }, 404)
  const fresh = await a('rooms/create', { game })
  assert.equal((await a('state')).expiredRoomId, undefined)
  const invite = await a('rooms/invite', { roomId: fresh.roomId })
  time(IDLE_MS + 10)
  await c('invites/accept', { token: invite.token })
  assert.equal(last(fresh.roomId), IDLE_MS + 10)
  time(IDLE_MS + 20)
  await c('rooms/seat', { ...(await c.guard()), seat: 2 })
  assert.equal(last(fresh.roomId), IDLE_MS + 20)
  time(2 * IDLE_MS - 1)
  await b('rooms/create', {})
  assert.ok(app.db.one('SELECT closed FROM rooms WHERE id=?', second.roomId).closed)
  time(2 * IDLE_MS + 20)
  const next = await b('rooms/invite', { roomId: (await b.guard()).roomId })
  await a('invites/accept', { token: next.token })
  assert.deepEqual(await a.guard(), await b.guard())
  assert.equal((await c('state')).room, null)
  socket.close()
})

test('离线转让和等待席释放不续期，重新连上后不会被旧检查踢出', async (t) => {
  const ctx = await host(t)
  const { app, time, last } = ctx
  const a = await ctx.client('original')
  const b = await ctx.client('next')
  const { roomId } = await a('rooms/create', { game })
  const { token } = await a('rooms/invite', { roomId })
  await b('invites/accept', { token })
  const socket = await b.live()
  const check = async (ms) => {
    time(ms)
    app.sweep()
    return (await b('state')).room
  }
  const first = (await a('state')).me.id
  const second = (await b('state')).me.id
  assert.equal((await check(89999)).host, first)
  assert.equal((await check(90000)).host, second)
  time(599999)
  const back = await a.live()
  assert.equal((await check(600000)).members.length, 2)
  back.close()
  await once(back, 'close')
  await until(() => app.db.one('SELECT seen FROM members WHERE uid=?', first).seen === Date.now())
  assert.equal((await check(1199999)).members.length, 2)
  assert.equal((await check(1200000)).members.length, 1)
  assert.equal(last(roomId), 0)
  assert.equal(await check(IDLE_MS), null)
  socket.close()
})

test('重连、控制权、长局、重复命令、跨游戏、结算存档与单游戏空闲切换', async (t) => {
  const ctx = await host(t)
  const { time, last } = ctx
  const a = await ctx.client('alpha')
  const b = await ctx.client('beta')
  const { roomId } = await a('rooms/create', { game })
  const old = await a.start()
  const { matchId } = old
  await a('saves/write', { ...old, slot: 'save', revision: 0, data: { n: 8 } })
  const command = action(old, 1)
  time(50)
  const ack = await a('matches/act', command)
  const socket = await a.live(matchId)
  socket.close()
  await once(socket, 'close')
  time(IDLE_MS)
  await ctx.restart()
  assert.equal((await a('matches/view', old)).canAct, true)
  assert.deepEqual(await a('matches/act', command), ack)
  await a('matches/receipt', { matchId, commandId: command.commandId })
  await a('saves/read', { matchId, slot: 'save' })
  await a('matches/act', action(old, 2, { reject: true }), 400)
  await a('matches/act', action(old, 1), 409)
  const reconnected = await a.live(matchId)
  assert.equal(last(roomId), 50)
  time(IDLE_MS + 49)
  const grant = { matchId, ...(await a('matches/claim', { matchId })) }
  time(IDLE_MS + 50)
  ctx.app.sweep()
  await a('matches/act', action(old, 2), 403)
  assert.equal(last(roomId), IDLE_MS + 49)
  time(2 * IDLE_MS + 48)
  await a('matches/act', action(grant, 2, { done: true }))
  assert.equal(last(roomId), 2 * IDLE_MS + 48)
  await b('rooms/create', { game: other })
  const mb = await b.start()
  time(3 * IDLE_MS)
  const { db } = ctx.app
  const next = { ...game, version: '1.1.0' }
  db.transaction(() => install(db, candidate(next)))
  await verifyRelease(db, next.id, next.version)
  const upgrade = () => switchIdle(db, game.id, { version: next.version, revision: 1, request: 'idle-update' })
  assert.throws(upgrade, { code: 'ROOMS_PENDING' })
  await b('matches/act', action(mb, 1))
  time(3 * IDLE_MS + 48)
  ctx.app.sweep()
  ctx.app.sweep()
  const state = await a('state')
  assert.equal(state.room, null)
  assert.equal(state.history[0].score, 17)
  assert.equal(state.history[0].reason, 'finished')
  assert.equal(db.one('SELECT data FROM saves').data, '{"n":8}')
  assert.equal(db.one('SELECT count(*) n FROM receipts WHERE match=?', matchId).n, 2)
  assert.equal(db.one('SELECT controller FROM participants WHERE match=?', matchId).controller, null)
  assert.equal((await a('matches/view', grant, 410)).error.code, 'ROOM_EXPIRED')
  assert.equal(plan(db, game.id).rooms, 0)
  upgrade()
  assert.equal(plan(db, game.id).current, next.version)
  assert.equal(plan(db, other.id).matches, 1)
  await b('matches/act', action(mb, 2))
  reconnected.close()
})

test('在途动作跨过截止时间，原子清理不产生回执、积分或残留资源', async (t) => {
  const gate = Promise.withResolvers()
  const started = Promise.withResolvers()
  const ctx = await host(t, {
    run: async (...args) => {
      const step = await execute(...args)
      if (args[1].action?.hold) {
        started.resolve()
        await gate.promise
      }
      return step
    },
  })
  t.after(() => gate.resolve())
  const a = await ctx.client('slow')
  const b = await ctx.client('waiting')
  const { roomId, code } = await a('rooms/create', { game })
  await a('rooms/bot', { ...(await a.guard()), seat: 2, add: true })
  const m = await a.start()
  const { db } = ctx.app
  db.run('UPDATE match_bots SET due=?', base + IDLE_MS + 500)
  await a('rooms/invite', { roomId })
  await a('rooms/chat', { roomId, text: '准备好了' })
  ctx.time(IDLE_MS - 1)
  await b('rooms/apply', { code })
  const inflight = a('matches/act', action(m, 1, { hold: true, done: true }), 410)
  await started.promise
  try {
    assert.equal(db.db.isTransaction, false)
    ctx.time(IDLE_MS)
    ctx.app.sweep()
  } finally {
    gate.resolve()
  }
  assert.equal((await inflight).error.code, 'ROOM_EXPIRED')
  for (const table of ['room_bots', 'chat', 'invites', 'requests', 'members', 'receipts', 'match_clocks'])
    assert.equal(db.one('SELECT count(*) n FROM ' + table).n, 0, table)
  assert.equal(db.one('SELECT ticket,due FROM match_bots WHERE ticket IS NOT NULL OR due IS NOT NULL'), undefined)
  const match = db.one('SELECT * FROM matches')
  assert.equal(match.reason, 'aborted')
  assert.equal(match.termination, 'ROOM_EXPIRED')
  assert.equal(match.window, 1)
  assert.equal((await a('state')).history[0].score, null)
  assert.equal(plan(db, game.id).matches, 0)
  assert.deepEqual(db.all('PRAGMA foreign_key_check'), [])
  assert.equal(db.one('PRAGMA integrity_check').integrity_check, 'ok')
})

test('无人机器人与空帧不续期，实时输入仅提交一次，超时停止时钟', async (t) => {
  const ctx = await host(t)
  const { app, time, last } = ctx
  const a = await ctx.client('clock')
  const b = await ctx.client('bots')
  const { roomId } = await a('rooms/create', { game })
  const m = await a.start()
  const ws = await a.live(m.matchId)
  const send = (body) => ws.send(JSON.stringify({ ...body, controller: m.controller }))
  send({ type: 'watch' })
  await until(() => ws.messages.some((p) => p.type === 'snapshot'))
  await a('matches/act', action(m, 1, { clock: true }))
  const robotRoom = (await b('rooms/create', { game })).roomId
  await b('rooms/bot', { ...(await b.guard()), seat: 2, add: true })
  const robot = await b.start()
  time(10000)
  const windowOf = (id) => app.db.one('SELECT window FROM matches WHERE id=?', id).window
  await until(() => windowOf(robot.matchId) > 1 && windowOf(m.matchId) > 3)
  assert.equal(last(robotRoom), 0)
  assert.equal(last(roomId), 0)
  const command = { type: 'input', commandId: randomUUID(), action: { move: 1 } }
  const replies = () => ws.messages.filter((p) => p.type === 'inputAck')
  send(command)
  await until(() => replies().length)
  assert.ok(replies()[0].result)
  assert.equal(last(roomId), 10000)
  time(IDLE_MS - 1)
  send(command)
  send({ ...command, action: { move: 2 } })
  await until(() => replies().length === 3)
  assert.equal(replies()[2].error.code, 'ID_REUSED')
  assert.equal(last(roomId), 10000)
  time(IDLE_MS)
  app.sweep()
  assert.equal((await b('state')).room, null)
  assert.ok((await a('state')).room)
  assert.equal(app.db.one('SELECT count(*) n FROM match_clocks').n, 1)
  time(IDLE_MS + 10000)
  app.sweep()
  const stopped = windowOf(m.matchId)
  await delay(200)
  assert.equal(windowOf(m.matchId), stopped)
  assert.equal(app.db.one('SELECT count(*) n FROM match_clocks').n, 0)
  assert.equal(app.db.one('SELECT count(*) n FROM receipts').n, 2)
  ws.close()
})

test('008 升级给旧房一次宽限，服务停机期间照常计时，重复启动不重复释放', async (t) => {
  const sandbox = mkdtempDisposableSync(join(tmpdir(), 'nan-upgrade-'))
  t.after(() => sandbox.remove())
  const path = join(sandbox.path, 'legacy.sqlite')
  const legacy = new DatabaseSync(path)
  legacy.exec('CREATE TABLE migrations(name TEXT PRIMARY KEY, applied INTEGER NOT NULL) STRICT')
  for (let n = 1; n <= 8; n++) {
    const name = '00' + n + '.sql'
    legacy.exec(readFileSync('migrations/' + name, 'utf8'))
    legacy.prepare('INSERT INTO migrations VALUES(?,?)').run(name, 1)
  }
  legacy.exec(`
    INSERT INTO users VALUES('member','member','p','n',0,1);
    INSERT INTO rooms VALUES('old','123456','member',NULL,NULL,1,1,NULL);
    INSERT INTO rooms VALUES('closed','654321','member',NULL,NULL,1,1,2);
    INSERT INTO members VALUES('member','old',NULL,0,1,1);
  `)
  // Migration 009 timestamps rooms in SQLite. Its clock can differ from
  // Date.now() by several milliseconds on Windows even in the same process.
  const sqliteNow = db => db.prepare("SELECT CAST(unixepoch('subsec')*1000 AS INTEGER) AS ms").get().ms
  const before = sqliteNow(legacy)
  legacy.close()
  const upgraded = openStore(path)
  const last = upgraded.one("SELECT last_activity FROM rooms WHERE id='old'").last_activity
  const after = sqliteNow(upgraded.db)
  assert.equal(upgraded.one("SELECT 1 FROM rooms WHERE code='654321'"), undefined)
  upgraded.db.close()
  assert.ok(last >= before && last <= after)
  t.mock.timers.enable({ apis: ['Date'], now: last + IDLE_MS - 1 })
  let app = platform({ path })
  assert.equal(app.db.one("SELECT last_activity FROM rooms WHERE id='old'").last_activity, last)
  assert.equal(app.db.one('SELECT count(*) n FROM members').n, 1)
  await app.close()
  t.mock.timers.setTime(last + IDLE_MS)
  app = platform({ path })
  assert.equal(app.db.one('SELECT count(*) n FROM members').n, 0)
  assert.equal(app.db.one("SELECT closed FROM rooms WHERE id='old'").closed, Date.now())
  const changes = () => app.db.one('SELECT total_changes() n').n
  const first = changes()
  assert.equal(app.db.transaction(() => sweep({ db: app.db, now: Date.now() })), false)
  assert.equal(changes(), first)
  await app.close()
})
