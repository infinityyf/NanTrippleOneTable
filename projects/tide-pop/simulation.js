import {driveTick} from './drive.js'
import { W,H,LIMIT,FUSE,STEP,next,distance,footprint,upgrades } from './gameplay.js'

import {open,exitAt,planStep,steer} from './movement.js'
import {mapFor,beltDir,ventActive,ventWarning} from './maps.js'
const startCells = [0, W*H-1, W-1, (H-1)*W]
export function create(seats,seed,mapId=0) {
  const level=mapFor(mapId)
  const state = { phase:'waiting', tick:0, clock:0, mapId, map:[...level.grid], hidden:{},
    items:level.items.map(i=>({...i})), actors:[], bombs:[], waves:[], events:[], history:[], seed, seq:0 }
  for(let i=0;i<W*H;i++){
    const tile=state.map[i]
    if(tile==='o'||tile==='x'){
      const drop = random(state)
      if(drop < .74) state.hidden[i]=upgrades[Math.floor(random(state)*4)]
    }
  }
  for (const [i,k] of [[3,0],[W-4,2],[W*H-4,0],[W*(H-1)+3,2]]) if('ox'.includes(state.map[i]))state.hidden[i]=upgrades[k]
  setSeats(state,seats,true)
  return state
}
function random(s) {
  s.seed = (Math.imul(1664525,s.seed) + 1013904223) >>> 0
  return s.seed/4294967296
}
export function setSeats(s,seats,fill) {
  s.actors = Array.from({length: fill || seats.length===1 ? 4 : seats.length}, (_,i)=>({
    seat:seats[i]??-(i+1), skin:i, pos:startCells[i], hp:3, shield:false, invulnerable:0,
    range:2, capacity:1, speed:1, points:0, hits:0, face:3, moveAt:0, moveTicks:5, glide:0,
    direction:0, tap:0, releaseAt:0, botAt:18+i*6, plantAt:0
  }))
}
export function advance(s,now,turning=null) {
  if(s.phase!=='running')return
  // Cap idle catch-up. An unoccupied table cannot fast-forward a match.
  s.clock=Math.max(s.clock,now-1500)
  while(s.clock+STEP<=now && s.phase==='running'){
    s.clock+=STEP
    tick(s,turning)
  }
}
export function begin(s,now) {
  s.phase='running'
  s.clock=now
  s.tick=-50
}
export function control(s,p,dir,drop,once=false,corner=0){
  if(!p.hp||s.tick<0||s.phase!=='running')return
  // A released hold must not leave a queued step. A deliberate tap survives
  // key-up until its first legal tick, unless superseded by a new heading.
  // An accepted straight tap still waiting for a public tick owns the first
  // step of an overlapping turn. Opposite keys always supersede it.
  const queued=dir&&corner&&p.tap===corner&&dir%2!==corner%2&&open(s,next(p.pos,corner))
  p.corner=dir?corner:0
  if(dir&&!queued)p.tap=once?dir:0
  p.direction=once?0:dir
  p.releaseAt=s.tick+18
  if(drop) place(s,p)
}
function event(s,type,pos,seat,kind) {
  const e={id:++s.seq,tick:s.tick,type,pos,seat,kind}
  s.events.push(e)
  if(['hurt','get','defend'].includes(type)){
    s.history.unshift(e)
    s.history.length=Math.min(3,s.history.length)
  }
}
function place(s,p){
  if(s.bombs.some(b=>b.pos===p.pos) || s.bombs.filter(b=>b.seat===p.seat).length>=p.capacity) return false
  s.bombs.push({pos:p.pos,seat:p.seat,range:p.range,due:s.tick+FUSE})
  event(s,'place',p.pos,p.seat)
  return true
}
function pickup(s,p) {
  const n=s.items.findIndex(item=>item.pos===p.pos)
  if(n<0)return
  const {kind}=s.items.splice(n,1)[0]
  if(kind==='shield') p.shield=true
  else p[kind]=Math.min(p[kind]+1,kind==='range'?6:kind==='capacity'?5:3)
  p.points+=20
  event(s,'get',p.pos,p.seat,kind)
}
function burst(s) {
  // Resolve the whole chain against the same map, even when two waves
  // hit one crate. An item is revealed just once, after the chain.
  const destroyed=new Map(), wet = new Map(s.waves.map(w=>[w.pos,w]))
  let ready
  while((ready=s.bombs.findIndex(b=>b.due<=s.tick||wet.has(b.pos)))>=0){
    const [b]=s.bombs.splice(ready,1)
    event(s,'burst',b.pos,b.seat)
    for(const pos of footprint(s.map,b.pos,b.range)){
      wet.set(pos,{pos,seat:b.seat,until:s.tick+9})
      if(s.map[pos]!=='.')destroyed.set(pos,b.seat)
    }
  }
  s.waves=[...wet.values()]
  for(const [pos,seat] of destroyed){
    s.actors.find(p=>p.seat===seat).points+=10
    event(s,'break',pos,seat)
    s.map[pos]='.'
    if(s.hidden[pos])s.items.push({pos,kind:s.hidden[pos]})
    delete s.hidden[pos]
  }
}
function damage(s,p) {
  const wave=s.waves.find(w=>w.pos===p.pos)
  if(!wave || !p.hp || p.invulnerable>s.tick) return
  p.invulnerable=s.tick+36
  if(p.shield){
    p.shield=false
    event(s,'defend',p.pos,p.seat)
    return
  }
  p.hp--
  if(wave.seat!==0 && wave.seat!==p.seat){
    const owner=s.actors.find(a=>a.seat===wave.seat)
    owner.points+=p.hp?100:250
    owner.hits++
  }
  event(s,'hurt',p.pos,p.seat)
}
function walk(s,p,dir) {
  if(p.moveAt>s.tick)return
  const step=planStep(s,p,steer(s,p,dir,p.corner),p.glide)
  if(p.corner!==dir)p.corner=0
  p.face=step.face
  p.glide=step.glide
  if(step.entry===undefined)return
  p.pos=step.pos
  if(p.pos!==step.entry){
    event(s,'warp',step.entry,p.seat)
    event(s,'warp',p.pos,p.seat)
  }
  p.moveTicks=step.moveTicks
  p.moveAt=s.tick+p.moveTicks
  pickup(s,p)
}
// An input is itself a clock edge on the platform. Do not wait for a second
// network request to consume the first legal step. The cooldown still applies.
export function input(s,p,{dir,drop,once,corner}){
  if(!p.hp||s.tick<0||s.phase!=='running')return
  control(s,p,dir,drop,once,corner)
  if(!dir||p.moveAt>s.tick)return
  const first=p.tap||dir
  p.tap=0
  walk(s,p,first)
  damage(s,p)
  finish(s)
}
function mechanisms(s) {
  const level=mapFor(s.mapId)
  if(ventActive(s.tick)){
    for(const {pos,c} of level.pads)if(c==='f'&&!s.waves.some(w=>w.pos===pos))
      s.waves.push({pos,seat:0,until:s.tick+1})
  }
  if(s.tick%5!==0)return
  for(const b of s.bombs){
    const dir=beltDir[level.floor[b.pos]]
    if(!dir||b.due<=s.tick||s.waves.some(w=>w.pos===b.pos))continue
    const dest=next(b.pos,dir)
    if(open(s,dest))b.pos=dest
  }
}
// Find a route to safety before placing a water bomb. Otherwise pursue
// nearby upgrades, opponents and intact obstacles in that order.
export function planBot(s,seat) {
  // Break equally valued paths deterministically from public information.
  const p=s.actors.find(a=>a.seat===seat)
  let key=(s.tick+1)*109+seat*53+p.pos
  const tie=()=>((key=(Math.imul(1664525,key)+1013904223)>>>0)/4294967296)
  const level=mapFor(s.mapId)
  const unsafe=new Set(s.waves.map(w=>w.pos))
  if(ventWarning(s.tick))for(const pad of level.pads)if(pad.c==='f')unsafe.add(pad.pos)
  for(const b of s.bombs)for(const i of footprint(s.map,b.pos,b.range))unsafe.add(i)
  const foes=s.actors.filter(a=>a.hp&&a!==p)
  const targets=footprint(s.map,p.pos,p.range)
  const shouldPlant=targets.some(pos=>s.map[pos]!=='.'||foes.some(a=>a.pos===pos))
  const plant=shouldPlant && !unsafe.has(p.pos) && s.bombs.filter(b=>b.seat===p.seat).length<p.capacity
  if(plant)for(const pos of targets)unsafe.add(pos)
  const escape=unsafe.has(p.pos)
  const queue=[[p.pos,0,0]], seen=new Set([p.pos])
  let best=-Infinity,dir=0
  for(let j=0;j<queue.length;j++){
    const [pos,first,depth]=queue[j]
    if(depth>0 && !unsafe.has(pos)){
      if(escape) {dir=first;break}
      const reward=s.items.some(i=>i.pos===pos)?18:0
      const nearby=footprint(s.map,pos,p.range).some(i=>s.map[i]!=='.')?3:0
      const score=reward+nearby-depth*0.8-Math.min(...foes.map(a=>distance(a.pos,pos)))+tie()*2
      if(score>best){dir=first;best=score}
    }
    if(depth>=8)continue
    const start=Math.floor(tie()*4)
    for(let k=0;k<4;k++){
      const d=(k+start)%4+1, entry=next(pos,d)
      const belt=beltDir[level.floor[pos]]
      if(belt && d!==belt && d%2===belt%2)continue
      if(!open(s,entry))continue
      let n=exitAt(s,level,entry)
      while(level.floor[n]==='i' && open(s,next(n,d)))n=exitAt(s,level,next(n,d))
      if(seen.has(n)||s.waves.some(w=>w.pos===n)||(!escape&&unsafe.has(n)))continue
      seen.add(n)
      queue.push([n,first||d,depth+1])
    }
  }
  return {dir,drop:plant&&!!dir,escape}
}
function auto(s,p){
  const {tick,map,mapId,items,bombs,waves}=s
  const actors=s.actors.map(({seat,pos,hp,capacity,range})=>({seat,pos,hp,capacity,range}))
  const {dir,drop,escape}=planBot({tick,map,mapId,items,bombs,waves,actors},p.seat)
  if(drop&&tick>=p.plantAt&&place(s,p))p.plantAt=tick+48+(tick+p.skin*7)%28
  walk(s,p,dir)
  p.botAt=Math.max(tick+2,p.moveAt)+(escape||beltDir[mapFor(mapId).floor[p.pos]]?0:(tick+p.skin)%4)
}
export function scores(s) {
  return s.actors.map(p=>p.hp*10000+p.points)
}
export function tick(s,turning=null) {
  if(s.phase!=='running' || ++s.tick<0)return
  s.events=s.events.filter(e=>s.tick-e.tick<18)
  s.waves=s.waves.filter(w=>w.until>s.tick)
  mechanisms(s)
  for(const p of s.actors){
    if(!p.hp)continue
    if(p.seat<0||s.bots?.includes(p.seat)){
      if(p.moveAt>s.tick)continue
      if(p.glide)walk(s,p,0)
      else if(p.botAt<=s.tick)auto(s,p)
      else if(beltDir[mapFor(s.mapId).floor[p.pos]])walk(s,p,0)
    } else if(s.drives?.[p.seat]){
      driveTick(s,p,s.drives[p.seat],s.tick,{
        place:()=>place(s,p),pickup:()=>pickup(s,p),
        warp:(from,to)=>{event(s,'warp',from,p.seat);event(s,'warp',to,p.seat)}
      })
    } else if(p!==turning&&p.moveAt<=s.tick) {
      walk(s,p,p.tap || (s.tick<p.releaseAt?p.direction:0))
      p.tap=0
    }
  }
  burst(s)
  for(const p of s.actors)damage(s,p)
  finish(s)
}
function finish(s){
  if(s.tick>=LIMIT||s.actors.filter(p=>p.hp).length<=1 || !s.actors.some(p=>p.seat>0&&p.hp))s.phase='over'
}
