import './motion.test.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import driver from './rules.js'
import { controls } from './actions.js'
import { decide } from './strategy.js'
import { run } from './runtime.js'
import { equipment, inReach, station, allocate } from './missions.js'
import { maps, botPath, clear, walkable, roomOf, jobCode, dist, weather } from './maps.js'
const range = (n) => Array.from({ length: n }, (_, i) => i + 1)
function create(map = 0, seats = range(6), bots = []) {
  const s = driver.setup({ seats, bots })
  assert.deepEqual(driver.reduce(s, { seat: s.leader, action: { type: 'launch', map } }), { running: true })
  step(s, 0)
  wait(s, 4300)
  return s
}
const cmd = (id, type, fields = {}) => ({ seat: id, action: { type, ...fields } })
function step(s, dt, ...inputs) {
  const now = (s.clock ?? 0) + dt
  return driver.frame(s, { now, inputs: inputs.map((c) => ({ received: now, ...c })) })
}
function wait(s, ms) {
  let out
  while (ms > 0 && !s.winner) {
    const d = Math.min(ms, 500)
    out = step(s, d)
    ms -= d
  }
  return out
}
function planBot(s, p, node) {
  p.path = botPath(maps[s.map], p, node)
  p.motion = null
}
const go = (s, p, r) => Object.assign(p, { x: maps[s.map].rooms[r].x, y: maps[s.map].rooms[r].y })
const atStation = (s, p, id) => Object.assign(p, station(maps[s.map], id))
const bad = (s) => s.actors.find((a) => a.role === 'rift')
const crew = (s) => s.actors.filter((a) => a.role !== 'rift')
const view = (s, id = null) => driver.view.parse(driver.project(s, id))
const restore = (s) => JSON.parse(JSON.stringify(s))

