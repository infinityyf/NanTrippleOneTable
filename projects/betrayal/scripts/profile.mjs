// Local reproducible CPU & wire size sample. No real accounts, storage, rooms or network calls.
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import game, { legal } from '../rules.js'
import { run } from '../runtime.js'
import { reveal } from '../engine/haunts.js'
import { bring } from '../engine/map.js'
import { begin } from '../engine/turn.js'

const packet = JSON.parse(readFileSync('dist/release.json', 'utf8'))
const seats = [1, 2, 3, 4, 5, 6],
  bots = [6]
const state = game.setup({ seats, bots })
for (const seat of seats) game.reduce(state, { seat, action: { type: 'choose', id: 0, rev: state.serial } })
begin(state, state.people[1])
const bytes = (x) => Buffer.byteLength(JSON.stringify(x))
const summary = (a) => {
  a.sort((x, y) => x - y)
  return [a[Math.floor(a.length / 2)], a[Math.ceil(0.95 * a.length) - 1]].map((x) => +x.toFixed(3))
}
function benchmark(label, req) {
  let sample
  const t = []
  for (let i = 0; i < 525; i++) {
    const start = performance.now()
    sample = run(game, req)
    if (i >= 25) t.push(performance.now() - start)
  }
  assert.ok(!sample.error)
  const probe = []
  const input = 'globalThis.nanInput=JSON.parse(' + JSON.stringify(JSON.stringify(req)) + ');\n' + packet.worker
  for (let i = 0; i < 20; i++) {
    const start = performance.now()
    const resp = spawnSync(
      process.execPath,
      ['--permission', '--max-old-space-size=64', '--input-type=module', '-'],
      {
        encoding: 'utf8',
        input,
        timeout: 3500,
        maxBuffer: 2 * 1024 * 1024,
        env: { SystemRoot: process.env.SystemRoot || '' },
      },
    )
    probe.push(performance.now() - start)
    assert.equal(resp.status, 0, resp.stderr?.slice(-200))
    const actual = JSON.parse(resp.stdout)
    assert.deepEqual(actual, JSON.parse(JSON.stringify(sample)))
  }
  console.log(label, {
    warmMs: summary(t),
    localWorkerMs: summary(probe),
    maxViewBytes: sample.views ? Math.max(...sample.views.map(bytes)) : 0,
    resultBytes: bytes(sample),
  })
}
function request() {
  const id = legal(state, 1).find((a) => a.to === 'foyer').id
  return { op: 'act', seats, state, seat: 1, action: { type: 'choose', rev: state.serial, id } }
}
benchmark('六人首步', request())
for (const id of [...state.decks.room]) bring(state, id)
reveal(state, 50, 1)
for (const seat of seats) game.reduce(state, { seat, action: { type: 'choose', rev: state.serial, id: 0 } })
begin(state, state.people[1])
state.history = Array(36).fill('3 号抽到了一张事件牌')
state.chat = Array.from({ length: 24 }, () => ({ seat: 1, text: '字'.repeat(120) }))
console.log('board cells', state.board.length)
benchmark('六人作祟、长记录和聊天', request())
benchmark('未轮到的机器人', { op: 'bot', seats, seat: 6, view: game.project(state, 6) })
