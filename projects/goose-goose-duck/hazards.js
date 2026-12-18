import { enclosed, hazardRegion } from './navigation.js'
import { segment } from './maps.js'

// Positions are measured along the track, including both sides of a bend.
// The same clipped polyline is swept on the server and painted on both maps.
function track(points, radius, half, seconds) {
  const path = []
  let length = 0
  for (const [x, y] of points) {
    const last = path.at(-1)
    if (last) length += Math.hypot(x - last.x, y - last.y)
    path.push({ x, y, at: length })
  }
  return { path, radius, half, length, seconds }
}
export const tracks = {
  滚石: track(
    [
      [389, 196],
      [674, 196],
    ],
    25,
    0,
    3,
  ),
  校车: track(
    [
      [77, 532],
      [753, 532],
      [790, 521],
      [805, 483],
      [805, 171],
    ],
    27,
    30,
    5,
  ),
  失控列车: track(
    [
      [534, 451],
      [814, 451],
      [827, 463],
      [827, 522],
      [809, 540],
      [706, 540],
      [665, 582],
      [665, 683],
      [651, 704],
      [553, 704],
      [534, 686],
      [534, 451],
    ],
    17,
    24,
    5,
  ),
}
export const travel = (line, remaining) => line.length * Math.min(1, 1 - remaining / 0.72)
export function along(line, at) {
  const { path, length } = line
  at = Math.max(0, Math.min(at, length))
  const i = path.findIndex((p, i) => i && p.at >= at)
  const a = path[i - 1],
    b = path[i]
  const u = (at - a.at) / (b.at - a.at)
  return { x: a.x + u * (b.x - a.x), y: a.y + u * (b.y - a.y), angle: Math.atan2(b.y - a.y, b.x - a.x) }
}
export function swept(line, start, end) {
  const a = Math.max(0, start - line.half),
    b = Math.min(line.length, end + line.half)
  return [along(line, a), ...line.path.filter((p) => p.at > a && p.at < b), along(line, b)]
}
export function touches(path, radius, p) {
  return path.some((q, i) => i > 0 && segment(p, path[i - 1], q) <= radius)
}
export function dangerAreas(m, name, i) {
  if (name === '地陷')
    return [
      { x: 1030, y: 562, r: 49 },
      { x: 572, y: 628, r: 62 },
      { x: 210, y: 324, r: 49 },
    ]
  const vertices = hazardRegion(m, i) || m.shapes.find((s) => s.i === i)?.vertices
  return [vertices ? { vertices } : m.nodes[i]]
}
export const insideDanger = (areas, p) =>
  !p.z && areas.some((a) => (a.vertices ? enclosed(a.vertices, p) : Math.hypot(p.x - a.x, p.y - a.y) <= a.r))
