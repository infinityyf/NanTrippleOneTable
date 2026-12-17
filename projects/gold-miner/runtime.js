import { createRuleLogger } from './sdk/log.js'

export function ensure(test, code, message) {
  if (!test) throw Object.assign(new Error(message), { code, rejected: true })
}
export function run(driver, input) {
  const { op, seats, seat } = input
  try {
    if(op==='bot'){
      const action=driver.bot(driver.view.parse(input.view),seat)
      return {action:action===null?null:driver.action.parse(action)}
    }
    const state=op==='setup'?driver.setup({hostSeat:input.hostSeat,seats:[...seats],bots:[...(input.bots??[])]}):structuredClone(input.state)
    let out={}
    if (op==='frame') out=driver.frame(state,input)
    if (op==='act') {
      const parsed=driver.action.safeParse(input.action)
      if (!parsed.success) return { error: { code:'INVALID', message:'动作格式错误' } }
      out=driver.reduce(state,{seat,hostSeat:input.hostSeat,action:parsed.data})
    }
    // Gold Miner has no private projections. Validate once; the JSON boundary
    // serializes the same public view for the spectator and each actual seat.
    const shared=driver.view.parse(driver.project(state))
    return {state,views:Array(seats.length+1).fill(shared),out}
  } catch (err) {
    if (err.rejected && op==='act') return {error:{code:err.code,message:err.message}}
    createRuleLogger().error('rule_exception','规则处理失败',{op})
    throw err
  }
}
