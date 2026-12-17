import { clue } from './treasure.js'
import { putKey } from './collars.js'
import { dog, bell, itemChoice } from './items.js'
import { C, R, K, stats, name, value, labels } from '../catalog/public.js'
import { room, links, bring, distances, locations, place } from './map.js'
import {
  choice,
  shuffle,
  log,
  ask,
  traits,
  check,
  roll,
  all,
  living,
  here,
  adjust,
  cardStep,
  hurt,
  hit,
  gain,
  lose,
  has,
  take,
  addStatus,
  mark,
  erase,
  arrive,
  restore,
  used,
  invisible,
} from './core.js'
const events = Object.values(K).filter((c) => c.type === 'event')
const moveTo = (s, p, id) => {
  const t = room(s, id)
  if (t && !t.gone) arrive(s, p, t)
}
function fall(s, floor) {
  const id = s.decks.room.find((i) => R[i].allowed_floors.includes(floor) && locations(s, i, floor).length)
  return id ? bring(s, id, floor) : null
}
function assault(s, p) {
  const diff = roll(s, 4, '突袭') - roll(s, value(p, 'might'), '力量防御', 0, p)
  if (diff > 0) hurt(s, p, diff)
  return diff > 0
}
export function draw(s, p, type, id) {
  const h = s.h
  if (p.frog || p.slime || (p.wolf && type !== 'event')) return
  if (s.turn === p.seat && s.decks[type].length) {
    s.steps = 0
    s.used.push('drewCard')
  }
  if (
    h?.n === 4 &&
    !p.bad &&
    type === 'item' &&
    !id &&
    s.decks.item.includes('medical_kit') &&
    !s.queue.some((b) => b.type === 'medkit')
  )
    return ask(s, p, 'medkit', '可改为寻找医疗包')
  if (type === 'omen' && h?.n === 1) {
    if (!p.bad && s.decks.omen.includes('book')) id = 'book'
    if (p.bad && ['ring', 'holy_symbol'].every((k) => s.decks.omen.includes(k))) id = 'ring'
  }
  const card = take(s, p, type, id)
  if (!card) return
  if (type === 'omen') {
    s.omens++
    if (!s.h) s.pendingOmen = { room: p.at, card, seat: p.seat }
    if (card === 'bite') assault(s, p)
  }
  if (type === 'event')
    event(
      s,
      p,
      events.findIndex((c) => c.id === card),
    )
}
function chooseTrait(s, p, by, keys = traits) {
  ask(s, p, 'trait', '选择调整的属性', { by, keys })
}
function event(s, p, n) {
  const t = room(s, p.at),
    a = living(s),
    test = (k, mod) => check(s, p, k, mod, true),
    plus = (k, by = 1) => adjust(s, p, k, by)
  const ordered = [...a.slice(a.indexOf(p)), ...a.slice(0, a.indexOf(p))]
  const target = n === 16 && ordered.find((q) => q.bag.some((i) => K[i].type === 'item'))
  let v, q
  switch (n) {
    case 0:
      mark(t, '祝福')
      break
    case 1:
      v = test('speed')
      if (v >= 5) plus('speed')
      else {
        hit(s, p, 1, true)
        if (v < 2) hit(s, p, 1)
      }
      break
    case 2:
      v = test('sanity')
      if (v >= 2) plus('sanity', v >= 4 ? 1 : -1)
      else {
        const distancesFrom = distances(s, p.at)
        const targets = a
          .filter((q) => p !== q && distancesFrom[q.at] <= 1 && !invisible(s, q))
          .sort((x, y) => value(x, 'might') - value(y, 'might'))
        if (targets.length) {
          q = targets[0]
          const d = roll(s, value(p, 'might'), '幻象攻击', 0, p) - roll(s, value(q, 'might'), '防御', 0, q)
          hurt(s, d < 0 ? p : q, Math.abs(d))
        }
      }
      break
    case 3:
      v = test('sanity')
      if (v >= 4) plus('sanity')
      else if (v >= 2) moveTo(s, p, 'entrance_hall')
      else {
        hit(s, p, 1)
        hit(s, p, 1, true)
      }
      break
    case 4:
      mark(t, '壁橱')
      break
    case 5:
      v = test('sanity')
      plus('sanity', v >= 5 ? 1 : v ? -1 : -2)
      break
    case 6:
      q = a.find((q) => has(q, 'spear'))
      if (assault(s, p) && q && q !== p) adjust(s, q, 'might', 2)
      break
    case 7:
    case 42: {
      const k = n === 7 ? 'speed' : 'might'
      v = test(k)
      if (v >= (n === 7 ? 3 : 4)) plus(k)
      else {
        p.trap = { name: n === 7 ? '掩埋' : '蛛网', tries: 0 }
        if (n === 7) hit(s, p, v ? 1 : 2)
      }
      break
    }
    case 8:
      if (roll(s, 6, '不安的声响', 0, p) >= s.omens) plus('sanity')
      else hit(s, p, 1, true)
      break
    case 9:
      mark(t, '滴水')
      break
    case 10:
      v = roll(s, t.id === 'chapel' ? 2 : 1, '脚步声', 0, p)
      if (v >= 3) {
        const distancesFrom = distances(s, p.at)
        const nearest = a
          .filter((q) => p !== q && !invisible(s, q))
          .sort((x, y) => (distancesFrom[x.at] ?? 99) - (distancesFrom[y.at] ?? 99))[0]
        plus('might')
        if (nearest) adjust(s, nearest, v === 4 ? 'might' : 'sanity', v === 4 ? 1 : -1)
      } else if (v) plus(v === 2 ? 'sanity' : 'speed', -1)
      else a.forEach((q) => chooseTrait(s, q, -1))
      break
    case 11:
      v = test('sanity')
      plus('sanity', v >= 4 ? 1 : -1)
      if (v < 2) {
        plus('might', -1)
        const ids = ['graveyard', 'crypt'].filter((id) => room(s, id) && !room(s, id).gone)
        if (ids.length) ask(s, p, 'go', '前往葬礼', { ids })
      }
      break
    case 12:
      if (test('might') >= 4) plus('might')
      else addStatus(p, '坟土')
      break
    case 13:
      if (test('knowledge', p.at === 'gardens' ? -2 : 0) >= 4) draw(s, p, 'item')
      else assault(s, p)
      break
    case 14:
      v = 0
      for (const k of traits)
        if (test(k) < 2) {
          plus(k, -1)
          v++
        }
      if (!v) chooseTrait(s, p, 1)
      break
    case 15:
    case 22:
    case 32:
    case 31:
    case 38:
      for (const q of a) {
        const r = room(s, q.at)
        if ([22, 32].includes(n) && r.floor !== 'basement') continue
        if (
          [31, 38].includes(n) &&
          !(R[q.at].has_windows || ['gardens', 'graveyard', 'tower', 'balcony', 'patio'].includes(q.at))
        )
          continue
        v = check(s, q, n === 31 ? 'might' : 'sanity', 0, q === p)
        if (n === 31) {
          if (v < 5) hit(s, q, 1, v > 0 && v < 3)
          if (!v && q.bag.some((i) => K[i].transfer.drop)) ask(s, q, 'wind', '选择被吹往大厅的物品')
        } else if (n === 38) {
          if (v < 3) {
            const u = bring(s, 'patio')
            if (u && !u.gone) arrive(s, q, u)
            hit(s, q, 1)
          }
        } else if (v < 4)
          hit(s, q, n === 22 ? 1 + (R[q.at].symbol === 'event' ? (v ? 1 : 2) : 0) : v ? 1 : 2, true)
      }
      break
    case 16:
      if (target) ask(s, target, 'mirror', '选择放回牌堆的物品')
      break
    case 17:
      draw(s, p, 'item')
      break
    case 18:
      ask(s, p, 'fate', '查看牌序或保留一次掷骰')
      break
    case 19:
      q = a.find((x) => has(x, 'puzzle_box'))
      if (q) {
        lose(s, q, 'puzzle_box')
        draw(s, q, 'item')
        plus('sanity')
      } else hit(s, p, 1, true)
      break
    case 20:
      if (!has(p, 'candle')) addStatus(p, '熄灯')
      break
    case 21:
      mark(t, '保险箱')
      break
    case 23:
      q = ordered.find((x) => room(s, x.at).floor !== 'basement')
      if (q) {
        mark(room(s, q.at), '滑道')
        slide(s, q)
      }
      break
    case 24:
      if (test('knowledge') >= 5) plus('knowledge')
      break
    case 25:
      v = roll(s, 2, '电话', 0, p)
      if (v > 2) plus(v === 4 ? 'sanity' : 'knowledge')
      else hit(s, p, v ? 1 : 2, !!v)
      break
    case 26:
    case 35:
    case 37:
      ask(s, p, 'test', events[n].name_zh + ' · 选择检定', { event: n })
      break
    case 27: {
      const other = fall(s, t.floor)
      if (other) {
        s.switches.push([p.at, other.id])
        mark(t, '旋转墙')
        mark(other, '旋转墙')
        enter(s, p, other, true)
      }
      break
    }
    case 28:
      v = test('sanity')
      if (v >= 5) plus('sanity')
      else if (!v) traits.forEach((k) => plus(k, -1))
      else {
        plus('might', -1)
        if (v === 1) plus('speed', -1)
      }
      break
    case 29:
    case 30: {
      v = n === 29 ? roll(s, 3, '通道出口', 0, p) : 0
      const ids = s.board
        .filter(
          (r) =>
            !r.gone &&
            r !== t &&
            (n === 30
              ? r.floor !== t.floor
              : v === 6 || r.floor === ['basement', 'ground', 'upper'][Math.floor(v / 2)]),
        )
        .map((r) => r.id)
      if (ids.length) ask(s, p, 'tunnel', '指定通道另一端', { ids, event: n })
      break
    }
    case 33:
      mark(t, '骸骨')
      hit(s, p, 1, true)
      break
    case 34:
      mark(t, '烟雾')
      break
    case 36:
      v = test('speed')
      plus(v >= 4 ? 'speed' : 'might', v >= 4 ? 1 : -1)
      if (!v) plus('speed', -1)
      break
    case 39:
      if (test('knowledge') >= 5) plus('knowledge')
      else {
        v = roll(s, 3, '迷失者', 0, p)
        const discovered = v < 4 && fall(s, v >= 2 ? 'upper' : 'basement')
        if (discovered) enter(s, p, discovered, true)
        else moveTo(s, p, v >= 4 && v < 6 ? 'upper_landing' : 'entrance_hall')
      }
      break
    case 40:
      if (test('knowledge') >= 4) draw(s, p, 'item')
      break
    case 41: {
      for (const id of s.decks.room) {
        const x = locations(s, id)[0]
        if (x) {
          place(s, x)
          enter(s, p, x, true)
          break
        }
      }
      break
    }
    case 43:
      if (!R[t.id].is_starting_room) relocate(s, p, t, t.floor)
      break
    case 44:
      q = choice(p.bag.filter((i) => K[i].type === 'item'))
      if (q) lose(s, p, q)
      break
  }
}
function slide(s, p) {
  if (check(s, p, 'might') >= 5) {
    const ids = s.board
      .filter(
        (r) => !r.gone && (r.floor === 'basement' || (r.floor === 'ground' && room(s, p.at).floor === 'upper')),
      )
      .map((r) => r.id)
    if (ids.length) ask(s, p, 'go', '选择滑道出口', { ids })
  } else {
    const discovered = fall(s, 'basement')
    if (discovered) enter(s, p, discovered, true)
    else moveTo(s, p, 'basement_landing')
    hit(s, p, 1)
  }
}
export function relocate(s, p, t, floor) {
  if (s.h?.n === 31 && floor === 'basement') return
  const temp = { ...s, board: s.board.filter((r) => r !== t) }
  const options = locations(temp, t.id, floor)
  if (!options.length) {
    log(s, '无可用出口，板块留在原处')
    return
  }
  ask(s, p, 'relocate', '选择' + name(t.id) + '的出口', { id: t.id, options })
}
export function enter(s, p, t, fresh, d = -1) {
  if (fresh && s.h?.n === 50) clue(s, t)
  if (fresh && s.h?.n === 34) putKey(t)
  arrive(s, p, t)
  if (p.dead) return
  p.entry = d < 0 ? -1 : (d + 2) % 4
  if (fresh && s.turn === p.seat && R[t.id].symbol !== 'none') {
    s.steps = 0
    if (
      s.h?.n === 16 &&
      !s.h.bombSite &&
      !p.bad &&
      t.floor === 'basement' &&
      ['omen', 'event'].includes(R[t.id].symbol) &&
      !s.h.units.some((m) => m.kind === '幻影')
    ) {
      s.h.duel = p.seat
      s.attack = false
    } else if (s.h?.n !== 35) draw(s, p, R[t.id].symbol)
  }
  if (p.dead || p.at !== t.id) return
  if (s.h?.n === 31 && ['coal_chute', 'collapsed_room'].includes(t.id)) return
  if (t.id === 'coal_chute') moveTo(s, p, 'basement_landing')
  if (t.id === 'collapsed_room' && fresh) {
    if (check(s, p, 'speed') < 5) collapse(s, p)
    else s.used.push('avoided')
  }
  if (t.id === 'mystic_elevator' && !used(s, 'lift')) lift(s, p, t)
  if (p.at === t.id) checkMusic(s, p)
}
export function musicAt(s, at) {
  return s.musicOpen && (room(s, at)?.drops.includes('music_box') ||
    living(s).some((q) => q.at === at && has(q, 'music_box')))
}
export function checkMusic(s, p) {
  if (p.dead || s.turn !== p.seat || !musicAt(s, p.at) || check(s, p, 'sanity') >= 4) return
  if (has(p, 'music_box')) {
    lose(s, p, 'music_box')
    room(s, p.at).drops.push('music_box')
  }
  s.steps = 0
  s.musicStop = true
  log(s, p.seat + ' 号被音乐吸引，结束回合')
}
export function lift(s, p, t) {
  if (
    p.wolf ||
    p.slime ||
    (s.h?.n === 27 && t.marks.includes('黏液怪')) ||
    s.h?.units.some((m) => m.kind === '藤蔓' && m.at === t.id)
  )
    return
  if (s.h?.n === 45 && s.people[s.h.traitor].at === t.id) return
  s.used.push('lift')
  const v = roll(s, 2, '神秘电梯', 0, p)
  if (!v) for (const q of here(s, p)) hit(s, q, 1)
  relocate(s, p, t, ['basement', 'basement', 'ground', 'upper', null][v])
}
export function collapse(s, p) {
  const discovered = !s.below && fall(s, 'basement')
  const u = discovered || room(s, s.below) || room(s, 'basement_landing')
  if (u && !u.gone) {
    s.below = u.id
    mark(u, '坍塌处下方')
    enter(s, p, u, !!discovered)
    hit(s, p, 1)
  }
}

