import { test } from 'node:test'
import assert from 'node:assert/strict'
import d from './rules.js'
import { legal, reduce } from './actions.js'
import { deck, draw, end, finishWins, onKong, remaining } from './round.js'
import { generator, simulate } from './simulation.js'
import { range, modes, sorted, unique, remove } from './tiles.js'
import { initial, score, waits } from './score.js'
import { analyze, decompose, jokerShape } from './shape.js'
import { run } from './runtime.js'
const parse = (str) =>
  str.split(' ').flatMap((x) => [...x.slice(0, -1)].map((n) => Number(n) - 1 + 'mpsz'.indexOf(x.at(-1)) * 9))
const has = (s, i, type) => legal(s, i).find((x) => x.type === type)
const act = (s, i, type) => reduce(s, { seat: i, action: typeof type === 'string' ? { type } : type })
function setup(mode = 'classic') {
  const seats = mode === 'duo' ? [1, 4] : [1, 2, 3, 4]
  const s = d.setup({ seats })
  reduce(s, { seat: 1, action: { type: 'start', mode, limit: 1 } }, generator(99))
  Object.assign(s, { dealer: 1, turn: 1, phase: 'play', offer: null, discards: 10, called: false })
  for (const p of Object.values(s.players))
    Object.assign(p, { hand: [], melds: [], flowers: [], miss: -1, draws: 4 })
  s.drawn = null
  return s
}
// Independent oracle: build a catalogue of whole-suit counts by forward
// addition of complete groups, then use lookup and pair allocation only.
function catalogue() {
  const groups = range(9)
    .map((i) => 3 * 5 ** i)
    .concat(range(7).map((i) => 31 * 5 ** i))
  const valid = new Set([0])
  for (let n = 0; n < 5; n++)
    for (const a of [...valid])
      for (const b of groups) {
        if (range(9).every((i) => (Math.floor(a / 5 ** i) % 5) + (Math.floor(b / 5 ** i) % 5) < 5))
          valid.add(a + b)
      }
  return valid
}
test('独立牌库 · 遍历所有合法单门面子组合和将，另验随机混合手牌', () => {
  const ok = catalogue()
  let verified = 0
  for (const code of ok) {
    const h = range(9).flatMap((i) => Array(Math.floor(code / 5 ** i) % 5).fill(i))
    for (const i of range(9))
      if (h.filter((x) => x === i).length <= 2) {
        assert.ok(decompose([...h, i, i]).length)
        verified++
      }
  }
  const rand = generator(98231)
  const ref = (a) =>
    unique(a).some((t) => {
      const hand = a.slice()
      remove(hand, t)
      if (!hand.includes(t)) return false
      remove(hand, t)
      const suits = [0, 0, 0],
        honors = Array(7).fill(0)
      for (const n of hand)
        if (n >= 27) honors[n - 27]++
        else suits[Math.floor(n / 9)] += 5 ** (n % 9)
      return suits.every((x) => ok.has(x)) && honors.every((n) => n % 3 === 0)
    })
  for (let i = 0; i < 6500; i++) {
    const n = [2, 5, 8, 11, 14, 17][i % 6],
      a = [],
      bag = deck('classic').slice(0, [36, 72, 136][rand(3)])
    while (a.length < n) a.push(...bag.splice(rand(bag.length), 1))
    assert.equal(decompose(a).length > 0, ref(a))
    verified++
  }
  console.log('oracle', verified)
})
test('赖子替换穷举对照，含用作较小序数与将', () => {
  const rand = generator(459)
  for (let i = 0; i < 500; i++) {
    const a = [],
      bag = deck('battle').slice(0, 36)
    while (a.length < (i % 2 ? 12 : 6)) a.push(...bag.splice(rand(bag.length), 1))
    const good =
      range(9).some((b) => range(9).some((c) => decompose([...a, b, c]).length > 0)) ||
      decompose([...a, 9, 9]).length > 0
    assert.equal(jokerShape([...a, 31, 31], 31), good)
  }
})
test('固定牌例 · 跨门、字牌不成顺，经典不收特殊型，十六张要求五组', () => {
  const hu = (m, a) => {
    const s = setup(m),
      p = s.players[1]
    p.hand = parse(a)
    return score(s, p, p.hand.at(-1), { self: true })
  }
  assert.ok(hu('classic', '123456m 789p 333s 55z'))
  for (const a of ['89m 1234p 11223344s', '123456m 789p 12355z', '11224455778899m', '19m 19p 19s 12345677z'])
    assert.equal(hu('classic', a), null)
  assert.equal(hu('gd', '19m 19p 19s 12345677z').value, 20)
  assert.equal(hu('gd', '11122233344455z').value, 20)
  assert.equal(hu('gd', '111222333m 44455p').value, 4)
  assert.equal(hu('tw', '123456m 789p 123s 11z'), null)
  assert.ok(hu('tw', '123456m 789p 123s 11122z'))
  assert.equal(hu('battle', '111555888m 22299p').value, 3)
  assert.equal(hu('battle', '11113355m 226699p').value, 9)
  assert.equal(hu('battle', '123789m 11178999p').value, 5)
  assert.equal(hu('battle', '11112233556699m').value, 17)
  assert.equal(hu('cs', '123456m 789p 123s 33p'), null)
  assert.equal(hu('cs', '123456m 789p 123s 55p').value, 1)
  assert.equal(hu('cs', '11122233344455m').value, 12)
  assert.equal(hu('cs', '225588m 2255p 2588s').value, 6)
  assert.deepEqual(initial(parse('11133346799m 13p')), ['板板胡', '缺一色', '六六顺'])
  assert.equal(hu('red', '11123456m 123p 12s 5z').value, 2)
  assert.equal(hu('red', '11123456m 123p 123s').value, 4)
  assert.equal(hu('red', '5555z 147m 147p 1479s').value, 2)
  assert.equal(hu('hz', '11123456m 123p 12s 7z'), null)
  assert.equal(hu('hz', '123456m 123p 123s 7z 5p').value, 2)
  assert.equal(hu('sx', '123456789m 111s 55p').value, 9)
  assert.equal(hu('sx', '11112233556699m').value, 27)
})
test('已知支付额 · 广东两马、红中两鸟、长沙庄闲两鸟、台麻连二与花位', () => {
  const cases = [
    ['gd', '123456m 123s 789p 44z', [4, 26, 28, 33], [18, -6, -6, -6]],
    ['red', '123456m 123s 789p 44m', [0, 31, 1, 2], [24, -8, -8, -8]],
    ['cs', '123456m 123s 789p 55m', [0, 1], [16, -8, -4, -4]],
    ['tw', '123456m 123s 44p 555z 456p', [], [390, -130, -130, -130]],
  ]
  for (const [mode, hand, bonus, expected] of cases) {
    const s = setup(mode),
      p = s.players[1]
    p.hand = parse(hand)
    s.drawn = p.hand.at(-1)
    if (mode === 'tw') {
      s.streak = 2
      p.flowers = [34]
    }
    if (mode === 'cs') s.wall.unshift(...bonus)
    else s.reserve = bonus
    assert.deepEqual(act(s, 1, { type: 'hu', tile: s.drawn }).scores, expected, mode)
  }
  const z = setup('tw'),
    q = z.players[3]
  q.hand = parse('123456m 123s 44p 555z 456p')
  for (const [f, v] of [
    [41, 80],
    [40, 70],
    [36, 80],
  ]) {
    q.flowers = [f]
    assert.equal(score(z, q, q.hand.at(-1), { self: true }).value, v)
  }
})
test('二人单门九莲、山西清龙自摸与杭州财飘', () => {
  for (const [mode, hand, total] of [
    ['duo', '11123456789995s', 48000],
    ['sx', '12345678911122s', 54],
    ['hz', '123456m 123p 123s 7z 5p', 24],
  ]) {
    const s = setup(mode),
      p = s.players[1]
    p.hand = parse(hand)
    s.drawn = p.hand.at(-1)
    if (mode === 'duo') p.river = [19]
    if (mode === 'hz') p.float = 1
    assert.equal(act(s, 1, { type: 'hu', tile: s.drawn }).scores[0], total, mode)
  }
})
function respond(mode) {
  const s = setup(mode)
  s.phase = 'reply'
  s.players[1].river = [2]
  s.offer = { kind: 'discard', tiles: [2], from: 1, flip: false }
  s.players[2].hand = parse('12478m 678p 11578s')
  s.players[3].hand = parse('33m 12478p 134689s')
  s.players[4].hand = parse('12m 123456p 12355s')
  return s
}
test('十种桌规 · 接炮、截胡、多响、自摸限定与过牌分别处理弃牌', () => {
  for (const mode of [...modes(4), 'duo']) {
    const s = setup(mode)
    const t = mode === 'duo' ? 20 : 2
    const p = s.players
    const next = s.seats[1]
    p[next].hand = parse(
      mode === 'tw' ? '12m 123456p 123789s 55z' : mode === 'duo' ? '1245678911177s' : '12m 123456789s 55m',
    )
    if (mode !== 'duo') p[4].hand = parse(mode === 'tw' ? '12m 123789p 123456s 33z' : '12m 123456789p 55p')
    p[1].hand = [t]
    s.drawn = t
    act(s, 1, { type: 'discard', tile: t })
    const selfOnly = ['hz', 'gd', 'red'].includes(mode)
    assert.equal(s.phase === 'reply' && !!has(s, next, 'hu'), !selfOnly, mode)
    const passed = structuredClone(s)
    while (passed.phase === 'reply') {
      const i = passed.seats.find((j) => has(passed, j, 'pass'))
      assert.ok(i, mode)
      act(passed, i, 'pass')
    }
    assert.deepEqual(passed.players[1].river, [t], mode)
    assert.deepEqual(passed.aside, [], mode)
    if (selfOnly) continue
    if (mode !== 'duo') act(s, 4, has(s, 4, 'hu'))
    act(s, next, has(s, next, 'hu'))
    assert.deepEqual(p[1].river, [], mode)
    assert.deepEqual(s.aside, [t], mode)
    const multi = ['battle', 'river', 'cs', 'sx'].includes(mode)
    assert.deepEqual(s.seats.filter((i) => p[i].wins.length), multi ? [next, 4] : [next], mode)
  }
})
test('三家抢同一张，六种到达顺序均胡优先且中途完全保密', () => {
  for (const order of [
    [2, 3, 4],
    [2, 4, 3],
    [3, 2, 4],
    [3, 4, 2],
    [4, 2, 3],
    [4, 3, 2],
  ]) {
    const s = respond('classic')
    for (const i of order) {
      const other = () =>
        JSON.stringify([null, ...s.seats.filter((j) => j !== i)].map((j) => d.project(s, j)))
      const before = other(),
        a = has(s, i, { 2: 'chi', 3: 'pong', 4: 'hu' }[i])
      assert.ok(a)
      const out = act(s, i, a)
      if (i !== order[2]) {
        assert.equal(out.private, true)
        assert.equal(other(), before)
        assert.throws(() => act(s, i, a))
      } else {
        assert.deepEqual(out.scores, [-1, 0, 0, 1])
        assert.deepEqual(s.players[1].river, [])
        assert.deepEqual(s.aside, [2])
        assert.deepEqual(s.players[4].wins, [2])
      }
    }
  }
})
test('碰压吃，过胡后不带入下一响应，副露后不能自摸', () => {
  const s = respond('classic')
  act(s, 4, 'pass')
  act(s, 3, has(s, 3, 'pong'))
  act(s, 2, has(s, 2, 'chi'))
  assert.equal(s.turn, 3)
  assert.equal(s.players[1].river.length, 0)
  assert.equal(s.drawn, null)
  assert.ok(legal(s, 3).every((a) => a.type === 'discard'))
})
test('血战一炮双响、离场与血流继续支付', () => {
  for (const m of ['battle', 'river']) {
    const s = respond(m)
    s.players[3].hand = []
    s.players[2].hand = parse('12m 123456789s 55m')
    s.players[4].hand = parse('12m 123456789p 55m')
    act(s, 4, has(s, 4, 'hu'))
    assert.deepEqual(s.players[1].river, [2])
    assert.deepEqual(s.players[4].wins, [])
    act(s, 2, has(s, 2, 'hu'))
    assert.deepEqual(s.players[1].river, [])
    assert.deepEqual(s.aside, [2])
    for (const i of [2, 4]) assert.deepEqual(s.players[i].wins, [2])
    assert.equal(s.first, 1)
    assert.equal(s.players[1].score, -2)
    assert.equal(s.turn, 1)
    if (m === 'river') {
      draw(s, 2)
      assert.deepEqual(
        legal(s, 2)
          .filter((a) => a.type === 'discard')
          .map((a) => a.tile),
        [s.drawn],
      )
    }
  }
})
test('补杠先抢后记账，广东与红中不接普通炮，杭州不能抢', () => {
  for (const mode of ['gd', 'red', 'hz']) {
    const s = respond(mode)
    s.players[4].hand = parse('12m 123456p 12355s')
    assert.ok(!has(s, 4, 'hu'))
    s.phase = 'play'
    s.offer = null
    s.players[1].melds = [{ type: 'pong', from: 3, tiles: [2, 2, 2] }]
    s.players[1].hand = [2]
    s.drawn = 2
    s.players[3].hand = []
    act(s, 1, has(s, 1, 'add'))
    if (mode === 'hz') {
      assert.equal(s.players[1].melds[0].type, 'add')
      assert.equal(s.bills.length, 0)
      continue
    }
    assert.equal(s.players[1].melds[0].type, 'pong')
    assert.equal(s.bills.length, 0)
    s.reserve = [0, 1, 2, 3]
    act(s, 4, has(s, 4, 'hu'))
    assert.deepEqual(s.players[1].river, [2])
    assert.deepEqual(s.players[1].melds[0].tiles, [2, 2, 2])
    assert.deepEqual(s.players[4].wins, [2])
    assert.deepEqual(s.aside, [2])
    assert.deepEqual(
      s.seats.map((i) => s.players[i].score),
      [-(mode === 'gd' ? 24 : 18), 0, 0, mode === 'gd' ? 24 : 18],
    )
  }
})
test('暗杠与补摸，观战、动画、事件不暴露牌面', () => {
  const s = setup('gd')
  s.players[1].hand = [4, 4, 4, 4]
  s.drawn = 4
  const last = s.wall.at(-1)
  act(s, 1, has(s, 1, 'hidden'))
  assert.equal(s.drawn, last)
  assert.deepEqual(
    s.seats.map((i) => s.players[i].score),
    [6, -2, -2, -2],
  )
  for (const i of [null, 2, 3, 4]) {
    const v = d.project(s, i)
    assert.equal(v.drawn, null)
    assert.deepEqual(v.players[0].melds[0].tiles, [])
    assert.ok(v.events.every((e) => e.tile === -1))
    for (const k of ['wall', 'pending', 'reserve', 'aside']) assert.ok(!(k in v))
  }
})
test('换三张、定缺私密与强制打缺，禁止缺门杠胡', () => {
  const s = d.setup({ seats: [1, 2, 3, 4] })
  reduce(s, { seat: 1, action: { type: 'start', mode: 'battle', limit: 1 } }, generator(109))
  assert.throws(() => act(s, 1, { type: 'swap', tiles: [0, 1, 9] }))
  const hands = structuredClone(s.players)
  for (const i of s.seats) {
    act(s, i, legal(s, i)[0])
    if (i !== 4) assert.deepEqual(s.players, hands)
  }
  for (const i of s.seats) act(s, i, { type: 'miss', tile: 0 })
  s.players[s.turn].hand = parse('11112345m 67899p 1s')
  assert.ok(legal(s, s.turn).every((a) => a.type === 'discard' && a.tile < 9))
})
test('双人振听，报听锁手，山西过碰、漏杠', () => {
  const s = setup('duo'),
    p = s.players[4]
  p.hand = parse('1234567891123s')
  p.river = [18]
  s.phase = 'reply'
  s.offer = { from: 1, kind: 'discard', tiles: [18] }
  assert.ok(waits(s, p).includes(18))
  assert.ok(!has(s, 4, 'hu'))
  p.river = []
  assert.ok(has(s, 4, 'hu'))
  p.hand.push(19)
  s.drawn = 19
  s.phase = 'play'
  s.turn = 4
  assert.ok(has(s, 4, 'listen'))
  p.ready = 1
  assert.equal(legal(s, 4).filter((x) => x.type === 'discard').length, 1)
  const z = respond('sx')
  z.players[3].hand = [2, 2, 2]
  z.players[4].hand = []
  act(z, 3, has(z, 3, 'pong'))
  z.drawn = 2
  assert.ok(!has(z, 3, 'add'))
})
test('尾补花、八仙与七抢一，过水和报听', () => {
  const s = setup('tw')
  s.wall.push(1, 36)
  s.wall.unshift(34)
  draw(s, 3)
  assert.deepEqual(s.players[3].flowers, [34, 36])
  assert.equal(s.drawn, 1)
  for (const j of [1, 2]) {
    const z = setup('tw')
    z.players[1].flowers = range(7).map((t) => t + 34)
    z.wall.unshift(41)
    draw(z, j)
    assert.equal(z.reason, j === 1 ? '八仙过海' : '七抢一')
    assert.equal(z.players[1].score, j === 1 ? 360 : 120)
  }
  const z = setup('tw'),
    p = z.players[1]
  p.hand = parse('123456789m 111p 234s 22z')
  p.draws = 1
  z.drawn = 28
  assert.ok(has(z, 1, 'hu'))
  assert.ok(!legal(z, 1).some((a) => a.type === 'listen' && a.tile === 28))
  p.hand[p.hand.length - 1] = 0
  z.drawn = 0
  assert.ok(has(z, 1, 'listen'))
  p.hand[p.hand.length - 1] = 28
  z.drawn = 28
  p.water = true
  assert.ok(!has(z, 1, 'hu'))
})
test('长沙开杠、杭州三摊、四川流局查叫', () => {
  const s = setup('cs'),
    p = s.players[1]
  p.hand = parse('1111234m 123s 1235p')
  s.drawn = 0
  const a = legal(s, 1).find((a) => a.type === 'hidden' && a.flip)
  assert.ok(a)
  s.wall.push(13, 2)
  p.river = [13]
  act(s, 1, a)
  assert.equal(s.phase, 'flip')
  act(s, 1, has(s, 1, 'hu'))
  assert.equal(s.phase, 'done')
  assert.deepEqual(p.river, [13])
  assert.deepEqual(p.wins, [13])
  assert.deepEqual(s.aside, [13, 2])
  const h = setup('hz'),
    q = h.players[1]
  q.melds = [0, 1, 2].map((t) => ({ type: 'pong', tiles: [t, t, t], from: 2 }))
  q.hand = parse('123p 44s')
  finishWins(h, 1, [{ seat: 1, tile: 21 }])
  assert.deepEqual(
    h.seats.map((i) => h.players[i].score),
    [6, -6, 0, 0],
  )
  const z = setup('battle')
  z.players[1].miss = 0
  z.players[1].hand = [0]
  z.players[2].hand = parse('123456789p 1235s')
  end(z, '流局')
  assert.deepEqual(
    z.seats.map((i) => z.players[i].score),
    [-48, 18, 15, 15],
  )
})
test('公开聊天不会修改摸打，旁观、越权、额外字段与脏输入均拒绝', () => {
  const s = setup()
  s.players[1].hand = [1]
  const call = (seat, action) => run(d, { op: 'act', state: s, seats: s.seats, seat, action })
  for (const a of [
    { type: 'chat', text: '   ' },
    { type: 'chat', text: 'bad\n' },
    { type: 'chat', text: 'x', seat: 2 },
    { type: 'quick', voice: 6 },
    { type: 'discard', tile: 3 },
    { type: 'discard', tile: -1 },
  ])
    assert.ok(call(1, a).error)
  assert.ok(call(2, { type: 'discard', tile: 1 }).error)
  assert.ok(call(null, { type: 'chat', text: 'xx' }).error)
  const r = call(3, { type: 'quick', voice: 0 })
  assert.deepEqual(r.state.wall, s.wall)
  assert.equal(r.views[0].events.at(-1).seat, 3)
})
test('固定种子整局 · 全人数、非连续席位、四局累计、回合与私密投影', () => {
  for (const n of [2, 3, 4])
    for (const m of modes(n)) {
      simulate(m, n, 30, 1, true)
      simulate(m, n, 44, 4)
    }
})
