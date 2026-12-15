import { z } from 'zod'
import { ensure } from './runtime.js'
import { emptyKit, validKit, items,pace,rollFind, powers, fits, gear } from './kit.js'
import { boxes, spawn, reach, near, distance, step, speed, blocked, exits, raidTime, visible,stations,guards,sector } from './world.js'

const int=z.int(), id=int.min(1).max(items.length-1), bag=z.array(id).max(16)
const kit=z.strictObject({skin:int.min(0).max(3),second:int,helmet:int,visor:int,headset:int,badge:int.min(0).max(53),tool:int.min(0).max(47),vest:z.boolean(),pack:z.boolean(),bag})
const aim=z.number().min(-3.15).max(3.15)
const sample=z.strictObject({
  type:z.literal('move'),seq:int.min(1).max(1e9),x:int.min(-1).max(1),z:int.min(-1).max(1),a:aim,
  run:z.boolean(),fire:z.boolean(),op:z.enum(['','dash','refill','heal','cell','open','take','drop','revive','exit','swap','done','tune','eat','drink']),
  target:int.min(0).max(900),index:int.min(0).max(32),rev:int.min(0).max(50000),
})
const action=z.union([z.strictObject({type:z.literal('join'),kit}),sample])
const pos={x:z.number(),z:z.number()},n=z.number()
const view=z.strictObject({
  online:z.array(int),phase:z.enum(['base','raid','return']),time:n,left:n,grace:n,
  people:z.array(z.strictObject({...pos,seat:int,skin:int,hp:n,max:n,a:n,tool:int,helmet:int,visor:int,headset:int,mode:z.string(),vest:z.boolean(),pack:z.boolean(),dash:n,bleed:n,rescue:n,escape:n,kills:int,saved:z.boolean()})),
  me:z.strictObject({sound:int,kit,water:n,food:n,ammo:n,charge:n,refill:n,seq:int,stamina:n,cd:n,notice:z.string(),note:int,found:int}).nullable(),
  enemies:z.array(z.strictObject({...pos,idx:int,kind:int,hp:n,max:n,a:n,alert:z.boolean(),wind:n})),
  shots:z.array(z.strictObject({...pos,kind:int,seat:int})),
  crates:z.array(z.strictObject({...pos,idx:int,rev:int,open:z.boolean(),empty:z.boolean(),progress:n,loot:z.array(id).nullable()})),
  fx:z.array(z.strictObject({...pos,kind:z.string(),id:int})),
})
const living=p=>p.mode==='live'
const clamp2=x=>Math.round(x*100)/100
const position=p=>({x:clamp2(p.x),z:clamp2(p.z)})
const blank=()=>({x:0,z:0,run:false,fire:false})
function notice(p,msg){p.notice=msg;p.note++}
function effect(s,p,kind){
  s.fx.push({...position(p),id:++s.serial,kind,ttl:320})
  if(s.fx.length>24)s.fx.shift()
}
function crate(s,x,z,loot,open=false){
  if(s.crates.length<750)s.crates.push({x,z,loot,idx:s.crates.length,rev:0,open,revealed:open?loot.length:0,progress:open?1:0,by:0})
}
function setup({seats}){
  const people=seats.map((seat,i)=>({
    seat,x:spawn[i][0],z:spawn[i][1],a:Math.PI,kit:emptyKit(0),mode:'base',hp:100,max:100,kills:0,
    ammo:45,spare:9,food:100,water:100,stamina:100,seq:0,sample:blank(),stamp:0,dash:0,cd:0,charge:9,refill:0,cool:0,backup:false,
    bleed:0,rescue:0,help:0,escape:0,notice:'',note:0,found:0,saved:false
  }))
  return {online:[],phase:'base',time:0,last:0,serial:0,grace:0,people,enemies:[],crates:[],fx:[],shots:[]}
}
function deploy(s){
  s.phase='raid'
  const pick=a=>a[Math.floor(Math.random()*a.length)]
  for(const [i,[x,z]] of boxes.entries()){
    const rich=sector(x,z)>1||z<0
    const loot=[pick([6,7,8,17]),pick([9,10,11,14,16,17]),pick(rich?[2,3,4,5,12,13,15]:[6,7,8,9,10,11,16,1])]
    loot.push(rollFind(sector(x,z),Math.random))
    if(i===0)loot[0]=6
    else if(i>17)loot.push(18+sector(x,z)*4+Math.floor(Math.random()*4))
    crate(s,x,z,loot)
  }
  for(const [x,z,kind] of [...guards,[0,5,0],[8,6,1],[-9,11,0],[-11,4,1],[-18,1,0],[6,-3,0],[-4,-5,1],[-4,-12,2],[13,-9,1],[8,-11,2],[15,4,0],[16,-17,0],[-15,-13,1],[-10,-1,0],[1,-17,1],[18,14,0]]){
    const max=[48,82,165][kind]+sector(x,z)*6+(s.people.length-1)*12
    s.enemies.push({x,z,kind,hp:max,max,idx:s.enemies.length,a:0,alert:false,wind:0,cool:800,homeX:x,homeZ:z})
  }
  for(const p of s.people)p.mode='live'
}
function reduce(s,{seat,action:a}){
  const p=s.people.find(q=>q.seat===seat)
  ensure(p&&s.phase==='base'&&p.mode==='base'&&a.type==='join'&&validKit(a.kit),'INVALID','请检查配装和准备状态')
  p.kit=structuredClone(a.kit);p.mode='ready';p.hp=p.max=(p.kit.vest?135:100)+(p.kit.helmet===129?24:p.kit.helmet?12:0)+(p.kit.badge===48?15:p.kit.badge===53?30:0);p.charge=powers[p.kit.tool].max;p.spare=powers[p.kit.second].max
  if(s.people.every(q=>q.mode==='ready')){deploy(s);return {running:true}}
  return {}
}
function lose(s,p){
  p.mode='lost';p.hp=0;p.bleed=0;p.escape=0
  const loot=[...gear(p.kit),...p.kit.bag]
  if(loot.length)crate(s,p.x,p.z,loot,true)
  p.kit=emptyKit(p.kit.skin)
  effect(s,p,'lost')
}
function hurt(s,p,value){
  if(!living(p)||p.dash>0)return
  p.hp=Math.max(0,p.hp-value);p.escape=0
  effect(s,p,'ouch')
  if(!p.hp){
    p.mode='down';p.bleed=24000;p.sample=blank();p.rescue=0;p.help=0
    notice(p,'等待队友救援')
  }
}
const tool=p=>p.backup?p.kit.second:p.kit.tool
function shoot(s,p){
  const kind=tool(p),power=powers[kind]
  for(const offset of power.spread){
    const a=p.a+offset
    s.shots.push({x:p.x,z:p.z,dx:Math.sin(a),dz:Math.cos(a),seat:p.seat,kind,ttl:480})
  }
  p.charge--;p.cool=power.delay
  if(!p.charge){
    if(p.ammo)p.refill=1100
    else notice(p,'弹药耗尽 · E 使用备用弹药盒')
  }
}
function processOp(s,p,a){
  const b=s.crates[a.target],k=p.kit,t=tool(p)
  const close=b&&reach(p,b)
  const use=id=>{const i=k.bag.indexOf(id);if(i<0){notice(p,'背包里没有'+items[id][0]);return false}k.bag.splice(i,1);return true}
  switch(a.op){
    case 'dash':
      if(!p.cd&&p.stamina>=22){
        p.dash=180;p.cd=k.badge===51?690:1100;p.stamina-=22
        p.dx=a.x||a.z?a.x:Math.sin(a.a);p.dz=a.x||a.z?a.z:Math.cos(a.a)
        effect(s,p,'dash')
      }break
    case 'swap':
      if((!p.kit.tool&&!p.kit.second)||p.cool>0||p.backup===(a.target===2))break
      p.backup=!p.backup;[p.charge,p.spare]=[p.spare,p.charge];p.refill=0;p.cool=330;break
    case 'refill':if(!p.refill&&p.ammo&&p.charge<powers[t].max)p.refill=950;break
    case 'heal':
      if(p.hp>=p.max){notice(p,'生命已满');break}
      if(use(6)){p.hp=Math.min(p.max,p.hp+(k.badge===50?58:38));effect(s,p,'heal')}break
    case 'cell':
      if(use(7)){p.ammo+=30;if(!p.charge)p.refill=950;effect(s,p,'heal')}break
    case 'open':
      if(close&&!b.open)b.by=p.seat
      break
    case 'take':
      if(!close||a.index>=b.revealed||b.rev!==a.rev||!b.loot[a.index]){notice(p,'物品已变化');break}
      if(!fits(k,b.loot[a.index])){notice(p,'背包或负重已满');break}
      k.bag.push(...b.loot.splice(a.index,1));b.revealed--;b.rev++;p.found++;notice(p,'获得 '+items[k.bag.at(-1)][0]);break
    case 'drop':
      if(k.bag[a.index]===a.target&&s.crates.length<750)crate(s,p.x,p.z,k.bag.splice(a.index,1),true)
      break
    case 'revive': {
      const other=s.people.find(q=>q.seat===a.target&&q.mode==='down'&&reach(p,q))
      if(other){other.help=p.seat;notice(p,'留在附近施救')}
      break
    }
    case 'tune':{
      const i=sector(p.x,p.z)
      if(!s.online.includes(i)&&near(p,stations[i])<2.4){
        s.online.push(i);effect(s,p,'find')
        for(const q of s.people)notice(q,stations[i][2]+' · 全队电台已接通')
      }
      break
    }
    case 'drink':
      if(p.water>=99)notice(p,'水分充足')
      else if(use(8))p.water=Math.min(100,p.water+45)
      break
    case 'eat':
      if(p.food>=99)notice(p,'饱食度已满')
      else if(use(17))p.food=Math.min(100,p.food+45)
      break
    case 'exit':
      if(exits.some(e=>near(p,e)<2.1))p.escape=3200
      else notice(p,'请先进入撤离区')
      break
  }
}
function updatePlayer(s,p,dt){
  if(p.mode==='down'){
    p.bleed-=dt
    if(p.bleed<=0){lose(s,p);return}
    if(s.people.some(q=>q.seat===p.help&&living(q)&&reach(p,q))){
      p.rescue+=dt
      if(p.rescue>=2100){p.hp=50;p.bleed=p.rescue=p.help=0;p.mode='live';p.dash=0;effect(s,p,'heal');notice(p,'已被救起')}
    }else{p.help=0;p.rescue=0}
    return
  }
  if(!living(p))return
  const m=s.last-p.stamp<=240?p.sample:blank()
  p.cool=Math.max(0,p.cool-dt);p.cd=Math.max(0,p.cd-dt)
  if(p.refill>0){
    p.refill=Math.max(0,p.refill-dt*(p.kit.badge===52?1.55:1))
    if(!p.refill){
      const fill=Math.min(p.ammo,powers[tool(p)].max-p.charge)
      p.charge+=fill;p.ammo-=fill
    }
  }
  p.water=Math.max(0,p.water-dt*(m.run&&!p.kit.visor?.00018:.00011))
  p.food=Math.max(0,p.food-dt*.000093)
  const run=m.run&&p.water>0&&p.food>0&&p.stamina>1&&(m.x||m.z)
  p.stamina=Math.min(100,Math.max(0,p.stamina+dt*(run?(p.kit.badge===49?-.012:-.022):.014)))
  const dash=p.dash>0
  step(p,dash?p.dx:m.x,dash?p.dz:m.z,speed(run,dash)*pace(p.kit)*dt/1000)
  p.dash=Math.max(0,p.dash-dt)
  if(m.fire&&!p.cool&&!p.refill&&!dash&&p.charge>0)shoot(s,p)
  if(p.escape>0){
    if(!exits.some(e=>near(p,e)<2.1)){p.escape=0;notice(p,'离开撤离区');return}
    p.escape=Math.max(0,p.escape-dt)
    if(!p.escape){p.mode='out';effect(s,p,'heal')}
  }
}
function updateEnemy(s,e,dt){
  let target=null,range=e.kind===2?10:7.8
  for(const p of s.people){
    const d=distance(p,e)
    if(living(p)&&d<range&&visible(e,p)){target=p;range=d}
  }
  e.alert=!!target;e.cool=Math.max(0,e.cool-dt)
  const t=target||{x:e.homeX+Math.sin(s.time/1450+e.idx)*1.1,z:e.homeZ+Math.cos(s.time/2100+e.idx)*.85}
  e.a=Math.atan2(t.x-e.x,t.z-e.z)
  if(e.wind>0){
    e.wind=Math.max(0,e.wind-dt)
    if(!e.wind){
      for(const p of s.people)if(reach(p,e,1.85))hurt(s,p,[10,15,22][e.kind])
      if(e.kind&&target&&range>=1.85){
        s.shots.push({x:e.x,z:e.z,dx:Math.sin(e.a),dz:Math.cos(e.a),seat:0,kind:e.kind,ttl:740})
      }
      e.cool=1300;effect(s,e,'shock')
    }
  }else if(target&&e.kind!==0&&range<6.7&&range>2&&!e.cool){e.wind=690}
  else if(target&&range<1.35){if(!e.cool)e.wind=540}
  else if(distance(e,t)>.2)step(e,Math.sin(e.a),Math.cos(e.a),(target?[1.8,2.3,2][e.kind]:.7)*dt/1000)
}
function tick(s,dt){
  s.time+=dt
  s.fx=s.fx.filter(f=>(f.ttl-=dt)>0)
  for(const p of s.people)updatePlayer(s,p,dt)
  for(const b of s.crates)if(!b.open&&b.by){
    if(!s.people.some(p=>p.seat===b.by&&living(p)&&reach(p,b))){b.by=0;continue}
    b.progress=Math.min(1,b.progress+dt/445)
    if(b.progress>=1&&b.revealed+1<b.loot.length){b.progress=0;b.revealed++;b.rev++;continue}
    if(b.progress>=1){b.revealed=b.loot.length;b.rev++;b.open=true;effect(s,b,'find')}
  }
  s.shots=s.shots.filter(q=>{
    q.ttl-=dt
    for(let i=0;i<Math.ceil(dt/10);i++){
      const l=(q.seat?.245:.12)*dt/10/Math.ceil(dt/10)
      q.x+=q.dx*l;q.z+=q.dz*l
      if(blocked(q.x,q.z,.03)){effect(s,q,'spark');return false}
      if(!q.seat){
        const p=s.people.find(p=>living(p)&&distance(p,q)<.54)
        if(p){hurt(s,p,q.kind===2?18:12);return false}
        continue
      }
      const e=s.enemies.find(t=>t.hp>0&&distance(t,q)<(t.kind===2?.84:.64))
      if(e){
        e.hp-=powers[q.kind].hit;effect(s,e,'spark')
        if(e.hp<=0){
          s.people.find(p=>p.seat===q.seat).kills++
          crate(s,e.x,e.z,e.kind===2?[15,13,3,6,7]:[11,e.kind?10:6,7],true)
          effect(s,e,'burst')
        }
        return false
      }
    }
    return q.ttl>0
  })
  s.enemies=s.enemies.filter(e=>e.hp>0)
  for(const e of s.enemies)if(s.people.some(p=>Math.abs(p.x-e.x)<16&&Math.abs(p.z-e.z)<16))updateEnemy(s,e,dt)
  if(!s.people.some(living)||s.time>=raidTime){
    for(const p of s.people)if(p.mode==='down'||living(p))lose(s,p)
    s.phase='return';s.grace=90000
  }
}
function frame(s,{now,inputs}){
  if(s.phase==='base')return {}
  const elapsed=s.last?Math.max(0,now-s.last):50
  s.last=Math.max(s.last,now)
  for(const {action,seat,received} of inputs){
    const p=s.people.find(t=>t.seat===seat)
    if(!p||!Number.isFinite(received)||received>now||now-received>800)continue
    const parsed=sample.safeParse(action)
    if(!parsed.success||parsed.data.seq<=p.seq)continue
    const a=parsed.data;p.seq=a.seq
    if(['lost','out'].includes(p.mode)&&a.op==='done'){p.saved=true;continue}
    if(!living(p)||received<p.stamp)continue
    p.stamp=received;p.sample={x:a.x,z:a.z,run:a.run,fire:a.fire};p.a=a.a
    processOp(s,p,a)
  }
  if(s.phase==='raid'){
    let remaining=Math.min(250,elapsed)
    while(remaining>0&&s.phase==='raid'){
      const dt=Math.min(remaining,25);tick(s,dt);remaining-=dt
    }
  }else s.grace=Math.max(0,s.grace-elapsed)
  if(s.phase==='return'&&(!s.grace||s.people.every(p=>p.saved)))
    return {scores:s.people.map(p=>p.kills*10+(p.mode==='out'?100+p.found:0))}
  return {}
}
function project(s,seat){
  const me=s.people.find(p=>p.seat===seat)
  const eyes=me&&['live','down'].includes(me.mode)?[me]:s.people.filter(living)
  const seen=e=>eyes.some(p=>Math.abs(p.x-e.x)<16&&Math.abs(p.z-e.z)<16&&distance(p,e)<16&&visible(p,e))
  const sound=me&&living(me)?s.enemies.find(e=>distance(me,e)<(me.kit.headset?10:6)&&!seen(e)):null
  return {online:[...s.online],phase:s.phase,time:s.time,left:Math.max(0,raidTime-s.time),grace:s.grace,
    people:s.people.map(p=>({...position(p),seat:p.seat,skin:p.kit.skin,mode:p.mode,hp:p.hp,max:p.max,a:p.a,tool:tool(p),helmet:p.kit.helmet,visor:p.kit.visor,headset:p.kit.headset,vest:p.kit.vest,pack:p.kit.pack,
      dash:p.dash,bleed:p.bleed,rescue:p.rescue,escape:p.escape,kills:p.kills,saved:p.saved})),
    me:me?{sound:sound?Math.round(Math.atan2(sound.x-me.x,me.z-sound.z)*4/Math.PI)+4:-1,kit:structuredClone(me.kit),food:Math.ceil(me.food),water:Math.ceil(me.water),ammo:me.ammo,charge:me.charge,refill:me.refill,seq:me.seq,stamina:clamp2(me.stamina),cd:me.cd,notice:me.notice,note:me.note,found:me.found}:null,
    crates:s.crates.filter(seen).map(b=>({...position(b),idx:b.idx,rev:b.rev,open:b.open,empty:!b.loot.length,progress:clamp2(b.progress),loot:me&&living(me)&&b.revealed>0&&reach(me,b)?b.loot.slice(0,b.revealed):null})),
    enemies:s.enemies.filter(seen).map(e=>({...position(e),idx:e.idx,hp:e.hp,max:e.max,kind:e.kind,a:e.a,wind:e.wind,alert:e.alert})),
    shots:s.shots.filter(seen).map(q=>({...position(q),kind:q.kind,seat:q.seat})),
    fx:s.fx.filter(seen).map(({x,z,id,kind})=>({x,z,id,kind})),
  }
}
export default {min:1,max:4,action,view,setup,project,reduce,frame}
