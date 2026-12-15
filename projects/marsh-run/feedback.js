import {powers} from './kit.js'
import {region} from './world.js'

export const clamp=x=>Math.min(1,Math.max(0,x))
export const unitSize=(w,h,zoom)=>Math.max(w/28,h/15.8)*zoom
export const slope=Math.sin(.785),rise=Math.cos(.785)
export function aimAt({x,y},w,h,zoom){
  // Invert the same orthographic projection as the scene at the projectile plane.
  return Math.atan2(x-w/2,(y-h/2+(.72-.53)*unitSize(w,h,zoom)*rise)/slope)
}
export const intensity=tool=>{
  const p=powers[tool]
  return p.hit>=60?1.39:p.spread.length>=3?1.24:p.max<=9?.91:1
}
export const hits=['guard','finish','hit'],surfaces=['wood','metal','stone']
export function origin(f){
  const reach=f.seat?f.tool?1.04:.8:.68,side=f.seat?.214:0
  const x=f.x+Math.sin(f.a)*reach+Math.cos(f.a)*side,z=f.z+Math.cos(f.a)*reach-Math.sin(f.a)*side
  return {x,z}
}
export function trajectory(q,elapsed,map){
  // Bounded visual motion between snapshots. Never extend through a solid.
  const dt=Math.max(0,Math.min(48,elapsed)),v=q.seat?.0245:.012
  let extra=0
  for(let t=Math.min(dt,7);t>0;t=Math.min(dt,t+7)){
    if(map.blocked(q.x+q.dx*t*v,q.z+q.dz*t*v,.03))break
    extra=t
    if(t===dt)break
  }
  return {x:q.x+q.dx*extra*v,z:q.z+q.dz*extra*v,len:Math.min(q.seat?1.59:1.18,(q.age+extra)*v)}
}

export function feedback(play=()=>{},reduced=false){
  const seen=new Set(),pending=new Map(),numbers=new Map()
  let active=[],seat=null,received=0,next=0,previous,stepAt=0,quiet=reduced,serial=0,walked=0,map
  function clear(){
    active=[];previous=null;walked=0;next=stepAt=0
    pending.clear();seen.clear();numbers.clear()
  }
  function emit(event,now,eye){
    const own=!!seat&&seat===event.seat
    const f={...event,own,born:now,first:true,seed:event.id||++serial}
    active.push(f)
    if(active.length>96)active.shift()
    const {kind,x,z,tool,target}=f
    const indoor=kind==='fire'&&map?.huts.some(([X,Z,w,d])=>Math.abs(X-x)<w/2&&Math.abs(Z-z)<d/2)
    const pan=own&&kind==='ouch'?-Math.sin(f.a)*6:x-eye.x
    play(kind,tool,pan,z-eye.z,own,indoor)
    if(kind==='fire'&&own)next=now+powers[tool].delay
    if(hits.includes(kind)&&own){
      const prior=numbers.get(target)
      const sum=prior&&now-prior.born<228?prior.sum+f.value:f.value
      numbers.set(target,{...f,sum})
    }
  }
  function predict(seq,now,p,m,a){
    if(!m.charge&&!m.refill)play('dry')
    if(!seat||!p||p.dash||m.refill||!m.charge||now<next||m.cool>now-received)return false
    pending.set(seq,now)
    emit({kind:'fire',x:p.x,z:p.z,seat,tool:p.tool,a,seq},now,p)
    return true
  }
  function receive(data,player,now){
    const eye=data.people.find(p=>p.seat===player)||data.people.find(p=>p.mode==='live')||data.people[0]
    seat=player;received=now;map=region(data.map)
    const m=data.me
    if(data.phase!=='raid'&&data.phase!=='return')return
    if(m&&previous){
      const step=Math.hypot(previous.x-eye.x,previous.z-eye.z)
      if(eye.mode==='live'&&!eye.dash&&step<1){
        walked+=step
        if(walked>=1.41){
          walked%=1.41
          const wooden=map.bridges.concat(map.huts).some(([x,z,w,d])=>Math.abs(x-eye.x)<w/2&&Math.abs(z-eye.z)<d/2)
          play('walk',wooden?1:map.onPath(eye.x,eye.z)?0:2)
        }
      }else walked=0
      if(m.refill&&!previous.refill)play('refill')
      if(eye.tool!==previous.tool)play('swap')
      else if(!m.refill&&previous.refill)play('ready')
    }
    if(m){
      previous={refill:m.refill,tool:eye.tool,x:eye.x,z:eye.z}
      if(m.sound>=0&&now>stepAt){
        stepAt=now+750
        play('step',0,Math.sin((m.sound-4)*Math.PI/4)*6,0,false)
      }
    }
    for(const f of data.fx){
      if(seen.has(f.id))continue
      seen.add(f.id)
      if(seen.size>320)seen.delete(seen.values().next().value)
      if(f.kind==='fire'&&f.seat===seat&&pending.delete(f.seq))continue
      if(f.age<=190)emit(f,now,eye)
    }
    for(const [seq,t] of pending)if(now-t>1500)pending.delete(seq)
    if(m&&!pending.size)next=now+m.cool
  }
  function frame(now,data){
    const lights=[],kicks=new Map(),flinches=new Map(),marks=[]
    let shiftX=0,shiftY=0,marker,damage
    active=active.filter(f=>now-f.born<825)
    for(const f of active){
      // Never skip the first visible sample on a slow frame.
      if(f.first){f.first=false;f.born=now}
      const age=f.t=Math.max(0,now-f.born),a=f.a??0,dx=Math.sin(a),dz=Math.cos(a)
      if(f.kind==='fire'){
        const heavy=intensity(f.tool),r=age/133
        const recoil=heavy*Math.exp(-3.2*r)*(1-1.4*r)
        if(age<250&&f.seat)kicks.set(f.seat,recoil)
        if(age<100){
          const o=origin(f)
          lights.push(o.x,.78,o.z,(f.seat?1:-1)*heavy*(1-age/100)**2)
        }
        if(f.own&&!quiet){
          const bump=3.5*heavy*Math.exp(-age/46)*Math.cos(age/26)
          shiftX-=dx*bump;shiftY-=dz*bump
        }
      }else if(hits.includes(f.kind)){
        if(f.own&&age<(f.kind==='finish'?276:156))marker=f
        if(age<145)flinches.set(f.target,{dx,dz,strength:(1-age/145)**2})
      }else if(f.kind==='ouch'&&f.own&&age<460){
        damage=f
        if(!quiet){
          const j=6*Math.exp(-age/77)*Math.cos(age/21)
          shiftX+=dx*j;shiftY+=dz*j
        }
      }else if(f.kind==='metal'&&age<69)lights.push(f.x,.66,f.z,.54*(1-age/69))
    }
    for(const [id,n] of numbers){
      if(now-n.born>650)numbers.delete(id)
      else marks.push({...n,t:Math.max(0,now-n.born)})
    }
    return {active,marks,seat,quiet,lights:lights.slice(-16),marker,damage,flinches,kicks,
      shiftX,shiftY,elapsed:now-received,map:map||region(data.map)}
  }
  return {clear,receive,predict,frame,toggle:()=>quiet=!quiet}
}
