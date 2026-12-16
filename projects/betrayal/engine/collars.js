// Chapter 34. The visible timer number and hidden traitor token are separate draws.
import { R, name, stats } from '../catalog/public.js'
import {
  all,
  here,
  living,
  shuffle,
  used,
  has,
  check,
  hit,
  hurt,
  die,
  adjust,
  ask,
  mark,
  erase,
  roll,
  log,
  arrive,
  traits,
} from './core.js'
import { room, opposite } from './map.js'
import { collapse } from './cards.js'
const keyRooms = new Set([
  'attic',
  'catacombs',
  'chasm',
  'collapsed_room',
  'crypt',
  'furnace_room',
  'gallery',
  'junk_room',
  'operating_laboratory',
  'pentagram_chamber',
  'tower',
  'vault',
])
export function setupCollars(s) {
  const numbers = shuffle(s.order.map((_, i) => i + 1))
  for (const p of all(s)) {
    p.collar = true
    p.timer = numbers.pop()
  }
  s.h.round = s.order.length > 4 ? 1 : 0
}
export function putKey(t) {
  if (keyRooms.has(t.id)) mark(t, '钥匙')
}
export function countdown(s, p) {
  if (p.seat !== s.h.revealer) return
  s.h.round++
  for (const q of living(s)) {
    if (!q.collar || q.timer > s.h.round) continue
    if (roll(s, 3, q.seat + ' 号 · 项圈 ' + q.timer) >= s.h.round) continue
    q.collar = false
    if (q.bad) {
      q.shown = true
      log(s, q.seat + ' 号公开了奸徒身份')
    } else die(s, q)
  }
}
function receive(s, p, t) {
  if (p.dead || !t.marks.includes('钥匙')) return
  erase(t, '钥匙')
  p.keys++
  s.steps = 0
  log(s, p.seat + ' 号拿到一把钥匙')
}
const costs = {
  attic: ['speed', 3, 'might'],
  junk_room: ['might', 3, 'speed'],
  pentagram_chamber: ['knowledge', 4, 'sanity'],
}
function fetchKey(s, p, t) {
  const id = t.id
  const cost = costs[id]
  if (cost && check(s, p, cost[0]) < cost[1]) {
    adjust(s, p, cost[2], -1)
    return
  }
  const barrier = R[id].rules_raw.find((k) => k.timing === 'cross_barrier')
  if (barrier) {
    s.used.push('cross' + id)
    if (check(s, p, barrier.roll.trait) < barrier.outcomes[0].min) {
      s.steps = 0
      return
    }
    if (p.entry >= 0) p.entry = opposite(p.entry)
  }
  if (id === 'collapsed_room' && !used(s, 'avoided') && check(s, p, 'speed') < 5) {
    collapse(s, p)
    return
  }
  if (id === 'gallery') {
    arrive(s, p, room(s, 'ballroom'))
    hit(s, p, 1)
  }
  if (id === 'operating_laboratory') {
    const results = traits.map((k) => check(s, p, k))
    hit(s, p, 2)
    if (results.some((v) => v < 3)) return
  }
  if (id === 'crypt' || id === 'furnace_room') {
    if (id !== 'crypt' || !has(p, 'medallion')) hurt(s, p, 1, id === 'crypt')
    s.used.push('paid:' + id)
  }
  if (s.queue.length) ask(s, p, 'takeKey', '房间效果已结算', { id })
  else receive(s, p, t)
}
export function collarDecision(s, p, b, add) {
  if (b.type === 'takeKey')
    add(
      '拿取钥匙',
      () => {
        s.queue.shift()
        receive(s, p, room(s, b.id))
      },
      '选择',
    )
  if (b.type === 'offerKey') {
    add(
      '收下钥匙',
      () => {
        s.queue.shift()
        s.people[b.from].keys--
        p.keys++
        p.lastReceived = s.turnNo
      },
      '选择',
      { rank: 45 },
    )
    add('婉拒', () => s.queue.shift(), '选择')
  }
}
export function collarActions(s, p, add) {
  const t = room(s, p.at)
  if (
    t.marks.includes('钥匙') &&
    !used(s, 'key') &&
    !used(s, 'cross' + p.at) &&
    (p.at !== 'gallery' || room(s, 'ballroom')) &&
    (p.at !== 'vault' || s.vault)
  ) {
    const test = costs[t.id]
    add(
      '拿取钥匙 · ' + (test ? stats[test[0]] + ' ' + test[1] + '+' : name(t.id)),
      () => {
        s.used.push('key')
        fetchKey(s, p, t)
      },
      '任务',
      { rank: 88 },
    )
  }
  for (const q of here(s, p)) {
    if (p.keys >= 2 && q.collar && p.lastReceived !== s.turnNo)
      add(
        '解开 ' + q.seat + ' 号的项圈',
        () => {
          p.keys -= 2
          q.collar = false
          log(s, p.seat + ' 号解开了 ' + q.seat + ' 号的项圈')
        },
        '任务',
        { rank: q === p ? 100 : 79 },
      )
    if (q !== p && p.keys && !used(s, 'key' + q.seat))
      add(
        '交给 ' + q.seat + ' 号一把钥匙',
        () => {
          s.used.push('key' + q.seat)
          ask(s, q, 'offerKey', p.seat + ' 号送来一把钥匙', { from: p.seat })
        },
        '任务',
        { rank: !p.collar && q.collar ? 68 : -10 },
      )
  }
}
