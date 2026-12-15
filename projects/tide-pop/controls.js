import {STEP} from './gameplay.js'
// There is one public clock per match. Direction changes use private seat
// updates and never wait for a pulse, a bomb receipt or a previous view.
export function controller({sdk,local,view,update,canDrive,running,notify}){
  let generation=0,seq=0,ack=0,current,queued,live=[],inFlight=new Set()
  let lastSent=-Infinity,publicAt=0,pulseAt=0,pulsing=false,blockedUntil=0,timer
  let epoch=-Infinity,latency=0,seenAt=0
  const realtime=()=>view()?.game?.realtime===1&&!local
  const now=()=>performance.now()
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const valid=g=>g===generation&&running()
  const refresh=async g=>{
    const v=await sdk.refresh().catch(()=>null)
    if(v&&valid(g)&&v.matchId===view().matchId)update(v)
  }
  function reset(){
    generation++
    epoch=-Infinity;latency=0;seenAt=0
    clearTimeout(timer)
    current=queued=null
    ack=seq=0
    live=[]
    inFlight=new Set()
    pulsing=false
    lastSent=-Infinity
    publicAt=pulseAt=blockedUntil=now()
  }
  function observe(v,old){
    if(v.data.tick!==old?.data.tick||v.window!==old?.window)publicAt=now()
    if(v.game?.realtime&&v.data.phase==='running'){
      const t=now()
      epoch=Math.max(v.data.tick-t/STEP,epoch-(t-seenAt)/STEP*.015)
      seenAt=t
      const arrived=live.find(x=>x.seq===v.data.self?.seq)
      if(arrived){
        const rtt=t-arrived.time
        const sample=rtt<=85?0:Math.min(3.2,(rtt-5)/STEP)
        latency=latency?latency*.65+sample*.35:sample
      }
    }
    ack=Math.max(ack,v.data.self?.seq??0)
    seq=Math.max(seq,ack)
    live=live.filter(x=>x.seq>ack)
    for(const x of inFlight)if(x.seq<=ack)inFlight.delete(x)
    if(queued?.seq<=ack)queued=null
    if(queued&&inFlight.size<2)schedule(0)
  }
  function sample(dir,corner=0,drop=false,tap=false){
    if(!canDrive())return
    const time=now()
    const action={type:'drive',seq:++seq,dir,drop:drop||!!queued?.drop}
    if(realtime()){
      const tick=view().data.tick
      action.step=Math.max(tick+1,current?.step??0,
        Math.min(tick+5,Math.round(epoch+time/STEP+latency)+1))
    }
    if(dir&&corner&&dir%2!==corner%2)action.corner=corner
    if(!dir&&!drop){
      if(tap&&queued?.dir)action.tap=queued.dir
      else if(!tap)action.brake=true
    }
    if(queued)live=live.filter(x=>x.seq!==queued.seq)
    current=queued=action
    live.push({...action,time})
    if(live.length>12)live.shift()
    send()
  }
  function schedule(ms){
    clearTimeout(timer)
    timer=setTimeout(send,ms)
  }
  function send(){
    if(!queued||!canDrive()||inFlight.size>=(realtime()?12:2))return
    const delay=Math.max(realtime()||local?-Infinity:lastSent+(inFlight.size?135:45),blockedUntil)-now()
    if(delay>0){schedule(delay);return}
    const action=queued
    queued=null
    inFlight.add(action)
    lastSent=now()
    transact(action,generation,view().window,crypto.randomUUID())
  }
  async function transact(action,g,win,id){
    const active=()=>valid(g)&&action.seq>ack
    const newest=()=>active()&&current===action&&canDrive()
    const liveMode=realtime()
    const submit=()=>liveMode?sdk.input(action,id):sdk.act(action,win,id)
    try{
      try{await submit()}
      catch(e){
        if(!active())return
        if(!['TIMEOUT','NETWORK'].includes(e.code))throw e
        // Unknown outcome. Only the identical request can be tried again.
        await wait(75)
        if(!active())return
        try{await sdk.receipt(id)}
        catch(err){
          if(err.code!=='NO_RECEIPT')throw err
          await refresh(g)
          if(!newest())return
          if(!liveMode&&view().window!==win)throw Object.assign(Error(),{code:'STALE_WINDOW'})
          await submit()
        }
      }
      // Most hosts push the personal view before the HTTP response.
      if(active())setTimeout(()=>{if(active())refresh(g)},120)
    }catch(e){
      if(!active())return
      if(e.code==='CONTROL_LOST'){reset();await refresh(generation);return}
      if(!liveMode&&view().window===win)await refresh(g)
      if(!active())return
      live=live.filter(x=>x.seq!==action.seq)
      if(action.drop)notify('水弹未确认，请查看场地')
      if(!newest())return
      if(['STALE_WINDOW','STATE_CHANGED','RULE_BUSY','RULE_UNAVAILABLE','BUSY','RATE_LIMIT','NETWORK','TIMEOUT'].includes(e.code)){
        // Re-sample the live direction only. A rejected drop is not a hold.
        const cooldown=e.code==='RATE_LIMIT'?1500:e.code==='RULE_BUSY'?110:35
        blockedUntil=now()+cooldown
        sample(action.dir,action.corner)
      }else if(!['FINISHED','SUPERSEDED'].includes(e.code))notify(e.message)
    }finally{
      if(g===generation){inFlight.delete(action);send()}
    }
  }
  async function pulse(g){
    pulsing=true
    pulseAt=now()
    const win=view().window,id=crypto.randomUUID()
    try{
      const reply=await sdk.act({type:'pulse'},win,id)
      if(valid(g)&&view().window<reply.window){
        await wait(80)
        if(valid(g)&&view().window<reply.window)await refresh(g)
      }
    }
    catch(e){
      if(!valid(g))return
      if(['TIMEOUT','NETWORK'].includes(e.code))await sdk.receipt(id).catch(()=>{})
      if(valid(g)&&view().window===win)await refresh(g)
      if(valid(g)&&e.code==='RATE_LIMIT')pulseAt=now()+1500
    }finally{if(g===generation)pulsing=false}
  }
  function pump(){
    if(!running())return
    const t=now(),v=view()
    const rank=v.players.filter(p=>!p.bot).findIndex(p=>p.seat===v.me.seat)
    if(canDrive()&&current?.dir&&!queued&&t-lastSent>=500+rank*28)sample(current.dir,current.corner)
    if(local||realtime()||pulsing||rank<0||t-pulseAt<245||inFlight.size&&t-publicAt<380)return
    // Legacy SDK hosts only. Only public progress resets the watchdog. Personal acks never do.
    const silence=t-publicAt
    if(silence>=(rank?570+rank*165:135)&&(t-lastSent>90||silence>480))pulse(generation)
  }
  return {sample,observe,pump,reset,pending:()=>live,lead:()=>realtime()?latency:0}
}
