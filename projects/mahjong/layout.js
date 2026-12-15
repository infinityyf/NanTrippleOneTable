import { kinds, range } from './tiles.js'

export const side = (v, i) => {
  const seats = v.data.seats,
    n = seats.length
  const offset = (seats.indexOf(i) - Math.max(0, seats.indexOf(v.me.seat)) + n) % n
  return n === 2 ? 2 * offset : n === 3 && offset === 2 ? 3 : offset
}
export const half = Math.PI / 2
export const blank = (id, x, y, a, rot = 0, lift = 0) => ({
  id,
  x,
  y,
  a,
  rot,
  lift,
  t: -1,
  tilt: 0,
  light: 0,
})

// Wall indices identify anonymous places on the felt. No hidden values,
// shuffle order, random state or opponent hand positions enter the renderer.
function walls(v, frame) {
  const { pitch: a, unit, cx, cy, portrait } = frame,
    q = v.data
  const total = q.mode ? kinds(q.mode).length * 4 + (q.mode === 'tw' ? 8 : 0) : 0
  const columns = total / 2,
    edge = Math.ceil(columns / 4)
  const dealer = side(v, q.dealer)
  const offset = Math.floor(edge * 0.29)
  const ring = []
  for (let j = 0; j < 4; j++) {
    const edgeCount = Math.floor((columns * (j + 1)) / 4) - Math.floor((columns * j) / 4)
    const d = (dealer + j) % 4,
      sign = d > 1 ? -1 : 1
    for (let k = 0; k < edgeCount; k++) {
      const dx = (k - (edgeCount - 1) / 2) * a * 1.022
      const dy =
        unit *
        (d % 2
          ? portrait
            ? 0.355
            : 0.418
          : portrait
            ? 0.348
            : d === 2 && frame.w <= frame.h * 1.6
              ? 0.326
              : 0.351)
      ring.push({
        x: cx + sign * (d % 2 ? dy : dx),
        y: cy + sign * (d % 2 ? -dx : dy) * 0.82,
        rot: -d * half,
      })
    }
  }
  const full = range(total).map((i) => {
    const p = ring[(Math.floor(i / 2) + offset) % columns]
    const z = (i % 2 ? 0 : 0.64) * a
    return blank('w' + i, p.x, p.y - z * 0.57236, a, p.rot, z)
  })
  // Include the visible backs of the sealed end. Only the live count is
  // displayed on the dial. Replacement draws consume the other end.
  const flowers = q.players.reduce((n, p) => n + (p.flowers?.length || 0), 0)
  const quads = q.players.reduce(
    (n, p) => n + p.melds.filter((m) => !m.tiles.length || m.tiles.length === 4).length,
    0,
  )
  const dead = q.mode === 'tw' ? 16 + quads : ['gd', 'red'].includes(q.mode) ? 4 : 0
  const length = Math.min(total, q.left + dead)
  const tail = Math.min(total - length, flowers + (q.mode === 'duo' ? 0 : quads))
  const head = total - length - tail
  return { full, head, tail, wall: full.slice(head, total - tail) }
}

export function arrange(v, w, h) {
  const q = v.data,
    portrait = w < h * 1.14
  const cx = w / 2,
    cy = h * 0.455,
    unit = Math.min(h, w * 0.985)
  const pitch = unit * (portrait ? 0.0368 : 0.0396),
    step = pitch * 1.022
  const frame = { pitch, unit, cx, cy, portrait, w, h }
  const { full, head, tail, wall } = walls(v, frame)
  const tiles = [...wall],
    hands = [],
    rivers = [],
    melds = [],
    targets = []
  const last = q.events.findLast((e) => e.kind === '出牌')
  const longest = Math.max(1, ...q.players.map((p) => Math.ceil(p.river.length / 6)))
  const river = Math.min(pitch, (unit * (portrait ? 0.229 : 0.203)) / (1.42 * longest - 0.48))
  const rackDistance = portrait
    ? w * 0.448
    : Math.min(w * 0.422, Math.max(unit * 0.505, w / 2 - Math.max(unit * 0.218, 118) - pitch), unit * 0.74)
  for (const p of q.players) {
    const j = side(v, p.seat),
      angle = -j * half
    const cos = Math.cos(angle),
      sin = Math.sin(angle)
    const place = (id, dx, dy, a, t = -1) => ({
      ...blank(id, cx + dx * cos - dy * sin, cy + (dy * cos + dx * sin) * 0.82, a, angle),
      t,
      seat: p.seat,
    })
    p.river.forEach((t, k) => {
      const x = place(
        'r' + p.seat + '-' + k,
        ((k % 6) - 2.5) * river * 1.045,
        unit * 0.141 + Math.floor(k / 6) * river * 1.42,
        river,
        t,
      )
      if (last?.seat === p.seat && last.tile === t && k === p.river.length - 1) x.light = 0.84
      rivers.push(x)
    })
    const local = v.me.seat === p.seat
    const groups = p.melds.map((m) => (m.tiles.length ? m.tiles : [-1, -1, -1, -1]))
    const span = groups.reduce((n, g) => n + g.length + 0.3, 0)
    const n = local ? q.hand.length : p.count
    let handAt, callAt
    if (!local) {
      const dist =
        j % 2
          ? rackDistance
          : unit *
            (portrait
              ? Math.min(0.589, (h / unit) * (w < h * 0.81 ? 0.359 : 0.432))
              : j === 2 && w <= 1.6 * h
                ? 0.433
                : 0.478)
      const first = (-(n + span - 1) * step) / 2
      handAt = (k) => place('h' + p.seat + '-' + k, first + k * step, dist, pitch)
      callAt = (i, t) => place('m' + p.seat + '-' + i, first + (n + 0.35 + i) * step, dist, pitch, t)
    } else {
      const width = w * (portrait ? 0.966 : 0.92)
      const callWidth = span ? step * (span + 0.62) : 0
      const a = Math.min((width - callWidth) / (n * 1.025 + 0.36), width / (14 * 1.025 + 0.36), h * 0.112)
      const y = h - Math.max(h * 0.106, a * 0.93)
      const center = cx - callWidth / 2,
        gap = q.drawn !== null ? 0.28 : 0
      handAt = (k) => {
        const x = center + ((k - (n - 1) / 2) * 1.025 + (k === n - 1 ? gap : 0) - gap / 2) * a
        const t = q.hand[k]
        targets.push({ x: x - a * 0.51, y: y - a * 0.75, w: a * 1.02, h: a * 1.53, k, t })
        return { ...blank('h' + p.seat + '-' + k, x, y, a), seat: p.seat, t, tilt: 0.228, local: true }
      }
      callAt = (i, t) => ({
        ...blank('m' + p.seat + '-' + i, center + ((n * 1.025 + 0.36) * a) / 2 + (i + 1) * step, y, pitch),
        seat: p.seat,
        t,
      })
    }
    for (let k = 0; k < n; k++) hands.push({ ...handAt(k), k })
    let i = 0
    groups.forEach((g, m) => {
      g.forEach((t, k) =>
        melds.push({ ...callAt(i++, t), id: 'm' + p.seat + '-' + m + '-' + k, from: p.melds[m].from }),
      )
      i += 0.3
    })
  }
  tiles.push(...rivers, ...hands, ...melds)
  return { ...frame, full, wall, head, tail, tiles, hands, rivers, melds, targets }
}
