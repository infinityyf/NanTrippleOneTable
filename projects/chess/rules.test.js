import test from 'node:test'
import assert from 'node:assert/strict'
import { run } from './runtime.js'
import rules from './rules.js'
import { legal, start, advance, checked, key, ending, square } from './position.js'
import { create, apply, replay } from './match.js'
import { choose } from './bot.js'

const seats = [1, 2]
const setup = () => run(rules, { op: 'setup', seats, bots: [2] })
function act(state, seat, action) {
  return run(rules, { op: 'act', state, seats, seat, action })
}
const cell = (name) => start().board.findIndex((_, i) => square(i) === name)
const move = (from, to) => ({ type: 'move', from: cell(from), to: cell(to) })
const play = (s, from, to) => apply(s, s.seats[s.turn], move(from, to))
const can = (s, from, to) => legal(s).some((m) => m.from === cell(from) && m.to === cell(to))
function pos(pieces, turn = 0) {
  const s = create()
  s.turn = turn
  s.board.fill('.')
  for (const [name, piece] of Object.entries(pieces)) s.board[cell(name)] = piece
  s.keys = [key(s)]
  return s
}
function perft(s, n) {
  const moves = legal(s)
  return n === 1 ? moves.length : moves.reduce((sum, m) => sum + perft(advance(s, m), n - 1), 0)
}
test('开局分层走法，搜索无副作用', () => {
  const s = start()
  assert.deepEqual(
    [1, 2, 3, 4].map((n) => perft(s, n)),
    [20, 400, 8902, 197281],
  )
  assert.deepEqual(s, start())
})
test('两席、观众、错误动作、抢走和重复命令', () => {
  const { state, views } = setup()
  assert.equal(rules.min, 2)
  assert.equal(rules.max, 2)
  assert.deepEqual(views[0], views[2])
  assert.ok(!('keys' in views[1]))
  const m = { type: 'move', ...legal(state)[0] }
  assert.equal(act(state, 2, m).error.code, 'OUT_OF_TURN')
  assert.equal(act(state, null, m).error.code, 'FORBIDDEN')
  assert.equal(act(state, 1, { ...m, from: -1 }).error.code, 'INVALID')
  assert.equal(act(state, 1, { ...m, seat: 2 }).error.code, 'INVALID')
  assert.equal(act(state, 1, { ...m, to: m.from }).error.code, 'INVALID_MOVE')
  const step = act(state, 1, m)
  assert.equal(act(step.state, 1, m).error.code, 'OUT_OF_TURN')
  assert.deepEqual(
    run(rules, { op: 'project', seats, state: JSON.parse(JSON.stringify(step.state)) }).views,
    step.views,
  )
  assert.deepEqual(state, create())
})
test('非行棋方可发言，观众只读，聊天不计入棋谱或重复局面', () => {
  let { state } = setup()
  const say = (text) => ({ type: 'say', text })
  assert.equal(act(state, null, say('x')).error.code, 'FORBIDDEN')
  assert.equal(act(state, 1, say(' '.repeat(6))).error.code, 'INVALID')
  assert.equal(act(state, 1, say('a'.repeat(121))).error.code, 'INVALID')
  assert.equal(act(state, 1, { ...say('a'), seat: 2 }).error.code, 'INVALID')
  for (let i = 0; i < 41; i++) {
    const step = act(state, 2, say('  棋局 ' + i + '  '))
    assert.deepEqual(step.views[0], step.views[1])
    assert.deepEqual(step.views[1], step.views[2])
    state = step.state
  }
  assert.equal(state.messages.length, 40)
  assert.deepEqual(state.messages[0], { seat: 2, text: '棋局 1' })
  assert.deepEqual({ ...state, messages: [] }, create())
  assert.equal(act(state, 1, { type: 'move', ...legal(state)[0] }).state.messages.length, 40)
})
test('非连续座号，机器人先手，后手等待，不泄露规则历史', () => {
  const seats = [3, 8]
  const step = run(rules, { op: 'setup', seats, bots: [3] })
  const view = step.views[1]
  assert.deepEqual(view.seats, seats)
  assert.equal(run(rules, { op: 'bot', seats, seat: 8, view: step.views[2] }).action, null)
  const { action } = run(rules, { op: 'bot', seats, seat: 3, view })
  const next = run(rules, { op: 'act', seats, seat: 3, state: step.state, action })
  assert.equal(next.state.turn, 1)
  assert.ok(!('keys' in next.views[0]))
})
test('认输按席结算并冻结', () => {
  const { state, out } = act(create(), 2, { type: 'resign' })
  assert.deepEqual(out.scores, [2, 0])
  assert.equal(act(state, 1, { type: 'say', text: '结束' }).error.code, 'FORBIDDEN')
  assert.equal(choose(state), null)
})
test('机器人只使用席位视图，棋谱逐步回放', () => {
  let r = setup()
  for (let n = 0; n < 28 && !r.state.result; n++) {
    const seat = 1 + r.state.turn
    const bot = (seat) => run(rules, { op: 'bot', seats, seat, view: r.views[seat] }).action
    assert.equal(bot(3 - seat), null)
    const action = bot(seat)
    assert.ok(action)
    r = act(r.state, seat, action)
    assert.ok(!r.error)
    assert.deepEqual(replay(r.state.history, n + 1).board, r.state.board)
  }
})
const request = { type: 'offer', kind: 'undo' }
const accept = { type: 'answer', accept: true }
const decline = { type: 'answer', accept: false }
const cancel = { type: 'cancel' }

