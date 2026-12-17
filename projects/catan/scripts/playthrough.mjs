// No platform state is passed to op=bot. The test also drives the human host
// from that seat's own view, after the host has selected the board.
import assert from 'node:assert/strict'
import driver from '../rules.js'
import { run } from '../runtime.js'
import { sum, stock } from '../board.js'

const totals = {}
export function play(n, mode, iteration) {
  const seats = [
    [1, 3, 6],
    [1, 2, 4, 6],
    [1, 2, 3, 5, 6],
    [1, 2, 3, 4, 5, 6],
  ][n - 3]
  const hostSeat = seats.at(-1)
  const bots = seats.slice(0, iteration % 2 === 0 ? n - 1 : 1)
  let step = run(driver, { op: 'setup', seats, bots, hostSeat })
  let awake = seats
  const seen = new Set()
  for (let k = 1; k < 5000; k++) {
    const pub = step.views[0]
    let seat = hostSeat,
      action
    if (pub.phase === 'map')
      action = { type: 'start', mode, ...(mode === 'fixed' && n <= 4 ? { first: seats[0] } : {}) }
    else
      for (const id of awake) {
        const view = step.views[1 + seats.indexOf(id)]
        const result = run(driver, { op: 'bot', seats, seat: id, view })
        if (result.action) {
          seat = id
          action = result.action
          break
        }
      }
    assert.ok(action, JSON.stringify({ phase: pub.phase, turn: pub.turn, awake, offers: pub.offers }))
    const kind =
      action.type === 'build'
        ? action.kind
        : action.type === 'answer'
          ? action.accept
            ? 'accept'
            : 'decline'
          : action.type
    seen.add(kind)
    totals[kind] = (totals[kind] ?? 0) + 1
    const next = run(driver, { op: 'act', seats, seat, hostSeat, action, state: step.state })
    assert.ok(!next.error, JSON.stringify({ seat, action, phase: pub.phase, error: next.error }))
    if (next.out.private) {
      for (const i of [0, ...seats.map((_, i) => i + 1)])
        if (i !== seats.indexOf(seat) + 1) assert.deepEqual(next.views[i], step.views[i])
      awake = awake.filter((id) => id !== seat)
    } else {
      const offset = k % n
      awake = seats.slice(offset).concat(seats.slice(0, offset))
    }
    step = next
    const { state, views, out } = step
    assert.equal(views[0].mine, null)
    for (let i = 0; i < 5; i++)
      assert.equal(state.bank[i] + sum(state.players.map((p) => p.hand[i])), n > 4 ? 24 : 19)
    for (const [i, id] of seats.entries()) {
      assert.ok(Object.values(stock(state, id)).every((v) => v >= 0))
      assert.equal(views[i + 1].mine.points >= 10 && state.turn === id, state.winner === id)
      assert.ok(views[i + 1].players.every((p) => !('hand' in p) && (!p.revealed || state.winner)))
    }
    if (k % 41 === 0) {
      const restored = run(driver, { op: 'project', seats, state: JSON.parse(JSON.stringify(state)) })
      assert.deepEqual(restored.views, views)
      step = restored
    }
    if (out.scores) {
      const points = out.scores[seats.indexOf(state.winner)]
      assert.ok(state.winner && points >= 10)
      return {
        n,
        mode,
        bots: bots.length,
        actions: k,
        turns: state.round,
        win: state.winner,
        points,
        types: seen.size,
      }
    }
  }
  throw Error('超过 5000 步')
}
const results = []
for (let i = 0; i < Number(process.argv[2] ?? 1); i++)
  for (const n of [3, 4, 5, 6]) for (const mode of ['fixed', 'random']) results.push(play(n, mode, i))
console.table(results)
console.log(JSON.stringify(totals))
console.log(results.length, 'matches,', sum(results.map((r) => r.actions)), 'actions')
