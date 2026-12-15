import { randomInt } from 'node:crypto'
import { equipment, allocate, inReach } from './missions.js'
import {
  floor,
  reach,
  pointOf,
  maps,
  dist,
  roomOf,
  botPath,
  clear,
  walkable,
  jobCode,
  weather,
  roleTeam,
} from './maps.js'
import { action, view } from './contract.js'
import { ensure } from './runtime.js'
import { decide } from './strategy.js'

const shuffle = (values) => {
  const a = [...values]
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
const byId = (s, id) => s.actors.find((a) => a.id === id)
const drift = (a) => a.role === 'rift'
const timer = (s, until) => Math.max(0, until - s.elapsed)
const canSee = (s, a, p) =>
  a.exit < 0 && (p.exit ?? -1) < 0 && dist(a, p) <= sight(s, a) && clear(floor(s), a, p)
function sight(s, a) {
  const fog = s.clearAir > s.elapsed ? -1 : weather(s.map, s.elapsed)
  if (fog === -2 || (fog > 0 && roomOf(floor(s), a) === fog)) return 145
  return drift(a) ? 490 : 425
}
function setup({ seats, bots = [] }) {
  ensure(seats.length >= 4 && seats.length <= 12, 'PLAYER_COUNT', '需要 4–12 人')
  const leader = seats.find((id) => !bots.includes(id)) ?? seats[0]
  return {
    seats,
    bots,
    leader,
    phase: 'pick',
    clock: null,
    elapsed: 0,
    until: 0,
    round: 0,
    map: 0,
    actors: [],
    lost: [],
    meeting: null,
    jam: 0,
    jamCD: 0,
    repairs: [],
    bridge: 0,
    clearAir: 0,
    deviceCD: 0,
    records: [],
    visual: true,
    total: 0,
    done: 0,
    left: 420000,
    winner: '',
    why: '',
  }
}
const spaces = [
  [0, 94],
  [-141, 0],
  [0, -94],
  [141, 0],
  [-75, 94],
  [75, -94],
  [75, 94],
  [-75, -94],
  [-150, 94],
  [150, -94],
  [-150, -94],
  [150, 94],
]
function spawn(s) {
  for (const [i, a] of s.actors.entries()) {
    const [x, y] = spaces[i]
    Object.assign(a, {
      x,
      y,
      face: x > 0 ? -1 : 1,
      cdStart: 0,
      motion: null,
      path: [],
      walking: false,
      cd: s.elapsed + 12500,
      scanUntil: 0,
      recordUntil: 0,
      lastRoom: 0,
      transit: 0,
      exit: -1,
      hatchCD: 0,
      ready: 0,
      fx: '',
      fxEnd: 0,
      vote: -1,
      clue: 0,
      think: s.elapsed + 450 + i * 85,
      work: 0,
    })
  }
  s.lost = []
  s.repairs = []
  s.records = []
  s.bridge = 0
  s.clearAir = 0
  s.deviceCD = 0
  s.jam = 0
  s.jamCD = s.elapsed + 18000
  s.meeting = null
  s.round++
}
function reduce(s, { seat, action: cmd }) {
  ensure(
    s.phase === 'pick' && cmd.type === 'launch' && seat === s.leader,
    'OUT_OF_TURN',
    '等待领航员选定航线',
  )
  s.map = cmd.map
  const m = floor(s)
  const common = 1 + randomInt(2)
  s.visual = cmd.visual !== false
  const roster = shuffle(s.seats),
    enemies = s.seats.length >= 8 ? 2 : 1
  s.actors = s.seats.map((id) => {
    const order = roster.indexOf(id)
    const role =
      order < enemies
        ? 'rift'
        : order === enemies
          ? 'tech'
          : order === enemies + 1 && s.seats.length >= 5
            ? 'scan'
            : 'pilot'
    const jobs = allocate(
      s.map,
      common,
      3 + 2 * randomInt(2),
      shuffle(m.rooms.slice(7).map((r) => r.id)).slice(0, 2),
      randomInt,
    )
    if (role !== 'rift') s.total += jobs.length
    return { id, role, jobs, ghost: false, call: true, jump: 0, scan: 0, lastSay: -2000 }
  })
  spawn(s)
  s.phase = 'intro'
  s.until = 4300
  return { running: true }
}
function finish(s, winner, why) {
  s.phase = 'end'
  s.winner = winner
  s.why = why
  s.until = s.elapsed
}
function victory(s) {
  const alive = s.actors.filter((a) => !a.ghost)
  const bad = alive.filter(drift).length
  if (!bad) finish(s, '巡航组', '潜伏者已全部移除')
  else if (bad * 2 >= alive.length) finish(s, '潜伏者', '潜伏者已占据半数席位')
  else if (s.done >= s.total) finish(s, '巡航组', '全队检修完成，通讯已恢复')
}
// The relay consumes this separate result. No route or microphone metadata in projections.
function canSpeak(actor) {
  return !!actor && !actor.ghost && actor.exit < 0
}
function voice(s, seats) {
  const meeting = s.phase === 'meeting' || s.phase === 'result'
  const open = s.phase === 'pick' || s.phase === 'end'
  const channel = open ? s.phase : meeting ? 'meeting' : 'field'
  const actors = seats.map((id) => byId(s, id))
  const map = floor(s)
  const rows = seats.map((id, i) => {
    const a = actors[i]
    if (s.bots.includes(id) || (!open && !canSpeak(a))) return null
    return seats.map((other, j) => {
      if (i === j || s.bots.includes(other)) return 0
      if (open || meeting) return 100
      const p = actors[j]
      if (!p || p.exit >= 0) return 0
      const distance = dist(a, p)
      if (distance >= 420 || !clear(map, a, p)) return 0
      // Quantize attenuation so tiny movements do not churn the routing table.
      const gain = Math.max(20, 100 - Math.floor(Math.max(0, distance - 100) / 40) * 10)
      return roomOf(map, a) === roomOf(map, p) ? gain : Math.round(gain * 0.65)
    })
  })
  return { channel, rows }
}
function project(s, seat) {
  const a = byId(s, seat),
    m = floor(s),
    end = s.phase === 'end'
  const meeting = s.meeting
  const visible = [],
    lost = []
  if (a && (s.phase === 'run' || s.phase === 'intro')) {
    for (const p of s.actors) {
      if (p !== a && (p.ghost || !canSee(s, a, p))) continue
      const { x, y, id, walking, face, ghost } = p
      visible.push({ x, y, id, walking, face, ghost, fx: p.fxEnd > s.elapsed ? p.fx : '' })
    }
    for (const p of s.lost) if (canSee(s, a, p)) lost.push({ ...p })
  }
  return {
    phase: s.phase,
    map: s.map,
    leader: s.leader,
    elapsed: s.elapsed,
    remaining: timer(s, s.until),
    left: s.left,
    round: s.round,
    teamJobs: s.done,
    total: s.total,
    jam: timer(s, s.jam),
    jamCD: timer(s, s.jamCD),
    repairs: s.repairs.slice(),
    bridge: timer(s, s.bridge),
    visual: s.visual,
    clearAir: timer(s, s.clearAir),
    deviceCD: timer(s, s.deviceCD),
    visible,
    lost,
    me: a
      ? {
          role: a.role,
          ghost: a.ghost,
          jobs: a.jobs.map((j) => ({ ...j })),
          allies: drift(a) ? s.actors.filter((p) => p !== a && drift(p)).map((p) => p.id) : [],
          call: a.call,
          callCD: timer(s, a.cdStart),
          cd: timer(s, a.cd),
          jump: timer(s, a.jump),
          transit: timer(s, a.transit),
          exit: a.exit,
          hatchCD: timer(s, a.hatchCD),
          scan: timer(s, a.scan),
          records: a.recordUntil > s.elapsed && s.phase === 'run' ? s.records.map((r) => ({ ...r })) : [],
          recordTime: timer(s, a.recordUntil),
          counts:
            a.scanUntil > s.elapsed && s.phase === 'run'
              ? m.rooms.map(
                  (r) => s.actors.filter((p) => !p.ghost && p.exit < 0 && roomOf(m, p) === r.id).length,
                )
              : [],
          voted: a.vote,
          vision: sight(s, a),
          clue: a.clue,
          ready: timer(s, a.ready),
        }
      : null,
    meeting: meeting
      ? {
          caller: meeting.caller,
          found: meeting.found,
          room: meeting.room,
          dead: meeting.dead.slice(),
          discussion: timer(s, meeting.talk),
          chat: meeting.chat.map((c) => ({ ...c })),
          tally: meeting.tally.slice(),
          removed: meeting.removed,
        }
      : null,
    winner: s.winner,
    why: s.why,
    reveal: end ? s.actors.map(({ id, role, ghost }) => ({ id, role, dead: ghost })) : [],
  }
}
function council(s, a, found) {
  s.phase = 'meeting'
  s.until = s.elapsed + 47000
  s.jam = 0
  s.repairs = []
  s.meeting = {
    caller: a.id,
    found: found?.id ?? 0,
    room: roomOf(floor(s), found || a),
    dead: s.actors.filter((p) => p.ghost).map((p) => p.id),
    talk: s.elapsed + 12000,
    chat: [],
    removed: 0,
    tally: [],
  }
  for (const p of s.actors) {
    p.motion = null
    p.path = []
    p.walking = false
    p.vote = -1
    p.work = 0
    p.exit = -1
    p.transit = 0
    p.scanUntil = 0
    p.think = s.elapsed + 1200 + 835 * s.seats.indexOf(p.id)
  }
}
function count(s) {
  const g = s.meeting,
    votes = Array(13).fill(0)
  for (const a of s.actors) if (!a.ghost) votes[Math.max(0, a.vote)]++
  const n = Math.max(...votes)
  g.tally = votes
  if (votes.indexOf(n) === votes.lastIndexOf(n)) g.removed = votes.indexOf(n)
  if (g.removed) byId(s, g.removed).ghost = true
  s.phase = 'result'
  s.until = s.elapsed + 4700
}
function effect(s, a, fx) {
  a.fx = fx
  a.fxEnd = s.elapsed + 760
}
function command(s, a, c) {
  const now = s.elapsed,
    g = s.meeting
  if (s.phase === 'meeting' && canSpeak(a)) {
    if (c.type === 'say' && now - a.lastSay >= 800) {
      const text = c.text.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').trim()
      if (!text) return
      g.chat.push({ id: a.id, text })
      if (g.chat.length > 36) g.chat.shift()
      a.lastSay = now
    }
    if (
      c.type === 'vote' &&
      now >= g.talk &&
      a.vote === -1 &&
      (c.target === 0 || byId(s, c.target)?.ghost === false)
    )
      a.vote = c.target
    return
  }
  if (s.phase !== 'run' || a.exit >= 0) return
  const m = floor(s),
    here = roomOf(m, a),
    atCenter = here >= 0 && dist(a, m.rooms[here]) <= reach.center
  if (c.type === 'move') {
    a.path = []
    const length = Math.hypot(c.x, c.y)
    a.motion = length < 1e-6 ? null : { x: c.x / length, y: c.y / length, until: now + 340 }
    return
  }
  if (c.type === 'task') {
    const j = a.jobs.find((j) => j.id === here)
    if (
      !j ||
      !inReach(m, a, here) ||
      j.done ||
      now < j.until ||
      c.id !== j.id ||
      now < a.ready ||
      c.answer.join() !== jobCode(j).join()
    )
      return
    if (j.next !== -1) {
      j.id = j.next
      j.next = -1
      j.step = 1
      j.kind = equipment[s.map][j.id][1]
      j.code = (j.code * 83 + 17) % 1024
      j.until = now + 12000
      effect(s, a, 'work')
      return
    }
    j.done = true
    if (s.visual && j.group === 'visual' && !drift(a) && !a.ghost) {
      a.fx = 'certified'
      a.fxEnd = now + 3200
    } else effect(s, a, 'work')
    if (!drift(a)) s.done++
    victory(s)
    return
  }
  if (a.ghost) return
  switch (c.type) {
    case 'report': {
      const beacon = s.lost.find((p) => dist(a, p) < reach.report && canSee(s, a, p))
      if (beacon) council(s, a, beacon)
      break
    }
    case 'call':
      if (here === 0 && atCenter && a.call && !s.jam && now >= a.cdStart) {
        a.call = false
        council(s, a)
      }
      break
    case 'disable': {
      const p = byId(s, c.target)
      if (
        !drift(a) ||
        !p ||
        p.ghost ||
        drift(p) ||
        a.cd > now ||
        dist(a, p) > reach.pulse ||
        !canSee(s, a, p)
      )
        return
      for (const w of s.actors) {
        if (w !== a && w !== p && !w.ghost && canSee(s, w, a) && canSee(s, w, p)) w.clue = a.id
      }
      p.ghost = true
      p.path = []
      p.motion = null
      p.walking = false
      p.work = 0
      s.lost.push({ id: p.id, x: p.x, y: p.y })
      a.cd = now + 21400
      effect(s, p, 'fade')
      effect(s, a, 'pulse')
      victory(s)
      break
    }
    case 'jam':
      if (drift(a) && !s.jam && now >= s.jamCD) {
        s.repairs = [m.critical, m.backup]
        s.jam = now + 35000
        s.jamCD = now + 65000
      }
      break
    case 'repair':
      if (s.jam && s.repairs.includes(here) && atCenter) {
        s.repairs = s.repairs.filter((id) => here !== id)
        if (!s.repairs.length) s.jam = 0
        effect(s, a, 'work')
      }
      break
    case 'bridge':
      if (!s.bridge && atCenter && m.bridge.includes(here)) {
        s.bridge = now + 22000
        for (const p of s.actors) if (p.path.length) p.path = botPath(m.open, p, p.path.at(-1))
      }
      break
    case 'device':
      if (!atCenter || here !== m.device[0]) return
      if (s.map === 0) {
        a.recordUntil = now + 9000
        effect(s, a, 'sonar')
      } else if ([2, 4].includes(s.map) && s.deviceCD <= now) {
        s.clearAir = now + 18000
        s.deviceCD = now + 36000
        effect(s, a, 'sonar')
      }
      break
    case 'scan':
      if (now >= a.scan && (a.role === 'scan' || (s.map === 1 && here === 0 && atCenter))) {
        a.scanUntil = now + 6000
        a.scan = now + 27000
        effect(s, a, 'sonar')
      }
      break
    case 'tunnel': {
      const h = m.rooms[here]?.hatch
      if (h && a.hatchCD <= now && dist(a, h) <= reach.hatch)
        Object.assign(a, {
          exit: h.to,
          transit: now + 2000,
          hatchCD: now + 18000,
          path: [],
          motion: null,
          walking: false,
          scanUntil: 0,
          recordUntil: 0,
        })
      break
    }
    case 'jump':
    case 'ride': {
      const gates =
        c.type === 'ride' ? (s.map === 3 ? [1, 7] : []) : drift(a) || a.role === 'tech' ? m.gates : []
      if (!atCenter || !gates.includes(here) || a.jump > now) return
      const { x, y } = m.rooms[gates[(gates.indexOf(here) + 1) % gates.length]]
      Object.assign(a, { x, y, motion: null, path: [], jump: now + 12500, walking: false })
      effect(s, a, 'warp')
      break
    }
  }
}
const walkingSpeed = 225 // world units per second for every role, surface and control method
function walk(m, a, dx, dy) {
  const { x, y } = a
  if (walkable(m, { x: x + dx, y: y + dy })) {
    a.x += dx
    a.y += dy
  } else {
    if (dx && walkable(m, { x: x + dx, y })) a.x += dx
    if (dy && walkable(m, { x: a.x, y: y + dy })) a.y += dy
  }
  return x !== a.x || y !== a.y
}
function move(s, a, dt) {
  const m = floor(s)
  if (a.exit >= 0) {
    if (a.transit <= s.elapsed) {
      const { x, y } = m.rooms[a.exit].hatch
      Object.assign(a, { x, y, lastRoom: a.exit, exit: -1, ready: s.elapsed + 1050 })
      effect(s, a, 'warp')
    }
    return
  }
  const { x: startX, y: startY } = a
  if (a.motion) {
    const active = Math.max(0, Math.min(dt, a.motion.until - (s.elapsed - dt)))
    const step = (walkingSpeed * active) / 1000
    walk(m, a, a.motion.x * step, a.motion.y * step)
    if (s.elapsed >= a.motion.until) a.motion = null
  } else if (a.path.length) {
    // Bot corners share one distance budget, even if a tick spans multiple waypoints.
    let budget = (walkingSpeed * dt) / 1000
    while (budget > 0 && a.path.length) {
      const target = pointOf(m, a.path[0]),
        d = dist(target, a)
      const f = d > budget ? budget / d : 1
      if (d && !walk(m, a, (target.x - a.x) * f, (target.y - a.y) * f)) {
        a.path = botPath(m, a, a.path.at(-1))
        break
      }
      if (d <= budget) a.path.shift()
      budget -= d
    }
  }
  a.walking = startX !== a.x || startY !== a.y
  if (Math.abs(a.x - startX) > 0.1) a.face = Math.sign(a.x - startX)
  const r = roomOf(m, a)
  if (r !== a.lastRoom) {
    if (r > 0 && !a.ghost && s.map === 0) {
      s.records.push({ id: a.id, room: r, at: s.elapsed })
      if (s.records.length > 8) s.records.shift()
    }
    a.lastRoom = r
  }
  if (r < 1 || !inReach(m, a, r)) a.ready = s.elapsed + 1050
}
function timeStep(s, dt) {
  s.elapsed += dt
  if (s.phase === 'intro' && s.elapsed >= s.until) {
    s.phase = 'run'
    for (const a of s.actors) a.cdStart = s.elapsed + 8000
  } else if (s.phase === 'run') {
    s.left = Math.max(0, s.left - dt)
    if (!s.left) return finish(s, '潜伏者', '救援窗口关闭')
    if (s.jam && s.elapsed >= s.jam) return finish(s, '潜伏者', '故障超时，轨道失联')
    for (const a of s.actors) move(s, a, dt)
    if (s.bridge && s.bridge <= s.elapsed) {
      const base = maps[s.map]
      // Never strand a player or a reportable beacon on a retracting span.
      if ([...s.actors, ...s.lost].some((p) => !walkable(base, p))) s.bridge = s.elapsed + 1000
      else {
        s.bridge = 0
        for (const p of s.actors) if (p.path.length) p.path = botPath(base, p, p.path.at(-1))
      }
    }
  } else if (
    s.phase === 'meeting' &&
    (s.elapsed >= s.until || s.actors.every((a) => a.ghost || a.vote !== -1))
  ) {
    count(s)
  } else if (s.phase === 'result' && s.elapsed >= s.until) {
    victory(s)
    if (!s.winner) {
      spawn(s)
      s.phase = 'intro'
      s.until = s.elapsed + 1900
    }
  }
}
function frame(s, { now, inputs }) {
  if (s.phase === 'pick' || s.phase === 'end') return {}
  let delta = Math.max(0, Math.min(1000, now - (s.clock ?? now)))
  s.clock = Math.max(now, s.clock ?? 0)
  while (delta > 0 && !s.winner) {
    const tick = Math.min(delta, 50)
    timeStep(s, tick)
    delta -= tick
  }
  for (const entry of inputs) {
    if (!entry || !Number.isFinite(entry.received) || now - entry.received > 650 || entry.received > now + 50)
      continue
    const a = byId(s, entry.seat)
    if (!a || s.bots.includes(a.id)) continue
    const c = action.safeParse(entry.action)
    if (c.success) command(s, a, c.data)
  }
  if (s.phase === 'run' || s.phase === 'meeting')
    for (const id of s.bots) {
      const a = byId(s, id)
      if (a.think > s.elapsed || s.winner) continue
      const choice = decide(project(s, id), id, s.seats, a.work, a.path.at(-1))
      a.think = s.elapsed + choice.wait
      a.work = choice.work || 0
      if (choice.destination !== undefined) {
        a.path = botPath(floor(s), a, choice.destination)
        a.motion = null
      } else if (choice.action) command(s, a, choice.action)
    }
  return s.winner ? { scores: s.actors.map((a) => (roleTeam(a.role) === s.winner ? 1 : 0)) } : {}
}
function bot(v, seat) {
  return v.phase === 'pick' && seat === v.leader ? { type: 'launch', map: randomInt(5) } : null
}
export default { min: 4, max: 12, action, view, voice, setup, reduce, project, frame, bot }
