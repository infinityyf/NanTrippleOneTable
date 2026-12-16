import {distance,region,speed} from './world.js'
import {pace} from './kit.js'

// Both simulations use the same terrain, stamina and 25 ms maximum substep.
// Input times are local to prediction. Only the server advances the real world.
export function advanceMotion(p,m,dt,step){
  const run=m.run&&p.stamina>1&&(m.x||m.z)
  p.stamina=Math.min(100,Math.max(0,p.stamina+dt*(run?(p.kit.badge===49?-.012:-.022)*(p.kit.visor?.85:1):.014)))
  const dash=p.dash>0
  step(p,dash?p.dx:m.x,dash?p.dz:m.z,speed(run,dash)*pace(p.kit)*dt/1000)
  p.dash=Math.max(0,p.dash-dt)
}
export const changed=(a,b)=>a.x!==b.x||a.z!==b.z||a.run!==b.run
const rest={x:0,z:0,run:false,fire:false}
const horizon=240
export function inputPolicy(){
  let last=rest,at=-Infinity,turn=0
  const times=[]
  return {
    reset(){last=rest;at=-Infinity;turn=0;times.length=0},
    active(){return !!(last.x||last.z||last.fire)},
    admit(now,m,fire,angle,pointing,urgent){
      while(times.length&&times[0]<=now-1000)times.shift()
      const moving=m.x||m.z
      const edge=changed(m,last)&&(moving||last.x||last.z)||fire!==last.fire
      const gap=now-at
      const look=pointing&&Math.abs(Math.atan2(Math.sin(angle-turn),Math.cos(angle-turn)))>.025
      // Leave room for control messages on the shared transport. Edges bypass the heartbeat.
      const stop=edge&&!moving&&!fire
      if(times.length>=(stop?24:23)||(!urgent&&!edge&&!(moving||fire||look)))return false
      if(!edge&&!urgent&&gap<(fire?51:100))return false
      times.push(now);at=now;last={...m,fire};turn=angle
      return true
    },
  }
}

export function prediction(){
  let sim,step,at,received,active=rest,ack,offsetX=0,offsetZ=0
  const pending=[]
  function reset(){
    pending.length=0;sim=ack=undefined;active=rest;offsetX=offsetZ=0
  }
  function integrate(p,m,ms){
    while(ms>0){
      const dt=Math.min(25,ms)
      advanceMotion(p,m,dt,step)
      p.cd=Math.max(0,p.cd-dt)
      ms-=dt
    }
  }
  function advance(now){
    if(!sim||now<=at)return
    const end=Math.min(now,received+horizon)
    const until=Math.min(end,(active.at??received)+horizon)
    if(until>at)integrate(sim,active,until-at)
    if(end>until)integrate(sim,rest,end-Math.max(at,until))
    const decay=Math.exp(-(now-at)/85)
    offsetX*=decay;offsetZ*=decay;at=now
  }
  function apply(p,m){
    if(m.op==='dash'&&p.cd<=0&&p.stamina>=22){
      p.dash=180;p.cd=p.kit.badge===51?690:1100;p.stamina-=22
      p.dx=m.x||m.z?m.x:Math.sin(m.a);p.dz=m.x||m.z?m.z:Math.cos(m.a)
    }
  }
  return {
    reset,
    send(m,now){
      advance(now)
      const start=changed(m,active)||m.op==='dash'||active.start===undefined?now:active.start
      active={...m,at:now,start}
      pending.push(active)
      if(pending.length>32)pending.shift()
      if(sim)apply(sim,m)
    },
    receive(data,me,now){
      if(me?.mode!=='live'||!data.me){reset();return}
      advance(now)
      const was=sim,info=data.me
      while(pending.length&&pending[0].seq<=info.seq)ack=pending.shift()
      step=region(data.map).step
      sim={x:me.x,z:me.z,kit:info.kit,cd:info.cd,dash:me.dash,dx:info.dashX,dz:info.dashZ,stamina:info.stamina}
      // Align by elapsed time since the last change in intent. Repeated keepalives
      // and variable network arrival times must not add a fictitious 50 ms step.
      let m=ack?.seq===info.seq&&info.motionMs!==null?ack:rest
      let cursor=m===rest?(pending[0]?.at??now):m.start+info.motionMs
      cursor=Math.max(now-horizon,Math.min(now,cursor,pending[0]?.at??now))
      for(const next of pending){
        if(next.at<now-horizon)continue
        integrate(sim,m,next.at-cursor)
        apply(sim,next)
        cursor=next.at;m=next
      }
      integrate(sim,m,now-cursor)
      active=m
      if(was&&now-received<500&&distance(was,sim)<2.6){
        offsetX+=was.x-sim.x;offsetZ+=was.z-sim.z
        if(Math.hypot(offsetX,offsetZ)>2.6)offsetX=offsetZ=0
      }else offsetX=offsetZ=0
      at=received=now
    },
    sample(me,now,a){
      if(!sim)return null
      advance(now)
      return {...me,x:sim.x+offsetX,z:sim.z+offsetZ,dash:sim.dash,a}
    },
  }
}

// Play remote positions on one monotonic timeline. Only interpolate entities
// in the newest projection; never resurrect hidden players or expired effects.
export function teammates(){
  const frames=[]
  let time=0,last=0,arrival=0
  return {
    reset(){frames.length=0;time=last=arrival=0},
    receive(data,now){
      const prev=frames.at(-1)
      if(prev&&(prev.map!==data.map||data.time<prev.time||now-arrival>400||data.time-prev.time>300))frames.length=0
      if(!frames.length){time=data.time-85;last=now}
      else if(prev.time===data.time)frames.pop()
      frames.push({map:data.map,time:data.time,people:data.people})
      if(frames.length>10)frames.shift()
      arrival=now
    },
    sample(people,localSeat,now){
      const newest=frames.at(-1)
      if(!newest)return people
      const ahead=newest.time+Math.min(60,now-arrival)-85-time
      const dt=Math.min(100,Math.max(0,now-last))
      time=Math.min(newest.time,time+dt*Math.max(.85,Math.min(1.15,1+(ahead-dt)/400)))
      last=now
      while(frames.length>2&&frames[1].time<=time)frames.shift()
      if(frames.length<2)return people
      const [left,right]=frames
      const k=Math.max(0,Math.min(1,(time-left.time)/(right.time-left.time)))
      return people.map(p=>{
        if(p.seat===localSeat||p.mode!=='live')return p
        const a=left.people.find(q=>q.seat===p.seat),b=right.people.find(q=>q.seat===p.seat)
        if(a?.mode!==p.mode||b?.mode!==p.mode||distance(a,b)>2.6||distance(b,p)>2.6)return p
        const angle=b.a-a.a
        return {...p,x:a.x+(b.x-a.x)*k,z:a.z+(b.z-a.z)*k,a:a.a+Math.atan2(Math.sin(angle),Math.cos(angle))*k}
      })
    },
  }
}