test('悔棋校验双方身份，拒绝、撤销与过期回应不改变棋局', () => {
  const s = create()
  assert.equal(act(s, 1, request).error.code, 'NO_MOVE')
  const m = { type: 'move', ...legal(s)[0] }
  const played = act(s, 1, m).state
  assert.equal(act(played, 2, request).error.code, 'NO_MOVE')
  assert.equal(act(played, null, request).error.code, 'FORBIDDEN')
  assert.equal(act(played, 1, { ...request, count: 2 }).error.code, 'INVALID')
  assert.equal(act(played, 1, { ...request, seat: 2 }).error.code, 'INVALID')
  const pending = act(played, 1, request)
  assert.deepEqual(pending.state, { ...played, offer: { kind: 'undo', seat: 1, count: 1 } })
  assert.deepEqual(pending.out, {})
  assert.equal(act(pending.state, 2, request).error.code, 'BUSY')
  assert.equal(act(pending.state, 2, { type: 'move', ...legal(played)[0] }).error.code, 'NEGOTIATING')
  for (const [seat, action] of [[1, accept], [1, decline], [2, cancel], [null, accept]])
    assert.equal(act(pending.state, seat, action).error.code, 'FORBIDDEN')
  for (const [seat, action] of [[1, cancel], [2, decline]]) {
    const next = act(pending.state, seat, action)
    assert.deepEqual(next.state, played)
    assert.equal(act(next.state, 2, accept).error.code, 'NO_OFFER')
  }
  const end = act(pending.state, 2, { type: 'resign' })
  assert.equal(end.state.offer, null)
  assert.deepEqual(end.out.scores, [2, 0])
  assert.equal(act(end.state, 1, request).error.code, 'FORBIDDEN')
  assert.equal(act(end.state, 2, accept).error.code, 'FORBIDDEN')
})

test('跳号席位与重连恢复，电脑同意退一手或两手，聊天保留且不重复回退', () => {
  const seats = [3, 8]
  for (const count of [1, 2]) {
    const initial = create(seats)
    apply(initial, 3, { type: 'move', ...legal(initial)[0] })
    const s = structuredClone(initial)
    for (let i = 0; i < count; i++) apply(s, seats[s.turn], { type: 'move', ...legal(s)[0] })
    const step = (state, seat, action) => run(rules, { op: 'act', state, seats, seat, action })
    const pending = step(s, 8, request)
    const said = step(pending.state, 3, { type: 'say', text: '请重走' })
    const restored = run(rules, { op: 'project', state: JSON.parse(JSON.stringify(said.state)), seats })
    assert.deepEqual(restored.views, said.views)
    for (const v of restored.views) {
      assert.deepEqual(v.offer, { kind: 'undo', seat: 8, count })
      assert.ok(!('keys' in v))
    }
    const bot = (seat) => run(rules, { op: 'bot', seat, seats, view: restored.views[seats.indexOf(seat) + 1] }).action
    assert.equal(bot(8), null)
    assert.deepEqual(bot(3), accept)
    const done = step(restored.state, 3, bot(3))
    assert.deepEqual(done.state, { ...initial, messages: [{ seat: 3, text: '请重走' }] })
    assert.deepEqual(done.out, {})
    assert.equal(step(done.state, 3, accept).error.code, 'NO_OFFER')
    const again = step(done.state, 8, { type: 'move', ...legal(done.state).at(-1) })
    assert.equal(again.state.keys.length, 3)
    assert.equal(again.state.turn, 0)
  }
})

