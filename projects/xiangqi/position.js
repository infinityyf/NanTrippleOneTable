export const cols = 9,
  rows = 10,
  sides = ['红方', '黑方']
export const glyph = {
  K: '帅',
  A: '仕',
  B: '相',
  N: '马',
  R: '车',
  C: '炮',
  P: '兵',
  k: '将',
  a: '士',
  b: '象',
  n: '马',
  r: '车',
  c: '砲',
  p: '卒',
}
export const worth = { k: 20000, r: 960, c: 470, n: 440, b: 215, a: 210, p: 100 }
export function start() {
  return {
    board: [
      ...('rnbakabnr' +
        '.........' +
        '.c.....c.' +
        'p.p.p.p.p' +
        '.........'.repeat(2) +
        'P.P.P.P.P' +
        '.C.....C.' +
        '.........' +
        'RNBAKABNR'),
    ],
    turn: 0,
    quiet: 0,
  }
}
export const color = (p) => (p === '.' ? -1 : p < 'a' ? 0 : 1)
export const square = (i) => 'abcdefghi'[i % 9] + (9 - Math.floor(i / 9))
export const key = (s) => s.board.join('') + s.turn
const straight = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]
const diag = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
]
const horse = diag.flatMap(([x, y]) => [
  [2 * x, y, x, 0],
  [x, 2 * y, 0, y],
])
const inside = (x, y) => x >= 0 && x < 9 && y >= 0 && y < 10
const across = (y, c) => (c ? y >= 5 : y <= 4)

// Attack from the general outwards. The second occupied square is the only
// possible cannon. A horse's leg is measured from the attacking horse.
export function checked({ board: b, turn }, c = turn) {
  const i = b.indexOf(c ? 'k' : 'K'),
    x = i % 9,
    y = Math.floor(i / 9)
  const enemy = (p) => (c ? p.toUpperCase() : p)
  const pawn = enemy('p'),
    rook = enemy('r'),
    king = enemy('k'),
    cannon = enemy('c'),
    knight = enemy('n')
  for (const [dx, dy] of straight) {
    let screen = false
    for (let a = x + dx, h = y + dy; inside(a, h); a += dx, h += dy) {
      const p = b[a + 9 * h]
      if (p === '.') continue
      if (screen) {
        if (p === cannon) return true
        break
      }
      if (p === rook || (!dx && p === king)) return true
      if (a === x + dx && h === y + dy && (p === king || (p === pawn && (!dy || dy === (c ? 1 : -1)))))
        return true
      screen = true
    }
  }
  for (const [dx, dy, lx, ly] of horse) {
    const a = x + dx,
      h = y + dy
    if (inside(a, h) && b[a + 9 * h] === knight && b[a - lx + 9 * (h - ly)] === '.') return true
  }
  return false
}
export function legal(s) {
  const out = [],
    b = s.board,
    c = s.turn
  for (let i = 0; i < 90; i++) {
    const piece = b[i]
    if (color(piece) !== c) continue
    const x = i % 9,
      y = Math.floor(i / 9),
      type = piece.toLowerCase()
    function add(a, h) {
      if (!inside(a, h)) return
      const to = h * 9 + a,
        p = b[to]
      if (color(p) === c || p.toLowerCase() === 'k') return
      b[to] = piece
      b[i] = '.'
      const ok = !checked(s)
      b[i] = piece
      b[to] = p
      if (ok) out.push({ from: i, to })
    }
    if (type === 'r' || type === 'c') {
      for (const [dx, dy] of straight) {
        let screen = false
        for (let a = x + dx, h = y + dy; inside(a, h); a += dx, h += dy) {
          const empty = b[9 * h + a] === '.'
          if (empty) {
            if (!screen) add(a, h)
            continue
          }
          if (type === 'r' || screen) {
            add(a, h)
            break
          }
          screen = true
        }
      }
    } else if (type === 'n') {
      for (const [dx, dy, lx, ly] of horse) if (b[x + lx + 9 * (y + ly)] === '.') add(x + dx, y + dy)
    } else if (type === 'p') {
      add(x, y + (c ? 1 : -1))
      if (across(y, c)) {
        add(x - 1, y)
        add(x + 1, y)
      }
    } else if (type === 'b') {
      for (const [dx, dy] of diag)
        if (!across(y + dy * 2, c) && b[i + dx + 9 * dy] === '.') add(x + dx * 2, y + dy * 2)
    } else {
      for (const [dx, dy] of type === 'a' ? diag : straight) {
        const a = x + dx,
          h = y + dy
        if (a >= 3 && a <= 5 && (c ? h <= 2 : h >= 7)) add(a, h)
      }
    }
  }
  return out
}
export function advance(s, { from, to }) {
  const board = s.board.slice()
  board[to] = board[from]
  board[from] = '.'
  return { board, turn: 1 - s.turn, quiet: s.board[to] === '.' ? s.quiet + 1 : 0 }
}
export function notation(s, { from, to }) {
  const p = s.board[from],
    c = s.turn
  const num = (n) => (c ? String(n) : '零一二三四五六七八九'[n])
  const file = (i) => num(c ? (i % 9) + 1 : 9 - (i % 9))
  const dy = Math.floor(to / 9) - Math.floor(from / 9)
  const line = s.board.map((q, i) => (q === p && i % 9 === from % 9 ? i : -1)).filter((i) => i >= 0)
  if (c) line.reverse()
  let head = glyph[p] + file(from)
  if (line.length > 1) {
    const ord = line.indexOf(from)
    head =
      (ord === 0 ? '前' : ord === line.length - 1 ? '后' : line.length === 3 ? '中' : num(ord + 1)) + glyph[p]
  }
  return (
    head +
    (!dy ? '平' : dy * (c ? 1 : -1) > 0 ? '进' : '退') +
    (to % 9 === from % 9 ? num(Math.abs(dy)) : file(to))
  )
}
export function ending(s, replies, occurrences) {
  if (!replies.length) return { winner: 1 - s.turn, why: s.check ? '将死' : '困毙' }
  if (!s.board.some((p) => 'rncp'.includes(p.toLowerCase()))) return { winner: -1, why: '双方无进攻子力' }
  if (occurrences.length >= 3) {
    const cycle = s.history.slice(occurrences.at(-3))
    const forcing = [0, 1].map((c) => cycle.every((m, i) => (i + s.turn) % 2 !== c || m.check))
    if (forcing[0] !== forcing[1]) return { winner: forcing[0] ? 1 : 0, why: '长将判负' }
    return { winner: -1, why: '三次重复局面' }
  }
  if (s.quiet >= 120) return { winner: -1, why: '六十回合未吃子' }
}
export function bonus(type, x, y) {
  const center = 4 - Math.abs(x - 4)
  if (type === 'p') return (y > 4 ? 90 : 0) + y * 7 + center * 3
  if (type === 'n') return center * 7 + Math.min(y, 9 - y) * 10
  if (type === 'r') return center * 2 + Math.min(4, y) * 6
  if (type === 'c') return center * 2 + Math.min(4, y) * 3
  return 0
}
