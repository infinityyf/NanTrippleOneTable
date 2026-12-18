// Local benchmark. No live game, account, socket, disk persistence or database.
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { deflateRawSync } from 'node:zlib'
import assert from 'node:assert/strict'
import driver from '../rules.js'
import { maps } from '../maps.js'
import { trigger } from '../events.js'
import { launch } from '../setup.js'
import { defaults } from '../catalog.js'
const pkg = JSON.parse(readFileSync('dist/release.json', 'utf8'))
globalThis.nanInput = { op: 'stream' }
await import('data:text/javascript;base64,' + Buffer.from(pkg.worker).toString('base64'))
const seats = Array.from({ length: 12 }, (_, i) => i + 1)
console.log(pkg.manifest.id, pkg.manifest.version, process.version, '12 seats, 12 maps, 50ms ticks')
for (const scenario of ['moving', 'routes', 'doors']) {
  const costs = [],
    sizes = [],
    compressed = []
  let frames = 0,
    inputs = 0
  for (let map = 1; map <= 12; map++) {
    const lock = map === 10 ? '随机锁门' : '锁门'
    if (scenario === 'doors' && !(lock in maps[map].hazards)) continue
    const s = driver.setup({ seats })
    Object.assign(s, defaults(12), { map, mode: map === 9 ? 'corruption' : 'plus', last: 0 })
    s.ps.forEach((p, i) =>
      Object.assign(p, i < 3 ? { role: 'duck', team: '鸭' } : { role: 'goose', team: '鹅' }),
    )
    launch(s)
    if (scenario === 'doors') trigger(s, lock, maps[map].hazards[lock], s.ps[0])
    let state = JSON.stringify(s)
    for (let frame = 1; frame <= 200; frame++) {
      const now = frame * 50
      const route = scenario !== 'moving' && frame % 5 === 1
      const commands =
        route || (scenario === 'moving' && frame % 2 === 1)
          ? seats.map((seat, j) => {
              const k = (j + Math.floor(frame / 10)) % 4
              return {
                seat,
                received: now - 23,
                action: route
                  ? { type: 'walk', i: (j + Math.floor(frame / 5)) % maps[map].nodes.length }
                  : { type: 'move', x: [0, 1, 0, -1][k], y: [1, 0, -1, 0][k] },
              }
            })
          : []
      inputs += commands.length
      const start = performance.now()
      const out = globalThis.nanFrame({ op: 'frame', state: JSON.parse(state), seats, now, inputs: commands })
      const batch = JSON.stringify(out)
      const dt = performance.now() - start
      assert.equal(out.views.length, 13)
      assert.equal(out.views[0].self, undefined)
      assert.equal(out.state.phase, 'roam')
      assert.ok(Buffer.byteLength(batch) < 2097152)
      if (dt > 15 && process.env.GGD_TRACE_FRAMES) console.error({ scenario, map, frame, ms: dt.toFixed(1) })
      costs.push(dt)
      frames++
      state = JSON.stringify(out.state)
      if (frame % 5 === 1)
        for (const v of out.views.slice(1)) {
          const msg = JSON.stringify(v)
          sizes.push(Buffer.byteLength(msg))
          compressed.push(deflateRawSync(msg).length)
        }
    }
  }
  const pct = (a, p) => Number(a.toSorted((x, y) => x - y)[Math.ceil(a.length * p) - 1].toFixed(2))
  console.log(
    JSON.stringify({
      scenario,
      frames,
      inputs,
      frameMs: { median: pct(costs, 0.5), p95: pct(costs, 0.95), p99: pct(costs, 0.99), max: pct(costs, 1) },
      over50: costs.filter((v) => v > 50).length,
      viewBytesP95: pct(sizes, 0.95),
      rawDeflateBytesP95: pct(compressed, 0.95),
    }),
  )
}
