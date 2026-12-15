import { num, range, suit, rank, wildcard, forming, terminal, unique } from './tiles.js'
export const counts = (a) => {
  const f = Array(34).fill(0)
  for (const t of a) f[t]++
  return f
}
export const orphans = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33]
export const triplets = (f, start, n) => f.slice(start, start + n).filter((x) => x >= 3).length

// Enumerate actual decompositions. A 258 pair or an edge wait can depend on
// the chosen decomposition, so a greedy or first-match check is insufficient.
export function decompose(a) {
  const f = counts(a),
    out = [],
    runs = [],
    sets = []
  function walk(eye) {
    const t = f.findIndex((x) => x)
    if (t === -1) {
      out.push({ eye, runs: [...runs], sets: [...sets] })
      return
    }
    if (f[t] >= 3) {
      f[t] -= 3
      sets.push(t)
      walk(eye)
      sets.pop()
      f[t] += 3
    }
    if (t < 27 && rank(t) <= 7 && f[t + 1] && f[t + 2]) {
      f[t]--
      f[t + 1]--
      f[t + 2]--
      runs.push(t)
      walk(eye)
      runs.pop()
      f[t]++
      f[t + 1]++
      f[t + 2]++
    }
  }
  for (let t = 0; t < 34; t++)
    if (f[t] >= 2) {
      f[t] -= 2
      walk(t)
      f[t] += 2
    }
  return out
}
// Take at least one copy of the lowest remaining tile. A joker may
// replace a lower rank or a real neighbour needed later in a triplet.
export function jokerShape(a, w, pair = true) {
  const f = counts(a),
    wild = f[w]
  f[w] = 0
  function go(j, need) {
    const t = f.findIndex((x) => x)
    if (t < 0) return j % 3 === (need ? 2 : 0)
    for (const size of need ? [2, 3] : [3]) {
      const n = Math.min(size, f[t])
      if (n + j < size) continue
      f[t] -= n
      const yes = go(j - size + n, need && size !== 2)
      f[t] += n
      if (yes) return true
    }
    if (t >= 27) return false
    for (let l = Math.max(t - 2, 9 * suit(t)); l <= Math.min(t, 9 * suit(t) + 6); l++) {
      const [b, c] = [l, l + 1, l + 2].filter((v) => v !== t)
      for (const x of f[b] ? [1, 0] : [0])
        for (const y of f[c] ? [1, 0] : [0]) {
          if (j + x + y < 2) continue
          f[t]--
          f[b] -= x
          f[c] -= y
          const yes = go(j + x + y - 2, need)
          f[t]++
          f[b] += x
          f[c] += y
          if (yes) return true
        }
    }
    return false
  }
  return go(wild, pair)
}
export function analyze(m, hand, melds, win, missing = -1) {
  if (hand.length + 3 * melds.length !== (m === 'tw' ? 17 : 14)) return null
  const all = hand.concat(melds.flatMap((x) => x.tiles)),
    f = counts(all)
  if (f.some((n) => n > 4) || all.some((t) => suit(t) === missing)) return null
  const w = wildcard(m),
    wc = num(hand, w),
    closed = !melds.length
  const seven = closed && m !== 'tw' && f.reduce((n, v, i) => n + (i === w ? 0 : v % 2), 0) <= wc
  const orphan = closed && orphans.every((t) => f[t]) && all.every((t) => orphans.includes(t))
  const flush = unique(all.map(suit)).length === 1 && all[0] < 27
  const half = all.some((t) => t >= 27) && unique(all.filter((t) => t < 27).map(suit)).length === 1
  const roots = num(f, 4)
  if (wc) {
    if (m === 'hz') {
      const old = hand.slice()
      old.splice(old.indexOf(win), 1)
      if (!old.includes(w)) return null
      old.splice(old.indexOf(w), 1)
      if (!jokerShape(old, w, false)) return null
      return { blast: true, seven, roots, flush: false }
    }
    return wc === 4 || seven || jokerShape(hand, w) ? { wc, seven } : null
  }
  const splits = decompose(hand)
  const pong = splits.some((s) => !s.runs.length) && melds.every((g) => g.type !== 'chi')
  const jj = m === 'cs' && all.every(forming)
  if (!splits.length && !jj && !seven && !(orphan && ['gd', 'classic'].includes(m))) return null
  const open = melds.filter((g) => g.type !== 'hidden')
  const request = m === 'cs' && open.length === 4
  if (m === 'cs' && !seven && !pong && !flush && !request && !jj && !splits.some((x) => forming(x.eye)))
    return null
  const edge =
    splits.some(
      (s) => terminal(s.eye) && s.runs.every((r) => [1, 7].includes(rank(r))) && s.sets.every(terminal),
    ) && melds.every((g) => terminal(g.tiles[0]))
  const dragon = splits.some((s) =>
    [0, 9, 18].some((base) => [0, 3, 6].every((x) => s.runs.includes(base + x))),
  )
  return { all, f, seven, orphan, flush, half, roots, pong, jj, request, edge, dragon, splits, open, wc }
}
