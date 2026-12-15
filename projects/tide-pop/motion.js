import {W,STEP,speed,next} from './gameplay.js'
import {mapFor} from './maps.js'
import {open} from './movement.js'
import {driveTick,emptyDrive} from './drive.js'

const point=pos=>[pos%W,Math.floor(pos/W)]
const mix=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t)
const distance=(a,b)=>Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x))
function position(p){
  const e=p.edge
  return e?mix(point(e.from),point(e.to),e.part/e.ticks):point(p.pos)
}
export function track(p,now){
  const drawn=position(p)
  return {drawn,from:drawn,target:drawn,last:now,at:now,end:now}
}
export function observe(m,p,now,warp=false){
  const target=position(p)
  if(warp){Object.assign(m,track(p,now));return}
  if(!distance(target,m.target))return
  const d=distance(target,m.drawn)
  m.from=m.drawn
  m.target=target
  m.end=now+(d>2||target.every((x,i)=>x!==m.drawn[i])?0:clamp(now-m.at,50,245))
  m.at=now
}

// Project from the latest public state, including queued server samples and
// just the local samples not yet accepted. Never predict effects or portals.
function horizon(s){
  // An accepted private sample also proves that the server clock reached
  // its arrival tick. Allow only a short interpolation beyond that sample.
  const latest=s.self?.queue.at(-1)?.at??s.tick
  return clamp(latest-s.tick+4,13,18)
}
export function forecast(s,actor,at,now,inputs){
  const p={...actor,edge:actor.edge&&{...actor.edge}}
  const own=s.self??emptyDrive()
  const c={...own,queue:[...own.queue]}
  for(const a of inputs)if(a.seq>own.seq)c.queue.push({...a,corner:a.corner??0,
    at:a.step??s.tick+1+Math.max(0,Math.floor((a.time-at)/STEP))})
  // A stop already queued by the worker bounds movement. Settle against
  // that tick even when the public snapshot is a little behind the ack.
  const stop=c.queue.at(-1)
  const elapsed=clamp(Math.max((now-at)/STEP,stop?.dir===0?stop.at-s.tick:0),0,horizon(s))
  const ticks=Math.floor(elapsed)
  for(let i=1;i<=ticks;i++)driveTick(s,p,c,s.tick+i)
  const before=position(p)
  driveTick(s,p,c,s.tick+ticks+1)
  return {target:mix(before,position(p),elapsed-ticks),face:p.face,ticks:p.moveTicks||speed(p)}
}

function clearLine(s,from,to,axis){
  const sign=Math.sign(to[axis]-from[axis])
  if(!sign)return true
  const cell=from.map(Math.round)
  let pos=cell[0]+cell[1]*W
  const dir=axis?(sign>0?3:1):(sign>0?2:4)
  for(let i=0;i<Math.abs(Math.round(to[axis])-cell[axis]);i++){
    pos=next(pos,dir)
    if(!open(s,pos))return false
  }
  return true
}
export function frame(m,s,p,now,local){
  const dt=clamp(now-m.last,0,60)
  m.last=now
  if(!local||s.phase!=='running'||s.tick<0){
    m.drawn=now>=m.end?m.target:mix(m.from,m.target,clamp((now-m.at)/(m.end-m.at),0,1))
    return m.drawn
  }
  const {dir,inputs,at}=local
  // Stop rendering forward motion on key-up. An older travelling snapshot
  // is not a fresh input. Reconcile the actual stopped edge on confirmation.
  if(!dir&&inputs.at(-1)?.brake&&!inputs.at(-1).step)return m.drawn
  const {target,face,ticks}=forecast(s,p,at,now,inputs)
  const from=m.drawn,d=distance(from,target)
  const stopping=!dir&&(inputs.at(-1)??s.self?.queue.at(-1))?.brake
  const stopped=!dir&&!inputs.length&&s.self&&!s.self.dir&&!s.self.first&&!s.self.tap&&!s.self.queue.length
  if(stopping||stopped&&distance(position(p),target)<1e-7){
    // On an orthogonal hand-off a release and new press may straddle
    // a render frame. Keep the incoming axis until the brake is applied.
    if(stopped)m.heading=0
    m.drawn=d<.26||d>1||target.every((x,i)=>from[i]!==x)?target:mix(from,target,Math.min(1,dt/55/d))
    return m.drawn
  }
  // Snap discontinuities. Do not blend through a wall or across a corner.
  if(d>3.5){
    m.drawn=target
    return m.drawn
  }
  // Complete the incoming axis before taking the perpendicular one.
  if(dir&&now-at>horizon(s)*STEP)return m.drawn
  const axis=Number(!Number.isInteger(from[1])||Number.isInteger(from[0])&&
    (target[1]!==from[1]||dir%2===1&&target[0]===from[0]))
  const along=dir&&dir%2===axis
  const sign=dir===2||dir===3?1:-1
  const delta=target[axis]-from[axis],step=dt/(ticks*STEP)
  const drawnPos=Math.round(from[0])+W*Math.round(from[1])
  if(!clearLine(s,from,target,axis)||drawnPos!==p.pos&&!clearLine(s,target,from,axis)){
    m.drawn=target
    return target
  }
  const correction=dir?step*1.65:Math.max(step*2.1,d*dt/85)
  let amount=clamp(delta,-correction,correction)
  const incoming=p.edge&&p.edge.dir%2===axis&&p.edge.to===p.pos?p.edge.dir:m.heading
  if(dir&&!along&&incoming&&incoming%2===axis&&!Number.isInteger(from[axis])){
    const forward=incoming===2||incoming===3
    const centre=forward?Math.ceil(from[axis]):Math.floor(from[axis])
    const dest=[...from]
    dest[axis]=centre
    if(clearLine(s,from,dest,axis))amount=clamp(centre-from[axis],-step,step)
  }
  if(along){
    m.heading=dir
    // Adjust speed along the same legal segment when acknowledgements jitter.
    // Never turn a late old heading into an opposite movement command.
    const nearest=from.map(Math.round)
    const pos=nearest[1]*W+nearest[0]
    const ahead=next(pos,dir)
    const limit=open(s,ahead)&&mapFor(s.mapId).links[ahead]===undefined?1:0
    const remaining=(nearest[axis]-from[axis])*sign+limit
    const rate=clamp(1+(delta*sign-step)*.7,.22,1.35)
    const allowance=Math.max(0,2.4+delta*sign)
    const legal=remaining>0&&
      (face===dir||delta*sign<=0||!Number.isInteger(from[axis]))
    amount=sign*(legal?Math.min(remaining,step*rate,allowance):0)
  }
  if(!dir&&Number.isInteger(from[axis]))m.heading=0
  const coord=from[axis]+amount
  const drawn=[...from]
  drawn[axis]=Math.abs(coord-Math.round(coord))<1e-7?Math.round(coord):coord
  m.drawn=drawn
  return drawn
}
