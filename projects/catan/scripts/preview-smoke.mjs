// Test a new in-memory preview, never an existing room.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomInt, randomUUID, createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const port = randomInt(30500, 52500)
const server = spawn(process.execPath, ['preview.js'], {
  env: { ...process.env, PORT: String(port) },
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'inherit'],
})
const origin = 'http://127.0.0.1:' + port
async function step(seat, input = {}) {
  const r = await fetch(origin + '/step', {
    method: 'POST',
    headers: { Origin: origin },
    body: JSON.stringify({ seat, ...input }),
  })
  assert.equal(r.status, 200)
  return r.json()
}
try {
  const ready = await Promise.race([once(server.stdout, 'data'), once(server, 'exit')])
  assert.ok(String(ready[0]).includes(origin))
  for (const n of [3, 6]) {
    const { view } = await step(1, { resetGame: n })
    assert.equal(view.players.length, n)
    const action = { type: 'start', mode: 'fixed' }
    const cmd = { action, commandId: randomUUID(), window: view.window }
    assert.equal(view.hostSeat, 1)
    assert.equal((await step(2, cmd)).error.code, 'INVALID')
    const first = await step(1, cmd)
    assert.equal(first.view.window, 2)
    assert.deepEqual((await step(1, cmd)).result, first.result)
    assert.deepEqual((await step(1, { receipt: cmd.commandId })).result, first.result)
    assert.equal((await step(1, { ...cmd, action: { type: 'roll' } })).error.code, 'ID_REUSED')
    assert.equal((await step(1, { ...cmd, commandId: randomUUID() })).error.code, 'STALE_WINDOW')
    assert.equal((await step(-1)).view.data.mine, null)
    assert.equal((await step(-1, { ...cmd, window: 2 })).error.code, 'INVALID')
    const seat = first.view.data.turn
    const replies = await Promise.all(
      [0, 1].map(() => step(seat, { action: { type: 'roll' }, window: 2, commandId: randomUUID() })),
    )
    assert.equal(replies.filter((r) => r.error?.code === 'STALE_WINDOW').length, 1)
    assert.deepEqual((await step(seat)).view, replies.find((r) => r.view).view)
  }
  const { view: mixed } = await step(1, { resetGame: 3, ai: 2 })
  assert.equal(mixed.game.bot, 1)
  assert.deepEqual(
    mixed.players.map((p) => p.bot),
    [undefined, true, true],
  )
  const filtered = (await step(2)).view
  assert.equal(filtered.data.mine, null)
  assert.equal(filtered.canAct, false)
  const start = { action: { type: 'start', mode: 'fixed', first: 3 }, commandId: randomUUID(), window: 1 }
  assert.equal((await step(3, start)).error.code, 'INVALID')
  const initial = await step(1, start)
  assert.equal(initial.view.data.turn, 3)
  let restored
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 100))
    restored = (await step(1)).view
    if (restored.data.turn === 1) break
  }
  assert.equal(restored.data.turn, 1)
  assert.equal(restored.data.phase, 'roll')
  assert.equal(restored.data.round, 2)
  assert.deepEqual((await step(1, start)).result, initial.result)
  const nextGame = (await step(1, { resetGame: 6, ai: 5 })).view
  assert.equal(nextGame.players.filter((p) => p.bot).length, 5)
  assert.equal(nextGame.data.phase, 'map')
  assert.equal(nextGame.window, 1)
  console.log('AI 先手自动交回真人、私牌隔离、旧命令回执和五个 AI 席位验证通过。')
  const {
    resources: { entries },
  } = JSON.parse(readFileSync('dist/release.json', 'utf8'))
  for (const { bytes, sha256 } of entries) {
    const url = origin + '/assets/v1/catan/' + sha256 + '.webp'
    const response = await fetch(url)
    assert.equal(response.status, 200)
    const data = Buffer.from(await response.arrayBuffer())
    assert.equal(data.length, bytes)
    assert.equal(createHash('sha256').update(data).digest('hex'), sha256)
    const cached = await fetch(url, { headers: { 'If-None-Match': response.headers.get('etag') } })
    assert.equal(cached.status, 304)
  }
  console.log(
    '3 人与 6 人开局、旁观、刷新、回执、重复与竞争指令通过。已核实',
    entries.length,
    '份资源及其缓存响应。',
  )
} finally {
  server.kill()
}