function checkUndo(before, action) {
  const seat = before.seats[before.turn]
  const after = act(before, seat, action).state
  const pending = act(after, seat, request).state
  const restored = act(pending, before.seats[1 - before.turn], accept).state
  assert.deepEqual(restored, before)
  assert.deepEqual(act(restored, seat, action).state, after)
  return after
}

test('悔棋恢复吃过路兵窗口、王车易位权、升变前棋子和无吃子计数', () => {
  const cases = [
    ['e2e4 a7a6 e4e5 d7d5', move('e5', 'd6')],
    ['e2e4 e7e5 g1f3 b8c6 f1c4 g8f6', move('e1', 'g1')],
    ['a2a4 h7h5 a4a5 h5h4 a5a6 h4h3 a6b7 h3g2', { ...move('b7', 'a8'), promote: 'n' }],
  ]
  for (const [line, action] of cases) {
    const s = create()
    for (const pair of line.split(' ')) play(s, pair.slice(0, 2), pair.slice(2))
    checkUndo(s, action)
  }
})

test('重复局面判和', () => {
  const s = create()
  for (let i = 0; i < 2; i++)
    for (const pair of [
      ['g1', 'f3'],
      ['g8', 'f6'],
      ['f3', 'g1'],
      ['f6', 'g8'],
    ])
      play(s, ...pair)
  assert.equal(s.result.winner, -1)
  assert.equal(s.result.why, '三次重复局面')
})

test('复杂易位局面的分层走法', () => {
  const s = start()
  s.board = [
    ...('r...k..r' +
      'p.ppqpb.' +
      'bn..pnp.' +
      '...PN...' +
      '.p..P...' +
      '..N..Q.p' +
      'PPPBBPPP' +
      'R...K..R'),
  ]
  assert.deepEqual(
    [1, 2, 3].map((n) => perft(s, n)),
    [48, 2039, 97862],
  )
})
test('王车易位，受攻击的中间格和失去易位权', () => {
  const s = pos({ e1: 'K', h1: 'R', e8: 'k', a8: 'r' })
  assert.ok(can(s, 'e1', 'g1'))
  play(s, 'e1', 'g1')
  assert.equal(s.board[cell('f1')], 'R')
  assert.equal(s.castle, 'kq')
  assert.equal(s.history[0].text, 'O-O')
  assert.ok(can(s, 'e8', 'c8'))
  const t = pos({ e1: 'K', h1: 'R', e8: 'k', f8: 'r' })
  assert.ok(!can(t, 'e1', 'g1'))
})
test('过路兵只能立即吃，且不能露王', () => {
  const s = create()
  for (const pair of [
    ['e2', 'e4'],
    ['a7', 'a6'],
    ['e4', 'e5'],
    ['d7', 'd5'],
  ])
    play(s, ...pair)
  const slow = structuredClone(s)
  play(s, 'e5', 'd6')
  assert.equal(s.board[cell('d5')], '.')
  assert.equal(s.history.at(-1).text, 'exd6')
  play(slow, 'a2', 'a3')
  play(slow, 'a6', 'a5')
  assert.ok(!can(slow, 'e5', 'd6'))
  const pin = pos({ e1: 'K', e5: 'P', d5: 'p', e8: 'r', a8: 'k' })
  pin.ep = cell('d6')
  assert.ok(!can(pin, 'e5', 'd6'))
  assert.equal(key(pin), key({ ...pin, ep: -1 }))
})
test('四种升变必须显式指定', () => {
  const s = pos({ e1: 'K', a7: 'P', e8: 'k' })
  const m = move('a7', 'a8')
  assert.equal(act(s, 1, m).error.code, 'INVALID_MOVE')
  for (const promote of 'qrbn')
    assert.equal(act(s, 1, { ...m, promote }).state.board[0], promote.toUpperCase())
})
test('愚人杀，逼和及子力不足', () => {
  const s = create()
  for (const step of [
    ['f2', 'f3'],
    ['e7', 'e5'],
    ['g2', 'g4'],
    ['d8', 'h4'],
  ])
    play(s, ...step)
  assert.equal(s.history.at(-1).text, 'Qh4#')
  assert.equal(s.result.winner, 1)
  const t = pos({ a8: 'k', c6: 'K', c7: 'Q' }, 1)
  assert.ok(!checked(t))
  assert.equal(legal(t).length, 0)
  assert.equal(ending(t, [], []).winner, -1)
  const v = pos({ a8: 'k', h1: 'K', b2: 'N' })
  play(v, 'b2', 'd3')
  assert.equal(v.result.why, '子力不足')
})
