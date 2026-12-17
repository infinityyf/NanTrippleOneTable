// Integer coordinates in units of (√3 R / 2, R / 2). Adjacent hexes share vertex and edge IDs.
export const goods = ['木材', '砖块', '羊毛', '小麦', '矿石']
export const colors = ['red', 'blue', 'white', 'orange', 'green', 'brown']
export const types = ['lumber', 'brick', 'wool', 'grain', 'ore']
export const terrain = ['森林', '丘陵', '草原', '农田', '山脉', '沙漠']
export const cards = ['骑士', '道路建设', '垄断', '丰收之年', '小教堂', '图书馆', '市场', '大会堂', '大学']
export const costs = {
  road: [1, 1, 0, 0, 0],
  settlement: [1, 1, 1, 1, 0],
  city: [0, 0, 0, 2, 3],
  dev: [0, 0, 1, 1, 1],
}
export const labels = { road: '道路', settlement: '村庄', city: '城市', dev: '发展卡' }
export const sum = (list) => list.reduce((a, b) => a + b, 0)
export const enough = (hand, price) => price.every((n, i) => hand[i] >= n)
export const blank = (n = 0) => Array(5).fill(n)
export const items = (list) =>
  list
    .map((n, i) => (n ? goods[i] + '×' + n : ''))
    .filter(Boolean)
    .join(' ')
const offsets = [
  [0, -2],
  [1, -1],
  [1, 1],
  [0, 2],
  [-1, 1],
  [-1, -1],
]
export function topology(large) {
  const tiles = [],
    points = [],
    edges = [],
    lookup = new Map()
  const radius = large ? 3 : 2
  for (let r = -radius; r <= radius; r++) {
    const limit = radius + 2 - Math.abs(r)
    for (let x = -limit; x <= limit; x += 2) {
      const y = 3 * r,
        id = tiles.length
      const vs = offsets.map(([dx, dy]) => {
        const key = [x + dx, y + dy].join()
        if (!lookup.has(key))
          lookup.set(key, points.push({ x: x + dx, y: y + dy, tiles: [], edges: [], near: [] }) - 1)
        const v = lookup.get(key)
        points[v].tiles.push(id)
        return v
      })
      const es = vs.map((a, i) => {
        const b = vs[(i + 1) % 6]
        let e = points[a].edges.find((k) => edges[k].ends.includes(b))
        if (e === undefined) {
          e = edges.push({ ends: [a, b], tiles: [] }) - 1
          for (const v of [a, b]) {
            points[v].near.push(v === a ? b : a)
            points[v].edges.push(e)
          }
        }
        edges[e].tiles.push(id)
        return e
      })
      tiles.push({ x, y, vs, es })
    }
  }
  return { tiles, points, edges }
}
const shapes = [topology(false), topology(true)]
export const shape = (s) => shapes[Number(s.players.length > 4)]
export function spiral(large) {
  const { tiles } = shapes[Number(large)]
  const ring = [],
    radius = large ? 3 : 2
  for (let k = 0; k <= radius; k++) {
    const bottom = 3 * (radius - k),
      extent = radius + 2 - 2 * k
    const ids = tiles
      .map((t, i) => i)
      .filter((i) => {
        const { x, y } = tiles[i],
          width = extent - Math.abs(y) / 3
        return (
          Math.abs(y) <= bottom && Math.abs(x) <= width && (Math.abs(y) === bottom || Math.abs(x) === width)
        )
      })
    // From the north-east corner walk along the top, left, bottom and right.
    const angle = (i) => Math.atan2(tiles[i].x * Math.sqrt(3), -tiles[i].y)
    const start = ids.filter((i) => tiles[i].y === -bottom).at(-1)
    const order = (i) => (angle(start) - angle(i) + Math.PI * 2) % (Math.PI * 2)
    ring.push(...ids.sort((a, b) => order(a) - order(b)))
  }
  return ring
}
export const player = (s, seat) => s.players.find((p) => p.seat === seat)
export function sites(s, seat, kind) {
  const { points, edges } = shape(s)
  const indexed = (arr, check) => arr.flatMap((v, i) => (check(v, i) ? [i] : []))
  const owns = (i) => s.roads[i] === seat
  const home = (v) => s.houses[v] === seat
  if (kind === 'city') return indexed(points, (_, v) => home(v) && !s.cities[v])
  if (kind === 'settlement')
    return indexed(
      points,
      (pt, v) =>
        !s.houses[v] && pt.near.every((i) => !s.houses[i]) && (s.phase === 'village' || pt.edges.some(owns)),
    )
  return indexed(
    edges,
    (e, i) =>
      !s.roads[i] &&
      (s.phase === 'link'
        ? e.ends.includes(s.anchor)
        : e.ends.some((v) => home(v) || (!s.houses[v] && points[v].edges.some(owns)))),
  )
}
export function stock(s, seat) {
  const city = sum(s.cities.map((c, i) => Number(c && s.houses[i] === seat)))
  return {
    city: 4 - city,
    settlement: 5 + city - s.houses.filter((n) => n === seat).length,
    road: 15 - s.roads.filter((n) => n === seat).length,
  }
}
export function rates(s, seat) {
  const cost = blank(4)
  for (const { edge, kind } of s.ports)
    if (shape(s).edges[edge].ends.some((v) => s.houses[v] === seat)) {
      cost.forEach((n, i) => (cost[i] = Math.min(n, kind === 5 ? 3 : kind === i ? 2 : 4)))
    }
  return cost
}
export function victims(s) {
  const ids = shape(s).tiles[s.robber].vs.map((v) => s.houses[v])
  const adjacent = s.players.filter((p) => p.seat !== s.turn && ids.includes(p.seat))
  return adjacent.some((p) => (p.count ?? sum(p.hand)) > 0) ? adjacent.map((p) => p.seat) : []
}
