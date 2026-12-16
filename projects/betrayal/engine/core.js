import { randomInt } from 'node:crypto'
import { C, K, name, stats, value } from '../catalog/public.js'
import { room } from './map.js'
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
export const here = (s, p) => living(s).filter((q) => q.at === p.at)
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
export function roll(s, count, why, bonus = 0) {
  const faces = Array.from({ length: Math.max(0, count) }, () => randomInt(3))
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
  return roll(s, Math.min(8, Math.max(1, n)), reason, boost === 'adrenaline_shot' ? 4 : 0)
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
  const prior = p.track[k]
  p.track[k] = Math.max(s.h ? 0 : 1, Math.min(8, prior + by))
  if (prior !== p.track[k])
    log(s, p.seat + ' 号 ' + stats[k] + (by > 0 ? ' +' : ' −') + Math.abs(p.track[k] - prior) + ' 格')
  if (!p.track[k]) {
    if (s.h.n === 9 && k === 'sanity' && !p.bad) convert(s, p)
    else die(s, p)
  }
}
export function hurt(s, p, n, mental = false, source = '伤害') {
  if (p.dead) return
  if (!mental && has(p, 'armor') && n > 0) n--
  if (n > 0)
    ask(s, p, 'hurt', source + ' · 分配 ' + n + ' 点' + (mental ? '精神' : '身体') + '伤害', {
      n,
      mental,
      safe: s.h?.n === 50 && source === '战斗',
    })
}
export const hit = (s, p, n, mental = false) => hurt(s, p, roll(s, n, mental ? '精神伤害' : '身体伤害'), mental)
export function lose(s, p, id) {
  if (!has(p, id)) return
  p.bag.splice(p.bag.indexOf(id), 1)
  if (p.boost === id) delete p.boost
  if (id === 'mask' && p.mask) {
    p.mask = false
    adjust(s, p, 'sanity', 2)
    adjust(s, p, 'knowledge', -2)
  }
  if (p.set === 'on' && ['candle', 'bell', 'book'].includes(id)) {
    p.set = 'off'
    for (const k of traits) adjust(s, p, k, -2)
  }
  for (const r of K[id].rules_raw)
    if (r.timing === 'on_loss') for (const [k, v] of Object.entries(r.trait_steps || {})) adjust(s, p, k, v)
}
export function gain(s, p, id) {
  if (!id || has(p, id) || p.dead) return
  p.bag.push(id)
  for (const r of K[id].rules_raw)
    if (r.timing === 'on_gain')
      for (const [k, v] of Object.entries(r.trait_steps || {})) {
        adjust(s, p, k, v)
        if (v > 0 && K[id].type === 'item') p.status = p.status.filter((i) => i !== '坟土')
      }
  if (!p.set && ['candle', 'book', 'bell'].every((i) => has(p, i))) {
    p.set = 'on'
    for (const k of traits) adjust(s, p, k, 2)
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
