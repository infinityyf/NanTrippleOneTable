import test from 'node:test'
import assert from 'node:assert/strict'
import driver from './rules.js'
import { run } from './runtime.js'

function stepFrame(state, seats, now, inputs = []) {
  return run(driver, { op: 'frame', seats, state, now, inputs })
}

test('开局、非连续席位、私牌隔离与语音矩阵合法性', () => {
  const seats = [1, 3, 4]
  const res = run(driver, { op: 'setup', seats, bots: [4] })
  assert.equal(res.views.length, 4) // spectator + 3 seats
  assert.equal(res.voice.channel, 'tavern')
  assert.deepEqual(res.voice.rows, [
    [0, 100, 100],
    [100, 0, 100],
    [100, 100, 0],
  ])
  // Non-leader cannot configure or launch
  const bad = run(driver, { op: 'act', seats, seat: 3, state: res.state, action: { type: 'launch' } })
  assert.equal(bad.error.code, 'HOST_ONLY')

  // Leader configures devil mode & launches realtime
  const cfg = run(driver, {
    op: 'act',
    seats,
    seat: 1,
    state: res.state,
    action: { type: 'configure', mode: 'devil', turnSec: 20 },
  })
  assert.equal(cfg.views[0].mode, 'devil')
  const launched = run(driver, { op: 'act', seats, seat: 1, state: cfg.state, action: { type: 'launch' } })
  assert.equal(launched.out.running, true)
  assert.equal(launched.views[0].myHand.length, 0) // spectator never sees cards
  assert.equal(launched.views[1].myHand.length, 5)
  assert.equal(launched.views[2].myHand.length, 5)
  assert.equal(launched.views[3].myHand.length, 5)
  // Secret bulletSlot and voice matrix must NEVER leak into views
  for (const v of launched.views) {
    assert.equal(JSON.stringify(v).includes('bulletSlot'), false)
    assert.equal(v.voice, undefined)
  }
})

test('经典模式：出牌、喊骗子掀牌、左轮淘汰立即撤权禁言、禁文字回退与结算恢复', () => {
  const seats = [1, 2]
  let r = run(driver, { op: 'setup', seats, bots: [] })
  r = run(driver, { op: 'act', seats, seat: 1, state: r.state, action: { type: 'launch' } })
  // Deterministic setup for exact test verification
  const st = structuredClone(r.state)
  st.phase = 'turn'
  st.tableCard = 'Q'
  st.turnSeat = 1
  st.turnLeftMs = 25000
  st.players[0].hand = ['K', 'K', 'A', 'Q', 'Q']
  st.players[0].bulletSlot = 0 // 1st trigger pull is lethal!
  st.players[1].hand = ['Q', 'Q', 'K', 'A', 'J']
  st.players[1].bulletSlot = 5

  // Seat 1 bluffs with two Kings
  let now = 1000
  r = stepFrame(st, seats, now, [{ seat: 1, received: now, action: { type: 'play', indices: [0, 1] } }])
  // Public view hides actual cards in lastPlay
  assert.equal(r.views[2].lastPlay.count, 2)
  assert.equal(r.views[2].lastPlay.claimedCard, 'Q')
  assert.equal(r.views[2].lastPlay.cards, undefined)

  // Seat 2 calls LIAR!
  now += 200
  r = stepFrame(r.state, seats, now, [{ seat: 2, received: now, action: { type: 'call' } }])
  assert.equal(r.views[0].phase, 'reveal')
  assert.equal(r.views[0].reveal.outcome, 'liar')
  assert.deepEqual(r.views[0].reveal.cards, ['K', 'K'])

  // Advance past reveal (2600ms) -> roulette_aim on seat 1
  for (let i = 0; i < 15; i++) {
    now += 200
    r = stepFrame(r.state, seats, now)
  }
  assert.equal(r.views[0].phase, 'roulette_aim')
  assert.equal(r.views[0].roulette.actorSeat, 1)

  // Advance past aim -> lethal bang on seat 1
  for (let i = 0; i < 20 && r.views[0].phase === 'roulette_aim'; i++) {
    now += 200
    r = stepFrame(r.state, seats, now)
  }
  assert.equal(r.views[0].phase, 'roulette_result')
  assert.equal(r.views[0].roulette.outcome, 'bang')
  assert.equal(r.views[1].players[0].alive, false)
  // VOICE REVOKED IN SAME TRANSACTION for eliminated seat 1, still listens to seat 2!
  assert.equal(r.voice.rows[0], null)
  assert.deepEqual(r.voice.rows[1], [100, 0])
  assert.equal(r.views[1].canChat, false)

  // Eliminated seat 1 attempting to chat during match is ignored
  now += 100
  r = stepFrame(r.state, seats, now, [{ seat: 1, received: now, action: { type: 'chat', text: '我手里是K' } }])
  assert.equal(r.views[0].chat.length, 0)

  // Advance past roulette_result -> match finishes, seat 2 wins, voice & chat restored for everyone!
  for (let i = 0; i < 15 && r.views[0].phase !== 'finished'; i++) {
    now += 200
    r = stepFrame(r.state, seats, now)
  }
  assert.equal(r.views[0].phase, 'finished')
  assert.equal(r.views[0].winnerSeat, 2)
  assert.deepEqual(r.out.scores, [15, 100])
  assert.deepEqual(r.voice.rows, [
    [0, 100],
    [100, 0],
  ])
  assert.equal(r.views[1].canChat, true)
})

