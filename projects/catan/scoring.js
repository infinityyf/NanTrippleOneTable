import { shape, stock } from './board.js'
import { record } from './economy.js'

// A trail may revisit a junction, but cannot cross an opponent or reuse an edge.
export function longest(s, seat) {
  const { edges, points } = shape(s)
  const used = new Set()
  let best = 0
  function visit(v) {
    best = Math.max(best, used.size)
    if (used.size && s.houses[v] && s.houses[v] !== seat) return
    for (const i of points[v].edges) {
      if (s.roads[i] !== seat || used.has(i)) continue
      const [a, b] = edges[i].ends
      used.add(i)
      visit(a === v ? b : a)
      used.delete(i)
    }
  }
  points.forEach((pt, i) => {
    if (pt.edges.some((e) => s.roads[e] === seat)) visit(i)
  })
  return best
}
export function holder(players, field, minimum, incumbent) {
  const top = Math.max(...players.map((p) => p[field]))
  if (top < minimum) return 0
  const leaders = players.filter((p) => p[field] === top)
  return leaders.length === 1 ? leaders[0].seat : leaders.some((p) => p.seat === incumbent) ? incumbent : 0
}
export function awards(s) {
  for (const p of s.players) p.length = longest(s, p.seat)
  for (const [key, field, min, name] of [
    ['longest', 'length', 5, '最长道路'],
    ['army', 'army', 3, '最大军队'],
  ]) {
    const owner = holder(s.players, field, min, s[key])
    if (owner !== s[key]) record(s, owner ? owner + ' 席获得「' + name + '」' : name + '归还银行')
    s[key] = owner
  }
}
export function points(s, p, includeHidden = false) {
  const left = stock(s, p.seat)
  const hidden = includeHidden ? p.dev.concat(p.fresh).filter((c) => c >= 4).length : 0
  return (
    5 -
    left.settlement +
    2 * (4 - left.city) +
    2 * Number(s.longest === p.seat) +
    2 * Number(s.army === p.seat) +
    hidden
  )
}
