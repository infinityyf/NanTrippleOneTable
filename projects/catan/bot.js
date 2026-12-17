// Decisions are pure functions of one seat's projection. No deck order or opponent hands.
import { blank, costs, enough, player, rates, shape, sites, stock, sum, victims } from './board.js'
import { longest } from './scoring.js'

const resources = [0, 1, 2, 3, 4]
const pips = (n) => (n ? 6 - Math.abs(n - 7) : 0)
const unit = (r) => resources.map((i) => Number(i === r))
const missing = (hand, cost) => sum(cost.map((n, i) => Math.max(0, n - hand[i])))
const build = (kind, at) => ({ type: 'build', kind, at })
function best(list, value) {
  let first,
    score = -Infinity
  for (const entry of list) {
    const v = value(entry)
    if (v > score) {
      first = entry
      score = v
    }
  }
  return first
}

function assess(s, seat) {
  const board = shape(s),
    income = blank(),
    price = rates(s, seat)
  const hand = s.mine.hand,
    me = player(s, seat),
    supply = stock(s, seat)
  const legal = (kind) => (supply[kind] ? sites(s, seat, kind) : [])
  const yieldAt = (v) => sum(board.points[v].tiles.map((t) => pips(s.numbers[t])))
  s.houses.forEach((owner, v) => {
    if (owner !== seat) return
    for (const t of board.points[v].tiles)
      if (s.land[t] !== 5) income[s.land[t]] += pips(s.numbers[t]) * (s.cities[v] ? 2 : 1)
  })
  // A new production type and a complementary port can outweigh a small pip difference.
  function valueAt(v) {
    const pt = board.points[v]
    const types = new Set(pt.tiles.map((t) => s.land[t]).filter((r) => r !== 5))
    let score = yieldAt(v)
    for (const r of types) score += income[r] === 0 ? 1.6 : 0.35
    const harbor = s.ports.find((p) => board.edges[p.edge].ends.includes(v))
    if (harbor) {
      const r = harbor.kind
      if (r === 5 && price.includes(4)) score += 3
      else if (r < 5 && price[r] > 2) score += Math.min(5, 0.55 * income[r] + Number(types.has(r)))
    }
    return score
  }
  return { board, me, income, price, hand, supply, legal, valueAt, yieldAt }
}

// Look ahead along empty edges for a legal village, discounting longer detours.
// Only the actual longest trail earns the award, including cuts and loops.
function roadPlan(s, c) {
  const {
    board: { points, edges },
    me,
    valueAt,
    supply,
  } = c
  const connected = (v) =>
    s.houses[v] === me.seat || (!s.houses[v] && points[v].edges.some((k) => s.roads[k] === me.seat))
  const vacant = (v) => !s.houses[v] && points[v].near.every((w) => !s.houses[w])
  const rival = Math.max(4, ...s.players.filter((p) => p !== me).map((p) => p.length))
  const plans = c.legal('road').map((at) => {
    const roads = s.roads.slice()
    roads[at] = me.seat
    const length = longest({ ...s, roads }, me.seat)
    const award = s.longest !== me.seat && length > rival
    const seen = new Set(edges[at].ends)
    let target = 0
    function explore(v, depth) {
      if (s.houses[v] || connected(v)) return
      if (vacant(v)) target = Math.max(target, valueAt(v) / depth)
      if (depth >= Math.min(3, supply.road)) return
      for (const e of points[v].edges) {
        if (roads[e]) continue
        const [a, b] = edges[e].ends
        const next = v === a ? b : a
        if (seen.has(next)) continue
        seen.add(next)
        explore(next, depth + 1)
        seen.delete(next)
      }
    }
    for (const v of edges[at].ends) explore(v, 1)
    const gain = length - me.length
    const chase = length >= rival - 1 && s.longest !== me.seat
    const score = target + (award ? 100 : 0) + gain * (chase ? 4 : 1.2)
    return { at, score, award, worth: award || target > 0 || (gain > 0 && (chase || me.length >= 4)) }
  })
  return best(plans, (p) => p.score)
}

