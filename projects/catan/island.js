import { randomInt } from 'node:crypto'
import { blank, shape, spiral, sum } from './board.js'

export const dice = () => [randomInt(1, 7), randomInt(1, 7)]
function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
}
const pile = (counts) => shuffle(counts.flatMap((n, i) => Array(n).fill(i)))
const base = {
  land: [4, 2, 0, 3, 1, 2, 1, 3, 0, 5, 0, 4, 0, 4, 3, 2, 1, 3, 2],
  numbers: [10, 2, 9, 12, 6, 4, 10, 9, 11, 0, 3, 8, 8, 3, 4, 5, 5, 6, 11],
  sequence: [5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11],
  docks: [
    [0, 5, 5],
    [1, 0, 3],
    [6, 0, 4],
    [11, 1, 5],
    [15, 2, 2],
    [17, 2, 5],
    [16, 3, 5],
    [12, 4, 1],
    [3, 5, 0],
  ],
  // In colour order. Each entry is [village x,y, road endpoint x,y], starred village last.
  placements: [
    [
      [-1, -5, 0, -4],
      [-3, 1, -2, 2],
    ],
    [
      [2, 4, 2, 2],
      [-2, 4, -1, 5],
    ],
    [
      [3, 1, 3, -1],
      [-2, -2, -3, -1],
    ],
    [
      [2, -4, 1, -5],
      [0, 4, 1, 5],
    ],
  ],
}
const extension = {
  land: [1, 2, 5, 1, 3, 4, 1, 0, 4, 0, 3, 2, 5, 2, 3, 4, 2, 3, 0, 4, 2, 1, 0, 0, 3, 0, 3, 1, 2, 4],
  numbers: [10, 6, 0, 6, 2, 9, 11, 3, 11, 5, 10, 4, 0, 5, 4, 6, 3, 8, 12, 10, 2, 4, 11, 8, 3, 9, 5, 9, 12, 8],
  sequence: [2, 5, 4, 6, 3, 9, 8, 11, 11, 10, 6, 3, 8, 4, 8, 10, 11, 12, 10, 5, 4, 9, 5, 9, 12, 3, 2, 6],
  docks: [
    [0, 5, 5],
    [1, 0, 2],
    [6, 0, 5],
    [17, 1, 5],
    [26, 1, 1],
    [29, 1, 2],
    [28, 2, 0],
    [27, 3, 5],
    [23, 4, 3],
    [12, 3, 5],
    [7, 4, 4],
  ],
  placements: [
    [
      [-4, -5, -3, -4],
      [-2, 1, -3, 2],
    ],
    [
      [5, 2, 4, 1],
      [2, 1, 2, -1],
    ],
    [
      [4, -5, 3, -4],
      [1, -2, 1, -4],
    ],
    [
      [-3, 8, -2, 7],
      [0, 1, -1, 2],
    ],
    [
      [-1, -10, -1, -8],
      [-1, -2, -1, -4],
    ],
    [
      [3, 8, 2, 7],
      [1, 4, 2, 5],
    ],
  ],
}
export function setup({ seats, bots = [] }) {
  const large = seats.length > 4
  const players = seats.map((seat, color) => ({
    seat,
    ...(bots.includes(seat) ? { bot: true } : {}),
    color,
    hand: blank(),
    dev: [],
    fresh: [],
    army: 0,
    length: 0,
  }))
  const { tiles, edges, points } = shape({ players })
  const board = large ? extension : base
  return {
    players,
    phase: 'map',
    turn: 0,
    main: 0,
    second: 0,
    round: 0,
    mode: 'fixed',
    winner: 0,
    land: [...board.land],
    numbers: [...board.numbers],
    robber: board.land.indexOf(5),
    ports: board.docks.map(([t, side, kind]) => ({ edge: tiles[t].es[side], kind })),
    houses: points.map(() => 0),
    cities: points.map(() => false),
    roads: edges.map(() => 0),
    inactive: -1,
    bank: blank(large ? 24 : 19),
    deck: pile(large ? [20, 3, 3, 3, 1, 1, 1, 1, 1] : [14, 2, 2, 2, 1, 1, 1, 1, 1]),
    army: 0,
    longest: 0,
    roll: [],
    played: false,
    resume: '',
    free: 0,
    anchor: -1,
    draft: [],
    history: [],
    offers: [],
    serial: 0,
    discards: {},
    notices: {},
    payouts: [],
    event: 0,
  }
}
export function grant(s, p, v) {
  for (const t of shape(s).points[v].tiles) {
    const r = s.land[t]
    if (r !== 5) {
      s.bank[r]--
      p.hand[r]++
    }
  }
}
function starter(s) {
  let tied = s.players.map((p) => p.seat)
  do {
    const results = tied.map((seat) => ({ seat, total: sum(dice()) }))
    const high = Math.max(...results.map((r) => r.total))
    tied = results.filter((r) => r.total === high).map((r) => r.seat)
    s.history.unshift('先手掷骰 · ' + results.map((r) => r.seat + '席 ' + r.total + '点').join('，'))
  } while (tied.length > 1)
  return tied[0]
}
export function openIsland(s, mode, seat) {
  const n = s.players.length,
    large = n > 4
  const { points, edges } = shape(s)
  const preset = large ? extension : base
  s.mode = mode
  s.main = s.turn = mode === 'fixed' && !large ? seat : starter(s)
  const start = s.players.findIndex((p) => p.seat === s.turn)
  const order = Array.from({ length: n }, (_, i) => s.players[(start + i) % n].seat)
  s.second = large ? order[3] : 0
  if (mode === 'random') {
    s.land = shuffle(s.land)
    s.numbers.fill(0)
    let next = 0
    for (const i of spiral(large)) if (s.land[i] !== 5) s.numbers[i] = preset.sequence[next++]
    const ports = shuffle(s.ports.map((p) => p.kind))
    s.ports.forEach((p, i) => (p.kind = ports[i]))
    s.robber = randomInt(2) ? s.land.indexOf(5) : s.land.lastIndexOf(5)
    s.phase = 'village'
    s.draft = order.concat(order.slice().reverse())
    return
  }
  const palette = n === 3 ? [1, 2, 3] : n === 5 ? shuffle([0, 1, 2, 3, 4, 5]) : s.players.map((p) => p.color)
  if (n === 5) s.inactive = palette.pop()
  s.players.forEach((p, i) => (p.color = palette[i]))
  const vertex = (x, y) => points.findIndex((pt) => pt.x === x && pt.y === y)
  preset.placements.forEach((pair, color) => {
    const owner = s.players.find((p) => p.color === color)
    if (!owner && color !== s.inactive) return
    pair.forEach(([x, y, a, b], j) => {
      const v = vertex(x, y)
      s.houses[v] = owner?.seat ?? -1
      if (!owner) return
      const e = points[v].edges.find((k) => edges[k].ends.includes(vertex(a, b)))
      s.roads[e] = owner.seat
      if (j === 1) grant(s, owner, v)
    })
  })
  s.round = 1
  s.phase = 'roll'
}
