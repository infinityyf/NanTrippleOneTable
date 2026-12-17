export const cols = 8,
  rows = 8,
  sides = ['白方', '黑方']
export const glyph = {
  K: '王',
  Q: '后',
  N: '马',
  B: '象',
  R: '车',
  P: '兵',
  k: '王',
  q: '后',
  n: '马',
  b: '象',
  r: '车',
  p: '兵',
}
export const worth = { k: 20000, q: 930, r: 510, n: 320, b: 330, p: 100 }
export function start() {
  return {
    board: [...('rnbqkbnrpppppppp' + '.'.repeat(32) + 'PPPPPPPPRNBQKBNR')],
    turn: 0,
    castle: 'KQkq',
    ep: -1,
    quiet: 0,
  }
}
export const color = (p) => (p === '.' ? -1 : p < 'a' ? 0 : 1)
export const square = (i) => 'abcdefgh'[i % 8] + (8 - (i >> 3))
// En passant changes repetition identity only when a legal capture exists.
export const key = (s, moves) =>
  s.board.join('') +
  s.turn +
  s.castle +
  (s.ep >= 0 && (moves ?? legal(s)).some((m) => m.to === s.ep && s.board[m.from].toLowerCase() === 'p')
    ? s.ep
    : '-')
const dirs = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
]
const knights = dirs.slice(4).flatMap(([x, y]) => [
  [x * 2, y],
  [x, y * 2],
])
const inside = (x, y) => x >= 0 && x < 8 && y >= 0 && y < 8
export function checked({ board: b, turn }, c = turn, i = b.indexOf(c ? 'k' : 'K')) {
  const x = i % 8,
    y = i >> 3
  for (const [dx, dy] of knights)
    if (inside(x + dx, y + dy) && b[i + dx + 8 * dy] === (c ? 'N' : 'n')) return true
  for (const [dx, dy] of dirs) {
    for (let a = x + dx, h = y + dy; inside(a, h); a += dx, h += dy) {
      const p = b[a + h * 8]
      if (p === '.') continue
      if (color(p) === c) break
      const role = p.toLowerCase()
      if (role === 'q' || role === (dx && dy ? 'b' : 'r')) return true
      if (a === x + dx && h === y + dy && (role === 'k' || (role === 'p' && dx && dy === (c ? 1 : -1))))
        return true
      break
    }
  }
  return false
}
const rights = { 0: 'q', 7: 'k', 56: 'Q', 63: 'K' }
export function advance(s, { from, to, promote }) {
  const b = s.board.slice(),
    p = b[from],
    pawn = p.toLowerCase() === 'p'
  let castle = s.castle
  if (pawn && to === s.ep) b[to + (s.turn ? -8 : 8)] = '.'
  if (p.toLowerCase() === 'k') {
    castle = castle.replace(s.turn ? /[kq]/g : /[KQ]/g, '')
    if (Math.abs(from - to) === 2) {
      const rook = to > from ? from + 3 : from - 4
      b[(from + to) / 2] = b[rook]
      b[rook] = '.'
    }
  }
  for (const i of [from, to]) if (rights[i]) castle = castle.replace(rights[i], '')
  b[from] = '.'
  b[to] = promote ? (s.turn ? promote : promote.toUpperCase()) : p
  return {
    board: b,
    turn: 1 - s.turn,
    castle,
    ep: pawn && Math.abs(to - from) === 16 ? (to + from) / 2 : -1,
    quiet: pawn || s.board[to] !== '.' ? 0 : s.quiet + 1,
  }
}
export function legal(s) {
  const moves = [],
    b = s.board,
    c = s.turn
  for (let from = 0; from < 64; from++) {
    const p = b[from]
    if (color(p) !== c) continue
    const x = from % 8,
      y = from >> 3,
      role = p.toLowerCase()
    function add(to) {
      if (color(b[to]) === c || b[to].toLowerCase() === 'k') return false
      const m = { from, to }
      if (checked(advance(s, m), c)) return false
      if (role === 'p' && (to < 8 || to >= 56)) for (const promote of 'qrbn') moves.push({ ...m, promote })
      else moves.push(m)
      return true
    }
    if (role === 'p') {
      const dy = c ? 1 : -1,
        t = from + 8 * dy
      if (b[t] === '.') {
        add(t)
        if (y === (c ? 1 : 6) && b[t + 8 * dy] === '.') add(t + 8 * dy)
      }
      for (const dx of [-1, 1])
        if (inside(x + dx, y + dy) && (color(b[t + dx]) === 1 - c || t + dx === s.ep)) add(t + dx)
    } else if (role === 'n' || role === 'k') {
      for (const [dx, dy] of role === 'n' ? knights : dirs)
        if (inside(x + dx, y + dy)) add(from + dx + 8 * dy)
      if (role === 'k' && from === (c ? 4 : 60) && s.castle && !checked(s)) {
        for (const d of [1, -1]) {
          const rook = from + (d === 1 ? 3 : -4)
          if (
            s.castle.includes(rights[rook]) &&
            b[rook] === (c ? 'r' : 'R') &&
            b[from + d] === '.' &&
            b[from + 2 * d] === '.' &&
            (d === 1 || b[from - 3] === '.') &&
            !checked(advance(s, { from, to: from + d }), c)
          )
            add(from + 2 * d)
        }
      }
    } else {
      for (const [dx, dy] of dirs) {
        if ((role === 'b' && (!dx || !dy)) || (role === 'r' && dx && dy)) continue
        for (let a = x + dx, h = y + dy; inside(a, h); a += dx, h += dy) {
          add(a + 8 * h)
          if (b[a + 8 * h] !== '.') break
        }
      }
    }
  }
  return moves
}
export function notation(s, m, moves) {
  const { from, to, promote } = m,
    p = s.board[from],
    t = p.toUpperCase()
  if (t === 'K' && Math.abs(to - from) === 2) return to > from ? 'O-O' : 'O-O-O'
  const capture = s.board[to] !== '.' || (t === 'P' && to === s.ep)
  let head = t === 'P' ? (capture ? square(from)[0] : '') : t
  const other = moves.filter((o) => o.from !== from && o.to === to && s.board[o.from] === p)
  if (t !== 'P' && other.length)
    head += !other.some((o) => o.from % 8 === from % 8)
      ? square(from)[0]
      : !other.some((o) => o.from >> 3 === from >> 3)
        ? square(from)[1]
        : square(from)
  return head + (capture ? 'x' : '') + square(to) + (promote ? '=' + promote.toUpperCase() : '')
}
export function ending(s, replies, occurrences) {
  if (!replies.length) return s.check ? { winner: 1 - s.turn, why: '将死' } : { winner: -1, why: '无子可动' }
  const army = s.board.join('').replace(/[.kK]/g, '').toLowerCase()
  if (
    !army ||
    army === 'n' ||
    (/^b+$/.test(army) &&
      new Set(s.board.flatMap((p, i) => (p.toLowerCase() === 'b' ? [(i + (i >> 3)) % 2] : []))).size === 1)
  )
    return { winner: -1, why: '子力不足' }
  if (occurrences.length >= 3) return { winner: -1, why: '三次重复局面' }
  if (s.quiet >= 100) return { winner: -1, why: '五十回合规则' }
}
export function bonus(type, x, y) {
  const center = 7 - Math.abs(x - 3.5) - Math.abs(y - 3.5)
  if (type === 'p') return y * 7 + center * 3 + ((x === 3 || x === 4) && y >= 3 ? 18 : 0)
  if (type === 'k') return (x === 6 || x === 2) && y === 0 ? 36 : -y * 12
  if (type === 'r') return y === 6 ? 20 : 0
  if (type === 'q') return center * 2
  return center * 9 + (y > 0 ? 12 : 0)
}
