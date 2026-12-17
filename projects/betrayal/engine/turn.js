import { fightCreature } from './creatures.js'
import { K, R, stats, compass, name, value, doors } from '../catalog/public.js'

import { room, links, nextTo, exits, discover, place, distances, canSee } from './map.js'
import {
  living,
  die,
  here,
  separated,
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
import { checkMusic, lift, cards, effects, enter, collapse, rescue } from './cards.js'
import {
  beginHaunt,
  reveal,
  chart,
  newTurn,
  endHauntTurn,
  startMonster,
  objectives,
  outcome,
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
  if (p.outside) s.steps = 1
  if (p.status.includes('坟土')) hurt(s, p, 1)
  s.musicStop = false
  checkMusic(s, p)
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
    if (
      ([16, 18, 20, 22, 23, 25, 27, 30, 36, 37, 39, 40, 44].includes(h?.n) && q.bad) ||
      ([34, 43].includes(h?.n) && h.revealer === q.seat)
    ) {
      s.ending = 'next'
      endHauntTurn(s, q)
      if (!s.queue.length) outcome(s)
      if (s.queue.length || s.result) return
    }
    if (h && (q.bad || h.n === 12) && startMonster(s, q)) return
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
  if (!p.wolf && !s.moved && p.at === 'mystic_elevator' && !used(s, 'lift')) lift(s, p, room(s, p.at))
  if (s.h) endHauntTurn(s, p)
}
export function drain(s) {
  if (s.result) return
  let musicSkips = 0
  for (let n = 0; n < 50; n++) {
    while (
      s.queue.length &&
      s.people[s.queue[0].seat].dead &&
      !['sink', 'abyss', 'ambush', 'reroll', 'crumble', 'flame', 'mummyHit'].includes(s.queue[0].type)
    )
      s.queue.shift()
    if (s.queue.length) return
    outcome(s)
    if (s.queue.length) return
    if (s.result || ['draft', 'brief', 'monster'].includes(s.phase)) return
    const p = s.people[s.turn],
      stage = s.ending
    s.ending = null
    if (stage === 'conclude') {
      if (s.pendingOmen) {
        const { card, room: id, seat } = s.pendingOmen
        s.pendingOmen = null
        const v = roll(s, 6, '作祟检定 · 阈值 ' + s.omens, 0, p)
        if (v < s.omens) {
          reveal(s, chart[id][card], seat)
          return
        }
        log(s, '暂时安全，探索继续')
      }
      if (s.h && startMonster(s, p)) return
      next(s)
    } else if (stage === 'next' || p.dead) next(s)
    else if (s.musicStop) {
      // A whole table with low sanity may fail forever. Yield only an end-turn action.
      if (++musicSkips > s.order.length) return
      s.musicStop = false
      end(s, p)
    } else return
  }
  throw Error('turn guard')
}
function strike(s, p, q, k, weapon, remote = false) {
  s.attack = true
  if (weapon) s.used.push(weapon)
  if (!q || separated(p, q)) {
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
  const attack = roll(
    s,
    s.h.n === 18 && p.bad && k === 'might' ? 5 + s.h.absorbed : Math.min(8, value(p, k) + bonus),
    p.seat + ' 号 · ' + stats[k] + '攻击',
    0,
    p,
  )
  const defense = roll(
    s,
    s.h.n === 18 && q.bad && k === 'might' ? 5 + s.h.absorbed : value(q, k),
    q.seat + ' 号 · 防御',
    0,
    q,
  )
  const d = attack - defense
  if (!d || (d < 0 && remote)) return
  if (d > 0 && s.h.n === 42 && weapon) q.sacrificeTurn = s.turnNo
  if (d > 0 && s.h.n === 30 && q.bad && weapon === 'spear') {
    die(s, q)
    return
  }
  if (d >= 2 && s.h.n === 7 && p.bad && q.spray) {
    p.spray = true
    q.spray = false
    return
  }
  if (s.h.n === 5 && d > 0 && weapon === 'revolver' && p.silver && q.wolf) {
    die(s, q)
    return
  }
  if (s.h.n === 5 && d > 0 && p.wolf && d > Number(has(q, 'armor'))) {
    q.cursed = true
    q.wolfBite = p.seat
  }
  const [winner, loser] = d > 0 ? [p, q] : [q, p]
  if (
    d >= 2 &&
    !remote &&
    (k === 'might' || s.h.n === 9 || s.h.n === 50) &&
    (loser.bag.some((i) => K[i].transfer.steal) || (s.h.n === 50 && loser.clues.length))
  )
    ask(s, winner, 'steal', '造成伤害或夺取物品', { from: loser.seat, n: d, mental: k === 'sanity' })
  else hurt(s, loser, Math.abs(d), k === 'sanity', '战斗', winner.seat)
}
function combat(s, p, add) {
  if (s.attack || !s.h) return
  const h = s.h
  if ((h.n === 2 && !h.summoned) || p.frog || p.slime || h.n === 49 || p.outside) return
  fightCreature(s, p, add)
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
    if (
      q.frog ||
      q.slime ||
      q.outside ||
      (h.n === 42 && q.bad) ||
      (h.n === 4 && q.seat === h.revealer && !h.eggs) ||
      (h.n === 26 && q.at === 'pentagram_chamber')
    )
      continue
    if (q === p || separated(p, q) || invisible(s, q) || (p.bad && h.n === 37 && q.at === h.chess)) continue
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
    if (!(p.bad && h.n === 45) && has(p, 'revolver') && !used(s, 'revolver') && canSee(s, p.at, q.at))
      add('左轮手枪' + txt, () => strike(s, p, q, 'speed', 'revolver', !near), '战斗', { rank: 80 })
  }
  if (has(p, 'dynamite') && !used(s, 'dynamite'))
    for (const e of p.bad && h.n === 45
      ? [{ to: p.at }]
      : links(s, p.at).filter((x) => x.d >= 0 && !(h.n === 37 && p.bad && x.to === h.chess)))
      add(
        '投掷 · ' + name(e.to),
        () => {
          s.attack = true
          lose(s, p, 'dynamite')
          for (const q of living(s))
            if (!(p.bad && h.n === 45 && q === p) && q.at === e.to && check(s, q, 'speed') < 5)
              hurt(s, q, 4, false, '战斗', p.seat)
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
function cross(s, p, t, d, rule) {
  if (used(s, 'cross' + t.id)) return false
  s.used.push('cross' + t.id)
  if (check(s, p, rule.roll.trait) < rule.outcomes[0].min) {
    s.steps = 0
    return false
  }
  p.entry = d
  return true
}
function leave(s, p, t, d, cost) {
  const r = R[t.id].rules_raw.find((x) => x.timing === 'cross_barrier')
  if (r && p.entry >= 0 && d >= 0 && p.entry !== d && !cross(s, p, t, d, r)) return false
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
  if ((s.h?.n === 45 && p.bad) || p.grab || p.outside || (p.plane && p.seat !== s.h.pilot)) return false
  const t = room(s, p.at)
  const cost =
    1 +
    Number(t.marks.includes('蛇躯')) +
    Number(!!(p.boat || p.corpse || p.offering || s.h?.n === 35)) +
    (!s.h || s.h.hidden || s.h.n === 41
      ? 0
      : here(s, p).filter((q) => q !== p && (s.h.n === 31 || q.bad !== p.bad)).length +
        s.h.units.filter(
          (m) =>
            m.kind && m.at === p.at && !m.stun && !m.stationary && !['火蝠', '蝙蝠'].includes(m.kind) && !p.bad,
        ).length +
        Number(s.h.mummy?.at === p.at && !s.h.mummy.stun && !p.bad))
  const dance = s.dance ? distances(s, 'ballroom') : {}
  const forced = s.dance && dance[t.id] > 0
  const canPay = s.steps >= cost || (s.steps > 0 && !s.moved)
  if (canPay) {
    const spirit = s.h?.n === 49 && !p.bad
    const options = links(s, t.id)
    const barrier = R[t.id].rules_raw.find((r) => r.timing === 'cross_barrier')
    if (!spirit && barrier && p.entry >= 0 && !used(s, 'cross' + t.id)) {
      const side = doors(t).find((d) => d !== p.entry)
      const opponent = living(s).some((q) => separated(p, q) && !invisible(s, q) && p.bad !== q.bad)
      add('跨越障碍 · ' + stats[barrier.roll.trait] + ' ' + barrier.outcomes[0].min + '+',
        () => cross(s, p, t, side, barrier), '移动', { rank: opponent && !s.h?.hidden ? 76 : 0 })
    }
    if (spirit) {
      for (const d of [0, 1, 2, 3]) {
        const other = nextTo(s, t, d)
        if (other && !other.gone && !options.some((e) => e.to === other.id)) options.push({ to: other.id, d })
      }
      for (const pair of [
        ['coal_chute', 'basement_landing'],
        ['gallery', 'ballroom'],
        ['collapsed_room', s.below],
      ])
        if (pair.includes(t.id)) {
          const to = pair.find((i) => i !== t.id)
          if (room(s, to) && !options.some((e) => e.to === to)) options.push({ to, d: -1 })
        }
    }
    for (const e of options) {
      if (barrier && used(s, 'cross' + t.id) && e.d >= 0 && e.d !== p.entry) continue
      if (
        (s.h?.n === 37 && p.bad && e.to === s.h.chess) ||
        (s.h?.n === 26 && !p.bad && e.to === 'pentagram_chamber')
      )
        continue
      if (forced && !(dance[e.to] < dance[t.id])) continue
      add(
        '前往' + name(e.to),
        () => {
          if (spirit || p.plane) {
            p.at = e.to
            s.moved = true
            s.steps = Math.max(0, s.steps - (spirit ? 1 : 2))
            return
          }
          if (s.h?.n === 35 && e.d < 0 && check(s, p, 'might') < 3) return end(s, p)
          if (
            s.h?.n === 30 &&
            p.bad &&
            (e.to === 'chapel' || living(s).some((q) => q.at === e.to && !q.bad && has(q, 'holy_symbol'))) &&
            check(s, p, 'sanity') < 6
          ) {
            s.steps = Math.max(0, s.steps - 1)
            return
          }
          if (leave(s, p, t, e.d, cost)) enter(s, p, room(s, e.to), false, e.d)
        },
        '移动',
        { to: e.to, rank: 20 },
      )
    }
    if (!forced && !p.frog && !p.slime && !p.plane && !(s.h?.n === 49 && !p.bad))
      for (const d of exits(s, t)) {
        if (barrier && used(s, 'cross' + t.id) && d !== p.entry) continue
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
          {
            d,
            rank: barrier && p.entry >= 0 && d !== p.entry &&
              value(p, barrier.roll.trait) * 2 < barrier.outcomes[0].min ? 0 : 59,
          },
        )
      }
    if (!spirit && t.id === 'gallery' && room(s, 'ballroom') && !room(s, 'ballroom').gone)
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
  }
  if (
    t.id === 'collapsed_room' &&
    s.h?.n !== 31 &&
    !(s.h?.n === 49 && !p.bad) &&
    !forced &&
    !used(s, 'avoided') &&
    !used(s, 'drewCard') &&
    !used(s, 'jumped') &&
    !room(s, s.below)?.gone
  )
    add('跳向地下室', () => {
      s.used.push('jumped')
      collapse(s, p)
    }, '移动', { to: s.below || 'basement_landing' })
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
      },
      '选择',
      { tile: u, rank: s.bots.includes(p.seat) ? exits({ ...s, board: [...s.board, u] }, u).length : 0 },
    ),
  )
}
export function normal(s, p, add) {
  if (s.musicStop) {
    add('音乐盒 · 结束回合', () => end(s, p), '回合')
    return
  }
  if (p.plane && s.h.pilot !== p.seat) {
    add('结束回合', () => end(s, p), '回合')
    return
  }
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
  if (s.h?.duel === p.seat && !s.attack && s.h.units.some((m) => m.kind === '幻影' && m.at === p.at)) {
    fightCreature(s, p, add)
    return
  }
  if (p.carried || p.controlled) {
    add('结束回合', () => end(s, p), '回合')
    return
  }
  const forced = walk(s, p, add)
  if (p.frog) {
    add('结束回合', () => end(s, p), '回合')
    return
  }
  combat(s, p, add)
  if (!p.wolf && !p.slime && !p.grab && !p.outside) cards(s, p, add)
  if (s.h) {
    if (!p.grab && !p.slime) objectives(s, p, add, () => end(s, p))
    table(s, p, add)
  }
  if (
    !forced ||
    !s.steps ||
    !links(s, p.at).some((e) => distances(s, 'ballroom')[e.to] < distances(s, 'ballroom')[p.at])
  )
    add(s.pendingOmen ? '结束回合 · 作祟检定' : '结束回合', () => end(s, p), '回合', { rank: 11 })
}
