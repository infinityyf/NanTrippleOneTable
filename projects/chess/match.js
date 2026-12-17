import { start, legal, advance, notation, checked, key, ending } from './position.js'

export const create = (seats = [1, 2]) => {
  const pos = start()
  return { ...pos, seats, check: false, messages: [], history: [], keys: [key(pos)], result: null }
}
export function apply(s, seat, action) {
  const fail = (code, message) => {
    throw Object.assign(Error(message), { code, rejected: true })
  }
  const who = s.seats.indexOf(seat)
  if (s.result || who < 0) fail('FORBIDDEN', '当前无法操作')
  if (action.type === 'say') {
    const text = action.text.trim()
    if (!text || text.length > 120) fail('INVALID', '请填写 1 到 120 个字符')
    s.messages.push({ seat, text })
    if (s.messages.length > 40) s.messages.shift()
    return {}
  }
  if (action.type === 'resign') {
    s.result = { winner: 1 - who, why: '认输' }
  } else {
    if (who !== s.turn) fail('OUT_OF_TURN', '还未轮到你')
    const moves = legal(s)
    const m = moves.find((q) => q.from === action.from && q.to === action.to && q.promote === action.promote)
    if (!m) fail('INVALID_MOVE', '这一步不符合行棋规则')
    const taken =
      s.board[m.from].toLowerCase() === 'p' && m.to === s.ep ? (s.turn ? 'P' : 'p') : s.board[m.to]
    let text = notation(s, m, moves)
    Object.assign(s, advance(s, m))
    s.check = checked(s)
    const replies = legal(s)
    if (s.check) text += replies.length ? '+' : '#'
    s.history.push({ ...m, text, taken, check: s.check })
    const hash = key(s, replies)
    s.keys.push(hash)
    const occurrences = []
    for (let i = s.keys.length - 1; i >= 0; i -= 2) if (s.keys[i] === hash) occurrences.push(i)
    s.result =
      ending(s, replies, occurrences.reverse()) ??
      (s.history.length >= 2048 ? { winner: -1, why: '达到对局步数上限' } : null)
  }
  if (!s.result) return {}
  return { scores: s.result.winner === -1 ? [1, 1] : s.seats.map((_, i) => (s.result.winner === i ? 2 : 0)) }
}
// Replay from an immutable move list so review never changes the live game.
export function replay(history, n) {
  let s = start()
  for (let k = 0; k < n; k++) s = advance(s, history[k])
  return { ...s, history: history.slice(0, n), check: checked(s) }
}
