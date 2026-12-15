import { num, rank, suit, sichuan, remove, unique, wildcard, modes, sorted } from './tiles.js'
import { active, around, next, remaining, onKong, draw, finishWins, log, pay, deal } from './round.js'
import { decompose, jokerShape } from './shape.js'
import { initial, score, waits } from './score.js'
import { ensure } from './runtime.js'
const pass = { type: 'pass' }
const locked = (p) => !!(p.ready || p.wins.length || p.locked)
const sequence = (t) => [t, t + 1, t + 2]
const change = (p, a, from) => {
  const { type, tile: t } = a
  if (type === 'add') {
    const g = p.melds.find((g) => g.type === 'pong' && g.tiles[0] === t)
    remove(p.hand, t)
    g.type = 'add'
    g.tiles.push(t)
    return
  }
  const tiles = type === 'chi' ? sequence(a.start) : Array(type === 'pong' ? 3 : 4).fill(t)
  const used = [...tiles]
  if (type !== 'hidden') remove(used, t)
  const missed = type === 'pong' && num(p.hand, t) === 3
  for (const u of used) remove(p.hand, u)
  p.melds.push({ type, tiles, from, missed })
}
function kongOptions(s, p, a, from) {
  const m = s.mode
  if (remaining(s) < (m === 'tw' ? 2 : 1)) return []
  if (m !== 'cs' && !locked(p)) return [a]
  if (p.locked || (m === 'tw' && p.ready)) return []
  const after = structuredClone(p)
  change(after, a, from)
  const w = waits(s, after)
  if (m === 'cs') return w.length && remaining(s) >= 2 ? [a, { ...a, flip: true }] : [a]
  if (s.drawn !== a.tile) return []
  if (a.type === 'add') return [a]
  const before = { ...p, hand: p.hand.slice(0, -1) }
  if (!w.length || waits(s, before).join() !== w.join()) return []
  if (
    m === 'duo' &&
    w.some((t) => decompose([...before.hand, t]).some((split) => !split.sets.includes(a.tile)))
  )
    return []
  return [a]
}
function responses(s, i) {
  const { mode: m, offer: o, players } = s,
    p = players[i],
    rob = o.kind === 'rob',
    flip = o.kind === 'flip'
  if (i === o.from || !active(s, i)) return []
  const picks = []
  for (const t of unique(o.tiles)) {
    const win = { type: 'hu', tile: t }
    const furiten = m === 'duo' && (p.temp || p.permanent || waits(s, p).some((x) => p.river.includes(x)))
    const noRon =
      (['gd', 'red'].includes(m) && !rob) ||
      m === 'hz' ||
      (m === 'sx' && p.pass.includes(t)) ||
      furiten ||
      p.water
    if (!noRon && score(s, p, t, { rob, flip, last: remaining(s) === 0 && !rob })) {
      if (p.ready && m === 'tw') return [win]
      picks.push(win)
    }
    if (!remaining(s) || rob || flip || locked(p) || t === wildcard(m) || suit(t) === p.miss || m === 'duo')
      continue
    if (
      m === 'hz' &&
      (p.float ||
        (i !== s.dealer && o.from !== s.dealer && p.melds.filter((g) => g.from === o.from).length >= 2))
    )
      continue
    const n = num(p.hand, t)
    if (n === 3) picks.push(...kongOptions(s, p, { type: 'kong', tile: t }, o.from))
    if (p.noPong.includes(t) || (s.floating && s.floating !== i)) continue
    if (n >= 2) picks.push({ type: 'pong', tile: t })
    if (['classic', 'cs', 'tw', 'hz'].includes(m) && i === next(s, o.from) && t < 27) {
      for (let start = t - 2; start <= t; start++) {
        if (sequence(start).every((x) => suit(x) === suit(t) && (x === t || p.hand.includes(x))))
          picks.push({ type: 'chi', tile: t, start })
      }
    }
  }
  return picks.length ? [...picks, pass] : []
}
export function legal(s, i) {
  const p = s.players[i],
    m = s.mode
  if (!p || s.pending[i] || s.phase === 'done') return []
  if (s.phase === 'choose')
    return i === s.turn
      ? modes(s.seats.length).flatMap((mode) => [1, 4].map((limit) => ({ type: 'start', mode, limit })))
      : []
  if (s.phase === 'between') return [{ type: 'next' }]
  if (s.phase === 'swap') {
    const h = sorted(p.hand),
      map = new Map()
    for (let x = 0; x < h.length; x++)
      for (let y = x + 1; y < h.length; y++)
        for (let z = y + 1; z < h.length; z++) {
          const tiles = [h[x], h[y], h[z]]
          if (suit(h[x]) === suit(h[z])) map.set(tiles.join(), { type: 'swap', tiles })
        }
    return [...map.values()]
  }
  if (s.phase === 'miss') return [0, 1, 2].map((tile) => ({ type: 'miss', tile }))
  if (s.phase === 'open') return initial(p.hand).length ? [{ type: 'reveal' }, pass] : []
  if (s.phase === 'early') return i !== s.dealer && waits(s, p).length ? [{ type: 'ready' }, pass] : []
  if (s.phase === 'reply') return responses(s, i)
  if (s.turn !== i) return []
  if (s.phase === 'flip') {
    const ok = unique(s.offer.tiles)
      .filter((t) => score(s, p, t, { self: true, flip: true }))
      .map((tile) => ({ type: 'hu', tile }))
    return ok.length ? [...ok, pass] : []
  }
  const opts = [],
    t = s.drawn
  if (t !== null && !p.water && score(s, p, t, { self: true, last: !remaining(s) })) {
    opts.push({ type: 'hu', tile: t })
    if (m === 'tw' && p.ready) return opts
  }
  if (t !== null) {
    for (const tile of unique(p.hand)) {
      if (tile === wildcard(m) || suit(tile) === p.miss) continue
      if (num(p.hand, tile) === 4) opts.push(...kongOptions(s, p, { type: 'hidden', tile }, i))
      if (
        !p.float &&
        p.melds.some((g) => g.type === 'pong' && g.tiles[0] === tile && !(m === 'sx' && g.missed))
      ) {
        opts.push(...kongOptions(s, p, { type: 'add', tile }, i))
      }
    }
  }
  const hand = unique(p.hand),
    forced = hand.filter((x) => suit(x) === p.miss)
  const discards = locked(p) || (m === 'cs' && !remaining(s)) ? [t] : forced.length ? forced : hand
  for (const tile of discards) {
    opts.push({ type: 'discard', tile })
    if (
      !p.ready &&
      ((m === 'duo' && remaining(s) > 0) || (m === 'tw' && !s.called && p.draws <= 2 && !p.water))
    ) {
      const h = [...p.hand]
      remove(h, tile)
      const listening = waits(s, { ...p, hand: h })
      // A discarded winning tile would put this player in 過水. A declared
      // ready hand must take every win, so do not offer that contradiction.
      if (listening.length && !(m === 'tw' && opts.some((a) => a.type === 'hu') && listening.includes(tile)))
        opts.push({ type: 'listen', tile })
    }
  }
  return opts
}
function completeMeld(s, i, a, from) {
  const p = s.players[i]
  if (i !== from) s.players[from].river.pop()
  change(p, a, from)
  s.called = true
  s.pending = {}
  s.offer = null
  s.drawn = null
  s.turn = i
  s.phase = 'play'
  s.kong = false
  for (const j of s.seats) s.players[j].flash = false
  log(
    s,
    i,
    { chi: '吃', pong: '碰', kong: '明杠', hidden: '暗杠', add: '补杠' }[a.type],
    a.type === 'hidden' ? -1 : a.tile,
  )
  if (!['chi', 'pong'].includes(a.type)) onKong(s, i, a.type, from, a.flip)
}
function advance(s) {
  // Actions remain private until the last eligible response. Never mutate
  // another view (including the spectator's) on an intermediate reply.
  while (['swap', 'miss', 'open', 'early', 'reply', 'flip', 'between'].includes(s.phase)) {
    if (s.seats.some((i) => legal(s, i).length)) return
    const batch = s.pending
    s.pending = {}
    if (s.phase === 'between') {
      deal(s)
      continue
    }
    if (s.phase === 'flip') {
      s.phase = 'reply'
      continue
    }
    const { players: p, seats } = s
    if (s.phase === 'reply') {
      const { from, kind, tiles, flip } = s.offer,
        t = tiles[0]
      const moves = around(s, from)
        .filter((j) => batch[j])
        .map((seat) => ({ ...batch[seat], seat }))
      for (const a of moves) {
        const player = p[a.seat],
          options = responses(s, a.seat)
        if (a.type !== 'hu' && options.some((x) => x.type === 'hu')) {
          if (s.mode === 'sx') player.pass.push(t)
          if (s.mode === 'tw') player.water = true
          if (s.mode === 'duo') {
            player.temp = true
            if (player.ready) player.permanent = true
          }
        }
        if (['sx', 'tw'].includes(s.mode) && a.type === 'pass' && options.some((x) => x.type === 'pong'))
          player.noPong.push(t)
      }
      const wins = moves.filter((a) => a.type === 'hu')
      if (wins.length) {
        finishWins(
          s,
          from,
          sichuan(s.mode) || ['cs', 'sx'].includes(s.mode) ? wins : wins.slice(0, 1),
          kind === 'flip',
        )
        continue
      }
      const meld = moves.find((a) => ['kong', 'pong'].includes(a.type)) || moves.find((a) => a.type === 'chi')
      if (meld) completeMeld(s, meld.seat, meld, from)
      else if (kind === 'rob') completeMeld(s, from, { type: 'add', tile: t, flip }, from)
      else draw(s, next(s, from))
      continue
    }
    if (s.phase === 'swap') {
      for (const i of seats) for (const t of batch[i].tiles) remove(p[i].hand, t)
      for (const i of seats) p[next(s, i)].hand.push(...batch[i].tiles)
      s.phase = 'miss'
      s.drawn = p[s.dealer].hand.at(-1)
      log(s, 0, '换三张')
    } else {
      for (const i of seats) {
        const a = batch[i]
        if (a?.type === 'miss') p[i].miss = a.tile
        if (a?.type === 'ready') {
          p[i].ready = 16
          log(s, i, '听牌')
        }
        if (a?.type === 'reveal') {
          const pl = p[i]
          pl.initial = initial(pl.hand)
          pl.shown = pl.hand.filter((t) =>
            pl.initial.some((name) =>
              name === '四喜' ? num(pl.hand, t) === 4 : name === '六六顺' ? num(pl.hand, t) >= 3 : true,
            ),
          )
          for (const name of pl.initial)
            for (const j of around(s, i)) pay(s, j, i, 1 + Number(s.dealer === j || i === s.dealer), name)
          log(s, i, '起手胡')
        }
      }
      if (s.phase === 'miss') log(s, 0, '定缺')
      s.phase = 'play'
    }
  }
}
export function reduce(s, { seat: i, action: a }, rand) {
  ensure(s.seats.includes(i) && s.phase !== 'done', 'OUT_OF_TURN', '本席不可操作')
  if (a.type === 'chat' || a.type === 'quick') {
    const text = a.type === 'chat' ? a.text.trim() : ''
    ensure(a.type === 'quick' || text.length > 0, 'INVALID', '请输入聊天内容')
    log(s, i, '聊天', -1, text, a.voice ?? -1)
    return {}
  }
  const match = legal(s, i).find(
    (x) =>
      Object.keys(x).length === Object.keys(a).length &&
      Object.keys(x).every((k) => JSON.stringify(x[k]) === JSON.stringify(a[k])),
  )
  ensure(match, 'OUT_OF_TURN', '此时不能执行该操作')
  const t = a.tile,
    p = s.players[i],
    m = s.mode
  if (a.type === 'start') {
    s.mode = a.mode
    s.limit = a.limit
    deal(s, rand)
  } else if (['reply', 'swap', 'miss', 'open', 'early', 'between'].includes(s.phase)) {
    s.pending[i] = a
    if (s.seats.some((j) => legal(s, j).length)) return { private: true }
  } else if (a.type === 'hu') finishWins(s, i, [{ seat: i, tile: t }], s.phase === 'flip')
  else if (s.phase === 'flip') s.phase = 'reply'
  else if (a.type === 'hidden' || (a.type === 'add' && m === 'hz')) completeMeld(s, i, a, i)
  else if (a.type === 'add') {
    s.offer = { kind: 'rob', from: i, tiles: [t], flip: !!a.flip }
    s.phase = 'reply'
  } else {
    const canWin = m === 'tw' && legal(s, i).some((x) => x.type === 'hu')
    remove(p.hand, t)
    if (m === 'tw' && (canWin || p.water)) p.water = waits(s, p).includes(t)
    if (m === 'hz') {
      const rest = p.hand.slice()
      if (rest.includes(33)) remove(rest, 33)
      if (t === 33 && p.hand.includes(33) && jokerShape(rest, 33, false)) {
        p.float++
        s.floating = i
        log(s, i, '飘财')
      } else p.float = 0
    }
    p.river.push(t)
    s.discards++
    s.drawn = null
    p.flash = false
    if (a.type === 'listen') {
      p.ready = m === 'tw' ? (s.discards === 1 ? 16 : 8) : p.river.length === 1 && !s.called ? 2 : 1
      p.flash = m === 'duo'
      log(s, i, '听牌')
    }
    log(s, i, '出牌', t)
    s.offer = { kind: 'discard', from: i, tiles: [t], flip: false }
    s.phase = 'reply'
  }
  advance(s)
  return s.phase === 'done' ? { scores: s.seats.map((i) => s.players[i].score) } : {}
}
