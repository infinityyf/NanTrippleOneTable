import { clueBonus } from './treasure.js'
import { R, value } from '../catalog/public.js'
import { objective } from './strategy.js'
import { choice } from './core.js'
import { links, exits, discover, room } from './map.js'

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
    case 50: {
      const searches = tiles.filter((t) => t.searched)
      const expected = (t) => clueBonus(me, t) + value(me, 'knowledge')
      const highest = Math.max(0, ...searches.map(expected))
      const fresh = marked('线索')
      if (highest >= 13 || !fresh.length)
        return searches.filter((t) => expected(t) === highest).map((t) => t.id)
      return fresh
    }
    default:
      return objective(v, me)
  }
}
function movement(v, p) {
  const board = { board: v.board, tunnels: v.scenario?.passages || [] },
    here = v.phase === 'monster' ? (v.scenario.mummy || v.scenario.active)?.at : p.at
  // Build reverse edges so one-way falls are never mistaken for a way back upstairs.
  const reverse = new Map()
  const edge = (from, to) => {
    if (!reverse.has(to)) reverse.set(to, [])
    reverse.get(to).push(from)
  }
  const tiles = v.board.filter((t) => !t.gone)
  const snake = v.phase === 'monster' && v.scenario.active?.kind === '蛇头'
  if (snake) board.tunnels = []
  const canFall = v.phase !== 'monster' && v.scenario?.number !== 31
  const below = tiles.find((t) => t.marks.includes('坍塌处下方'))?.id
  for (const t of tiles) {
    for (const { to } of links(board, t.id)) {
      if (snake && to === 'mystic_elevator') continue
      if (canFall && to === 'coal_chute') edge(t.id, 'basement_landing')
      else edge(t.id, to)
    }
    if (canFall && t.id === 'collapsed_room') edge(t.id, below || 'basement_landing')
    if (canFall && t.id === 'gallery' && room(board, 'ballroom')) edge(t.id, 'ballroom')
  }
  const route = (targets) => {
    const dist = new Map(targets.map((id) => [id, 0]))
    for (const [id, n] of dist) {
      if (id === here) break
      for (const from of reverse.get(id) || []) if (!dist.has(from)) dist.set(from, n + 1)
    }
    return dist
  }
  const targets = destination(v, p).filter((id) => id && room(board, id) && !room(board, id).gone)
  const dist = route(targets)
  if (!dist.has(here) && (v.phase !== 'monster' || v.scenario.active?.kind === '蛇头')) {
    if (v.actions.some((a) => a.group === '探索')) return {}
    // Infer possible tiles from the public board, never from the hidden deck or its order.
    board.decks = { room: Object.keys(R).filter((id) => !room(board, id) && !(snake && id === 'mystic_elevator')) }
    const frontier = tiles.filter((t) => t.id !== here && exits(board, t).some((d) => discover(board, t, d)))
    return { dist: route(frontier.map((t) => t.id)), here }
  }
  return { dist, here }
}
export function bot(v, seat) {
  if (!v.actions.length) return null
  const me = v.players.find((p) => p.seat === seat)
  const { dist, here } = v.actions.some((a) => a.to) ? movement(v, me) : {}
  const onGoal = dist?.get(here) === 0 && v.phase !== 'monster'
  const best = []
  let max = -Infinity
  for (const a of v.actions) {
    let score = a.rank ?? 0
    if (a.group === '战斗' && me.track?.might <= 2 && v.phase !== 'monster') score -= 45
    if (a.to && dist?.get(here) === 0 && ['火蝠', '蝙蝠'].includes(v.scenario?.active?.kind)) score = 1
    if (a.to && dist) {
      const to = a.to === 'coal_chute' && v.phase !== 'monster' && v.scenario?.number !== 31
        ? 'basement_landing' : a.to
      if (dist.has(to) && dist.get(to) < (dist.get(here) ?? Infinity)) score = Math.max(72, score)
      else if (score < 70 && dist.has(here)) score = 1
      else if (!dist.has(here) && (v.phase !== 'monster' || v.scenario.active?.kind === '火蝠')) score = 1
    }
    if (
      dist?.get(here) === 0 &&
      v.scenario &&
      !v.scenario.manual &&
      [1, 9, 43].includes(v.scenario.number) &&
      a.group === '回合'
    )
      score = 62
    if (
      onGoal &&
      v.scenario &&
      [2, 4, 6, 13, 16, 19, 20, 24, 26, 31, 32, 33, 37, 40, 45, 48, 49].includes(v.scenario.number) &&
      a.group === '回合'
    )
      score = Math.max(score, 63)
    if (
      onGoal &&
      a.group === '回合' &&
      v.scenario?.number === 39 &&
      me.seat !== v.scenario.heir &&
      (me.bag.includes('ring') || me.bag.includes('spear'))
    )
      score = 65
    if (a.group === '桌面') score = -100
    if (score > max) {
      max = score
      best.length = 0
    }
    if (score === max) best.push(a)
  }
  return { type: 'choose', rev: v.rev, id: choice(best).id }
}
