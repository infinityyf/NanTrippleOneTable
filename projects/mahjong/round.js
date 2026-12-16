import { randomInt } from 'node:crypto'
import { range, sichuan, sorted, unique, num, remove, kinds, rank, suit, terminal } from './tiles.js'
import { score, waits } from './score.js'

export function around(s, seat) {
  const i = s.seats.indexOf(seat)
  return s.seats.slice(i + 1).concat(s.seats.slice(0, i))
}
export const active = (s, i) => s.mode !== 'battle' || !s.players[i].wins.length
export const next = (s, i) => around(s, i).find((j) => active(s, j))
export const remaining = (s) => Math.max(0, s.wall.length - s.dead)
export function log(s, seat, kind, tile = -1, text = '', voice = -1) {
  s.events.push({ id: ++s.serial, seat, kind, tile, text, voice })
  if (s.events.length > 60) s.events.shift()
}
export function pay(s, from, to, points, why) {
  if (from === to || points === 0) return
  s.players[from].score -= points
  s.players[to].score += points
  s.bills.push({ from, to, points, why })
}
export function end(s, reason) {
  const { players: p, seats, mode: m, dealer: d } = s
  if (reason === '流局' && sichuan(m)) {
    const live = seats.filter((i) => active(s, i))
    const pigs = live.filter((i) => p[i].hand.some((t) => suit(t) === p[i].miss))
    const rest = live.filter((i) => !pigs.includes(i))
    for (const i of pigs) for (const j of rest) pay(s, i, j, 16, '查花猪')
    const value = (i) => Math.max(0, ...waits(s, p[i]).map((t) => score(s, p[i], t, { check: true }).value))
    const prices = Object.fromEntries(rest.map((i) => [i, value(i)]))
    for (const i of rest)
      if (!prices[i]) for (const j of rest) if (prices[j]) pay(s, i, j, prices[j], '查大叫')
  }
  if (reason === '流局' && m === 'duo') {
    for (const i of seats)
      if (p[i].river.length && p[i].river.every(terminal))
        pay(s, next(s, i), i, i === d ? 12000 : 8000, '流局满贯')
  }
  const winner = s.first
  s.nextDealer = winner || d
  if (m === 'tw' || m === 'classic')
    s.nextDealer = (winner && winner !== d) || reason === '四杠牌' ? around(s, d)[0] : d
  if (m === 'duo' && !winner && !waits(s, p[d]).length) s.nextDealer = around(s, d)[0]
  s.reason = reason
  s.phase = s.round === s.limit ? 'done' : 'between'
  s.turn = null
  s.offer = null
  s.pending = {}
  s.drawn = null
  log(s, 0, reason)
}
function flower(s, i, t) {
  const p = s.players[i]
  p.flowers.push(t)
  log(s, i, '补花', t)
  const seven = around(s, i).find((j) => s.players[j].flowers.length === 7)
  if (!seven && p.flowers.length < 8) return false
  const winner = seven || i,
    tag = seven ? '七抢一' : '八仙过海'
  for (const from of seven ? [i] : around(s, i)) pay(s, from, winner, 110 + bonus(s, from, winner), tag)
  s.first = winner
  s.players[winner].wins.push(t)
  end(s, tag)
  return true
}
export function draw(s, i, kong = false) {
  s.turn = i
  s.phase = 'play'
  s.offer = null
  s.drawn = null
  s.kong = kong
  const p = s.players[i]
  p.pass = []
  p.noPong = []
  p.temp = false
  if (s.floating === i) s.floating = null
  let tail = kong && s.mode !== 'duo'
  while (remaining(s)) {
    const t = tail ? s.wall.pop() : s.wall.shift()
    if (t >= 34) {
      if (flower(s, i, t)) return
      tail = true
      continue
    }
    p.hand.push(t)
    p.draws++
    s.drawn = t
    log(s, i, '摸牌')
    return
  }
  end(s, '流局')
}
export function deck(m) {
  const tiles = kinds(m).flatMap((t) => [t, t, t, t])
  if (m === 'tw') tiles.push(...range(8).map((i) => i + 34))
  return tiles
}
export function deal(s, rand = randomInt) {
  const { mode: m, seats } = s
  const dealer = s.nextDealer ?? (m === 'sx' ? seats[0] : seats[rand(seats.length)])
  const players = {}
  for (const seat of seats) {
    const score = s.players[seat]?.score ?? 0
    players[seat] = {
      seat,
      score,
      start: score,
      hand: [],
      melds: [],
      river: [],
      flowers: [],
      wins: [],
      ready: 0,
      miss: -1,
      pass: [],
      noPong: [],
      water: false,
      draws: 0,
      float: 0,
      locked: false,
      flash: false,
      temp: false,
      shown: [],
      initial: [],
    }
  }
  const wall = deck(m)
  for (let j = wall.length - 1; j > 0; --j) {
    const i = rand(j + 1)
    ;[wall[i], wall[j]] = [wall[j], wall[i]]
  }
  Object.assign(s, {
    wall,
    players,
    dealer,
    streak: s.dealer === dealer ? s.streak + 1 : 0,
    nextDealer: null,
    dead: m === 'tw' ? 16 : 0,
    round: s.round + 1,
    discards: 0,
    drawn: null,
    called: false,
    turn: dealer,
    first: null,
    kong: false,
    reason: '',
    offer: null,
    pending: {},
    bills: [],
    floating: null,
    aside: [],
    bonusTiles: [],
    reserve: ['gd', 'red'].includes(m) ? wall.splice(-4) : [],
    phase: 'play',
  })
  const order = [dealer, ...around(s, dealer)]
  for (let k = 0; k < (m === 'tw' ? 4 : 3); k++)
    for (const i of order) players[i].hand.push(...wall.splice(0, 4))
  if (m !== 'tw') for (const i of order) players[i].hand.push(wall.shift())
  players[dealer].hand.push(wall.shift())
  if (m === 'tw') {
    while (order.some((i) => players[i].hand.some((t) => t >= 34))) {
      for (const i of order) {
        const p = players[i]
        for (const t of p.hand.filter((t) => t >= 34)) {
          remove(p.hand, t)
          if (flower(s, i, t)) return
          p.hand.push(wall.pop())
        }
      }
    }
  }
  s.drawn = players[dealer].hand.at(-1)
  players[dealer].draws = 1
  if (sichuan(m)) s.phase = 'swap'
  if (m === 'cs') s.phase = 'open'
  if (m === 'tw' && around(s, dealer).some((i) => waits(s, players[i]).length)) s.phase = 'early'
  log(s, 0, '开局')
}
export function onKong(s, i, type, source, flip) {
  const p = s.players[i],
    m = s.mode
  if (['battle', 'river', 'red', 'gd', 'sx'].includes(m)) {
    if (type === 'kong') pay(s, source, i, sichuan(m) ? 2 : 3, '明杠')
    else
      for (const j of around(s, i))
        if (active(s, j)) pay(s, j, i, type === 'hidden' ? 2 : 1, type === 'hidden' ? '暗杠' : '补杠')
  }
  if (m === 'tw') {
    s.dead++
    p.water = false
    if (p.melds.filter((g) => g.tiles.length === 4).length === 4) {
      for (const j of around(s, i))
        pay(s, j, i, 110 + (p.melds.every((g) => g.type === 'hidden') ? 10 : 0) + bonus(s, j, i), '四杠牌')
      s.first = i
      end(s, '四杠牌')
      return
    }
  }
  if (flip) {
    p.locked = true
    s.turn = i
    s.drawn = null
    s.kong = true
    s.offer = { kind: 'flip', from: i, tiles: s.wall.splice(-2), flip: false }
    s.aside.push(...s.offer.tiles)
    s.phase = 'flip'
    for (const t of s.offer.tiles) log(s, i, '开杠', t)
  } else draw(s, i, true)
}
function bonus(s, j, i) {
  return i === s.dealer || j === s.dealer ? (1 + 2 * s.streak) * 10 : 0
}
function billWin(s, i, from, r) {
  const { mode: m, dealer: d, players, seats, bonusTiles: birds } = s
  const hit = (t) => seats[(seats.indexOf(d) + (t < 27 ? rank(t) - 1 : t - 27)) % 4]
  const label = r.name + (from === i ? ' 自摸' : s.offer?.kind === 'rob' ? ' 抢杠胡' : ' 胡')
  const horse = m === 'gd' ? num(birds.map(hit), i) : 0
  const n = m === 'red' ? birds.filter((t) => [1, 5, 9].includes(rank(t)) || t === 31).length : 0
  const payers = around(s, i).filter((j) => active(s, j))
  if (m === 'hz') {
    const feeds = (a, b) => players[a].melds.filter((g) => g.from === b).length >= 3
    const forward = payers.find((j) => feeds(i, j))
    const reverse = payers.find((j) => feeds(j, i))
    for (const j of payers) {
      const rate = i === d || j === d ? 2 ** Math.min(s.streak + 1, 3) : 1
      pay(
        s,
        forward || reverse || j,
        i,
        r.value * rate * (reverse && !forward ? 2 : 1),
        label + (forward || reverse ? ' 承包' : ''),
      )
    }
    return
  }
  const all = from === i || m === 'sx' || m === 'gd' || m === 'red'
  for (const j of all ? payers : [from]) {
    let value = r.value,
      why = label
    if (m === 'gd') {
      value *= horse + 1
      why += ' 中马' + horse
    }
    if (m === 'red') {
      value += 2 * n
      why += ' 中鸟' + n
    }
    if (m === 'cs') {
      const count = birds.map(hit).filter((v) => v === i || v === j).length
      value = (value + Number(d === j || d === i)) * 2 ** count
      why += ' 中鸟' + count
    }
    if (m === 'tw') value += bonus(s, j, i)
    pay(s, (m === 'gd' || m === 'red') && i !== from ? from : j, i, value, why)
  }
}
export function finishWins(s, from, winners, flip = false) {
  const m = s.mode,
    p = s.players,
    firstGroup = s.first === null
  const rob = s.offer?.kind === 'rob'
  if (s.offer?.kind === 'discard') {
    // Settle the physical discard once. Each winner records a reference in wins.
    const river = p[from].river
    if (river.at(-1) !== s.offer.tiles[0]) throw Error('点炮牌与末张弃牌不符')
    s.aside.push(river.pop())
  } else if (rob) {
    const t = s.offer.tiles[0]
    remove(p[from].hand, t)
    s.aside.push(t)
  }
  if (m === 'cs') s.bonusTiles = s.wall.splice(0, 2)
  else if (['gd', 'red'].includes(m)) {
    s.bonusTiles = s.reserve
    s.reserve = []
  }
  const last = remaining(s) === 0 && s.bonusTiles.length === 0 && !rob
  for (const { seat: i, tile: t } of winners) {
    const self = i === from
    const r = score(s, p[i], t, { self, rob, flip, last })
    if (!r) throw Error('无效胡牌')
    billWin(s, i, from, r)
    p[i].wins.push(t)
    if (self && !flip) {
      remove(p[i].hand, t)
      s.aside.push(t)
    }
    s.first ??= i
    log(
      s,
      i,
      rob ? '抢杠胡' : self && (flip || (s.kong && m !== 'cs')) ? '杠上开花' : self ? '自摸' : '胡',
      t,
    )
  }
  if (winners.length > 1) {
    log(s, from, '一炮多响')
    if (m === 'cs' || (firstGroup && sichuan(m))) s.first = from
  }
  if (!sichuan(m) || s.seats.filter((j) => active(s, j)).length <= 1) return end(s, '结算')
  draw(s, next(s, winners.at(-1).seat))
}
