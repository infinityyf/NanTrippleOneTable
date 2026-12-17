import test from 'node:test'
import assert from 'node:assert/strict'
import driver, { resolveRoll } from './rules.js'
import { run } from './runtime.js'
import { shape, player, sites, blank, sum, stock, rates, costs, spiral } from './board.js'
import { produce } from './economy.js'
import { awards, longest, holder, points } from './scoring.js'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'

const newGame = (n = 4) => driver.setup({ seats: Array.from({ length: n }, (_, i) => i + 1) })
const request = (s, seat, action) =>
  run(driver, { op: 'act', seats: s.players.map((p) => p.seat), state: s, seat, hostSeat: 1, action })
function doAct(s, type, fields = {}, seat = s.turn) {
  const r = request(s, seat, { type, ...fields })
  assert.ok(!r.error, JSON.stringify({ type, fields, seat, phase: s.phase, error: r.error }))
  Object.assign(s, r.state)
  return r
}
function deny(s, type, fields = {}, seat = s.turn) {
  assert.ok(request(s, seat, { type, ...fields }).error, JSON.stringify({ type, seat, fields }))
}
function fixed(n = 4) {
  const s = newGame(n)
  doAct(s, 'start', { mode: 'fixed' }, 1)
  return s
}
const count = (arr, k) => arr.filter((x) => x === k).length
const build = (s, kind, at = sites(s, s.turn, kind)[0]) => doAct(s, 'build', { kind, at })
const unit = (id, n = 1) => blank().map((_, i) => (id === i ? n : 0))
function conserved(s) {
  for (let i = 0; i < 5; i++)
    assert.equal(s.bank[i] + sum(s.players.map((p) => p.hand[i])), s.players.length > 4 ? 24 : 19)
}
test('标准和扩展地图共用顶点、边、独立港口与牌数', () => {
  for (const n of [3, 4, 5, 6]) {
    const s = fixed(n),
      big = n >= 5
    const { tiles, points: pts, edges } = shape(s)
    assert.deepEqual(
      [tiles.length, pts.length, edges.length, s.ports.length, s.deck.length],
      big ? [30, 80, 109, 11, 34] : [19, 54, 72, 9, 25],
    )
    assert.equal(new Set(s.ports.flatMap((p) => edges[p.edge].ends)).size, s.ports.length * 2)
    assert.ok(s.ports.every((p) => edges[p.edge].tiles.length === 1))
    assert.deepEqual(
      [0, 1, 2, 3, 4, 5].map((i) => count(s.land, i)),
      big ? [6, 5, 6, 6, 5, 2] : [4, 3, 4, 4, 3, 1],
    )
    assert.deepEqual(
      Array.from({ length: 9 }, (_, i) => count(s.deck, i)),
      big ? [20, 3, 3, 3, 1, 1, 1, 1, 1] : [14, 2, 2, 2, 1, 1, 1, 1, 1],
    )
    assert.equal(s.land[s.robber], 5)
    assert.equal(count(s.houses, -1), n === 5 ? 2 : 0)
    assert.equal(count(s.roads, -1), 0)
    if (n === 3)
      assert.deepEqual(
        s.players.map((p) => p.color),
        [1, 2, 3],
      )
    for (const p of s.players) {
      assert.equal(sum(p.hand), 3)
      assert.equal(count(s.houses, p.seat), 2)
      assert.equal(count(s.roads, p.seat), 2)
      assert.equal(p.length, 1)
      assert.equal(points(s, p), 2)
    }
    s.houses.forEach((id, i) => {
      if (id) assert.ok(pts[i].near.every((v) => !s.houses[v]))
    })
    conserved(s)
  }
})
test('标准预设 19 格、港边和白星起手牌逐项核对', () => {
  const s = fixed()
  assert.deepEqual(s.numbers, [10, 2, 9, 12, 6, 4, 10, 9, 11, 0, 3, 8, 8, 3, 4, 5, 5, 6, 11])
  assert.deepEqual(
    s.players.map((p) => p.hand),
    [
      [2, 0, 0, 1, 0],
      [1, 1, 0, 0, 1],
      [1, 1, 0, 1, 0],
      [0, 0, 0, 2, 1],
    ],
  )
  assert.deepEqual(
    s.ports.map(({ kind, edge }) => {
      const t = shape(s).tiles[shape(s).edges[edge].tiles[0]]
      return [(t.x - t.y / 3) / 2, t.y / 3, t.es.indexOf(edge), kind]
    }),
    [
      [0, -2, 5, 5],
      [1, -2, 0, 3],
      [2, -1, 0, 4],
      [2, 0, 1, 5],
      [1, 1, 2, 2],
      [-1, 2, 2, 5],
      [-2, 2, 3, 5],
      [-2, 1, 4, 1],
      [-1, -1, 5, 0],
    ],
  )
  assert.deepEqual(
    fixed(6).players.map((p) => p.hand),
    [
      [0, 0, 1, 1, 1],
      [0, 1, 1, 0, 1],
      [1, 0, 0, 1, 1],
      [0, 0, 1, 1, 1],
      [1, 0, 0, 1, 1],
      [1, 1, 1, 0, 0],
    ],
  )
})
test('遍历全部沙漠组合，两套逆时针序列都无相邻红点', () => {
  for (const n of [4, 6]) {
    const s = newGame(n)
    doAct(s, 'start', { mode: 'random' }, 1)
    const path = spiral(n === 6)
    const sequence = path.map((i) => s.numbers[i]).filter(Boolean)
    assert.equal(new Set(path).size, s.land.length)
    assert.deepEqual(
      sequence,
      n === 4
        ? [5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11]
        : [2, 5, 4, 6, 3, 9, 8, 11, 11, 10, 6, 3, 8, 4, 8, 10, 11, 12, 10, 5, 4, 9, 5, 9, 12, 3, 2, 6],
    )
    for (const a of path)
      for (const b of n === 4 ? [-1] : path.filter((k) => k > a)) {
        const t = path.filter((i) => i !== a && i !== b)
        const red = new Set(t.filter((_, j) => [6, 8].includes(sequence[j])))
        assert.ok(shape(s).edges.every((e) => e.tiles.filter((i) => red.has(i)).length <= 1))
      }
  }
})
test('蛇形开局、轮序、间隔与第二轮发牌，覆盖有空席的房间', () => {
  for (const seats of [
    [1, 3, 6],
    [1, 2, 4, 5, 6],
    [1, 2, 3, 4, 5, 6],
  ]) {
    const s = driver.setup({ seats })
    doAct(s, 'start', { mode: 'random' }, 1)
    const start = seats.indexOf(s.turn),
      cw = seats.slice(start).concat(seats.slice(0, start))
    for (const [j, id] of [...cw, ...cw.slice().reverse()].entries()) {
      assert.equal(s.turn, id)
      deny(s, 'roll')
      const v = sites(s, id, 'settlement')[0]
      build(s, 'settlement', v)
      const pt = shape(s).points[v],
        expected = blank()
      if (j >= seats.length) for (const i of pt.tiles) if (s.land[i] !== 5) expected[s.land[i]]++
      assert.deepEqual(player(s, id).hand, expected)
      deny(s, 'build', { kind: 'road', at: s.roads.findIndex((_, i) => !pt.edges.includes(i)) })
      build(s, 'road')
      assert.ok(sites(s, s.turn, 'settlement').every((k) => !pt.near.includes(k)))
      conserved(s)
    }
    assert.equal(s.turn, cw[0])
    assert.equal(s.phase, 'roll')
  }
})
test('供应不足按资源独立结算，单人取余，多人停发，强盗所在格不生产', () => {
  const s = newGame(),
    { tiles } = shape(s)
  const [v, w] = tiles[4].vs
  s.houses[v] = 1
  s.cities[v] = true
  s.bank[1] = 1
  produce(s, 6)
  assert.equal(s.players[0].hand[1], 1)
  s.houses[w] = 2
  s.bank[1] = 2
  s.houses[tiles[17].vs[0]] = 3
  produce(s, 6)
  assert.equal(s.bank[1], 2)
  assert.equal(s.players[2].hand[3], 1)
  s.robber = 4
  s.bank[1] = 9
  produce(s, 6)
  assert.equal(s.bank[1], 9)
  s.robber = 9
  produce(s, 6)
  assert.equal(s.players[0].hand[1], 3)
  assert.equal(s.players[1].hand[1], 1)
})
test('掷七多人密弃，奇数向下取整，弃前后别席投影不变', () => {
  const s = fixed()
  s.players[0].hand = unit(0, 9)
  s.players[1].hand = unit(1, 8)
  s.players[2].hand = unit(2, 7)
  s.players[2].dev = [4, 1]
  s.bank = blank(4)
  resolveRoll(s, [5, 2])
  const before = run(driver, { op: 'project', seats: [1, 2, 3, 4], state: s })
  deny(s, 'discard', { cards: unit(0, 5) })
  deny(s, 'discard', { cards: unit(2, 3) }, 3)
  const r = doAct(s, 'discard', { cards: unit(0, 4) })
  assert.deepEqual(r.out, { private: true })
  for (const id of [0, 2, 3, 4]) assert.deepEqual(r.views[id], before.views[id])
  assert.equal(r.views[1].mine.discard, 0)
  deny(s, 'discard', { cards: unit(0, 4) })
  deny(s, 'robber', { at: 2 })
  doAct(s, 'discard', { cards: unit(1, 4) }, 2)
  assert.equal(s.phase, 'robber')
  assert.deepEqual(s.bank, [8, 8, 4, 4, 4])
  deny(s, 'robber', { at: s.robber })
  doAct(s, 'robber', { at: 13 })
  assert.equal(s.phase, 'steal')
  deny(s, 'steal', { from: 1 })
  deny(s, 'steal', { from: 3 })
  const result = doAct(s, 'steal', { from: 2 })
  assert.equal(s.phase, 'action')
  assert.equal(s.players[0].hand[1], 1)
  assert.ok(result.views[1].mine.notice.includes('砖块'))
  assert.ok(!JSON.stringify(result.views[0]).includes('砖块'))
})
test('港口两端立即生效，专港不兼通港，银行不接受同类交换', () => {
  for (const p of fixed().ports)
    for (const v of shape(fixed()).edges[p.edge].ends) {
      const s = newGame()
      s.houses[v] = 1
      s.phase = 'action'
      s.main = s.turn = 1
      s.players[0].hand = blank(4)
      const r = rates(s, 1)
      assert.deepEqual(
        r,
        blank().map((_, i) => (p.kind === 5 ? 3 : i === p.kind ? 2 : 4)),
      )
      const give = p.kind % 5,
        take = (give + 1) % 5
      deny(s, 'bank', { give, take: give })
      doAct(s, 'bank', { give, take })
      assert.equal(s.players[0].hand[give], 4 - r[give])
      s.bank[take] = 0
      deny(s, 'bank', { give, take })
    }
})
test('真实交易需双方同意，报价可撤销、拒绝及还价，禁止赠送和越席交易', () => {
  const s = fixed()
  s.phase = 'action'
  const terms = { give: unit(0), take: unit(1), to: 0 }
  deny(s, 'offer', { ...terms, take: blank() })
  deny(s, 'offer', { ...terms, take: unit(0, 2) })
  deny(s, 'offer', { ...terms, to: 3 }, 2)
  doAct(s, 'offer', terms)
  deny(s, 'answer', { id: 1, accept: true })
  doAct(s, 'answer', { id: 1, accept: false }, 2)
  deny(s, 'answer', { id: 1, accept: true }, 2)
  doAct(s, 'offer', { give: unit(1), take: unit(0), to: 1 }, 3)
  deny(s, 'answer', { id: 2, accept: true }, 2)
  doAct(s, 'answer', { id: 2, accept: true })
  assert.equal(s.players[0].hand[1], 1)
  assert.equal(s.players[2].hand[1], 0)
  deny(s, 'answer', { id: 1, accept: true }, 3)
  doAct(s, 'offer', terms)
  doAct(s, 'answer', { id: 3, accept: false })
  assert.deepEqual(s.offers, [])
  conserved(s)
})
test('环路、分支、对方截断及两种并列裁决', () => {
  const s = newGame(),
    b = shape(s),
    t = b.tiles[9]
  t.es.forEach((e) => (s.roads[e] = 1))
  const branch = (v) => b.points[t.vs[v]].edges.find((e) => !t.es.includes(e))
  assert.equal(longest(s, 1), 6)
  s.roads[branch(0)] = 1
  s.roads[branch(3)] = 1
  assert.equal(longest(s, 1), 7)
  awards(s)
  assert.equal(s.longest, 1)
  s.houses[t.vs[0]] = 2
  s.houses[t.vs[3]] = 3
  awards(s)
  assert.equal(s.players[0].length, 3)
  assert.equal(s.longest, 0)
  assert.ok(!sites(s, 1, 'road').includes(branch(0)))
  const tied = [6, 6, 5].map((length, i) => ({ length, seat: i + 1 }))
  assert.equal(holder(tied, 'length', 5, 1), 1)
  assert.equal(holder(tied, 'length', 5, 3), 0)
  tied[1].length = 7
  assert.equal(holder(tied, 'length', 5, 1), 2)
})
test('建筑扣费、城市升级归还村庄，禁止穿过对手建筑', () => {
  const s = fixed()
  s.phase = 'action'
  s.players[0].hand = [0, 0, 0, 2, 3]
  deny(s, 'build', { kind: 'city', at: s.houses.indexOf(2) })
  build(s, 'city')
  assert.deepEqual(stock(s, 1), { city: 3, settlement: 4, road: 13 })
  assert.equal(points(s, s.players[0]), 3)
  assert.deepEqual(s.players[0].hand, blank())
  const v = shape(s).tiles[9].vs[0],
    edges = shape(s).points[v].edges
  s.roads.fill(0)
  s.houses.fill(0)
  s.roads[edges[0]] = 1
  s.houses[v] = 2
  assert.ok(!sites(s, 1, 'road').includes(edges[1]))
  s.houses[v] = 0
  assert.ok(sites(s, 1, 'road').includes(edges[1]))
  for (const j of [0, 2, 4, 6, 8]) s.houses[j] = 1
  s.cities.fill(false)
  s.players[0].hand = blank(4)
  deny(s, 'build', { kind: 'settlement', at: v })
})
test('骑士可在骰前使用，不弃牌，移动后恢复掷骰，最大军队须严格超过', () => {
  const s = fixed(),
    p = s.players[0]
  p.dev = [0, 2]
  p.army = 2
  p.hand = blank(2)
  doAct(s, 'knight')
  assert.equal(s.phase, 'robber')
  assert.equal(s.army, 1)
  doAct(s, 'robber', { at: 2 })
  assert.equal(s.phase, 'roll')
  deny(s, 'monopoly', { resource: 0 })
  deny(s, 'end')
  s.players[1].army = 3
  awards(s)
  assert.equal(s.army, 1)
  s.players[1].army = 4
  awards(s)
  assert.equal(s.army, 2)
  s.phase = 'robber'
  doAct(s, 'robber', { at: 9 })
  assert.equal(s.robber, 9)
})
test('道路建设连续免费建造，只有一根时只修一段，丰收可选同类，垄断收尽', () => {
  const s = fixed()
  s.players[0].dev = [1]
  s.players[0].hand = blank()
  doAct(s, 'roads')
  build(s, 'road')
  assert.equal(s.phase, 'free')
  build(s, 'road')
  assert.equal(s.phase, 'roll')
  assert.deepEqual(s.players[0].hand, blank())
  const t = fixed()
  for (let k = 2; k < 14; k++) t.roads[sites(t, 1, 'road')[0]] = 1
  t.players[0].dev = [1]
  doAct(t, 'roads')
  assert.equal(driver.project(t, t.turn).free, 1)
  build(t, 'road')
  assert.equal(t.phase, 'roll')
  const u = fixed()
  u.players[0].dev = [3]
  deny(u, 'plenty', { cards: unit(0, 3) })
  doAct(u, 'plenty', { cards: unit(2, 2) })
  assert.equal(u.players[0].hand[2], 2)
  conserved(u)
  const w = fixed()
  w.players[0].dev = [2]
  doAct(w, 'monopoly', { resource: 3 })
  assert.equal(w.players[0].hand[3], 4)
  conserved(w)
})
test('暗抽不能当回合打出，重投影不暴露牌种、牌序或隐藏分', () => {
  const s = fixed()
  s.phase = 'action'
  s.deck = [3, 4, 0]
  s.players[0].hand = blank(3)
  doAct(s, 'buy')
  deny(s, 'knight')
  const { views } = doAct(s, 'buy')
  assert.equal(views[0].mine, null)
  assert.equal(views[1].mine.points, 3)
  assert.equal(views[2].players[0].points, 2)
  assert.equal(views[0].deck, 1)
  assert.equal(views[0].players[0].backs, 2)
  assert.deepEqual(views[1].mine.fresh, [0, 4])
  const restored = run(driver, { op: 'project', seats: [1, 2, 3, 4], state: JSON.parse(JSON.stringify(s)) })
  assert.deepEqual(restored.views, views)
  doAct(s, 'end')
  assert.deepEqual(s.players[0].dev, [0, 4])
})
test('五六人配对标记顺移，副手无骰无玩家交易，仍可兑换、买卡、使用发展卡', () => {
  for (const n of [5, 6]) {
    const s = fixed(n),
      first = s.main,
      second = s.second
    assert.equal(second, ((first - 1 + 3) % n) + 1)
    s.phase = 'action'
    doAct(s, 'end')
    assert.equal(s.turn, second)
    assert.equal(s.phase, 'action')
    deny(s, 'roll')
    deny(s, 'offer', { give: unit(1), take: unit(3), to: first })
    const p = player(s, second)
    s.bank = s.bank.map((v, i) => v + p.hand[i] - 5)
    p.hand = blank(5)
    p.dev = [2]
    doAct(s, 'bank', { give: 0, take: 2 })
    doAct(s, 'buy')
    doAct(s, 'monopoly', { resource: 1 })
    conserved(s)
    doAct(s, 'end')
    assert.equal(s.main, (first % n) + 1)
    assert.equal(s.second, (second % n) + 1)
    assert.equal(s.turn, s.main)
    assert.equal(s.phase, 'roll')
    assert.equal(s.played, false)
  }
})
test('胜利点购入即胜，回合外到十分等自己回合，主手优先，副手也能胜', () => {
  for (const secondary of [false, true]) {
    const s = fixed(6)
    s.phase = 'action'
    if (secondary) doAct(s, 'end')
    const p = player(s, s.turn)
    p.dev = [4, 5, 6, 7]
    p.army = 3
    s.army = p.seat
    s.cities[s.houses.indexOf(p.seat)] = true
    p.hand = costs.dev.slice()
    s.deck = [8]
    s.played = true
    const result = doAct(s, 'buy')
    assert.equal(s.winner, p.seat)
    assert.equal(result.out.scores[p.seat - 1], 10)
    assert.equal(s.phase, 'done')
    deny(s, 'end')
  }
  const s = fixed()
  s.phase = 'action'
  s.players[1].army = 3
  s.army = 2
  s.players[1].dev = [4, 5, 6, 7]
  s.cities = s.houses.map((n) => n === 2)
  doAct(s, 'offer', { to: 2, give: unit(0), take: unit(1) })
  assert.equal(s.winner, 0)
  doAct(s, 'end')
  assert.equal(s.winner, 2)
})
test('拒绝伪造骰子、负数、额外字段、空席、重开与错误阶段', () => {
  const s = fixed()
  deny(s, 'start', { mode: 'random' })
  deny(s, 'roll', { roll: [6, 6] })
  deny(s, 'roll', {}, 2)
  deny(s, 'roll', {}, 5)
  deny(s, 'buy')
  deny(s, 'build', { kind: 'road', at: 0 })
  deny(s, 'discard', { cards: unit(1, -1) })
  deny(s, 'discard', { cards: [1] })
  deny(s, 'robber', { at: 99 })
  deny(s, 'point')
  assert.ok(driver.action.safeParse({ type: 'roll' }).success)
})
test('发布包的 worker 可在全新 Node 进程开局和接续，完整资源可校验', (t) => {
  let pkg
  try {
    pkg = JSON.parse(readFileSync('dist/release.json'))
  } catch (e) {
    if (e.code === 'ENOENT') return t.skip('构建后执行包验收')
    throw e
  }
  const seats = [1, 2, 3, 4, 5, 6]
  function invoke(input) {
    const result = spawnSync(process.execPath, ['--input-type=module'], {
      input: 'globalThis.nanInput=' + JSON.stringify({ seats, hostSeat: 1, ...input }) + ';\n' + pkg.worker,
      encoding: 'utf8',
    })
    assert.equal(result.status, 0, result.stderr)
    assert.ok(result.stdout.length < 2097152)
    return JSON.parse(result.stdout)
  }
  const initial = invoke({ op: 'setup' })
  const next = invoke({ op: 'act', seat: 1, state: initial.state, action: { type: 'start', mode: 'fixed' } })
  assert.equal(next.views.length, 7)
  assert.deepEqual(invoke({ op: 'project', state: next.state }).views, next.views)
  assert.equal(next.views[0].mine, null)
  assert.ok(pkg.resources.entries.some((e) => e.path === 'boot/cover.webp' && e.bytes <= 524288))
  for (const e of pkg.resources.entries) {
    const data = readFileSync('dist/resources/' + e.sha256 + '.webp')
    assert.equal(data.length, e.bytes)
    assert.equal(createHash('sha256').update(data).digest('hex'), e.sha256)
    assert.deepEqual(readFileSync('resources/' + e.path), data)
  }
})
test('选图只接受现任房主，转让与重连后即时生效，先手可指定年长席', () => {
  const seats = [2, 4, 6]
  const state = JSON.parse(JSON.stringify(run(driver, { op: 'setup', seats, hostSeat: 2 }).state))
  const start = (seat, hostSeat, fields = {}) =>
    run(driver, {
      op: 'act',
      seats,
      state,
      seat,
      hostSeat,
      action: { type: 'start', mode: 'fixed', ...fields },
    })
  for (const host of [undefined, null, 0, 4]) assert.equal(start(2, host).error.code, 'INVALID')
  assert.equal(start(null, null).error.code, 'INVALID')
  assert.equal(start(2, 4, { hostSeat: 2 }).error.code, 'INVALID')
  assert.equal(start(4, 4, { first: 3 }).error.code, 'INVALID')
  assert.equal(start(4, 4, { mode: 'random', first: 2 }).error.code, 'INVALID')
  assert.equal(start(4, 4, { first: 6 }).state.turn, 6)
  assert.equal(start(6, 6).state.turn, 6)
  const ext = newGame(6)
  deny(ext, 'start', { mode: 'fixed', first: 2 }, 1)
})

