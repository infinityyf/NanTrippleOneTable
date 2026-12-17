import { dominate, giveOrders, takeDemonTurn, grabOutside } from './abilities.js'
import { R, K, C, stats, name, value } from '../catalog/public.js'
import { room, links, bring, distances, nextTo } from './map.js'
import {
  ask,
  mark,
  erase,
  all,
  here,
  living,
  has,
  used,
  check,
  roll,
  log,
  restore,
  shuffle,
  lose,
  take,
  convert,
  hit,
  hurt,
  adjust,
  die,
  traits,
  victory,
  finish,
} from './core.js'
import { spawn } from './creatures.js'
import { draw } from './cards.js'
import { weapons, escapes } from './sites.js'
const hands = ['furnace_room', 'conservatory', 'organ_room', 'underground_lake', 'gardens', 'chasm']
const plants = escapes
const dolls = [
  ['蜡娃娃', 'furnace_room', 'kitchen', '你正被烈火灼烧！'],
  ['瓷娃娃', 'balcony', 'tower', '遥远下方的地面，正等着你。'],
  ['石娃娃', 'underground_lake', 'graveyard', '污泥灌进嘴里。你快窒息了。'],
  ['玻璃娃娃', 'pentagram_chamber', 'chapel', '邪恶，到处都是邪恶。亵渎的邪恶。'],
  ['布娃娃', 'gardens', 'conservatory', '尖刺贯穿。泥土与鲜血。'],
]
const statue = {
  holy_symbol: ['审判者', 'speed'],
  axe: ['战士', 'might'],
  crystal_ball: ['先知', 'sanity'],
  book: ['巫师', 'knowledge'],
}
const male = (q) =>
  [
    'brandon_jaspers',
    'darrin_flash_williams',
    'father_rhinehardt',
    'ox_bellows',
    'peter_akimoto',
    'professor_longfellow',
  ].includes(q.hero)
