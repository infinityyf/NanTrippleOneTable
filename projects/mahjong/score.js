import { num, rank, suit, sichuan, unique, terminal, forming, range, kinds } from './tiles.js'
import { analyze, triplets, decompose } from './shape.js'
const list = (...items) => items.filter(Boolean)
export const initial = (h) =>
  list(
    unique(h).some((t) => num(h, t) === 4) && '四喜',
    !h.some(forming) && '板板胡',
    unique(h.map(suit)).length < 3 && '缺一色',
    unique(h).filter((t) => num(h, t) >= 3).length >= 2 && '六六顺',
  )
const result = (value, ...labels) => ({ value, name: labels.filter(Boolean).join(' · ') || '平胡' })
const best = (rows) => rows.reduce((a, b) => (a.value >= b.value ? a : b))
const sideWait = (r, t) => (t === r && rank(r) !== 7) || (t === r + 2 && rank(r) !== 1)
function guangdong(a) {
  const { f, pong, roots, seven, flush, half, all, orphan } = a
  const d = triplets(f, 31, 3),
    b = triplets(f, 27, 4)
  const honors = all.every((x) => x >= 27)
  const tests = [
    [10, orphan, '十三幺'],
    [10, b === 4, '大四喜'],
    [8, d === 3, '大三元'],
    [8, honors, '字一色'],
    [8, all.every(terminal), '清幺九'],
    [6, seven && flush, '清七对'],
    [6, pong && flush, '清碰'],
    [6, d === 2 && f.slice(31).includes(2), '小三元'],
    [6, b === 3 && f.slice(27, 31).includes(2), '小四喜'],
    [6, pong && all.every((x) => terminal(x) || x >= 27), '混幺九'],
    [4, half && pong, '混碰'],
    [4, flush, '清一色'],
    [4, seven && roots, '豪华七对'],
    [2, half, '混一色'],
    [2, seven, '七对'],
    [2, pong, '碰碰胡'],
    [1, true, '鸡胡'],
  ]
  return tests.find((x) => x[1])
}
function duo(s, p, t, a, self) {
  const { all, f, seven, splits, roots } = a
  const k = p.melds.length,
    first = !s.called && !p.river.length
  const opts = splits.map(({ eye, runs, sets }) => {
    const dark =
      sets.length +
      k -
      Number(!self && sets.includes(t) && !runs.some((r) => t >= r && t <= r + 2) && eye !== t)
    const pairs = unique(runs).reduce((sum, r) => sum + Math.floor(num(runs, r) / 2), 0)
    const tags = list(
      runs.length === 4 && runs.some((r) => sideWait(r, t)) && ['平和', 1],
      pairs && [pairs === 2 ? '二杯口' : '一杯口', pairs === 2 ? 3 : 1],
      [18, 21, 24].every((x) => runs.includes(x)) && ['一气通贯', 2],
      !runs.length && ['对对和', 2],
      dark === 3 && ['三暗刻', 2],
      terminal(eye) &&
        runs.length &&
        runs.every((r) => [1, 7].includes(rank(r))) &&
        sets.every(terminal) &&
        p.melds.every((g) => terminal(g.tiles[0])) && ['纯全带幺九', 3],
    )
    return { dark, tags }
  })
  if (seven && !roots) opts.push({ dark: 0, tags: [['七对子', 2]] })
  return best(
    opts.map(({ dark, tags }) => {
      const max = list(
        first && (self ? (p.seat === s.dealer ? '天和' : '地和') : s.discards === 1 && '人和'),
        dark === 4 && '四暗刻',
        k === 4 && '四杠子',
        all.every((x) => [2, 3, 4, 6, 8].includes(rank(x))) && '绿一色',
        !k && f.slice(18, 27).every((v, i) => v >= (i % 8 ? 1 : 3)) && '九莲宝灯',
      )
      tags.push(
        ...list(
          ['清一色', 6],
          !all.some(terminal) && ['断幺九', 1],
          self && ['门前自摸', 1],
          p.ready && [p.ready === 2 ? '双立直' : '立直', p.ready],
          p.flash && ['一发', 1],
          k === 3 && ['三杠子', 2],
          s.kong && self && ['岭上开花', 1],
          !s.wall.length && !(self && s.kong) && [self ? '海底' : '河底', 1],
        ),
      )
      const fan = tags.reduce((n, x) => n + x[1], 0)
      const base = max.length
        ? 32000 * max.length
        : fan >= 13
          ? 32000
          : fan >= 11
            ? 24000
            : fan >= 8
              ? 16000
              : 12000
      return result(
        base * (s.dealer === p.seat ? 1.5 : 1),
        ...(max.length ? max : [fan + '番', ...tags.map((x) => x[0])]),
      )
    }),
  )
}
function tai(s, p, a, t, ctx) {
  const { self, rob, last } = ctx
  const { splits, f, open, all, half, flush } = a
  const seat = (s.seats.indexOf(p.seat) - s.seats.indexOf(s.dealer) + 4) % 4
  const counts = [0, 0]
  for (const x of p.flowers) counts[+(x >= 38)]++
  const flowers = counts.reduce(
    (n, c, i) => n + (c === 4 ? 2 : Number(p.flowers.includes(i === 0 ? 34 + seat : [38, 39, 41, 40][seat]))),
    0,
  )
  const winds = triplets(f, 27, 4),
    dragons = triplets(f, 31, 3)
  const single =
    kinds('tw')
      .filter((v) => f[v] < 4 || v === t)
      .filter((v) => decompose([...ctx.before, v]).length).length === 1
  return best(
    splits.flatMap(({ sets, runs, eye }) => {
      // Assign the winning tile to one group only, including ambiguous triplet/run waits.
      const roles = list(
        eye === t && 'eye',
        sets.includes(t) && 'set',
        runs.some((r) => sideWait(r, t)) && 'side',
        runs.some((r) => t >= r && t <= r + 2 && !sideWait(r, t)) && 'inside',
      )
      return roles.map((role) => {
        const hidden = sets.length + p.melds.length - open.length - Number(!self && role === 'set')
        const tags = list(
          self && !open.length ? ['门清一摸三', 3] : self ? ['自摸', 1] : !open.length && ['门清', 1],
          single && ['eye', 'inside'].includes(role) && ['独听', 1],
          flowers && ['花牌', flowers],
          winds < 4 && f[27] >= 3 && ['圈风', 1],
          winds < 4 && f[27 + seat] >= 3 && ['门风', 1],
          winds === 4 ? ['大四喜', 16] : winds === 3 && f.slice(27, 31).includes(2) && ['小四喜', 8],
          dragons === 3
            ? ['大三元', 8]
            : dragons === 2 && f.slice(31).includes(2)
              ? ['小三元', 4]
              : dragons && ['三元刻', dragons],
          !self &&
            runs.length + open.filter((x) => x.type === 'chi').length === 5 &&
            !p.flowers.length &&
            all.every((x) => x < 27) &&
            role === 'side' && ['平胡', 2],
          !runs.length && open.every((g) => g.type !== 'chi') && ['碰碰胡', 4],
          hidden >= 3 && [hidden + '暗刻', [0, 0, 0, 2, 5, 8][hidden]],
          open.length === 5 && !self && ['全求', 2],
          half ? ['混一色', 4] : flush ? ['清一色', 8] : all.every((t) => t >= 27) && ['字一色', 16],
          !s.called && !s.discards && self && p.seat === s.dealer && ['天胡', 24],
          !s.called &&
            p.seat !== s.dealer &&
            ((!self && s.discards === 1) || (self && p.draws === 1 && !p.river.length)) && ['地胡', 16],
          p.ready && [p.ready === 16 ? '天听' : '地听', p.ready],
          rob && ['抢杠', 1],
          self && s.kong && ['杠开', 1],
          last && [self ? '海底' : '河底', 1],
        )
        const n = tags.reduce((n, x) => n + x[1], 0)
        return result(30 + 10 * n, n + '台', ...tags.map((x) => x[0]))
      })
    }),
  )
}
export function score(s, p, t, ctx = {}) {
  const m = s.mode,
    { self = false, rob = false, last = false, flip = false } = ctx
  const hand = [...p.hand]
  if (!self || flip) hand.push(t)
  const a = analyze(m, hand, p.melds, t, p.miss)
  if (!a) return null
  const { seven, roots, flush, pong } = a
  const afterKong = s.kong && !rob && !ctx.check
  if (m === 'classic') return a.splits.length ? result(1, '四组一对') : null
  if (m === 'duo') return seven && roots && !a.splits.length ? null : duo(s, p, t, a, self)
  if (m === 'tw') {
    const before = hand.slice()
    before.splice(before.indexOf(t), 1)
    return tai(s, p, a, t, { ...ctx, before })
  }
  if (m === 'gd') {
    const [n, , name] = guangdong(a)
    return result(2 * n * (rob || afterKong ? 2 : 1), name, afterKong && '杠上开花', rob && '抢杠')
  }
  if (m === 'red')
    return result(a.wc ? 2 : 4, a.wc === 4 ? '四红中' : seven ? '七对' : '平胡', !a.wc && '无红中')
  if (m === 'hz') {
    const base =
      (seven ? 2 ** (1 + roots + Number(flush)) : 1) *
      (a.blast ? 2 ** (1 + p.float) : 1) *
      (afterKong ? 2 : 1)
    return result(
      base,
      seven && (flush ? '清' : '') + ['七对', '豪华七对', '双豪华', '三豪华'][roots],
      a.blast && (p.float ? '飘财×' + p.float : '爆头'),
      afterKong && '杠开',
    )
  }
  if (m === 'sx') {
    const big =
      seven && roots && flush
        ? 3
        : (a.dragon && flush) || (seven && (roots || flush))
          ? 2
          : a.dragon || flush || seven
            ? 1
            : 0
    return result(
      (self ? [2, 9, 18, 27] : [1, 3, 6, 9])[big],
      flush && '清一色',
      seven && (roots ? '豪七对' : '七小对'),
      a.dragon && !seven && '一条龙',
    )
  }
  if (m === 'cs') {
    const luxury = seven && roots > 0
    const tags = list(
      pong && '碰碰胡',
      a.jj && '将将胡',
      flush && '清一色',
      seven && '七小对',
      a.request && '全求人',
      flip && (self ? '杠上开花' : '杠上炮'),
      rob && '抢杠',
      last && !flip && '海底',
    )
    return result(tags.length ? (tags.length + Number(luxury)) * 6 : 1, ...tags, luxury && '豪华')
  }
  if (sichuan(m)) {
    const main = seven ? 2 : p.melds.length === 4 ? 2 : pong ? 1 : 0
    const fan =
      main + 2 * Number(flush) + 2 * Number(a.edge) + roots + Number(afterKong || rob) + Number(last)
    return result(
      2 ** Math.min(4, fan) + Number(self),
      fan + '番',
      seven ? '七对' : p.melds.length === 4 ? '金钩钓' : pong && '对对胡',
      a.edge && '带幺九',
      flush && '清一色',
      roots && roots + '根',
      last && '海底',
      afterKong && (self ? '杠上花' : '杠上炮'),
      rob && '抢杠',
    )
  }
  throw Error('未知桌规')
}
export function waits(s, p) {
  const f = p.hand.concat(p.melds.flatMap((g) => g.tiles))
  return kinds(s.mode).filter((t) => num(f, t) < 4 && score(s, p, t, { check: true }))
}
