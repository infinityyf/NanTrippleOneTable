import test from 'node:test'
import assert from 'node:assert/strict'
import { run } from './runtime.js'
import driver, { frame } from './rules.js'
import { maps, items, kinds, block, invalid, place, attachments, terrain } from './world.js'
import { RIGHT, LEFT, JUMP, RUN, DOWN, spawn, stepPlayer } from './physics.js'
import { setup, start, advance, score, input } from './match.js'
import { compile, scene } from './mechanisms.js'
import { Playback } from './playback.js'
import { compare } from './scripts/latency.mjs'
import { Timing } from './timing.js'
import { measure } from './scripts/jitter.mjs'
import { pack, unpack } from './wire.js'

const options = { type: 'start', map: 0, mode: 0, target: 5, seconds: 15, rounds: 12, jumps: 0, gravity: 1 }
const startState = (seats = [1, 3], bots = []) => setup(seats, bots, 38274)
function race(pieces = [], seats = [1, 3]) {
  const s = startState(seats)
  start(s, options)
  return Object.assign(s, { phase: 'run', age: 0, elapsed: 0, limit: 900, blocks: pieces, now: 1000 })
}
function action(s, seat, a, t = 50) {
  frame({
    state: s,
    now: s.now + t,
    seats: s.players.map((p) => p.seat),
    inputs: [{ seat, action: { epoch: s.epoch, ...a }, received: s.now + 1 }],
  })
}
test('人数、空席、观众、机器人和开局授权', () => {
  for (const seats of [[2], [1, 3], [1, 2, 3, 4]]) {
    const bots = seats.slice(1)
    const x = run(driver, { seats, bots, op: 'setup' })
    assert.equal(x.views.length, seats.length + 1)
    assert.deepEqual(x.views[0], x.views.at(-1))
    assert.equal(Object.hasOwn(x.views[0], 'seed'), false)
    assert.deepEqual(run(driver, { op: 'bot', view: x.views[0], seat: 3 }), { action: null })
    const act = { op: 'act', seat: seats[0], seats, state: x.state, action: options }
    assert.equal(run(driver, act).error.code, 'HOST_ONLY')
    assert.equal(run(driver, { ...act, hostSeat: 8 }).error.code, 'HOST_ONLY')
    const result = run(driver, { ...act, hostSeat: act.seat })
    assert.deepEqual(result.out, { running: true })
    assert.equal(result.views[0].phase, 'draft')
    assert.equal(x.state.phase, 'lobby')
  }
})
test('投票和个人让分限于本人，后端拒绝越界或夹带字段', () => {
  const a = {
    op: 'act',
    seat: 3,
    hostSeat: 1,
    seats: [1, 3],
    state: startState(),
    action: { type: 'style', skin: 29, hand: 4, vote: 2 },
  }
  const { state } = run(driver, a)
  assert.equal(state.players[0].hand, 100)
  assert.equal(state.players[1].hand, 40)
  assert.equal(run(driver, { ...a, seat: 1, state, action: options }).state.map, 2)
  assert.equal(run(driver, { ...a, action: { ...a.action, score: 5 } }).error.code, 'INVALID')
  assert.equal(run(driver, { ...a, action: { ...a.action, skin: 30 } }).error.code, 'INVALID')
})
test('两名玩家同时抢同一件，按接收时刻只接受一次；双礼盒后起跑', () => {
  const s = startState()
  start(s, options)
  s.now = 1000
  const pick = { type: 'pick', slot: 0, epoch: s.epoch }
  const msg = (seat, received, action = pick) => ({ seat, received, action })
  const result = frame({
    state: s,
    seats: [1, 3],
    now: 1050,
    inputs: [msg(1, 1020), msg(3, 1010), msg(3, 1005, {}), msg(9, 1002), msg(1, 100, null)],
  })
  assert.deepEqual(
    result.state.players.map((p) => p.pick),
    [-1, 0],
  )
  action(s, 1, { type: 'pick', slot: 1 })
  assert.equal(s.phase, 'build')
  action(s, 3, { type: 'place', r: 0, x: 4, y: 11 })
  assert.equal(s.players[1].placed, false)
  for (const seat of [1, 3]) action(s, seat, { type: 'skip' })
  assert.equal(s.pass, 2)
  action(s, 1, pick)
  assert.equal(s.players[0].pick, -1)
  for (const [i, seat] of [1, 3].entries()) action(s, seat, { type: 'pick', slot: i })
  for (const seat of [1, 3]) action(s, seat, { type: 'skip' })
  assert.equal(s.phase, 'count')
  for (let i = 0; i < 12; i++) advance(s, s.now + 250)
  assert.equal(s.phase, 'run')
})
test('超时自动选牌，投影恢复后仍按剩余时间推进', () => {
  const s = startState()
  start(s, options)
  for (let i = 0; i <= 60; i++) advance(s, 1000 + i * 250)
  assert.equal(s.phase, 'build')
  assert.equal(new Set(s.players.map((p) => p.pick)).size, 2)
  const copy = JSON.parse(JSON.stringify(s))
  for (let i = 0; i < 105; i++) {
    advance(s, s.now + 250)
    advance(copy, copy.now + 250)
  }
  assert.deepEqual(copy, s)
  assert.equal(s.phase, 'draft')
  assert.equal(s.pass, 2)
})
test('地形、禁区、贴附、黑洞和爆破', () => {
  const s = startState()
  assert.ok(invalid(0, [], block('wood', 3, 10)))
  assert.ok(invalid(0, [], block('coin', 30, 11)))
  assert.ok(invalid(0, [], block('black_hole', 7, 9)))
  assert.ok(invalid(0, [], block('barbed_wire', 10, 11)))
  assert.ok(invalid(0, [], block('wood', 33, 7)))
  assert.ok(invalid(0, [], block('wood', 10, 17, 1)))
  assert.equal(place(s, block('wood', 10, 12, 0, 1, 1)), '')
  assert.equal(place(s, block('barbed_wire', 11, 11, 0, 3, 2)), '')
  assert.ok(place(s, block('barrel', 11, 11, 0, 1, 3)))
  assert.equal(place(s, block('mini_bomb', 10, 12, 0, 1, 4)), '')
  assert.equal(s.blocks.length, 0)
  assert.equal(place(s, block('mega_bomb', 19, 13, 0, 1, 5)), '')
  assert.equal(terrain(0).length, 2)
})
test('蜂蜜不能合并两台驱动，单驱动带动附着木板', () => {
  const motor = block('blue_platform', 12, 13, 0, 1, 1),
    honey = block('honey_glue', 12, 12, 0, 3, 2)
  const blocks = [motor, honey, block('wood', 12, 11, 0, 1, 3)]
  assert.equal(attachments(blocks)[3], 1)
  const { sprites } = scene(compile(0, blocks), 60)
  assert.equal(sprites[0].x, sprites[2].x)
  assert.ok(sprites[0].x > 12 && sprites[0].x < 14)
  assert.equal(attachments([motor, honey, block('gear', 12, 11, 0, 1, 3)]), null)
})
function physics(n, keys, update = () => {}, pieces = []) {
  const s = race(pieces),
    p = s.players[0],
    level = compile(s.map, s.blocks)
  let min = 13
  update(p)
  for (let i = 0; i < n; i++) {
    s.previous = s.world
    s.world = scene(level, ++s.time, s.fx, s.damage)
    s.elapsed++
    p.keys = keys(i, p)
    stepPlayer(p, s)
    min = Math.min(min, p.y)
  }
  return { p, height: 13 - min, s }
}
test('长按约 5 格，短按约 1 格，移动速度、下蹲与土狼跳', () => {
  const full = physics(65, () => JUMP),
    short = physics(65, (i) => (i === 0 ? JUMP : 0))
  assert.ok(full.height > 4.8 && full.height < 5.2)
  assert.ok(short.height > 0.92 && short.height < 1.4)
  assert.equal(full.p.y, 13)
  assert.equal(physics(10, () => RIGHT | RUN).p.vx, 12)
  assert.equal(physics(10, () => RIGHT).p.vx, 7.7)
  assert.equal(physics(5, () => DOWN | RIGHT).p.x, 5)
  const jump = physics(
    5,
    (i) => RIGHT | RUN | (i === 4 ? JUMP : 0),
    (p) => {
      p.x = 8.38
      p.vx = 12
    },
  )
  assert.ok(jump.p.vy < -18)
})
test('墙跳两种方向力度，弹簧、传送门、尖刺与金币触发', () => {
  const wall = [block('wood', 10, 10, 1, 1, 1)]
  const hit = (p) => {
    p.x = 9.55
    p.y = 12
    p.vx = 12
    p.ground = p.grace = 0
  }
  const normal = physics(2, (i) => RIGHT | (i ? JUMP : 0), hit, wall)
  const sprint = physics(2, (i) => RIGHT | RUN | (i ? JUMP : 0), hit, wall)
  assert.ok(normal.p.vy < sprint.p.vy && normal.p.vx > sprint.p.vx)
  assert.ok(
    physics(
      8,
      () => 0,
      (p) => {
        p.x = 12
        p.y = 11.98
        p.ground = 0
      },
      [block('spring', 11, 12, 0, 1, 1)],
    ).p.vy < -15,
  )
  assert.equal(
    physics(1, () => 0, undefined, [
      block('teleporter', 5, 11, 0, 1, 1),
      block('teleporter', 24, 11, 0, 3, 2),
    ]).p.x,
    24.5,
  )
  assert.equal(physics(1, () => 0, undefined, [block('spike_ball', 5, 12, 0, 3, 1)]).p.killer, 3)
  assert.deepEqual(physics(1, () => 0, undefined, [block('coin', 5, 12, 0, 3, 1)]).p.coins, [1])
})
test('单批多次输入不会加速，失联停步，过期、错席、越界和重放不生效', () => {
  const s = race(),
    p = s.players[0]
  const msg = (seq, mask, received = 1010, seat = 1) => ({
    seat,
    received,
    action: { type: 'keys', mask, seq, epoch: s.epoch },
  })
  frame({
    state: s,
    seats: [1, 3],
    now: 1050,
    inputs: [msg(1, 2), msg(2, 9), msg(2, 2), msg(3, 3, 500), msg(3, 2, 1011, 5), msg(3, 128)],
  })
  assert.equal(p.keys, 9)
  assert.equal(p.seq, 2)
  assert.equal(s.elapsed, 3)
  advance(s, 1150)
  advance(s, 1400)
  advance(s, 1550)
  assert.equal(p.keys, 0)
  assert.equal(p.vx, 0)
  const copy = JSON.parse(JSON.stringify(s))
  advance(copy, 1650)
  advance(s, 1650)
  assert.deepEqual(copy, s)
  advance(s, 999999)
  assert.equal(s.elapsed - copy.elapsed, 15)
})
test('积分、太简单仍有金币、全灭零分与自杀排除', () => {
  const s = race([block('coin', 15, 12, 0, 1, 4)])
  const [a, b] = s.players
  a.finish = 52
  b.finish = 68
  a.coins = [4]
  score(s)
  assert.equal(a.score, 60)
  assert.equal(b.score, 0)
  assert.equal(s.blocks.length, 0)
  a.finish = b.finish = 0
  b.killer = 1
  a.coins = []
  score(s)
  assert.equal(a.score, 60)
  a.finish = 54
  b.killer = 3
  score(s)
  assert.equal(a.score, 180)
  assert.equal(b.score, 0)
  b.killer = 1
  score(s)
  assert.equal(a.score, 320)
  a.finish = 0
  b.finish = 60
  b.killer = 0
  b.hand = 50
  score(s)
  assert.equal(b.score, 100)
})
test('三人单独死后通关叠加，连续弱势逆袭，达到目标即决胜', () => {
  const s = race([], [1, 2, 4])
  Object.assign(s.players[1], { finish: 21, dead: 8, miss: 2, behind: true, score: 300 })
  score(s)
  assert.equal(s.players[1].score, 500)
  assert.deepEqual(s.winners, [2])
})
test('多人同轮达标，60 秒加赛复活、先到夺冠与超时平局', () => {
  const s = race([], [1, 2, 4])
  Object.assign(s.players[0], { finish: 10, score: 440 })
  Object.assign(s.players[1], { finish: 20, score: 450 })
  score(s)
  assert.equal(s.after, 'sudden')
  s.players.forEach((p) => (p.ready = true))
  for (let i = 0; i < 13; i++) advance(s, s.now + 250)
  assert.equal(s.limit, 3600)
  assert.equal(s.sudden, true)
  s.players[0].dead = 1
  advance(s, s.now + 50)
  assert.equal(s.players[0].dead, 0)
  const t = structuredClone(s)
  t.age = 3599
  advance(t, t.now + 50)
  assert.equal(t.phase, 'end')
  assert.deepEqual(t.winners, [])
  s.players[2].x = 30
  advance(s, s.now + 50)
  assert.deepEqual(s.winners, [4])
  assert.equal(s.phase, 'end')
})
test('50 种物件均可序列化、旋转、执行 3 秒并生成合法视图', () => {
  assert.equal(kinds.length, 50)
  for (const [i, k] of kinds.entries()) {
    const s = race([block(k, 13, 9, i % 4, 1, 1)])
    for (let n = 0; n < 12; n++) advance(s, s.now + 250)
    const snap = driver.view.parse(pack(s))
    assert.equal(unpack(snap).blocks[0].k, k)
    assert.ok(!JSON.stringify(s).includes('null'), k)
  }
})
test('六张图从选道具跑至真正结算且可恢复', () => {
  for (let map = 0; map < maps.length; map++) {
    const seats = [1, 2, 3, 4],
      s = setup(seats, seats, 17)
    start(s, { ...options, map, rounds: 1 })
    let out,
      phases = new Set()
    for (let i = 1; i <= 500; i++) {
      const x = frame({ state: s, now: i * 250, inputs: [], seats })
      phases.add(s.phase)
      if (i % 12 === 0) driver.view.parse(x.views[0])
      if (x.out.scores) {
        out = x.out
        break
      }
    }
    for (const phase of ['draft', 'build', 'count', 'run', 'end']) assert.ok(phases.has(phase))
    assert.equal(out.scores.length, 4)
    assert.ok(out.scores.every(Number.isSafeInteger))
  }
})
test('同批极短按跳跃依然触发小跳，不吞掉按键', () => {
  const s = race()
  const inputs = [4, 0].map((mask, i) => ({
    seat: 1,
    received: 1001 + i,
    action: { type: 'keys', mask, seq: i + 1, epoch: s.epoch },
  }))
  frame({ state: s, now: 1050, seats: [1, 3], inputs })
  assert.ok(s.players[0].vy < 0 && s.players[0].vy > -11)
})
test('单人创意局重选、跳过、跑图超时和正常结算', () => {
  const s = startState([2])
  start(s, { ...options, mode: 3, rounds: 1 })
  s.now = 1000
  assert.equal(s.box.length, 50)
  action(s, 2, { type: 'pick', slot: 0 })
  action(s, 2, { type: 'swap', slot: 49 })
  assert.equal(s.players[0].pick, 49)
  action(s, 2, { type: 'skip' })
  for (let i = 0; i < 106; i++) advance(s, s.now + 250)
  assert.equal(s.phase, 'end')
  assert.deepEqual(s.winners, [2])
})
test('落脚移动平台后随平台移动，碰撞体位置与机关时钟一致', () => {
  const result = physics(
    55,
    () => 0,
    (p) => {
      p.x = 11
      p.y = 12
      p.ground = 1
    },
    [block('blue_platform', 10, 12, 0, 3, 1)],
  )
  assert.ok(Math.abs(result.p.x - (11 + 55 / 30)) < 0.045)
  assert.equal(result.p.ground, 1)
})
test('已过期的控制样本不会污染下个回合，暂停的时钟不额外推进', () => {
  const s = race()
  const m = { seat: 1, received: 1000, action: { epoch: s.epoch - 1, type: 'keys', mask: JUMP, seq: 4 } }
  frame({ state: s, seats: [1, 3], now: 1050, inputs: [m] })
  assert.equal(s.players[0].seq, 0)
  const t = s.tick
  advance(s, 1050)
  advance(s, 1005)
  assert.equal(s.tick, t)
})

