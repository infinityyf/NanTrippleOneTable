import { PIVOT, REST, OUT_RATE, minerals, moving, point, ropeEnd, total, fieldReader } from './mine.js'
import { contest, digTime, tidal, waterY } from './arena.js'

// Sample alternate seats on alternate ticks. No per-room timer, random
// generator, network request or history is needed to resume a decision.
export const BOT_TICK=100

function supplies(v,p) {
  const vs=contest(v)
  if((vs?15000:25000)-v.left<800+p.seat*100)return null
  // Buy at most one boost. Leave the cooperative team's quota intact.
  if(!p.boosts.length){
    const budget=Math.min(Math.floor(p.cash/2),vs?Infinity:total(v)-v.target)
    const keys=vs && (v.round+p.seat)%3===0?['oil','power']:['power']
    for(const key of keys){
      const item=v.offers.find(o=>o.key===key)
      if(item && item.price<=budget)return {type:'buy',stage:v.stage,key}
    }
  }
  return {type:'ready',stage:v.stage}
}

function discard(v,p,items,elapsed){
  if(!p.bombs || !['r','R'].includes(p.load?.t) || p.len<180 || p.boosts.includes('book'))return false
  // Don't ignite a barrel or take out nearby prizes to save a few seconds.
  const [x,y]=point(p)
  return !items.some(o=>!['r','R','f','m'].includes(o.t) &&
    (moving(o,elapsed)-x)**2+(o.y-y)**2<=(84+minerals[o.t][0])**2)
}

function aim(v,p,items,elapsed){
  if(elapsed<(contest(v)?500:1400) || v.left<300 || v.effects.some(e=>e.type==='pay' && e.x===p.x && e.age<350))return false
  // Estimate only the current line, with a small reproducible aiming error.
  // Never supply an angle to the rules: the actual hook may miss or lose a race.
  const tick=Math.floor(elapsed/(2*BOT_TICK))
  const angle=p.angle+.095*Math.sin(13*p.seat+7*p.shot+tick*1.7)
  const dx=Math.sin(angle),dy=Math.cos(angle)
  const water=tidal(v)?waterY(v.round,elapsed):Infinity
  let nearest=ropeEnd(p.x,dx,dy,v.crew.length),target
  for(const o of items){
    const y=o.y-PIVOT,r=minerals[o.t][0]+7
    if(o.y>=water || y-r>nearest*dy)continue
    const x=moving(o,elapsed)-p.x
    const cross=x*dy-y*dx
    if(Math.abs(cross)>r)continue
    const distance=x*dx+y*dy-Math.sqrt(r*r-cross*cross)
    if(distance<REST || distance>=nearest)continue
    nearest=distance
    target=o
  }
  if(!target || target.t==='x')return false
  const arrival=(nearest-REST)/OUT_RATE
  if(tidal(v) && target.y>=waterY(v.round,elapsed+arrival))return false
  // Avoid long, low-value pulls. Occasionally clear blockers or take small
  // prizes, especially near the end of the shift.
  const roll=(tick*17+p.seat*13+p.shot*7)%10
  if(['r','R','m','f'].includes(target.t))return roll===0 && (nearest<240 || p.bombs>0)
  if(target.t==='g' && v.left>4000)return roll<5
  return roll<6
}

// The stream already has the public ore positions. A standalone bot
// request reconstructs precisely those positions from the seat's view.
export function decide(v,seat,items){
  const p=v.crew.find(player=>player.seat===seat)
  if(!p?.bot || p.ready)return null
  if(v.status==='shop')return supplies(v,p)
  if(v.status!=='dig' || p.hook==='out' || (p.hook==='in' && !p.load))return null
  const elapsed=digTime(v)
  const stride=contest(v)?2:4
  if(elapsed%BOT_TICK || (elapsed/BOT_TICK+seat)%stride)return null
  items??=fieldReader()(v.stage,v.crew.length,v.ore)
  const fire=p.hook==='aim'?aim(v,p,items,elapsed):discard(v,p,items,elapsed)
  return fire?{type:p.hook==='aim'?'drop':'blast',stage:v.stage,shot:p.shot}:null
}
