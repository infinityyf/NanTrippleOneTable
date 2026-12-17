import { PIVOT, point } from './mine.js'

// The server settles a blast at receipt. Only the animation has a travel time.
export const WINDUP=165, BURST=460
function launch(p,shot,item,x,y,at){
  const distance=Math.hypot(x-p.x,y-PIVOT)
  return {seat:p.seat,shot,item,from:p.x,side:x<p.x?-1:1,x,y,at,
    flight:240+Math.min(165,distance*.32),chain:[]}
}
export function throwingHand(t,now){
  const elapsed=Math.max(0,now-t.at)
  if(elapsed>WINDUP+170)return
  const wind=Math.min(1,elapsed/WINDUP)
  const lift=Math.sin(Math.PI*wind)
  const follow=1-Math.max(0,elapsed-WINDUP)/170
  return {side:t.side,x:t.side*(53+(wind*33+7*lift)*follow),y:-(40*wind+46*lift)*follow}
}
export function projectile(t,now,scale,layout){
  const release=t.at+WINDUP
  const u=Math.max(0,Math.min(1,(now-release)/t.flight))
  const hand=throwingHand(t,Math.min(now,release))
  const startX=t.from+hand.x*scale,startY=layout.pivot+(hand.y-26)*scale
  const endY=layout.screenY(t.y)
  const arc=Math.min(startY*.72,layout.size*90)
  return {x:startX+(t.x-startX)*u,y:startY+(endY-startY)*u-4*arc*u*(1-u),
    angle:t.side*(u*5.8-.45),u}
}
export function createThrows(){
  const live=[]
  let pending
  function reset(){live.length=0;pending=undefined}
  function start(p,now){
    if(pending || !p.load || !p.bombs)return
    pending=launch(p,p.shot,p.load.t,...point(p),now)
    live.push(pending)
    return pending
  }
  function cancel(press){
    if(!pending || pending!==press)return false
    live.splice(live.indexOf(pending),1)
    pending=undefined
    return true
  }
  // Called once per new effect. The seat and shot match a local preview even
  // if two miners dynamite the same area in one batch.
  function confirm(e,crew,now){
    if(e.after){
      const parent=live.find(t=>t.id===e.after)
      if(parent)parent.chain.push(e)
      return
    }
    const {seat,shot,item}=e.toss
    let t=pending
    if(t && t.seat===seat && t.shot===shot){
      pending=undefined
      t.x=e.x;t.y=e.y
    }else{
      const p=crew.find(p=>p.seat===seat)
      if(!p)return
      t=launch(p,shot,item,e.x,e.y,now-e.age)
      live.push(t)
    }
    t.id=e.id
    t.impact=Math.max(t.at+WINDUP+t.flight,now-e.age)
  }
  function reconcile(p,now){
    if(pending && (!p?.load || p.seat!==pending.seat || p.shot!==pending.shot || now-pending.at>=1000))
      cancel(pending)
  }
  function frame(now,onImpact){
    for(let i=live.length-1;i>=0;i--){
      const t=live[i]
      if(!t.id)continue
      const age=now-t.impact
      if(age>=BURST)live.splice(i,1)
      else if(age>=0 && !t.played){
        t.played=true
        if(age<140)onImpact()
      }
    }
    return live
  }
  return {start,cancel,confirm,reconcile,reset,frame,waiting:()=>pending}
}
