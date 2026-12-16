import { K, R, stats, compass, name, value } from '../catalog/public.js'

import { room, links, exits, discover, place, distances, canSee } from './map.js'
import {
  living,
  here,
  hit,
  hurt,
  ask,
  adjust,
  has,
  used,
  log,
  check,
  roll,
  lose,
  finish,
  invisible,
  restore,
} from './core.js'
import { lift, cards, effects, enter, collapse, rescue } from './cards.js'
import {
  beginHaunt,
  reveal,
  chart,
  newTurn,
  endHauntTurn,
  startMonster,
  objectives,
  outcome,
  onNew,
} from './haunts.js'
import { table } from './table.js'
export function begin(s, p) {
  s.turnNo = (s.turnNo || 0) + 1
  s.turn = p.seat
  s.phase = s.h ? 'haunt' : 'explore'
  s.steps = p.status.includes('熄灯') ? 1 : value(p, 'speed')
  s.moved = false
  s.attack = false
  s.used = []
  s.victim = null
  s.dance = false
  s.ending = null
  p.hint = ''
  if (p.trap?.tries >= 3) p.trap = null
  log(s, '第 ' + s.round + ' 轮 · ' + p.seat + ' 号行动')
  if (p.status.includes('坟土')) hurt(s, p, 1)
  if (here(s, p).some((q) => q.music && has(q, 'music_box')) && check(s, p, 'sanity') < 4) s.steps = 0
  newTurn(s, p)
}
export function next(s) {
  if (s.result) return
  const h = s.h
  for (let pass = 0; pass < s.order.length * 3; pass++) {
    const i = (s.order.indexOf(s.turn) + 1) % s.order.length
    s.turn = s.order[i]
    if (s.turn === s.first) s.round++
    const q = s.people[s.turn]
    if (q.transform && --q.transform === 0) {
      q.alien = true
      q.dead = false
      restore(q)
    }
    if (!q.dead && !q.out) {
      begin(s, q)
      return
    }
    if ((h?.n === 22 && q.bad) || ([34, 43].includes(h?.n) && h.revealer === q.seat)) {
      s.ending = 'next'
      endHauntTurn(s, q)
      if (s.queue.length) return
    }
    if (h?.n === 1 && q.bad && startMonster(s, q)) return
  }
  finish(s, [], '没有可行动的探索者')
}
export function startHaunt(s) {
  const h = s.h
  beginHaunt(s)
  s.turn = h.anchor
  if (h.extra) begin(s, s.people[h.anchor])
  else next(s)
}
function end(s, p) {
  effects(s, p)
  s.ending = 'conclude'
  if (!s.moved && p.at === 'mystic_elevator' && !used(s, 'lift')) lift(s, p, room(s, p.at))
  if (s.h) endHauntTurn(s, p)
}
export function drain(s) {
  if (s.result) return
  for (let n = 0; n < 50; n++) {
    while (s.queue.length && s.people[s.queue[0].seat].dead && !['sink', 'abyss'].includes(s.queue[0].type))
      s.queue.shift()
    if (s.queue.length) return
    outcome(s)
    if (s.result || ['draft', 'brief', 'monster'].includes(s.phase)) return
    const p = s.people[s.turn],
      stage = s.ending
    s.ending = null
    if (stage === 'conclude') {
      if (s.pendingOmen) {
        const { card, room: id, seat } = s.pendingOmen
        s.pendingOmen = null
        const v = roll(s, 6, '作祟检定 · 阈值 ' + s.omens)
        if (v < s.omens) {
          reveal(s, chart[id][card], seat)
          return
        }
        log(s, '暂时安全，探索继续')
      }
      if (s.h && startMonster(s, p)) return
      next(s)
    } else if (stage === 'next' || p.dead) next(s)
    else return
  }
  throw Error('turn guard')
}
function strike(s, p, q, k, weapon, remote = false) {
  s.attack = true
  if (weapon) s.used.push(weapon)
  if (!q) {
    log(s, '攻击落空')
    return
  }
  if (invisible(s, p) && !weapon) {
    s.victim = q.seat
    hit(s, q, Math.ceil((s.order.length - 1) / 2))
    return
  }
  if (weapon === 'blood_dagger') adjust(s, p, 'speed', -1)
  if (weapon === 'sacrificial_dagger') {
    const v = check(s, p, 'knowledge')
    if (v < 3) {
      hit(s, p, 2)
      return
    }
    if (v < 6) ask(s, p, 'trait', '献祭代价', { keys: ['knowledge', 'sanity'], by: -1 })
  }
  if (p.dead) return
  const bonus = { axe: 1, spear: 2, blood_dagger: 3, sacrificial_dagger: 3, revolver: 1 }[weapon] || 0
  const attack = roll(s, Math.min(8, value(p, k) + bonus), p.seat + ' 号 · ' + stats[k] + '攻击')
  const defense = roll(s, value(q, k), q.seat + ' 号 · 防御')
  const d = attack - defense
  if (!d || (d < 0 && remote)) return
  const [winner, loser] = d > 0 ? [p, q] : [q, p]
  if (
    d >= 2 &&
    !remote &&
    (k === 'might' || s.h.n === 9 || s.h.n === 50) &&
    loser.bag.some((i) => K[i].transfer.steal)
  )
    ask(s, winner, 'steal', '造成伤害或夺取物品', { from: loser.seat, n: d, mental: k === 'sanity' })
  else hurt(s, loser, Math.abs(d), k === 'sanity', '战斗')
}
function combat(s, p, add) {
  if (s.attack || !s.h) return
  const h = s.h
  if (h.n === 41 && !p.bad) {
    const q = s.people[h.traitor]
    add('盲击本房间', () => strike(s, p, p.at === q.at ? q : null, 'might'), '战斗', { rank: 40 })
    if (has(p, 'revolver'))
      for (const t of s.board)
        if (canSee(s, p.at, t.id))
          add(
            '瞄准' + name(t.id),
            () => strike(s, p, q.at === t.id ? q : null, 'speed', 'revolver', p.at !== t.id),
            '战斗',
          )
    return
  }
  for (const q of living(s)) {
    if (q === p || invisible(s, q)) continue
    if (!h.hidden && ![50, 31].includes(h.n) && q.bad === p.bad) continue
    const near = q.at === p.at,
      txt = ' · ' + q.seat + ' 号'
    if (near) {
      const key = h.n === 9 && p.bad ? 'speed' : 'might'
      add((invisible(s, p) ? '偷袭' : stats[key] + '攻击') + txt, () => strike(s, p, q, key), '战斗', {
        rank: 78,
      })
      if (key === 'might')
        for (const w of ['axe', 'spear', 'blood_dagger', 'sacrificial_dagger', 'ring'])
          if (has(p, w) && !used(s, w) && !(h.n === 41 && w === 'ring'))
            add(name(w) + txt, () => strike(s, p, q, w === 'ring' ? 'sanity' : 'might', w), '战斗', {
              rank: 81,
            })
    }
    if (has(p, 'revolver') && !used(s, 'revolver') && canSee(s, p.at, q.at))
      add('左轮手枪' + txt, () => strike(s, p, q, 'speed', 'revolver', !near), '战斗', { rank: 80 })
  }
  if (has(p, 'dynamite') && !used(s, 'dynamite'))
    for (const e of links(s, p.at).filter((x) => x.d >= 0))
      add(
        '投掷 · ' + name(e.to),
        () => {
          s.attack = true
          lose(s, p, 'dynamite')
          for (const q of living(s)) if (q.at === e.to && check(s, q, 'speed') < 5) hurt(s, q, 4)
        },
        '战斗',
      )
}
const costs = {
  attic: ['speed', 3, 'might'],
  graveyard: ['sanity', 4, 'knowledge'],
  junk_room: ['might', 3, 'speed'],
  pentagram_chamber: ['knowledge', 4, 'sanity'],
}
function leave(s, p, t, d, cost) {
  const r = R[t.id].rules_raw.find((x) => x.timing === 'cross_barrier')
  if (r && p.entry >= 0 && p.entry !== d && !used(s, 'cross' + t.id)) {
    s.used.push('cross' + t.id)
    if (check(s, p, r.roll.trait) < r.outcomes[0].min) {
      s.steps = 0
      return false
    }
  }
  const exit = costs[t.id]
  if (
    exit &&
    !(has(p, 'medallion') && ['graveyard', 'pentagram_chamber'].includes(t.id)) &&
    check(s, p, exit[0]) < exit[1]
  ) {
    adjust(s, p, exit[2], -1)
    if (exit[2] === 'speed') s.steps = Math.min(s.steps, value(p, 'speed'))
  }
  if (p.dead) return false
  s.steps = Math.max(0, s.steps - cost)
  s.moved = true
  return true
}
export function walk(s, p, add) {
  const t = room(s, p.at)
  const cost =
    1 +
    (!s.h || s.h.hidden || s.h.n === 41
      ? 0
      : here(s, p).filter((q) => q.bad !== p.bad).length +
        Number(s.h.mummy?.at === p.at && !s.h.mummy.stun && !p.bad))
  const dance = s.dance ? distances(s, 'ballroom') : {}
  const forced = s.dance && dance[t.id] > 0
  const canPay = s.steps >= cost || (s.steps > 0 && !s.moved)
  if (canPay) {
    for (const e of links(s, t.id)) {
      if (forced && !(dance[e.to] < dance[t.id])) continue
      add(
        '前往' + name(e.to),
        () => {
          if (leave(s, p, t, e.d, cost)) enter(s, p, room(s, e.to), false, e.d)
        },
        '移动',
        { to: e.to, rank: 20 },
      )
    }
    if (!forced)
      for (const d of exits(s, t)) {
        const discovery = discover(s, t, d)
        if (!discovery) continue
        add(
          '向' + compass[d] + '探索',
          () => {
            if (!leave(s, p, t, d, cost)) return
            const { id, options } = discovery
            const i = s.decks.room.indexOf(id)
            s.decks.room.push(...s.decks.room.splice(0, i))
            ask(s, p, 'place', '摆放' + name(id), { options, d })
          },
          '探索',
          { d, rank: 59 },
        )
      }
    if (t.id === 'gallery' && room(s, 'ballroom') && !room(s, 'ballroom').gone)
      add(
        '跳入舞厅',
        () => {
          s.steps--
          enter(s, p, room(s, 'ballroom'), false)
          hit(s, p, 1)
        },
        '移动',
        { to: 'ballroom' },
      )
    if (t.id === 'collapsed_room')
      add(
        '跳向地下室',
        () => {
          s.steps--
          collapse(s, p)
        },
        '移动',
      )
  }
  return forced && canPay
}
export function placement(s, p, b, add) {
  b.options.forEach((u) =>
    add(
      '放置 · ' + u.rot * 90 + '°',
      () => {
        s.queue.shift()
        place(s, u)
        enter(s, p, u, true, b.d)
        onNew(s, u)
      },
      '选择',
      { tile: u, rank: s.bots.includes(p.seat) ? exits({ ...s, board: [...s.board, u] }, u).length : 0 },
    ),
  )
}
export function normal(s, p, add) {
  if (p.trap) {
    if (!used(s, 'help'))
      add(
        '尝试脱困 · 力量 4+',
        () => {
          s.used.push('help')
          rescue(s, p, p)
        },
        '行动',
        { rank: 100 },
      )
    add('结束回合', () => end(s, p), '回合', { rank: 10 })
    return
  }
  const forced = walk(s, p, add)
  combat(s, p, add)
  cards(s, p, add)
  if (s.h) {
    objectives(s, p, add)
    table(s, p, add)
  }
  if (
    !forced ||
    !s.steps ||
    !links(s, p.at).some((e) => distances(s, 'ballroom')[e.to] < distances(s, 'ballroom')[p.at])
  )
    add(s.pendingOmen ? '结束回合 · 作祟检定' : '结束回合', () => end(s, p), '回合', { rank: 11 })
}