test('强盗按邻接玩家选择，空手可选但抽不到牌，全员空手时跳过', () => {
  for (const empty of [true, false]) {
    const s = fixed()
    s.players[1].hand = blank()
    if (empty) s.players[3].hand = blank()
    s.phase = 'robber'
    s.resume = 'action'
    const hands = s.players.map((p) => p.hand.slice())
    doAct(s, 'robber', { at: 13 })
    if (!empty) {
      assert.equal(s.phase, 'steal')
      deny(s, 'steal', { from: 1 })
      doAct(s, 'steal', { from: 2 })
    }
    assert.deepEqual(
      s.players.map((p) => p.hand),
      hands,
    )
    assert.equal(s.phase, 'action')
    deny(s, 'steal', { from: 2 })
  }
})

test('道路建设修一段后可以停止，不能跳过第一段或重复领取', () => {
  for (const phase of ['roll', 'action']) {
    const s = fixed()
    s.phase = phase
    s.players[0].dev = [1, 1]
    const before = s.players[0].hand.slice()
    doAct(s, 'roads')
    deny(s, 'finishRoads')
    build(s, 'road')
    assert.ok(s.mayStop)
    deny(s, 'finishRoads', {}, 2)
    doAct(s, 'finishRoads')
    assert.equal(s.phase, phase)
    assert.equal(s.free, 0)
    assert.equal(count(s.roads, 1), 3)
    assert.deepEqual(s.players[0].hand, before)
    deny(s, 'finishRoads')
    deny(s, 'roads')
  }
})

