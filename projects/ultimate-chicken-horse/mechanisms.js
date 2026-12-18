import { items, terrain, attachments, dirs, local, cells, rect, overlap, clamp } from './world.js'

export const triangle = (t) => 1 - Math.abs(1 - (t % 2))
const tau = Math.PI * 2
export function compile(map, blocks, damage = {}) {
  const list = [...terrain(map), ...blocks].filter((b) => !(damage[b.id] >= 3))
  const links = list.some((b) => items[b.k]?.attach) ? (attachments(list) ?? {}) : {},
    weight = {}
  for (const b of list)
    if (links[b.id] && items[b.k]?.solid) {
      const key = links[b.id]
      weight[key] = (weight[key] || 0) + Math.min(6, b.w * b.h)
    }
  const motors = list.filter((b) => items[b.k]?.motor || b.k === 'falling_block')
  return { map, list, links, weight, motors }
}
function motion(b, time, fx, weight) {
  const t = time / (1 + 0.08 * weight)
  const [dx, dy] = dirs[b.r]
  let x = 0,
    y = 0,
    a = 0
  switch (b.k) {
    case 'purple_platform':
    case 'blue_platform':
    case 'fan_platform': {
      const len = b.k === 'purple_platform' ? 14 : 6
      const d = triangle((t * 2) / len) * len
      x = d * dx
      y = d * dy
      break
    }
    case 'red_platform': {
      const d = triangle(t / 4.25) * 6
      x = (dx + dy) * d
      y = (dy - dx) * d
      break
    }
    case 'gear':
      a = (t * tau) / 4
      break
    case 'tire':
      a = ((Math.floor(t / 1.75) + Math.min(1, (t % 1.75) / 1.2)) * tau) / 4
      break
    case 'dance_mover': {
      const d = (fx[b.id] || 0) / 30
      x = dx * clamp(d, 0, 6)
      y = dy * clamp(d, 0, 6) - Math.max(0, d - 6)
      break
    }
    case 'falling_block':
      if (fx[b.id]) y = clamp((time * 60 - fx[b.id] - 18) ** 2 / 120, 0, 7) * (time * 60 > fx[b.id] + 18)
      break
  }
  return { x, y, a, cx: b.x + b.w / 2, cy: b.y + b.h / 2 }
}
function transform(b, m) {
  let x = b.x + m.x,
    y = b.y + m.y
  if (m.a) {
    const u = b.x + b.w / 2 - m.cx,
      v = b.y + b.h / 2 - m.cy
    x += u * (Math.cos(m.a) - 1) - v * Math.sin(m.a)
    y += u * Math.sin(m.a) + v * (Math.cos(m.a) - 1)
  }
  return { ...b, x, y, angle: m.a }
}
// Static layout is shared. Only phase, triggers, projectiles and pickups require a snapshot.
export function scene(level, tick, fx = {}, damage = {}, shots = []) {
  const t = tick / 60,
    solids = [],
    hazards = [],
    sprites = [],
    sensors = [],
    moves = {},
    portals = [],
    holes = [],
    guns = []
  for (const b of level.motors) moves[b.id] = motion(b, t, fx, level.weight[b.id] || 0)
  function solid(b, c = b, one = false, id = b.id) {
    solids.push({ ...c, k: b.k, r: b.r, id, owner: b.owner, one })
  }
  function hurt(b, c, kind = 'spikes') {
    hazards.push({ ...c, id: b.id, owner: b.owner, kind })
  }
  if (level.map === 1) hurt({ id: -22, owner: 0 }, rect(22.8, 16.5, 6, 3), 'thresher')
  if (level.map === 2) {
    const boat = { ...rect(8 + 14 * triangle(t / 5), 15, 6, 0.55), id: -20, k: 'boat', r: 0, owner: 0 }
    solid(boat)
    sprites.push(boat)
    hurt({ id: -21, owner: 0 }, rect(0, 15.7, 36, 6), 'sea')
  }
  for (const src of level.list) {
    if (damage[src.id] >= 3) continue
    const m = moves[level.links[src.id] ?? src.id]
    const b = m ? transform(src, m) : src
    const { id, k, r, x, y } = b,
      f = fx[id] || 0
    if (k === 'floor') {
      solids.push(b)
      continue
    }
    if ((k === 'magnet_platform' && f) || (['coin', 'slowatch', 'jetpack'].includes(k) && f)) continue
    sprites.push(b)
    if (items[k].solid) {
      if (k === 'door') solid(b, local(b, 0, 0, 1, 1 + 2 * clamp(Math.sin(t * 2) * 3, 0, 1)))
      else if (k === 'hockey_shooter') solid(b, local(b, 0, 1, 1, 1))
      else if (k === 'stairs' || k === 'l_girder' || k === 'scaffold') for (const c of cells(b)) solid(b, c)
      else solids.push(b)
    }
    switch (k) {
      case 'fan_platform':
        hurt(b, local(b, 0.2, 1, 1.6, 0.65), 'saw')
        break
      case 'ferris_wheel':
        for (let i = 0; i < 4; i++) {
          const a = (i / 4 + (t / 9) * (r % 2 ? -1 : 1)) * tau
          solid(
            b,
            rect(x + b.w / 2 + 2.5 * Math.cos(a) - 1, y + b.h / 2 + 2.5 * Math.sin(a) - 0.3, 2, 0.6),
            false,
            200 + id * 4 + i,
          )
        }
        break
      case 'hydrant':
        solid(b, local(b, 0, -2.5 * clamp(Math.sin(t * 2) * 2, 0, 1), 1, 0.15), true, 400 + id)
        break
      case 'spike_ball':
        hurt(b, rect(x + 0.12, y + 0.12, 0.76, 0.76), 'ball')
        break
      case 'barbed_wire':
        hurt(b, local(b, 0.08, 0.42, 1.84, 0.58), 'wire')
        break
      case 'spinning_saw': {
        const a = (t * tau) / 5 + (r * tau) / 4
        hurt(b, rect(x - 0.15 + 2.65 * Math.cos(a), y - 0.15 + 2.65 * Math.sin(a), 1.3, 1.3), 'saw')
        break
      }
      case 'linear_saw':
        hurt(b, local(b, 4.6 * triangle(t / 2), -1, 1.4, 1), 'saw')
        break
      case 'wrecking_ball': {
        const a = 1.15 * Math.sin((t * tau) / 3.3)
        hurt(b, local(b, 4 * Math.sin(a) - 0.5, 4 * Math.cos(a) - 0.5, 2, 2), 'wreck')
        break
      }
      case 'flipping_block':
        hurt(b, local(b, 0.04, Math.floor(t / 3) % 2 ? 1 : -0.42, 0.92, 0.42))
        break
      case 'trigger_spikes':
        if (f && tick - f >= 20 && tick - f < 139) hurt(b, local(b, 0, -0.85, 3, 0.85))
        break
      case 'punching_flower':
      case 'boxing_glove': {
        if (f && tick - Math.abs(f) >= 12 && tick - Math.abs(f) < 65) {
          const reach = 4 * triangle((tick - Math.abs(f) - 12) / 26.5)
          hurt(b, local(b, f < 0 ? -reach : 1, k === 'punching_flower' ? -1 : 0, reach, 0.9), 'punch')
        }
        sensors.push(b)
        break
      }
      case 'flamethrower':
        if (t % 3 < 1.45)
          for (let i = 1; i < 7; i++) hurt(b, local(b, i * 0.58, -i * 0.58, 0.84, 0.84), 'flame')
        break
      case 'falling_block':
        hurt(b, local(b, 0.04, 1, 1.92, 0.5))
        sensors.push(b)
        break
      case 'black_hole':
        holes.push(b)
        hurt(b, rect(x + 0.12, y + 0.12, 0.76, 0.76), 'core')
        break
      case 'teleporter':
        portals.push(b)
        break
      case 'crossbow':
      case 'tennisball_shooter':
      case 'hockey_shooter':
      case 'paper_airplane_shooter':
        guns.push(b)
        break
      case 'spring':
      case 'treadmill':
      case 'magnet_platform':
      case 'dance_mover':
        break
      case 'ice':
      case 'honey_glue':
      case 'fan':
      case 'beehive':
      case 'jetpack_dispenser':
      case 'jetpack':
      case 'coin':
      case 'slowatch':
      case 'cannon':
        sensors.push(b)
        break
    }
  }
  for (const shot of shots) {
    const [x, y, , , kind, owner, id] = shot
    if (kind === 3) solid({ id: -500 - id, k: 'plane', owner, r: 0 }, rect(x - 1, y - 0.2, 2, 0.4), true)
    else hurt({ owner, id }, rect(x - 0.21, y - 0.18, 0.42, 0.36), ['arrow', 'puck', 'fireball'][kind])
  }
  return { sprites, solids, hazards, sensors, portals, holes, guns }
}
export function gravityWell(holes, p, x, y) {
  for (const b of holes) {
    const u = b.x + 0.5 - x,
      v = b.y + 0.5 - y,
      d = Math.hypot(u, v)
    if (d > 0 && d < 5) {
      const force = ((5 - d) * 0.44) / d
      p.vx += force * u
      p.vy += force * v
    }
  }
}
export function portalExit(portals, box) {
  for (let i = 0; i < portals.length; i++) {
    if (portals[i ^ 1] && overlap(box, portals[i], 0.18)) return portals[i ^ 1]
  }
}
export function projectiles(s, world) {
  if (!world.guns.length && !s.shots.length) return
  const next = []
  for (const b of world.guns) {
    const kind = ['crossbow', 'hockey_shooter', 'tennisball_shooter', 'paper_airplane_shooter'].indexOf(b.k)
    if (s.time % [72, 210, 90, 240][kind] !== 1) continue
    const [u, v] = dirs[b.r],
      speed = [10, 31, 9, 4][kind]
    const muzzle = local(b, items[b.k].w + 0.24, items[b.k].h - 0.5, 0, 0)
    s.shots.push([
      muzzle.x,
      muzzle.y,
      u * speed + (kind === 2 ? v * 17 : 0),
      v * speed - (kind === 2 ? u * 17 : 0),
      kind,
      b.owner,
      ++s.serial,
      0,
      0,
    ])
  }
  for (const shot of s.shots) {
    let [x, y, vx, vy, kind, owner, id, delay, age] = shot
    if (age > 600) continue
    const v = { vx, vy }
    gravityWell(world.holes, v, x, y)
    vx = v.vx
    vy = v.vy + (kind === 2 ? 0.8 * s.gravity : 0)
    x += vx / 60
    y += vy / 60
    if (x < 0 || x > 36 || y > 21 || y < -8) continue
    const box = rect(x - 0.12, y - 0.12, 0.24, 0.24)
    const dest = delay <= 0 && portalExit(world.portals, box)
    if (dest) {
      x = dest.x + dest.w / 2
      y = dest.y + dest.h / 2
      delay = 15
    }
    if (world.solids.some((b) => !b.one && overlap(box, b)) || world.holes.some((b) => overlap(box, b)))
      continue
    if (kind === 3 && world.sensors.some((b) => b.k === 'fan' && overlap(box, local(b, 0, -10, 3, 10))))
      continue
    next.push([x, y, vx, vy, kind, owner, id, delay - 1, age + 1])
  }
  s.shots = next
}