const heroes = (s) => living(s).filter((q) => !q.bad)
const carried = (s, k) => living(s).find((q) => q[k])
const flight = ['balcony', 'gardens', 'graveyard', 'patio', 'tower']
const validRooms = (s) => s.board.filter((t) => !t.gone)
function placeVines(s) {
  const h = s.h
  for (const t of validRooms(s)) {
    if (
      h.placed.length >= Math.min(10, s.order.length * 2) ||
      !plants.includes(t.id) ||
      h.placed.includes(t.id)
    )
      continue
    h.placed.push(t.id)
    const m = spawn(s, '藤蔓', t.id)
    m.root = t.id
    mark(t, '根株 ' + m.id)
  }
}
function portals(s) {
  const ds = all(s).map((q) => distances(s, q.at))
  const rooms = validRooms(s).filter((t) => !living(s).some((q) => q.at === t.id))
  const events = rooms.filter((t) => R[t.id].symbol === 'event')
  const options = events.length ? events : rooms.length ? rooms : validRooms(s)
  const score = (t) => Math.min(...ds.map((d) => d[t.id] ?? 99))
  const goal = Math.min(4, Math.max(...options.map(score)))
  return options.filter((t) => score(t) >= goal)
}
export function setupEncounter(s) {
  const h = s.h,
    b = s.people[h.traitor],
    N = s.order.length
  const add = (kind, id) => spawn(s, kind, id)
  switch (h.n) {
    case 7:
      placeVines(s)
      break
    case 16:
      for (const q of all(s)) lose(s, q, 'girl')
      h.seen = s.board.map((t) => t.id)
      break
    case 18:
      if (!room(s, 'stairs_from_basement')) {
        bring(s, 'stairs_from_basement', 'basement')
        shuffle(s.decks.room)
      }
      h.absorbed = 0
      break
    case 20: {
      const crypt = bring(s, 'crypt', 'basement')
      if (crypt) mark(crypt, '新郎遗体')
      bring(s, 'chapel', undefined, h.origin)
      shuffle(s.decks.room)
      const m = add('幽灵新娘', b.at)
      if (N > 4) {
        m.speed++
        m.sanity++
      }
      const qs = heroes(s)
        .filter(male)
        .sort((a, b) => C[b.hero].age - C[a.hero].age)
      h.groom = (qs.find((q) => has(q, 'ring')) || qs[0] || heroes(s)[0]).seat
      log(s, '被选中的新郎 · ' + h.groom + ' 号')
      break
    }
    case 23: {
      const sites = hands.filter((id) => room(s, id))
      for (const id of hands) if (sites.length < N && !sites.includes(id) && bring(s, id)) sites.push(id)
      for (const id of sites.slice(0, N)) {
        const m = add('触手', id)
        m.root = id
        mark(room(s, id), '手臂 ' + m.id)
      }
      h.round = 1
      shuffle(s.decks.room)
      break
    }
    case 24:
      die(s, b)
      for (const ids of [
        ['tower', 'attic'],
        ['chasm', 'catacombs'],
      ]) {
        const site = ids.find((i) => room(s, i))
        if (site) for (let i = 0; i < 3; i++) add('蝙蝠', site)
      }
      break
    case 25:
      h.dolls = []
      break
    case 27: {
      const holder = living(s).find((p) => has(p, 'crystal_ball'))
      h.slime = holder?.at || h.origin
      if (holder) lose(s, holder, 'crystal_ball')
      break
    }
    case 30: {
      for (const k of traits) adjust(s, b, k, 1)
      for (const q of living(s)) lose(s, q, 'girl')
      add('吸血鬼新娘', b.at)
      const ds = all(s).map((q) => distances(s, q.at))
      const far = validRooms(s).find((t) => ds.every((d) => (d[t.id] ?? 10) >= 4))
      add('德古拉', (room(s, 'crypt') || room(s, 'graveyard') || far || room(s, h.origin)).id)
      break
    }
    case 35:
      add('家猫', 'entrance_hall')
      if (N > 4) add('家猫', h.origin)
      break
    case 36:
      if (room(s, 'attic')) {
        mark(room(s, 'attic'), '划艇')
        h.boat = true
      }
      break
    case 42: {
      mark(room(s, h.origin), '雕像')
      h.statue = h.origin
      restore(b)
      const arms = [...weapons, 'revolver']
      if (!b.bag.some((id) => arms.includes(id))) {
        const w = [...s.decks.item, ...s.decks.omen].find((id) => arms.includes(id))
        if (w) take(s, b, K[w].type, w)
      }
      break
    }
    case 46:
      bring(s, 'attic', 'upper')
      bring(s, 'dining_room', 'ground')
      shuffle(s.decks.room)
      h.rescued = 0
      h.eaten = 0
      for (let i = 1; i < N; i++) {
        add('受害者', 'attic').stationary = true
        add('食人怪人', 'dining_room')
      }
      break
    case 49:
      if (!distances(s, 'entrance_hall').basement_landing) {
        bring(s, 'stairs_from_basement', 'basement')
        shuffle(s.decks.room)
      }
      for (const p of heroes(s)) {
        p.body = p.at
        mark(room(s, p.at), p.seat + ' 号肉身')
      }
      add('星界灵体', b.at).knowledge = 6
      break
  }
}
export function beginEncounter(s) {
  const h = s.h,
    b = s.people[h.traitor]
  if (h.n === 25) ask(s, b, 'doll', '为 ' + heroes(s)[0].seat + ' 号藏匿娃娃', { i: 0 })
  if (h.n === 28) ask(s, b, 'portal', '选择地狱传送门')
}
export function privateEncounter(s, p) {
  const h = s.h
  if (h.n !== 25) return ''
  if (p.bad)
    return h.dolls
      .filter((d) => !d.done)
      .map((d) => d.who + ' 号 · ' + dolls[d.k][0] + ' · ' + name(d.at))
      .join('　')
  const d = h.dolls.find((d) => d.who === p.seat)
  return d && !d.done ? dolls[d.k][3] : ''
}
function moveToken(s, p, title, id, left, at) {
  if (left > 0 && links(s, at).length)
    ask(s, p, 'carryToken', title + ' · 剩余 ' + left + ' 步', { title0: title, id, left, at })
}
function burn(s, t) {
  t.gone = true
  log(s, name(t.id) + ' 燃起大火')
  const collapse = ['entrance_hall', 'foyer', 'grand_staircase'].every((id) => room(s, id).gone)
  for (const q of living(s))
    if ((q.at === t.id || collapse) && !q.outside) {
      q.burned = true
      die(s, q)
    }
}
export function encounterDecision(s, p, b, add) {
  giveOrders(s, p, b, add)
  const h = s.h
  const opt = (label, fn, rank = 0) =>
    add(
      label,
      () => {
        s.queue.shift()
        fn()
      },
      '选择',
      { rank },
    )
  if (b.type === 'doll') {
    const qs = heroes(s),
      q = qs[b.i]
    dolls.forEach(([type, a, c], k) => {
      if (h.dolls.some((d) => d.k === k)) return
      for (const id of [a, c])
        opt(type + ' · ' + name(id), () => {
          h.dolls.push({ at: id, who: q.seat, k })
          if (qs[b.i + 1]) ask(s, p, 'doll', '为 ' + qs[b.i + 1].seat + ' 号藏匿娃娃', { i: b.i + 1 })
        })
    })
  }
  if (b.type === 'portal')
    for (const t of portals(s))
      opt(name(t.id), () => {
        mark(t, '传送门')
        spawn(s, '恶魔领主', t.id)
        for (let i = 0; i < Math.min(4, s.order.length - 1); i++) {
          const m = spawn(s, '恶魔', t.id)
          m.speed += i
          m.might -= i
          m.sanity -= i
        }
      })
  if (b.type === 'flame')
    for (const id of b.ids)
      opt(name(id), () => burn(s, room(s, id)), living(s).some((q) => q.at === id && q.bad !== p.bad) ? 100 : 0)
  if (b.type === 'carryToken') {
    const m = h.units.find((u) => u.id === b.id)
    for (const { to } of links(s, b.at))
      opt(
        name(to),
        () => {
          if (m) m.at = to
          else {
            erase(room(s, h.statue), '雕像')
            h.statue = to
            mark(room(s, to), '雕像')
          }
          moveToken(s, p, b.title0, b.id, b.left - 1, to)
        },
        b.id ? 10 : -(distances(s, to)[s.people[h.traitor].at] ?? 99),
      )
    opt('停止移动', () => {}, -20)
  }
  if (b.type === 'catEscape') {
    const m = h.units.find((m) => m.id === p.grab)
    if (m)
      for (const k of traits)
        opt(
          '挣脱 · ' + stats[k],
          () => {
            if (check(s, p, k) > roll(s, m[k], '家猫')) {
              delete p.grab
              delete m.victim
            } else s.ending = 'next'
          },
          value(p, k) - m[k],
        )
  }
}
function sunlight(s) {
  for (const q of living(s).filter((q) => q.bad)) for (const k of traits) adjust(s, q, k, -1)
  for (const m of s.h.units.filter((m) => m.kind)) for (const k of ['might', 'speed', 'sanity']) m[k]--
  s.h.units = s.h.units.filter((u) => !u.kind || Math.min(u.might, u.speed, u.sanity) > 0)
}
function water(s, at) {
  const floor = room(s, at).floor
  return Math.min(2, Math.max(0, s.h.round - { basement: 0, ground: 2, upper: 4 }[floor]))
}
export function firstEncounter(s, p) {
  const h = s.h
  if (h.n === 18 && p.bad) s.steps = Math.max(1, roll(s, Math.max(1, s.order.length + 1 - h.absorbed), '怪物移动'))
  if (h.n === 24) {
    const count = h.units.filter((m) => m.cling === p.seat).length
    if (count) {
      s.steps = Math.max(1, s.steps - count)
      hurt(s, p, count, false, '蝙蝠吸血')
    }
  }
  if (h.n === 27 && p.slime) s.steps = 2
  if (h.n === 30 && p.seat === h.traitor) {
    if (!h.sun) {
      if (roll(s, s.order.length, '日出检定') < ++h.round) {
        h.sun = true
        log(s, '太阳升起')
      }
      return
    }
    sunlight(s)
  }
  if (h.n === 35) {
    if (p.seat === h.pilot) h.flying = true
    if (p.grab) ask(s, p, 'catEscape', '选择属性与猫较量')
    if (p.plane) s.steps = h.pilot === p.seat ? 5 : 0
  }
  if (h.n === 36 && !p.bad) {
    const level = water(s, p.at)
    s.steps = Math.max(1, s.steps - 2 * level)
    if (level === 2) ask(s, p, 'hurt', '完全淹没 · 分配 2 点身体伤害', { n: 2, mental: false })
  }
  if (h.n === 46 && p.seat === s.order[(s.order.indexOf(h.traitor) + 1) % s.order.length]) {
    for (const u of h.units.filter((u) => u.kind === '受害者'))
      for (let i = 0; i < 2; i++) {
        if (heroes(s).some((x) => x.at === u.at && !x.outside)) break
        const edge = links(s, u.at).sort(
          (a, b) => (((u.face ?? 0) - a.d + 4) % 4) - (((u.face ?? 0) - b.d + 4) % 4),
        )[0]
        if (!edge) break
        u.at = edge.to
        u.face = edge.d < 0 ? 0 : edge.d
      }
  }
  if (h.n === 42 && p.bad && h.shape && p.at === h.statue) adjust(s, p, statue[h.shape][1], -1)
}