test('真实建村截断六段路，荣誉转让后等受让人回合结算，终局才摊开发展卡', () => {
  const s = newGame()
  s.turn = s.main = 1
  s.phase = 'action'
  s.players[0].hand = costs.settlement.slice()
  s.players[0].dev = [0, 6]
  s.roads[9] = 1
  for (const e of [5, 0, 1, 2, 3, 20]) s.roads[e] = 3
  for (const e of [11, 12, 13, 14, 7]) s.roads[e] = 2
  for (const v of [10, 12, 8]) {
    s.houses[v] = 2
    s.cities[v] = true
  }
  s.players[1].dev = [4, 5]
  awards(s)
  assert.equal(s.longest, 3)
  assert.equal(player(s, 3).length, 6)
  const cut = build(s, 'settlement', 2)
  assert.equal(player(s, 3).length, 3)
  assert.equal(s.longest, 2)
  assert.equal(s.winner, 0)
  assert.ok(cut.views.every((v) => v.players.every((p) => !Object.hasOwn(p, 'revealed'))))
  assert.equal(cut.views[2].mine.points, 10)
  assert.equal(cut.views[1].players[1].points, 8)
  const end = doAct(s, 'end')
  assert.equal(s.winner, 2)
  assert.deepEqual(end.out.scores, [2, 10, 0, 0])
  for (const { players } of end.views) {
    assert.deepEqual(players[0].revealed, [0, 6])
    assert.deepEqual(players[1].revealed, [4, 5])
    assert.equal(players[0].points, 2)
    assert.equal(players[1].points, 10)
    assert.ok(players.every((p) => !Object.hasOwn(p, 'hand')))
  }
})
test('五村用尽后只能升级回收，再建造立刻启用港口，包括城市升级后', () => {
  const s = newGame()
  s.turn = s.main = 1
  s.phase = 'action'
  const { points, edges } = shape(s)
  const harbor = s.ports.find((p) => p.kind === 3)
  const v = edges[harbor.edge].ends[0]
  s.roads[points[v].edges[0]] = 1
  for (const [j, pt] of points.entries()) {
    if (
      j === v ||
      pt.near.includes(v) ||
      pt.near.some((w) => s.houses[w]) ||
      s.ports.some((p) => edges[p.edge].ends.includes(j))
    )
      continue
    s.houses[j] = 1
    if (stock(s, 1).settlement === 0) break
  }
  s.players[0].hand = blank(8)
  s.bank = blank(11)
  assert.equal(stock(s, 1).settlement, 0)
  assert.equal(rates(s, 1)[3], 4)
  assert.ok(sites(s, 1, 'settlement').includes(v))
  deny(s, 'build', { kind: 'settlement', at: v })
  build(s, 'city')
  assert.equal(stock(s, 1).settlement, 1)
  build(s, 'settlement', v)
  assert.equal(rates(s, 1)[3], 2)
  const before = s.players[0].hand[3]
  doAct(s, 'bank', { give: 3, take: 1 })
  assert.equal(s.players[0].hand[3], before - 2)
  build(s, 'city', v)
  assert.equal(rates(s, 1)[3], 2)
})
test('发展卡堆耗尽拒买，刚购的普通牌到下回合才可用，使用后不洗回', () => {
  const s = fixed()
  s.phase = 'action'
  s.deck = [2]
  s.players[0].hand = blank(2)
  doAct(s, 'buy')
  deny(s, 'buy')
  deny(s, 'monopoly', { resource: 1 })
  doAct(s, 'end')
  while (s.turn !== 1) {
    resolveRoll(s, [1, 1])
    doAct(s, 'end')
  }
  doAct(s, 'monopoly', { resource: 1 })
  assert.deepEqual(s.deck, [])
  assert.deepEqual(s.players[0].dev, [])
  assert.deepEqual(s.players[0].fresh, [])
})
