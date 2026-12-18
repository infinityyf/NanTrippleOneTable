import { stepClear, inHazard } from './navigation.js'
import { z } from 'zod'
import { maps, area, distance, segment, nearest, route, pos, sight } from './maps.js'
import { roles, modes, colors, monsters } from './catalog.js'
import { setup, reduce, by, pick, choose, live, place, tell } from './setup.js'
import { actions, convert, explode, visible } from './abilities.js'
import { tickMap, solve, at, infected, night } from './events.js'
import { check, kill, meeting, tally, resume, guess } from './resolution.js'
import { project, voice, discussing, skipOnly, chat } from './view.js'
const int = (a, b) => z.int().min(a).max(b)
const config = z.strictObject({
  map: int(1, 12),
  mode: z.enum(Object.keys(modes)),
  ducks: int(1, 4),
  neutrals: int(0, 5),
  kill: int(5, 60),
  talk: int(5, 120),
  vote: int(5, 120),
  tasks: int(2, 8),
  ban: z.array(z.enum(Object.keys(roles))).max(82),
  monster: z.enum(monsters),
})
const action = z.discriminatedUnion(
  'type',
  Object.entries({
    start: { config },
    color: { color: z.enum(colors) },
    pick: { role: z.enum(Object.keys(roles)) },
    move: { x: z.number().min(-1).max(1), y: z.number().min(-1).max(1) },
    walk: { i: int(0, 32) },
    use: { key: z.string().max(60) },
    tap: { n: int(1, 9) },
    cancel: {},
    vote: { id: int(0, 12) },
    guess: { id: int(1, 12), role: z.enum(Object.keys(roles)) },
    away: {},
    sound: { channel: z.enum(['mic', 'phones']), off: z.boolean() },
    say: { text: z.string().trim().min(1).max(100) },
  }).map(([type, fields]) => z.strictObject({ type: z.literal(type), ...fields })),
)
const view = z.looseObject({
  phase: z.enum(['lobby', 'draft', 'roam', 'talk', 'vote', 'result', 'end']),
  map: int(1, 12),
  mode: z.enum(Object.keys(modes)),
  round: z.int(),
  seconds: z.int(),
  roster: z.array(z.looseObject({ id: int(1, 12), color: z.enum(colors) })).max(12),
})
const intangible = (p) => p.dead || p.anchor || p.away
const immobilized = (s, p) => p.stomach || p.jailed || p.freeze > s.t || p.ride || p.hidden || p.puzzle
const mirrorAccess = (p) => p.team === '鸭' || ['mimic', 'pigeon'].includes(p.role)
function navigate(s, p, i) {
  const m = area(s, p.z),
    node = m.nodes[i]
  if (!node || p.navEnd > s.t) return
  p.navEnd = s.t + 200
  const blocked = p.z || intangible(p) ? [] : [...s.blocked]
  if (s.map === 8 && !mirrorAccess(p) && !intangible(p)) blocked.push(16, 17)
  const path = intangible(p) ? [pos(node)] : route(m, p, i, blocked)
  if (!path.length) return tell(s, p, s.map === 3 ? '请先乘穿梭机或使用传送门' : '道路已封闭')
  p.path = path
  p.dx = p.dy = 0
}
function input(s, p, a) {
  if (s.phase === 'end' || s.phase === 'lobby') return
  if (a.type === 'sound') {
    p[a.channel === 'mic' ? 'micOff' : 'deaf'] = a.off
    return
  }
  if (a.type === 'say') return chat(s, p, a.text)
  if (s.phase === 'draft') {
    if (p.id === s.order[0] && a.type === 'pick' && s.options.includes(a.role)) choose(s, a.role)
    return
  }
  if (discussing(s)) {
    if (s.phase === 'result' || p.dead) return
    if (a.type === 'away' && ['lucid_dreamer', 'raven'].includes(p.role)) {
      p.away = !p.away
      p.path = []
      return
    }
    if (s.phase === 'vote') {
      if (
        a.type === 'vote' &&
        !p.away &&
        p.ballot === null &&
        (!a.id || (!skipOnly(p) && by(s, a.id) && !by(s, a.id).dead))
      )
        p.ballot = a.id
      if (a.type === 'guess') guess(s, p, a.id, a.role)
    }
    if (!p.away) return
  }
  if (a.type === 'move' && !immobilized(s, p)) {
    p.dx = a.x
    p.dy = a.y
    p.drive = s.t + 360
    p.path = []
  } else if (a.type === 'walk' && !immobilized(s, p)) navigate(s, p, a.i)
  else if (a.type === 'use' && s.phase === 'roam' && !(p.useEnd > s.t)) {
    const option = actions(s, p).find((o) => o.key === a.key)
    if (option && !option.wait) {
      p.useEnd = s.t + 150
      option.run()
    }
  } else if (a.type === 'tap' && p.puzzle && !(p.tapEnd > s.t)) {
    p.tapEnd = s.t + 60
    solve(s, p, a.n)
  } else if (a.type === 'cancel') {
    p.puzzle = null
    p.path = []
    p.dx = p.dy = 0
  }
}
function legal(s, p, q) {
  if (q.x < 14 || q.x > 1186 || q.y < 14 || q.y > 886) return false
  if (intangible(p)) return true
  const m = area(s, q.z)
  if (!stepClear(m, p, q)) return false
  if (q.z) return true
  if (
    s.blocked.some(
      (i) => inHazard(m, i, q) && (!inHazard(m, i, p) || distance(q, m.nodes[i]) < distance(p, m.nodes[i])),
    )
  )
    return false
  const door = s.event?.name
  if (s.map === 8 && !mirrorAccess(p) && [16, 17].some((i) => distance(q, m.nodes[i]) < m.nodes[i].r - 4))
    return false
  if (door === '锁门' || door === '随机锁门') {
    const a = nearest(s, p),
      b = nearest(s, q)
    if (
      a !== b &&
      (door === '随机锁门'
        ? [a.i, b.i].includes(s.event.node)
        : s.map === 8 || a.i === s.event.node || b.i === s.event.node)
    )
      return false
  }
  return true
}
function move(s, p, dt) {
  p.moving = false
  if (immobilized(s, p)) return
  const m = area(s, p.z),
    t = s.t
  let dx = p.drive > t ? p.dx : 0,
    dy = p.drive > t ? p.dy : 0
  const n = p.path[0]
  if (n) {
    dx = n.x - p.x
    dy = n.y - p.y
    if (Math.hypot(dx, dy) < 0.015) {
      Object.assign(p, pos(n))
      p.path.shift()
      return
    }
  }
  if (p.mirror > t) {
    const lead = by(s, p.lead)
    dx = lead.vx || 0
    dy = lead.vy || 0
  }
  const length = Math.hypot(dx, dy)
  p.vx = dx / (length || 1)
  p.vy = dy / (length || 1)
  if (!length) return
  let speed = intangible(p) ? 182 : p.drag ? (p.role === 'looter' ? 210 : 59) : 113
  if (s.mode === 'hunt' && p.team === '鸭' && s.limit - t <= 60000) speed *= 1.55
  if (p.drone) speed *= infected(s, p) ? 1.9 : 0.62
  if (p.role === 'wereduck') speed *= 1 + live(s).filter((v) => v.role === 'thrall').length * 0.08
  if (p.reaper > t) speed *= 2
  if (p.boost > t || p.rabbit) speed *= 1.47
  if (p.scoped) speed *= 0.4
  const step = Math.min((dt * speed) / 1000, n ? length : Infinity)
  const x = p.x + p.vx * step,
    y = p.y + p.vy * step,
    z = p.z
  for (const q of [
    { x, y, z },
    { x, y: p.y, z },
    { x: p.x, y, z },
  ]) {
    if (distance(q, p) > 0.01 && legal(s, p, q)) {
      p.moving = true
      if (dx) p.flip = dx > 0
      Object.assign(p, q)
      break
    }
  }
  if (!p.moving && p.path.length) {
    p.path = []
    tell(s, p, '此处无法通过')
  }
}
function personal(s, p, dt) {
  const t = s.t
  if (p.ride && p.ride.end <= t && !(p.ride.key === '穿梭机' && s.event?.name === '穿梭机故障')) {
    place(p, maps[s.map].nodes[p.ride.dest])
    p.ride = null
  }
  if (p.hidden === '管道' && p.role === 'engineer' && t >= p.hideEnd) p.hidden = false
  if (p.stomach) {
    Object.assign(p, pos(by(s, p.stomach)))
    return
  }
  if (p.anchor && p.spirit <= t) {
    place(p, p.anchor)
    p.anchor = null
  }
  move(s, p, dt)
  if (p.dead) return
  if (p.drag) {
    const b = s.bodies.find((b) => b.id === p.drag)
    if (b) Object.assign(b, pos(p))
    else p.drag = 0
  }
  if (p.maskEnd && p.maskEnd <= t) p.mask = 0
  if (p.role === 'ninja' && [6, 8].includes(s.map) && [16, 17].includes(nearest(s, p).i)) p.cd -= dt * 2
  if (p.role === 'scientist') {
    p.scans = Math.min(100, Math.max(0, p.scans + ((p.scanning ? -1 : 0.5) * dt) / 160))
    if (!p.scans) p.scanning = false
  }
  if (p.marked) {
    const q = by(s, p.marked)
    p.gaze = !q.dead && visible(s, p, q) && distance(p, q) <= 145 ? p.gaze + dt : 0
    if (p.gaze >= 3200) {
      kill(s, q, p, '诅咒')
      p.marked = 0
    }
  }
  if (p.mind && !(p.curse > t || live(s).some((v) => v.source === p.id && v.curse > t))) p.mind = false
  if (p.charging && t >= p.charging.at) {
    const q = by(s, p.charging.id)
    if (distance(p, q) < 110) convert(s, q)
    p.charging = null
  }
  if (p.bite && t >= p.bite) convert(s, p)
  if (p.bomb && t >= p.bomb) kill(s, p, null, '爆炸')
  if (p.curse && t >= p.curse) kill(s, p, by(s, p.source), '诅咒')
  if (p.reaper && t >= p.reaper) {
    p.reaper = 0
    kill(s, p, null, '时限')
  }
  if (p.fuse && t >= p.fuse && !p.dead) explode(s, p)
  if (p.dead) return
  if (
    s.map === 8 &&
    !p.puzzle &&
    !p.ride &&
    !p.path.length &&
    !p.moving &&
    (at(s, p, 3) || at(s, p, 4)) &&
    !(p.ferry > t)
  ) {
    p.departure ??= t + 4200
    if (t >= p.departure) {
      p.ferry = t + 15000
      p.ride = { key: '渡船', dest: at(s, p, 3) ? 4 : 3, end: t + 5000 }
      p.departure = null
    }
  } else p.departure = null
  if (s.map === 9 && !night(s)) {
    const index = s.tokens.findIndex((v) => distance(p, v) < 25)
    if (index >= 0) {
      s.tokens.splice(index, 1)
      p.corrupt++
      if (p.role === 'demon_hunter') p.shots++
      if (p.team === '鸭') {
        p.cd -= 1800
        s.next -= 2000
        if (p.fuse) p.fuse += 5000
      }
    }
  }
  if (s.ray && segment(p, s.beast, s.ray) < 33) {
    if (p.role === 'hawk') p.charge = Math.min(100, p.charge + dt / 32)
    else {
      p.burn = (p.burn || 0) + dt
      if (p.burn > 1600) kill(s, p, null, '环境', true)
    }
  } else p.burn = 0
  if (s.mode === 'chicken' && distance(p, maps[s.map].nodes[0]) > s.ring) {
    p.outside = (p.outside || 0) + dt
    if (p.outside > 3500) {
      p.outside = 0
      if (--p.hp <= 0) kill(s, p, null, '环境')
    }
  }
  if (p.dead || p.anchor || p.hidden) return
  for (const b of s.bodies) {
    if (distance(p, b) > 52 || !sight(area(s, p.z), p, b)) continue
    if (b.standing) b.standing = false
    if (p.role === 'avenger' && t - b.t < 3500 && p.lastBody !== b.id && b.killer) {
      p.revenge = t + 10000
      p.cd = t
      p.lastBody = b.id
    }
    if (b.invisible && p.team === '鹅') {
      meeting(s, p, '发现隐藏遗体', b.id)
      return
    }
  }
}
// Bots consume the same restricted snapshot as a player. No access to teams, bodies or inputs outside it.
export function bot(v) {
  if (v.phase === 'draft') return v.options.length ? { type: 'pick', role: pick(v.options) } : null
  const p = v.self,
    f = v.field
  if (!p) return null
  if (v.phase === 'vote' && !p.dead && p.ballot === null) {
    const candidates = v.roster.filter((q) => !q.dead && q.id !== p.id && !p.allies.includes(q.id))
    return { type: 'vote', id: p.skip ? 0 : pick(candidates)?.id || 0 }
  }
  if (!f) return null
  if (p.puzzle) {
    const a = p.puzzle
    let n = a.kind === 2 ? a.sequence.find((k) => !a.solved.includes(k)) : a.sequence[a.step]
    if (a.kind === 5)
      n =
        a.tiles.findIndex(
          (x, i) =>
            i + 1 !== a.first && !a.solved.includes(i + 1) && (!a.first || x === a.tiles[a.first - 1]),
        ) + 1
    return { type: 'tap', n }
  }
  const find = (fn) => f.actions.find((a) => !a.wait && fn(a))
  const option =
    find((a) => a.key.startsWith('pass')) ||
    find(
      (a) =>
        a.group === 'attack' ||
        a.key.startsWith('eat') ||
        (a.key.startsWith('skill') && ['pigeon', 'crow'].includes(p.role)),
    ) ||
    find((a) => a.group === 'urgent' || a.group === 'sab' || a.key === 'egg') ||
    find(
      (a) =>
        /^(job|unlock|catch|capture|fix|power)/.test(a.key) && !(p.team === '鸭' && a.key.startsWith('fix')),
    )
  if (option) return { type: 'use', key: option.key }
  if (p.walking || p.inside) return null
  const goal =
    f.jobs.find((j) => j.type === (p.team === '鸭' ? 'unlock' : 'fix')) ||
    f.jobs.find((j) => j.type === 'job')
  if (
    !goal &&
    v.mode === 'hoot' &&
    p.role === 'sniper' &&
    f.actions.some((a) => a.key === 'scope' && a.label === '开镜')
  )
    return { type: 'use', key: 'scope' }
  if (goal && p.z !== goal.z)
    return f.actions.some((a) => a.key === 'ladder') ? { type: 'use', key: 'ladder' } : { type: 'walk', i: 0 }
  if (goal && v.map === 3 && (goal.i >= 11 && goal.i <= 14) !== (f.room >= 11 && f.room <= 14) && !p.dead)
    return f.actions.some((a) => a.key === 'trip传送')
      ? { type: 'use', key: 'trip传送' }
      : { type: 'walk', i: f.room >= 11 && f.room <= 14 ? 11 : 0 }
  return { type: 'walk', i: goal?.i ?? pick(maps[p.z ? 13 : v.map].nodes).i }
}
function tick(s, dt) {
  s.t += dt
  if (s.phase === 'draft') {
    if (s.t >= s.end) choose(s, pick(s.options))
    return
  }
  if (s.phase === 'result') {
    if (s.t >= s.end) resume(s)
    return
  }
  if (discussing(s)) {
    for (const p of live(s)) if (p.away) move(s, p, dt)
    if (s.phase === 'talk' && s.t >= s.end) {
      s.phase = 'vote'
      s.end = s.t + s.vote * 1000
    } else if (s.phase === 'vote' && (s.t >= s.end || live(s).every((p) => p.ballot !== null))) tally(s)
  } else if (s.phase === 'roam') {
    if (s.mode === 'chicken') s.ring = Math.max(55, 760 - (s.t - s.start) * 0.0036)
    if (s.auto && s.auto.at <= s.t) meeting(s, by(s, s.auto.id), '加拿大鹅自动报警', s.auto.victim)
    if (s.phase === 'roam') tickMap(s, dt)
    for (const p of s.ps) {
      if (s.phase !== 'roam') break
      personal(s, p, dt)
    }
  }
  check(s)
}
export function frame(s, { now, inputs = [] }) {
  if (s.phase === 'lobby' || s.phase === 'end') return {}
  const dt = s.last === null ? 0 : Math.max(0, now - s.last)
  s.last = Math.max(s.last ?? now, now)
  // A stalled stream still advances deadlines. Never replay minutes of movement on reconnect.
  if (dt > 1500) {
    s.t += dt - 1500
    for (const p of s.ps) {
      p.path = []
      p.drive = 0
    }
  }
  const before = s.phase
  for (let left = Math.min(dt, 1500); left > 0 && s.phase !== 'end'; left -= 40) tick(s, Math.min(40, left))
  if (s.phase !== before) s.entered = now
  for (const cmd of inputs) {
    if (s.phase === 'end') break
    if (!cmd || typeof cmd !== 'object') continue
    const p = by(s, cmd.seat)
    if (
      !p ||
      p.bot ||
      !Number.isFinite(cmd.received) ||
      cmd.received > now + 100 ||
      cmd.received < now - 1800
    )
      continue
    const res = action.safeParse(cmd.action)
    if (!res.success || (res.data.type === 'move' && now - cmd.received > 350)) continue
    // Do not let an input recorded in the previous decision phase operate in a later one.
    if (cmd.received < (s.entered ?? 0)) continue
    const phase = s.phase
    input(s, p, res.data)
    if (s.phase !== phase) s.entered = now
    check(s)
  }
  for (const p of s.ps) {
    if (s.phase === 'end') break
    if (!p.bot || p.think > s.t) continue
    p.think = s.t + (p.puzzle ? 380 : 900)
    const a = bot(project(s, p.id))
    if (a) {
      input(s, p, a)
      check(s)
    }
  }
  return s.phase === 'end' ? { scores: s.ps.map((q) => (s.winners.includes(q.id) ? 1 : 0)) } : {}
}
export default { min: 4, max: 12, action, view, setup, reduce, project, frame, voice, bot }
