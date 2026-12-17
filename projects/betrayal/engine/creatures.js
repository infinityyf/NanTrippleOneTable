import { musicAt } from './cards.js'
import { dominate } from './abilities.js'
import { escapes } from './sites.js'
import { R, C, K, value, stats, name, dir, compass } from '../catalog/public.js'
import {
  all,
  living,
  here,
  log,
  has,
  mark,
  roll,
  ask,
  hit,
  hurt,
  check,
  adjust,
  lose,
  restore,
  traits,
  gain,
  die,
  victory,
  shuffle,
  used,
} from './core.js'
import { links, room, bring, nextTo, canSee, distances, place, discover, exits } from './map.js'

const traitsByKind = {
  藤蔓: [2, 5, 3],
  幻影: [0, 6, 5],
  幽灵新娘: [4, 0, 6],
  触手: [2, 4, 7],
  头部: [0, 6, 0],
  蝙蝠: [5, 2, 1],
  恶魔领主: [2, 7, 7],
  恶魔: [3, 5, 5],
  吸血鬼新娘: [4, 4, 4],
  德古拉: [5, 8, 6],
  家猫: [6, 7, 5],
  食人怪人: [2, 4, 4],
  受害者: [2, 3, 3],
  星界灵体: [3, 0, 6],
  狗: [4, 4, 3],
  镜像: [3, 3, 3],
  僵尸: [2, 6, 2],
  僵尸领主: [3, 7, 2],
  梦魇: [5, 4, 4],
  邪教徒: [4, 4, 4],
  吵闹鬼: [3, 4, 4],
  古神: [3, 12, 7],
  蛇头: [1, 6, 0],
  猩红杰克: [3, 3, 3],
  幽灵: [4, 0, 6],
  女巫: [4, 3, 6],
  猫: [3, 3, 2],
  蜘蛛: [0, 2, 5],
  外星人: [4, 6, 6],
  女妖: [8, 0, 0],
  幽影: [4, 0, 6],
  疯汉: [7, 7, 7],
  巨龙: [3, 8, 6],
  老鼠: [3, 2, 1],
  怪物: [3, 8, 0],
  火蝠: [3, 0, 0],
}
export const activeUnit = (h) => h.units.find((u) => u.id === h.current && u.kind)
const actors = (h) => h.units.filter((u) => u.kind)
const heroes = (s) => living(s).filter((q) => !q.bad)
export const nearby = (s, a, b) => a === b || links(s, a).some((e) => e.d >= 0 && e.to === b)
export function spawn(s, kind, at, stationary = false) {
  const h = s.h,
    [speed, might, sanity] = traitsByKind[kind],
    id = ++h.sequence
  const u = { kind, id, label: kind + ' ' + id, at, stun: false, speed, might, sanity, stationary, steps: 0 }
  h.units.push(u)
  return u
}
export function placeCreatures(s) {
  const h = s.h,
    n = h.n,
    b = s.people[h.traitor],
    count = s.order.length
  h.placed = []
  if (n === 2) {
    bring(s, 'pentagram_chamber', 'basement', b.at)
    shuffle(s.decks.room)
    h.summons = []
  }
  if (n === 3) spawn(s, '女巫', 'entrance_hall')
  if (n === 4) {
    mark(room(s, h.origin), '蛛网')
    h.round = 1
    if (count < 5) die(s, b)
    spawn(s, '蜘蛛', h.origin)
  }
  if (n === 6) {
    mark(room(s, h.origin), '宇宙飞船')
    b.at = h.origin
    b.out = true
    for (let i = 0; i < (count >= 5 ? 2 : 1); i++) spawn(s, '外星人', h.origin)
  }
  if (n === 8) spawn(s, '女妖', b.at)
  if (n === 11) {
    lose(s, b, 'madman')
    spawn(s, '疯汉', b.at)
  }
  if (n === 15) spawn(s, '巨龙', 'entrance_hall')
  if (n === 26) {
    restore(b)
    for (const k of traits) adjust(s, b, k, 1)
    const t = room(s, 'pentagram_chamber')
    if (t) {
      const to = links(s, t.id)[0]?.to
      if (to) for (const p of living(s)) if (p.at === t.id) p.at = to
    }
  }
  if (n === 29) {
    const t =
      room(s, 'research_laboratory') ||
      room(s, 'operating_laboratory') ||
      bring(s, 'research_laboratory', 'upper') ||
      bring(s, 'operating_laboratory', 'upper')
    shuffle(s.decks.room)
    spawn(s, '怪物', t?.id || h.origin)
  }
  if (n === 38) for (let i = 0; i < Math.ceil(count / 2); i++) spawn(s, '火蝠', h.origin)
  updateTiles(s)
}
export function updateTiles(s) {
  const h = s.h
  if (![3, 11, 15].includes(h.n)) return
  for (const t of s.board) {
    if (h.n === 11) {
      const outside =
        t.id === 'entrance_hall' ||
        (R[t.id].has_windows &&
          R[t.id].window_edges.some((edge) => !nextTo(s, t, (dir.indexOf(edge) + t.rot) % 4)))
      if (outside && !h.placed.includes(t.id)) {
        h.placed.push(t.id)
        spawn(s, '幽影', t.id, true)
      } else if (!outside)
        h.units = h.units.filter((u) => !(u.kind === '幽影' && u.at === t.id && u.stationary))
    }
    if (h.n === 3 && ['kitchen', 'larder', 'conservatory'].includes(t.id) && !h.placed.includes(t.id)) {
      h.placed.push(t.id)
      mark(t, '曼德拉草根')
    }
    if (h.n === 15)
      for (const [label, places] of [
        ['盾牌', ['crypt', 'chasm']],
        ['古董盔甲', ['catacombs', 'underground_lake']],
      ])
        if (!h.placed.includes(label) && places.includes(t.id)) {
          h.placed.push(label)
          mark(t, label)
        }
  }
}
export function releaseShade(s, u) {
  const m = s.h.units.find((q) => q.at === u.at && q.kind === '幽影' && q.stationary)
  if (!m) return
  m.stationary = false
  if (s.phase === 'monster') {
    m.steps = s.h.speeds[m.kind] ??= roll(s, m.speed, '幽影移动')
    s.h.waiting.push(m.id)
  }
}
function remove(s, u) {
  s.h.units = s.h.units.filter((m) => m !== u)
}
function defeated(s, u, d, p, w, defending = false) {
  if (d <= 0) return
  const h = s.h
  switch (u.kind) {
    case '藤蔓':
    case '触手':
    case '家猫':
      if (u.victim) {
        delete s.people[u.victim].grab
        delete u.victim
        if (u.kind === '触手') u.at = u.root
      }
      u.stun = true
      return
    case '幻影':
      h.bombSite = u.at
      mark(room(s, u.at), '炸弹')
      gain(s, p, 'girl')
      remove(s, u)
      return
    case '头部':
      if (!defending && ++h.progress >= 3) victory(s, false, '摧毁了头部')
      return
    case '蝙蝠':
    case '食人怪人':
      remove(s, u)
      return
    case '恶魔领主':
      if (has(p, 'ring') && ++h.progress >= 2) victory(s, false, '恶魔领主被消灭')
      return
    case '恶魔':
      if (w === 'ring') u.master = p.seat
      else u.stun = true
      return
    case '德古拉':
    case '吸血鬼新娘':
      if (w === 'spear') remove(s, u)
      else u.stun = true
      return
    case '狗':
      if (p.silver && w === 'revolver') return remove(s, u)
      u.stun = true
      return
    case '镜像':
      if (has(p, 'crystal_ball') && (p.seat === u.target || s.people[u.target].dead)) return remove(s, u)
      u.stun = true
      return
    case '梦魇':
      if (defending) u.stun = true
      else u.at = h.dream
      return
    case '疯汉':
      if (h.n === 10) {
        u.wounds = (u.wounds || 0) + d
        if (u.wounds >= 5) remove(s, u)
      } else u.stun = true
      return
    case '僵尸':
      if (h.n === 21 && ['axe', 'spear', 'blood_dagger', 'sacrificial_dagger'].includes(w)) return remove(s, u)
      u.stun = true
      return
    case '僵尸领主':
      if (has(p, 'medallion')) {
        u.wounds = (u.wounds || 0) + d
        if (u.wounds >= 7) victory(s, false, '僵尸领主被消灭')
      }
      return
    case '蛇头':
      if (u.weak && ++u.hits >= Math.ceil(s.order.length / 2)) remove(s, u)
      return
    case '猩红杰克':
      if (w === h.weapon && h.progress >= s.order.length) return victory(s, false, '诅咒武器终结了猩红杰克')
      remove(s, u)
      h.returning = true
      h.returns = (h.returns || 0) + 1
      return
    case '幽灵':
      return victory(s, false, '幽灵被击败')
    case '女巫':
      return victory(s, false, '女巫已被消灭')
    case '幽影':
    case '老鼠':
      return remove(s, u)
    case '巨龙':
      s.h.wounds = (s.h.wounds || 0) + Math.max(0, d - 2)
      if (s.h.wounds >= s.order.length) victory(s, false, '巨龙倒下了')
      return
    default:
      u.stun = true
  }
}
export function fightCreature(s, p, add) {
  if (p.bad || s.attack || p.frog) return
  const h = s.h
  for (const u of actors(h)) {
    if (
      (p.grab && u.id !== p.grab) ||
      u.kind === '受害者' ||
      u.master ||
      (u.kind === '蛇头' && !u.weak) ||
      (u.stationary && !u.cling) ||
      ['火蝠', '女妖'].includes(u.kind) ||
      (u.kind === '女巫' && !h.mortal)
    )
      continue
    const attack = (k, w = '', bonus = 0) => {
      if (!u[k] || (w && used(s, w)) || (p.grab && w)) return
      const remote = u.at !== p.at
      const spear = w === 'spear' && u.kind === '巨龙'
      const label = (w ? name(w) : stats[k]) + ' · 攻击' + u.label
      add(
        label,
        () => {
          s.attack = true
          if (w) s.used.push(w)
          if (w === 'blood_dagger') adjust(s, p, 'speed', -1)
          if (w === 'sacrificial_dagger') {
            const v = check(s, p, 'knowledge')
            if (v < 3) {
              hit(s, p, 2)
              return
            }
            if (v < 6) ask(s, p, 'trait', '献祭代价', { keys: ['knowledge', 'sanity'], by: -1 })
          }
          if (p.dead) return
          const d =
            roll(
              s,
              Math.min(8, value(p, k) + bonus),
              label,
              spear ? 4 : u.kind === '恶魔领主' && w === 'ring' ? 2 : 0,
              p,
            ) - roll(s, u[k], u.kind + '防御')
          if (d > 0) defeated(s, u, d, p, w)
          if (u.kind === '镜像') mirrorLoss(s, p, u)
          if (d <= 0 && u.kind === '幻影') remove(s, u)
          if (d < 0 && !remote) hurt(s, p, -d - (p.mail && k === 'might' ? 5 : 0), k === 'sanity', u.kind)
        },
        '战斗',
        { rank: (!u.stun ? 80 : 5) + bonus + (spear ? 5 : 0) },
      )
    }
    if (
      has(p, 'revolver') &&
      !['幽灵', '幽影', '巨龙', '怪物', '外星人', '蛇头', '恶魔领主'].includes(u.kind) &&
      canSee(s, p.at, u.at)
    )
      attack('speed', 'revolver', 1)
    if (u.at !== p.at) continue
    attack('might')
    for (const w of ['axe', 'spear', 'blood_dagger', 'sacrificial_dagger'])
      if (has(p, w)) attack('might', w, w === 'spear' ? 2 : w === 'axe' ? 1 : 3)
    if (has(p, 'ring')) attack('sanity', 'ring')
    else if (u.kind === '幽灵' && p.at === 'pentagram_chamber') attack('sanity')
  }
}
function frog(s, q) {
  if (q.frog) return
  const h = s.h
  q.frog = true
  for (const id of [...q.bag]) {
    if (K[id].transfer.drop) room(s, q.at).drops.push(id)
    lose(s, q, id)
  }
  q.track.might = q.track.knowledge = 1
  if (!h.cat) {
    h.cat = true
    spawn(s, '猫', h.origin)
  }
  log(s, q.seat + ' 号变成了青蛙')
}
export function spells(s, u, add, isWitch) {
  const targets = heroes(s).filter((q) => !q.frog)
  const cast = (label, fn, rank) =>
    add(
      label,
      () => {
        if (isWitch) u.hit = true
        else s.used.push('spell')
        fn()
      },
      '法术',
      { rank },
    )
  for (const q of targets) {
    if (q.at === u.at)
      cast(
        '青蛙之皮 · ' + q.seat + ' 号',
        () => {
          if (
            roll(s, isWitch ? 6 : value(u, 'sanity'), '青蛙之皮', 0, isWitch ? null : u) > check(s, q, 'sanity')
          )
            frog(s, q)
        },
        95,
      )
    if (canSee(s, u.at, q.at))
      cast(
        '巨龙之息 · ' + q.seat + ' 号',
        () => {
          const n = roll(s, 2, '巨龙之息')
          if (n) ask(s, q, 'hurt', '龙息 · 分配 ' + n + ' 点身体伤害', { n, mental: false })
        },
        79,
      )
  }
  if (isWitch)
    for (const t of s.board)
      if (!t.gone && t.id !== u.at)
        cast(
          '乌鸦之翼 · ' + name(t.id),
          () => {
            u.at = t.id
            u.steps = 0
          },
          targets.some((q) => q.at === t.id) ? 68 : 1,
        )
}
function targetsOf(s, u) {
  return heroes(s).filter((q) => {
    if (q.outside || (q.grab && ['藤蔓', '触手', '家猫'].includes(u.kind))) return false
    if (u.kind === '猫') return q.frog && !q.carried
    if (u.kind === '蜘蛛' && s.h.revealer === q.seat && !s.h.eggs) return false
    if (u.kind === '外星人' && q.controlled) return false
    return !q.frog
  })
}
function strike(s, m, q, pack = [m]) {
  const mind = !m.might,
    k = mind ? 'sanity' : 'might'
  const dice =
    m.kind === '古神'
      ? 12
      : Math.min(8, m[k] * pack.length) - 2 * Number(s.h.n === 21 && m.kind === '僵尸' && has(q, 'holy_symbol'))
  for (const u of pack) {
    u.hit = true
    u.steps = 0
  }
  let a = roll(s, dice, m.label + '攻击', m.kind === '怪物' ? 2 : 0)
  if (m.kind === '蜘蛛') {
    const n = s.dice.faces.filter((f) => !f).length
    if (n) a += roll(s, n, '蜘蛛重掷空白面')
  }
  const spear = m.kind === '巨龙' && has(q, 'spear')
  const d = a - roll(s, Math.min(8, value(q, k) + (spear ? 2 : 0)), q.seat + ' 号防御', spear ? 4 : 0, q)
  if (m.kind === '镜像') mirrorLoss(s, q, m)
  if (d > 0) {
    if (m.kind === '狗' && d > Number(has(q, 'armor'))) q.cursed = true
    if (['藤蔓', '触手', '家猫'].includes(m.kind)) {
      m.victim = q.seat
      q.grab = m.id
      if (m.kind !== '家猫')
        for (const id of [...q.bag])
          if (K[id].transfer.drop) {
            lose(s, q, id)
            room(s, q.at).drops.push(id)
          }
      return
    }
    if (m.kind === '幽灵新娘' && s.h.groom === q.seat)
      return adjust(s, q, 'might', -Math.min(3, Math.ceil(d / 2)))
    if (m.kind === '猫') die(s, q)
    else hurt(s, q, Math.max(0, d - (!mind && q.mail ? 5 : 0)), mind || m.kind === '梦魇', m.kind)
  } else if (d < 0 && pack.length === 1 && !['幽灵', '幽影'].includes(m.kind)) defeated(s, m, -d, q, '', true)
}
function wail(s, m) {
  for (const q of living(s)) {
    if (q.at !== m.at || (q.bad && has(q, 'spirit_board')) || (m.mode === 4 && m.screamed.includes(q.seat)))
      continue
    m.screamed.push(q.seat)
    const v = check(s, q, 'sanity')
    hit(s, q, v >= 6 ? 1 : v >= 3 ? 2 : 4, true)
  }
}
export function distracted(s, m) {
  if (!m.sanity || !musicAt(s, m.at) || roll(s, m.sanity, m.label + ' · 音乐盒理智检定') >= 4) return false
  m.steps = 0
  m.hit = true
  m.fire = true
  log(s, m.label + ' 被音乐吸引，停止行动')
  return true
}
function burn(s, m) {
  m.fire = true
  for (const q of living(s)) {
    if (!nearby(s, q.at, m.at) || here(s, q).some((x) => x.shield && !q.bad) || q.shield) continue
    if (check(s, q, 'speed') >= 4) continue
    const n = roll(s, q.at === m.at ? 4 : 2, '巨龙喷火', 0, q)
    if (n > 0 && q.bag.some((id) => K[id].type === 'item'))
      ask(s, q, 'dragonFire', '巨龙喷火 · 可弃物减伤', { n })
    else hurt(s, q, n, false, '巨龙喷火')
  }
}
function edges(s, m) {
  if (['幽灵', '幽灵新娘', '星界灵体'].includes(m.kind)) {
    const t = room(s, m.at)
    return [
      ...[0, 1, 2, 3]
        .map((d) => nextTo(s, t, d))
        .filter(Boolean)
        .map((r) => ({ to: r.id })),
      ...links(s, t.id).filter((e) => e.d < 0),
    ]
  }
  if (m.kind === '女妖' && m.mode === 0) {
    return Object.entries(distances(s, m.at))
      .filter(([id, d]) => d > 0 && d <= 8 && id !== 'mystic_elevator')
      .map(([to]) => ({ to }))
  }
  if (m.kind === '蛇头') return links({ ...s, tunnels: [] }, m.at).filter((e) => e.to !== 'mystic_elevator')
  const ls = links(s, m.at)
  if (m.kind === '老鼠') return ls.filter((e) => e.to !== 'pentagram_chamber')
  if (m.kind !== '女妖') return ls
  const available = ls.filter((e) => e.to !== 'mystic_elevator')
  if (m.mode === 4 || m.face == null) return available
  const wanted = (m.face + m.mode + 2) % 4
  const forced = available.filter((e) => e.d === wanted || e.d < 0)
  return forced.length ? forced : available
}