// The queue contains plain data. Rebuilding all legal options from it also works after reconnect.
export function decide(s, p, b, add) {
  itemChoice(s, p, b, add)
  const option = (label, fn, meta = {}) =>
    add(
      label,
      () => {
        s.queue.shift()
        fn()
      },
      '选择',
      meta,
    )
  const t = room(s, p.at)
  if (b.type === 'dragonFire') {
    const damage = Math.max(0, b.n - Number(has(p, 'armor')))
    option('承受 ' + damage + ' 点身体伤害', () => hurt(s, p, b.n, false, '巨龙喷火'))
    for (const id of p.bag.filter((i) => K[i].type === 'item')) {
      option('弃掉' + name(id) + ' · 减免 2 点', () => {
        lose(s, p, id)
        if (b.n > 2 && !p.dead) s.queue.unshift({ ...b, n: b.n - 2 })
      }, { rank: damage > 0 && id !== 'armor' ? 65 : -1 })
    }
  } else if (b.type === 'hurt') {
    const keys = b.mental ? ['knowledge', 'sanity'] : ['speed', 'might']
    for (let i = 0; i <= b.n; i++) {
      const j = b.n - i
      option(
        stats[keys[0]] + ' −' + i + '　' + stats[keys[1]] + ' −' + j,
        () => {
          const floor = b.safe ? 1 : 0
          adjust(s, p, keys[0], -Math.min(i, p.track[keys[0]] - floor))
          adjust(s, p, keys[1], -Math.min(j, p.track[keys[1]] - floor))
          if (p.dead && !p.bad && s.h?.n === 30 && s.people[b.attacker]?.bad)
            s.people[b.attacker].vampireKill = true
        },
        { rank: Math.min(p.track[keys[0]] - i, p.track[keys[1]] - j) },
      )
    }
    if (b.mental && has(p, 'skull'))
      option('头骨 · 改为身体伤害', () => hurt(s, p, b.n, false, b.safe ? '战斗' : '伤害', b.attacker))
  } else if (b.type === 'trait') {
    for (const k of b.keys)
      option(stats[k] + (b.by > 0 ? ' +' : ' ') + b.by, () => adjust(s, p, k, b.by), {
        rank: b.by > 0 ? -p.track[k] : p.track[k],
      })
  } else if (b.type === 'test') {
    for (const k of b.event === 26 ? traits : b.event === 35 ? ['knowledge'] : ['sanity', 'speed']) {
      option(
        stats[k] + '检定',
        () => {
          const v = check(s, p, k, 0, true)
          if (b.event === 35) {
            if (v >= 4) draw(s, p, 'item')
            else adjust(s, p, 'sanity', -1)
          }
          if (b.event === 37) {
            if (v >= 4) adjust(s, p, k, 1)
            else hit(s, p, v ? 1 : 2)
          }
          if (b.event === 26) {
            if (v >= 4) chooseTrait(s, p, 1)
            else if (p.track[k] > 1) adjust(s, p, k, 1 - p.track[k])
            else ask(s, p, 'floor', '选择降至最低的属性')
          }
        },
        { rank: value(p, k) },
      )
    }
    if (b.event === 35) option('不调查', () => {})
  } else if (b.type === 'floor') {
    for (const k of traits) if (p.track[k] > 1) option(stats[k], () => adjust(s, p, k, 1 - p.track[k]))
  } else if (['mirror', 'wind'].includes(b.type)) {
    for (const id of p.bag)
      if (b.type === 'mirror' ? K[id].type === 'item' : K[id].transfer.drop)
        option(name(id), () => {
          lose(s, p, id)
          if (b.type === 'mirror') {
            s.decks.item.push(id)
            shuffle(s.decks.item)
            adjust(s, p, 'knowledge', 1)
          } else room(s, 'entrance_hall').drops.push(id)
        })
  } else if (b.type === 'relocate') {
    b.options.forEach((u) =>
      option(
        labels[u.floor] + ' (' + u.x + ', ' + u.y + ') · ' + u.rot * 90 + '°',
        () => {
          const r = room(s, b.id)
          Object.assign(r, { x: u.x, y: u.y, floor: u.floor, rot: u.rot })
        },
        { tile: u },
      ),
    )
  } else if (['go', 'tunnel'].includes(b.type)) {
    for (const id of b.ids)
      option(name(id), () => {
        if (b.type === 'go') moveTo(s, p, id)
        else {
          s.tunnels.push([p.at, id])
          for (const r of [t, room(s, id)]) mark(r, b.event === 29 ? '秘密通道' : '秘密楼梯')
          ask(s, p, 'passage', '立即通过？', { id, event: b.event })
        }
      })
  } else if (b.type === 'passage') {
    option('通过', () => {
      moveTo(s, p, b.id)
      if (b.event === 30) draw(s, p, 'event')
    })
    option('留在原地', () => {})
  } else if (b.type === 'fate') {
    for (const [key, pile] of Object.entries(s.decks))
      if (pile.length)
        option('查看' + (labels[key] || '房间') + '堆', () => {
          ask(s, p, 'arrange', '依次选择放回顶部的牌', { key, rest: pile.slice(0, 3), picked: [] })
        })
    option('保留四骰结果', () => {
      p.stored = roll(s, 4, '命中注定', 0, p)
    })
  } else if (b.type === 'arrange') {
    for (const id of b.rest)
      option(name(id), () => {
        b.picked.push(id)
        b.rest = b.rest.filter((i) => i !== id)
        if (b.rest.length) s.queue.unshift(b)
        else s.decks[b.key].splice(0, b.picked.length, ...b.picked)
      })
  } else if (b.type === 'crystal') {
    for (const key of ['event', 'item'])
      for (const id of [...s.decks[key]].sort())
        option(name(id), () => {
          s.decks[key] = [id, ...shuffle(s.decks[key].filter((i) => i !== id))]
        })
  } else if (b.type === 'trade') {
    const q = s.people[b.from]
    option(
      '收下' + name(b.card),
      () => {
        s.used.push('trade')
        lose(s, q, b.card)
        gain(s, p, b.card)
        log(s, p.seat + ' 号收下了' + name(b.card))
      },
      { rank: s.h?.n === 39 && p.seat === s.h.heir && ['ring', 'spear'].includes(b.card) ? 110 : 0 },
    )
    option('婉拒', () => {})
  } else if (b.type === 'heal') {
    for (const k of ['might', 'speed'])
      if (p.track[k] < C[p.hero].traits[k].start_index)
        option(stats[k] + ' +1', () => {
          adjust(s, p, k, 1)
          if (--b.left && ['might', 'speed'].some((k) => p.track[k] < C[p.hero].traits[k].start_index))
            s.queue.unshift(b)
        })
  } else if (b.type === 'push') {
    for (const q of here(s, p))
      if (q !== p && !invisible(s, q))
        for (const edge of links(s, p.at))
          option(q.seat + ' 号 → ' + name(edge.to), () => moveTo(s, q, edge.to))
  } else if (b.type === 'steal') {
    const q = s.people[b.from]
    option('造成 ' + b.n + ' 点伤害', () => hurt(s, q, b.n, b.mental, '战斗', p.seat))
    if (s.h?.n === 50)
      for (const clue of q.clues)
        option(
          '夺取线索 ' + clue,
          () => {
            q.clues.splice(q.clues.indexOf(clue), 1)
            p.clues.push(clue)
          },
          { rank: 85 },
        )
    for (const id of q.bag)
      if (K[id].transfer.steal)
        option('夺取' + name(id), () => {
          lose(s, q, id)
          if (!(s.h?.n === 40 && id === 'spirit_board')) gain(s, p, id)
          if (id === 'blood_dagger') hit(s, q, 2)
        })
  }
}
export function cards(s, p, add) {
  const t = room(s, p.at)
  const use = (key, text, fn, rank = 0) => {
    if (!used(s, key))
      add(
        text,
        () => {
          s.used.push(key)
          fn()
        },
        '物品',
        { rank },
      )
  }
  for (const markId of t.marks) {
    if (markId === '壁橱')
      use(
        markId,
        '打开壁橱',
        () => {
          const v = roll(s, 2, markId, 0, p)
          if (v <= 1) erase(t, markId)
          draw(s, p, v === 4 ? 'item' : 'event')
        },
        48,
      )
    if (markId === '保险箱')
      use(
        markId,
        '破解保险箱',
        () => {
          const v = check(s, p, 'knowledge')
          if (v >= 5) {
            erase(t, markId)
            draw(s, p, 'item')
            draw(s, p, 'item')
          } else hit(s, p, v >= 2 ? 1 : 2)
        },
        45,
      )
    if (markId === '骸骨')
      use(
        markId,
        '搜查骸骨',
        () => {
          if (check(s, p, 'sanity') >= 5) {
            erase(t, markId)
            draw(s, p, 'item')
          } else hit(s, p, 1, true)
        },
        40,
      )
    if (markId === '滑道') use(markId, '进入滑道', () => slide(s, p))
    if (markId === '旋转墙')
      use(markId, '寻找开关', () => {
        if (check(s, p, 'knowledge') >= 3)
          moveTo(
            s,
            p,
            s.switches.find((a) => a.includes(p.at))?.find((i) => i !== p.at),
          )
      })
  }
  if (t.id === 'vault' && !s.vault)
    use(
      'vault',
      '开启金库',
      () => {
        if (check(s, p, 'knowledge') >= 6) {
          s.vault = true
          draw(s, p, 'item')
          draw(s, p, 'item')
        }
      },
      80,
    )
  for (const id of s.h?.n === 49 && !p.bad ? [] : t.drops)
    if (!used(s, id))
      use(
        id,
        '捡起' + name(id),
        () => {
          t.drops.splice(t.drops.indexOf(id), 1)
          gain(s, p, id)
        },
        65,
      )
  for (const q of here(s, p))
    if (q !== p && !invisible(s, q) && q.trap)
      use('help' + q.seat, '帮助 ' + q.seat + ' 号', () => rescue(s, p, q), 60)
  for (const id of p.bag) {
    const title = name(id),
      activate = (fn, rank = 0, text = title) => use(id, text, fn, rank)
    if (s.h?.n === 49 && !p.bad && K[id].transfer.trade) continue
    if (id === 'spirit_board' && s.h?.n === 40) continue
    if (K[id].transfer.drop && !(s.h?.n === 9 && id === 'holy_symbol' && !p.bad)) {
      use(
        id,
        '放下' + title,
        () => {
          lose(s, p, id)
          t.drops.push(id)
        },
        -50,
      )
      for (const q of here(s, p))
        if (q !== p && !invisible(s, q) && K[id].transfer.trade && !used(s, 'trade'))
          use(
            id,
            '交给 ' + q.seat + ' 号 · ' + title,
            () => ask(s, q, 'trade', '来自 ' + p.seat + ' 号的赠予', { from: p.seat, card: id }),
            s.h?.n === 39 && !p.bad && q.seat === s.h.heir && ['spear', 'ring'].includes(id) ? 107 : -30,
          )
    }
    if (id === 'spirit_board' && !s.moved && s.decks.room.length)
      activate(() => {
        p.hint = '下一块房间 · ' + name(s.decks.room[0])
      }, 15)
    if (id === 'dog' && s.h?.n !== 5) dog(s, p, activate)
    if (id === 'bell' && s.h) activate(() => bell(s, p), 2, '摇响铃铛 · 理智 5+')
    if (id === 'mask')
      activate(
        () => {
          if (check(s, p, 'sanity') >= 4) {
            p.mask = !p.mask
            cardStep(s, p, id, 'knowledge', p.mask ? 2 : -2, !p.mask)
            cardStep(s, p, id, 'sanity', p.mask ? -2 : 2, !p.mask)
          }
        },
        0,
        p.mask ? '摘面具' : '戴面具',
      )
    if (id === 'crystal_ball' && s.h && s.h.n !== 23)
      activate(() => {
        const v = check(s, p, 'knowledge')
        if (v >= 4) ask(s, p, 'crystal', '指定牌堆顶部的卡')
        else adjust(s, p, 'sanity', v ? -1 : -2)
      })
    if (id === 'puzzle_box')
      activate(() => {
        if (check(s, p, 'knowledge') >= 6) {
          lose(s, p, id)
          draw(s, p, 'item')
          draw(s, p, 'item')
        }
      }, 50)
    if (id === 'music_box')
      activate(
        () => {
          s.musicOpen = !s.musicOpen
          checkMusic(s, p)
        },
        0,
        s.musicOpen ? '关闭音乐盒' : '打开音乐盒',
      )
    if (['adrenaline_shot', 'idol'].includes(id) && !p.boost)
      activate(
        () => {
          p.boost = id
        },
        0,
        title + ' · 下次属性检定',
      )
    if (id === 'angel_feather' && p.fixed == null)
      for (let n = 0; n <= 8; n++)
        activate(
          () => {
            lose(s, p, id)
            p.fixed = n
          },
          0,
          '天使羽毛 · 下次检定 ' + n,
        )
    if (['healing_salve', 'medical_kit', 'smelling_salts'].includes(id))
      for (const q of here(s, p))
        if (!invisible(s, q) || q === p) {
          const ks = id === 'smelling_salts' ? ['knowledge'] : ['might', 'speed']
          if (ks.some((k) => q.track[k] < C[q.hero].traits[k].start_index))
            activate(
              () => {
                if (id === 'medical_kit') {
                  const v = check(s, p, 'knowledge')
                  if (v >= 4) ask(s, q, 'heal', '分配治疗', { left: Math.min(3, Math.floor(v / 2) - 1) })
                } else {
                  restore(q, ks)
                  lose(s, p, id)
                }
              },
              70,
              title + ' · ' + q.seat + ' 号',
            )
        }
    if (id === 'pickpockets_gloves')
      for (const q of here(s, p))
        if (q !== p && !invisible(s, q))
          for (const i of q.bag)
            if (K[i].type === 'item')
              activate(
                () => {
                  lose(s, q, i)
                  gain(s, p, i)
                  lose(s, p, id)
                },
                0,
                '手套取走' + name(i),
              )
    if (id === 'bottle' && s.h)
      activate(() => {
        const v = roll(s, 3, title, 0, p)
        lose(s, p, id)
        if (v === 6) ask(s, p, 'go', '选择房间', { ids: s.board.filter((u) => !u.gone).map((u) => u.id) })
        else {
          const effects = [
            [-2, -2, -2, -2],
            [-2, -2, 0, 0],
            [0, 0, -2, -2],
            [-1, 0, 1, 0],
            [0, 0, 2, 2],
            [2, 2, 0, 0],
          ]
          traits.forEach((k, i) => adjust(s, p, k, effects[v][i]))
        }
      })
    if (id === 'dark_dice')
      activate(() => {
        const v = roll(s, 3, title, 0, p)
        if (!v) {
          traits.forEach((k) => (p.track[k] = 1))
          lose(s, p, id)
        }
        if (v === 1) draw(s, p, 'event')
        if (v === 2 || v === 4) chooseTrait(s, p, 1, v === 2 ? traits.slice(2) : traits.slice(0, 2))
        if (v === 3 || v === 6)
          ask(s, p, 'go', '选择目的地', {
            ids:
              v === 3
                ? links(s, p.at).map((x) => x.to)
                : living(s)
                    .filter((q) => !q.bad || (s.h?.hidden && !q.shown))
                    .map((q) => q.at),
          })
        if (v === 5) ask(s, p, 'push', '移动同室探索者')
      })
  }
  if (p.stored != null && p.fixed == null)
    use('stored', '使用命中注定 · ' + p.stored, () => {
      p.fixed = p.stored
      delete p.stored
    })
}
export function rescue(s, p, q) {
  if (check(s, p, 'might') >= 4) {
    q.trap = null
    log(s, q.seat + ' 号脱困')
  } else {
    q.trap.tries++
    if (q.trap.name === '蛛网') s.steps = 0
  }
}
export function effects(s, p) {
  const t = room(s, p.at),
    r = R[t.id]
  for (const rule of r.rules_raw)
    if (rule.timing === 'end_own_turn' && !p.bonus.includes(t.id)) {
      if (has(p, 'medallion') && t.id === 'crypt') continue
      if (rule.trait_steps) {
        for (const [k, v] of Object.entries(rule.trait_steps)) adjust(s, p, k, v)
        p.bonus.push(t.id)
      }
      if (rule.damage && !used(s, 'paid:' + t.id)) hurt(s, p, 1, t.id === 'crypt')
    }
  if (here(s, p).length > 1 || t.id === 'furnace_room') p.status = p.status.filter((k) => k !== '熄灯')
  if (['balcony', 'gardens', 'graveyard', 'gymnasium', 'larder', 'patio', 'tower'].includes(t.id))
    p.status = p.status.filter((k) => k !== '坟土')
}
