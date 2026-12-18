// Exercise twelve concurrent loopback clients on an isolated preview service.
// No calls to production. An input receipt here only means queued for a frame.
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { defaults } from '../catalog.js'
const port = 19659
const origin = 'http://127.0.0.1:' + port
const server = spawn(process.execPath, ['preview.js'], {
  env: { ...process.env, PORT: String(port) },
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'inherit'],
})
const stamps = [],
  seats = Array.from({ length: 12 }, (_, i) => i + 1)
const request = async (seat, method, action, extra = {}) => {
  const sent = performance.now()
  const result = await fetch(origin + '/step', {
    method: 'POST',
    headers: { Origin: origin },
    body: JSON.stringify({
      seat,
      method,
      body: { commandId: crypto.randomUUID(), window: 1, action },
      ...extra,
    }),
    signal: AbortSignal.timeout(2500),
  })
  const reply = await result.json()
  assert.ok(!reply.error, reply.error?.message)
  assert.ok(result.ok)
  if (method === 'input' || method === 'view') stamps.push(performance.now() - sent)
  return reply
}
const group = (fn) => Promise.all(seats.map(fn))
const views = () => group(async (seat) => (await request(seat, 'view')).data.self)
try {
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => {
      throw Error('本机测试端口不可用')
    }),
  ])
  await request(1, 'reset', null, { resetGame: 12, human: 0 })
  await request(1, 'act', { type: 'start', config: defaults(12) })
  const initial = await views()
  const moved = new Set()
  const begin = performance.now()
  for (let i = 0; i < 100; i++) {
    await wait(Math.max(0, begin + i * 50 - performance.now()))
    const move =
      !(i % 2) &&
      group((seat) => {
        const angle = (seat * Math.PI) / 6 + (Math.floor(i / 8) * Math.PI) / 2
        return request(seat, 'input', { type: 'move', x: Math.cos(angle), y: Math.sin(angle) })
      })
    const [snapshot] = await Promise.all([views(), move])
    snapshot.forEach(({ x, y }, j) => {
      if (Math.hypot(x - initial[j].x, y - initial[j].y) > 1) moved.add(j)
    })
  }
  await group((seat) => request(seat, 'input', { type: 'move', x: 0, y: 0 }))
  await wait(170)
  const last = await views()
  await wait(400)
  const idle = await views()
  for (let i = 0; i < 12; i++) assert.deepEqual([idle[i].x, idle[i].y], [last[i].x, last[i].y])
  assert.equal(moved.size, 12)
  stamps.sort((a, b) => a - b)
  console.log({
    requests: stamps.length,
    playersMoved: moved.size,
    p95Ms: stamps[Math.floor(stamps.length * 0.95)].toFixed(2),
    p99Ms: stamps[Math.floor(stamps.length * 0.99)].toFixed(2),
    stopDrift: 0,
  })
} finally {
  server.kill()
}
