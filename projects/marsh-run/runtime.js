export function ensure(ok,code,message) {
  if (!ok) throw Object.assign(Error(message), {code,rejected:true})
}
export function run(driver,input,owned=false) {
  const {op,seats,seat}=input
  const state=op==='setup'?driver.setup({seats:[...seats]}):owned?input.state:structuredClone(input.state)
  let out={}
  if(op==='frame') out=driver.frame(state,input)
  if(op==='act') {
    const parsed=driver.action.safeParse(input.action)
    if(!parsed.success) return {error:{code:'INVALID',message:'动作格式错误'}}
    try { out=driver.reduce(state,{seat,action:parsed.data}) }
    catch(e){if(e.rejected)return {error:{code:e.code,message:e.message}};throw e}
  }
  const views=[null,...seats].map(s=>driver.view.parse(driver.project(state,s)))
  return {state,views,out}
}