test('only the first human selects a valid itinerary, spectators cannot launch', () => {
  const seats = [2, 4, 8, 11],
    bots = [2, 4],
    s = driver.setup({ seats, bots })
  assert.equal(s.leader, 8)
  for (const seat of [null, ...seats]) {
    assert.equal(view(s, seat).me, null)
    assert.equal(driver.bot(view(s, seat), 2), null)
  }
  for (const [seat, map] of [
    [2, 1],
    [8, -1],
    [8, 5],
    [null, 0],
  ]) {
    assert.ok(run(driver, { op: 'act', state: s, seats, seat, action: { type: 'launch', map } }).error)
  }
  for (const seats of [range(3), range(13)]) assert.throws(() => driver.setup({ seats }))
  const all = driver.setup({ seats, bots: seats })
  const pick = run(driver, { op: 'bot', seats, seat: 2, view: view(all, 2) }).action
  assert.equal(pick.type, 'launch')
  assert.equal(driver.bot(view(all, 4), 4), null)
})
test('gapped rosters, role counts, reconnect and spectator privacy', () => {
  for (const seats of [[2, 4, 8, 12], range(7), range(8), range(12)]) {
    const s = create(1, seats)
    const observers = view(s)
    assert.deepEqual(observers.visible, [])
    assert.equal(observers.me, null)
    assert.equal(s.actors.filter((p) => p.role === 'rift').length, seats.length < 8 ? 1 : 2)
    assert.equal(s.actors.filter((p) => p.role === 'scan').length, seats.length >= 5 ? 1 : 0)
    assert.ok(s.actors.every((p) => ['pilot', 'scan', 'rift'].includes(p.role)))
    for (const id of seats) {
      const v = view(s, id)
      assert.equal(v.me.allies.length, v.me.role === 'rift' && seats.length >= 8 ? 1 : 0)
      assert.equal(v.me.jobs.length, 4)
      assert.deepEqual(v.reveal, [])
      assert.ok(v.visible.every((p) => !('role' in p) && !('jobs' in p)))
      assert.deepEqual(view(restore(s), id), v)
    }
    const projected = run(driver, { op: 'project', seats, state: s })
    assert.equal(projected.views.length, seats.length + 1)
    assert.ok(Buffer.byteLength(JSON.stringify(projected)) < 2097152)
    assert.ok(Buffer.byteLength(JSON.stringify(s)) < 524288)
  }
})
for (const [map, m] of maps.entries()) {
  test(m.name + ' · bots route every ordered pair of rooms without crossing walls', () => {
    const s = create(map),
      a = s.actors[0]
    for (const origin of m.rooms)
      for (const target of m.rooms) {
        go(s, a, origin.id)
        s.left = 420000
        planBot(s, a, target.id)
        for (let n = 0; n < 470 && a.path.length; n++) {
          step(s, 50)
          assert.ok(walkable(m, a))
        }
        assert.ok(dist(a, target) < 0.1, origin.label + ' -> ' + target.label)
      }
  })
  test(m.name + ' · a full AI table reaches a scored ending', () => {
    const seats = map % 2 ? [2, 5, 8, 11] : range(12),
      s = create(map, seats, seats)
    let out
    for (let t = 0; t < 13000 && !s.winner; t++) {
      out = step(s, 100)
      if (t % 100 === 0) view(s, seats[0])
    }
    assert.ok(s.winner)
    assert.equal(out.scores.length, seats.length)
    assert.ok(out.scores.includes(0) && out.scores.includes(1))
    assert.equal(view(s).reveal.length, seats.length)
  })
}
test('server clock bounds speed, ignores invalid commands and stops stale motion', () => {
  const s = create(),
    p = s.actors[0],
    before = { ...p }
  const circle = cmd(1, 'move', { x: 1, y: 1 })
  step(
    s,
    0,
    ...Array(10).fill(circle),
    cmd(1, 'move', { x: Infinity, y: 1 }),
    cmd(1, 'route', { to: 99 }),
    cmd(2, 'vote', { target: 0 }),
  )
  assert.equal(dist(p, before), 0)
  step(s, 100)
  assert.ok(Math.abs(dist(p, before) - 22.5) < 0.001)
  wait(s, 550)
  const stop = { ...p }
  step(
    s,
    100,
    { ...circle, received: s.clock - 1000 },
    cmd(1, 'move', { x: 0, y: 1, seat: 4 }),
    cmd(1, 'move', { x: 4, y: 4 }),
    cmd(99, 'call'),
  )
  wait(s, 200)
  assert.equal(dist(p, stop), 0)
  for (const goal of ['center', 'station', 'hatch']) {
    const legacy = cmd(1, 'route', { to: 2, goal })
    assert.equal(driver.action.safeParse(legacy.action).success, false)
    step(s, 0, legacy)
    step(s, 100)
    assert.equal(dist(p, stop), 0)
  }
  assert.equal('to' in view(s, 1).me, false)
  assert.equal('goal' in view(s, 1).me, false)
  step(s, 0, cmd(1, 'move', { x: 0, y: 0 }))
  assert.deepEqual(p.path, [])
})
test('all roles, ghosts, corridors and analog inputs share one walking speed', () => {
  for (const [map, m] of maps.entries()) {
    const s = create(map, range(12))
    const lane = m.lanes
      .map((l) => ({ x: l.x + (l.ux * l.length) / 2, y: l.y + (l.uy * l.length) / 2 }))
      .find((p) => roomOf(m, p) === -1 && walkable(m, p))
    assert.ok(lane)
    for (const origin of [m.rooms[0], lane])
      for (const ghost of [true, false]) {
        for (const [x, y] of [
          [1, 0],
          [1, 1],
          [0.1, 0],
          [0.2, -0.3],
        ]) {
          for (const a of s.actors) Object.assign(a, { x: origin.x, y: origin.y, ghost })
          step(s, 0, ...s.actors.map((a) => cmd(a.id, 'move', { x, y })))
          step(s, 100)
          for (const p of s.actors) assert.ok(Math.abs(dist(p, origin) - 22.5) < 1e-6, m.name + ' ' + p.role)
          step(s, 0, ...s.actors.map((a) => cmd(a.id, 'move', { x: 0, y: 0 })))
          step(s, 100)
          for (const p of s.actors) assert.ok(Math.abs(dist(p, origin) - 22.5) < 1e-6)
        }
      }
  }
})
test('the movement contract allows walking and hatches only', () => {
  const s = create(3)
  const p = bad(s)
  go(s, p, 1)
  const before = restore(s)
  for (const type of ['jump', 'bridge', 'ride']) {
    assert.equal(driver.action.safeParse({ type }).success, false)
    step(s, 0, cmd(p.id, type))
  }
  assert.deepEqual(s, before)
  const v = view(s, p.id)
  assert.ok(!('bridge' in v) && !('jump' in v.me))
  assert.ok(!('bridge' in s) && !('jump' in p))
})
test('direction expires after exactly 340 ms and bot waypoints share the same distance budget', () => {
  const s = create(),
    [p, q] = s.actors
  go(s, p, 0)
  go(s, q, 0)
  q.path = [
    { x: 5, y: 0 },
    { x: 10, y: 0 },
    { x: 100, y: 0 },
  ]
  step(s, 0, cmd(p.id, 'move', { x: 1, y: 0 }))
  step(s, 100)
  assert.equal(p.x, q.x)
  step(s, 240)
  assert.equal(p.x, 76.5)
  step(s, 100)
  assert.equal(p.x, 76.5)
})
test('out-of-sight identities, roles, remote targets and cooldowns', () => {
  const s = create(),
    enemy = bad(s),
    [a, b] = crew(s)
  go(s, a, 1)
  go(s, b, 0)
  go(s, enemy, 0)
  assert.ok(!view(s, a.id).visible.some((p) => p.id === enemy.id))
  step(s, 0, cmd(enemy.id, 'disable', { target: b.id }), cmd(b.id, 'jam'))
  assert.equal(s.jam, 0)
  assert.equal(b.ghost, false)
  wait(s, 15000)
  step(s, 0, cmd(enemy.id, 'disable', { target: a.id }), cmd(b.id, 'disable', { target: enemy.id }))
  assert.ok(!a.ghost && !enemy.ghost)
  step(s, 0, cmd(enemy.id, 'disable', { target: b.id }), cmd(enemy.id, 'disable', { target: crew(s)[2].id }))
  assert.equal(s.lost.length, 1)
  assert.deepEqual(view(s, a.id).lost, [])
  assert.deepEqual(view(s).lost, [])
  assert.equal(view(s, a.id).me.clue, 0)
  step(s, 0, cmd(a.id, 'report'), cmd(b.id, 'report'), cmd(b.id, 'call'))
  assert.equal(s.phase, 'run')
})
test('reports, chat throttling, secret votes, ghosts, tally and ejection', () => {
  const s = create(),
    enemy = bad(s),
    [a, b] = crew(s)
  for (const p of s.actors) go(s, p, 0)
  wait(s, 14000)
  step(s, 0, cmd(enemy.id, 'disable', { target: a.id }), cmd(b.id, 'report'))
  assert.equal(s.phase, 'meeting')
  assert.equal(view(s, b.id).me.clue, enemy.id)
  assert.equal(view(s).meeting.found, a.id)
  step(
    s,
    0,
    cmd(a.id, 'say', { text: 'blocked' }),
    cmd(b.id, 'say', { text: 'station' }),
    cmd(b.id, 'say', { text: 'second' }),
    cmd(b.id, 'vote', { target: enemy.id }),
  )
  assert.equal(b.vote, -1)
  assert.deepEqual(view(s).meeting.chat, [{ id: b.id, text: 'station' }])
  wait(s, 12000)
  const previous = view(s, enemy.id)
  step(
    s,
    0,
    cmd(a.id, 'vote', { target: enemy.id }),
    cmd(b.id, 'vote', { target: a.id }),
    cmd(b.id, 'vote', { target: enemy.id }),
    cmd(b.id, 'vote', { target: 0 }),
  )
  assert.equal(a.vote, -1)
  assert.equal(b.vote, enemy.id)
  assert.deepEqual(view(s, enemy.id), previous)
  step(s, 0, ...s.actors.map((p) => cmd(p.id, 'vote', { target: enemy.id })))
  step(s, 50)
  assert.equal(view(s).meeting.tally[enemy.id], 5)
  assert.equal(view(s).meeting.removed, enemy.id)
  const { scores } = wait(s, 4700)
  assert.equal(s.winner, '巡航组')
  assert.deepEqual(
    scores,
    s.actors.map((p) => (p === enemy ? 0 : 1)),
  )
})
test('tied and missed votes, repeat call lock, report round reset', () => {
  const s = create(0, range(4))
  wait(s, 10000)
  step(s, 0, cmd(1, 'call'))
  wait(s, 12000)
  step(s, 0, ...[1, 1, 2, 2].map((target, i) => cmd(i + 1, 'vote', { target })))
  step(s, 50)
  assert.equal(s.meeting.removed, 0)
  wait(s, 15000)
  step(s, 0, cmd(1, 'call'))
  assert.equal(s.phase, 'run')
  go(s, s.actors[1], 0)
  step(s, 0, cmd(2, 'call'))
  wait(s, 47000)
  assert.equal(s.meeting.tally[0], 4)
  assert.equal(s.meeting.removed, 0)
})
test('valid solutions, fake repairs, replay, ghost work and team victory', () => {
  const s = create(),
    a = crew(s)[0]
  a.ghost = true
  for (const p of [bad(s), ...crew(s)]) {
    for (const job of p.jobs) {
      const n = s.done
      const correct = cmd(p.id, 'task', { id: job.id, answer: jobCode(job) })
      step(s, 0, correct)
      assert.equal(job.done, false)
      atStation(s, p, job.id)
      wait(s, 1100)
      step(s, 0, cmd(p.id, 'task', { id: job.id, answer: [] }))
      assert.equal(s.done, n)
      step(s, 0, correct, correct)
      if (job.group === 'long') {
        assert.equal(s.done, n)
        assert.equal(job.step, 1)
        assert.equal(job.done, false)
        atStation(s, p, job.id)
        const finish = cmd(p.id, 'task', { id: job.id, answer: jobCode(job) })
        step(s, 0, finish)
        assert.equal(job.done, false)
        wait(s, 12000)
        step(s, 0, finish, finish)
      }
      assert.equal(s.done, n + Number(p.role !== 'rift'))
    }
  }
  assert.equal(s.winner, '巡航组')
  assert.equal(s.done, s.total)
})
test('sabotage, emergency lock, local repair and deadline', () => {
  const s = create(),
    enemy = bad(s),
    a = crew(s)[0]
  wait(s, 18000)
  go(s, a, 0)
  step(s, 0, cmd(enemy.id, 'jam'), cmd(a.id, 'call'), cmd(a.id, 'repair'))
  assert.equal(s.phase, 'run')
  assert.ok(s.jam)
  const second = restore(s)
  go(s, a, maps[0].critical)
  step(s, 0, cmd(a.id, 'repair'), cmd(enemy.id, 'jam'))
  assert.ok(s.jam)
  assert.deepEqual(s.repairs, [maps[0].backup])
  step(s, 0, cmd(a.id, 'repair'))
  assert.ok(s.jam)
  go(s, a, maps[0].backup)
  step(s, 0, cmd(a.id, 'repair'))
  assert.equal(s.jam, 0)
  wait(second, 35000)
  assert.equal(second.winner, '潜伏者')
  wait(s, 420000)
  assert.equal(s.winner, '潜伏者')
})
test('parity and exact score order for non-contiguous seats', () => {
  const s = create(4, [1, 4, 7, 12]),
    enemy = bad(s)
  go(s, enemy, 0)
  for (const p of crew(s).slice(0, 2)) {
    go(s, p, 0)
    wait(s, 23000)
    const out = step(s, 0, cmd(enemy.id, 'disable', { target: p.id }))
    if (s.winner)
      assert.deepEqual(
        out.scores,
        s.seats.map((id) => Number(id === enemy.id)),
      )
  }
  assert.equal(s.winner, '潜伏者')
})
test('public scan zone, private scan expiry and weather', () => {
  const s = create(1),
    pilot = s.actors.find((a) => a.role === 'pilot')
  const m = maps[1]
  go(s, pilot, 0)
  step(s, 0, cmd(pilot.id, 'scan'))
  assert.equal(view(s, pilot.id).me.counts.length, m.rooms.length)
  assert.deepEqual(view(s, bad(s).id).me.counts, [])
  wait(s, 6000)
  assert.deepEqual(view(s, pilot.id).me.counts, [])
  assert.equal(weather(2, 24000), -2)
  assert.equal(weather(2, 30000), -1)
  assert.notEqual(weather(4, 100), weather(4, 13000))
})
test('bundled stream worker registers frame, handles preflight and JSON restore', async () => {
  const bundled = await build({
    entryPoints: ['worker.js'],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    minify: true,
  })
  const url = 'data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].contents).toString('base64')
  globalThis.nanInput = { op: 'stream' }
  try {
    await import(url)
    const seats = range(12)
    const initial = driver.setup({ seats })
    const batch = { op: 'frame', now: 1000, seats, state: initial, inputs: [] }
    const before = globalThis.nanFrame(batch)
    assert.deepEqual(before.state, initial)
    const s = create(2, seats)
    const input = {
      ...batch,
      now: s.clock + 50,
      state: s,
      inputs: [{ ...cmd(1, 'move', { x: -1, y: 0 }), received: s.clock + 45 }],
    }
    const first = globalThis.nanFrame(input)
    assert.deepEqual(first, globalThis.nanFrame(restore(input)))
    assert.deepEqual(first.views, run(driver, input).views)
  } finally {
    delete globalThis.nanFrame
    delete globalThis.nanInput
  }
})
test('no external personal save dependency', () => {
  const compatibility = JSON.parse(readFileSync('compatibility.json', 'utf8'))
  assert.deepEqual(compatibility.reads, [compatibility.saveSchema])
  assert.doesNotMatch(readFileSync('client.js', 'utf8'), /sdk\.(write|read|remove|list)\(/)
})

for (const [map, m] of maps.entries()) {
  test(m.name + ' · every station is reachable, correctly assigned and validated', () => {
    const s = create(map, range(12))
    assert.equal(s.total, 40)
    assert.equal(new Set(s.actors.map((p) => p.jobs[0].id)).size, 1)
    for (const p of s.actors) {
      const j = p.jobs
      assert.equal(new Set([...j.map((a) => a.id), j[1].next]).size, 5)
      assert.equal(j[0].group, 'common')
      assert.equal(j[1].group, 'long')
      for (const x of j) assert.equal(x.kind, equipment[map][x.id][1])
    }
    for (const r of m.rooms.slice(1)) {
      assert.ok(walkable(m, station(m, r.id)))
      assert.ok(!inReach(m, r, r.id))
      const p = crew(s)[0]
      go(s, p, 0)
      planBot(s, p, 100 + r.id)
      wait(s, 25000)
      assert.ok(inReach(m, p, r.id))
      const j = p.jobs[0]
      Object.assign(j, { id: r.id, kind: equipment[map][r.id][1], done: false })
      wait(s, 1100)
      const action = cmd(p.id, 'task', { id: r.id, answer: jobCode(j) })
      assert.ok(driver.action.safeParse(action.action).success)
      step(s, 0, action)
      assert.ok(j.done, r.label)
    }
  })
  test(m.name + ' · every room, station and hatch is reachable on foot along permanent corridors', () => {
    const s = create(map)
    const p = s.actors[0]
    for (const room of m.rooms) {
      assert.ok(Number.isFinite(m.cost[0][room.id]))
      assert.ok(clear(m, room, room.console))
      if (room.hatch) assert.ok(clear(m, room, room.hatch))
    }
    for (const [from, to] of m.edges) {
      const a = m.rooms[from], b = m.rooms[to]
      const length = dist(a, b)
      const direction = { x: (b.x - a.x) / length, y: (b.y - a.y) / length }
      go(s, p, from)
      for (let i = 0; i < Math.floor(length / 22.5); i++) {
        const start = { ...p }
        step(s, 0, cmd(p.id, 'move', direction))
        step(s, 100)
        assert.ok(Math.abs(dist(p, start) - 22.5) < 1e-6, a.label + ' → ' + b.label)
      }
      step(s, 0, cmd(p.id, 'move', { x: 0, y: 0 }))
      assert.ok(dist(p, b) < 22.51)
    }
  })
}
test('all ten procedures have valid answer domains for every seed', () => {
  const seen = new Set()
  for (const rows of equipment) for (const [, kind] of rows.slice(1)) seen.add(kind)
  assert.equal(seen.size, 10)
  for (const kind of seen)
    for (let code = 0; code < 1024; code++) {
      const a = jobCode({ kind, code })
      assert.ok(a.length && a.length <= 5 && a.every((v) => Number.isInteger(v) && v >= 0 && v <= 7))
      if (kind === 4) assert.equal(new Set(a).size, 4)
    }
})
test('only genuine visual work produces a local certification', () => {
  for (const visual of [true, false]) {
    const s = create(0)
    s.visual = visual
    const [a, b, c] = crew(s),
      fake = bad(s)
    for (const p of [a, b, fake]) atStation(s, p, 7)
    for (const p of [a, fake]) {
      const j = p.jobs.find((j) => j.group === 'visual')
      step(s, 0, cmd(p.id, 'task', { id: j.id, answer: jobCode(j) }))
    }
    const fx = view(s, b.id).visible
    assert.equal(fx.find((p) => p.id === a.id).fx === 'certified', visual)
    assert.notEqual(fx.find((p) => p.id === fake.id).fx, 'certified')
    assert.ok(!view(s, c.id).visible.some((p) => p.id === a.id))
    assert.equal(s.done, 1)
    wait(s, 3500)
    assert.equal(view(s, b.id).visible.find((p) => p.id === a.id).fx, '')
  }
})
test('local logs and climate consoles enforce room, duration and identity checks', () => {
  const s = create(0)
  const [a, b] = crew(s)
  go(s, a, 5)
  go(s, b, 1)
  wait(s, 80)
  step(s, 0, cmd(a.id, 'device'), cmd(b.id, 'device'))
  assert.ok(view(s, a.id).me.records.some((r) => r.id === b.id && r.room === 1))
  assert.deepEqual(view(s, b.id).me.records, [])
  wait(s, 9001)
  assert.deepEqual(view(s, a.id).me.records, [])
  for (const map of [2, 4]) {
    const state = create(map),
      p = state.actors[0]
    step(state, 0, cmd(p.id, 'device'))
    assert.equal(state.clearAir, 0)
    go(state, p, 5)
    step(state, 0, cmd(p.id, 'device'))
    assert.equal(view(state).clearAir, 18000)
    wait(state, 19000)
    step(state, 0, cmd(p.id, 'device'))
    assert.equal(view(state).clearAir, 0)
  }
})
test('long job survives a meeting, reconnect and delayed second step', () => {
  const s = create(3),
    a = crew(s)[0],
    j = a.jobs[1]
  atStation(s, a, j.id)
  wait(s, 9000)
  step(s, 0, cmd(a.id, 'task', { id: j.id, answer: jobCode(j) }))
  go(s, a, 0)
  step(s, 0, cmd(a.id, 'call'))
  assert.equal(s.phase, 'meeting')
  wait(s, 55000)
  const next = restore(s),
    p = next.actors.find((q) => q.id === a.id)
  assert.equal(view(next, a.id).me.jobs[1].step, 1)
  atStation(next, p, j.id)
  wait(next, 1500)
  step(next, 0, cmd(a.id, 'task', { id: j.id, answer: jobCode(j) }))
  assert.equal(next.done, 1)
})

for (const [map, m] of maps.entries()) {
  test(m.name + ' · secret passages hide users, deny powers and skip the door log', () => {
    assert.equal(m.rooms.filter((r) => r.hatch).length, 4)
    for (const r of m.rooms.filter((r) => r.hatch)) {
      const s = create(map),
        p = crew(s)[0],
        observer = bad(s)
      const dest = m.rooms[r.hatch.to]
      assert.equal(dest.hatch.to, r.id)
      go(s, p, r.id)
      step(s, 0, cmd(p.id, 'tunnel'))
      assert.equal(p.exit, -1)
      planBot(s, p, 200 + r.id)
      wait(s, 1600)
      assert.ok(dist(p, r.hatch) < 1)
      Object.assign(observer, { x: p.x, y: p.y, scanUntil: s.elapsed + 5000, cd: 0 })
      assert.ok(view(s, observer.id).visible.some((a) => a.id === p.id))
      step(
        s,
        0,
        cmd(p.id, 'tunnel'),
        cmd(p.id, 'move', { x: 1, y: 0 }),
        cmd(observer.id, 'disable', { target: p.id }),
      )
      assert.equal(view(s, p.id).me.transit, 2000)
      const routes = driver.voice(s,s.seats).rows
      assert.equal(routes[p.id - 1],null)
      assert.equal(routes[observer.id - 1][p.id - 1],0)
      assert.equal(view(s, observer.id).me.counts[r.id], 1)
      assert.ok(!view(s, observer.id).visible.some((a) => a.id === p.id))
      assert.equal(p.ghost, false)
      assert.equal(p.motion, null)
      wait(s, 2100)
      assert.ok(dist(p, dest.hatch) < 1)
      assert.ok(driver.voice(s,s.seats).rows[p.id - 1])
      assert.ok(!s.records.some((a) => a.id === p.id && a.room === dest.id))
      step(s, 0, cmd(p.id, 'tunnel'))
      assert.equal(p.exit, -1)
      wait(s, 16000)
      step(s, 0, cmd(p.id, 'tunnel'))
      assert.equal(p.exit, r.id)
    }
  })
  test(m.name + ' · physical cover blocks sight and points behind obstacles remain navigable', () => {
    const s = create(map),
      p = s.actors[0]
    for (const r of m.rooms)
      for (const b of r.blocks) {
        assert.ok(!walkable(m, b))
        const v = { x: (b.x - r.x) / dist(b, r), y: (b.y - r.y) / dist(b, r) }
        const edge = (d) => ({ x: b.x + v.x * d, y: b.y + v.y * d })
        const near = edge(-b.r - 5),
          far = edge(b.r + 5)
        assert.ok(!clear(m, near, far))
        if (!walkable(m, far)) continue
        Object.assign(p, far)
        s.left = 420000
        planBot(s, p, r.id)
        wait(s, 4500)
        assert.ok(dist(p, r) < 1, JSON.stringify([r.label, b, p.x, p.y]))
      }
  })
}

test('a meeting interrupts a passage and a new round cannot inherit its exit', () => {
  const s = create(),
    p = crew(s)[0],
    q = crew(s)[1]
  wait(s, 9000)
  const { x, y } = maps[0].rooms[1].hatch
  Object.assign(p, { x, y })
  go(s, q, 0)
  step(s, 0, cmd(p.id, 'tunnel'), cmd(q.id, 'call'))
  assert.equal(s.phase, 'meeting')
  assert.equal(view(s, p.id).me.transit, 0)
  wait(s, 55000)
  assert.equal(s.round, 2)
  assert.equal(roomOf(maps[0], p), 0)
  assert.equal(p.exit, -1)
  p.ghost = true
  Object.assign(p, { x, y })
  step(s, 0, cmd(p.id, 'tunnel'))
  assert.equal(p.exit, -1)
})
test('bots can walk from every terminal to every other on its map', () => {
  for (const [map, m] of maps.entries()) {
    const s = create(map),
      a = s.actors[0]
    for (const start of m.rooms.slice(1)) {
      for (const end of m.rooms.slice(1)) {
        s.left = 420000
        Object.assign(a, start.stand)
        planBot(s, a, 100 + end.id)
        for (let i = 0; i < 55 && a.path.length; i++) step(s, 500)
        assert.ok(
          dist(a, end.stand) < 0.01 && inReach(m, a, end.id),
          [m.name, start.label, end.label].join('/'),
        )
      }
    }
  }
})
test('a stalled rescue times out and yields the correct team score', () => {
  const s = create()
  s.left = 60
  const out = step(s, 60)
  assert.equal(s.winner, '潜伏者')
  assert.equal(out.scores[s.seats.indexOf(bad(s).id)], 1)
  assert.equal(
    out.scores.reduce((a, b) => a + b, 0),
    1,
  )
})

const buttons = (s, p) => controls(view(s, p.id), p.id)
const button = (s, p, type) => buttons(s, p).find((o) => o.type === type)

test('all five maps use one dedicated HUD cell per action across rooms, roles and outages', () => {
  const css = readFileSync('game.css', 'utf8')
  const layout = css.match(/\.actions\s*\{[^}]*grid-template-areas:\s*([^;]+);/)[1]
  const rows = Array.from(layout.matchAll(/['"]([^'"]+)['"]/g), (m) => m[1].trim().split(/\s+/))
  assert.deepEqual(rows.map((row) => row.length), [4, 4, 4])
  const cells = new Set(rows.flat().filter((cell) => cell !== '.'))
  assert.equal(cells.size, 9)
  const seen = new Set()
  for (const [map, m] of maps.entries()) {
    const s = create(map, range(8))
    for (const p of s.actors) {
      const initial = buttons(s, p).map((o) => o.type)
      for (const room of m.rooms) {
        go(s, p, room.id)
        for (const jam of [false, true]) {
          const v = view(s, p.id)
          if (jam) {
            v.jam = 35000
            v.repairs = [m.critical, m.backup]
          }
          const options = controls(v, p.id)
          const types = options.map((o) => o.type)
          assert.deepEqual(types, initial)
          assert.equal(types.length, new Set(types).size)
          assert.ok(types.includes('task') && types.includes('report'))
          assert.equal(types.includes('disable'), p.role === 'rift')
          for (const type of types) {
            assert.ok(cells.has(type), type + ' missing its HUD cell')
            seen.add(type)
          }
        }
      }
    }
  }
  assert.deepEqual(seen, cells)
})

test('interaction controls explain range and wait time and stay usable by ghosts at the console', () => {
  for (const [map, m] of maps.entries()) {
    const s = create(map),
      p = crew(s)[0],
      j = p.jobs[0]
    assert.deepEqual(controls(view(s), null), [])
    go(s, p, 0)
    assert.equal(button(s, p, 'call').enabled, false)
    assert.match(button(s, p, 'call').hint, /冷却/)
    assert.equal(button(s, p, 'report').key, 'R')
    assert.equal(button(s, p, 'report').enabled, false)
    wait(s, 8100)
    assert.ok(button(s, p, 'call').enabled)
    assert.equal(button(s, p, 'call').key, undefined)
    go(s, p, j.id)
    wait(s, 50)
    assert.equal(button(s, p, 'task').hint, '靠近终端')
    atStation(s, p, j.id)
    assert.match(button(s, p, 'task').hint, /等待/)
    wait(s, 1100)
    assert.ok(button(s, p, 'task').enabled)
    assert.equal(button(s, p, 'task').key, 'E')
    p.ghost = true
    assert.deepEqual(buttons(s, p).filter((o) => o.enabled).map((o) => o.type), ['task'])
    go(s, p, 0)
    assert.equal(button(s, p, 'task').enabled, false)
    assert.equal(button(s, p, 'task').hint, '靠近终端')
    assert.equal(button(s, p, 'task').key, undefined)
    const lane = m.lanes[0]
    Object.assign(p, {
      x: lane.x + (lane.ux * lane.length) / 2,
      y: lane.y + (lane.uy * lane.length) / 2,
      ghost: false,
    })
    assert.ok(buttons(s, p).length >= 2)
  }
})
test('all five maps expose usable local facilities without leaking a hatch destination at range', () => {
  for (const [map, m] of maps.entries()) {
    const s = create(map),
      p = s.actors.find((a) => a.role === 'pilot')
    if (m.device) {
      const type = map === 1 ? 'scan' : 'device'
      go(s, p, m.device[0])
      assert.ok(button(s, p, type).enabled, m.name + type)
    }
    for (const r of m.rooms.filter((r) => r.hatch)) {
      go(s, p, r.id)
      assert.equal(button(s, p, 'tunnel').hint, '靠近格栅')
      Object.assign(p, { x: r.hatch.x, y: r.hatch.y })
      assert.equal(button(s, p, 'tunnel').hint, '→ ' + m.rooms[r.hatch.to].label)
    }
    step(s, 0, cmd(p.id, 'tunnel'))
    assert.ok(buttons(s, p).length > 0 && buttons(s, p).every((o) => !o.enabled))
    wait(s, 2100)
    assert.equal(button(s, p, 'tunnel').enabled, false)
    assert.match(button(s, p, 'tunnel').hint, /冷却/)
  }
})
test('Q selects only the closest visible opponent and stays separate from local actions', () => {
  const s = create(0, range(8))
  const [enemy, ally] = s.actors.filter((a) => a.role === 'rift')
  const [near, far] = crew(s)
  for (const a of s.actors) go(s, a, 1)
  go(s, enemy, 0)
  go(s, ally, 0)
  const knife = () => button(s, enemy, 'disable')
  assert.match(knife().hint, /冷却/)
  assert.equal(knife().enabled, false)
  wait(s, 13000)
  assert.equal(knife().hint, '靠近目标')
  assert.equal(knife().target, undefined)
  assert.equal(knife().enabled, false)
  go(s, near, 0).x += 24
  go(s, far, 0).x += 50
  assert.equal(knife().target, near.id)
  assert.equal(knife().hint, near.id + ' 号')
  assert.equal(button(s, enemy, 'report').key, 'R')
  assert.equal(button(s, enemy, 'call').key, undefined)
  assert.deepEqual(buttons(s, enemy).filter((b) => b.key === 'Q').map((b) => b.type), ['disable'])
  near.ghost = true
  assert.equal(knife().target, far.id)
  far.x += 50
  assert.equal(knife().enabled, false)
  enemy.ghost = true
  assert.equal(knife().enabled, false)
})

test('a witness bot reports the seat shown by the knife action and other bots understand the report', () => {
  const s = create()
  const enemy = bad(s)
  const listener = crew(s).find((p) => p.id % 3 !== 0)
  const [victim, witness] = crew(s).filter((p) => p !== listener)
  for (const p of s.actors) go(s, p, 1)
  for (const p of [enemy, victim, witness]) go(s, p, 0)
  witness.x += 45
  wait(s, 14000)
  const target = button(s, enemy, 'disable').target
  assert.equal(target, victim.id)
  step(s, 0, cmd(enemy.id, 'disable', { target }), cmd(witness.id, 'report'))
  const say = decide(view(s, witness.id), witness.id, s.seats).action
  assert.deepEqual(say, { type: 'say', text: '我看到 ' + enemy.id + ' 号出刀了。' })
  assert.equal(view(s, listener.id).me.clue, 0)
  step(s, 0, { seat: witness.id, action: say }, cmd(listener.id, 'say', { text: '我没看到。' }))
  wait(s, 12000)
  const vote = decide(view(s, listener.id), listener.id, s.seats).action
  assert.deepEqual(vote, { type: 'vote', target: enemy.id })
})

test('knife, disruption and report have separate controls and only a local repair takes E', () => {
  const s = create(),
    enemy = bad(s),
    [victim, witness] = crew(s)
  wait(s, 21000)
  for (const a of [enemy, victim, witness]) go(s, a, 0)
  const knife = button(s, enemy, 'disable')
  assert.ok(knife.enabled)
  assert.equal(knife.key, 'Q')
  assert.equal(knife.kind, 'knife')
  assert.ok(button(s, enemy, 'jam').enabled)
  assert.equal(button(s, enemy, 'jam').key, undefined)
  assert.equal(button(s, witness, 'disable'), undefined)
  step(s, 0, cmd(enemy.id, 'disable', { target: victim.id }), cmd(enemy.id, 'jam'))
  assert.equal(button(s, enemy, 'disable').enabled, false)
  assert.match(button(s, enemy, 'disable').hint, /冷却/)
  assert.equal(audio(s).rows[victim.id - 1], null)
  assert.ok(button(s, witness, 'report').enabled)
  assert.equal(button(s, witness, 'call').enabled, false)
  assert.equal(button(s, victim, 'report').enabled, false)
  go(s, witness, s.repairs[0])
  const fix = button(s, witness, 'repair')
  assert.equal(fix.key, 'E')
  assert.ok(fix.enabled)
  assert.equal(button(s, witness, 'report').enabled, false)
  step(s, 0, cmd(witness.id, 'repair'))
  assert.equal(button(s, witness, 'repair').enabled, false)
})

test('12-seat cached geometry matches independent visibility and voice on every map', () => {
  for (let i = 0; i < maps.length; i++) {
    const seats = range(12)
    const s = create(i, seats)
    for (let tick = 0; tick < 8; tick++) {
      step(s, 50, ...seats.map(id => cmd(id, 'move', { x: Math.cos(id), y: Math.sin(id) })))
      const { views, voice } = run(driver, { op: 'project', seats, state: s })
      assert.deepEqual(views, [null, ...seats].map(seat => view(s, seat)))
      assert.deepEqual(voice, driver.voice(s, seats))
    }
  }
})

const audio = s => run(driver, { op:'project', seats:s.seats, state:restore(s) }).voice
test('voice stays separate from projections for spectators, gaps, pick, distances and bots', () => {
  const seats = [2, 4, 8, 12]
  const { voice, views } = run(driver, { op:'setup', seats, bots:[4] })
  assert.deepEqual(voice.rows, [[0,0,100,100],null,[100,0,0,100],[100,0,100,0]])
  assert.ok(views.every(v => !('voice' in v) && !('rows' in v)))
  const s = create(0,seats)
  const [a,b,c,d]=s.actors
  go(s,a,0);go(s,b,0)
  assert.equal(audio(s).rows[0][1],100)
  go(s,c,0);c.x+=141
  assert.ok(audio(s).rows[0][2]>0 && audio(s).rows[0][2]<100)
  go(s,d,8)
  assert.equal(audio(s).rows[0][3],0)
})
test('in-frame elimination revokes publishing before a report, permits listening and rejects last words',()=>{
  for(const n of [4,12]) {
    const s=create(0,range(n))
    const enemy=bad(s),[a,b,c]=crew(s)
    for (const p of s.actors) go(s,p,0)
    go(s,c,8)
    wait(s,14000)
    const now=s.clock
    const previous=view(s,c.id)
    const killed=run(driver,{op:'frame',seats:s.seats,state:s,now,inputs:[{...cmd(enemy.id,'disable',{target:a.id}),received:now}]})
    assert.equal(killed.voice.rows[a.id-1],null)
    assert.equal(killed.voice.rows[b.id-1][a.id-1],100)
    assert.equal(killed.voice.channel,'field')
    assert.deepEqual(killed.views[c.id],previous)
    assert.deepEqual(killed.voice,audio(killed.state))
    const next=killed.state
    step(next,0,cmd(b.id,'report'),cmd(a.id,'say',{text:'blocked'}),cmd(c.id,'say',{text:'ok'}))
    assert.deepEqual(next.meeting.chat,[{id:c.id,text:'ok'}])
    assert.equal(audio(next).rows[a.id-1],null)
    assert.equal(audio(next).rows[c.id-1][a.id-1],100)
  }
})
test('ejected player remains listen-only on results, reload, next round and meeting; settlement restores chat',()=>{
  const s=create(),[a,b]=crew(s)
  go(s,b,0);wait(s,14000)
  step(s,0,cmd(b.id,'call'))
  wait(s,12000)
  step(s,0,...s.seats.map(id=>cmd(id,'vote',{target:a.id})))
  step(s,50)
  assert.equal(s.phase,'result')
  assert.equal(audio(s).rows[a.id-1],null)
  wait(s,16000)
  assert.equal(s.phase,'run')
  assert.equal(audio(s).rows[a.id-1],null)
  const enemy=bad(s)
  go(s,enemy,0)
  step(s,0,cmd(enemy.id,'call'),cmd(a.id,'say',{text:'no'}))
  assert.deepEqual(s.meeting.chat,[])
  assert.equal(audio(s).rows[a.id-1],null)
  wait(s,12000)
  step(s,0,...s.seats.map(id=>cmd(id,'vote',{target:enemy.id})))
  wait(s,5000)
  assert.equal(s.phase,'end')
  assert.equal(audio(s).rows[a.id-1][b.id-1],100)
})

test('a visible body stays at the fall position through ghost movement and is cleared next round', () => {
  const s = create()
  const enemy = bad(s), [victim, witness] = crew(s)
  for (const p of [enemy, victim, witness]) go(s, p, 0)
  wait(s, 14000)
  const body = { id: victim.id, x: victim.x, y: victim.y }
  step(s, 0, cmd(enemy.id, 'disable', { target: victim.id }))
  step(s, 0, cmd(victim.id, 'move', { x: 0, y: 1 }))
  wait(s, 300)
  assert.ok(dist(victim, body) > 60)
  assert.deepEqual(view(restore(s), witness.id).lost, [body])
  assert.deepEqual(view(s).lost, [])
  const report = button(s, witness, 'report')
  assert.equal(report.label, '报告尸体')
  assert.equal(report.hint, victim.id + ' 号')
  assert.ok(report.enabled)
  witness.x = 120
  assert.equal(button(s, witness, 'report').hint, '靠近尸体')
  step(s, 0, cmd(witness.id, 'report'), cmd(victim.id, 'report'))
  assert.equal(s.phase, 'run')
  witness.x = 80
  step(s, 0, cmd(witness.id, 'report'))
  assert.equal(s.meeting.found, victim.id)
  assert.equal(s.meeting.room, 0)
  wait(s, 57000)
  assert.equal(s.phase, 'run')
  assert.deepEqual(s.lost, [])
  assert.equal(button(s, witness, 'report').hint, '附近无尸体')
})
