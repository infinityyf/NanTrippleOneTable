import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { run } from './runtime.js'
import driver, { resolveRoll } from './rules.js'
import { blank, costs, player, shape, sites, sum, stock } from './board.js'
import { awards } from './scoring.js'

const seats = [1, 3, 6]
const room = { seats, bots: [1, 3], hostSeat: 6 }
const action = (s, id) =>
  run(driver, { op: 'bot', seats: s.players.map((p) => p.seat), seat: id, view: driver.project(s, id) })
    .action
function apply(s, seat, cmd) {
  const next = run(driver, {
    op: 'act',
    state: s,
    seats: s.players.map((p) => p.seat),
    seat,
    action: cmd,
    hostSeat: 6,
  })
  assert.ok(!next.error, JSON.stringify({ phase: s.phase, seat, cmd, error: next.error }))
  Object.assign(s, next.state)
  return next
}
function board() {
  const s = driver.setup(room)
  apply(s, 6, { type: 'start', mode: 'fixed', first: 1 })
  s.phase = 'action'
  return s
}
function give(s, seat, hand) {
  const p = player(s, seat)
  s.bank = s.bank.map((n, i) => n + p.hand[i] - hand[i])
  p.hand = hand.slice()
}
const unit = (i, n = 1) => blank().map((_, r) => (i === r ? n : 0))