function plans(s, c) {
  const out = []
  function add(kind, at, value, award = false) {
    const cost = costs[kind]
    const need = missing(c.hand, cost)
    // Allow at most one bank exchange per action. Re-evaluate the new view after every step.
    const surplus = sum(resources.map((i) => Math.floor(Math.max(0, c.hand[i] - cost[i]) / c.price[i])))
    const gap = need - Math.min(need, surplus)
    out.push({ kind, at, cost, need, value, award, rank: value - 4 * gap - need })
  }
  const town = best(c.legal('settlement'), c.valueAt)
  if (town !== undefined) add('settlement', town, 16 + c.valueAt(town) * 0.4)
  const city = best(c.legal('city'), c.yieldAt)
  if (city !== undefined) add('city', city, 16 + c.yieldAt(city) * 0.42 + (c.supply.settlement ? 0 : 4))
  const road = roadPlan(s, c)
  if (road?.worth) add('road', road.at, road.award ? 34 : town === undefined ? 14 : 8, road.award)
  if (s.deck) add('dev', null, 13 + (c.me.army === 2 ? 2 : 0))
  return out.sort((a, b) => b.rank - a.rank)
}

function discard(s, c) {
  const keep = c.hand.slice(),
    cards = blank()
  const goal = plans(s, c)[0]?.cost ?? blank()
  for (let j = 0; j < s.mine.discard; j++) {
    const r = best(
      resources.filter((i) => keep[i] > 0),
      (i) =>
        (keep[i] > goal[i] ? 100 : 0) + keep[i] * 2 + c.income[i] * 0.2 - (keep[i] === c.price[i] ? 1 : 0),
    )
    keep[r]--
    cards[r]++
  }
  return { type: 'discard', cards }
}

function robber(s, seat) {
  const { tiles } = shape(s)
  const at = best(
    tiles.map((_, t) => t).filter((t) => t !== s.robber),
    (t) => {
      let damage = 0,
        steal = 0
      for (const v of tiles[t].vs) {
        const p = player(s, s.houses[v])
        if (!p) continue
        if (p.seat === seat) return -100
        damage += pips(s.numbers[t]) * (s.cities[v] ? 2 : 1) * (1 + p.points / 6)
        if (p.count) steal = Math.max(steal, 6 + p.points)
      }
      return damage + steal
    },
  )
  return { type: 'robber', at }
}

function development(s, c, goals) {
  const dev = s.mine.dev
  const goal = goals[0]?.cost ?? blank()
  const claimed =
    c.me.army + 1 > Math.max(2, ...s.players.filter((p) => p !== c.me).map((p) => p.army)) &&
    s.army !== s.turn
  const blocked = c.board.tiles[s.robber].vs.some((v) => s.houses[v] === s.turn)
  if (dev.includes(0) && (claimed || blocked)) return { type: 'knight' }
  if (s.phase === 'roll') return null
  const road = goals.find((g) => g.kind === 'road')
  if (dev.includes(1) && road?.award) return { type: 'roads' }
  if (dev.includes(2)) {
    // Public bank and our own cards determine the aggregate, never an individual hand.
    const total = s.players.length > 4 ? 24 : 19
    const pool = resources.map((i) => total - s.bank[i] - c.hand[i])
    const resource = best(
      resources,
      (i) => pool[i] + 0.6 * Math.min(pool[i], Math.max(0, goal[i] - c.hand[i])),
    )
    if (
      pool[resource] >= 3 ||
      (pool[resource] >= 1 && goal[resource] > c.hand[resource] && s.mine.points >= 9)
    )
      return { type: 'monopoly', resource }
  }
  if (dev.includes(3) && sum(s.bank)) {
    const cards = blank()
    for (let j = 0; j < Math.min(2, sum(s.bank)); j++) {
      const r = best(
        resources.filter((i) => s.bank[i] > cards[i]),
        (i) => (c.hand[i] + cards[i] < goal[i] ? 20 : 0) - c.hand[i] - cards[i] - c.income[i] * 0.2,
      )
      cards[r]++
    }
    return { type: 'plenty', cards }
  }
  if (dev.includes(1) && road) return { type: 'roads' }
  if (dev.includes(0)) return { type: 'knight' }
  return null
}

function exchange(s, c, goal) {
  if (!goal || !goal.need) return null
  const give = best(
    resources.filter((i) => c.hand[i] - goal.cost[i] >= c.price[i]),
    (i) => c.hand[i] - goal.cost[i] - c.price[i] + c.income[i] * 0.15,
  )
  const take = best(
    resources.filter((i) => s.bank[i] && c.hand[i] < goal.cost[i]),
    (i) => goal.cost[i] - c.hand[i] - c.income[i] * 0.15,
  )
  return give !== undefined && take !== undefined ? { type: 'bank', give, take } : null
}