test('恶魔牌单出校验与全员轮盘诅咒 + 混沌牌指定目标', () => {
  const seats = [1, 2, 3]
  let r = run(driver, { op: 'setup', seats, bots: [] })
  r = run(driver, { op: 'act', seats, seat: 1, state: r.state, action: { type: 'configure', mode: 'devil' } })
  r = run(driver, { op: 'act', seats, seat: 1, state: r.state, action: { type: 'launch' } })
  const st = structuredClone(r.state)
  st.phase = 'turn'
  st.tableCard = 'A'
  st.turnSeat = 1
  st.players[0].hand = ['D', 'A', 'K', 'Q', 'J']
  st.players[1].bulletSlot = 5
  st.players[2].bulletSlot = 5

  // Cannot mix Devil's card with another card
  let now = 500
  r = stepFrame(st, seats, now, [{ seat: 1, received: now, action: { type: 'play', indices: [0, 1] } }])
  assert.equal(r.views[0].pileCount, 0) // rejected safely

  // Solo Devil play succeeds
  now += 100
  r = stepFrame(r.state, seats, now, [{ seat: 1, received: now, action: { type: 'play', indices: [0] } }])
  assert.equal(r.views[0].pileCount, 1)

  // Seat 2 calls LIAR! -> Devil Curse triggers roulette on BOTH seat 2 and seat 3 (not seat 1!)
  now += 100
  r = stepFrame(r.state, seats, now, [{ seat: 2, received: now, action: { type: 'call' } }])
  assert.equal(r.views[0].reveal.outcome, 'devil')
  assert.equal(r.state.rouletteQueue.length, 2)
  assert.deepEqual(
    r.state.rouletteQueue.map((q) => q.actorSeat),
    [2, 3],
  )
})

test('终局单人持牌强制对决（防死锁）与 look 越界裁剪', () => {
  const seats = [1, 2]
  let r = run(driver, { op: 'setup', seats, bots: [] })
  r = run(driver, { op: 'act', seats, seat: 1, state: r.state, action: { type: 'launch' } })
  const st = structuredClone(r.state)
  st.phase = 'turn'
  st.tableCard = 'K'
  st.turnSeat = 2
  st.players[0].hand = [] // seat 1 emptied hand
  st.players[1].hand = ['K', 'Q']
  st.lastPlay = { seat: 1, cards: ['K'], count: 1, claimedCard: 'K', seq: 1 }

  const v2 = driver.project(st, 2)
  assert.equal(v2.mustCall, true)

  // Attempting to play when mustCall is true must be ignored; look values get clamped safely
  let now = 1000
  r = stepFrame(st, seats, now, [
    { seat: 2, received: now, action: { type: 'play', indices: [0] } },
    { seat: 2, received: now, action: { type: 'look', yaw: 1.9, pitch: -0.9, tilt: 0.9 } },
  ])
  assert.equal(r.views[0].phase, 'turn')
  assert.equal(r.views[2].players[1].yaw, 1.35)
  assert.equal(r.views[2].players[1].pitch, -0.55)
  assert.equal(r.views[2].players[1].tilt, 0.45)
})

test('4 人全机器人完整实时对战可正常推进至唯一胜者结算', () => {
  const seats = [1, 2, 3, 4]
  let r = run(driver, { op: 'setup', seats, bots: [1, 2, 3, 4] })
  // Bot contract check via op=bot
  const botStart = run(driver, { op: 'bot', seats, seat: 1, view: r.views[1] })
  assert.deepEqual(botStart.action, { type: 'launch' })
  r = run(driver, { op: 'act', seats, seat: 1, state: r.state, action: botStart.action })
  assert.equal(r.out.running, true)

  let now = 1000
  let finished = false
  for (let tick = 0; tick < 2500; tick++) {
    now += 200
    r = stepFrame(r.state, seats, now)
    if (r.views[0].phase === 'finished') {
      finished = true
      break
    }
  }
  assert.equal(finished, true, '4-bot match should finish cleanly')
  assert.ok(Array.isArray(r.out.scores) && r.out.scores.length === 4)
  assert.equal(r.out.scores.filter((s) => s === 100).length, 1)
  // Voice restored for all 4 seats on finish
  assert.equal(r.voice.rows.every((row) => Array.isArray(row)), true)
})

test('暗语超 24 条保持 ID 递增、结算可连发，且开局首帧支持全套 4 种姿态', () => {
  const seats = [1, 2]
  let r = run(driver, { op: 'setup', seats })
  r = run(driver, { op: 'act', seats, seat: 1, state: r.state, action: { type: 'launch' } })
  let now = 1000
  // Immediate emote on frame 1 (no 1800ms startup lock!)
  r = stepFrame(r.state, seats, now, [{ seat: 1, received: now, action: { type: 'emote', kind: 'nod' } }])
  assert.equal(r.views[1].players[0].emote, 'nod')
  // Rapid chat > 24 messages keeps monotonic id for incremental UI rendering (advance clock <=250ms/tick!)
  for (let i = 1; i <= 26; i++) {
    now += 250; r = stepFrame(r.state, seats, now)
    now += 250; r = stepFrame(r.state, seats, now, [{ seat: 1, received: now, action: { type: 'chat', text: `暗语${i}` } }])
  }
  assert.equal(r.views[1].chat.length, 24)
  assert.equal(r.views[1].chat.at(-1).id, 26)
  assert.equal(r.views[1].chat.at(-1).text, '暗语26')
  // All 4 emotes work with 900ms cooldown
  for (const kind of ['lean', 'shake', 'knock', 'nod']) {
    for (let s = 0; s < 4; s++) { now += 250; r = stepFrame(r.state, seats, now) }
    r = stepFrame(r.state, seats, now, [{ seat: 1, received: now, action: { type: 'emote', kind } }])
    assert.equal(r.views[1].players[0].emote, kind)
  }
})
