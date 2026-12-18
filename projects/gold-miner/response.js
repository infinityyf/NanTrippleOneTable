import { tidal, digTime, waterReach, waterY } from './arena.js'
import { REST, PIVOT, OUT_RATE, minerals, moving, reelRate, ropeEnd, speed, sweep } from './mine.js'

// One analytic path per seat. The animation clock never waits for another
// packet. Predict only the turnaround and reel speed, never item ownership.
function path(p,s,at,origin=p.len,lag=0){
  const track={p,at,origin,edge:origin,back:reelRate(p.load,p.boosts),target:null,outMs:0}
  if(p.hook!=='out')return track
  const dx=Math.sin(p.angle),dy=Math.cos(p.angle)
  let edge=ropeEnd(p.x,dx,dy,s.crew.length)
  const hot=tidal(s),elapsed=digTime(s)+lag
  // The surface moves more slowly than even the shallowest outgoing tip.
  // Bound the intersection once per launch, never per animation frame.
  if(hot && edge>waterReach(s.round,elapsed+(edge-p.len)/OUT_RATE,dy)){
    let lo=p.len
    for(let i=0;i<8;i++){
      const mid=(lo+edge)*.5
      if(mid>waterReach(s.round,elapsed+(mid-p.len)/OUT_RATE,dy))edge=mid
      else lo=mid
    }
  }
  for(const o of s.objects){
    const y=o.y-PIVOT,r=minerals[o.t][0]+7
    const x=moving(o,elapsed+Math.max(0,y/dy-p.len)/OUT_RATE)-p.x
    const cross=x*dy-y*dx
    if(Math.abs(cross)>r)continue
    const along=x*dx+y*dy,delta=Math.sqrt(r*r-cross*cross)
    if(along+delta<p.len || along-delta>=edge)continue
    if(hot && o.y>=waterY(s.round,elapsed+Math.max(0,along-delta-p.len)/OUT_RATE))continue
    edge=Math.max(p.len,along-delta)
    track.target=o.id
    track.back=reelRate(o.t==='x'?null:o,p.boosts)
  }
  track.edge=edge
  track.outMs=Math.max(0,edge-origin)/OUT_RATE
  return track
}

function sample(track,now,rate,lead){
  const {p,at,outMs,edge,origin,back}=track
  const elapsed=Math.max(0,now-at)
  if(elapsed<outMs)return {hook:'out',len:origin+elapsed*OUT_RATE,angle:p.angle}
  const remaining=edge-(elapsed-outMs)*back
  if(p.hook!=='aim' && remaining>REST)return {hook:'in',len:remaining,angle:p.angle}
  // The confirmed cast already includes the input delay. Start the predicted
  // swing at the exact return angle, without adding that delay a second time.
  let swing=Math.max(0,elapsed-outMs-(edge-REST)/back)
  if(p.hook==='aim'){
    // Reconcile time, not angle. Even a backlog of views cannot reverse the
    // pendulum's phase or move it faster than 1.35 times its normal speed.
    const offset=track.offset??0
    const duration=Math.max(100,Math.abs(offset)/.35)
    swing=elapsed+lead+offset*Math.max(0,1-elapsed/duration)
  }
  const phase=p.phase+swing*rate
  return {hook:'aim',len:REST,angle:sweep(phase),phase}
}

export function createResponse(){
  const tracks=new Map()
  let state,self,stamp,rate,pending,lead
  function reset(){
    tracks.clear()
    pending=state=self=lead=undefined
  }
  function start(p,stage,now){
    if(pending || p.hook!=='aim' || !state || self!==p.seat || stage!==state.stage)return
    const old=tracks.get(self)
    const aim=old.drawn?.hook==='aim'?old.drawn:sample(old,now,rate,lead??0)
    pending={shot:p.shot,at:now,phase:aim.phase-(lead??0)*rate}
    const cast={...p,shot:p.shot+1,angle:aim.angle,phase:aim.phase,hook:'out',len:REST+4}
    tracks.set(self,path(cast,state,now,cast.len,now-stamp))
    return pending
  }
  function cancel(press){
    if(!pending || pending!==press)return false
    pending=undefined
    const p=state.crew.find(p=>p.seat===self)
    tracks.set(self,path(p,state,stamp))
    return true
  }
  function sync(s,seat,now){
    if(!s || s.status!=='dig')return reset()
    if(state?.stage!==s.stage || self!==seat)reset()
    const changed=state?.objects!==s.objects
    state=s;self=seat;stamp=now;rate=speed(s.stage)*.001
    for(const p of s.crew){
      const local=p.seat===self
      const old=tracks.get(p.seat)
      if(local && pending){
        // Snapshots in flight before the command cannot undo the local shot.
        if(p.shot===pending.shot && now-pending.at<1000)continue
        if(p.hook!=='aim' && p.shot===pending.shot+1 && now-pending.at<=400){
          const delay=(p.phase-pending.phase)/rate
          if(delay>=0 && delay<=240){
            const bounded=Math.min(150,delay)
            lead=lead===undefined?bounded:lead*.65+bounded*.35
          }
        }
        pending=undefined
      }
      const sameShot=old && old.p.shot===p.shot
      // A confirmed turnaround on the predicted item is already playing.
      // Rewinding to the delayed server length here would make it extend twice.
      if(sameShot && old.p.hook==='out' && p.hook==='in' && old.p.angle===p.angle &&
        old.target===(p.load?.id??null) && now-old.at>=old.outMs){
        old.p=p
        continue
      }
      const same=sameShot && old.p.hook===p.hook
      const flight=same && p.hook==='out'
      if(same && p.hook==='in' && old.p.load?.id===p.load?.id)continue
      if(flight && !changed && p.angle===old.p.angle && p.len<=old.edge)continue
      // A flight confirmation retains the local start time. An authoritative
      // catch, miss, blast or contested item changes the path immediately.
      const next=flight?path(p,s,old.at,old.origin):path(p,s,now)
      if(sameShot && (old.drawn || !flight)){
        next.drawn=old.drawn
        const prior=pose(p,now)
        const advance=local?lead??0:0
        if(p.hook==='aim'){
          next.offset=((prior.phase??old.p.phase)-p.phase)/rate-advance
        }
        // A late angle confirmation or blast can change the direction of the
        // claw or its reel speed, but cannot let out the same rope again.
        if(p.hook==='in' && prior.hook!=='out' && (same || old.target===(p.load?.id??null))){
          if(prior.hook==='aim')continue
          next.edge=Math.min(next.edge,prior.len)
        }
        const target=sample(next,now,rate,advance)
        if(prior.len!==target.len || Math.abs(prior.angle-target.angle)>1e-9)
          next.correction={at:now,len:prior.len-target.len,angle:prior.angle-target.angle}
      }
      tracks.set(p.seat,next)
    }
  }
  function pose(p,now){
    const track=tracks.get(p.seat)
    if(!track)return
    const out=sample(track,now,rate,p.seat===self?lead??0:0)
    const diff=track.correction
    if(diff){
      const k=Math.max(0,1-Math.max(0,now-diff.at)/85)
      if(k===0)track.correction=undefined
      else{
        out.len=Math.max(REST,out.len+diff.len*k)
        out.angle+=diff.angle*k
      }
    }
    track.drawn=out
    return out
  }
  return {reset,start,cancel,sync,pose,waiting:()=>pending}
}
