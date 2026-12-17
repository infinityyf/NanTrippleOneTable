import { random as randomInt, chooseFaces } from './reroll.js'

import { C, K, R, name, stats, value } from '../catalog/public.js'
import { room, nextTo } from './map.js'
export const choice = (a) => (a.length ? a[randomInt(a.length)] : null)
export function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
export const traits = Object.keys(stats)
export const all = (s) => s.order.map((i) => s.people[i])
export const living = (s) => all(s).filter((p) => !p.dead && !p.out)
export const separated = (p, q) =>
  p.at === q.at && p.entry >= 0 && q.entry >= 0 && p.entry !== q.entry &&
  R[p.at].rules_raw.some((r) => r.timing === 'cross_barrier')
export const here = (s, p) => living(s).filter((q) => q.at === p.at && !separated(p, q))
export const has = (p, id) => p.bag.includes(id)
export const used = (s, id) => s.used.includes(id)
export const invisible = (s, p) => s.h?.n === 41 && p.bad
export function log(s, line) {
  s.history.unshift(line)
  s.history.length = Math.min(s.history.length, 36)
}
export function ask(s, p, type, title, extra = {}) {
  s.queue.push({ seat: p.seat, type, title, ...extra })
}
export function roll(s, count, why, bonus = 0, owner = null) {
  const faces = Array.from({ length: Math.max(0, count) }, () => randomInt(3))
  chooseFaces(s, owner, faces, why, bonus)
  const total = faces.reduce((a, b) => a + b, 0) + bonus
  s.dice = { faces, total, why, bonus, no: s.serial }
  log(s, why + ' · ' + total + ' 点')
  return total
}
export function check(s, p, key, mod = 0, event = false) {
  const marks = room(s, p.at)?.marks || []
  const boost = p.boost || ''
  let n =
    value(p, key) +
    mod +
    Number(marks.includes('祝福') && !p.bad) -
    Number(marks.includes('滴水')) -
    2 * Number(marks.includes('烟雾')) +
    Number(event && has(p, 'candle'))
  if (boost === 'idol') n += 2
  const reason = p.seat + ' 号 · ' + stats[key] + '检定'
  if (boost) {
    delete p.boost
    if (boost === 'adrenaline_shot') lose(s, p, boost)
    if (boost === 'idol') adjust(s, p, 'sanity', -1)
  }
  if (p.fixed != null) {
    const result = Math.min(p.fixed, Math.min(8, Math.max(1, n)) * 2)
    delete p.fixed
    log(s, reason + ' · 指定点数 ' + result)
    return result
  }
  return roll(s, Math.min(8, Math.max(1, n)), reason, boost === 'adrenaline_shot' ? 4 : 0, p)
}
export function restore(p, keys = traits) {
  for (const k of keys) p.track[k] = Math.max(p.track[k], C[p.hero].traits[k].start_index)
}
export function convert(s, p) {
  if (p.bad) return
  p.bad = true
  p.status = []
  p.trap = null
  s.h.converted.push(p.seat)
  if (s.h.n === 9) {
    restore(p)
    log(s, p.seat + ' 号加入了死亡之舞')
  }
}
export function die(s, p) {
  if (p.dead) return
  p.dead = true
  p.diedTurn = s.turnNo
  if (p.silver) {
    mark(room(s, p.at), '银弹')
    p.silver = false
  }
  if (p.paint) {
    const t = room(s, p.at)
    mark(t, '颜料')
    t.paint = (t.paint || 0) + 1
    p.paint = false
  }
  if (p.wolfBite && s.h?.n === 5) s.people[p.wolfBite].kill = true
  const tile = room(s, p.at)
  if (tile && !tile.gone) tile.drops.push(...p.bag.filter((id) => K[id]?.transfer.drop))
  p.bag = []
  log(s, p.seat + ' 号倒下了')
  if (s.h?.n === 43 && p.bad && !p.vaccine) {
    p.transform = 2
    p.shown = true
  }
}
export function adjust(s, p, k, by) {
  if (p.dead || !by) return
  if (s.h?.n === 42 && p.bad && by < 0 && s.h.statue !== p.at) return
  if (s.h?.n === 19 && p.bad && by < 0 && p.at !== 'gallery') return
  const prior = p.track[k]
  p.track[k] = Math.max(
    s.h && !p.wolf && !(s.h.n === 18 && p.bad) && !(s.h.n === 4 && !s.h.eggs && s.h.revealer === p.seat) ? 0 : 1,
    Math.min(8, prior + by),
  )
  if (prior !== p.track[k])
    log(s, p.seat + ' 号 ' + stats[k] + (by > 0 ? ' +' : ' −') + Math.abs(p.track[k] - prior) + ' 格')
  if (!p.track[k]) {
    if (s.h.n === 9 && k === 'sanity' && !p.bad) convert(s, p)
    else die(s, p)
  }
}
export function hurt(s, p, n, mental = false, source = '伤害', attacker = null) {
  if (p.dead) return
  if (
    (s.h?.n === 42 && p.bad) ||
    (s.h?.n === 18 && p.bad && !mental) ||
    (s.h?.n === 19 && p.bad && p.at !== 'gallery')
  )
    return
  if (s.h?.n === 49 && !p.bad) mental = true
  if (!mental && has(p, 'armor') && n > 0) n--
  if (n > 0)
    ask(s, p, 'hurt', source + ' · 分配 ' + n + ' 点' + (mental ? '精神' : '身体') + '伤害', {
      n,
      mental,
      attacker,
      safe: s.h?.n === 50 && source === '战斗',
    })
}
export const hit = (s, p, n, mental = false) =>
  hurt(s, p, roll(s, n, mental ? '精神伤害' : '身体伤害', 0, p), mental)
