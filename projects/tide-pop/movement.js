import {next,speed} from './gameplay.js'
import {mapFor, beltDir} from './maps.js'

export const open=(s,pos)=>s.map[pos]==='.'&&!s.bombs.some(b=>b.pos===pos)
export function exitAt(s,level,entry) {
  const exit=level.links[entry]
  return exit!==undefined && open(s,exit)?exit:entry
}

// With two perpendicular keys held, allow the final straight step into a
// visible turn. Never continue down a closed lane, across portals or on ice.
export function steer(s,p,dir,along=0){
  if(!dir||!along||p.face!==along||!p.moveAt||along%2===dir%2||open(s,next(p.pos,dir)))return dir
  const via=next(p.pos,along),floor=mapFor(s.mapId).floor
  if(!open(s,via)||floor[p.pos]!=='.'||floor[via]!=='.')return dir
  return open(s,next(via,dir))?along:dir
}

// Pure geometry, shared by the authoritative step and one tile of local animation.
// Never reads future inputs, loot, random state or the server clock.
export function planStep(s,p,dir,glide=0){
  const level=mapFor(s.mapId),belt=beltDir[level.floor[p.pos]]
  // Manual steering owns this step, including when the chosen cell is blocked.
  if(!dir)dir=glide&&open(s,next(p.pos,glide))?glide:belt||0
  const entry=dir?next(p.pos,dir):-1
  if(!open(s,entry))return {pos:p.pos,face:dir||p.face,glide:dir&&glide&&open(s,next(p.pos,glide))?glide:0}
  const pos=exitAt(s,level,entry),tile=level.floor[pos]
  const moveTicks=tile==='b'?2:tile==='i'?3:tile==='m'?speed(p)+3:speed(p)
  return {pos,entry,face:dir,glide:tile==='i'?dir:0,moveTicks}
}
