import {next,speed} from './gameplay.js'
import {mapFor, beltDir} from './maps.js'

export const open=(s,pos)=>s.map[pos]==='.'&&!s.bombs.some(b=>b.pos===pos)
export function exitAt(s,level,entry) {
  const exit=level.links[entry]
  return exit!==undefined && open(s,exit)?exit:entry
}

// Pure geometry, shared by the authoritative step and one tile of local animation.
// Never reads future inputs, loot, random state or the server clock.
export function planStep(s,p,dir,glide=0){
  const level=mapFor(s.mapId),belt=beltDir[level.floor[p.pos]]
  if(glide && open(s,next(p.pos,glide)))dir=glide
  else if(belt && (!dir||dir%2===belt%2||!open(s,next(p.pos,dir))))dir=belt
  const entry=dir?next(p.pos,dir):-1
  if(!open(s,entry))return {pos:p.pos,face:dir||p.face,glide:0}
  const pos=exitAt(s,level,entry),tile=level.floor[pos]
  const moveTicks=tile==='b'?2:tile==='i'?3:tile==='m'?speed(p)+3:speed(p)
  return {pos,entry,face:dir,glide:tile==='i'?dir:0,moveTicks}
}
