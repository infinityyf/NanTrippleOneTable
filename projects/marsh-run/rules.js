import { z } from 'zod'
import { ensure } from './runtime.js'
import { emptyKit, validKit, items,powers, fits, gear } from './kit.js'
import {region,near,distance,raidTime} from './world.js'
import {enemy,leaders} from './crews.js'
import {cacheGoods,spoils} from './economy.js'
import {advanceMotion,changed} from './motion.js'
import {patrol} from './patrol.js'

const int=z.int(), id=int.min(1).max(items.length-1), bag=z.array(id).max(16)
const kit=z.strictObject({skin:int.min(0).max(3),second:int,helmet:int,visor:int,headset:int,badge:int.min(0).max(53),tool:int.min(0).max(47),vest:z.boolean(),pack:z.boolean(),bag})
const aim=z.number().min(-3.15).max(3.15)
const sample=z.strictObject({
  type:z.literal('move'),seq:int.min(1).max(1e9),x:int.min(-1).max(1),z:int.min(-1).max(1),a:aim,
  run:z.boolean(),fire:z.boolean(),tap:z.boolean().optional(),op:z.enum(['','dash','refill','heal','cell','open','take','drop','revive','exit','swap','done','tune','gel']),
  target:int.min(0).max(900),index:int.min(0).max(32),rev:int.min(0).max(50000),
})
const place=int.min(0).max(5)
const action=z.union([z.strictObject({type:z.literal('select'),map:place}),z.strictObject({type:z.literal('join'),map:place.default(0),kit}),sample])
const pos={x:z.number(),z:z.number()},n=z.number()
const view=z.strictObject({
  map:place,defeated:z.array(int),online:z.array(int),phase:z.enum(['base','raid','return']),time:n,left:n,grace:n,
  people:z.array(z.strictObject({...pos,seat:int,skin:int,hp:n,max:n,a:n,tool:int,helmet:int,visor:int,headset:int,mode:z.string(),vest:z.boolean(),pack:z.boolean(),dash:n,bleed:n,rescue:n,escape:n,kills:int,saved:z.boolean()})),
  me:z.strictObject({sound:int,kit,cool:n,ammo:n,charge:n,refill:n,seq:int,motionMs:n.nullable(),dashX:n,dashZ:n,stamina:n,cd:n,notice:z.string(),note:int,found:int}).nullable(),
  enemies:z.array(z.strictObject({...pos,idx:int,kind:int,boss:int,crew:int,phase:int,guard:n,move:z.string(),rush:n,hp:n,max:n,a:n,alert:z.boolean(),wind:n})),
  shots:z.array(z.strictObject({...pos,kind:int,seat:int,id:int,dx:n,dz:n,age:n})),
  crates:z.array(z.strictObject({...pos,idx:int,tier:int,rev:int,open:z.boolean(),empty:z.boolean(),progress:n,loot:z.array(id).nullable()})),
  fx:z.array(z.strictObject({...pos,kind:z.string(),id:int,seat:int,age:n,a:n.optional(),tool:int.optional(),seq:int.optional(),target:int.optional(),value:n.optional()})),
})
const living=p=>p.mode==='live'
const clamp2=x=>Math.round(x*100)/100
const position=p=>({x:clamp2(p.x),z:clamp2(p.z)})
const blank=()=>({x:0,z:0,run:false,fire:false})
function notice(p,msg){p.notice=msg;p.note++}
function effect(s,p,kind,detail={}){
  s.fx.push({...position(p),id:++s.serial,kind,seat:p.seat||0,ttl:320,...detail})
  if(s.fx.length>48)s.fx.shift()
}
function crate(s,x,z,loot,open=false,tier=0,salvage=true){
  if(s.crates.length<(tier===3?750:740))s.crates.push({x,z,loot,tier,salvage,idx:s.crates.length,rev:0,open,revealed:open?loot.length:0,progress:open?1:0,by:0})
}
function setup({seats}){
  const {spawn}=region(0)
  const people=seats.map((seat,i)=>({
    seat,x:spawn[i][0],z:spawn[i][1],a:Math.PI,kit:emptyKit(0),mode:'base',hp:100,max:100,kills:0,
    ammo:45,spare:9,stamina:100,seq:0,sample:blank(),stamp:0,dash:0,cd:0,charge:9,refill:0,cool:0,backup:false,
    bleed:0,rescue:0,help:0,escape:0,notice:'',note:0,found:0,saved:false
  }))
  return {map:0,defeated:[],online:[],phase:'base',time:0,last:0,serial:0,grace:0,people,enemies:[],crates:[],fx:[],shots:[]}
}
function deploy(s){
  s.phase='raid'
  const map=region(s.map)
  for(const [i,[x,z]] of map.boxes.entries())crate(s,x,z,cacheGoods(map,i),false,i===map.sealed?2:map.risk(x,z)>=0?1:0)
  for(const [x,z,kind,crew=s.map] of map.guards)s.enemies.push(enemy(x,z,kind,crew,s.people.length,s.enemies.length))
  for(const b of map.bosses)s.enemies.push(enemy(b.x,b.z,2,b.crew,s.people.length,s.enemies.length,b.id))
  for(const p of s.people)p.mode='live'
}
function reduce(s,{seat,action:a}){
  const p=s.people.find(q=>q.seat===seat)
  ensure(p&&s.phase==='base'&&p.mode==='base','INVALID','本次行动已经锁定')
  if(a.type==='select'){
    ensure(p===s.people[0]&&s.people.every(q=>q.mode==='base'),'INVALID','仅领队可在准备前选择地图')
    const map=region(a.map)
    s.map=a.map
    for(const [i,q] of s.people.entries())[q.x,q.z]=map.spawn[i]
    return {}
  }
  ensure(a.type==='join'&&a.map===s.map&&validKit(a.kit),'INVALID','地图已更新，请确认目的地与配装')
  ensure(p===s.people[0]||s.people[0].mode==='ready','INVALID','请等领队确认目的地')
  p.kit=structuredClone(a.kit);p.mode='ready';p.hp=p.max=(p.kit.vest?135:100)+(p.kit.helmet===129?24:p.kit.helmet?12:0)+(p.kit.badge===48?15:p.kit.badge===53?30:0);p.charge=powers[p.kit.tool].max;p.spare=powers[p.kit.second].max
  if(s.people.every(q=>q.mode==='ready')){deploy(s);return {running:true}}
  return {}
}
function lose(s,p){
  p.mode='lost';p.hp=0;p.bleed=0;p.escape=0
  const loot=[...gear(p.kit),...p.kit.bag]
  if(loot.length)crate(s,p.x,p.z,loot,true,0,false)
  p.kit=emptyKit(p.kit.skin)
  effect(s,p,'lost')
}
function hurt(s,p,value,a=0){
  if(!living(p)||p.dash>0)return
  p.hp=Math.max(0,p.hp-value);p.escape=0
  effect(s,p,'ouch',{a,value})
  if(!p.hp){
    p.mode='down';p.trigger=null;p.bleed=24000;p.sample=blank();p.rescue=0;p.help=0
    notice(p,'等待队友救援')
  }
}
const tool=p=>p.backup?p.kit.second:p.kit.tool
function shoot(s,p,seq){
  const kind=tool(p),power=powers[kind]
  effect(s,p,'fire',{tool:kind,a:p.a,seq})
  for(const offset of power.spread){
    const a=p.a+offset
    s.shots.push({id:++s.serial,x:p.x,z:p.z,dx:Math.sin(a),dz:Math.cos(a),seat:p.seat,kind,ttl:480})
  }
  p.charge--;p.cool=power.delay
  if(!p.charge){
    if(p.ammo)p.refill=1100
    else notice(p,'弹药耗尽 · E 使用备用弹药盒')
  }
}
function processOp(s,p,a){
  const map=region(s.map),{reach,exits}=map
  const b=s.crates[a.target],k=p.kit,t=tool(p)
  const close=b&&reach(p,b)
  const use=id=>{const i=k.bag.indexOf(id);if(i<0){notice(p,'背包里没有'+items[id][0]);return false}k.bag.splice(i,1);return true}
  switch(a.op){
    case 'dash':
      if(!p.cd&&p.stamina>=22){
        p.dash=180;p.cd=k.badge===51?690:1100;p.stamina-=22
        p.dx=a.x||a.z?a.x:Math.sin(a.a);p.dz=a.x||a.z?a.z:Math.cos(a.a)
        effect(s,p,'dash',{a:Math.atan2(p.dx,p.dz)})
      }break
    case 'swap':
      if((!p.kit.tool&&!p.kit.second)||p.cool>0||p.backup===(a.target===2))break
      p.backup=!p.backup;[p.charge,p.spare]=[p.spare,p.charge];p.refill=0;p.cool=330;break
    case 'refill':if(!p.refill&&p.ammo&&p.charge<powers[t].max)p.refill=950;break
    case 'heal':
      if(p.hp>=p.max){notice(p,'生命已满');break}
      if(use(6)){p.hp=Math.min(p.max,p.hp+(k.badge===50?58:38));effect(s,p,'heal')}break
    case 'cell':
      if(use(7)){p.ammo+=30;if(!p.charge)p.refill=950;effect(s,p,'supply')}break
    case 'open':
      if(close&&!b.open){
        if(b.tier===2&&!s.online.includes(s.map)){notice(p,'先接通'+map.radio[2]);break}
        if(b.tier===2&&!b.by){
          for(const e of s.enemies)if(e.crew===s.map&&distance(e,b)<21){
            e.rally=6500;e.rx=b.x;e.rz=b.z;e.boost=2100
          }
          for(const q of s.people)notice(q,'物资库已开启 · 附近守卫正在赶来')
        }
        if(!b.by)effect(s,p,'search')
        b.by=p.seat
      }
      break
    case 'take':
      if(!close||a.index>=b.revealed||b.rev!==a.rev||!b.loot[a.index]){notice(p,'物品已变化');break}
      if(!fits(k,b.loot[a.index])){notice(p,'背包或负重已满');break}
      k.bag.push(...b.loot.splice(a.index,1));b.revealed--;b.rev++;if(b.salvage)p.found++;effect(s,p,'pickup');notice(p,'获得 '+items[k.bag.at(-1)][0]);break
    case 'drop':
      if(k.bag[a.index]===a.target&&s.crates.length<740){
        crate(s,p.x,p.z,k.bag.splice(a.index,1),true,0,false)
        effect(s,p,'drop')
      }
      break
    case 'revive': {
      const other=s.people.find(q=>q.seat===a.target&&q.mode==='down'&&reach(p,q))
      if(other){other.help=p.seat;notice(p,'留在附近施救')}
      break
    }
    case 'tune':{
      const i=s.map
      if(!s.online.includes(i)&&near(p,map.radio)<2.4){
        s.online.push(i);effect(s,p,'radio')
        for(const q of s.people)notice(q,map.radio[2]+' · 物资库已解锁')
      }
      break
    }
    case 'gel':
      if(p.stamina>=100)notice(p,'体力已满')
      else if(use(8)){p.stamina=Math.min(100,p.stamina+45);effect(s,p,'gel')}
      break
    case 'exit':
      if(exits.some(e=>near(p,e)<2.1))p.escape=3200
      else notice(p,'请先进入撤离区')
      break
  }
}
// Several direction edges can arrive in one frame. Split only movement at the
// host's receipt times; no extra world ticks and no client-provided duration.
function moveWithinTick(p,m,step,start,end,edges){
  if(!edges||edges.length<2||p.dash>0)return advanceMotion(p,m,end-start,step)
  for(const {until,before} of edges){
    if(until<=start)continue
    advanceMotion(p,before,Math.min(until,end)-start,step)
    if(until>=end)return
    start=until
  }
  advanceMotion(p,m,end-start,step)
}
function updatePlayer(s,p,dt,edges){
  const {step,reach,exits}=region(s.map)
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
  const dash=p.dash>0
  moveWithinTick(p,m,step,s.time-dt,s.time,edges)
  // Preserve the press even when its release arrives in the same host tick.
  if(p.trigger&&(p.trigger.until<s.time||dash||p.refill||!p.charge))p.trigger=null
  if((p.trigger||m.fire)&&!p.cool&&!p.refill&&!dash&&p.charge>0){
    if(p.trigger)p.a=p.trigger.a
    shoot(s,p,p.trigger?.seq||0)
    p.trigger=null
  }
  if(p.escape>0){
    if(!exits.some(e=>near(p,e)<2.1)){p.escape=0;notice(p,'离开撤离区');return}
    p.escape=Math.max(0,p.escape-dt)
    if(!p.escape){p.mode='out';effect(s,p,'escape')}
  }
}
function hitEnemy(s,e,value,seat,a=0){
  if(e.hp<=0)return
  const taken=Math.min(e.hp,e.guard?Math.ceil(value*.39):value)
  e.hp-=taken
  effect(s,e,e.hp?(e.guard?'guard':'hit'):'finish',{seat,a,value:taken,target:e.idx})
  if(e.hp>0)return
  if(seat)s.people.find(p=>p.seat===seat).kills++
  if(e.boss>=0){
    s.defeated.push(e.boss)
    for(const p of s.people)notice(p,leaders[e.boss].name+' 已倒下 · 搜索首领遗物')
  }
  crate(s,e.x,e.z,spoils(e),true,e.boss>=0?3:0)
}
const callbacks={hurt,hitEnemy,effect}
function tick(s,dt,changes){
  const map=region(s.map)
  s.time+=dt
  s.fx=s.fx.filter(f=>(f.ttl-=dt)>0)
  for(const p of s.people)updatePlayer(s,p,dt,changes?.get(p))
  for(const b of s.crates)if(!b.open&&b.by){
    if(!s.people.some(p=>p.seat===b.by&&living(p)&&map.reach(p,b))){b.by=0;continue}
    b.progress=Math.min(1,b.progress+dt/[445,640,910][b.tier])
    if(b.progress>=1&&b.revealed+1<b.loot.length){b.progress=0;b.revealed++;b.rev++;continue}
    if(b.progress>=1){b.revealed=b.loot.length;b.rev++;b.open=true;effect(s,b,'find')}
  }
  s.shots=s.shots.filter(q=>{
    q.ttl-=dt
    for(let i=0;i<Math.ceil(dt/10);i++){
      const l=(q.seat?.245:.12)*dt/10/Math.ceil(dt/10)
      q.x+=q.dx*l;q.z+=q.dz*l
      if(map.blocked(q.x,q.z,.03)){
        const kind=map.surface(q.x,q.z)
        effect(s,{x:q.x-q.dx*l,z:q.z-q.dz*l,seat:q.seat},kind,{a:Math.atan2(q.dx,q.dz)})
        return false
      }
      if(!q.seat){
        const p=s.people.find(p=>living(p)&&distance(p,q)<.54)
        if(p){hurt(s,p,q.kind===2?18:12,Math.atan2(q.dx,q.dz));return false}
        const other=s.enemies.find(t=>t.crew!==q.crew&&t.boss<0&&t.hp>0&&distance(t,q)<.53)
        if(other){hitEnemy(s,other,14,0,Math.atan2(q.dx,q.dz));return false}
        continue
      }
      const e=s.enemies.find(t=>t.hp>0&&distance(t,q)<(t.boss>=0?.94:t.kind===2?.84:.64))
      if(e){hitEnemy(s,e,powers[q.kind].hit,q.seat,Math.atan2(q.dx,q.dz));return false}
    }
    return q.ttl>0
  })
  s.enemies=s.enemies.filter(e=>e.hp>0)
  for(const e of s.enemies)if(e.hp>0&&s.people.some(p=>living(p)&&Math.abs(p.x-e.x)<21&&Math.abs(p.z-e.z)<21))patrol(s,e,dt,callbacks)
  if(!s.people.some(living)||s.time>=raidTime){
    for(const p of s.people)if(p.mode==='down'||living(p))lose(s,p)
    s.phase='return';s.grace=90000
  }
}
function frame(s,{now,inputs}){
  if(s.phase==='base')return {}
  const elapsed=s.last?Math.max(0,now-s.last):50
  const duration=Math.min(250,elapsed)
  let changes
  s.last=Math.max(s.last,now)
  for(const {action,seat,received} of inputs){
    const p=s.people.find(t=>t.seat===seat)
    if(!p||!Number.isFinite(received)||received>now||now-received>800)continue
    const parsed=sample.safeParse(action)
    if(!parsed.success||parsed.data.seq<=p.seq)continue
    const a=parsed.data;p.seq=a.seq
    if(['lost','out'].includes(p.mode)&&a.op==='done'){p.saved=true;continue}
    if(!living(p)||received<p.stamp)continue
    if((a.tap||a.fire&&!p.sample.fire)&&!p.trigger&&p.cool<=100&&!p.refill&&!p.dash&&p.charge)
      p.trigger={a:a.a,seq:a.seq,until:s.time+105}
    const expired=received-p.stamp>240
    if(changed(a,p.sample)||expired){
      changes??=new Map()
      const edges=changes.get(p)??[]
      const until=s.time+Math.max(0,duration-(now-received))
      edges.push({until,before:expired?blank():p.sample})
      changes.set(p,edges)
      p.motionAt=edges.length>1&&!p.dash?until:s.time
    }
    if(a.op==='dash')p.motionAt=s.time
    p.stamp=received;p.sample={x:a.x,z:a.z,run:a.run,fire:a.fire};p.a=a.a
    processOp(s,p,a)
  }
  if(s.phase==='raid'){
    let remaining=duration
    while(remaining>0&&s.phase==='raid'){
      const dt=Math.min(remaining,25);tick(s,dt,changes);remaining-=dt
    }
  }else s.grace=Math.max(0,s.grace-elapsed)
  if(s.phase==='return'&&(!s.grace||s.people.every(p=>p.saved)))
    return {scores:s.people.map(p=>p.kills*10+(p.mode==='out'?100+p.found:0))}
  return {}
}
function project(s,seat){
  const {visible}=region(s.map)
  const me=s.people.find(p=>p.seat===seat)
  const eyes=me&&['live','down'].includes(me.mode)?[me]:s.people.filter(living)
  const seen=e=>eyes.some(p=>Math.abs(p.x-e.x)<16&&Math.abs(p.z-e.z)<16&&distance(p,e)<16&&visible(p,e))
  const sound=me&&living(me)?s.enemies.find(e=>distance(me,e)<(me.kit.headset?10:6)&&!seen(e)):null
  return {map:s.map,defeated:[...s.defeated],online:[...s.online],phase:s.phase,time:s.time,left:Math.max(0,raidTime-s.time),grace:s.grace,
    people:s.people.map(p=>({...position(p),seat:p.seat,skin:p.kit.skin,mode:p.mode,hp:p.hp,max:p.max,a:p.a,tool:tool(p),helmet:p.kit.helmet,visor:p.kit.visor,headset:p.kit.headset,vest:p.kit.vest,pack:p.kit.pack,
      dash:p.dash,bleed:p.bleed,rescue:p.rescue,escape:p.escape,kills:p.kills,saved:p.saved})),
    me:me?{sound:sound?Math.round(Math.atan2(sound.x-me.x,me.z-sound.z)*4/Math.PI)+4:-1,kit:structuredClone(me.kit),cool:me.cool,ammo:me.ammo,charge:me.charge,refill:me.refill,seq:me.seq,motionMs:s.last-me.stamp>240?null:s.time-(me.motionAt??s.time),dashX:me.dx??0,dashZ:me.dz??0,stamina:clamp2(me.stamina),cd:me.cd,notice:me.notice,note:me.note,found:me.found}:null,
    crates:s.crates.filter(seen).map(b=>({...position(b),idx:b.idx,tier:b.tier,rev:b.rev,open:b.open,empty:!b.loot.length,progress:clamp2(b.progress),loot:me&&living(me)&&b.revealed>0&&region(s.map).reach(me,b)?b.loot.slice(0,b.revealed):null})),
    enemies:s.enemies.filter(seen).map(e=>({...position(e),idx:e.idx,hp:e.hp,max:e.max,kind:e.kind,boss:e.boss,crew:e.crew,phase:e.phase,move:e.move,guard:e.guard,rush:e.rush,a:e.a,wind:e.wind,alert:e.alert})),
    shots:s.shots.filter(seen).map(q=>({...position(q),kind:q.kind,seat:q.seat,id:q.id||0,dx:q.dx,dz:q.dz,age:(q.seat?480:740)-q.ttl})),
    fx:s.fx.filter(seen).map(({ttl,seq,...f})=>seq&&f.seat===seat?{...f,age:320-ttl,seq}:{...f,age:320-ttl}),
  }
}
export default {min:1,max:4,action,view,setup,project,reduce,frame}
