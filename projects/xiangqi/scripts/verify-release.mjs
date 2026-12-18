import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync('dist/release.json', 'utf8'))
const seats = [3, 8]
function call(input) {
  const source = 'globalThis.nanInput=' + JSON.stringify({ seats, ...input }) + ';\n' + pkg.worker
  const proc = spawnSync(process.execPath, ['--max-old-space-size=64', '--input-type=module', '-'], {
    encoding: 'utf8', input: source, timeout: 3500, maxBuffer: 2097152
  })
  assert.equal(proc.status, 0, proc.stderr || proc.error?.message)
  const result = JSON.parse(proc.stdout)
  assert.ok(!result.error, result.error?.message)
  return result
}
const game = call({ op: 'setup', bots: [3] })
const { action } = call({ op: 'bot', seat: 3, view: game.views[1] })
assert.equal(action.type, 'move')
const moved = call({ op: 'act', seat: 3, action, state: game.state })
const said = call({ op: 'act', seat: 3, action: { type: 'say', text: '请多指教' }, state: moved.state })
assert.deepEqual(said.views[0].messages, [{ seat: 3, text: '请多指教' }])
assert.equal(said.views[2].turn, 1)
assert.deepEqual(said.views, call({ op: 'project', state: said.state }).views)
const request = { type: 'offer', kind: 'undo' }
const pending = call({ op: 'act', seat: 3, action: request, state: said.state })
assert.deepEqual(pending.views[2].offer, { kind: 'undo', seat: 3, count: 1 })
const agreed = call({ op: 'act', seat: 8, action: { type: 'answer', accept: true }, state: pending.state })
assert.deepEqual(agreed.state, { ...game.state, messages: said.state.messages })
assert.deepEqual(agreed.out, {})
const end = call({ op: 'act', seat: 8, action: { type: 'resign' }, state: said.state })
assert.deepEqual(end.out.scores, [2, 0])
const offline = readFileSync('dist/' + pkg.manifest.id + '.html', 'utf8')
assert.ok(!/nan-asset:|<script[^>]+src=|<link[^>]+href=|from\s*["']\/config\.js/.test(offline))
console.log(pkg.manifest.id, 'packaged worker and inline practice assets passed')