// Undo only the steps actually granted by this card, even after later damage.
export function cardStep(s, p, source, k, steps, removing = false) {
  const key = source + ':' + k
  if (removing) {
    adjust(s, p, k, p.cardSteps?.[key] ?? steps)
    if (p.cardSteps) delete p.cardSteps[key]
  } else {
    const before = p.track[k]
    adjust(s, p, k, steps)
    p.cardSteps ??= {}
    p.cardSteps[key] = before - p.track[k]
  }
}
export function lose(s, p, id) {
  if (!has(p, id)) return
  p.bag.splice(p.bag.indexOf(id), 1)
  if (p.boost === id) delete p.boost
  if (id === 'mask' && p.mask) {
    p.mask = false
    cardStep(s, p, id, 'sanity', 2, true)
    cardStep(s, p, id, 'knowledge', -2, true)
  }
  if (p.set === 'on' && ['candle', 'bell', 'book'].includes(id)) {
    p.set = 'off'
    for (const k of traits) cardStep(s, p, 'set', k, -2, true)
  }
  for (const r of K[id].rules_raw)
    if (r.timing === 'on_loss')
      for (const [k, v] of Object.entries(r.trait_steps || {})) cardStep(s, p, id, k, v, true)
}
export function gain(s, p, id) {
  if (!id || has(p, id) || p.dead) return
  p.bag.push(id)
  for (const r of K[id].rules_raw)
    if (r.timing === 'on_gain')
      for (const [k, v] of Object.entries(r.trait_steps || {})) {
        cardStep(s, p, id, k, v)
        if (v > 0 && K[id].type === 'item') p.status = p.status.filter((i) => i !== '坟土')
      }
  if (!p.set && ['candle', 'book', 'bell'].every((i) => has(p, i))) {
    p.set = 'on'
    for (const k of traits) cardStep(s, p, 'set', k, 2)
  }
  if (id === 'candle') p.status = p.status.filter((t) => t !== '熄灯')
}
export function finish(s, winners, reason) {
  if (s.result) return
  s.result = { seats: winners, reason }
  s.phase = 'end'
  s.queue = []
  log(s, reason)
}
export function victory(s, bad, reason) {
  finish(
    s,
    all(s)
      .filter((p) => p.bad === bad)
      .map((p) => p.seat),
    reason,
  )
}
export function take(s, p, type, id) {
  const deck = s.decks[type]
  if (!deck.length) {
    log(s, '牌堆已空')
    return
  }
  const ix = deck.indexOf(id),
    card = deck.splice(Math.max(0, ix), 1)[0]
  if (ix >= 0) shuffle(deck)
  s.last = { id: card, seat: p.seat, no: s.serial }
  log(s, p.seat + ' 号抽到「' + name(card) + '」')
  if (type !== 'event') gain(s, p, card)
  return card
}
export function arrive(s, p, u) {
  p.at = u.id
  p.entry = -1
  questEntry(s, p, u)
  if (p.dead) return
  if (!invisible(s, p)) log(s, p.seat + ' 号来到' + name(p.at))
  if (u.drops.includes('girl') && s.h?.n === 1) {
    u.drops.splice(u.drops.indexOf('girl'), 1)
    gain(s, p, 'girl')
  }
}
export function addStatus(p, k) {
  if (!p.status.includes(k)) p.status.push(k)
}
export function mark(r, k) {
  if (!r.marks.includes(k)) r.marks.push(k)
}
export function erase(r, k) {
  r.marks = r.marks.filter((v) => v !== k)
}

export function blast(s, id, immune) {
  log(s, name(id) + ' 的定时炸弹爆炸')
  for (const p of living(s))
    if (p.at === id && !(p.bad && immune)) {
      p.bag = []
      p.bomb = false
      die(s, p)
    }
}
export function questEntry(s, p, t) {
  const h = s.h
  if (!h) return
  if (h.n === 19 && p.bad && t.id === 'gallery' && check(s, p, 'sanity') < 4) hit(s, p, 1, true)
  if (p.bad) return
  if (h.n === 45 && h.round && p.bomb) {
    const bad = s.people[h.traitor]
    if (!bad.dead && (bad.at === t.id || [0, 1, 2, 3].some((i) => nextTo(s, t, i)?.id === bad.at)))
      blast(s, t.id, true)
  }
  if (h.n === 39 && !s.people[h.traitor].dead && h.ambush.includes(t.id))
    ask(s, s.people[h.traitor], 'surprise', '刺客埋伏 · 是否偷袭 ' + p.seat + ' 号？', {
      at: t.id,
      victim: p.seat,
    })
}
