import { C, value, name } from '../catalog/public.js'
import { links } from './map.js'
import { adjust, ask, check, convert, hurt, living, log, roll, separated, traits, used } from './core.js'
const isMale = (q) =>
  [
    'brandon_jaspers',
    'darrin_flash_williams',
    'father_rhinehardt',
    'ox_bellows',
    'peter_akimoto',
    'professor_longfellow',
  ].includes(q.hero)

export function dominate(s, u, add) {
  const npc = !!u.kind
  if (npc ? u.hit : s.attack) return
  const male = npc ? u.kind === '德古拉' : isMale(u)
  for (const q of living(s)) {
    if (
      q.bad ||
      separated(u, q) ||
      male === isMale(q) ||
      (q.at !== u.at && !links(s, u.at).some((e) => e.d >= 0 && e.to === q.at))
    )
      continue
    add(
      '支配 · ' + q.seat + ' 号',
      () => {
        if (npc) {
          u.hit = true
          u.steps = 0
        } else s.attack = true
        const diff = (npc ? roll(s, u.sanity, '支配') : check(s, u, 'sanity')) - check(s, q, 'sanity')
        if (diff <= 0) return
        if (q.at !== u.at) q.at = u.at
        if (q.track.speed > diff) return adjust(s, q, 'speed', -diff)
        q.track.speed = C[q.hero].traits.speed.start_index
        convert(s, q)
        for (const k of traits) adjust(s, q, k, 1)
        log(s, q.seat + ' 号变成吸血鬼')
      },
      '战斗',
      { rank: 98 },
    )
  }
}
export function takeDemonTurn(s, p, add) {
  const h = s.h
  for (const m of h.units.filter((u) => u.master === p.seat)) {
    const key = 'demon' + m.id
    if (!used(s, key))
      add(
        '指挥' + m.label,
        () => {
          s.used.push(key)
          ask(s, p, 'demon', '指挥' + m.label, { id: m.id, left: roll(s, m.speed, m.label + '移动') })
        },
        '任务',
        { rank: 90 },
      )
  }
}
export function giveOrders(s, p, b, add) {
  if (b.type !== 'demon') return
  const h = s.h,
    m = h.units.find((u) => u.id === b.id)
  const opt = (label, fn, rank) =>
    add(
      label,
      () => {
        s.queue.shift()
        fn()
      },
      '选择',
      { rank },
    )
  if (b.left > 0)
    for (const e of links(s, m.at))
      opt(
        '前往' + name(e.to),
        () => {
          m.at = e.to
          s.queue.unshift({ ...b, left: b.left - 1 })
        },
        h.units.some((u) => u.kind === '恶魔领主' && u.at === e.to) ? 80 : 33,
      )
  for (const u of h.units.filter((u) => u.kind === '恶魔' && !u.master && u.at === m.at))
    opt(
      '攻击' + u.label,
      () => {
        if (roll(s, m.might, m.label) > roll(s, u.might, u.label)) u.stun = true
      },
      99,
    )
  const foe = s.people[h.traitor]
  if (m.at === foe.at && !foe.dead)
    opt(
      '攻击叛徒',
      () => {
        const d = roll(s, m.might, m.label) - check(s, foe, 'might')
        if (d > 0) hurt(s, foe, d)
        else if (d < 0) m.stun = true
      },
      100,
    )
  opt('结束指挥', () => {}, 11)
}
export function grabOutside(s, p, add) {
  if (used(s, 'failedPull')) return
  const others = living(s).filter((q) => q.outside)
  const strongest = others.sort((a, b) => value(b, 'might') - value(a, 'might'))[0]
  for (const q of others)
    add(
      '拉回 ' + q.seat + ' 号',
      () => {
        const d = roll(s, 5 + s.h.absorbed, '拉回') - check(s, strongest, 'might') - others.length + 1
        if (d > 0) {
          q.outside = false
          q.at = p.at
        } else s.used.push('failedPull')
      },
      '任务',
      { rank: 101 },
    )
}
