import test from 'node:test'
import assert from 'node:assert/strict'
import driver from './rules.js'
import { run } from './runtime.js'
test('空席、旁观与结算', () => {
  const seats = [1, 3]
  let step = run(driver, { op: 'setup', seats })
  for (let n = 1; n <= 3; n++) {
    step = run(driver, { op: 'act', state: step.state, seats, seat: 3, action: { type: 'point' } })
    assert.equal(step.views[0].points[1], n)
  }
  assert.deepEqual(step.out.scores, [0, 3])
})

test('宿主独立传入房主席位，转让和未入座不沿用旧席位', () => {
  const seats = [1, 3]
  const fixture = {
    ...driver,
    setup: ctx => {
      assert.equal(ctx.hostSeat, 3)
      return driver.setup(ctx)
    },
    reduce: (state, ctx) => ctx.seat === ctx.hostSeat ? driver.reduce(state, ctx) : {},
  }
  const { state } = run(fixture, { op: 'setup', seats, hostSeat: 3 })
  for (const hostSeat of [3, 1, null, undefined]) {
    const result = run(fixture, { op: 'act', state, seats, hostSeat, seat: 3, action: { type: 'point' } })
    assert.equal(result.views[0].points[1], Number(hostSeat === 3))
  }
})