function path(s, m, targets) {
  const dist = new Map(targets.map((q) => [q.at, 0]))
  for (const [id, n] of dist) {
    if (id === m.at) break
    for (const { to } of edges(s, { ...m, at: id })) if (!dist.has(to)) dist.set(to, n + 1)
  }
  return dist
}
export function startGroup(s, p) {
  const h = s.h
  if (p.seat !== (h.n === 12 ? h.revealer : h.traitor) || s.result) return false
  if (h.n === 48 && h.returning && p.dead) {
    const m = spawn(s, '猩红杰克', 'entrance_hall')
    for (const k of ['speed', 'might', 'sanity']) m[k] += h.returns
    h.returning = false
  }
  if (!h.units.some((u) => u.kind) && h.n !== 24) return false
  if (h.n === 24 && !h.music) {
    const count = roll(s, s.order.length, '蝙蝠入侵')
    const ls = s.board.filter((r) => !r.gone && (escapes.includes(r.id) || r.id === 'chasm'))
    for (let i = 0; i < count && actors(h).length < 24; i++) {
      const m = spawn(s, '蝙蝠', ls[i % ls.length].id)
      m.entered = true
    }
  }
  h.speeds = {}
  h.waiting = []
  for (const u of actors(h)) {
    if (
      u.stationary ||
      u.master ||
      u.kind === '幻影' ||
      (u.kind === '德古拉' && h.round < 2) ||
      trapZombie(s, u)
    )
      continue
    if (u.kind === '触手') {
      const a = h.round >= 8 ? [4, 8, 8] : h.round >= 5 ? [3, 7, 7] : h.round >= 3 ? [3, 5, 7] : [2, 4, 7]
      ;[u.speed, u.might, u.sanity] = a
    }
    if (u.victim && (u.at === u.root || u.kind === '家猫')) {
      die(s, s.people[u.victim])
      delete u.victim
      if (u.kind === '触手') {
        remove(s, u)
        continue
      }
    }
    if (u.stun) {
      u.stun = false
      log(s, u.label + ' 结束眩晕')
      continue
    }
    if (u.kind === '蜘蛛') {
      const i = Math.min(7, h.round)
      u.speed = [0, 0, 1, 2, 4, 5, 6, 6][i]
      u.might = [0, 2, 2, 4, 4, 5, 7, 8][i]
    }
    u.steps = ['镜像', '蛇头'].includes(u.kind)
      ? roll(s, u.speed, u.label + '移动')
      : (h.speeds[u.kind] ??= roll(s, u.speed, u.kind + '移动'))
    if (u.entered) {
      u.steps = Math.max(0, u.steps - 1)
      delete u.entered
    }
    if (u.victim) u.steps = 2
    if (u.kind === '家猫') u.knowledge = 5
    u.hit = false
    u.fire = false
    if (u.kind === '女妖') {
      u.mode = roll(s, 2, '女妖方向')
      u.screamed = []
      u.face = null
      if (!u.mode) u.steps = 1
    }
    if (!distracted(s, u)) h.waiting.push(u.id)
  }
  if (h.n === 38) {
    const total = h.speeds['火蝠'] || 0
    for (let i = 0; i < total && h.units.length < 40; i++) spawn(s, '火蝠', h.origin)
  }
  if (!h.waiting.length) {
    if (h.n === 4 && !h.eggs && ++h.round >= 9) victory(s, true, '蜘蛛卵孵化')
    return !!s.result
  }
  h.current = h.waiting.shift()
  s.phase = 'monster'
  return true
}
function crumble(s, p) {
  for (const [floor, first] of [
    ['upper', 'attic'],
    ['ground', 'grand_staircase'],
    ['basement', 'basement_landing'],
  ]) {
    const cells = s.board.filter((t) => t.floor === floor && !t.gone)
    if (!cells.length) continue
    const open = cells.filter((t) => t.id === first)
    const next = cells.filter((t) => [0, 1, 2, 3].some((d) => nextTo(s, t, d)?.gone))
    const free = cells.filter((t) => !living(s).some((q) => q.at === t.id))
    const pool = open.length ? open : next.length ? next : free.length ? free : cells
    ask(s, p, 'crumble', '选择崩塌的房间', { ids: pool.map((r) => r.id) })
    return
  }
}
export function hauntClock(s, p) {
  const h = s.h
  if (h.n === 2) {
    if (h.resting && h.priest === p.seat && ++h.round >= 5) {
      h.resting = false
      h.units.find((u) => u.kind === '幽灵').stationary = false
      log(s, '幽灵失控')
    }
    if (h.crumbling) crumble(s, p)
  }
}
function nextUnit(s, p, end) {
  const h = s.h
  while (h.waiting.length) {
    h.current = h.waiting.shift()
    const u = activeUnit(h)
    if (u && !u.hit && !u.stun) return
  }
  delete h.current
  if (h.n === 17) {
    const m = actors(h)[0]
    if (
      m &&
      [
        'junk_room',
        'storeroom',
        'attic',
        'library',
        'wine_cellar',
        'research_laboratory',
        'operating_laboratory',
      ].includes(m.at) &&
      s.decks.item.length
    ) {
      m.bag.push(s.decks.item.shift())
      m.might++
    }
  }
  if (h.n === 38) {
    const rooms = new Set(heroes(s).map((q) => q.at))
    for (const at of rooms) {
      const n = actors(h).filter((u) => u.at === at).length
      if (!n) continue
      const v = roll(s, n, '火蝠灼伤')
      for (const q of heroes(s)) if (q.at === at) hurt(s, q, v, false, '火蝠')
    }
  }
  if (h.n === 2 && !h.crumbling) {
    h.crumbling = true
    crumble(s, p)
  }
  if (h.n === 4 && !h.eggs && ++h.round >= 9) return victory(s, true, '蜘蛛卵孵化')
  if (s.queue.length) {
    s.phase = 'haunt'
    s.ending = 'next'
  } else end()
}
export function groupActions(s, p, add, end) {
  const h = s.h,
    m = activeUnit(h)
  const finish = () => nextUnit(s, p, end)
  if (!m) return add('结束怪物回合', finish, '回合')
  const same = targetsOf(s, m).filter((q) => q.at === m.at)
  const twin = m.kind === '镜像' && !s.people[m.target].dead ? s.people[m.target] : null
  const action = (label, fn, rank = 95) => add(label, fn, '战斗', { rank })
  const strict =
    !!twin || ['猫', '蜘蛛', '幽灵', '怪物', '恶魔'].includes(m.kind) || (m.kind === '疯汉' && h.n === 11)
  const waiting = actors(h).filter((q) => q.stationary && q.kind === '幽影')
  const mad = m.kind === '疯汉' && waiting.length
  const mustStrike =
    !m.hit &&
    same.length &&
    (strict || (m.kind === '僵尸' && h.n === 10)) &&
    !mad &&
    (!twin || !m.steps || same.includes(twin))
  if (m.victim) {
    if (m.kind === '家猫') {
      add('结束家猫行动', finish, '回合')
      return
    }
    const dist = distances(s, m.root)
    const choices = links(s, m.at).filter((e) => dist[e.to] < dist[m.at])
    if (!m.steps || !choices.length) add('结束拖拽', finish, '回合', { rank: 12 })
    else
      for (const { to } of choices)
        add(
          '拖往' + name(to),
          () => {
            m.steps--
            m.at = to
            s.people[m.victim].at = to
          },
          '移动',
          { to, rank: 85 },
        )
    return
  }
  if (!m.hit) {
    if (h.n === 30) dominate(s, m, add)
    if (m.kind === '食人怪人')
      for (const q of actors(h).filter((q) => q.kind === '受害者' && q.at === m.at))
        action(
          '袭击' + q.label,
          () => {
            m.hit = true
            m.steps = 0
            if (roll(s, 4, '攻击') > roll(s, 3, '受害者防御')) {
              remove(s, q)
              h.eaten++
            }
          },
          103,
        )
    if (m.kind === '星界灵体')
      for (const q of all(s).filter((q) => q.dead && q.body === m.at))
        action(
          '夺取 ' + q.seat + ' 号身体',
          () => {
            m.hit = true
            if (
              roll(s, 6, '星界仪式') > C[q.hero].traits.sanity.start_value &&
              (q.ritual = (q.ritual || 0) + 1) >= s.order.length
            )
              victory(s, true, '星界灵体夺取了身体')
          },
          108,
        )
    if (m.kind === '蝙蝠')
      for (const q of same)
        action('附着于 ' + q.seat + ' 号', () => {
          m.hit = true
          m.steps = 0
          if (roll(s, 1, '蝙蝠') === 2) {
            m.cling = q.seat
            m.stationary = true
          }
        })
    else if (m.kind === '女巫') spells(s, m, add, true)
    else if (!mad && !['火蝠', '女妖'].includes(m.kind)) {
      for (const q of twin && same.includes(twin) ? [twin] : same)
        action(m.label + '攻击 ' + q.seat + ' 号', () => strike(s, m, q))
      if (m.kind === '外星人' && same.some((q) => !q.saved))
        action(
          '尝试精神控制',
          () => {
            m.hit = true
            m.steps = 0
            for (const q of same)
              if (!q.saved && roll(s, 6, '精神控制') > check(s, q, 'sanity')) q.controlled = true
          },
          100,
        )
      if (m.kind === '老鼠') {
        const pack = actors(h).filter(
          (u) => u.at === m.at && !u.hit && !u.stun && (u === m || h.waiting.includes(u.id)),
        )
        if (pack.length > 1)
          for (const q of same) action('鼠群联合攻击 ' + q.seat + ' 号', () => strike(s, m, q, pack), 105)
      }
    }
  }
  if (m.kind === '巨龙' && !m.fire && !m.stun && living(s).some((q) => nearby(s, q.at, m.at)))
    action('巨龙喷火', () => burn(s, m), 103)
  if (m.kind === '梦魇' && m.steps && escapes.includes(m.at) && !room(s, m.at).marks.includes('梦魇逃离'))
    action(
      '逃出古宅',
      () => {
        mark(room(s, m.at), '梦魇逃离')
        m.hit = true
        m.steps = 0
        m.at = h.dream
        if (++h.escaped >= h.limit) victory(s, true, '梦魇已逃出古宅')
      },
      102,
    )
  if (m.kind === '蛇头' && m.steps)
    for (const d of exits(s, room(s, m.at))) {
      const allowed = { ...s, decks: { room: s.decks.room.filter((id) => id !== 'mystic_elevator') } }
      const tile = discover(allowed, room(s, m.at), d)
      if (tile)
        for (const u of tile.options)
          add(
            '向' + compass[d] + '探索 · ' + u.rot * 90 + '°',
            () => {
              trail(s, m)
              place(s, u)
              m.at = u.id
              m.steps--
            },
            '探索',
            { rank: 72 },
          )
    }
  const open = mad && waiting.some((u) => u.at === m.at)
  if (open && m.steps)
    action(
      '拉开门窗',
      () => {
        m.steps--
        releaseShade(s, m)
      },
      100,
    )
  let possible = 0
  if (m.steps && !m.stun && !mustStrike && !open) {
    const dist = strict ? path(s, m, twin ? [twin] : mad ? waiting : targetsOf(s, m)) : null
    for (const { to, d } of edges(s, m)) {
      if (strict && (!dist.has(to) || dist.get(to) >= dist.get(m.at))) continue
      possible++
      add(
        m.label + ' → ' + name(to),
        () => {
          if (m.kind === '蛇头') trail(s, m)
          m.steps--
          m.at = to
          if (distracted(s, m)) return
          trapZombie(s, m)
          if (m.kind === '女妖') {
            m.face = d >= 0 ? d : null
            wail(s, m)
          }
        },
        '移动',
        { to, rank: strict ? 74 : m.kind === '女妖' ? 53 : same.length ? 5 : 28 },
      )
    }
  }
  if (!mustStrike && !(open && m.steps) && !(possible && (strict || m.kind === '女妖')))
    add('结束' + m.label + '行动', finish, '回合', { rank: 12 })
}

function mirrorLoss(s, p, m) {
  if (m.target === p.seat && !has(p, 'crystal_ball')) for (const k of traits) adjust(s, p, k, -1)
}
function trail(s, m) {
  const t = room(s, m.at)
  if (!t.marks.includes('蛇躯')) {
    mark(t, '蛇躯')
    if (++s.h.progress >= 16) victory(s, true, '巨蛇已占据十六个房间')
  }
}
function trapZombie(s, m) {
  if (
    s.h.n !== 10 ||
    m.kind !== '僵尸' ||
    !['master_bedroom', 'chapel', 'conservatory', 'game_room', 'library', 'attic'].includes(m.at)
  )
    return false
  const t = room(s, m.at)
  if (t.marks.includes('困住僵尸') || roll(s, 3, '僵尸知识') >= 4) return false
  mark(t, '困住僵尸')
  m.stationary = true
  m.steps = 0
  m.hit = true
  return true
}
