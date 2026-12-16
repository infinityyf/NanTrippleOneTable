export function ensure(test, code, message) {
  if (!test) throw Object.assign(new Error(message), { code, rejected: true })
}
export function run(driver, input) {
  const { op, seats, seat } = input
  if (op === 'bot') {
    const action = driver.bot(driver.view.parse(input.view), seat)
    return { action: action === null ? null : driver.action.parse(action) }
  }
  let state =
    op === 'setup'
      ? driver.setup({ hostSeat: input.hostSeat, seats: [...seats], bots: [...(input.bots ?? [])] })
      : structuredClone(input.state)
  let out = {}
  if (op === 'act') {
    const parsed = driver.action.safeParse(input.action)
    if (!parsed.success) return { error: { code: 'INVALID', message: '动作格式错误' } }
    try {
      out = driver.reduce(state, { seat, hostSeat: input.hostSeat, action: parsed.data })
    } catch (e) {
      if (e.rejected) return { error: { code: e.code, message: e.message } }
      throw e
    }
  }
  // Pure projections share a read-only state for this invocation. The input was cloned once above.
  // A regression test freezes the state before projecting every seat.
  const views = [null, ...seats].map((s) => driver.view.parse(driver.project(state, s)))
  return { state, views, out, ...(driver.voice ? { voice: driver.voice(state, seats) } : {}) }
}
