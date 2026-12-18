// Accelerated, isolated smoke runs. Never contact the host or use its data.
import assert from 'node:assert/strict'
import driver from '../rules.js'
import { defaults } from '../catalog.js'
import { run } from '../runtime.js'
let complete = 0
for (let index = 0; index < 36; index++) {
  const map = (index % 12) + 1
  const mode =
    map === 9
      ? 'corruption'
      : index < 12
        ? 'plus'
        : index < 24
          ? 'draft'
          : ['dine', 'hunt', 'chicken', 'trick', 'hoot'][(index - 24) % 5]
  const seats = Array.from({ length: index % 2 ? 12 : 8 }, (_, i) => i + 1)
  const initial = run(driver, { op: 'setup', seats, bots: seats.slice(1) })
  const { state, error } = run(driver, {
    op: 'act',
    seats,
    hostSeat: 1,
    seat: 1,
    state: initial.state,
    action: {
      type: 'start',
      config: { ...defaults(seats.length), map, mode, kill: 8, talk: 5, vote: 6, tasks: 3 },
    },
  })
  assert.equal(error, undefined)
  // Replace the human host with a bot only in this in-memory test.
  state.ps[0].bot = true
  let now = 0
  for (; now <= 300000 && state.phase !== 'end'; now += 250) {
    const out = driver.frame(state, { now, inputs: [] })
    if (now % 4000 === 0 || out.scores) {
      const views = [null, ...seats].map((id) => driver.view.parse(driver.project(state, id)))
      assert.equal(views[0].self, undefined)
      const voice = driver.voice(state, seats)
      assert.equal(voice.rows.length, seats.length)
      assert.ok(Buffer.byteLength(JSON.stringify({ state, views, voice, out })) < 2097152)
    }
    if (out.scores) {
      assert.equal(out.scores.length, seats.length)
      complete++
    }
  }
  console.log(map, mode, seats.length + '席', now / 1000 + '秒', state.reason || '观察窗口内未结束')
}
console.log('完成结算', complete, '/ 36')