test('电脑首席不代替房主选图，跳号席与观众均按自己的视图等待', () => {
  const s = driver.setup(room)
  assert.equal(action(s, 1), null)
  assert.equal(
    run(driver, {
      ...room,
      op: 'act',
      state: s,
      seat: 1,
      hostSeat: 1,
      action: { type: 'start', mode: 'fixed' },
    }).error.code,
    'INVALID',
  )
  const { views } = apply(s, 6, { type: 'start', mode: 'fixed', first: 1 })
  assert.deepEqual(
    views[0].players.map((p) => p.bot),
    [true, true, undefined],
  )
  assert.equal(driver.bot(views[0], 1), null)
  assert.equal(action(s, 3), null)
  assert.deepEqual(action(s, 1), { type: 'roll' })
  const v = views[1],
    copy = structuredClone(v)
  assert.deepEqual(driver.bot(v, 1), { type: 'roll' })
  assert.deepEqual(v, copy)
  s.winner = 1
  s.phase = 'done'
  assert.equal(action(s, 1), null)
})
test('随机开局优先高产，蛇形顺序只选合法交点和紧邻道路', () => {
  const s = driver.setup(room)
  apply(s, 6, { type: 'start', mode: 'random' })
  for (let j = 0; j < 6; j++) {
    const id = s.turn,
      cmd = action(s, id)
    assert.equal(cmd.kind, 'settlement')
    assert.ok(sites(s, id, cmd.kind).includes(cmd.at))
    if (!j)
      assert.ok(
        sum(shape(s).points[cmd.at].tiles.map((t) => (s.numbers[t] ? 6 - Math.abs(7 - s.numbers[t]) : 0))) >=
          9,
      )
    apply(s, id, cmd)
    const link = action(s, id)
    assert.ok(shape(s).edges[link.at].ends.includes(cmd.at))
    apply(s, id, link)
  }
  assert.equal(s.phase, 'roll')
  for (const id of seats) assert.equal(stock(s, id).road, 13)
})
test('非行动席同时弃牌，保留城市造价，密弃一次后等待，重连不重复弃', () => {
  const s = board()
  give(s, 1, [4, 0, 0, 2, 3])
  give(s, 3, [0, 4, 0, 2, 3])
  resolveRoll(s, [3, 4])
  const before = driver.project(s, 1)
  const cmd = action(s, 3)
  assert.deepEqual(cmd, { type: 'discard', cards: unit(1, 4) })
  const r = apply(s, 3, cmd)
  assert.ok(r.out.private)
  assert.deepEqual(r.views[1], before)
  const resumed = JSON.parse(JSON.stringify(s))
  assert.equal(action(resumed, 3), null)
  apply(s, 1, action(s, 1))
  assert.deepEqual(player(s, 1).hand, costs.city)
  assert.equal(s.phase, 'robber')
  const target = action(s, 1)
  assert.notEqual(target.at, s.robber)
  assert.ok(shape(s).tiles[target.at].vs.every((v) => s.houses[v] !== 1))
  apply(s, 1, target)
  if (s.phase === 'steal') apply(s, 1, action(s, 1))
  assert.equal(s.phase, 'action')
})
test('优先掠夺有牌的领先者，交换对手暗牌、改变牌序不改变决策', () => {
  const s = board()
  s.phase = 'steal'
  s.robber = 13
  const vs = shape(s).tiles[s.robber].vs
  s.houses.fill(0)
  s.houses[vs[0]] = 3
  s.houses[vs[2]] = 6
  s.cities[vs[2]] = true
  const before = action(s, 1)
  assert.deepEqual(before, { type: 'steal', from: 6 })
  const a = driver.project(s, 1)
  s.deck.reverse()
  player(s, 3).hand = unit(0, 3)
  player(s, 6).hand = unit(3, 3)
  assert.deepEqual(driver.project(s, 1), a)
  assert.deepEqual(action(s, 1), before)
  player(s, 6).hand = blank()
  assert.equal(action(s, 1).from, 3)
})
test('攒牌升级高产城市，港口汇率和银行缺货生效', () => {
  const s = board()
  const { edges } = shape(s)
  s.houses[edges[s.ports.find((p) => p.kind === 0).edge].ends[0]] = 1
  give(s, 1, [2, 0, 0, 2, 2])
  const bank = action(s, 1)
  assert.deepEqual(bank, { type: 'bank', give: 0, take: 4 })
  const empty = structuredClone(s)
  empty.bank[4] = 0
  assert.notEqual(action(empty, 1).type, 'bank')
  apply(s, 1, bank)
  const upgrade = action(s, 1)
  assert.equal(upgrade.kind, 'city')
  assert.equal(s.houses[upgrade.at], 1)
  apply(s, 1, upgrade)
  assert.equal(
    player(s, 1).hand.reduce((a, b) => a + b),
    0,
  )
})
test('第三张骑士骰前夺军队，刚买的牌和同回合第二张牌不打', () => {
  const s = board()
  s.phase = 'roll'
  player(s, 1).army = 2
  player(s, 1).fresh = [0]
  assert.equal(action(s, 1).type, 'roll')
  player(s, 1).dev = [0, 3]
  apply(s, 1, action(s, 1))
  assert.equal(s.army, 1)
  apply(s, 1, action(s, 1))
  if (s.phase === 'steal') apply(s, 1, action(s, 1))
  assert.equal(action(s, 1).type, 'roll')
})
test('丰收优先补缺，垄断按公开库存计算，道路建设只剩一根也能用', () => {
  const s = board()
  give(s, 1, [0, 0, 0, 2, 1])
  player(s, 1).dev = [3]
  assert.deepEqual(action(s, 1), { type: 'plenty', cards: unit(4, 2) })
  give(s, 3, unit(2, 6))
  player(s, 1).dev = [2]
  assert.deepEqual(action(s, 1), { type: 'monopoly', resource: 2 })
  player(s, 1).dev = [1]
  s.roads.fill(0)
  for (let i = 0; i < 14; i++) s.roads[sites(s, 1, 'road')[0]] = 1
  awards(s)
  s.longest = 0
  const cmd = action(s, 1)
  assert.equal(cmd.type, 'roads')
  apply(s, 1, cmd)
  apply(s, 1, action(s, 1))
  assert.equal(stock(s, 1).road, 0)
  assert.equal(s.phase, 'action')
})
test('争夺最长道路可立即获胜时优先修路，不浪费发展卡', () => {
  const s = board()
  s.roads.fill(0)
  const loop = shape(s).tiles[0]
  for (const e of loop.es.slice(0, 4)) s.roads[e] = 1
  s.houses.fill(0)
  s.cities.fill(false)
  for (const v of [0, 2, 4, 10]) {
    s.houses[v] = 1
    s.cities[v] = true
  }
  awards(s)
  give(s, 1, [1, 1, 1, 1, 1])
  player(s, 1).dev = [2]
  const cmd = action(s, 1)
  assert.equal(cmd.kind, 'road')
  apply(s, 1, cmd)
  assert.equal(s.winner, 1)
  assert.equal(s.longest, 1)
})
test('面向真人报价会拒绝倒贴、接受有利交换，副手不发起或接受玩家交易', () => {
  for (const accept of [false, true]) {
    const s = board()
    s.turn = s.main = 6
    give(s, 6, unit(4, 2))
    give(s, 1, [2, 0, 0, 2, 2])
    apply(s, 6, { type: 'offer', to: 1, give: unit(4, accept ? 2 : 1), take: unit(0, accept ? 1 : 2) })
    assert.equal(action(s, 3), null)
    const reply = action(s, 1)
    assert.deepEqual(reply, { type: 'answer', id: 1, accept })
    apply(s, 1, reply)
    assert.equal(action(s, 1), null)
  }
  const s = driver.setup({ seats: [1, 2, 3, 5, 6], bots: [1, 2, 3, 5] })
  apply(s, 6, { type: 'start', mode: 'fixed' })
  s.main = 3
  s.turn = s.second = 1
  s.phase = 'action'
  give(s, 1, [0, 1, 0, 1, 1])
  assert.equal(action(s, 3), null)
  assert.ok(!['offer', 'answer', 'roll'].includes(action(s, 1).type))
  give(s, 1, costs.city)
  assert.equal(action(s, 1).kind, 'city')
})
test('每个主回合至多主动报价一次，拒绝后不等待未答复的真人', () => {
  const s = board()
  give(s, 1, [0, 1, 0, 1, 1])
  give(s, 3, unit(0))
  const cmd = action(s, 1)
  assert.equal(cmd.type, 'offer')
  apply(s, 1, cmd)
  assert.equal(action(s, 1), null)
  apply(s, 3, { type: 'answer', id: 1, accept: false })
  assert.ok(s.offers.length)
  const next = action(s, 1)
  assert.ok(next && next.type !== 'offer')
  apply(s, 1, next)
  assert.equal(player(s, 1).quoted, undefined)
})
test('打包的独立 worker 接收纯席位视图，动作经普通规则校验', (t) => {
  let pkg
  try {
    pkg = JSON.parse(readFileSync('dist/release.json'))
  } catch (e) {
    if (e.code === 'ENOENT') return t.skip('构建后执行')
    throw e
  }
  assert.equal(pkg.contract.bot, 1)
  function invoke(input) {
    const r = spawnSync(process.execPath, ['--input-type=module'], {
      encoding: 'utf8',
      input: 'globalThis.nanInput=' + JSON.stringify(input) + ';\n' + pkg.worker,
    })
    assert.equal(r.status, 0, r.stderr)
    return JSON.parse(r.stdout)
  }
  const state = invoke({ op: 'setup', ...room }).state
  const start = invoke({
    op: 'act',
    state,
    seats,
    hostSeat: 6,
    seat: 6,
    action: { type: 'start', mode: 'fixed', first: 1 },
  })
  const idle = invoke({ op: 'bot', seats, seat: 3, view: start.views[2] })
  assert.deepEqual(idle, { action: null })
  const decision = invoke({ op: 'bot', seats, seat: 1, view: start.views[1] })
  assert.deepEqual(decision, { action: { type: 'roll' } })
  const next = invoke({ op: 'act', state: start.state, seats, seat: 1, hostSeat: 6, ...decision })
  assert.equal(next.views[0].roll.length, 2)
  assert.ok(invoke({ op: 'act', state: next.state, seats, seat: 1, hostSeat: 6, ...decision }).error)
})
