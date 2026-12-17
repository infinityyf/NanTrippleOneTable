import test from 'node:test'
import assert from 'node:assert/strict'
import { motion } from './motion.js'
import { maps, walkable, dist } from './maps.js'
import { direction, walk, walkingSpeed } from './movement.js'

const actor = (id, x = 0, y = 94) => ({ id, x, y, face: 1, walking: false, ghost: false })

test('local movement starts and turns before the next snapshot and never changes the input view', () => {
  const poses = motion()
  const me = Object.freeze(actor(1))
  const frame = ms => poses.render(maps[0], [me], 1, ms)[0]
  poses.snapshot([me], 0, 0)
  frame(0)
  poses.input(0, -1, 1)
  const first = frame(17)
  assert.ok(first.walking && first.y < 91 && first.x === 0)
  poses.input(-1, 0, 17)
  const turned = frame(33)
  assert.equal(turned.face, -1)
  assert.ok(turned.x < -3)
  assert.equal(turned.y, first.y)
  poses.input(0, 0, 33)
  const stopped = frame(49)
  assert.equal(stopped.walking, false)
  assert.equal(stopped.x, turned.x)
  assert.deepEqual(me, actor(1))
  poses.reset()
  poses.snapshot([me], 50, 50)
  assert.deepEqual(frame(65), me)
})

test('local prediction expires without a fresh tick and cannot slide through map edges', () => {
  const poses = motion()
  const me = actor(1)
  poses.snapshot([me], 0, 0)
  poses.input(0, -1, 0)
  poses.latency(10000)
  let drawn
  for (let t = 0; t <= 1200; t += 10) {
    poses.snapshot([me], 0, t)
    drawn = poses.render(maps[0], [me], 1, t)[0]
    assert.ok(dist(me, drawn) < 60)
  }
  assert.deepEqual(drawn, me)
  assert.equal(direction(0, 0), null)
  const dir = direction(1, 1)
  assert.ok(Math.abs(Math.hypot(dir.x, dir.y) - 1) < 1e-8)
  for (const m of maps) {
    const player = actor(1)
    poses.reset()
    poses.input(1, 1, 0)
    for (let i = 0; i < 100; i++) {
      poses.snapshot([{ ...player }], i * 50, i * 50)
      const predicted = poses.render(m, [player], 1, i * 50 + 25)[0]
      assert.ok(walkable(m, predicted))
      walk(m, player, dir.x * walkingSpeed / 20, dir.y * walkingSpeed / 20)
    }
  }
})

test('visible peers interpolate on the server clock, disappear instantly and reenter without trails', () => {
  const poses = motion()
  const show = (visible, now) => poses.render(maps[0], visible, 1, now)
  const p = actor(2), q = actor(2, 22.5)
  poses.snapshot([p], 0, 0)
  show([p], 0)
  poses.snapshot([q], 100, 110)
  const a = show([q], 110)[0], b = show([q], 135)[0]
  assert.ok(a.x > 0 && b.x > a.x && b.x < q.x)
  poses.snapshot([], 150, 150)
  assert.deepEqual(show([], 150), [])
  poses.snapshot([p], 200, 200)
  assert.deepEqual(show([p], 200), [p])
  const exit = actor(2, 140)
  poses.snapshot([exit], 250, 250)
  assert.deepEqual(show([exit], 250), [exit])
})

test('12 seats under irregular delivery converge after a stop without reversing during the hold', () => {
  const poses = motion()
  let visible
  let lastY = 94
  const jitter = [0, 33, 4, 0, 30, 8, 2, 37, 6, 3]
  let i = 0
  poses.input(0, -1, 0)
  poses.latency(95)
  for (let t = 0; t <= 1500; t += 10) {
    if (i < jitter.length && t >= i * 100 + jitter[i]) {
      const y = 94 - Math.max(0, Math.min(600, i * 100 - 80)) * 0.225
      visible = Array.from({length:12}, (_, n) => actor(n + 1, (n % 4) * 20, y))
      poses.snapshot(visible, i++ * 100, t)
    }
    if (t === 600) poses.input(0, 0, t)
    const drawn = poses.render(maps[0], visible, 1, t)
    assert.equal(drawn.length, 12)
    if (t > 0 && t < 600) assert.ok(drawn[0].y < lastY)
    lastY = drawn[0].y
  }
  assert.equal(lastY, visible[0].y)
})
