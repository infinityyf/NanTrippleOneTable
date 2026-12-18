import {
  items,
  kinds,
  block,
  maps,
  place,
  invalid,
  available,
  pruneAttachments,
  rect,
  overlap,
} from './world.js'
import { spawn, stepPlayer, kill, RUN, RIGHT, LEFT, JUMP } from './physics.js'
import { compile, scene, projectiles } from './mechanisms.js'

function random(s, n) {
  s.seed = (Math.imul(s.seed, 1664525) + 1013904223) >>> 0
  return Math.floor((s.seed / 4294967296) * n)
}
function phase(s, name, ticks) {
  s.phase = name
  s.age = 0
  s.limit = ticks
  s.epoch++
  for (const p of s.players) {
    p.reason = ''
    p.ready = false
  }
}
export function setup(seats, bots, seed) {
  const players = seats.map((seat, i) => {
    const p = {
      seat,
      bot: bots.includes(seat),
      skin: i * 2,
      score: 0,
      miss: 0,
      behind: false,
      hand: 100,
      pick: -1,
      placed: false,
      ready: false,
      reason: '',
      earn: [],
      seq: 0,
      vote: -1,
    }
    spawn(p, 0)
    return p
  })
  return {
    phase: 'lobby',
    players,
    seed,
    round: 1,
    pass: 1,
    epoch: 1,
    age: 0,
    tick: 0,
    limit: 0,
    now: 0,
    carry: 0,
    map: 0,
    mode: 0,
    target: 5,
    rounds: 12,
    jumps: 0,
    gravity: 1,
    seconds: 45,
    blocks: [],
    serial: 0,
    nextId: 1,
    blast: [],
    box: [],
    shots: [],
    bees: [],
    fx: {},
    damage: {},
    time: 0,
    slow: 0,
    sudden: false,
    winners: [],
    label: '',
    after: '',
  }
}
export function start(s, a) {
  const votes = s.players.map((p) => p.vote).filter((n) => n >= 0)
  const map = votes.length ? votes[random(s, votes.length)] : a.map
  Object.assign(s, {
    map,
    mode: a.mode,
    target: a.target,
    rounds: a.rounds,
    seconds: a.seconds,
    gravity: a.gravity,
    jumps: a.jumps,
  })
  for (const p of s.players) spawn(p, map)
  draft(s)
}
function draft(s) {
  phase(s, 'draft', s.mode === 3 ? 1800 : 900)
  s.shots = []
  s.bees = []
  s.fx = {}
  s.blast = []
  s.time = 0
  s.slow = 0
  for (const p of s.players) {
    p.placed = false
    p.pick = -1
    spawn(p, s.map)
  }
  if (s.mode === 3) {
    s.box = [...kinds]
    return
  }
  const pool = kinds.filter((k) => (s.mode !== 1 || !items[k].trap) && (s.round !== 1 || !items[k].bomb))
  const box = [
    'wood',
    s.round === 1 ? 'wood' : pool[random(s, pool.length)],
    s.round === 1 ? 'blue_platform' : 'coin',
  ]
  if (s.round > 1 && s.blocks.length) box.push(random(s, 2) ? 'bomb' : 'mega_bomb')
  if (s.mode !== 1) box.push(['spike_ball', 'spinning_saw', 'crossbow', 'black_hole'][random(s, 4)])
  while (box.length < Math.max(6, s.players.length + 3)) box.push(pool[random(s, pool.length)])
  if (box.includes('teleporter')) box.push('teleporter')
  for (let i = box.length - 1; i > 0; i--) {
    const j = random(s, i + 1)
    ;[box[i], box[j]] = [box[j], box[i]]
  }
  s.box = box
}
export function input(s, p, a) {
  if (a.epoch !== s.epoch || !p || p.bot) return
  p.reason = ''
  if (a.type === 'pick' && s.phase === 'draft' && p.pick < 0 && a.slot < s.box.length) {
    if (s.mode !== 3 && s.players.some((x) => x.pick === a.slot)) {
      p.reason = '慢了一步，换一件！'
      return
    }
    p.pick = a.slot
  }
  if (a.type === 'place' && s.phase === 'build' && !p.placed) {
    const b = block(s.box[p.pick], a.x, a.y, a.r, p.seat, s.nextId)
    p.reason = place(s, b)
    if (!p.reason) {
      p.placed = true
      s.nextId++
    }
  }
  if (a.type === 'skip' && s.phase === 'build') p.placed = true
  if (a.type === 'swap' && s.phase === 'build' && s.mode === 3 && !p.placed && a.slot < s.box.length)
    p.pick = a.slot
  if (a.type === 'next' && s.phase === 'score') p.ready = true
  if (a.type === 'keys' && s.phase === 'run' && !p.out && a.seq > p.seq && a.seq - p.seq <= 4096) {
    if (a.mask & JUMP && !(p.keys & JUMP)) p.buffer = 7
    p.seq = a.seq
    p.keys = a.mask
    p.last = s.tick
  }
}
function autoPick(s, p) {
  const slots = s.box.map((k, i) => i).filter((i) => s.mode === 3 || !s.players.some((q) => q.pick === i))
  const prefer =
    s.round === 1 || s.mode === 3
      ? ['wood', 'stairs', 'blue_platform', 'hay_bale', 'spring']
      : ['coin', 'spinning_saw', 'spring', 'wood', 'spike_ball', 'crossbow']
  if (s.round === 1 || random(s, 3) === 0)
    for (const k of prefer) {
      const slot = slots.find((i) => s.box[i] === k)
      if (slot !== undefined) {
        p.pick = slot
        return
      }
    }
  p.pick = slots[random(s, slots.length)]
}
export function suggestion(s, p, k) {
  const plans = [
    [
      [12, 12],
      [19, 12],
      [16, 9],
      [23, 8],
    ],
    [
      [18, 11],
      [25, 10],
      [15, 8],
      [23, 6],
    ],
    [
      [12, 12],
      [21, 12],
      [27, 11],
      [17, 9],
    ],
    [
      [11, 11],
      [24, 11],
      [15, 7],
      [21, 8],
    ],
    [
      [10, 14],
      [16, 11],
      [21, 8],
      [29, 6],
    ],
    [
      [12, 7],
      [19, 6],
      [26, 3],
      [7, 9],
    ],
  ][s.map]
  const def = items[k]
  if (def.bomb && s.blocks.length) {
    const b = s.blocks.find((b) => items[b.k].trap) ?? s.blocks.at(-1)
    return block(k, Math.max(0, Math.min(36 - def.w, b.x - 1)), Math.max(1, b.y - 1), 0, p.seat, s.nextId)
  }
  if (def.attach) {
    for (const c of available(s.map, s.blocks, s.damage).reverse()) {
      const b = block(k, c.x, c.y - 1, 0, p.seat, s.nextId)
      if (!invalid(s.map, s.blocks, b, s.damage)) return b
    }
  }
  for (let d = 0; d <= 6; d++) {
    for (const [cx, cy] of plans) {
      const b = block(k, cx - Math.floor(def.w / 2), cy - (def.solid ? 0 : 2) - d, 0, p.seat, s.nextId)
      if (!invalid(s.map, s.blocks, b, s.damage)) return b
    }
  }
  return block(k, 16, 8, 0, p.seat, s.nextId)
}
function autoBuild(s, p) {
  const k = s.box[p.pick],
    b = suggestion(s, p, k)
  if (s.round > 1 && random(s, 2) && !items[k].attach && !items[k].bomb) {
    b.x = 7 + random(s, 20)
    b.y = 5 + random(s, 9)
  }
  if (invalid(s.map, s.blocks, b, s.damage)) Object.assign(b, suggestion(s, p, k))
  if (!place(s, b)) s.nextId++
  p.placed = true
}
function botKeys(s, p, index) {
  if (p.finish || p.dead || s.elapsed < index * 6 + 3) return 0
  const [goal, top] = maps[s.map].goal
  const remaining = goal - p.x
  if (Math.abs(remaining) < 2.6 && p.y < top + 0.25) {
    if (Math.abs(remaining) < 0.32 || Math.abs(remaining) < Math.abs(p.vx) * 0.08) return 0
    return remaining < 0 ? LEFT : RIGHT
  }
  if (remaining < -0.3) return LEFT
  if (s.elapsed % 180 === 0) {
    p.stuck = p.progress !== undefined && p.x < p.progress + 0.5
    p.progress = p.x
  }
  if (p.stuck && s.elapsed % 180 < 24) return LEFT | RUN
  const speed = index % 2 && s.round % 2 ? 0 : RUN
  const ledge = s.world.solids.find((b) => b.id === p.ground && p.x >= b.x - 0.5 && p.x <= b.x + b.w + 0.5)
  const gap = ledge && ledge.x + ledge.w - p.x
  const obstacle = s.world.solids.some(
    (b) => b.x > p.x && b.x < p.x + 2.1 && b.y < p.y - 0.1 && b.y > p.y - 5.3,
  )
  const danger = s.world.hazards.some((b) => b.x > p.x && b.x < p.x + 3 && b.y > p.y - 3 && b.y < p.y + 1)
  const launch =
    p.ground && (gap < 0.45 + index * 0.32 || obstacle || danger || (s.map === 4 && p.x > 6 && p.x < 7))
  const jump = p.vy < 0 || launch || (!p.ground && p.stick && p.vy > 0)
  return RIGHT | speed | (jump ? JUMP : 0)
}
function countdown(s) {
  phase(s, 'count', 180)
  s.time = 0
  s.fx = {}
  s.shots = []
  s.bees = []
  s.slow = 0
  for (const p of s.players) {
    spawn(p, s.map)
    p.seq = 0
    p.extra = s.jumps
    p.stuck = false
    delete p.progress
  }
}
export function score(s) {
  const finish = s.players.filter((p) => p.finish).sort((a, b) => a.finish - b.finish)
  const easy = finish.length === s.players.length && finish.length > 1,
    hard = !finish.length
  s.label = easy ? '太简单！' : hard ? '太难了！' : '本轮得分'
  for (const p of s.players) {
    const earn = (p.earn = [])
    if (p.finish && p.coins.length) earn.push(['金币', 3 * p.coins.length])
    if (!hard && (!easy || [2, 4].includes(s.mode))) {
      if (p.finish) {
        const rank = finish.findIndex((q) => q.finish === p.finish)
        earn.push(p.dead ? ['死后通关', 2] : ['通关', 5])
        if (finish.length === 1 && s.players.length >= 3) earn.push(['独享', 3])
        if (p.miss >= 2 && p.behind) earn.push(['逆袭', 4])
        const extra = s.mode === 4 ? rank * 2 : s.mode === 2 ? [5, 3, 1, 0][rank] : rank === 0 ? 1 : 0
        if (extra) earn.push([['第一', '第二', '第三', '第四'][rank], extra])
      }
      const kills = s.players.filter((q) => q !== p && q.killer === p.seat).length
      if (kills) earn.push(['陷阱', kills])
    }
    if (p.finish) {
      p.miss = 0
      p.behind = false
    } else {
      p.miss++
      p.behind = p.behind || !hard
    }
    // Store hundredths to keep handicaps exact (10% increments).
    p.score += (earn.reduce((n, [, v]) => n + v, 0) * p.hand) / 5
  }
  s.blocks = s.blocks.filter(
    (b) =>
      !(b.k === 'coin' && finish.some((p) => p.coins.includes(b.id))) &&
      !(s.fx[b.id] && ['jetpack', 'slowatch'].includes(b.k)) &&
      !(s.damage[b.id] >= 3),
  )
  pruneAttachments(s)
  const max = Math.max(...s.players.map((p) => p.score))
  const contenders = s.players.filter((p) =>
    max >= 100 * s.target ? p.score >= 100 * s.target : p.score === max,
  )
  s.after = 'draft'
  if (max >= 100 * s.target || s.round >= s.rounds) {
    if (contenders.length === 1) {
      s.after = 'end'
      s.winners = [contenders[0].seat]
    } else s.after = 'sudden'
  }
  phase(s, 'score', 420)
}
function finishMatch(s, winners) {
  s.winners = winners
  s.label = winners.length ? '派对冠军' : '平局！'
  phase(s, 'end', 0)
}
function runStep(s, level) {
  s.elapsed++
  if (s.slow > 0 && --s.slow % 2 && s.age < s.limit) return
  s.time++
  s.world = scene(level, s.time, s.fx, s.damage, s.shots)
  projectiles(s, s.world)
  let broken = false
  for (const [i, p] of s.players.entries()) {
    if (p.bot) {
      p.keys = botKeys(s, p, i)
      if (
        !s.sudden &&
        !p.finish &&
        !p.dead &&
        p.stuck &&
        s.elapsed > 600 &&
        s.players.every((q) => q.bot || q.finish || q.out)
      )
        p.out = true
    } else if (s.tick - p.last > 18) p.keys = 0
    stepPlayer(p, s)
    if (p.landed) {
      const damage = (s.damage[p.landed] || 0) + 1
      s.damage[p.landed] = damage
      if (damage === 3) broken = true
    }
    if (s.sudden && p.dead) {
      spawn(p, s.map)
      p.extra = s.jumps
    }
  }
  if (broken) pruneAttachments(s)
  if (s.bees.length)
    s.bees = s.bees.filter((bee) => {
      const p = s.players.find((q) => q.seat === bee[2])
      if (!p || p.dead || p.finish) return false
      const dx = p.x - bee[0],
        dy = p.y - 0.8 - bee[1],
        dist = Math.hypot(dx, dy)
      if (dist < 0.5) {
        kill(p, bee[3])
        return false
      }
      bee[0] += (0.12 * dx) / dist
      bee[1] += (0.12 * dy) / dist
      return true
    })
  s.previous = s.world
  if (s.sudden) {
    const winners = s.players.filter((p) => p.finish).map((p) => p.seat)
    if (winners.length || s.age >= s.limit) finishMatch(s, winners)
  } else if (s.players.every((p) => p.finish || p.out) || s.age >= s.limit) score(s)
}
export function tick(s, level) {
  s.age++
  s.tick++
  const expired = s.age >= s.limit
  switch (s.phase) {
    case 'draft':
      s.players.forEach((p, i) => {
        if (p.pick < 0 && (expired || (p.bot && s.age >= 115 + i * 33))) autoPick(s, p)
      })
      if (s.players.every((p) => p.pick >= 0)) phase(s, 'build', s.mode === 5 ? 600 : 1500)
      break
    case 'build':
      s.players.forEach((p, i) => {
        if (!p.placed && p.bot && s.age >= 85 + i * 31) autoBuild(s, p)
      })
      if (expired || s.players.every((p) => p.placed)) {
        if (s.pass === 1 && s.players.length === 2 && s.mode !== 3) {
          s.pass = 2
          draft(s)
        } else countdown(s)
      }
      break
    case 'count':
      if (expired) {
        phase(s, 'run', (s.sudden ? 60 : s.seconds) * 60)
        s.elapsed = 0
      }
      break
    case 'run':
      runStep(s, level)
      break
    case 'score':
      if (expired || s.players.every((p) => p.bot || p.ready)) {
        if (s.after === 'end') finishMatch(s, s.winners)
        else if (s.after === 'sudden') {
          s.sudden = true
          countdown(s)
        } else {
          s.round++
          s.pass = 1
          draft(s)
        }
      }
      break
  }
}
// A streaming worker can reuse one read-only collision layout. Never keep a
// previous room's mutable player data, effects, shots or block references.
let cache
function layout(s) {
  const damaged = Object.keys(s.damage)
    .filter((id) => s.damage[id] >= 3)
    .join(',')
  const old = cache?.blocks
  if (
    cache?.map === s.map &&
    cache.damaged === damaged &&
    old.length === s.blocks.length &&
    old.every((b, i) => {
      const q = s.blocks[i]
      return (
        b.id === q.id &&
        b.k === q.k &&
        b.x === q.x &&
        b.y === q.y &&
        b.r === q.r &&
        b.owner === q.owner &&
        b.w === q.w &&
        b.h === q.h
      )
    })
  )
    return cache.level
  const blocks = s.blocks.map((b) => ({ ...b }))
  const level = compile(s.map, blocks, s.damage)
  cache = { map: s.map, damaged, blocks, level }
  return level
}
// The clock belongs to the host. Keep the fractional remainder, cap catch-up after suspension.
export function advance(s, now, inputs = []) {
  if (s.phase === 'lobby' || s.phase === 'end') return
  if (!s.now) s.now = now
  const dt = Math.max(0, Math.min(250, now - s.now))
  s.now = Math.max(s.now, now)
  s.carry += dt * 60
  const queue = inputs
    .filter((a) => a.received >= now - 350 && a.received <= now)
    .sort((a, b) => a.received - b.received)
  let i = 0,
    level
  const apply = (until) => {
    while (i < queue.length && queue[i].received <= until) {
      const a = queue[i++]
      input(
        s,
        s.players.find((p) => p.seat === a.seat),
        a.action,
      )
    }
  }
  while (s.carry >= 1000 && s.phase !== 'end') {
    s.carry -= 1000
    apply(now - s.carry / 60)
    if (s.phase === 'run' && !level) {
      level = layout(s)
      s.previous = scene(level, s.time, s.fx, s.damage, s.shots)
    }
    const blocks = s.blocks
    tick(s, level)
    if (blocks !== s.blocks) level = null
  }
  apply(now)
  delete s.previous
  delete s.world
}
