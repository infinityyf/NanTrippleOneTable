import {crews,leaders,moves} from './crews.js'
import {distance,region} from './world.js'
const live=p=>p.mode==='live'
// Allies respond to a last seen location, never to a hidden player's live coordinates.
export function callCrew(s,e,point,radius){
  for(const a of s.enemies)if(a!==e&&a.crew===e.crew&&a.boss<0&&a.hp>0&&distance(a,e)<radius){
    a.rally=4400;a.rx=point.x;a.rz=point.z;a.boost=2300
  }
}
export function patrol(s,e,dt,{hurt,effect,hitEnemy}){
  const map=region(s.map),c=crews[e.crew],b=leaders[e.boss]
  const home=Math.hypot(e.x-e.homeX,e.z-e.homeZ)
  let target=null,range=b?11.5:c.sight+(e.kind===2?1:0)
  for(const p of s.people){
    const d=distance(p,e)
    if(live(p)&&d<range&&map.visible(e,p)){target=p;range=d}
  }
  if(!target&&!b){
    range=6
    for(const t of s.enemies)if(t.crew!==e.crew&&t.boss<0&&t.hp>0&&Math.abs(t.x-e.x)<range&&Math.abs(t.z-e.z)<range){
      const d=distance(t,e)
      if(d<range&&map.visible(e,t)){target=t;range=d}
    }
  }
  if(home>(b?16:22))target=null
  if(target&&!e.alert&&(e.crew===0||e.crew===5))callCrew(s,e,target,e.crew===0?6:10)
  e.alert=!!target
  for(const k of ['guard','boost','cool','medic','rally'])if(e[k]>0)e[k]=Math.max(0,e[k]-dt)
  if(b&&e.phase===1&&e.hp<=e.max*.5){
    e.phase=2;e.cycle=0;e.boost=2100;effect(s,e,'shock')
  }
  const walk=(angle,speed)=>map.step(e,Math.sin(angle),Math.cos(angle),speed*dt/1000)
  const pulse=(angle=e.a)=>{
    if(angle===e.a)effect(s,e,'fire',{a:e.a,tool:e.kind,target:e.idx})
    s.shots.push({id:++s.serial,x:e.x,z:e.z,dx:Math.sin(angle),dz:Math.cos(angle),seat:0,crew:e.crew,kind:e.kind,ttl:740})
  }
  const contact=(radius,power)=>{
    for(const p of s.people)if(live(p)&&map.reach(e,p,radius)){hurt(s,p,power,Math.atan2(p.x-e.x,p.z-e.z));return true}
    if(target&&!target.seat&&map.reach(e,target,radius)){hitEnemy(s,target,power,0);return true}
    return false
  }
  if(e.rush>0){
    walk(e.a,8.6)
    e.rush=contact(1.26,22)?0:Math.max(0,e.rush-dt)
    return
  }
  if(e.burst>0){
    e.burst=Math.max(0,e.burst-dt)
    if(!e.burst)pulse()
    return
  }
  if(e.drift>0){walk(e.a+e.side,4.8);e.drift=Math.max(0,e.drift-dt);return}
  if(e.wind>0){
    e.wind=Math.max(0,e.wind-dt)
    if(e.wind)return
    const move=e.move;e.move=''
    if(move==='rush')e.rush=575
    else if(move==='shout'){callCrew(s,e,e,15);e.boost=3700}
    else if(move==='guard')e.guard=2350
    else if(move==='patch'||move==='aid'){
      e.medic=12500
      for(const ally of s.enemies)if(ally.hp>0&&ally.crew===e.crew&&(ally===e||move==='aid'&&map.reach(e,ally,6))){
        ally.hp=Math.min(ally.max,ally.hp+(b?44:15));effect(s,ally,'heal')
      }
    }else if(move==='step'){
      e.drift=490;e.side=e.cycle%3?1.55:-1.55;pulse()
    }else if(move==='fan'){for(const d of [-.33,0,.33])pulse(e.a+d)}
    else if(move==='double'){pulse();e.burst=325}
    else if(!contact(1.85,[10,15,22][e.kind])&&e.kind)pulse()
    e.cool=Math.round((b?1090:c.recovery)*(e.phase===2?.79:1))
    if(move==='rush'||move==='shout'||move==='guard')effect(s,e,'shock')
    return
  }
  const t=target||(e.rally?{x:e.rx,z:e.rz}:{x:e.homeX+Math.sin(s.time/1570+e.idx)*1.63,z:e.homeZ+Math.cos(s.time/1950+e.idx)*1.28})
  e.a=Math.atan2(t.x-e.x,t.z-e.z)
  if(target&&!e.cool&&range<(b?8.1:e.kind?6.7:1.39)){
    let move='strike'
    if(b&&e.cycle%2===0)move=e.phase===2&&e.cycle%4===0?b.second:b.first
    if(!b&&e.kind>0&&e.cycle%3===0){
      if(e.crew===1&&s.enemies.some(a=>a.crew===e.crew&&a.hp<a.max&&distance(a,e)<5))move='aid'
      if(e.crew===2)move='guard'
      if(e.crew===3)move='step'
      if(e.crew===4&&e.hp<e.max*.72)move='patch'
    }
    if((move==='patch'||move==='aid')&&(e.medic||move==='patch'&&e.hp===e.max))move='strike'
    e.move=move;e.cycle++;e.wind=moves[move][1]
    return
  }
  if(distance(e,t)<.25)return
  if(!target){walk(e.a,e.rally?2.4:.82);return}
  if(e.crew===4&&range<2.6&&e.kind)walk(e.a+Math.PI,1.43)
  else if(e.crew===3&&range<5&&e.kind)walk(e.a+(e.idx%2?1.15:-1.15),1.9)
  else if(range>(e.kind&&e.crew===2?5.1:1.1))walk(e.a,[1.82,2.17,1.91][e.kind]*c.pace*(e.boost?1.48:1))
}
