import { range } from './tiles.js'
const lerp = (a, b, t) => a + (b - a) * t
const sat = (x) => Math.min(1, Math.max(0, x))
const ease = (x) => x * x * (3 - 2 * x)
const progress = (ms, at, duration) => sat((ms - at) / duration)
const pi = Math.PI
const angle = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

// A fixed-step, damped tabletop shuffle. Coordinates are in tile widths.
// Only the number of backs affects the wash. It never reads the shuffled deck.
function wash(count, seed) {
  let bits = (seed + 1) * 173
  const noise = () => (bits = (Math.imul(1664525, bits) + 1013904223) >>> 0) / 4294967296 - 0.5
  const cols = Math.ceil(Math.sqrt(count * 1.42))
  const bodies = range(count).map((i) => {
    const x = ((i % cols) - (cols - 1) / 2) * 1.43 + noise() * 0.74
    const y = (Math.floor(i / cols) - (Math.ceil(count / cols) - 1) / 2) * 1.54 + noise() * 0.7
    return { x, y, rot: noise() * pi * 2, vx: noise() * 0.41, vy: noise() * 0.41, spin: noise() * 0.16 }
  })
  const frames = []
  for (let step = 0; step <= 68; step++) {
    for (const p of bodies) {
      const { x, y } = p
      const k = step / 68
      const spin = 0.021 + 0.009 * Math.sin(x * 0.36 + 2 * k)
      const thrust = 1 - 0.82 * ease(progress(step, 44, 24))
      p.vx = 0.87 * p.vx + 0.13 * thrust * (-y * spin * 1.55 + 0.105 * Math.sin(0.55 * y - 7 * k) - 0.006 * x)
      p.vy = 0.87 * p.vy + 0.13 * thrust * (x * spin * 0.83 + 0.096 * Math.cos(0.43 * x + 9 * k) - 0.007 * y)
      p.x += p.vx
      p.y += p.vy
      p.spin = p.spin * 0.94 + 0.0028 * thrust
      p.rot += p.spin
    }
    // Separate contacts using the two local axes of each oriented rectangle.
    for (const p of bodies) {
      p.c = Math.cos(p.rot)
      p.s = Math.sin(p.rot)
    }
    for (let iteration = 0; iteration < 3; iteration++)
      for (let i = 0; i < count; i++) {
        const a = bodies[i]
        for (let j = i + 1; j < count; j++) {
          const b = bodies[j],
            dx = b.x - a.x,
            dy = b.y - a.y
          if (Math.abs(dx) > 1.7 || Math.abs(dy) > 1.7 || dx * dx + dy * dy > 2.85) continue
          const c = Math.abs(a.c * b.c + a.s * b.s),
            s = Math.abs(a.c * b.s - a.s * b.c)
          const width = 0.509 * (1 + c) + 0.676 * s,
            height = 0.676 * (1 + c) + 0.509 * s
          let best = 2,
            nx = 0,
            ny = 0
          for (let k = 0; k < 4; k++) {
            const axis = k < 2 ? a : b
            const ux = k % 2 ? -axis.s : axis.c,
              uy = k % 2 ? axis.c : axis.s
            const d = dx * ux + dy * uy,
              overlap = (k % 2 ? height : width) - Math.abs(d)
            if (overlap < best) {
              best = overlap
              nx = ux * (d < 0 ? -1 : 1)
              ny = uy * (d < 0 ? -1 : 1)
            }
          }
          if (best <= 0) continue
          const shift = best * 0.499
          a.x -= nx * shift
          a.y -= ny * shift
          b.x += nx * shift
          b.y += ny * shift
          const hit = Math.max(0, ((a.vx - b.vx) * nx + (a.vy - b.vy) * ny) * 0.51)
          a.vx -= nx * hit
          a.vy -= ny * hit
          b.vx += nx * hit
          b.vy += ny * hit
          const torque = (dy * nx - dx * ny) * hit * 0.28
          a.spin += torque
          b.spin -= torque
        }
        const edge = 10.2
        if (Math.abs(a.y) > edge) {
          a.vy *= -0.46
          a.y = Math.sign(a.y) * edge
        }
        if (Math.abs(a.x) > 11.4) {
          a.vx *= -0.46
          a.x = Math.sign(a.x) * 11.4
        }
      }
    if (step >= 4) frames.push(bodies.map(({ x, y, rot }) => ({ x, y, rot })))
  }
  return frames
}
export const timing = { wash: 1150, stack: 2050, deal: 2240, turn: 3730, ready: 4320 }
function packets(v, frame) {
  const { full, hands } = frame,
    q = v.data
  const first = q.seats.indexOf(q.dealer)
  const order = q.seats.slice(first).concat(q.seats.slice(0, first))
  const rows = order.map((i) => hands.filter((t) => t.seat === i))
  const groups = []
  for (let k = 0; k < (q.mode === 'tw' ? 16 : 12); k += 4)
    for (const row of rows) groups.push(row.slice(k, k + 4))
  if (q.mode !== 'tw') for (const row of rows) groups.push([row[12]])
  groups.push([rows[0].at(-1)])
  let index = 0
  const to = []
  for (const [i, g] of groups.entries())
    for (const [k, t] of g.entries()) {
      if (!t) continue
      to.push({ source: full[index++], t, start: timing.deal + (i * 1110) / (groups.length - 1) + k * 16 })
    }
  // Flowers already displayed by the seat are public. The wall has no
  // corresponding identities. Do not infer who drew any particular back.
  return { to }
}
function travel(source, t, f, arc, flip = false) {
  if (f >= 1) return t
  if (f <= 0) return source
  const u = ease(f),
    rise = 4 * f * (1 - f) * arc
  const baseY = lerp(source.y, t.y, u)
  // Leave clearance for the full rotated silhouette at the far rail.
  const lift = Math.min(rise, Math.max(0, baseY - lerp(source.a, t.a, u) * 0.96 - 4) / 0.54)
  const height = lerp(source.lift, t.lift, u) + lift
  const turn = flip ? lerp(-pi, t.tilt, ease(progress(f, 0.19, 0.71))) : lerp(source.tilt, t.tilt, u)
  const a = lerp(source.a, t.a, u)
  const land = Math.sin(pi * progress(f, 0.84, 0.16)) * 0.036 * a
  return {
    ...t,
    t: flip ? t.t : f < 0.5 ? source.t : t.t,
    x: lerp(source.x, t.x, u),
    y: baseY - lift * 0.54 - land,
    a,
    rot: source.rot + angle(source.rot, t.rot) * u + 0.048 * Math.sin(pi * f),
    tilt: turn + 0.13 * Math.sin(pi * f),
    lift: height + land,
    light: t.light * progress(f, 0.72, 0.28),
  }
}
export function opening(v, frame) {
  const { full, cx, cy, pitch: a, wall, tail } = frame
  const frames = wash(full.length, v.data.round * 13 + v.data.seats.length)
  const { to } = packets(v, frame)
  // Match nearest loose backs to the nearest wall positions. Keep the two
  // layers separate so a stack lands on the base that is already in place.
  const final = frames.at(-1)
  const at = (p, t) => ({ ...t, x: cx + p.x * a, y: cy + p.y * a * 0.82, rot: p.rot, lift: 0 })
  const slots = full.map((target, i) => {
    let score = Infinity,
      best = 0
    for (const [j, p] of final.entries()) {
      if (p.used) continue
      const b = at(p, target)
      const d = (target.x - b.x) ** 2 + (target.y - b.y) ** 2
      if (d < score) {
        score = d
        best = j
      }
    }
    final[best].used = true
    return { target, best, start: timing.wash + (target.lift ? 238 : 0) + (Math.floor(i / 2) % 17) * 10 }
  })
  const flowers = full.slice(full.length - tail)
  const pauses = [
    50,
    160,
    260,
    343,
    489,
    585,
    700,
    855,
    1030,
    1520,
    1680,
    1820,
    2000,
    ...to.filter((x, i) => !i || x.start - to[i - 1].start > 32).map((x) => x.start + 305),
    3790,
    3940,
    4110,
  ]
  return {
    duration: timing.ready,
    cues: pauses,
    sample(ms) {
      if (ms >= timing.ready) return frame.tiles
      if (ms < timing.wash) {
        const t = progress(ms, 0, timing.wash) * 64,
          k = Math.min(63, Math.floor(t)),
          f = t - k
        return frames[k].map((p, i) => {
          const b = frames[k + 1][i]
          return at({ x: lerp(p.x, b.x, f), y: lerp(p.y, b.y, f), rot: lerp(p.rot, b.rot, f) }, full[i])
        })
      }
      if (ms < timing.stack)
        return slots.map(({ target, best, start }) => {
          const from = at(final[best], target)
          return travel(from, target, progress(ms, start, 490), a * (target.lift ? 2.15 : 0.77))
        })
      if (ms < timing.deal) return full
      const result = [...wall]
      for (const [i, f] of flowers.entries()) {
        const u = ease(progress(ms, 3410 + i * 21, 260))
        if (u < 1) result.push({ ...f, a: a * (1 - u), lift: f.lift + a * u, y: f.y - u * a })
      }
      for (const { source, t, start } of to) {
        const back = { ...t, tilt: 0, t: -1 }
        if (ms < timing.turn || !t.local) {
          result.push(travel(source, back, progress(ms, start, 320), a * 2.05))
        } else {
          result.push(travel(back, t, progress(ms, timing.turn + 14 * t.k, 336), t.a * 0.41, true))
        }
      }
      return result
    },
  }
}

