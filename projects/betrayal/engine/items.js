import { R, K, name } from '../catalog/public.js'
import { used, living, ask, check, arrive, lose, gain, log } from './core.js'
import { links, room, distances } from './map.js'

const dogBarrier = (id) => id === 'coal_chute' || (id !== 'vault' && R[id].rules_raw.some((r) => r.roll))
export function dogRange(s, from) {
  const dist = new Map([[from, 0]])
  for (const [id, n] of dist) {
    if (n >= 6 || dogBarrier(id)) continue
    // The dog uses ordinary doors and stairs only, never secret passages.
    for (const { to } of links({ ...s, tunnels: [] }, id)) {
      if (dist.has(to) || dogBarrier(to)) continue
      dist.set(to, n + 1)
    }
  }
  dist.delete(from)
  return [...dist.keys()]
}
export function dog(s, p, activate) {
  const ids = dogRange(s, p.at)
  if (!ids.length) return
  for (const at of ids) {
    const u = room(s, at)
    for (const id of u.drops)
      if (K[id].type === 'item' && K[id].transfer.drop && !used(s, id))
        activate(
          () => {
            u.drops.splice(u.drops.indexOf(id), 1)
            gain(s, p, id)
            s.used.push(id)
          },
          44,
          '狗从' + name(at) + '取回' + name(id),
        )
  }
  const items = p.bag.filter((i) => K[i].type === 'item' && K[i].transfer.drop && !used(s, i))
  if (items.length) activate(() => ask(s, p, 'dogItem', '交给狗一件物品', { ids, items }), -10, '狗 · 送出物品')
}
export function bell(s, p) {
  const heroes = check(s, p, 'sanity') >= 5
  if (!heroes && p.bad) return
  const controller = heroes ? p : s.people[s.h.traitor] || p
  const list = heroes
    ? living(s)
        .filter(
          (q) =>
            !q.bad &&
            !q.grab &&
            !q.trap &&
            !q.carried &&
            !q.controlled &&
            !(s.h.n === 37 && p.bad && q.at === s.h.chess) &&
            !(s.h.n === 4 && q.seat === s.h.revealer && !s.h.freed),
        )
        .map((q) => q.seat)
    : [
        ...s.h.units.map((u, i) => i).filter((i) => !s.h.units[i].stun && !s.h.units[i].stationary),
        ...(s.h.mummy && !s.h.mummy.stun ? [-1] : []),
      ]
  for (const i of list) {
    const unit = heroes ? s.people[i] : i === -1 ? s.h.mummy : s.h.units[i]
    const d = distances(s, controller.at)
    const targets = links(s, unit.at)
      .filter((e) => d[e.to] < d[unit.at])
      .map((e) => e.to)
    if (targets.length)
      ask(s, controller, 'bell', '铃声 · ' + (heroes ? i + ' 号' : unit.label || '木乃伊'), {
        heroes,
        i,
        targets,
        required: !heroes && !s.h.traitor,
      })
  }
}
export function itemChoice(s, p, b, add) {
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
  if (b.type === 'dogItem') {
    for (const id of b.items)
      opt(name(id), () =>
        s.queue.unshift({ ...b, type: 'dogTarget', title: '选择放下' + name(id) + '的房间', id }),
      )
    opt('取消', () => {})
  }
  if (b.type === 'dogTarget') {
    for (const at of b.ids) {
      opt(name(at), () => {
        lose(s, p, b.id)
        room(s, at).drops.push(b.id)
        s.used.push(b.id)
        log(s, '狗把' + name(b.id) + '送到' + name(at))
      })
      for (const q of living(s))
        if (q.at === at && K[b.id].transfer.trade && s.h?.n !== 41)
          opt('送给 ' + q.seat + ' 号', () => {
            s.used.push(b.id)
            ask(s, q, 'trade', '是否收下狗送来的物品？', { card: b.id, from: p.seat })
          })
    }
    opt('取消', () => {})
  }
  if (b.type === 'bell') {
    const u = b.heroes ? s.people[b.i] : b.i === -1 ? s.h.mummy : s.h.units[b.i]
    for (const id of b.targets)
      opt('靠近 · ' + name(id), () => {
        if (b.heroes) arrive(s, u, room(s, id))
        else u.at = id
      })
    if (!b.required) opt('留在原处', () => {})
  }
}
