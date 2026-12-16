import { R, delta, doors } from '../catalog/public.js'
export function tile(id, floor, x, y, rot = 0) {
  return { id, floor, x, y, rot, marks: [], drops: [] }
}
export function initial() {
  return [
    tile('entrance_hall', 'ground', 1, 0),
    tile('foyer', 'ground', 0, 0),
    tile('grand_staircase', 'ground', -1, 0),
    tile('upper_landing', 'upper', 0, 0),
    tile('basement_landing', 'basement', 0, 0),
  ]
}
export const room = (s, id) => s.board.find((r) => r.id === id)
export const nextTo = (s, t, d) =>
  s.board.find((r) => r.floor === t.floor && r.x === t.x + delta[d][0] && r.y === t.y + delta[d][1])
export const opposite = (d) => (d + 2) % 4
export function exits(s, t) {
  return doors(t).filter((d) => !nextTo(s, t, d))
}
export function links(s, id) {
  const t = room(s, id)
  if (!t || t.gone) return []
  const adj = doors(t)
    .map((d) => [nextTo(s, t, d), d])
    .filter(([r, d]) => r && !r.gone && doors(r).includes(opposite(d)))
    .map(([r, d]) => ({ to: r.id, d }))
  for (const pair of [['grand_staircase', 'upper_landing'], ['foyer', 'stairs_from_basement'], ...s.tunnels]) {
    if (pair.includes(id)) {
      const to = pair.find((i) => i !== id)
      if (room(s, to) && !room(s, to).gone) adj.push({ to, d: -1 })
    }
  }
  return adj
}
export function distances(s, from) {
  const dist = { [from]: 0 },
    queue = [from]
  for (const id of queue)
    for (const { to } of links(s, id))
      if (!(to in dist)) {
        dist[to] = dist[id] + 1
        queue.push(to)
      }
  return dist
}
export function rotations(s, t, d, id) {
  if (!exits(s, t).includes(d) || !R[id].allowed_floors.includes(t.floor)) return []
  const [x, y] = delta[d],
    tiles = []
  for (let a = 0; a < 4; a++) {
    const u = tile(id, t.floor, t.x + x, t.y + y, a)
    if (!doors(u).includes(opposite(d))) continue
    const tmp = { board: [...s.board, u] }
    if (tmp.board.some((r) => !r.gone && r.floor === t.floor && exits(tmp, r).length)) tiles.push(u)
  }
  return tiles
}
export function discover(s, t, d) {
  for (const id of s.decks.room) {
    if (!R[id].allowed_floors.includes(t.floor)) continue
    const options = rotations(s, t, d, id)
    if (options.length) return { id, options }
  }
  return null
}
export function locations(s, id, floor) {
  const list = []
  for (const t of s.board)
    if (!t.gone && (!floor || t.floor === floor))
      for (const d of exits(s, t)) list.push(...rotations(s, t, d, id))
  return list
}
export function place(s, u) {
  const i = s.decks.room.indexOf(u.id)
  if (i < 0 || room(s, u.id)) throw Error('invalid placement')
  s.decks.room.splice(i, 1)
  s.board.push(u)
  return u
}
export function bring(s, id, floor, farFrom = null) {
  if (room(s, id)) return room(s, id)
  if (!s.decks.room.includes(id)) return null
  const ls = locations(s, id, floor)
  if (farFrom) {
    const dist = distances(s, farFrom)
    const cost = (t) => Math.min(...links({ ...s, board: [...s.board, t] }, id).map(({ to }) => dist[to] ?? 0))
    const scores = new Map(ls.map((t) => [t, cost(t)]))
    ls.sort((a, b) => scores.get(b) - scores.get(a))
  }
  return ls.length ? place(s, ls[0]) : null
}
export function canSee(s, a, b) {
  const t = room(s, a),
    u = room(s, b)
  if (!t || !u || t.floor !== u.floor || (t.x !== u.x && t.y !== u.y)) return false
  const d = t.x === u.x ? (t.y < u.y ? 2 : 0) : t.x < u.x ? 1 : 3
  for (let r = t; r; r = nextTo(s, r, d)) {
    if (r.marks.includes('烟雾')) return false
    if (r === u) return true
    if (!links(s, r.id).some((e) => e.d === d)) return false
  }
  return false
}
