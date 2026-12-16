// Random legal-walk smoke check. A bounded walk does not certify a scenario's ending.
import assert from 'node:assert/strict'
import game from '../rules.js'
import { chart, reveal } from '../engine/haunts.js'
import { take } from '../engine/core.js'
import { bring } from '../engine/map.js'
const rounds = Number(process.argv[2] || 140)
assert.ok(Number.isInteger(rounds) && rounds > 0 && rounds <= 3000)
const incomplete = []
let actions = 0,
  finished = 0,
  natural = 0
for (let count = 3; count <= 6; count++)
  for (let chapter = 1; chapter <= 50; chapter++) {
    const seats = Array.from({ length: count }, (_, i) => i + 1)
    let s = game.setup({ seats, bots: seats })
    const play = (seat) => {
      const view = game.view.parse(game.project(s, seat))
      const action = game.bot(view, seat)
      assert.ok(
        action,
        JSON.stringify({
          chapter,
          count,
          seat,
          phase: s.phase,
          turn: s.turn,
          pending: s.queue[0]?.type,
          steps: s.steps,
          history: s.history.slice(0, 4),
        }),
      )
      game.reduce(s, { seat, action })
      actions++
      if (actions % 11 === 1) s = JSON.parse(JSON.stringify(s))
      if (!s.result && s.phase !== 'brief' && s.phase !== 'draft' && !s.queue.length && !s.proposal) {
        const p = s.people[s.turn]
        assert.ok(
          (!p.dead && !p.out) || s.phase === 'monster',
          'Invalid turn chapter ' + chapter + ' seat ' + s.turn,
        )
      }
    }
    for (const seat of seats) play(seat)
    const fresh = structuredClone(s)
    for (let k = 0; k < 125 && s.phase === 'explore'; k++) play(s.queue[0]?.seat ?? s.turn)
    if (s.phase === 'brief') natural++
    // Start from a fresh table for the selected chapter. Never reuse an earlier haunt's effects.
    s = fresh
    s.omens = 1
    const room = Object.keys(chart).find((id) => Object.values(chart[id]).includes(chapter))
    const id = Object.keys(chart[room]).find((id) => chart[room][id] === chapter)
    s.people[1].at = bring(s, room).id
    take(s, s.people[1], 'omen', id)
    reveal(s, chapter, 1)
    for (const seat of seats) play(seat)
    for (let k = 0; k < rounds && !s.result; k++) play(s.queue[0]?.seat ?? s.turn)
    if (s.result) finished++
    else incomplete.push(count + 'p-' + chapter)
  }
console.log({
  cases: 200,
  actions,
  naturalWithin125: natural,
  rounds,
  finished,
  incomplete: rounds > 140 ? incomplete : incomplete.length,
})
