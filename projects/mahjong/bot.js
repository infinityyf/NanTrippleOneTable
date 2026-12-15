import { suit, num, rank, wildcard } from './tiles.js'
// Private view only. Never consult other seats' actions or the wall.
export function bot(v, seat) {
  const { actions, hand, mode } = v
  if (!actions.length) return null
  const find = (type) => actions.find((a) => a.type === type)
  for (const type of ['start', 'next', 'hu', 'ready', 'reveal', 'listen', 'hidden', 'add', 'kong'])
    if (find(type)) return find(type)
  const count = (t) => hand.filter((x) => suit(x) === t).length
  if (find('miss')) return actions.slice().sort((a, b) => count(a.tile) - count(b.tile))[0]
  const importance = (t) => {
    if (t === wildcard(mode)) return 100
    const near = (n) => (t < 27 && suit(n) === suit(t) && hand.includes(n) ? 1 : 0)
    const same = num(hand, t)
    return (
      (same >= 3 ? 10 : same === 2 ? 5 : 0) +
      2 * (near(t + 1) + near(t - 1)) +
      near(t - 2) +
      near(t + 2) +
      (t < 27 ? Math.min(rank(t), 10 - rank(t)) * 0.08 : 0)
    )
  }
  if (find('swap')) {
    const cost = (a) => count(suit(a.tiles[0])) * 10 + a.tiles.reduce((n, t) => n + importance(t), 0)
    return actions.slice().sort((a, b) => cost(a) - cost(b))[0]
  }
  if (find('discard')) {
    const choices = actions.filter((a) => a.type === 'discard')
    let best = choices[0]
    for (const a of choices) if (importance(a.tile) < importance(best.tile)) best = a
    return best
  }
  if (v.waits.length) return find('pass')
  return find('pong') || find('chi') || find('pass') || actions[0]
}
