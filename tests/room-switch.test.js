import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { platform } from '../server/app.js'
import { install } from '../server/catalog.js'
import { createRoom } from './voice-lab.js'
import { seatChanges } from '../server/seating.js'

const wide = { id: 'wide-table', version: '1.0.0' }
const pair = { id: 'pair-table', version: '1.0.0' }

test('换桌只移动超出座号的真人，优先补空，旁观者不占位', () => {
  const players = [6, null, 3, 5, 1, 8].map((seat) => ({ seat }))
  const plan = (max) => seatChanges(players, max).map(({ from, to }) => [from, to])
  assert.deepEqual(plan(4), [
    [5, 2],
    [6, 4],
    [8, null],
  ])
  assert.deepEqual(plan(8), [])
  assert.deepEqual(plan(1), [
    [3, null],
    [5, null],
    [6, null],
    [8, null],
  ])
})

test('原房带座换桌与自动进场通过真实 HTTP，旧确认不能中止新局', async (t) => {
  const app = platform({ path: ':memory:', port: 15771, gamePort: 15772 })
  t.after(() => app.close())
  for (const g of [wide, pair]) {
    app.db.transaction(() =>
      install(
        app.db,
        {
          manifest: {
            ...g,
            name: g.id,
            genre: '测试',
            description: '测试',
            driver: g.id + '-v1',
            sdk: 1,
          },
          worker: `
        const {op, seats}=globalThis.nanInput
        if(op === 'bot') console.log(JSON.stringify({action:null}))
        else console.log(JSON.stringify({state:{},views:[{},...seats.map(seat=>({seat}))],out:{}}))
      `,
          files: { 'index.html': 'table', 'client.js': 'test' },
          contract: {
            min: 2,
            max: g === wide ? 6 : 2,
            ...(g === wide ? { bot: 1 } : {}),
            action: {},
            view: {},
          },
        },
        { seed: true },
      ),
    )
  }
  await app.start()
  const {
    users: [a, b, c, observer],
    roomId,
    match,
  } = await createRoom(app, 3, 'transfer', 1, wide)
  const room = async () => (await a.call('state')).room
  const { code, host } = await room()
  await a.call('matches/abort', match)
  await b.call('rooms/seat', { ...(await b.guard()), seat: 6 })
  await a.call('rooms/bot', { ...(await a.guard()), seat: 2, add: true })
  await a.call('rooms/chat', { roomId, text: '一起玩下一局' })
  const round = await a.call('rooms/start', await a.guard())
  assert.deepEqual((await observer.call('state')).gameCounts, [{ id: wide.id, rooms: 1, players: 3 }])
  const claims = await Promise.all([1, 2].map(() => b.call('matches/claim', { ...round, ifFree: true })))
  assert.equal(claims.filter((r) => r.controller).length, 1)
  assert.equal((await observer.call('matches/claim', { ...round, ifFree: true })).controller, null)
  const asB = {
    ...round,
    controller: claims.find((r) => r.controller).controller,
  }
  const request = {
    ...(await a.guard()),
    game: pair,
    abortMatchId: round.matchId,
  }
  await b.call('rooms/select', request, 403)
  await a.call('rooms/select', { ...(await a.guard()), game: pair }, 409)
  await a.call('rooms/select', { ...request, abortMatchId: randomUUID() }, 409)
  await a.call('rooms/select', { ...request, game: { ...pair, version: '2.0.0' } }, 404)
  await a.call('rooms/select', { ...request, revision: request.revision - 1 }, 409)
  assert.equal((await a.call('state')).room.matchId, round.matchId)
  assert.equal((await b.call('matches/view', asB)).canAct, true)
  await a.call('rooms/select', request)
  const switched = await room()
  assert.equal(switched.matchId, null)
  assert.equal(switched.id, roomId)
  assert.equal(switched.code, code)
  assert.equal(switched.host, host)
  assert.equal(switched.game.id, pair.id)
  assert.deepEqual((await observer.call('state')).gameCounts, [{ id: pair.id, rooms: 1, players: 2 }])
  assert.equal(switched.messages.at(-1).text, '一起玩下一局')
  assert.deepEqual(switched.bots, [])
  const seats = (r) => Object.fromEntries(r.members.map((m) => [m.login, [m.seat, m.ready]]))
  assert.deepEqual(seats(switched), {
    transfer0: [1, true],
    transfer1: [null, false],
    transfer2: [2, true],
    transfer3: [null, false],
  })
  const prior = await b.call('matches/view', asB)
  assert.equal(prior.status, 'aborted')
  assert.equal(prior.canAct, false)
  assert.ok(prior.results.every((p) => p.score === null))
  const next = await a.call('rooms/start', await a.guard())
  await a.call('rooms/select', { ...(await a.guard()), game: wide, abortMatchId: round.matchId }, 409)
  assert.equal((await room()).matchId, next.matchId)
  assert.equal((await b.call('matches/claim', { ...next, ifFree: true })).controller, null)
  assert.ok((await c.call('matches/claim', { ...next, ifFree: true })).controller)
  await a.call('matches/abort', next)
  await a.call('rooms/select', { ...(await a.guard()), game: wide })
  assert.deepEqual(seats(await room()), seats(switched))
  await a.call('rooms/seat', { ...(await a.guard()), seat: null })
  await a.call('rooms/select', { ...(await a.guard()), game: pair })
  assert.deepEqual(seats(await room()).transfer0, [null, false])
  assert.deepEqual(app.db.all('PRAGMA foreign_key_check'), [])
})
