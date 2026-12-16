import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arrange } from './layout.js'
import { opening, timing, turn } from './motion.js'
import { setup, project } from './rules.js'
import { legal, reduce } from './actions.js'
import { nineWan, riverSequence } from './scripts/win-case.mjs'
import { conserve } from './simulation.js'

const start = (mode, seats = [1, 2, 3, 4]) => {
  const s = setup({ seats })
  let n = 1
  const rand = (m) => (n = (Math.imul(1664525, n) + 1013904223) >>> 0) % m
  reduce(s, { seat: 1, action: { type: 'start', mode, limit: 1 } }, rand)
  return s
}
const view = (s, seat) => ({ data: project(s, seat), me: { seat } })
test('六六九九听牌 · 接炮裁决后只移走最后的九万，旧牌不亮，和张独立且不可点击', () => {
  const s = nineWan('battle', true)
  const before = arrange(view(s, 1), 1360, 720)
  assert.deepEqual(project(s, 1).waits, [5, 8])
  assert.equal(before.wins.length, 0)
  const source = before.rivers.findLast((t) => t.seat === 3)
  assert.ok(source.light)
  const last = s.serial
  reduce(s, { seat: 1, action: { type: 'hu', tile: 8 } })
  conserve(s)
  assert.equal(s.turn, 2)
  assert.equal(s.wall.length, 16)
  assert.deepEqual(s.players[1].hand, [5, 5, 8, 8])
  assert.deepEqual(s.aside, [8])
  const after = arrange(view(s, 1), 1360, 720)
  const [win] = after.wins
  assert.equal(after.targets.length, 4)
  assert.equal(after.tiles.length, 108)
  assert.equal(after.rivers.length, before.rivers.length - 1)
  assert.equal(after.rivers.findLast((t) => t.seat === 3).t, 8)
  assert.ok(after.rivers.every((t) => !t.light))
  assert.ok(after.targets.at(-1).x + after.targets.at(-1).w < win.x - win.a / 2)
  assert.ok(win.x + win.a / 2 < after.melds[0].x - after.melds[0].a / 2)
  const plan = turn(before, after, s.events.filter((e) => e.id > last))
  const start = plan.sample(1).find((t) => t.id === win.id)
  assert.ok(Math.hypot(start.x - source.x, start.y - source.y) < 1)
  assert.deepEqual(plan.sample(plan.duration), after.tiles)
  s.events = [] // Reconnection after the public log has rolled over.
  for (const i of [...s.seats, null]) {
    const f = arrange(view(s, i), 390, 844)
    assert.deepEqual(f.wins.map((t) => [t.seat, t.t]), [[1, 8]])
    assert.ok(f.hands.every((t) => t.seat === i || t.t === -1))
    assert.ok(f.tiles.includes(f.wins[0]))
  }
})

test('血流再自摸 · 保留之前的和张，摸牌移出后锁手继续', () => {
  const { before: prev, after: s, done } = riverSequence()
  assert.deepEqual(legal(prev, 1).filter((a) => a.type === 'discard'), [{ type: 'discard', tile: 8 }])
  const before = arrange(view(prev, 1), 844, 390)
  assert.deepEqual(s.players[1].wins, [8, 8])
  const after = arrange(view(s, 1), 844, 390)
  assert.equal(after.targets.length, 4)
  assert.deepEqual(after.wins.map((t) => t.t), [8, 8])
  const plan = turn(before, after, s.events.filter((e) => e.id > prev.serial))
  const source = before.hands.findLast((t) => t.seat === 1)
  assert.ok(Math.abs(plan.sample(1).find((t) => t.id === after.wins[1].id).x - source.x) < 1)
  assert.equal(s.turn, 2)
  assert.deepEqual(done.players[1].wins, [8, 8, 5])
  assert.deepEqual(done.aside, [8, 8, 5])
})

test('血流多次和牌 · 四席与旁观视角在窄屏上保留每张，手牌、和张、副露互不重叠', () => {
  const v = view(nineWan('river'), 1)
  for (const p of v.data.players) p.wins = [8, 5, 8, 2, 5, 2, 6, 4]
  for (const seat of [1, null]) {
    v.me.seat = seat
    for (const [w, h] of [[360, 640], [844, 390], [1024, 768], [1440, 810]]) {
      const f = arrange(v, w, h)
      for (const p of v.data.players) {
        const row = [...f.hands, ...f.wins, ...f.melds].filter((t) => t.seat === p.seat)
        assert.deepEqual(f.wins.filter((t) => t.seat === p.seat).map((t) => t.t), p.wins)
        let edge = -Infinity
        for (const t of row) {
          const x = t.x * Math.cos(t.rot) + (t.y / 0.82) * Math.sin(t.rot)
          assert.ok(x - t.a / 2 >= edge, t.id)
          assert.ok(t.x > t.a / 2 && t.x < w - t.a / 2 && t.y > t.a / 2 && t.y < h - t.a / 2)
          edge = x + t.a / 2
        }
      }
    }
  }
})

