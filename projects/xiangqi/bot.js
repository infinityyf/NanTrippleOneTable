import { legal, advance, checked, color, worth, bonus, cols, rows } from './position.js'

function value(s) {
  let sum = 0
  for (let i = 0; i < s.board.length; i++) {
    const p = s.board[i]
    if (p === '.') continue
    const type = p.toLowerCase(),
      side = color(p),
      y = Math.floor(i / cols)
    sum += (side === s.turn ? 1 : -1) * (worth[type] + bonus(type, i % cols, side ? y : rows - 1 - y))
  }
  return sum
}
const weight = (p) => worth[p.toLowerCase()] || 0
function ordered(s) {
  const moves = legal(s)
  const rank = (m) => weight(s.board[m.to]) * 16 - weight(s.board[m.from]) + (m.promote === 'q' ? 18000 : 0)
  return moves.sort((a, b) => rank(b) - rank(a))
}
// Iterative deepening with a fixed node budget. Keep only a fully searched
// root, so cutting off the last iteration cannot bias the last candidate.
export function choose(s, depth = 2) {
  const cap = [0, 800, 6200, 24000][depth]
  let nodes = 0,
    best
  const root = ordered(s)
  if (!root.length || s.result) return null
  const limit = Symbol()
  function search(pos, d, a, b, ply) {
    if (++nodes > cap) throw limit
    const check = checked(pos)
    // Resolve short exchanges before evaluating a material gain. During a
    // check every escape has to be considered, including non-captures.
    const frontier = d <= 0
    let max = -Infinity
    if (frontier && !check) {
      max = value(pos)
      if (depth === 1 || max >= b || d <= -2) return max
      a = Math.max(a, max)
    }
    const moves = ordered(pos)
    if (!moves.length) return -90000 + ply
    if (d <= -2) return value(pos) - 24
    for (const m of moves) {
      if (frontier && !check && pos.board[m.to] === '.') continue
      max = Math.max(max, -search(advance(pos, m), d - 1, -b, -a, ply + 1))
      a = Math.max(a, max)
      if (a >= b) break
    }
    return max
  }
  for (let d = 1; d <= depth; d++) {
    let high = -Infinity,
      pick
    try {
      for (const m of root) {
        const pos = advance(s, m)
        // Prefer developing another piece over immediately reversing a move.
        const previous = s.history.at(-2)
        const backtrack = previous?.from === m.to && previous?.to === m.from
        const development =
          s.history.length < 8 &&
          ((s.board[m.from].toLowerCase() === 'n' && [20, 24, 65, 69].includes(m.to)) ||
            (s.board[m.from].toLowerCase() === 'c' && [22, 67].includes(m.to)))
        const penalty = backtrack ? 28 : development ? -22 : 0
        const score = -search(pos, d - 1, -Infinity, -high - penalty, 1) - penalty
        if (score > high) {
          pick = m
          high = score
        }
      }
    } catch (e) {
      if (e === limit) break
      throw e
    }
    best = pick
    root.splice(root.indexOf(pick), 1)
    root.unshift(pick)
  }
  return { type: 'move', ...(best ?? root[0]) }
}