test('高刷新率与缺包情况下的匀速回放没有停步、回跳或超速追帧', () => {
  for (const hz of [60, 120, 144])
    for (const jitter of [false, true]) {
      for (const record of [...measure(hz, jitter), ...measure(hz, jitter, 140)]) {
        assert.equal(record.back + record.pauses, 0)
        assert.ok(record.p95ErrorPct < 10 && record.maxErrorPct < 15)
      }
    }
})
test('连续快照可独立解码，方块编号、旋转、坐标和稀疏席位保持一致', () => {
  const objects = Array.from({ length: 48 }, (_, i) =>
    block(kinds[i], i % 36, (i % 19) + 1, i % 4, 12, i + 1),
  )
  const s = race(objects, [1, 3, 6, 12])
  s.players[1].wallId = 12
  s.players[1].coins = [4, 7]
  const view = () => driver.view.parse(JSON.parse(JSON.stringify(pack(s))))
  const a = unpack(view()),
    b = unpack(view(), a)
  assert.deepEqual(a.blocks, objects)
  assert.equal(a.blocks, b.blocks)
  assert.equal(a.players[1].wallId, 12)
  assert.equal(a.players[1].gold, 2)
  s.blocks[1] = block('gear', 35, 19, 3, 2, 2)
  const c = unpack(view(), b)
  assert.notEqual(b.blocks, c.blocks)
  assert.deepEqual(c.blocks, s.blocks)
  assert.deepEqual(c, unpack(view()))
})
test('重新进入竞速或失去控制时清掉旧输入与预测，长时间断流停止外推', () => {
  const replay = new Playback(),
    s = race(),
    level = compile(0, [])
  const a = unpack(pack(s))
  replay.receive(a, 1, 100)
  replay.mark(1, RIGHT | JUMP, 101)
  const actor = replay.sample(a, level, RIGHT | JUMP, 110)[0]
  assert.ok(actor.y < a.players[0].y)
  assert.equal(a.players[0].keys, 0)
  replay.sample(a, level, RIGHT, 600)
  const time = replay.renderState.time
  replay.sample(a, level, RIGHT, 1500)
  assert.equal(time, replay.renderState.time)
  assert.ok(time <= 14)
  replay.latency = 150
  replay.sample(a, level, RIGHT, 1600)
  assert.ok(replay.renderState.time <= 18)
  replay.receive(a, null, 1510)
  assert.equal(replay.local, null)
  assert.equal(replay.pending.length, 0)
  assert.equal(replay.history.length, 1)
  replay.receive({ ...a, phase: 'score' }, null, 1520)
  assert.equal(replay.history.length, 0)
})
test('高延迟连续跑动时，快照晚到 140 ms 仍在前进，丢失时最多预测 18 帧', () => {
  const replay = new Playback(),
    level = compile(0, [])
  const view = unpack(pack(race()))
  Object.assign(view.players[0], { keys: RIGHT, vx: 7.7 })
  replay.observe(270)
  replay.receive(view, 1, 400)
  replay.mark(1, RIGHT, 170)
  let prev = replay.sample(view, level, RIGHT, 400)[0].x
  for (let at = 407; at <= 540; at += 7) {
    const x = replay.sample(view, level, RIGHT, at)[0].x
    assert.ok(x - prev > 0.001)
    assert.ok(replay.renderState.time <= 18)
    prev = x
  }
  const stopped = replay.sample(view, level, RIGHT, 1000)[0].x
  assert.equal(replay.renderState.time, 18)
  assert.equal(replay.sample(view, level, RIGHT, 1600)[0].x, stopped)
})
test('跨局布局缓存按地图、破损和完整方块区分', () => {
  const blocked = race([block('wood', 6, 10, 1, 1, 1)])
  const clear = race([block('wood', 16, 10, 1, 1, 1)])
  const broken = structuredClone(blocked)
  broken.damage[1] = 3
  for (const room of [blocked, clear, broken]) {
    for (let i = 0; i < 6; i++) action(room, 1, { type: 'keys', seq: i + 1, mask: RIGHT })
  }
  assert.ok(blocked.players[0].x < 6)
  assert.ok(clear.players[0].x > 6)
  assert.equal(broken.players[0].x, clear.players[0].x)
})

