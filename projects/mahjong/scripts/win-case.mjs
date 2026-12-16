import { setup } from '../rules.js'
import { legal, reduce } from '../actions.js'
import { generator, conserve } from '../simulation.js'
import { remove } from '../tiles.js'

// Recreate the double-pair wait with 17 live tiles before the next draw.
export function nineWan(mode = 'battle', olderNine = false) {
  const s = setup({ seats: [1, 2, 3, 4] })
  reduce(s, { seat: 1, action: { type: 'start', mode, limit: 1 } }, generator(41))
  const p = s.players
  const bag = [...s.wall, ...s.seats.flatMap((i) => p[i].hand)]
  const take = (...tiles) => {
    for (const t of tiles) remove(bag, t)
    return tiles
  }
  p[1].hand = take(5, 5, 8, 8)
  p[1].melds = [10, 16, 17].map((t, i) => ({ type: 'pong', from: i + 2, tiles: take(t, t, t) }))
  p[3].hand = take(0, 0, 1, 2, 2, 3, 4, 6, 7, 9, 11, 12, 14, 8)
  p[1].miss = p[3].miss = 2
  const remainingNine = take(8)
  for (const i of [2, 4]) {
    p[i].miss = 0
    p[i].hand = take(...bag.filter((t) => t >= 9).slice(0, 13))
  }
  for (const i of s.seats) p[i].river = bag.splice(0, i === 3 || i === 4 ? 10 : 9)
  if (olderNine) remainingNine[0] = p[3].river.splice(-1, 1, 8)[0]
  Object.assign(s, { phase: 'play', turn: 3, drawn: 8, wall: [...bag, ...remainingNine], discards: 38, called: true })
  reduce(s, { seat: 3, action: { type: 'discard', tile: 8 } })
  conserve(s)
  return s
}

// Continue the same position through a self-drawn nine, another discard
// win on six and exhaustion of the live wall. Other seats pass all claims.
export function riverSequence() {
  const s = nineWan('river')
  reduce(s, { seat: 1, action: { type: 'hu', tile: 8 } })
  s.wall.splice(2, 0, s.wall.pop())
  let before, after, third
  while (s.phase !== 'done') {
    const seat = s.seats.find((i) => legal(s, i).length)
    const moves = legal(s, seat)
    const win = seat === 1 && moves.find((a) => a.type === 'hu')
    if (win && s.drawn === 8) before = structuredClone(s)
    reduce(s, { seat, action: win || moves.find((a) => ['discard', 'pass'].includes(a.type)) })
    conserve(s)
    if (win && s.players[1].wins.length === 2) after = structuredClone(s)
    if (win && s.players[1].wins.length === 3) third = structuredClone(s)
  }
  return { before, after, third, done: s }
}
