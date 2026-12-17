// Full matches via the public driver protocol. Strategy reads only its own view.
import assert from 'node:assert/strict'
import driver from '../rules.js'
import { run } from '../runtime.js'
import { shape, sum, sites, stock, victims, costs, blank, rates, enough } from '../board.js'
const rank = (list, fn) => list.slice().sort((a, b) => fn(b) - fn(a))[0]
const random = (list) => list[Math.floor(Math.random() * list.length)]
const ids = [0, 1, 2, 3, 4]
function pick(source, amount) {
  const result = blank()
  for (let i = 0; i < amount; i++) {
    const best = rank(ids, (j) => source[j] - result[j])
    result[best]++
  }
  return result
}
function decide(s, seat, mode) {
  const { mine: m, phase } = s
  const legal = (k) => (stock(s, seat)[k] ? sites(s, seat, k) : [])
  const place = (kind, at) => ({ type: 'build', kind, at })
  const weight = (t) => (s.numbers[t] ? 6 - Math.abs(7 - s.numbers[t]) : 0)
  const score = (v) => sum(shape(s).points[v].tiles.map(weight))
  if (phase === 'map') return { type: 'start', mode }
  if (phase === 'village') return place('settlement', rank(legal('settlement'), score))
  if (phase === 'link' || phase === 'free') return place('road', random(legal('road')))
  if (phase === 'discard') return { type: 'discard', cards: pick(m.hand, m.discard) }
  if (phase === 'robber') {
    const board = shape(s)
    const at = rank(
      s.land.map((_, i) => i).filter((i) => i !== s.robber),
      (i) =>
        weight(i) * sum(board.tiles[i].vs.map((v) => (s.houses[v] === seat ? -4 : s.houses[v] > 0 ? 1 : 0))),
    )
    return { type: 'robber', at }
  }
  if (phase === 'steal') return { type: 'steal', from: victims(s)[0] }
  if (!s.played)
    for (const c of m.dev) {
      if (c === 0) return { type: 'knight' }
      if (c === 1 && legal('road').length) return { type: 'roads' }
      if (c === 2) return { type: 'monopoly', resource: rank(ids, (i) => -s.bank[i]) }
      if (c === 3 && sum(s.bank) >= 2) return { type: 'plenty', cards: pick(s.bank, 2) }
    }
  if (phase === 'roll') return { type: 'roll' }
  assert.equal(phase, 'action')
  for (const kind of ['settlement', 'city', 'dev', 'road']) {
    if (!enough(m.hand, costs[kind])) continue
    if (kind === 'dev') {
      if (s.deck) return { type: 'buy' }
      continue
    }
    const list = legal(kind)
    if (list.length) return place(kind, kind === 'road' ? random(list) : rank(list, score))
  }
  const price = rates(s, seat)
  const goal = legal('settlement').length ? costs.settlement : legal('city').length ? costs.city : costs.dev
  const take = rank(
    ids.filter((i) => s.bank[i] && goal[i] > m.hand[i]),
    (i) => goal[i] - m.hand[i],
  )
  const give = rank(
    ids.filter((i) => m.hand[i] - goal[i] >= price[i]),
    (i) => m.hand[i] - price[i],
  )
  if (give !== undefined && take !== undefined) return { type: 'bank', give, take }
  return { type: 'end' }
}
export function play(n, mode) {
  const seats = Array.from({ length: n }, (_, i) => 1 + i)
  let step = run(driver, { op: 'setup', seats })
  const seen = new Set()
  for (let k = 1; k < 5000; k++) {
    const pub = step.views[0]
    const seat = pub.phase === 'discard' ? seats.find((id) => step.views[id].mine.discard) : pub.turn || 1
    const action = decide(step.views[seat], seat, mode)
    seen.add(action.type)
    const next = run(driver, { op: 'act', seats, seat, hostSeat: seats[0], action, state: step.state })
    assert.ok(!next.error, JSON.stringify({ seat, action, phase: pub.phase, error: next.error }))
    if (next.out.private)
      for (const id of [0, ...seats]) if (id !== seat) assert.deepEqual(next.views[id], step.views[id])
    step = next
    const { state, views, out } = step
    assert.equal(views[0].mine, null)
    for (const i of ids)
      assert.equal(state.bank[i] + sum(state.players.map((p) => p.hand[i])), n > 4 ? 24 : 19)
    for (const id of seats) {
      assert.ok(Object.values(stock(state, id)).every((v) => v >= 0))
      assert.equal(views[id].mine.points >= 10 && state.turn === id, state.winner === id)
    }
    if (k % 41 === 0) {
      const restored = run(driver, { op: 'project', seats, state: JSON.parse(JSON.stringify(state)) })
      assert.deepEqual(restored.views, views)
    }
    if (out.scores) {
      assert.ok(state.winner && out.scores[state.winner - 1] >= 10)
      return {
        n,
        mode,
        actions: k,
        turns: state.round,
        win: state.winner,
        points: out.scores[state.winner - 1],
        types: seen.size,
      }
    }
  }
  throw Error('超过 5000 步')
}
const results = []
for (let i = 0; i < Number(process.argv[2] ?? 1); i++)
  for (const n of [3, 4, 5, 6]) for (const mode of ['fixed', 'random']) results.push(play(n, mode))
console.table(results)
console.log(results.length, 'matches,', sum(results.map((r) => r.actions)), 'actions')
