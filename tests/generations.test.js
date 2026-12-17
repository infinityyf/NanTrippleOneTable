import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync, mkdtempDisposableSync, mkdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { lab, game } from './update-lab.js'
import { createRoom, until } from './voice-lab.js'
import { hash } from '../server/security.js'

test('有对局时热换大厅和对局逻辑，旧局、观众、语音、重连、回退、两版上限和自动回收', async t => {
  mkdirSync('output', { recursive: true })
  const temp = mkdtempDisposableSync(resolve('output', 'generations-'))
  const link = join(temp.path, 'current')
  const bundle = readFileSync('dist/handlers.cjs', 'utf8')
  const digests = {}
  for (const name of ['A', 'B', 'C']) {
    const path = join(temp.path, name)
    mkdirSync(join(path, 'dist'), {recursive: true})
    mkdirSync(join(path, 'web'))
    writeFileSync(join(path, 'web/index.html'), name + ' /app.js')
    for (const f of ['app.js','app.css','icons.svg']) writeFileSync(join(path,'dist',f), name + f)
    // Mark actual HTTP and WebSocket projections and count which frame handler ran.
    const logic = bundle + `
const load = module.exports
module.exports = req => {
  const handlers = load(req), seen = new Set()
  return {
    ...handlers,
    dispatch(ctx) {
      const result = handlers.dispatch(ctx)
      if (ctx.op === 'matches/view') {
        result.data.backend = '${name}'
        result.data.hasFrame = seen.has(ctx.b.matchId)
      }
      return result
    },
    applyFrame(ctx, id, inputs) {
      seen.add(id)
      return handlers.applyFrame(ctx, id, inputs)
    }
  }
}`
    digests[name] = hash(logic)
    writeFileSync(join(path, 'dist/handlers.cjs'), logic)
  }
  const point = name => symlinkSync(join(temp.path, name), link, 'junction')
  point('A')
  const { app, db, close } = await lab(15668, {releaseLink:link})
  t.after(async () => { await close(); temp.remove() })
  const status = async () => (await fetch(app.origin + '/health')).json()
  const switchTo = async name => {
    unlinkSync(link)
    point(name)
    return status()
  }
  const check = async (room, name) => {
    const user = room.users[0]
    const view = await user.call('matches/view', { ...room.match, controller:user.controller })
    assert.equal(view.data.backend, name)
    assert.equal(view.game.version, game.version)
    const html = await (await fetch(app.origin + '/play/' + room.match.matchId)).text()
    assert.ok(html.startsWith(name + ' '))
    return view
  }
  const first = await createRoom(app, 2, 'early', 1, game)
  const [host,guest,spec] = first.users
  const live = await host.ws('live')
  const watch = await spec.ws('live')
  await first.start()
  const voice = await host.ws('voice')
  const peer = await guest.ws('voice')
  await check(first,'A')
  const b = await switchTo('B')
  assert.equal(b.platformLogic, digests.B)
  assert.ok(b.platformDraining)
  const second = await createRoom(app,2,'later',0,game)
  const stream = await second.users[0].ws('live')
  await second.start()
  await second.input(stream, { move: true })
  await first.input(live, { move: true })
  assert.ok((await check(second,'B')).data.hasFrame)
  assert.ok((await check(first,'A')).data.hasFrame)
  const packet = Buffer.alloc(60, 1)
  packet.writeUInt32BE(voice.messages[0].grant)
  packet.writeUInt32BE(Date.now() >>> 0, 4)
  voice.send(packet)
  await until(() => peer.audio.length === 1)
  const resumed = await guest.ws('live')
  assert.equal(resumed.messages.find(m=>m.view).view.data.backend, 'A')
  assert.ok(watch.messages.filter(m=>m.view).every(m=>m.view.data.backend === 'A' && m.view.data.seat === null))
  assert.equal((await status()).platformCanRoll, false)
  // A third active generation must be refused even if the caller missed the readiness hint.
  assert.ok((await switchTo('C')).error)
  assert.equal((await switchTo('A')).platformLogic, digests.A)
  await check(second, 'B')
  assert.equal((await switchTo('B')).platformLogic, digests.B)
  assert.ok([live,watch,voice,peer,stream,resumed].every(s=>s.readyState===1))
  await first.input(live, {end:true})
  const released = await status()
  assert.ok(released.platformCanRoll && !released.platformDraining)
  assert.equal((await switchTo('C')).platformLogic, digests.C)
  const next = await host.call('rooms/start', await host.guard())
  await check({...first,match:next},'C')
  await check(second,'B')
  assert.equal(db.one('SELECT count(*) n FROM matches WHERE termination IS NOT NULL').n, 0)
  assert.deepEqual(db.all('PRAGMA foreign_key_check'), [])
})
