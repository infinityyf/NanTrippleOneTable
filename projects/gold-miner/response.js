import { REST, speed, sweep } from './mine.js'

// Local drawing only. A button press never changes a snapshot or claims ore.
// During a flight the server freezes phase at the exact launch angle. Compare
// it to the last rendered aim to estimate transport delay, without wall clocks.
export function createResponse(){
  let shown, pending, lead, handoff
  function reset(){
    shown=pending=lead=handoff=undefined
  }
  function start(p,stage,now){
    if(pending || p.hook!=='aim')return
    const phase=shown??p.phase
    pending={shot:p.shot,stage,seat:p.seat,at:now,phase,angle:sweep(phase+(lead??0)*speed(stage)*.001)}
    return pending
  }
  function cancel(press){
    if(press!==pending)return false
    pending=undefined
    return true
  }
  function sync(p,stage,now){
    if(!p || (pending && (p.seat!==pending.seat || stage!==pending.stage)))return reset()
    if(p.hook!=='aim')shown=undefined
    if(handoff && (p.shot!==handoff.shot || p.hook!=='out' || p.len>=handoff.len))handoff=undefined
    if(!pending || p.shot===pending.shot)return
    const press=pending
    pending=undefined
    const elapsed=now-press.at
    if(p.shot!==press.shot+1 || p.hook==='aim' || elapsed>400)return
    const sample=(p.phase-press.phase)*1000/speed(stage)
    if(sample>=0 && sample<=240){
      const bounded=Math.min(150,sample)
      lead=lead===undefined?bounded:lead*.65+bounded*.35
    }
    // A delayed confirmation may show a shorter rope. Hold only the visible
    // tip until the next outward frame catches it. A real hit always wins.
    if(p.hook==='out' && press.len>p.len)handoff={shot:p.shot,len:press.len}
  }
  function pose(p,stage,now,lag){
    if(pending){
      // Limit anticipation to the first short stretch. Never simulate a hit.
      const elapsed=Math.max(0,now-pending.at)
      pending.len=REST+Math.min(55,4+elapsed*.55)
      return {angle:pending.angle,len:pending.len,launching:true}
    }
    if(p.hook==='aim'){
      const rate=speed(stage)*.001
      shown=p.phase+lag*rate
      return {angle:sweep(shown+(lead??0)*rate),len:p.len}
    }
    if(handoff && p.hook==='out')return {angle:p.angle,len:Math.max(handoff.len,p.len+lag*.78)}
  }
  return {reset,start,cancel,sync,pose,waiting:()=>pending}
}