test('崩塌之桥被踩碎的地形允许重建且不能支撑冰面或蜂蜜', () => {
  const s = race()
  s.map = 5
  const tile = block('crumbling_block', 10, 9, 0, 1, 2)
  const ice = block('ice', 10, 8, 0, 1, 3),
    honey = block('honey_glue', 10, 8, 0, 1, 4)
  assert.equal(place(s, honey), '')
  assert.ok(invalid(5, [], tile, {}))
  s.damage[110] = 2
  Object.assign(s.players[0], { x: 10.5, y: 8.99, vy: 1, ground: 0 })
  advance(s, s.now + 50)
  assert.equal(s.damage[110], 3)
  assert.equal(s.blocks.length, 0)
  assert.ok(invalid(5, [], honey, s.damage))
  assert.ok(invalid(5, [], ice, s.damage))
  const view = unpack(pack(s))
  assert.equal(invalid(view.map, view.blocks, tile, view.damage), '')
  assert.ok(place(s, ice))
  assert.equal(place(s, tile), '')
  assert.equal(place(s, honey), '')
  assert.equal(place(s, block('mini_bomb', 10, 9, 0, 1, 5)), '')
  assert.deepEqual(s.blocks, [])
})

test('高延迟首跳和起步在下一次绘制响应，不等权威包才加速', () => {
  for (const hz of [60, 144])
    for (const mask of [2, 4])
      for (const warm of [true, false]) {
        const high = compare(hz, 190, mask, warm)
        assert.ok(high.localP95 <= 1000 / hz + 0.2)
        assert.ok(high.confirmP95 > 220)
        assert.ok(high.otherP95 >= 190 && high.otherP95 < 265)
        assert.ok(high.distanceAt150 >= (mask === 2 ? 0.85 : 2.5))
        assert.ok(Number(high.largestReversal) < 0.02)
      }
})
test('抢选与建造回执用于预估传输耗时，跨阶段保留，换座清空', () => {
  const p = new Playback()
  p.observe(215)
  p.observe(213)
  p.observe(218)
  p.observe(640)
  p.observe(1200)
  p.reset(true)
  assert.ok(p.latency > 185 && p.latency < 195)
  p.reset()
  assert.equal(p.latency, 24)
  assert.deepEqual(p.delays, [])
})
test('计时从按键开始，过滤无位移和迟到的旧视图，不把方向键长按当多次起步', () => {
  const stats = new Timing()
  const base = { x: 5, y: 13, ground: -1, vx: 0 }
  stats.rendered(base, 0)
  stats.key(1, 2, 0, 20)
  stats.rendered(base, 24)
  stats.rendered({ ...base, x: 5.05 }, 31)
  stats.key(2, 2, 2, 152)
  stats.view(2, 215)
  assert.deepEqual(stats.motion, [11])
  assert.deepEqual(stats.inputs, [195])
  stats.key(3, 4, 2, 230)
  stats.clearPhase()
  stats.view(3, 320)
  stats.rendered({ ...base, y: 12.7 }, 334)
  assert.deepEqual(stats.motion, [11])
  assert.deepEqual(stats.inputs, [195])
  for (let i = 0; i < 200; i++) stats.receipt(i)
  assert.equal(stats.replies.length, 96)
})
test('分开统计动画、补绘与收包间隔，切回时排除离开页面的时间', () => {
  const t = new Timing()
  const p = { ground: -1, x: 5, y: 13, vx: 0 }
  t.animation(0)
  t.rendered(p, 1)
  t.key(1, JUMP, 0, 6)
  t.rendered({ ...p, y: 12.8 }, 26, true)
  t.view(1, 200)
  t.animation(420)
  t.rendered(p, 421)
  t.view(1, 250)
  t.key(2, RIGHT, 0, 425)
  t.rendered(p, 730)
  t.clearPhase()
  t.animation(9000)
  t.rendered(p, 9001)
  t.view(0, 9100)
  assert.deepEqual(t.animationGaps, [420])
  assert.deepEqual(t.drawGaps, [25, 395, 309])
  assert.deepEqual(t.gaps, [50])
  assert.deepEqual(t.motion, [20])
  assert.equal(t.expired, 1)
  assert.equal(t.extraDraws, 1)
})
