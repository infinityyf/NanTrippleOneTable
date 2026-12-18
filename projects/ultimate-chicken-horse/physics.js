import { maps, clamp, rect, overlap, goalRect, dirs, local, surface, H } from './world.js'
import { gravityWell, portalExit } from './mechanisms.js'

export const LEFT = 1,
  RIGHT = 2,
  JUMP = 4,
  RUN = 8,
  DOWN = 16,
  UP = 32,
  DANCE = 64
export function spawn(p, map) {
  const [x, y] = maps[map].start
  Object.assign(p, {
    x,
    y,
    h: 1.85,
    vx: 0,
    vy: 0,
    dir: 1,
    ground: -1,
    wall: 0,
    grace: 6,
    stick: 0,
    buffer: 0,
    lock: 0,
    cool: 0,
    keys: 0,
    prev: 0,
    jet: false,
    cannon: 0,
    coins: [],
    dead: 0,
    killer: 0,
    finish: 0,
    out: false,
  })
}
export const body = (p, x = p.x, y = p.y, h = p.h) => rect(x - 0.425, y - h, 0.85, h)
const approach = (a, b, d) => (a < b ? Math.min(a + d, b) : Math.max(a - d, b))
export function kill(p, owner = 0) {
  if (p.dead || p.finish) return
  p.dead = 1
  p.killer = owner
  p.coins = []
  p.vy = Math.min(-4, p.vy)
  p.jet = false
}
const pass = (p, b) =>
  b.k === 'one_way_door' && (p.vx * dirs[b.r][0] + p.vy * dirs[b.r][1] > 0 || overlap(body(p), b, 0.001))
