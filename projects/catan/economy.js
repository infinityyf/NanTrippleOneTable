import { randomInt } from 'node:crypto'
import { goods, enough, blank, sum, rates, player, shape, items } from './board.js'
import { ensure } from './runtime.js'

export const check = (ok, msg = '当前不能这样操作') => ensure(ok, 'INVALID', msg)
export function record(s, text) {
  s.history.unshift(text)
  s.history.length = Math.min(s.history.length, 36)
}
export function pay(from, to, price) {
  check(enough(from, price), '资源不足')
  price.forEach((v, i) => {
    from[i] -= v
    to[i] += v
  })
}
export function produce(s, total) {
  const due = s.players.map(() => blank())
  shape(s).tiles.forEach((t, i) => {
    if (i === s.robber || s.numbers[i] !== total) return
    for (const v of t.vs) {
      const who = s.players.findIndex((p) => p.seat === s.houses[v])
      if (who >= 0) due[who][s.land[i]] += s.cities[v] ? 2 : 1
    }
  })
  goods.forEach((name, i) => {
    const owed = due.filter((a) => a[i] > 0)
    if (sum(owed.map((a) => a[i])) <= s.bank[i]) return
    if (owed.length === 1) owed[0][i] = s.bank[i]
    else for (const a of owed) a[i] = 0
    record(s, name + '库存不足，' + (owed.length === 1 ? '发放余量' : '本次不发放'))
  })
  s.payouts = []
  s.players.forEach((p, i) => {
    if (!sum(due[i])) return
    pay(s.bank, p.hand, due[i])
    s.payouts.push({ seat: p.seat, cards: due[i] })
  })
  if (s.payouts.length) record(s, s.payouts.map((row) => row.seat + '席获得' + items(row.cards)).join('，'))
  else record(s, '本次没有产出')
}
export function shortage(p) {
  const count = sum(p.hand)
  return count > 7 ? Math.floor(count / 2) : 0
}
// While discards are being chosen, no aggregate or other player's view changes.
export function discard(s, p, cards) {
  check(s.phase === 'discard' && shortage(p) && !s.discards[p.seat], '无需弃牌')
  check(sum(cards) === shortage(p) && enough(p.hand, cards), '请选择应弃的资源数量')
  s.discards[p.seat] = cards
  if (s.players.some((q) => shortage(q) && !s.discards[q.seat])) return true
  for (const q of s.players) if (s.discards[q.seat]) pay(q.hand, s.bank, s.discards[q.seat])
  s.discards = {}
  s.phase = 'robber'
  record(s, '弃牌完成，轮到 ' + s.turn + ' 席移动强盗')
  return false
}
export function steal(s, from) {
  const target = player(s, from),
    thief = player(s, s.turn)
  if (!sum(target.hand)) {
    record(s, from + ' 席没有资源卡，本次未抽取')
    s.phase = s.resume
    return
  }
  let pick = randomInt(sum(target.hand))
  const r = target.hand.findIndex((n) => (pick -= n) < 0)
  target.hand[r]--
  thief.hand[r]++
  s.notices[from] = s.turn + ' 席抽走了你的 1 张' + goods[r]
  s.notices[s.turn] = '从 ' + from + ' 席抽到 1 张' + goods[r]
  record(s, s.turn + ' 席从 ' + from + ' 席抽走了 1 张资源卡')
  s.phase = s.resume
}
export function trade(s, p, a) {
  const { seat, hand } = p
  check(s.phase === 'action', '请在行动阶段交易')
  if (a.type === 'bank') {
    check(seat === s.turn && a.give !== a.take, '只能兑换不同的资源')
    const rate = rates(s, seat)[a.give]
    check(hand[a.give] >= rate && s.bank[a.take] > 0, '手牌或银行库存不足')
    hand[a.give] -= rate
    s.bank[a.give] += rate
    hand[a.take]++
    s.bank[a.take]--
    record(s, seat + ' 席用 ' + rate + ' 张' + goods[a.give] + '兑换 1 张' + goods[a.take])
    s.offers = []
    return
  }
  check(s.turn === s.main, '副回合不能与玩家交易')
  if (a.type === 'offer') {
    check(
      a.to !== seat && (!a.to || player(s, a.to)) && (seat === s.turn || a.to === s.turn),
      '交易必须有主回合玩家参与',
    )
    check(sum(a.give) && sum(a.take) && a.give.every((n, i) => !n || !a.take[i]), '必须互换不同种类的资源')
    check(enough(hand, a.give), '没有足够的资源报价')
    if (p.bot && seat === s.turn) p.quoted = true
    s.offers = s.offers.filter((o) => o.from !== seat)
    s.offers.push({ id: ++s.serial, from: seat, to: a.to, give: a.give, take: a.take, declined: [] })
    return
  }
  const o = s.offers.find((o) => o.id === a.id)
  check(o && !o.declined.includes(seat), '报价已失效')
  if (o.from === seat) {
    check(!a.accept, '不能接受自己的报价')
    s.offers = s.offers.filter((t) => t !== o)
    return
  }
  check(!o.to || o.to === seat, '报价对象不符')
  if (!a.accept) {
    o.declined.push(seat)
    if (o.to || o.declined.length === s.players.length - 1) s.offers = s.offers.filter((t) => t !== o)
    return
  }
  const seller = player(s, o.from)
  check(seat === s.turn || seller.seat === s.turn)
  check(enough(hand, o.take) && enough(seller.hand, o.give), '交易资源不足')
  pay(hand, seller.hand, o.take)
  pay(seller.hand, hand, o.give)
  record(s, seat + ' 席与 ' + seller.seat + ' 席达成交易')
  s.offers = []
}
