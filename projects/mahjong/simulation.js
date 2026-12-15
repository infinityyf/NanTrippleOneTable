import assert from 'node:assert/strict'
import d from './rules.js'
import { legal, reduce } from './actions.js'
import { deck, remaining } from './round.js'
import { sorted, modes } from './tiles.js'

export function generator(seed) {
  return (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 4294967296) * n)
  }
}
export function conserve(s) {
  const physical = [...s.wall, ...s.reserve, ...s.bonusTiles, ...s.aside]
  const scores = []
  for (const p of Object.values(s.players)) {
    physical.push(...p.hand, ...p.flowers, ...p.river, ...p.melds.flatMap((g) => g.tiles))
    scores.push(p.score)
    assert.ok(Number.isSafeInteger(p.score))
    if (!['between', 'done'].includes(s.phase)) {
      const expected =
        (s.mode === 'tw' ? 16 : 13) +
        Number(p.seat === s.turn && ((s.phase !== 'reply' && s.phase !== 'flip') || s.offer?.kind === 'rob'))
      assert.equal(
        p.hand.length + 3 * p.melds.length,
        expected,
        JSON.stringify([s.mode, s.phase, s.turn, p.seat, s.offer]),
      )
    }
  }
  assert.equal(
    scores.reduce((n, x) => n + x),
    0,
  )
  assert.deepEqual(sorted(physical), sorted(deck(s.mode)))
}
export function simulate(mode, n, seed, limit = 1, strict = false) {
  const rand = generator(seed),
    seats = n === 2 ? [1, 4] : n === 3 ? [1, 3, 4] : [1, 2, 3, 4]
  const s = d.setup({ seats, bots: seats.slice(0, 1) })
  reduce(s, { seat: s.turn, action: { type: 'start', mode, limit } }, rand)
  const stats = { steps: 0, hu: 0, passes: 0, claims: 0 }
  let left = remaining(s),
    round = s.round
  while (s.phase !== 'done') {
    conserve(s)
    const able = seats.filter((i) => legal(s, i).length)
    assert.ok(
      able.length && ++stats.steps <= limit * 650,
      JSON.stringify([s.mode, s.phase, s.turn, s.offer, s.pending]),
    )
    const i = able[rand(able.length)]
    const v = d.project(s, i)
    let a = d.bot(v, i)
    if (seed % 4 === 0 && rand(3) === 0) a = v.actions[rand(v.actions.length)]
    if (seed % 4 === 2 && v.actions.some((x) => x.flip)) a = v.actions.find((x) => x.flip)
    if (strict) {
      d.action.parse(a)
      d.view.parse(v)
      d.view.parse(d.project(s, null))
    }
    if (a.type === 'hu') stats.hu++
    if (a.type === 'pass') stats.passes++
    if (['pong', 'chi', 'hidden', 'kong', 'add'].includes(a.type)) stats.claims++
    const other = () => JSON.stringify([null, ...seats.filter((j) => j !== i)].map((j) => d.project(s, j)))
    const snapshot = strict ? other() : null
    const result = reduce(s, { seat: i, action: a }, rand)
    if (strict && result.private) assert.equal(other(), snapshot, 'private projection changed')
    if (s.round === round) assert.ok(remaining(s) <= left)
    round = s.round
    left = remaining(s)
    if (result.scores)
      assert.deepEqual(
        result.scores,
        seats.map((j) => s.players[j].score),
      )
  }
  conserve(s)
  return stats
}
if (import.meta.main) {
  const num = Number(process.argv[2] || 50)
  for (const n of [4, 3, 2])
    for (const mode of modes(n)) {
      const total = {}
      for (let i = 0; i < num; i++) {
        const seed = 100000 * n + i
        try {
          for (const [k, v] of Object.entries(simulate(mode, n, seed, 1, i === 0)))
            total[k] = (total[k] || 0) + v
        } catch (e) {
          console.error(mode, n, seed)
          throw e
        }
      }
      console.log(mode, n, num, total)
    }
}
