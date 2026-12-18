import { randomBytes, randomInt } from 'node:crypto'
import { ensure } from './runtime.js'
import { maps, pos, floor, sight, route, area } from './maps.js'
import { colors, eligible, modes, social, defaults, factions } from './catalog.js'
export const pick = (xs) => (xs.length ? xs[randomInt(xs.length)] : null)
export function mix(xs) {
  const list = [...xs]
  for (let i = list.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
}
export const by = (s, id) => s.ps.find((p) => p.id === id)
export const live = (s) => s.ps.filter((p) => !p.dead)
export const tell = (s, p, text) => {
  p.note = text
  p.until = s.t + 5500
}
export const announce = (s, text) => {
  s.news = text
  s.newsEnd = s.t + 5500
}
export const remain = (s, at) => Math.max(0, Math.ceil(((at || 0) - s.t) / 1000))
export const fail = (ok, msg) => ensure(ok, 'INVALID', msg)
export const setup = ({ seats, bots = [] }) => ({
  phase: 'lobby',
  ...defaults(seats.length),
  ps: seats.map((id, i) => ({ id, bot: bots.includes(id), color: colors[i], chat: [] })),
  t: 0,
  last: null,
  round: 0,
  bodies: [],
  blocked: [],
  tokens: [],
  open: [],
  next: 0,
  cycle: 0,
})
function available(s) {
  const pool = eligible(s.map, s.mode).filter((r) => !s.ban.includes(r))
  // 成对职业需要同时预留两个位置。
  return pool.filter(
    (r) =>
      r !== 'parasite' &&
      (r !== 'carrier' || (pool.includes('parasite') && s.ducks >= 2)) &&
      (r !== 'dueling_dodos' || s.neutrals >= 2),
  )
}
function take(s, r) {
  const f = factions[r]
  s.pool.splice(s.pool.indexOf(r), 1)
  s.left[f]--
  if (r === 'carrier' || r === 'dueling_dodos') {
    s.pending.push(r === 'carrier' ? 'parasite' : r)
    s.left[f]--
  }
}
function choices(s) {
  return s.pool.filter((r) => s.left[factions[r]] > Number(['carrier', 'dueling_dodos'].includes(r)))
}
function draw(s) {
  if (s.pending.length) s.options = [s.pending.shift()]
  else s.options = mix(choices(s)).slice(0, 3)
  fail(s.options.length, '职业不足，请调整禁用列表')
  s.end = s.t + 15000
}
export function choose(s, r) {
  const p = by(s, s.order.shift())
  p.role = r
  p.team = factions[r]
  if (s.pool.includes(r)) take(s, r)
  s.taken.push(r)
  if (s.order.length) draw(s)
  else launch(s)
}
export function reduce(s, { action: a, seat, hostSeat }) {
  const self = by(s, seat)
  fail(s.phase === 'lobby' && self && !self.bot, '当前不能操作')
  if (a.type === 'color') {
    fail(!s.ps.some((p) => p.color === a.color), '已经有人选择此颜色')
    self.color = a.color
    return {}
  }
  fail(a.type === 'start' && hostSeat === seat, '请由已入座的房主开局')
  const c = a.config,
    n = s.ps.length
  fail(n >= (modes[c.mode][2] || 4), '人数不足')
  fail((c.mode === 'corruption') === (c.map === 9), '血腥港口与腐化模式须同时选用')
  fail(c.map !== 3 || c.mode !== 'hoot', '殖民地不支持狙击手')
  Object.assign(s, c)
  const seats = mix(s.ps)
  if (social(s.mode)) {
    fail(s.ducks * 2 < n && s.ducks + s.neutrals < n, '阵营比例无效')
    s.left = { 鹅: n - s.ducks - s.neutrals, 鸭: s.ducks, 中立: s.neutrals }
    s.pool = available(s)
    for (const team in s.left) {
      const group = s.pool.filter((r) => factions[r] === team)
      const base = team === '鹅' ? 'goose' : team === '鸭' ? 'duck' : null
      const shortage =
        s.left[team] -
        group.length -
        Number(group.includes('carrier')) -
        Number(group.includes('dueling_dodos'))
      if (shortage > 0 && s.mode !== 'draft' && group.includes(base))
        s.pool.push(...Array(shortage).fill(base))
      else fail(shortage <= 0, team + '阵营职业不足')
    }
    s.pending = []
    s.taken = []
    if (s.mode === 'draft') {
      // 验证最坏情形的选池，避免最后只剩需要两席的职业。
      for (const f in s.left)
        fail(
          s.pool.filter((r) => factions[r] === f && !['dueling_dodos', 'carrier'].includes(r)).length >=
            s.left[f] + (s.left[f] ? 2 : 0),
          '每个参与轮抽的阵营需保留足够单人职业供三选一',
        )
      s.phase = 'draft'
      s.order = seats.map((p) => p.id)
      draw(s)
      return { running: true }
    }
    for (const p of seats) {
      let role = s.pending.shift()
      if (!role) {
        const possible = choices(s).filter((r) => {
          const f = factions[r]
          const pair = f === '鸭' ? 'carrier' : f === '中立' ? 'dueling_dodos' : ''
          return (
            !pair ||
            !s.pool.includes(pair) ||
            s.left[f] !== 2 ||
            s.pool.filter((t) => factions[t] === f).length > 2 ||
            r === pair
          )
        })
        role = pick(possible)
        fail(role, '预留职业不够')
        take(s, role)
      }
      p.role = role
      p.team = factions[role]
    }
  } else
    seats.forEach((p, i) => {
      let blue = i < Math.max(2, Math.floor(n / 3))
      const [role, team] = {
        hunt: i ? ['goose', '鹅'] : ['duck', '鸭'],
        dine: blue ? [i ? 'vulture' : 'falcon', '蓝队'] : ['morphling', '红队'],
        trick:
          i === 0
            ? [s.monster, '怪物']
            : i === 1 && s.monster === 'dr_turducken'
              ? ['turduckens_monster', '怪物']
              : ['goose', '村民'],
        chicken: [i % 2 ? 'chicken' : 'camo', '小队' + (1 + (Math.floor(i / 2) % Math.floor(n / 2)))],
        hoot: i < 2 ? [i ? 'sniper' : 'spotter', '猎人'] : ['owl', '猫头鹰'],
      }[s.mode]
      p.role = role
      p.team = team
    })
  launch(s)
  return { running: true }
}
export function place(p, n) {
  Object.assign(p, pos(n), { dx: 0, dy: 0, path: [], moving: false, puzzle: null })
}
// Seats at the banquet are on both sides of the table, clear of the chairs.
const dining = [
  [318, 256],
  [340, 256],
  [361, 256],
  [380, 249],
  [380, 228],
  [365, 216],
  [347, 215],
  [326, 215],
  [305, 214],
  [283, 226],
  [280, 248],
  [298, 256],
]
const starts = new Map()
function assembly(m) {
  if (starts.has(m.id)) return starts.get(m.id)
  const n = m.nodes[0]
  const points = []
  if (m.id === 4) {
    for (const [x, y] of dining) points.push({ x: x * 2, y: y * 2, z: 0 })
  } else {
    const pool = []
    for (let r = 17; r < Math.min(95, n.r + 17); r += 8) {
      for (let i = 0; i < 32; i++) {
        const a = (i * Math.PI) / 16
        const q = { x: n.x + r * Math.cos(a), y: n.y + r * Math.sin(a), z: 0 }
        if (floor(m, q, 6) && sight(m, n, q)) pool.push(q)
      }
    }
    for (let i = 0; i < 12; i++) {
      let best = n,
        score = -Infinity
      for (const q of pool) {
        const sep = points.length
          ? Math.min(...points.map((p) => Math.hypot(q.x - p.x, (q.y - p.y) * 0.75)))
          : 0
        const weight = sep - Math.abs(Math.hypot(q.x - n.x, q.y - n.y) - 40) * 0.105
        if (weight > score) {
          best = q
          score = weight
        }
      }
      points.push(best)
    }
  }
  for (const [i, q] of points.entries()) if (!route(m, q, 0).length) points[i] = n
  starts.set(m.id, points)
  return points
}
export function spawn(s, p, i) {
  const m = maps[s.map],
    spawns = m.nodes.filter((n) => n.r >= 48 && !(s.map === 8 && [16, 17].includes(n.i)))
  if (social(s.mode) || s.mode === 'trick') {
    const k = s.map === 4 ? Math.floor((i * 12) / s.ps.length) : i
    place(p, assembly(m)[k])
    return
  }
  const n = spawns[Math.floor((i * spawns.length) / s.ps.length)]
  place(p, n)
  const a = (2 * Math.PI * i) / s.ps.length
  for (let radius = n.r - 21; radius > 0; radius -= 3) {
    const q = { x: n.x + Math.cos(a) * radius, y: n.y + Math.sin(a) * radius, z: 0 }
    if (floor(area(s,0,p), q, 9) && sight(m, n, q)) {
      place(p, q)
      break
    }
  }
}
export function assignTasks(s, p) {
  p.jobs = mix(maps[s.map].nodes.filter((n) => n.i && n.r >= 45 && !(s.map === 8 && [16, 17].includes(n.i))))
    .slice(0, s.tasks)
    .map((n) => n.i)
}
export function launch(s) {
  s.phase = 'roam'
  s.round = 1
  s.bell = s.t + 12000
  s.start = s.t
  s.next = s.t + 5000
  s.limit = social(s.mode)
    ? 0
    : s.t + { hunt: 180, dine: 210, trick: 240, chicken: 210, hoot: 180 }[s.mode] * 1000
  s.order = []
  s.options = []
  s.end = 0
  s.nextToken = s.t
  const marks = s.ps.filter((p) => p.team === '鹅' && p.role !== 'bodyguard')
  const mark = pick(marks.length ? marks : s.ps.filter((p) => !['bodyguard', 'hitman'].includes(p.role)))
  const lover = s.ps.find((p) => p.role === 'lover_goose')
  if (lover) {
    let mate = pick(s.ps.filter((p) => p !== lover && ['鹅', '鸭'].includes(p.team)))
    mate.love = lover.id
    lover.love = mate.id
  }
  for (const [i, p] of s.ps.entries()) {
    spawn(s, p, i)
    assignTasks(s, p)
    Object.assign(p, {
      done: 0,
      hp: 3,
      kills: 0,
      shots: p.role === 'vigilante' ? 1 : 0,
      cd: s.t + 1000 * (p.team === '红队' ? 45 : p.team === '蓝队' ? 6 : s.kill),
      skill: 0,
      corrupt: 0,
      tickets: 0,
      guesses: 0,
      hits: 0,
      infected: [],
      eggs: [],
      eaten: 0,
      balloons: 0,
      exam: [],
      bounty: 0,
      scans: 100,
      charge: 0,
      votes: 0,
      targetSeed: randomBytes(24).toString('hex'),
      bells: 1,
    })
    if (['bodyguard', 'hitman'].includes(p.role)) p.mark = mark.id
    if (['carrier', 'parasite'].includes(p.role))
      p.link = s.ps.find((q) => q !== p && ['carrier', 'parasite'].includes(q.role)).id
    if (p.role === 'serial_killer') p.mark = pick(s.ps.filter((q) => q.team !== '鸭')).id
    if (p.role === 'dueling_dodos') p.rival = s.ps.find((q) => q !== p && q.role === p.role).id
    if (p.role === 'sin_eater') p.fuse = s.t + 60000
  }
  s.total = s.ps
    .filter((p) => ['鹅', '村民', '猫头鹰'].includes(p.team))
    .reduce((v, p) => v + p.jobs.length, 0)
  s.progress = 0
  announce(s, '身份已发放，点击左上角查看技能')
}
