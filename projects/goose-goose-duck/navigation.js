// A three-unit cell samples the traced plan, never a connection between room centers.
// 0 = solid. The positive value is the clearance in cells to the closest wall.
const step = 3,
  width = 400,
  height = 300,
  size = width * height
const data = new WeakMap()
const cell = (x, y) => Math.floor(x / step) + width * Math.floor(y / step)
const point = (j, z) => ({ x: ((j % width) + 0.5) * step, y: (Math.floor(j / width) + 0.5) * step, z })
function raster(map) {
  if (data.has(map)) return data.get(map)
  const open = new Uint8Array(size),
    room = new Int8Array(size).fill(-1)
  function fill({ vertices: v, i }, value) {
    const ys = v.map((q) => q[1])
    for (
      let y = Math.max(0, Math.floor(Math.min(...ys) / step));
      y < height && y * step < Math.max(...ys);
      y++
    ) {
      const cuts = [],
        sy = (y + 0.5) * step
      for (let j = 0; j < v.length; j++) {
        const a = v.at(j - 1),
          b = v[j]
        if (a[1] > sy !== b[1] > sy) cuts.push(a[0] + ((sy - a[1]) * (b[0] - a[0])) / (b[1] - a[1]))
      }
      cuts.sort((a, b) => a - b)
      for (let j = 0; j < cuts.length; j += 2) {
        const lo = y * width + Math.max(0, Math.ceil(cuts[j] / step - 0.5))
        const hi = y * width + Math.min(width, Math.ceil(cuts[j + 1] / step - 0.5))
        open.fill(value, lo, hi)
        room.fill(i, lo, hi)
      }
    }
  }
  for (const v of map.shapes) fill(v, 255)
  for (const v of map.holes) fill(v, 0)
  for (const wall of map.walls) {
    for (let i = 1; i < wall.length; i++) {
      const [x, y] = wall[i - 1],
        [a, b] = wall[i],
        n = Math.ceil(Math.hypot(a - x, b - y))
      for (let j = 0; j <= n; j++) {
        const cx = x + ((a - x) * j) / n,
          cy = y + ((b - y) * j) / n
        for (const dx of [-1.55, 0, 1.55]) for (const dy of [-1.55, 0, 1.55]) open[cell(cx + dx, cy + dy)] = 0
      }
    }
  }
  const light = open.slice()
  for (const obj of map.solids) fill(obj, 0)
  for (let j = width + 1; j < size - width - 1; j++)
    if (open[j])
      open[j] = 1 + Math.min(254, open[j - 1], open[j - width - 1], open[j - width], open[j - width + 1])
  for (let j = size - width - 2; j > width; j--)
    if (open[j])
      open[j] = Math.min(
        open[j],
        1 + Math.min(open[j + 1], open[j + width - 1], open[j + width], open[j + width + 1]),
      )
  const result = { open, light, room, cache: new Map() }
  data.set(map, result)
  return result
}
export function floor(map, p, margin = 0) {
  return (
    p.x >= 0 &&
    p.y >= 0 &&
    p.x < 1200 &&
    p.y < 900 &&
    raster(map).open[cell(p.x, p.y)] > Math.ceil(margin / step)
  )
}
export function roomNumber(map, p) {
  const g = raster(map),
    idx = cell(p.x, p.y)
  return g.open[idx] ? g.room[idx] : -1
}
// Visit every touched cell including both sides of an exact corner. Sampling the
// ray at fixed intervals can miss a wall when a segment grazes a jamb.
function clear(grid, from, to, radius, avoid) {
  const dx = to.x - from.x,
    dy = to.y - from.y
  let x = Math.floor(from.x / step),
    y = Math.floor(from.y / step)
  const tx = Math.floor(to.x / step),
    ty = Math.floor(to.y / step),
    sx = Math.sign(dx),
    sy = Math.sign(dy)
  const valid = (j) => grid[j] > radius && !avoid?.[j]
  let a = dx ? ((x + (sx > 0)) * step - from.x) / dx : Infinity
  let b = dy ? ((y + (sy > 0)) * step - from.y) / dy : Infinity
  const ax = step / Math.abs(dx),
    by = step / Math.abs(dy)
  for (;;) {
    const j = x + y * width
    if (!valid(j)) return false
    if (x === tx && y === ty) return true
    if (x !== tx && y !== ty && Math.abs(a - b) < 1e-9 && (!valid(j + sx) || !valid(j + sy * width)))
      return false
    if (y === ty || (a < b && x !== tx)) {
      x += sx
      a += ax
    } else {
      y += sy
      b += by
    }
  }
}
export function stepClear(map, p, q) {
  return floor(map, q, 6) && clear(raster(map).open, p, q, 2)
}
export function sight(map, p, q) {
  return p.z === q.z && clear(raster(map).light, p, q, 0)
}
// Search backwards so many seats heading for the same bell, repair or portal
// can reuse a distance field. No player state is stored in the cache.
let searchQueue
const dirs = [1, -1, width, -width]
function flow(map, goal, blocked) {
  const { open, cache } = raster(map),
    key = goal + '|' + blocked.join(',')
  if (cache.has(key)) return cache.get(key)
  const avoid = blocked.length ? new Uint8Array(size) : null
  for (const i of blocked) {
    const vertices = hazardRegion(map, i)
    if (vertices) {
      const xs = vertices.map((v) => v[0]),
        ys = vertices.map((v) => v[1])
      const right = Math.ceil(Math.max(...xs) / step),
        bottom = Math.ceil(Math.max(...ys) / step)
      for (let a = Math.floor(Math.min(...xs) / step); a <= right; a++)
        for (let b = Math.floor(Math.min(...ys) / step); b <= bottom; b++) {
          if (enclosed(vertices, point(a + b * width, 0))) avoid[b * width + a] = 1
        }
      continue
    }
    const { x, y, r } = map.nodes[i],
      radius = r + (i === 16 || i === 17 ? -3 : 1)
    for (let a = Math.max(0, Math.floor((x - radius) / step)); a < width && a * step < x + radius; a++)
      for (let b = Math.max(0, Math.floor((y - radius) / step)); b < height && b * step < y + radius; b++)
        if (((a + 0.5) * step - x) ** 2 + ((b + 0.5) * step - y) ** 2 < radius ** 2) avoid[b * width + a] = 1
  }
  // Each worker runs synchronously. Only the distances need to survive the search.
  const field = new Int16Array(size)
  const queue = (searchQueue ??= new Int32Array(size))
  let len = 0
  if (open[goal] > 2 && !avoid?.[goal]) {
    queue[len++] = goal
    field[goal] = 1
  }
  for (let j = 0; j < len; j++) {
    const a = queue[j]
    for (let d = 0; d < 4; d++) {
      const b = a + dirs[d]
      if (!field[b] && open[b] > 2 && !avoid?.[b]) {
        field[b] = field[a] + 1
        queue[len++] = b
      }
    }
  }
  const out = { field, avoid }
  if (cache.size >= map.nodes.length + 2) cache.delete(cache.keys().next().value)
  cache.set(key, out)
  return out
}
export function route(map, origin, index, blocked = []) {
  const from = typeof origin === 'number' ? map.nodes[origin] : origin,
    to = typeof index === 'number' ? map.nodes[index] : index
  if (!from || !to || from.z !== to.z || blocked.includes(index)) return []
  const { open } = raster(map),
    end = cell(to.x, to.y)
  if (!blocked.length && clear(open, from, to, 2)) return [{ x: to.x, y: to.y, z: to.z }]
  const { field, avoid } = flow(map, end, blocked)
  let j = cell(from.x, from.y)
  if (!field[j]) return []
  const chain = []
  while (j !== end) {
    let best = j
    for (const d of dirs) {
      const k = j + d
      if (field[k] === field[j] - 1 && (best === j || open[k] > open[best])) best = k
    }
    if (best === j) return []
    j = best
    chain.push(point(j, to.z))
  }
  chain.push({ x: to.x, y: to.y, z: to.z })
  const path = []
  let p = from
  for (let i = 0; i < chain.length; i++) {
    let next = i
    while (next + 1 < chain.length && clear(open, p, chain[next + 1], 2, avoid)) next++
    p = chain[next]
    path.push(p)
    i = next
  }
  return path
}
// Regions shared by warnings, damage, debris and pathfinding. Bridges retain
// their exact floor shapes. Points for the other mechanisms use world units.
export function hazardRegion(m, i) {
  if (m.id === 6 && i >= 13 && i <= 15) return m.shapes.find((v) => v.i === i).vertices
  if (m.id === 6 && i === 16)
    return [
      [385, 165],
      [789, 165],
      [789, 223],
      [385, 223],
    ]
  if (m.id === 4 && i === 10)
    return [
      [643, 603],
      [733, 603],
      [746, 650],
      [734, 712],
      [642, 712],
      [628, 650],
    ]
  if (m.id === 10 && i === 0)
    return [
      [56, 498],
      [780, 498],
      [780, 476],
      [859, 476],
      [844, 545],
      [799, 580],
      [56, 580],
    ]
  if (m.id === 11 && i === 10)
    return [
      [161, 421],
      [914, 421],
      [914, 465],
      [683, 465],
      [683, 720],
      [619, 720],
      [619, 466],
      [161, 466],
    ]
  return null
}
export function enclosed(points, p) {
  let inside = false
  for (let j = 0; j < points.length; j++) {
    const [x, y] = points[j],
      [a, b] = points.at(j - 1)
    if (y > p.y !== b > p.y && p.x < x + ((a - x) * (p.y - y)) / (b - y)) inside = !inside
  }
  return inside
}
export function inHazard(m, i, p) {
  const vertices = hazardRegion(m, i)
  if (vertices) return enclosed(vertices, p)
  const n = m.nodes[i]
  return Math.hypot(p.x - n.x, p.y - n.y) < n.r
}
// Cast from the same cell used by server sight checks. Reuse the stationary
// footprint while the camera eases and UI animations continue.
const beams = Array.from({ length: 384 }, (_, i) => {
  const a = (i * Math.PI) / 192
  return [Math.cos(a), Math.sin(a)]
})
let lastMap, lastCell, outline
export function visibility(m, p) {
  const index = cell(p.x, p.y)
  if (lastMap === m && lastCell === index) return outline
  const { light } = raster(m)
  const { x, y } = point(index, p.z)
  lastMap = m
  lastCell = index
  outline = beams.map(([dx, dy]) => {
    const sx = Math.sign(dx),
      sy = Math.sign(dy) * width
    const u = step / Math.abs(dx),
      v = step / Math.abs(dy)
    let a = u / 2,
      b = v / 2,
      d = 0,
      j = index
    while (light[j] && d < 450) {
      if (a <= b) {
        d = a
        a += u
        j += sx
      } else {
        d = b
        b += v
        j += sy
      }
    }
    return [x + dx * (d + 3), y + dy * (d + 3)]
  })
  return outline
}
