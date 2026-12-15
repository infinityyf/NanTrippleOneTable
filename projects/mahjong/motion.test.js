import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arrange } from './layout.js'
import { opening, timing, turn } from './motion.js'
import { setup, project } from './rules.js'
import { reduce } from './actions.js'

const start = (mode, seats = [1, 2, 3, 4]) => {
  const s = setup({ seats })
  let n = 1
  const rand = (m) => (n = (Math.imul(1664525, n) + 1013904223) >>> 0) % m
  reduce(s, { seat: 1, action: { type: 'start', mode, limit: 1 } }, rand)
  return s
}
const view = (s, seat) => ({ data: project(s, seat), me: { seat } })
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
