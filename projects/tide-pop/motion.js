import {W,STEP,speed} from './gameplay.js'
import {mapFor} from './maps.js'
import {open,planStep,steer} from './movement.js'

const point=pos=>[pos%W, Math.floor(pos/W)]
export function track(pos){
  return {pos,target:pos,from:point(pos),start:0,end:0,timeout:0,predicted:0,drawn:point(pos)}
}
function sample(m,now){
  const t=now>=m.end?1:Math.max(0,(now-m.start)/(m.end-m.start))
  return point(m.target).map((v,i)=>m.from[i]+(v-m.from[i])*t)
}
function slide(m,target,now,duration,from=sample(m,now)){
  m.from=from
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
  m.predicted=0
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

export function frame(m,s,p,now,dir=0,along=0){
  dir=steer(s,p,dir,along)
  // A slow acknowledgement alone cannot mean "move back". Stay at most one
  // open tile ahead until we receive a position, obstruction, release or reset.
  const reverseKey=dir&&Math.abs(dir-m.predicted)===2
  // Finish an unconfirmed straight segment when a corner is preselected.
  if(m.timeout && (reverseKey || !open(s,m.target) || (!dir && now>=m.timeout))){
    slide(m,m.pos,now,100,reverseKey?m.drawn:undefined)
    m.timeout=m.predicted=0
  }
  if(dir && !m.timeout && p.hp && s.tick>=0 && s.phase==='running'){
    const step=planStep(s,p,dir)
    if(step.entry!==undefined && step.entry===step.pos){
      // A snapshot can confirm the old direction after the key has reversed.
      // If already on the same open segment, turn from the last drawn point
      // instead of finishing the old slide and then retracing it.
      const [x,y]=point(p.pos),[u,v]=point(step.pos)
      const [a,b]=m.drawn
      const reverse=now<m.end && m.target===p.pos &&
        (x===u ? a===x && (b-y)*(b-v)<=0 : b===y && (a-x)*(a-u)<=0)
      if(now>=m.end||reverse){
        const d=reverse?Math.abs(a-u)+Math.abs(b-v):1
        slide(m,step.pos,now,step.moveTicks*STEP*d,reverse?[a,b]:undefined)
        m.predicted=dir
        m.timeout=Math.max(now+720,m.end+200)
      }
    }
  }
  m.drawn=sample(m,now)
  return m.drawn
}
