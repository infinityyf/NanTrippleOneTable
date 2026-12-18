import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const packet = JSON.parse(readFileSync('dist/release.json', 'utf8'))
const seats = [1, 2, 3, 4]
const execute = (extra) => {
  const input = { seats, hostSeat: 1, ...extra }
  const script = 'globalThis.nanInput=' + JSON.stringify(input) + ';\n' + packet.worker
  const proc = spawnSync(process.execPath, ['--input-type=module', '-'], { input: script, encoding: 'utf8' })
  assert.equal(proc.status, 0, proc.stderr.slice(-400))
  return JSON.parse(proc.stdout)
}
assert.equal(packet.contract.realtime, 1)
const init = execute({ op: 'setup', bots: [2, 3, 4] })
assert.equal(init.views.length, 5)
assert.equal(init.views[0].phase, 'lobby')
const start = execute({
  op: 'act',
  seat: 1,
  state: init.state,
  action: { type: 'start', map: 0, mode: 0, gravity: 1, jumps: 0, target: 5, rounds: 1, seconds: 15 },
})
assert.equal(start.out.running, true)
globalThis.nanInput = { op: 'stream' }
await import('data:text/javascript;base64,' + Buffer.from(packet.worker).toString('base64'))
let step = start
for (let i = 0; i <= 720; i++) {
  step = globalThis.nanFrame({ op: 'frame', seats, state: step.state, inputs: [], now: 1000 + i * 250 })
  if (i % 40 === 0) {
    const restored = execute({ op: 'project', state: step.state })
    assert.deepEqual(restored.views, JSON.parse(JSON.stringify(step.views)))
    step.state = restored.state
  }
  if (step.out.scores) break
}
assert.equal(step.state.phase, 'end')
assert.equal(step.out.scores.length, 4)
console.log('packed setup, act, stream, projection restore, end OK', step.out.scores)
