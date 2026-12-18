import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { deflateRawSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { block, invalid } from '../world.js'
import { setup, start } from '../match.js'
const bundle = JSON.parse(readFileSync('dist/release.json', 'utf8'))
globalThis.nanInput = { op: 'stream' }
await import('data:text/javascript;base64,' + Buffer.from(bundle.worker).toString('base64'))
const { nanFrame } = globalThis
assert.equal(typeof nanFrame, 'function')
const seats = [1, 2, 3, 4],
  rooms = 12
function room(n) {
  const s = setup(seats, [], 8912)
  start(s, { type: 'start', mode: 0, gravity: 1, jumps: 0, rounds: 12, seconds: 300, target: 5, map: 0 })
  Object.assign(s, { phase: 'run', elapsed: 0, age: 0, limit: 18000, now: 1000 })
  const kinds = [
    'spinning_saw',
    'spike_ball',
    'blue_platform',
    'crossbow',
    'coin',
    'wrecking_ball',
    'gear',
    'black_hole',
    'flamethrower',
    'tennisball_shooter',
    'fan',
    'treadmill',
  ]
  for (let y = 2; y < 20 && s.blocks.length < n; y += 2)
    for (let x = 9; x < 27 && s.blocks.length < n; x += 3) {
      const i = s.blocks.length
      const b = block(kinds[i % kinds.length], x, y, 0, (i % 4) + 1, i + 1)
      if (!invalid(0, s.blocks, b)) s.blocks.push(b)
    }
  assert.equal(s.blocks.length, n)
  return s
}
function check(count) {
  const states = Array.from({ length: rooms }, () => room(count)),
    times = []
  let maxState = 0,
    maxPacket = 0,
    maxView = 0,
    zipped = 0
  for (let i = 1; i <= 360; i++) {
    const start = performance.now()
    for (let r = 0; r < rooms; r++) {
      const now = 1000 + i * 50
      const inputs =
        i % 3
          ? []
          : seats.map((seat) => ({
              seat,
              received: now - 32,
              action: { type: 'keys', epoch: states[r].epoch, seq: i, mask: i % 6 ? 4 : 0 },
            }))
      const packet = nanFrame(
        JSON.parse(JSON.stringify({ op: 'frame', now, seats, inputs, state: states[r] })),
      )
      const text = JSON.stringify(packet)
      states[r] = packet.state
      maxPacket = Math.max(maxPacket, Buffer.byteLength(text))
      if (r === 0 && i % 40 === 0) {
        const view = JSON.stringify(packet.views[0])
        maxState = Math.max(maxState, Buffer.byteLength(JSON.stringify(packet.state)))
        maxView = Math.max(maxView, Buffer.byteLength(view))
        zipped = Math.max(zipped, deflateRawSync(view).length)
      }
    }
    if (i > 40) times.push(performance.now() - start)
  }
  times.sort((a, b) => a - b)
  const pt = (q) => +times[Math.floor(q * (times.length - 1))].toFixed(3)
  assert.ok(maxState < 524288 && maxPacket < 2097152)
  assert.ok(states.every((s) => s.phase === 'run'))
  return {
    rooms,
    players: 4,
    blocks: count,
    samples: times.length,
    medianMs: pt(0.5),
    p95Ms: pt(0.95),
    p99Ms: pt(0.99),
    maxMs: pt(1),
    maxState,
    maxPacket,
    maxView,
    zipped,
  }
}
const result = [check(8), check(48)]
console.table(result)
mkdirSync('output', { recursive: true })
writeFileSync('output/load.json', JSON.stringify(result, null, 2))