function intersects(p, b, pad, height = p.h) {
  return (
    p.x - 0.425 < b.x + b.w - pad &&
    p.x + 0.425 > b.x + pad &&
    p.y - height < b.y + b.h - pad &&
    p.y > b.y + pad
  )
}
function contact(p, world, prev, dx, dy) {
  const { solids } = world
  const old = prev?.solids.find((b) => b.id === p.ground)
  const floor = old && solids.find((b) => b.id === p.ground)
  if (floor) {
    dx += floor.x - old.x
    dy += floor.y - old.y
    if (floor.k === 'treadmill') dx += dirs[floor.r][0] * 0.08
  }
  let wall = 0,
    ground = 0,
    spring = 0
  const x0 = p.x
  p.x = clamp(p.x + dx, 0.425, 35.575)
  for (const b of solids) {
    if (b.one || pass(p, b) || !intersects(p, b, 0.00001)) continue
    if (x0 <= b.x - 0.425 + 0.09 && dx >= 0) wall = 1
    else if (x0 >= b.x + b.w + 0.425 - 0.09 && dx <= 0) wall = -1
    else continue
    p.wallId = b.id
    p.x = wall > 0 ? b.x - 0.425 : b.x + b.w + 0.425
    if (b.k === 'spring' && dirs[b.r][1] === -wall) spring = -wall
    p.vx = 0
  }
  const y0 = p.y
  p.y += dy
  for (const b of solids) {
    if (pass(p, b) || !intersects(p, b, 0.00001)) continue
    if (dy >= -0.001 && y0 <= b.y + 0.12) {
      ground = b.id
      p.y = b.y
      p.vy = 0
      if (b.k === 'spring' && b.r === 0) spring = 2
    } else if (!b.one && dy < 0 && y0 - p.h >= b.y + b.h - 0.12) {
      const dl = b.x - p.x - 0.425,
        dr = b.x + b.w - p.x + 0.425
      const fix = Math.abs(dl) < Math.abs(dr) ? dl : dr
      if (Math.abs(fix) <= 0.18 && !solids.some((q) => !q.one && overlap(body(p, p.x + fix), q, 0.00001)))
        p.x += fix
      else {
        p.y = b.y + b.h + p.h
        p.vy = 0
      }
    }
  }
  if (
    floor &&
    p.vy >= 0 &&
    Math.abs(p.y - floor.y) < 0.12 &&
    p.x + 0.425 > floor.x &&
    p.x - 0.425 < floor.x + floor.w
  ) {
    p.y = floor.y
    ground = floor.id
    p.vy = 0
  }
  if (spring) {
    p.vy = p.buffer || p.keys & JUMP ? -35 : -27
    p.buffer = 0
    ground = 0
    if (spring !== 2) {
      p.vx = 18 * spring
      p.lock = 9
    }
  }
  if (!p.ground && ground && solids.some((b) => b.id === ground && b.k === 'crumbling_block'))
    p.landed = ground
  p.ground = ground
  if (wall) {
    p.stick = 6
    p.wall = wall
  }
  if (!ground && wall) p.vy = Math.min(p.vy, p.keys & UP ? 2 : p.keys & DOWN ? 15 : 5)
  if (solids.some((b) => !b.one && !pass(p, b) && intersects(p, b, 0.06))) kill(p, floor?.owner)
}
function trigger(p, s, b) {
  const { id, k, x, y, w, h } = b,
    box = body(p),
    fx = s.fx,
    t = s.time
  if (k === 'fan') {
    if (!overlap(box, local(b, 0, -10, 3, 10))) return
    const [u, v] = dirs[b.r],
      dist = Math.abs((p.x - x - w / 2) * v - (p.y - p.h / 2 - y - h / 2) * u)
    const line = local(b, 1.45, -dist + 0.6, 0.1, Math.max(0, dist - 0.6))
    if (s.world.solids.some((c) => c.id !== id && overlap(c, line))) return
    const a = 2.35 * (1 - dist / 10)
    p.vx += v * a
    p.vy -= u * a
  } else if (k === 'punching_flower' || k === 'boxing_glove') {
    if ((!fx[id] || t - Math.abs(fx[id]) > 100) && overlap(box, b, k === 'boxing_glove' ? -0.25 : -2.4))
      fx[id] = k === 'punching_flower' && p.x < x ? -t : t
  } else if (k === 'falling_block') {
    if (!fx[id] && p.x > x && p.x < x + w && p.y > y) fx[id] = t
  } else if (k === 'jetpack_dispenser') {
    if ((!fx[id] || t - fx[id] > 270) && overlap(box, b, -0.2)) {
      fx[id] = t
      p.jet = true
    }
  } else if (overlap(box, b)) {
    if (k === 'coin' && !fx[id]) {
      fx[id] = p.seat
      p.coins.push(id)
    }
    if (k === 'jetpack' && !fx[id]) {
      fx[id] = t
      p.jet = true
    }
    if (k === 'slowatch' && !fx[id]) {
      fx[id] = t
      s.slow = 360
    }
    if (k === 'beehive' && !fx[id]) {
      fx[id] = p.seat
      s.bees.push([x + 0.5, y, p.seat, b.owner])
    }
    if (k === 'cannon' && !p.cool) {
      p.x = x + w / 2
      p.y = y + h / 2 + 0.8
      p.cannon = 120
      p.aim = b.r
      p.vx = p.vy = 0
    }
  }
}
// Called both by authoritative simulation and by the client's short prediction replay.
export function stepPlayer(p, s, predict = false) {
  p.landed = 0
  if (p.finish || p.out) return
  const { world, fx, time } = s
  if (p.dead) {
    p.dead++
    if (p.dead > 42 || p.y > H + 1) {
      p.out = true
      return
    }
    p.vy += 0.65
    p.x += p.vx / 60
    p.y += p.vy / 60
    if (overlap(body(p), goalRect(s.map))) p.finish = s.elapsed
    return
  }
  if (p.cannon > 0) {
    if (--p.cannon) return
    const [x, y] = dirs[p.aim]
    p.vx = x * 26
    p.vy = y * 26 - 5
    p.cool = 25
    p.lock = 14
  }
  const keys = p.keys,
    sprint = !!(keys & RUN),
    dir = Number(!!(keys & RIGHT)) - Number(!!(keys & LEFT))
  const head = world.solids.some((b) => !b.one && intersects(p, b, 0.001, 1.85))
  p.h = keys & DOWN || (p.h < 1 && head) ? 0.9 : 1.85
  if (p.ground) p.grace = 6
  else if (p.grace) p.grace--
  if (p.stick) p.stick--
  if (p.cool) p.cool--
  if (keys & JUMP && !(p.prev & JUMP)) p.buffer = 7
  const surfaceType = world.sensors.find(
    (b) => (b.k === 'ice' || b.k === 'honey_glue') && overlap(body(p), surface(b), -0.02),
  )?.k
  const ice = surfaceType === 'ice' || (s.map === 2 && p.ground < 0)
  const sticky = surfaceType === 'honey_glue'
  const speed = p.h < 1 && p.ground ? (head ? 3 : 0) : sticky ? 4 : sprint ? 12 : 7.7
  if (dir) p.dir = dir
  if (p.lock) p.lock--
  else p.vx = approach(p.vx, dir * speed, p.ground ? (ice ? 0.12 : 2.15) : 1.04)
  if (p.buffer && (p.grace || p.stick || p.extra)) {
    if (!p.grace && p.stick) {
      p.vx = -p.wall * (sprint ? 14 : 7)
      p.lock = sprint ? 7 : 4
      p.vy = sprint ? -19 : -22.6
    } else {
      if (!p.grace) p.extra--
      p.vy = sticky ? -12 : -22.3
    }
    const source = world.solids.find((b) => b.id === (p.ground || p.wallId))
    if (source?.k === 'magnet_platform') fx[source.id] = time
    p.grace = p.buffer = p.stick = p.ground = 0
    if (!(keys & JUMP)) p.vy *= 0.45
  } else if (p.buffer) p.buffer--
  if (!(keys & JUMP) && p.prev & JUMP && p.vy < 0) p.vy *= 0.45
  if (p.jet && keys & JUMP) {
    p.vy = Math.max(-14, p.vy - 1.75)
    p.vx += p.dir * 0.55
  }
  p.prev = keys
  p.vy = Math.min(24, p.vy + (p.vy > 0 ? 1.08 : 0.8) * s.gravity)
  gravityWell(world.holes, p, p.x, p.y - p.h / 2)
  for (const b of world.sensors) trigger(p, s, b)
  contact(p, world, s.previous, p.vx / 60, p.vy / 60)
  if (p.ground) {
    p.extra = s.jumps
    const base = world.solids.find((b) => b.id === p.ground)
    if (base?.k === 'trigger_spikes' && (!fx[base.id] || time - fx[base.id] > 180)) fx[base.id] = time
    if (base?.k === 'dance_mover' && keys & DANCE && !predict)
      fx[base.id] = Math.min(360, (fx[base.id] || 0) + 1)
  }
  const dest = world.portals.length && !p.cool && portalExit(world.portals, body(p))
  if (dest) {
    const x = dest.x + dest.w / 2,
      y = dest.y + dest.h
    if (!world.solids.some((b) => overlap(body(p, x, y), b, 0.001))) {
      p.x = x
      p.y = y
      p.cool = 18
    }
  }
  if (p.y > H + 1) {
    kill(p)
    p.out = true
    return
  }
  const hit = world.hazards.find((b) => intersects(p, b, 0.035))
  if (hit) kill(p, hit.owner)
  if (!p.dead && overlap(body(p), goalRect(s.map))) p.finish = s.elapsed
}
