import { bot } from './bot.js'
import { action, view } from './contract.js'
import { player, sites, stock, costs, cards, goods, labels, sum, victims, items } from './board.js'
import { setup, openIsland, grant, dice } from './island.js'
import { awards, points } from './scoring.js'
import { check, record, pay, produce, shortage, discard, steal, trade } from './economy.js'

function build(s, p, { kind, at }) {
  const opening = s.phase === 'village' || s.phase === 'link'
  const free = s.phase === 'free'
  if (s.phase !== 'action')
    check((opening || free) && kind === (s.phase === 'village' ? 'settlement' : 'road'))
  check(stock(s, p.seat)[kind] > 0, '没有剩余的' + labels[kind])
  check(sites(s, p.seat, kind).includes(at), '位置不符合建造规则')
  if (!opening && !free) pay(p.hand, s.bank, costs[kind])
  if (kind === 'road') s.roads[at] = p.seat
  else if (kind === 'city') s.cities[at] = true
  else s.houses[at] = p.seat
  record(s, p.seat + ' 席建造了' + labels[kind])
  if (s.phase === 'village') {
    s.anchor = at
    if (s.draft.length <= s.players.length) grant(s, p, at)
    s.phase = 'link'
  } else if (s.phase === 'link') {
    s.anchor = -1
    s.draft.shift()
    s.turn = s.draft[0] ?? s.main
    s.phase = s.draft.length ? 'village' : 'roll'
    if (!s.draft.length) s.round = 1
  } else if (free) {
    if (--s.free === 0 || !sites(s, p.seat, 'road').length) {
      s.free = 0
      s.phase = s.resume
    }
    s.mayStop = s.free > 0
  }
  awards(s)
}
function play(s, p, a) {
  const card = ['knight', 'roads', 'monopoly', 'plenty'].indexOf(a.type)
  check(card >= 0 && ['roll', 'action'].includes(s.phase), '现在不能打出发展卡')
  check(!s.played && p.dev.includes(card), '每回合限一张，且本回合购买的牌不能打出')
  s.resume = s.phase
  if (card === 0) {
    p.army++
    s.phase = 'robber'
    awards(s)
  } else if (card === 1) {
    check(stock(s, p.seat).road && sites(s, p.seat, 'road').length, '没有可建的道路')
    s.free = Math.min(2, stock(s, p.seat).road)
    s.mayStop = false
    s.phase = 'free'
  } else if (card === 2) {
    let total = 0
    for (const q of s.players)
      if (q !== p) {
        total += q.hand[a.resource]
        q.hand[a.resource] = 0
      }
    p.hand[a.resource] += total
    record(s, '垄断收取 ' + total + ' 张' + goods[a.resource])
  } else {
    check(sum(a.cards) === Math.min(2, sum(s.bank)) && sum(a.cards) > 0, '请从银行选择两张资源')
    pay(s.bank, p.hand, a.cards)
    record(s, '丰收获得' + items(a.cards))
  }
  p.dev.splice(p.dev.indexOf(card), 1)
  s.played = true
  record(s, p.seat + ' 席打出「' + cards[card] + '」')
}
function end(s, p) {
  check(s.phase === 'action', '请完成当前步骤')
  p.dev.push(...p.fresh)
  p.fresh = []
  delete p.quoted
  s.played = false
  if (s.second && s.turn === s.main) s.turn = s.second
  else {
    const n = s.players.length,
      i = (s.players.findIndex((q) => q.seat === s.main) + 1) % n
    s.main = s.turn = s.players[i].seat
    if (s.second) s.second = s.players[(i + 3) % n].seat
    s.round++
    s.phase = 'roll'
    s.roll = []
    s.payouts = []
  }
}
export function resolveRoll(s, roll) {
  s.roll = roll
  const total = sum(roll)
  if (total === 7) {
    s.resume = 'action'
    s.phase = s.players.some(shortage) ? 'discard' : 'robber'
  } else {
    produce(s, total)
    s.phase = 'action'
  }
  record(s, s.turn + ' 席掷出 ' + roll.join(' + ') + ' = ' + total)
}
function move(s, p, a, hostSeat) {
  switch (a.type) {
    case 'start':
      check(s.phase === 'map')
      check(!p.bot && hostSeat > 0 && hostSeat === p.seat, '请由已入座的房主选择开局')
      if (a.first !== undefined)
        check(
          a.mode === 'fixed' && s.players.length <= 4 && player(s, a.first),
          '先手须是基础新手局的在座玩家',
        )
      openIsland(s, a.mode, a.first ?? p.seat)
      awards(s)
      record(s, (a.mode === 'fixed' ? '新手版图' : '随机版图') + ' · ' + s.turn + ' 席先手')
      return
    case 'offer':
    case 'answer':
    case 'bank':
      return trade(s, p, a)
    case 'discard':
      return discard(s, p, a.cards)
  }
  check(p.seat === s.turn, '请等待自己的回合')
  s.offers = []
  switch (a.type) {
    case 'roll':
      check(s.phase === 'roll', '现在不能掷骰')
      return resolveRoll(s, dice())
    case 'robber': {
      check(s.phase === 'robber' && a.at < s.land.length && a.at !== s.robber, '必须移动到另一地块')
      s.robber = a.at
      record(s, p.seat + ' 席移动了强盗')
      const ids = victims(s)
      if (!ids.length) s.phase = s.resume
      else if (ids.length === 1) steal(s, ids[0])
      else s.phase = 'steal'
      return
    }
    case 'steal': {
      check(s.phase === 'steal' && victims(s).includes(a.from), '不能抽取该玩家')
      return steal(s, a.from)
    }
    case 'finishRoads':
      check(s.phase === 'free' && s.mayStop, '修完第一段才可放弃第二段')
      s.free = 0
      s.mayStop = false
      s.phase = s.resume
      record(s, p.seat + ' 席放弃第二段免费道路')
      return
    case 'build':
      return build(s, p, a)
    case 'buy': {
      check(s.phase === 'action' && s.deck.length, '当前不能购买发展卡')
      pay(p.hand, s.bank, costs.dev)
      const id = s.deck.pop()
      p.fresh.push(id)
      s.notices[p.seat] = '购得「' + cards[id] + '」'
      record(s, p.seat + ' 席购买了发展卡')
      return
    }
    case 'end':
      return end(s, p)
    default:
      return play(s, p, a)
  }
}
function reduce(s, { seat, action: a, hostSeat }) {
  const p = player(s, seat)
  check(p && !s.winner, '本局已结束或未入座')
  if (move(s, p, a, hostSeat)) return { private: true }
  s.event++
  const current = player(s, s.turn)
  if (current && points(s, current, true) >= 10) {
    s.winner = s.turn
    s.phase = 'done'
    s.offers = []
    const revealed = current.dev
      .concat(current.fresh)
      .filter((c) => c >= 4)
      .map((c) => cards[c])
    if (revealed.length) record(s, current.seat + ' 席亮出' + revealed.join('、'))
    record(s, s.turn + ' 席以 ' + points(s, current, true) + ' 胜利点赢得本局')
    return { scores: s.players.map((q) => points(s, q, true)) }
  }
  return {}
}
function project(s, seat) {
  const p = player(s, seat)
  const {
    turn,
    main,
    second,
    round,
    mode,
    winner,
    phase,
    land,
    numbers,
    robber,
    ports,
    houses,
    cities,
    roads,
    inactive,
    bank,
    army,
    longest,
    roll,
    played,
    free,
    anchor,
    history,
    offers,
    payouts,
    event,
  } = s
  return {
    turn,
    main,
    second,
    round,
    mode,
    winner,
    phase,
    land,
    numbers,
    robber,
    ports,
    houses,
    cities,
    roads,
    inactive,
    bank,
    army,
    longest,
    roll,
    played,
    free,
    mayStop: !!s.mayStop,
    anchor,
    history,
    offers,
    payouts,
    event,
    remaining: s.draft.length,
    deck: s.deck.length,
    players: s.players.map((q) => ({
      seat: q.seat,
      ...(q.bot ? { bot: true } : {}),
      color: q.color,
      army: q.army,
      length: q.length,
      count: sum(q.hand),
      backs: q.dev.length + q.fresh.length,
      points: points(s, q, !!winner),
      ...(winner ? { revealed: q.dev.concat(q.fresh) } : {}),
    })),
    mine: p
      ? {
          hand: p.hand,
          ...(p.quoted ? { quoted: true } : {}),
          dev: p.dev,
          fresh: p.fresh,
          points: points(s, p, true),
          discard: phase === 'discard' && !s.discards[seat] ? shortage(p) : 0,
          notice: s.notices[seat] ?? '',
        }
      : null,
  }
}
export default { min: 3, max: 6, setup, action, view, reduce, project, bot }