// Use the actual previous and next public views. A discard and the next
// draw frequently arrive in one SDK message and need separate start times.
export function turn(before, after, incoming, selection = []) {
  const discard = incoming.find((e) => e.kind === '出牌')
  const draw = incoming.find((e) => e.kind === '摸牌')
  const sources = new Map(before.tiles.map((t) => [t.id, t]))
  const kept = new Set(after.tiles.map((t) => t.id))
  const used = new Set()
  const moves = new Map()
  let duration = 0
  const mark = (source, t, at, len, arc, flip = false) => {
    if (!source || !t || used.has(source.id)) return
    used.add(source.id)
    if (
      source.id === t.id &&
      source.t === t.t &&
      source.x === t.x &&
      source.y === t.y &&
      source.a === t.a &&
      source.light === t.light
    )
      return
    moves.set(t.id, { source, at, len, arc, flip })
    duration = Math.max(duration, at + len)
  }
  const departing = before.rivers.find((t) => !kept.has(t.id))
  const take = (t) => before.hands.find((s) => s.seat === t.seat && !used.has(s.id) && s.t === t.t)
  const hidden = (seat) => before.hands.findLast((s) => s.seat === seat && !used.has(s.id) && s.t < 0)
  const a = after.pitch
  const landing =
    discard &&
    after.rivers.findLast((t) => t.seat === discard.seat && t.t === discard.tile && !sources.has(t.id))
  if (landing) {
    const picked = before.hands.find(
      (t) => t.local && t.seat === landing.seat && t.k === selection[0] && t.t === landing.t,
    )
    const s = picked || take(landing) || hidden(landing.seat)
    if (s) {
      const y = picked ? s.a * 0.228 : 0
      mark({ ...s, y: s.y - y, lift: y, light: 0 }, landing, 0, 360, 2.15 * a, s.t < 0)
    }
  }
  const drawn = draw && after.hands.findLast((t) => t.seat === draw.seat)
  const removed = before.wall.filter((t) => !kept.has(t.id))
  const changes = after.melds.filter((t) => !sources.has(t.id))
  // Only one physical tile travels on a shared win. Other seats get their
  // public markers without taking anything out of their concealed hands.
  const win = incoming.findLast((e) => ['胡', '抢杠胡', '自摸', '杠上开花'].includes(e.kind))
  for (const t of after.wins) {
    const old = sources.get(t.id)
    if (old) mark(old, t, 0, 227, 0)
    else if (t.seat === win?.seat && t.t === win.tile) {
      const from = win.kind === '抢杠胡' ? before.offer?.from : win.kind === '胡' ? discard?.seat : t.seat
      const source =
        win.kind === '胡' && departing?.t === t.t
          ? departing
          : before.hands.findLast((s) => s.seat === from && (s.t === t.t || s.t < 0))
      mark(source, t, 0, 360, 1.85 * a, source?.t < 0)
    }
  }
  const delay = landing || win ? 278 : changes.length ? 220 : 0
  if (drawn) mark(removed.at(-1), drawn, delay, 390, a * 2.38, drawn.local)
  for (const [i, t] of changes.entries()) {
    const s =
      (departing && departing.t === t.t && !used.has(departing.id) ? departing : null) ||
      take(t) ||
      hidden(t.seat)
    mark(s, t, i * 26, 315, a * 1.58, s?.t < 0 && t.t >= 0)
  }
  for (const t of after.hands) {
    if (moves.has(t.id)) continue
    const s = take(t)
    if (!s) continue
    const insert = t.local && s.k === before.targets.length - 1 && Math.abs(t.k - s.k) > 1
    mark(s, t, landing ? 108 : 0, insert ? 319 : 228, insert ? s.a * 0.62 : 0)
  }
  for (const t of after.rivers) if (!moves.has(t.id)) mark(sources.get(t.id), t, 0, 212, 0)
  for (const t of after.melds) if (!moves.has(t.id)) mark(sources.get(t.id), t, 0, 227, 0)
  return {
    duration,
    delay,
    discard: !!landing,
    draw: !!drawn,
    cues: [...(changes.length ? [303] : []), ...(drawn ? [delay + 367] : [])],
    sample(ms) {
      if (ms >= duration) return after.tiles
      return after.tiles.map((t) => {
        const m = moves.get(t.id)
        return !m ? t : travel(m.source, t, progress(ms, m.at, m.len), m.arc, m.flip)
      })
    },
  }
}
