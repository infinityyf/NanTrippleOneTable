import { mirrorAccess } from './barriers.js'
import { safeFooting } from './navigation.js'
import { tracks, travel, swept, touches, dangerAreas, insideDanger } from './hazards.js'
import { danger, semi, fatal, secrets, social, tasks } from './catalog.js'
import { maps, pos, distance, area, nearest, sight, route } from './maps.js'
import { place, by, live, announce, tell, pick, mix, assignTasks } from './setup.js'
import { night } from './perception.js'
export { night, storm, dark } from './perception.js'
import { kill, meeting } from './resolution.js'
export const at = (s, p, i, z = 0) =>
  p.z === z && distance(p, area(s, z).nodes[i]) <= 49 && (p.dead || sight(area(s, z), p, area(s, z).nodes[i]))
export const infected = (s, p) => !!(p.z || s.event?.infect === nearest(s, p).i)
function updatePassages(s, previous = maps[s.map]) {
  for (const p of live(s)) {
    if (p.z || p.stomach) continue
    const body = p.anchor || p
    const level = area(s, 0, p)
    const safe = safeFooting(previous, level, body)
    if (safe && safe !== body) {
      if (p.anchor) p.anchor = safe
      else place(p, safe)
    }
    if (p.anchor || !p.path.length) continue
    p.path = route(level, p, p.path.at(-1))
    if (!p.path.length) tell(s, p, '通道已封闭，请重新选择目的地')
  }
}
// The sign gives the exterior side of each portal in the sand-town plan.
// Operate the latch from the same side of the wall as the player.
function sandLatch(s, p) {
  if (s.map !== 8 || s.event?.name !== '锁门' || p.z) return -1
  const m = area(s)
  const sides = [1, -1, -1, 1, -1, 1, 1, 1, -1, -1, 1]
  for (const [slot, [[a, b], [c, d]]] of m.doors.entries()) {
    const index = m.doorIds[slot]
    const x = index === 1 ? 273 : (a + c) / 2,
      y = (b + d) / 2
    const dir = sides[index] * (p.role === 'street_urchin' ? -1 : 1)
    const handle = { x: x + (a === c ? dir * 10 : 0), y: y + (b === d ? dir * 10 : 0), z: 0 }
    if (distance(p, handle) <= 38 && sight(m, p, handle)) return index
  }
  return -1
}
function unlatch(s, index) {
  s.event.opened = (s.event.opened || 0) | (1 << index)
  if (!area(s).doors.length) s.event = null
}
export function trigger(s, name, i, p, upgrade = false) {
  const critical = danger.includes(name),
    urgent = semi.includes(name)
  const seconds = critical
    ? 60
    : urgent
      ? 35
      : fatal.includes(name)
        ? name === '蝗虫群'
          ? 8
          : (tracks[name]?.seconds ?? 3)
        : name === '关灯' || name === '黑暗' || s.map === 10
          ? 0
          : 20
  const node =
    name === '牺牲铃'
      ? pick(maps[s.map].nodes.filter((n) => s.map !== 8 || ![16, 17].includes(n.i))).i
      : name === '随机锁门'
        ? pick([1, 2, 3, 4, 5, 6, 7, 8])
        : i
  const e = (s.event = {
    name,
    node,
    critical,
    urgent,
    end: seconds ? s.t + seconds * 1000 : 0,
    id: s.t,
    done: [],
    need: 1,
  })
  if (name === '锁门' || name === '随机锁门') updatePassages(s)
  s.next = s.t + 22000
  if (s.map === 9) p.corrupt -= 2
  if (s.map === 10 && name !== '校车') {
    e.infect = node
    e.lower = true
  }
  for (const q of s.ps) q.food = q.water = false
  if (name === '清理垃圾') e.need = 3
  if (name === '黑暗') e.need = maps[s.map].tools.火把.length
  if (name === '喂古神')
    e.need = Math.min(3, Math.max(1, live(s).filter((q) => q.team !== '鸭' && !q.stomach).length))
  if (name === '抓兔子') {
    if (upgrade) {
      const q = pick(live(s).filter((q) => q.team === '鹅' && !q.stomach))
      if (q) {
        p.tickets -= 6
        q.rabbit = true
        e.rabbit = q.id
      }
    }
    if (!e.rabbit) {
      e.rabbits = [0, 1, 2].map(() => pos(pick(maps[11].nodes)))
      e.need = 3
      e.hop = s.t + 3500
    }
  }
  if (['恶魔', '木乃伊'].includes(name)) e.monster = pos(maps[s.map].nodes[i])
  for (const q of live(s))
    if (q.role === 'engineer' && !p.dead) {
      const room = nearest(s, p)
      q.signal = { ...pos(room), title: room.title }
      q.signalEnd = s.t + 7500
      tell(s, q, '破坏信号来自' + room.title + '附近')
    }
  if (!secrets.includes(name)) announce(s, '突发事件 · ' + name)
}
function fix(s, p, n) {
  const e = s.event
  e.done.push(n)
  p.food = false
  p.water = false
  if (e.done.length >= e.need) {
    s.event = null
    for (const q of s.ps) q.food = q.water = false
    announce(s, e.name + '已解除')
  } else tell(s, p, '还需完成 ' + (e.need - e.done.length) + ' 次')
}
export function beginPuzzle(s, p, type, i, key = '') {
  let kind =
    type === 'job'
      ? i % 6
      : type === 'unlock'
        ? s.map <= 3
          ? 4
          : s.map === 10
            ? 2
            : 1
        : s.event?.name === '穿梭机故障'
          ? 6
          : 0
  if (type === 'fix') {
    if (s.map === 4 && s.event?.name === '投毒') kind = 7
    if (s.event?.name === '纵火') {
      kind = 2
      key = '灭火'
    }
    if (s.event?.name === '关灯') {
      kind = 2
      key = '合闸'
    }
    if (s.event?.lower) {
      kind = 2
      key = '消除感染'
    }
  }
  const sequence =
    kind === 7
      ? [2, 1]
      : kind === 6
        ? pick([
            [1, 2, 5, 8, 9],
            [1, 4, 5, 6, 9],
            [1, 4, 7, 8, 9],
            [1, 2, 3, 6, 9],
          ])
        : mix([1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, kind === 2 ? 6 : 4)
  p.puzzle = {
    type,
    i,
    key,
    kind,
    sequence,
    step: 0,
    z: p.z,
    stamp: s.event?.id ?? -1,
    opened: s.t,
    tiles: mix([1, 2, 3, 4, 1, 2, 3, 4]),
    solved: [],
    first: 0,
  }
  p.dx = p.dy = 0
  p.path = []
}
export function solve(s, p, n) {
  const a = p.puzzle
  if (!a) return
  const present = a.type === 'door' ? sandLatch(s, p) === a.i : at(s, p, a.i, a.z)
  if (!present || (a.type === 'fix' && s.event?.id !== a.stamp)) {
    p.puzzle = null
    return
  }
  if (a.kind === 5) {
    if (n > 8 || a.solved.includes(n) || n === a.first) return
    if (!a.first) {
      a.first = n
      return
    }
    if (a.tiles[a.first - 1] === a.tiles[n - 1]) a.solved.push(n, a.first)
    a.first = 0
    if (a.solved.length < 8) return
  } else if (a.kind === 2) {
    if (!a.sequence.includes(n) || a.solved.includes(n)) return
    a.solved.push(n)
    if (a.solved.length < a.sequence.length) return
  } else {
    if (n !== a.sequence[a.step]) {
      a.step = 0
      tell(s, p, '顺序有误，请重试')
      return
    }
    if (++a.step < a.sequence.length) return
  }
  p.puzzle = null
  if (a.type === 'unlock') {
    if (!s.open.includes(a.key)) s.open.push(a.key)
    tell(s, p, '已解锁 ' + a.key)
    return
  }
  if (a.type === 'fix') {
    if (s.event.name === '黑暗' && s.event.done.includes(a.i)) return
    fix(s, p, a.i)
    return
  }
  if (a.type === 'monitor') {
    s.power = true
    announce(s, '监控室与广播已通电')
    return
  }
  if (a.type === 'door') {
    if (s.event?.id === a.stamp) unlatch(s, a.i)
    return
  }
  if (!p.jobs.includes(a.i)) return
  p.jobs = p.jobs.filter((i) => i !== a.i)
  p.done++
  if (['鹅', '村民', '猫头鹰'].includes(p.team)) s.progress++
  if (s.mode === 'hunt' && p.team === '鹅') {
    s.limit -= p.dead ? 1000 : 4000
    if (!p.jobs.length) assignTasks(s, p)
  }
  if (p.role === 'soldier' && p.done % 2 === 0) p.shots++
  if (p.role === 'gravy') p.bounty++
  if (s.map === 11) {
    p.tickets += 2
    if (!p.jobs.length && p.team !== '鹅') assignTasks(s, p)
  }
  if (s.map === 9 && p.team === '鹅') p.corrupt = 0
  tell(s, p, '任务完成' + (s.map === 11 ? ' · 获得两张票' : ''))
}
function spin(s, p) {
  p.tickets--
  const effect = pick(['再来两票', '十票大奖', '传送炸弹', '氦气', '加速', '震荡'])
  tell(s, p, '转盘 · ' + effect)
  if (effect === '再来两票') p.tickets += 2
  if (effect === '十票大奖') p.tickets += 10
  if (effect === '传送炸弹') {
    place(p, pick(maps[11].nodes))
    p.bomb = s.t + 12000
  }
  if (effect === '氦气') p.party = true
  if (effect === '加速') p.boost = s.t + 12000
  if (effect === '震荡') p.freeze = s.t + 2500
}
export function objectives(s, p) {
  const entries = p.jobs.map((i) => ({ i, z: 0, label: tasks[i % 6], type: 'job' }))
  const m = maps[s.map],
    e = s.event
  if (p.team === '鸭' && social(s.mode) && p.role !== 'warlock')
    for (const [key, i] of Object.entries(m.unlock)) {
      if (!s.open.includes(key)) entries.push({ i, z: 0, label: '解锁' + key, type: 'unlock', key })
    }
  if (!e || p.dead || secrets.includes(e.name) || fatal.includes(e.name)) return entries
  const needs = (is, label, z = 0) => is.forEach((i) => entries.unshift({ i, z, label, type: 'fix' }))
  if (e.name === '牺牲铃' && p.team !== '鹅') return entries
  if (e.name === '黑暗')
    needs(
      m.tools.火把.filter((i) => !e.done.includes(i)),
      '点亮火把',
    )
  else if (e.name === '喂古神' && !p.food) needs(m.tools.食物, '拿取食物')
  else if (e.name === '纵火' && s.map === 8 && !p.water) needs(m.tools.取水, '装水')
  else if (e.name === '抓兔子') {
  } else if (e.critical || e.urgent || e.name === '关灯' || e.lower)
    needs(
      [e.node],
      e.name === '牺牲铃' ? '拾取铃铛' : e.lower ? '清除感染' : '修复' + e.name,
      e.lower ? 1 : 0,
    )
  return entries
}
export function interactions(s, p, add) {
  const e = s.event,
    m = area(s, p.z),
    main = maps[s.map],
    t = s.t
  const here = nearest(s, p).i
  const on = (key) => m.tools[key]?.includes(here) && at(s, p, here, p.z)
  if (p.hidden) {
    add('leave', '离开藏身处', () => {
      p.hidden = false
    })
    if (p.hidden === '管道')
      for (const i of m.tools[p.hidden])
        if (i !== here && (s.map !== 2 || m.tools.管道.indexOf(i) % 2 === m.tools.管道.indexOf(here) % 2))
          add('vent' + i, '钻往' + m.nodes[i].title, () => {
            place(p, m.nodes[i])
            p.hidden = false
          })
    return
  }
  for (const ob of objectives(s, p)) {
    if (!at(s, p, ob.i, ob.z)) continue
    const { type, i, label, key } = ob
    add(type + i + (key || ''), label, () => {
      if (label === '拿取食物') {
        p.food = true
        return
      }
      if (label === '装水') {
        p.water = true
        return
      }
      if (label === '拾取铃铛') {
        fix(s, p, i)
        return
      }
      beginPuzzle(s, p, type, i, key)
    })
  }
  if (p.team === '鸭' && social(s.mode) && p.role !== 'warlock' && !e) {
    for (const key of s.open) {
      const cool = Math.max(s.next, s.map === 9 && p.corrupt < 2 ? Infinity : 0)
      if (cool === Infinity) continue
      add('sab' + key, key, () => trigger(s, key, main.hazards[key], p), cool, 'sab')
      if (key === '抓兔子' && p.tickets >= 6)
        add('super', '升级抓兔子 · 6 票', () => trigger(s, key, 3, p, true), cool, 'sab')
    }
  }
  if (on('井盖')) add('ladder', p.z ? '回地面' : '下水道', () => place(p, area(s, 1 - p.z).nodes[here]))
  if (p.dead) return
  if (
    social(s.mode) &&
    at(s, p, 0) &&
    p.bells &&
    !night(s) &&
    !e?.critical &&
    !e?.urgent &&
    !(p.corrupt >= 3 && p.team === '鹅' && p.role !== 'saint')
  )
    add(
      'bell',
      '召集会议',
      () => {
        p.bells--
        meeting(s, p, '紧急会议')
      },
      s.bell,
    )
  if (on('钥匙'))
    add('key', '拿钥匙', () => {
      p.key = true
      tell(s, p, '已取得监狱钥匙')
    })
  if (on('监狱') && (p.key || p.role === 'locksmith'))
    add('free', '打开监狱', () => {
      for (const q of s.ps) q.jailed = false
      p.key = false
    })
  if (on('躲藏') && (p.team === '鸭' || ['engineer', 'pigeon', 'mimic'].includes(p.role)))
    add(
      'hide',
      s.map === 4
        ? { 12: '躲进树叶堆', 9: '躲进壁橱', 14: '躲进衣柜', 4: '躲进衣柜', 5: '躲进马桶', 7: '潜入池塘' }[
            here
          ]
        : s.map === 7
          ? '躲进盔甲'
          : '躲藏',
      () => {
        place(p, m.nodes[here])
        p.hidden = '躲藏'
        p.path = []
      },
    )
  if (on('疏通'))
    add('flush', '疏通马桶', () => {
      for (const q of live(s))
        if (q.hidden && at(s, q, 5)) {
          place(q, m.nodes[7])
          q.hidden = false
        }
    })
  if (
    on('管道') &&
    (p.team === '鸭' || ['engineer', 'pigeon', 'mimic'].includes(p.role)) &&
    !['silencer', 'mime'].includes(p.role)
  )
    add('vent', '钻管道', () => {
      place(p, m.nodes[here])
      p.hidden = '管道'
      p.hideEnd = t + 8000
      p.path = []
    })
  if (s.map === 10 && e?.infect === here && p.team === '鸭' && at(s, p, here, p.z))
    add('toilet', p.z ? '钻回建筑' : '钻马桶', () => place(p, area(s, 1 - p.z).nodes[here]))
  if (on('电话') && e?.name !== '断电话')
    add('phone', '接通电话', () => {
      p.phone = t + 15000
    })
  if (on('净身舱') && e?.name !== '禁净身舱')
    add(
      'pod',
      '净化',
      () => {
        if (p.cupid) by(s, p.cupid).cupid = 0
        Object.assign(p, { curse: 0, bomb: 0, cupid: 0, muted: false, party: false, balloons: 0 })
        s.pod = t + 180000
        tell(s, p, '净身完成')
      },
      s.pod,
    )
  if (on('转盘') && p.tickets) add('spin', '抽奖 · 1 票', () => spin(s, p))
  if ((on('监控') || on('广播')) && s.map === 11 && !s.power)
    add('power', '启动监控室', () => beginPuzzle(s, p, 'monitor', here))
  else {
    if (on('广播'))
      add('radio', '全图广播', () => {
        p.radio = t + 10000
      })
    if (on('监控') || on('窥孔') || (on('魔镜') && mirrorAccess(p)) || on('望远镜'))
      add('peek', on('魔镜') ? '魔镜窥听' : '观察远处', () => {
        p.scope = t + 10000
        if (on('魔镜')) p.listen = t + 10000
      })
  }
  if (on('传送') || on('穿梭机') || on('过山车')) {
    for (const key of ['传送', '穿梭机', '过山车'])
      if (on(key)) {
        const dest = m.tools[key].find((i) => i !== here)
        add('trip' + key, key + ' · ' + m.nodes[dest].title, () => {
          if (key === '传送' && e?.name === '传送干扰' && pick([0, 1])) kill(s, p, null, '环境', true)
          else if (key === '传送') place(p, m.nodes[dest])
          else {
            place(p, m.nodes[here])
            p.ride = { key, dest, end: t + 3500 }
          }
        })
      }
  }
  if (e?.name === '锁门' && s.map === 8) {
    const latch = sandLatch(s, p)
    if (latch >= 0 && p.role === 'street_urchin')
      add('lockpick', '撬锁', () => {
        unlatch(s, latch)
      })
    else if (latch >= 0) add('unbolt', '打开外锁', () => beginPuzzle(s, p, 'door', latch))
  }
  if (e?.rabbits?.some((q) => distance(p, q) < 50 && sight(m, p, q)))
    add('catch', '抓兔子', () => {
      const i = e.rabbits.findIndex((q) => distance(p, q) < 50 && sight(m, p, q))
      e.rabbits.splice(i, 1)
      fix(s, p, i)
    })
  if (e?.rabbit && p.id !== e.rabbit && distance(p, by(s, e.rabbit)) < 50 && sight(m, p, by(s, e.rabbit)))
    add('capture', '抓住变身者', () => {
      kill(s, by(s, e.rabbit), null, '抓捕')
      s.event = null
    })
}
export function outdoor(s, p) {
  return /街|场|院|园|港|喷泉|入口|农场/.test(nearest(s, p).title)
}
function advance(actor, path, step) {
  while (step > 0 && path.length) {
    const goal = path[0],
      d = distance(actor, goal)
    if (d <= step) {
      Object.assign(actor, path.shift())
      step -= d
    } else {
      actor.x += ((goal.x - actor.x) * step) / d
      actor.y += ((goal.y - actor.y) * step) / d
      break
    }
  }
}
export function tickMap(s, dt) {
  const e = s.event,
    m = maps[s.map],
    t = s.t
  s.cycle += dt
  if (s.map === 9 && !night(s) && t >= s.nextToken) {
    s.nextToken = t + 2500
    if (s.tokens.length < 22) s.tokens.push(pos(pick(m.nodes)))
  }
  if (s.map === 12) {
    // A complete cycle gives the players time to leave the marked building.
    const turn = Math.floor(s.cycle / 18000),
      phase = s.cycle % 18000
    const i = [10, 8, 12, 13, 3][turn % 5]
    s.beast = phase >= 7000 ? { x: [930, 1120, 202, 1100, 120][turn % 5], y: 837, z: 0 } : null
    s.warning = phase >= 7000 && phase < 12500 ? { i, seconds: Math.ceil((12500 - phase) / 1000) } : null
    s.ray = phase >= 12500 && phase < 17000 ? pos(m.nodes[i]) : null
    if (s.ray && s.impact !== turn) {
      s.impact = turn
      const zone = dangerAreas(m, '热线', i)
      for (const q of live(s)) {
        if (q.stomach || q.ride || q.role === 'hawk' || !insideDanger(zone, q.anchor || q)) continue
        kill(s, q, null, '环境', true)
      }
    }
  }
  if (s.map === 11) s.bodies = s.bodies.filter((b) => !at(s, b, 9))
  if (!e) return
  for (const rabbit of e.rabbits || []) {
    if (!rabbit.path?.length || rabbit.hop <= t) {
      rabbit.path = route(m, rabbit, pick(m.nodes).i)
      rabbit.hop = t + 3000
    }
    advance(rabbit, rabbit.path, dt * 0.094)
  }
  if (e.monster) {
    const q = live(s)
      .filter((q) => !q.hidden && !q.stomach && !q.ride && (e.name !== '恶魔' || q.team !== '鸭'))
      .sort((a, b) => distance(a, e.monster) - distance(b, e.monster))[0]
    if (q) {
      const d = distance(q, e.monster) || 1
      if (d < 22 && sight(m, e.monster, q)) {
        if (e.name === '恶魔') q.freeze = t + 3500
        else kill(s, q, null, '环境')
      } else {
        if (!e.chase?.length || t >= e.repath) {
          e.chase = route(m, e.monster, q)
          e.repath = t + 650
        }
        advance(e.monster, e.chase, dt * 0.081)
      }
    }
  }
  if (e.name === '牺牲铃') {
    for (const q of live(s)) {
      if (q.team !== '鸭' || q.stomach || q.hidden || q.ride || q.anchor || !at(s, q, e.node)) continue
      const away = m.nodes.filter((n) => distance(n, m.nodes[e.node]) > 100)
      place(q, pick(away))
      q.puzzle = null
      tell(s, q, '触碰牺牲铃，被随机传送')
    }
  }
  const line = tracks[e.name]
  if (line) {
    const cursor = travel(line, (e.end - t) / (e.end - e.id))
    if (cursor >= 0) {
      const path = swept(line, e.cursor ?? 0, cursor)
      e.cursor = cursor
      for (const q of live(s)) {
        const body = q.anchor || q
        if (!body.z && !q.ride && !q.stomach && touches(path, line.radius, body))
          kill(s, q, null, '环境', true)
      }
    }
  }
  if (!e.end || t < e.end || e.critical) return
  s.event = null
  if (e.name === '牺牲铃') {
    meeting(s, null, '献祭会议')
    return
  }
  if (!line && fatal.includes(e.name)) {
    const zones = dangerAreas(m, e.name, e.node)
    const struck = (q) => insideDanger(zones, q.anchor || q)
    for (const q of live(s)) if (!q.stomach && !q.ride && struck(q)) kill(s, q, null, '环境', true)
    if (e.name === '吊灯' || e.name.includes('坍塌')) {
      const previous = area(s)
      if (!s.blocked.includes(e.node)) s.blocked.push(e.node)
      s.bodies = s.bodies.filter((b) => !struck(b))
      updatePassages(s, previous)
    }
  }
  if (e.name === '穿梭机故障')
    for (const q of live(s))
      if (q.ride?.key === '穿梭机') {
        kill(s, q, null, '穿梭机故障', true)
        q.ride = null
      }
}
