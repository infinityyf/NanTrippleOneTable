import {STEP,next} from './gameplay.js'
import {open,steer,planStep,exitAt} from './movement.js'
import {mapFor,beltDir} from './maps.js'

// A seat owns its input history. Only the worker stamps an arrival tick.
// Moving through a cell takes 2..8 ticks. No request is a free movement tick.
export const emptyDrive=()=>({seq:0,applied:0,dir:0,corner:0,until:0,tap:0,first:false,glide:0,queue:[]})
export function enqueue(s,c,action,now,frame=false){
  if(action.seq<=c.seq)return false
  const openTick=s.tick+Math.max(1,Math.min(1500/STEP,(frame?Math.floor:Math.ceil)((now-s.clock)/STEP)))
  // Only uncommitted steps are eligible. A client may align a command
  // with one of the next two steps, never rewind or accelerate the clock.
  const at=Math.max(c.queue.at(-1)?.at??0,openTick,
    frame&&action.step?Math.min(action.step,openTick+2):0)
  const {seq,dir,corner=0,drop}=action
  c.seq=seq
  // Hard bound on work and private projection size, even with a frozen clock.
  if(c.queue.length>=12)c.queue.pop()
  c.queue.push({seq,dir,corner,drop,at,...(action.brake?{brake:true}:{}),...(!dir&&action.tap?{tap:action.tap}:{})})
  return true
}

function reverse(e){
  const old=e.from
  e.from=e.to
  e.to=old
  e.dir=(e.dir+1)%4+1
  e.part=e.ticks-e.part
}

// Integrate one tick on an axis. pos is the occupied cell (nearest centre).
// Only the authority supplies the callbacks for bombs, pickups and warps.
export function driveTick(s,p,c,tick,effects){
  const paused=!c.dir&&!c.tap&&!c.first
  while(c.queue.length&&c.queue[0].at<=tick){
    const a=c.queue.shift()
    c.applied=a.seq
    // Preserve a press released before the first eligible tick. A renewal
    // or stop cannot manufacture an extra step during a straight run.
    if(a.tap&&!a.dir&&a.tap!==c.dir){c.tap=a.tap;c.first=true}
    if(a.dir&&a.dir!==c.dir){
      c.tap=a.dir
      c.first=true
    }
    if(!a.dir&&a.brake){c.tap=0;c.first=false}
    c.dir=a.dir
    c.corner=a.corner??0
    c.until=a.at+18
    if(a.drop)effects?.place()
  }
  if(tick>=c.until){c.dir=c.corner=c.tap=0;c.first=false}
  const dir=c.dir||c.tap
  let e=p.edge
  if(!e){
    const heading=steer(s,p,dir,c.corner)
    const step=planStep(s,p,heading,c.glide)
    c.tap=0
    if(step.entry===undefined){
      p.face=step.face
      c.glide=step.glide
      return
    }
    // Stop prediction at a portal. Only an observed warp can change lanes.
    if(!effects&&step.entry!==step.pos)return
    e=p.edge={from:p.pos,to:step.entry,dir:step.face,ticks:step.moveTicks,part:0}
    if(!dir)c.first=true
    p.moveTicks=e.ticks
    p.moveAt=tick+e.ticks-1
    if(heading===dir)c.corner=0
  }else if(!dir&&!c.first){
    // Keep the actual fractional position, including hit and pickup cell.
    // Only automatic terrain can resume motion without fresh manual input.
    const level=mapFor(s.mapId),floor=level.floor[p.pos]
    if(!beltDir[floor]&&floor!=='i'&&level.links[p.pos]===undefined)return
    if(p.pos===e.from)reverse(e)
    c.first=true
  }else if(dir){
    const takeCorner=paused&&e.from===p.pos&&dir%2!==e.dir%2&&open(s,next(p.pos,dir))
    if(takeCorner||Math.abs(dir-e.dir)===2&&(e.from===p.pos||open(s,e.from))){
      reverse(e)
      p.moveAt=tick+e.ticks-e.part-1
    }
    if(dir===e.dir||dir%2===e.dir%2)c.tap=0
  }
  // A water bomb can appear in the next cell mid-segment. Retrace only
  // the free part. A player can always leave a bomb under their feet.
  if(e.to!==p.pos&&!open(s,e.to)){
    reverse(e)
    if(!e.part||e.part>=e.ticks){delete p.edge;return}
  }
  p.face=e.dir
  e.part++
  if(e.part*2>=e.ticks&&p.pos!==e.to){
    p.pos=e.to
    effects?.pickup()
  }
  if(e.part<e.ticks)return
  delete p.edge
  c.first=!!c.tap
  const level=mapFor(s.mapId)
  const exit=exitAt(s,level,p.pos)
  if(exit!==p.pos&&effects){
    effects.warp(p.pos,exit)
    p.pos=exit
    effects.pickup()
  }
  c.glide=level.floor[p.pos]==='i'?p.face:0
}