function spread(s) {
  const h = s.h,
    ids = new Set([
      h.slime,
      ...validRooms(s)
        .filter((t) => t.marks.includes('黏液怪'))
        .map((t) => t.id),
    ])
  for (const from of Array.from(ids)) {
    for (const { to } of links(s, from)) ids.add(to)
    for (const pair of [
      ['coal_chute', 'basement_landing'],
      ['gallery', 'ballroom'],
      ['collapsed_room', s.below],
    ])
      if (pair.includes(from)) for (const id of pair) if (room(s, id)) ids.add(id)
  }
  for (const id of ids) mark(room(s, id), '黏液怪')
}
export function lateEncounter(s, p) {
  const h = s.h,
    n = h.n,
    N = s.order.length
  if (n === 18) {
    if (h.fuse === p.seat && s.turnNo > h.lit) {
      burn(s, room(s, 'furnace_room'))
      h.fuse = null
      h.burning = true
    } else if (h.burning) {
      const ids = validRooms(s)
        .filter(
          (t) =>
            [0, 1, 2, 3].some((d) => nextTo(s, t, d)?.gone) ||
            (t.id === 'foyer' && room(s, 'stairs_from_basement')?.gone) ||
            (t.id === 'coal_chute' && room(s, 'basement_landing').gone) ||
            (t.id === 'collapsed_room' && room(s, s.below)?.gone),
        )
        .map((t) => t.id)
      if (ids.length) ask(s, p, 'flame', '选择火势蔓延的房间', { ids })
    }
  }
  if (p.seat !== h.traitor) return
  if (n === 16 && roll(s, ++h.round, '房屋倒计时') >= 11 - N) victory(s, true, '房屋爆炸')
  if (n === 20 && h.wedding && ++h.round >= 3) victory(s, true, '幽灵新娘完成婚礼')
  if (n === 23) h.round++
  if (n === 25) {
    h.round++
    for (const d of h.dolls) {
      const q = s.people[d.who]
      if (d.done || q.dead) continue
      if (d.k === 0) hurt(s, q, 1)
      if (d.k === 1 && roll(s, 4, '瓷娃娃') < h.round) die(s, q)
      if (d.k === 2 && check(s, q, 'might') < h.round) for (const k of traits) adjust(s, q, k, -1)
      if (d.k === 3) hurt(s, q, 1, true)
      if (d.k === 4 && check(s, q, 'knowledge') < h.round) hurt(s, q, 2)
    }
  }
  if (n === 27) {
    spread(s)
    if (roll(s, 1, '黏液扩散') === 2) spread(s)
    for (const q of living(s)) if (q.slime) mark(room(s, q.at), '黏液怪')
  }
  if (n === 30 && p.dead) firstEncounter(s, p)
  if (n === 36) {
    if (!h.pause) h.round++
    h.pause = false
    for (const t of validRooms(s)) {
      erase(t, '部分淹没')
      erase(t, '完全淹没')
      const level = water(s, t.id)
      if (level) mark(t, level === 1 ? '部分淹没' : '完全淹没')
    }
  }
}
export function encounterOutcome(s, good, bad) {
  const h = s.h,
    n = h.n,
    N = s.order.length,
    b = s.people[h.traitor]
  if (![7, 16, 18, 20, 23, 24, 25, 27, 28, 30, 35, 36, 42, 46, 49].includes(n)) return
  for (const p of all(s))
    if (p.dead)
      for (const [key, token] of [
        ['boat', '划艇'],
        ['corpse', '遗体'],
        ['spray', '除草喷剂'],
      ]) {
        if (p[key]) {
          p[key] = false
          mark(room(s, p.at), token)
        }
      }
  if (n === 7) placeVines(s)
  if (n === 16 && !h.bombSite && !h.units.some((u) => u.kind === '幻影')) {
    const t = s.board.find(
      (t) => !h.seen.includes(t.id) && t.floor === 'basement' && ['omen', 'event'].includes(R[t.id].symbol),
    )
    if (t) {
      h.seen.push(t.id)
      spawn(s, '幻影', t.id)
      mark(t, '幻影现身')
    }
  }
  if (n === 18) {
    if (b.burned) return victory(s, false, '大火吞没了怪物')
    for (const q of all(s))
      if (q.dead && !q.bad && !q.burned && !q.absorbed) {
        q.absorbed = true
        h.absorbed++
        adjust(s, b, 'might', 1)
        adjust(s, b, 'speed', -1)
      }
    if (good.length <= 1) return victory(s, true, '只剩一名幸存者')
  }
  if (n === 20) {
    const q = s.people[h.groom]
    if (q.dead && !h.wedding) {
      h.wedding = true
      q.at = 'chapel'
      h.units.find((u) => u.kind === '幽灵新娘').at = 'chapel'
      log(s, '婚礼开始')
    }
    const people = good.filter((q) => q.at === 'chapel')
    if (
      (people.some((q) => q.corpse) || room(s, 'chapel')?.marks.includes('遗体')) &&
      (people.some((q) => has(q, 'ring')) || room(s, 'chapel')?.drops.includes('ring'))
    )
      victory(s, false, '真正的新郎与戒指重聚')
  }
  if (n === 24) {
    for (const m of h.units.filter((m) => m.cling)) {
      const q = s.people[m.cling]
      if (!q.dead) m.at = q.at
      else {
        delete m.cling
        m.stationary = false
      }
    }
    if (h.music && !h.units.some((m) => m.kind === '蝙蝠')) victory(s, false, '蝙蝠已全部清除')
  }
  if ([25, 35, 36].includes(n) && good.length < Math.ceil((N - 1) / 2))
    return victory(s, true, '超过半数英雄死亡')
  if (n === 25 && h.dolls.length === N - 1 && h.dolls.every((d) => d.done || s.people[d.who].dead))
    victory(s, false, '娃娃全部销毁')
  if (n === 27) {
    for (const q of living(s))
      if (!q.slime && room(s, q.at).marks.includes('黏液怪')) {
        convert(s, q)
        q.slime = true
        q.bag = []
        log(s, q.seat + ' 号变成黏液人')
      }
    if (!heroes(s).length) victory(s, true, '所有人都被黏液吞噬')
  }
  if (n === 30 && !h.units.some((m) => ['德古拉', '吸血鬼新娘'].includes(m.kind)))
    victory(s, false, '德古拉与新娘已被消灭')
  if (n === 35 && h.pilot) {
    const q = s.people[h.pilot]
    h.plane = q.at
    for (const r of good) if (r.plane) r.at = q.at
    if (q.dead) {
      h.pilot = null
      h.flying = false
      for (const r of good) r.plane = false
      mark(room(s, h.plane), '玩具飞机')
    }
  }
  if (n === 36) {
    if (!h.boat && room(s, 'attic')) {
      h.boat = true
      mark(room(s, 'attic'), '划艇')
    }
    const at = carried(s, 'boat')?.at || s.board.find((t) => t.marks.includes('划艇'))?.id
    if (['tower', 'balcony'].includes(at) && good.every((q) => q.at === at))
      victory(s, false, '所有生者乘艇获救')
  }
  if (n === 42 && b.dead) victory(s, false, '雕像击败了奸徒')
  if (n === 46) {
    if (!bad.length && !h.units.some((m) => m.kind === '食人怪人')) victory(s, false, '所有食人怪人都已被消灭')
    if (h.eaten === N - 1) victory(s, true, '受害者全部遇害')
    if (h.rescued === N - 1 && good.length === N - 1 && good.every((q) => q.outside))
      victory(s, false, '全员逃脱')
  }
  if (n === 30 && !good.length) {
    const winners = all(s).filter((q) => q.seat === h.traitor || (q.bad && q.vampireKill))
    return finish(s, winners.map((q) => q.seat), '英雄全灭或转化 · 原叛徒与击杀过英雄的吸血鬼获胜')
  }
  if (!good.length) victory(s, true, '没有生还的英雄')
}
export function encounterActions(s, p, add, task, end) {
  const h = s.h,
    n = h.n,
    N = s.order.length,
    t = room(s, p.at)
  if (![7, 16, 18, 20, 23, 24, 25, 27, 28, 30, 35, 36, 42, 46, 49].includes(n)) return
  const option = (key, label, fn, rank = 90) => {
    if (!used(s, key))
      add(
        label,
        () => {
          s.used.push(key)
          fn()
        },
        '任务',
        { rank },
      )
  }
  const test = (label, k, v, fn, rank = 91) =>
    task(
      label + ' · ' + stats[k] + ' ' + v + '+',
      () => {
        if (check(s, p, k) >= v) fn()
      },
      rank + value(p, k),
    )
  const search = (title, v, fn) => test(title, 'knowledge', v, fn)
  const ms = h.units.filter((u) => u.kind && u.at === p.at)
  if (n === 28 && !p.bad) takeDemonTurn(s, p, add)
  if (n === 30 && p.bad) dominate(s, p, add)
  if (n === 18 && p.bad && escapes.includes(p.at)) grabOutside(s, p, add)
  if ([16, 18, 46].includes(n) && !p.bad && p.at === 'entrance_hall' && !h.open) {
    for (const k of ['knowledge', 'might'])
      test('打开前门', k, n === 16 ? 6 : n === 18 ? 4 : 5, () => {
        h.open = true
        draw(s, p, 'event')
        end()
      })
  }
  for (const [key, label] of [
    ['boat', '划艇'],
    ['corpse', '遗体'],
    ['spray', '除草喷剂'],
  ])
    if (t.marks.includes(label) && (!p.bad || n === 7))
      option(key, '拾取' + label, () => {
        erase(t, label)
        p[key] = true
      })
  if (n === 7) {
    if (p.bad && p.spray && ['chasm', 'furnace_room', 'underground_lake'].includes(t.id))
      option('destroy', '销毁喷剂', () => victory(s, true, '除草喷剂被毁'))
    if (!p.bad && !h.spray && has(p, 'book') && ['kitchen', 'research_laboratory'].includes(p.at))
      search('配制除草喷剂', 5, () => {
        p.spray = true
        h.spray = true
      })
    if (!p.bad && p.spray && !s.attack)
      for (const m of h.units.filter((u) => u.kind === '藤蔓' && (u.at === p.at || u.root === p.at)))
        option(
          'prune',
          '喷洒 · ' + m.label,
          () => {
            s.attack = true
            erase(room(s, m.root), '根株 ' + m.id)
            if (m.victim) delete s.people[m.victim].grab
            h.units = h.units.filter((u) => u !== m)
            if (++h.progress >= N) victory(s, false, '消灭了食人藤蔓')
          },
          110,
        )
  }
  if (n === 16 && h.bombSite && !p.bad) {
    if (p.at === h.bombSite) search('拆除炸弹', 7, () => victory(s, false, '女孩获救，炸弹已拆除'))
    if (p.at === 'entrance_hall' && has(p, 'girl') && s.steps && h.open)
      option('leave', '带女孩逃离', () => victory(s, false, '女孩安全逃离'))
  }
  if (n === 18) {
    if (!p.bad && p.at === 'furnace_room' && !h.fuse && !h.burning)
      search('引燃熔炉', 5, () => {
        h.fuse = p.seat
        h.lit = s.turnNo
      })
    if (h.open && p.at === 'entrance_hall' && s.steps) {
      if (p.bad && h.absorbed >= 2) option('escape', '逃出房屋', () => victory(s, true, '怪物逃出了古宅'))
      if (!p.bad && !p.outside)
        option('escape', '逃到屋外', () => {
          p.outside = true
          s.steps--
          end()
        })
    }
  }
  if (n === 20 && !p.bad) {
    if (!h.progress && (['bedroom', 'dining_room', 'library'].includes(p.at) || has(p, 'book')))
      search('调查新郎姓名', 5, () => h.progress++)
    if (p.at === 'crypt') {
      if (h.progress === 1) search('找到遗体', 4, () => h.progress++)
      if (h.progress === 2)
        test('挖出遗体', 'might', 4, () => {
          h.progress++
          p.corpse = true
          erase(t, '新郎遗体')
        })
    }
    if (p.corpse)
      for (const q of here(s, p).filter((q) => !q.bad && q !== p))
        option(
          'pass',
          '遗体交给 ' + q.seat + ' 号',
          () => {
            p.corpse = false
            q.corpse = true
          },
          -5,
        )
  }
  if (n === 23 && !p.bad && !h.head && has(p, 'crystal_ball'))
    task('水晶球 · 寻找头部', () => {
      const v = check(s, p, 'knowledge')
      if (v < 4) return adjust(s, p, 'sanity', v ? -1 : -2)
      lose(s, p, 'crystal_ball')
      const id = [
        'larder',
        'kitchen',
        'organ_room',
        'chasm',
        'underground_lake',
        'underground_lake',
        'conservatory',
        'crypt',
        'furnace_room',
      ][roll(s, 4, '水晶球', 0, p)]
      h.head = (bring(s, id) || t).id
      shuffle(s.decks.room)
      spawn(s, '头部', h.head)
    })
  if (n === 24 && p.at === 'organ_room' && !p.bad && !h.music) {
    if (!h.power)
      test('启动管风琴', 'might', 5, () => {
        h.power = true
        mark(t, '已启动')
      })
    else
      search('驱赶蝙蝠', String(C[p.hero].hobbies_zh).includes('音乐') ? 5 : 6, () => {
        h.music = true
        h.units = h.units.filter((m) => m.kind !== '蝙蝠' || m.cling)
      })
  }
  if (n === 25 && !p.bad) {
    const own = h.dolls.find((d) => d.who === p.seat && !d.done)
    if (own?.shown && own.at === p.at)
      option(
        'break',
        '摧毁自己的娃娃',
        () => {
          own.done = true
          erase(t, dolls[own.k][0])
        },
        110,
      )
    else if (!t.marks.includes('已搜索'))
      option('doll' + p.at, '搜索娃娃 · 知识 2+', () => {
        if (check(s, p, 'knowledge') >= 2) {
          mark(t, '已搜索')
          for (const d of h.dolls.filter((d) => d.at === p.at && !d.done)) {
            d.shown = true
            mark(t, dolls[d.k][0])
            log(s, '找到了 ' + d.who + ' 号的娃娃')
          }
        }
      })
  }
  if (n === 27 && !p.bad) {
    const near = links(s, p.at).some((e) => e.d >= 0 && room(s, e.to).marks.includes('黏液怪'))
    if (near && h.progress < N) search('研究弱点', 3, () => h.progress++)
    if (h.progress >= N) {
      if (
        ([
          'attic',
          'conservatory',
          'furnace_room',
          'gardens',
          'library',
          'operating_laboratory',
          'research_laboratory',
          'junk_room',
          'kitchen',
          'larder',
          'storeroom',
          'wine_cellar',
        ].includes(t.id) ||
          (t.id === 'vault' && s.vault)) &&
        !t.marks.includes('已收集原料')
      )
        search('收集原料', 3, () => {
          p.material = (p.material || 0) + 1
          mark(t, '已收集原料')
        })
      if (near && p.material && s.steps)
        add(
          '投入一份原料',
          () => {
            p.material--
            s.steps--
            h.doses = (h.doses || 0) + 1
            if (h.doses >= N) victory(s, false, '黏液怪已溶解')
          },
          '任务',
          { rank: 99 },
        )
    }
  }

  if (n === 35 && !p.bad && !p.grab) {
    if (!h.plane && ['bedroom', 'master_bedroom', 'storeroom', 'attic', 'game_room'].includes(t.id))
      search('寻找玩具飞机', 3, () => {
        h.plane = t.id
        mark(t, '玩具飞机')
      })
    if (h.plane === p.at) {
      if (!h.pilot)
        search('启动飞机', 4, () => {
          h.pilot = p.seat
          p.plane = true
          erase(t, '玩具飞机')
          s.steps = 0
        })
      else if (!p.plane && !h.flying)
        option('board', '登机', () => {
          p.plane = true
          s.steps = 0
        })
      if (h.pilot === p.seat && h.flying && s.steps) {
        for (const q of here(s, p).filter((q) => !q.bad && !q.plane && !q.grab))
          add(
            '接起 ' + q.seat + ' 号 · 速度 4+',
            () => {
              const pilot = heroes(s)
                .filter((r) => r.plane)
                .sort((a, b) => value(b, 'speed') - value(a, 'speed'))[0]
              s.steps--
              const result = check(s, pilot, 'speed')
              if (result >= 4) q.plane = true
              if (result < 2) {
                h.flying = false
                h.pilot = null
                for (const r of heroes(s)) r.plane = false
                mark(t, '玩具飞机')
                s.steps = 0
              }
            },
            '任务',
            { rank: 101 },
          )
      }
      if (
        h.pilot === p.seat &&
        s.steps &&
        (flight.includes(p.at) || R[p.at].has_windows) &&
        heroes(s).every((q) => q.plane)
      )
        option('escape', '飞出古宅', () => victory(s, false, '幸存者乘飞机逃生'), 108)
    }
  }
  if (n === 36) {
    if (has(p, 'medallion') && water(s, p.at))
      option('delay', '丢弃徽章 · 延缓下沉', () => {
        lose(s, p, 'medallion')
        h.pause = true
      })
    if (p.bad && !s.attack && (t.marks.includes('划艇') || here(s, p).some((q) => q.boat)))
      option('destroy', '攻击划艇 · 力量 3+', () => {
        s.attack = true
        if (check(s, p, 'might') >= 3 && ++h.progress >= 5) victory(s, true, '划艇损坏')
      })
  }
  if (n === 42) {
    if (p.bad) {
      for (const q of all(s))
        if (q.dead && q.sacrificeTurn && q.sacrificeTurn === q.diedTurn && q.at === p.at && !p.offering)
          option('body', '携带 ' + q.seat + ' 号遗体', () => {
            p.offering = q.seat
          })
      if (p.offering && ['catacombs', 'chasm', 'pentagram_chamber'].includes(p.at))
        for (const k of ['sanity', 'knowledge'])
          test('打开地狱之门', k, 4, () => victory(s, true, '地狱之门打开了'))
    } else if (h.statue === p.at) {
      if (!h.shape)
        for (const id of p.bag.filter((i) => statue[i]))
          option('revive', '唤醒雕像 · ' + statue[id][0], () => {
            h.shape = id
            lose(s, p, id)
            log(s, '雕像化为' + statue[id][0])
          })
      else
        for (const k of ['sanity', 'knowledge'])
          task('移动雕像 · ' + stats[k], () => moveToken(s, p, '移动雕像', 0, check(s, p, k), p.at))
    }
  }
  if (n === 46) {
    for (const m of ms.filter((m) => m.kind === '受害者')) {
      if (!p.bad && !s.moved && !p.outside)
        option('guide', '带领' + m.label, () => moveToken(s, p, m.label, m.id, 2, m.at))
      if (p.bad && !s.attack)
        option('attack', '攻击' + m.label, () => {
          s.attack = true
          if (check(s, p, 'might') > roll(s, 3, '受害者防御')) {
            h.units = h.units.filter((q) => q !== m)
            h.eaten++
          }
        })
      if (!p.bad && p.at === 'entrance_hall' && h.open && s.steps)
        option(
          'rescue',
          '带受害者逃出',
          () => {
            s.steps--
            h.rescued++
            h.units = h.units.filter((q) => q !== m)
            p.outside = true
          },
          110,
        )
    }
    if (!p.bad && h.open && p.at === 'entrance_hall' && s.steps)
      option(
        'escape',
        p.outside ? '重新入屋' : '逃到屋外',
        () => {
          s.steps--
          p.outside = !p.outside
        },
        p.outside ? (h.rescued < N - 1 ? 95 : 0) : h.rescued === N - 1 ? 99 : 0,
      )
  }
  if (n === 49 && !s.attack) {
    if (!p.bad) {
      for (const m of ms.filter((m) => m.kind === '星界灵体'))
        for (const k of ['knowledge', 'sanity'])
          option('mind', '攻击星界灵体 · ' + stats[k], () => {
            s.attack = true
            if (check(s, p, k) > roll(s, m[k], '灵体防御') && ++h.progress >= N)
              victory(s, false, '灵魂回到了各自的身体')
          })
    } else
      for (const q of heroes(s).filter((q) => q.body === p.at))
        option('souls', '攻击 ' + q.seat + ' 号肉身', () => {
          s.attack = true
          hit(s, q, 2, true)
        })
  }
}