const pack = {
  classic: 136,
  gd: 136,
  red: 112,
  cs: 108,
  battle: 108,
  river: 108,
  hz: 136,
  sx: 108,
  duo: 36,
  tw: 144,
}
test('公开牌墙 · 十种桌规的墩数、暗牌和庄家发牌量', () => {
  for (const [mode, n] of Object.entries(pack)) {
    const seats = mode === 'duo' ? [1, 4] : mode === 'sx' ? [1, 3, 4] : [1, 2, 3, 4]
    const s = start(mode, seats)
    for (const seat of [s.dealer, null]) {
      const v = view(s, seat),
        f = arrange(v, 1440, 810)
      assert.equal(f.full.length, n)
      assert.equal(
        f.wall.length + f.hands.length + v.data.players.reduce((a, b) => a + b.flowers.length, 0),
        n,
        mode,
      )
      assert.equal(f.hands.length, (mode === 'tw' ? 16 : 13) * seats.length + 1)
      assert.equal(f.targets.length, seat ? (mode === 'tw' ? 17 : 14) : 0)
      const plan = opening(v, f)
      for (const ms of [0, 568, 1273, 2040, 3100, 3710, 3920, 4330]) {
        const tiles = plan.sample(ms)
        assert(tiles.every((p) => Number.isFinite(p.x + p.y + p.a + p.rot + p.tilt + p.lift)))
        assert(tiles.every((p) => p.t < 0 || (ms >= timing.turn && seat && p.seat === seat)))
        if (ms < 3300) assert.equal(tiles.length, n)
      }
      assert.deepEqual(plan.sample(timing.ready), f.tiles)
    }
  }
})
test('全程抽帧 · 极宽、平板和手机上的四角投影不越界', () => {
  const state = start('classic')
  for (const [w, h] of [
    [1920, 680],
    [1280, 720],
    [1024, 768],
    [768, 1024],
    [844, 390],
    [390, 760],
    [360, 640],
  ]) {
    const v = view(state, state.dealer),
      f = arrange(v, w, h),
      plan = opening(v, f)
    for (let ms = 0; ms <= 4350; ms += 23) {
      for (const p of plan.sample(ms)) {
        const c = Math.cos(p.rot),
          s = Math.sin(p.rot),
          u = Math.sin(p.tilt),
          d = Math.cos(p.tilt)
        // Conservative bounds of an unbevelled block in the fixed camera.
        const ex = (0.5 * Math.abs(c) + Math.abs(s) * (0.675 * Math.abs(d) + 0.32 * Math.abs(u))) * p.a
        const ey =
          (0.41 * Math.abs(s) +
            0.675 * Math.abs(0.82 * c * d + 0.57236 * u) +
            0.32 * Math.abs(0.82 * c * u - 0.57236 * d)) *
          p.a
        if (p.x < ex || p.x + ex > w || p.y < ey || p.y + ey > h)
          assert.fail(JSON.stringify({ w, h, ms, p, ex, ey }))
      }
    }
  }
})
test('合并事件 · 出牌从所选牌开始，下一家从消失的牌墩摸牌，观众看不见摸牌', () => {
  const s = start('classic'),
    actor = s.dealer
  const ids = [...s.seats, null]
  const snapshot = () => ids.map((i) => arrange(view(s, i), 1280, 720))
  const prev = snapshot(),
    pick = 4,
    tile = prev[actor - 1].targets[pick].t
  const serial = s.serial
  reduce(s, { seat: actor, action: { type: 'discard', tile } })
  while (s.phase === 'reply')
    reduce(s, { seat: ids.find((i) => i && project(s, i).actions.length), action: { type: 'pass' } })
  const next = snapshot(),
    events = s.events.filter((e) => e.id > serial)
  assert.deepEqual(
    events.map((e) => e.kind),
    ['出牌', '摸牌'],
  )
  for (const [i, seat] of ids.entries()) {
    const before = prev[i],
      after = next[i],
      plan = turn(before, after, events, [pick])
    const source = before.wall[0]
    assert.equal(after.wall.length, before.wall.length - 1)
    assert.deepEqual(after.wall, before.wall.slice(1))
    if (seat === actor) {
      const leaving = plan.sample(1).find((p) => p.id === 'r' + actor + '-0')
      assert(Math.abs(leaving.x - before.hands.find((p) => p.seat === actor && p.k === pick).x) < 1)
    }
    const drawn = after.hands.filter((t) => t.seat === s.turn).at(-1)
    assert.equal(drawn.t, seat === s.turn ? s.drawn : -1)
    const early = plan.sample(plan.delay + 1).find((t) => t.id === drawn.id)
    assert(Math.abs(early.x - source.x) < 1 && Math.abs(early.y - source.y) < 2)
    for (let ms = 0; ms < plan.duration; ms += 32) {
      const items = plan.sample(ms)
      assert.equal(items.length, 136)
      assert(items.filter((t) => t.id.startsWith('h') && t.seat !== seat).every((t) => t.t < 0))
      if (!seat) assert(items.every((p) => p.t < 0 || p.t === tile))
    }
    assert.deepEqual(plan.sample(plan.duration), after.tiles)
  }
})
