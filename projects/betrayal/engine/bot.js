import { choice } from './core.js'
import { links, exits, room } from './map.js'

// Only the acting seat's view. Breadth-first search is bounded by 47 visible cells.
function destination(v, me) {
  const h = v.scenario,
    bad = h?.role === '叛徒'
  const tiles = v.board.filter((t) => !t.gone)
  const others = v.players.filter((q) => !q.dead && q.at && q !== me)
  const marked = (k) => tiles.filter((t) => t.marks.includes(k)).map((t) => t.id)
  const carrying = (k) => others.filter((q) => q.bag.includes(k)).map((q) => q.at)
  const seeking = (k) => tiles.filter((t) => t.drops.includes(k)).map((t) => t.id)
  switch (h?.number) {
    case 1: {
      const m = h.mummy
      if (v.phase === 'monster') {
        if (!m.bag.includes('girl')) return [...seeking('girl'), ...carrying('girl')]
        if (m.bag.includes('ring') || m.bag.includes('holy_symbol')) return marked('石棺')
        return [...carrying('ring'), ...carrying('holy_symbol')]
      }
      if (bad)
        return me.bag.some((k) => ['ring', 'holy_symbol', 'girl'].includes(k))
          ? [m.at]
          : [...seeking('girl'), ...carrying('girl')]
      if (!h.progress) return [...marked('石棺'), 'library', 'research_laboratory']
      if (h.progress === 1) return me.bag.includes('book') ? [me.at] : seeking('book')
      return [m.at]
    }
    case 9:
      if (me.bag.includes('holy_symbol'))
        return bad ? ['furnace_room', 'chasm', 'underground_lake'] : ['pentagram_chamber']
      return [...seeking('holy_symbol'), ...carrying('holy_symbol')]
    case 22:
      return bad
        ? others.filter((q) => q.badge === '英雄').map((q) => q.at)
        : ['library', 'research_laboratory', 'pentagram_chamber', 'crypt', 'chapel']
    case 34:
      return marked('钥匙')
    case 41:
      return bad ? others.map((q) => q.at) : []
    case 43:
      if (me.status.includes('外星人') || h.serum === me.seat)
        return others.filter((q) => !q.status.includes('已接种')).map((q) => q.at)
      if (h.serum) return [others.find((q) => q.seat === h.serum)?.at]
      if (me.herbs || !h.progress) return ['research_laboratory']
      return ['conservatory', 'gardens']
    case 50:
      return marked('线索')
    default:
      return []
  }
}
function movement(v, p) {
  const board = { board: v.board, tunnels: [] },
    here = v.phase === 'monster' ? v.scenario.mummy.at : p.at
  const targets = new Set(destination(v, p).filter((id) => id && !room(board, id)?.gone && room(board, id)))
  if (!targets.size) {
    if (v.actions.some((a) => a.group === '探索')) return {}
    for (const t of v.board) if (!t.gone && exits(board, t).length) targets.add(t.id)
  }
  const dist = new Map([...targets].map((id) => [id, 0]))
  for (const [id, n] of dist) {
    if (id === here) break
    for (const { to } of links(board, id)) if (!dist.has(to)) dist.set(to, n + 1)
  }
  return { dist, here }
}
export function bot(v, seat) {
  if (!v.actions.length) return null
  const me = v.players.find((p) => p.seat === seat)
  const { dist, here } = v.actions.some((a) => a.to) ? movement(v, me) : {}
  const best = []
  let max = -Infinity
  for (const a of v.actions) {
    let score = a.rank ?? 0
    if (a.group === '战斗' && me.track?.might <= 2) score -= 45
    if (a.to && dist?.has(a.to) && dist.get(a.to) < (dist.get(here) ?? Infinity)) score = 72
    if (
      dist?.get(here) === 0 &&
      v.scenario &&
      !v.scenario.manual &&
      [1, 9, 43].includes(v.scenario.number) &&
      a.group === '回合'
    )
      score = 62
    if (a.group === '桌面') score = -100
    if (score > max) {
      max = score
      best.length = 0
    }
    if (score === max) best.push(a)
  }
  return { type: 'choose', rev: v.rev, id: choice(best).id }
}
