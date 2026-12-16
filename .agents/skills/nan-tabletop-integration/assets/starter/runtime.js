import { createRuleLogger } from './sdk/log.js'

export function ensure(test, code, message) {
  if (!test) throw Object.assign(new Error(message), { code, rejected: true })
}
export function run(driver, input, { log = createRuleLogger() } = {}) {
  const { op, seats, seat } = input
  try {
    if (op === 'bot') {
      const action = driver.bot(driver.view.parse(input.view), seat, { log })
      return { action: action === null ? null : driver.action.parse(action) }
    }
    let state =
      op === 'setup'
        ? driver.setup({ hostSeat: input.hostSeat, seats: [...seats], bots: [...(input.bots ?? [])], log })
        : structuredClone(input.state)
    let out = {}
    if (op === 'act') {
      const parsed = driver.action.safeParse(input.action)
      if (!parsed.success) return { error: { code: 'INVALID', message: '动作格式错误' } }
      try {
        out = driver.reduce(state, { seat, hostSeat: input.hostSeat, action: parsed.data, log })
      } catch (e) {
        if (e.rejected) return { error: { code: e.code, message: e.message } }
        throw e
      }
    }
    const views = [null, ...seats].map((s) => driver.view.parse(driver.project(structuredClone(state), s)))
    return { state, views, out, ...(driver.voice ? { voice: driver.voice(structuredClone(state), [...seats]) } : {}) }
  } catch (e) {
    log.error('rule_exception', e, { op })
    throw e
  }
}
