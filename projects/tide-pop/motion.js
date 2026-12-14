import {W,STEP,speed} from './gameplay.js'
import {mapFor} from './maps.js'
import {planStep} from './movement.js'

const point=pos=>[pos%W, Math.floor(pos/W)]
export function track(pos){
  return {pos,target:pos,from:point(pos),start:0,end:0,timeout:0,blocked:false}
}
function sample(m,now){
  const t=now>=m.end?1:Math.max(0,(now-m.start)/(m.end-m.start))
  return point(m.target).map((v,i)=>m.from[i]+(v-m.from[i])*t)
}
function slide(m,target,now,duration){
  m.from=sample(m,now)
  m.start=now
  m.end=now+duration
  m.target=target
}

// Coordinates are visual only. A confirmed prediction keeps its animation clock.
// Skip warps, corners and large jumps rather than sliding through walls.
export function observe(m,p,now,warp=false){
  if(warp){Object.assign(m,track(p.pos));return}
  if(m.pos===p.pos)return
  m.pos=p.pos
  m.blocked=false
  m.timeout=0
  if(m.target===p.pos)return
  const [x,y]=point(p.pos),[u,v]=sample(m,now)
  const d=Math.abs(x-u)+Math.abs(y-v)
  if((x!==u&&y!==v)||d>2){
    Object.assign(m,track(p.pos))
    return
  }
  slide(m,p.pos,now,Math.min(200,(p.moveTicks??speed(p))*STEP*d))
}

export function frame(m,s,p,now,dir=0){
  if(!dir)m.blocked=false
  if(m.timeout && now>=m.timeout){
    // A stop, rejected input or long outage cannot leave an unconfirmed ghost.
    slide(m,m.pos,now,100)
    m.timeout=0
    m.blocked=true
  }
  if(dir && !m.blocked && !m.timeout && now>=m.end && p.hp && s.tick>=0 && s.phase==='running'){
    const glide=mapFor(s.mapId).floor[p.pos]==='i'?p.face:0
    const step=planStep(s,p,dir,glide)
    if(step.entry!==undefined && step.entry===step.pos){
      slide(m,step.pos,now,step.moveTicks*STEP)
      m.timeout=Math.max(now+720,m.end+200)
    }
  }
  return sample(m,now)
}