function response(s, c, goals, offer) {
  const reply = (accept) => ({ type: 'answer', id: offer.id, accept })
  if (!enough(c.hand, offer.take) || sum(offer.give) < sum(offer.take)) return reply(false)
  const other = player(s, offer.from)
  const after = c.hand.map((n, i) => n - offer.take[i] + offer.give[i])
  const wanted = goals[0]
  const improves = wanted && missing(after, wanted.cost) < wanted.need
  const expensive = goals.some((g) => !g.need && !enough(after, g.cost) && g.value >= 16)
  const extra = sum(offer.give) - sum(offer.take)
  if (expensive || (other.points >= 8 && !extra && s.mine.points < 9)) return reply(false)
  return reply(extra > 0 || !!improves)
}

// Ask for a missing resource once, without consuming the cards reserved for the build.
function quote(s, c, goal) {
  if (!goal || goal.need !== 1 || s.mine.quoted || s.offers.length) return null
  const total = s.players.length > 4 ? 24 : 19
  const take = best(
    resources.filter((i) => c.hand[i] < goal.cost[i] && s.bank[i] + c.hand[i] < total),
    (i) => -c.income[i],
  )
  const give = best(
    resources.filter((i) => c.hand[i] > goal.cost[i]),
    (i) => c.hand[i] - goal.cost[i] + c.income[i] * 0.15,
  )
  if (give === undefined || take === undefined) return null
  return { type: 'offer', to: 0, give: unit(give), take: unit(take) }
}

function act(s, c, goals) {
  const ready = goals.filter((g) => !g.need)
  const place = (g) => (g.kind === 'dev' ? { type: 'buy' } : build(g.kind, g.at))
  const win = ready.find((g) =>
    g.kind === 'road' ? g.award && s.mine.points >= 8 : g.kind !== 'dev' && s.mine.points >= 9,
  )
  if (win) return place(win)
  if (!s.played) {
    const play = development(s, c, goals)
    if (play) return play
  }
  const move = ready[0]
  if (move?.value >= 16) return place(move)
  const goal = goals[0]
  const bank = exchange(s, c, goal)
  if (bank && goal.need === 1) return bank
  if (c.me.bot && s.turn === s.main && s.players.some((p) => p.bot && p.seat !== s.turn && p.count)) {
    const offer = quote(s, c, goal)
    if (offer) return offer
  }
  if (bank) return bank
  if (move) return place(move)
  return { type: 'end' }
}

export function bot(s, seat) {
  if (!s.mine || !player(s, seat) || s.winner || s.phase === 'map' || s.phase === 'done') return null
  if (s.phase === 'discard') return s.mine.discard ? discard(s, assess(s, seat)) : null
  const trading = s.phase === 'action' && s.main === s.turn
  const incoming =
    trading && s.offers.find((o) => o.from !== seat && (!o.to || o.to === seat) && !o.declined.includes(seat))
  if (s.turn !== seat && !incoming) return null
  if (s.phase === 'robber') return robber(s, seat)
  if (s.phase === 'steal') {
    const from = best(
      victims(s).filter((id) => player(s, id).count),
      (id) => player(s, id).points,
    )
    return from === undefined ? null : { type: 'steal', from }
  }
  const c = assess(s, seat)
  if (s.phase === 'village') return build('settlement', best(c.legal('settlement'), c.valueAt))
  if (s.phase === 'link' || s.phase === 'free') {
    const road = roadPlan(s, c)
    if (s.mayStop && !road?.worth) return { type: 'finishRoads' }
    return build('road', road.at)
  }
  if (s.phase === 'roll') return (!s.played && development(s, c, [])) || { type: 'roll' }
  if (s.phase !== 'action') return null
  const goals = plans(s, c)
  if (incoming) return response(s, c, goals, incoming)
  // The platform wakes every bot on a public change. Only wait for automated replies.
  const mine = trading && s.offers.find((o) => o.from === seat)
  if (
    mine &&
    s.players.some(
      (p) => p.bot && p.seat !== seat && (!mine.to || mine.to === p.seat) && !mine.declined.includes(p.seat),
    )
  )
    return null
  return act(s, c, goals)
}
