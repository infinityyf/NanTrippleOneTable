import { contest, permits, ROUNDS, results, slotX, nextStage, digDuration, digTime, tidal, waterY } from './arena.js'
import { BOT_TICK, decide } from './bot.js'
import { z } from 'zod'
import { randomInt } from 'node:crypto'
import { ensure } from './runtime.js'
import { PIVOT, HEIGHT, OUT_RATE, reelRate, ropeEnd, REST, SELECT_MAX, WAVES, pack, refill, oreList, nextGoal, precious, canPass, looks, goods, minerals, field, moving, point, sweep, speed, total } from './mine.js'

const number = z.number(), int = z.int(), bool = z.boolean()
const pick = z.int().min(1).max(SELECT_MAX)
const mineral=z.enum(Object.keys(minerals))
const item = z.strictObject({id:int,t:mineral,x:int,y:int,dir:int})
const look = z.int().min(0).max(looks.length-1)
const product = z.enum(Object.keys(goods))
const mode=z.enum(['coop','ffa','duo','trio'])
const action = z.discriminatedUnion('type',[
  z.strictObject({type:z.literal('mode'),mode,stage:pick}),
  z.strictObject({ type:z.literal('select'), stage:pick }),
  z.strictObject({type:z.literal('dress'),stage:int,look}),
  z.strictObject({ type:z.literal('start'), stage:pick }),
  z.strictObject({type:z.literal('drop'),stage:int,shot:int,sight:z.int().min(0).max(90000).optional()}),
  z.strictObject({type:z.literal('blast'),stage:int,shot:int}),
  ...['leave','ready','finish'].map(type=>z.strictObject({type:z.literal(type),stage:int})),
  z.strictObject({type:z.literal('buy'),stage:int,key:product})
])
const miner = z.strictObject({
  seat:int, bot:z.literal(true).optional(), look, x:number, phase:number, angle:number, len:number, hook:z.enum(['aim','out','in']),
  load:item.nullable(), shot:int, cash:int, earned:int, stageEarned:int, bombs:int, boosts:z.array(product), ready:bool
})
const view = z.strictObject({
  mode,round:int,wave:int, highLeft:int, stage:int, status:z.enum(['map','count','dig','shop','done']), left:int,
  crew:z.array(miner), ore:z.string().max(512), target:int, stars:int, cleared:int,
  offers:z.array(z.strictObject({key:product,price:int})),
  effects:z.array(z.strictObject({
    id:int,x:number,y:number,age:int,text:z.string(),type:z.string(),
    toss:z.strictObject({seat:int,shot:int,item:mineral}).optional(),after:int.optional()
  }))
})
// Private RNG state is serialized so that retries, restoration and worker replacement agree.
function roll(s) {
  s.rng=(Math.imul(s.rng,1664525)+1013904223)>>>0
  return s.rng/4294967296
}
function event(s,type,x,y,text='') {
  const effect={id:++s.sequence,type,x,y,text,age:0}
  s.effects.push(effect)
  if(s.effects.length>20) s.effects.shift()
  return effect
}
function enter(s,stage) {
  s.stage=stage
  if(contest(s))s.round++
  s.objects=field(stage,s.crew.length)
  s.status='count'
  s.left=3000
  s.offers=[]
  s.effects=[]
  s.stars=0
  s.wave=0
  s.aimLeft={}
  s.removed=0
  s.highLeft=s.objects.filter(o=>precious(o.t)).length
  s.target=contest(s)?0:nextGoal(s,stage)
  for (const [i,p] of s.crew.entries()) {
    p.stageEarned=0
    const slot=contest(s)?(i+s.round-1)%s.crew.length:i
    p.x=slotX(s.crew.length,slot)
    p.phase=(slot-(s.crew.length-1)/2)*.47
    p.angle=sweep(p.phase)
    p.len=REST
    p.hook='aim'
    p.load=null
    p.ready=false
  }
}
function closeShift(s) {
  const vs=contest(s)
  const pass=vs?s.round<ROUNDS:canPass(s)
  s.status=pass?'shop':'done'
  s.left=pass?(vs?15000:25000):0
  if(vs||pass)s.cleared++
  if(pass) {
    s.offers=Object.entries(goods).map(([key,[,,base]])=>({
      key,price:Math.round(base*(.55+roll(s)*.9))
    }))
  }
  for(const p of s.crew) {
    p.ready=false
    p.boosts=[]
    p.hook='aim'
    p.load=null
    p.len=REST
  }
}
function collect(s,p) {
  const t=p.load.t
  if(s.highLeft>0 && precious(t))s.highLeft--
  let value=minerals[t][1], msg=''
  if ((t==='r'||t==='R') && p.boosts.includes('book')) value*=3
  if ((t==='d'||t==='M') && p.boosts.includes('oil')) value*=1.5
  if (t==='s' && contest(s)) value+=160
  else if (t==='s' && ++s.stars===3) { value+=480; msg='集齐星灯 ' }
  if (t==='b') {
    const draw=roll(s)
    if(draw<.15 && p.bombs<9) { p.bombs++; msg='雷管 +1' }
    else if(draw<.32 && !p.boosts.includes('power')) { p.boosts.push('power'); msg='大力！' }
    else value=p.boosts.includes('luck')?700:Math.floor(30+roll(s)*570)
  }
  p.cash+=value
  p.earned+=value
  p.stageEarned+=value
  event(s,'pay',p.x,PIVOT+70,msg+(value?'+$'+value:''))
}
function boom(s,x,y,radius,toss) {
  // Remove ignited barrels before expanding the next ring. Held items belong to their owners.
  const queue=[[x,y,radius]],first=s.sequence+1
  for(const [cx,cy,r] of queue) {
    const effect=event(s,'boom',cx,cy)
    // Manual TNT has a throw animation. Link secondary barrels to the same
    // impact without delaying the actual blast or advancing extra physics.
    if(toss){
      if(effect.id===first)effect.toss=toss
      else effect.after=first
    }
    s.objects=s.objects.filter(o=>{
      const ox=moving(o,digTime(s))
      if(Math.hypot(ox-cx,o.y-cy)>r+minerals[o.t][0]) return true
      if(o.t==='x') queue.push([ox,o.y,125])
      return false
    })
  }
}
function restock(s,before) {
  if(s.wave>=WAVES)return
  const batch=pack(s.stage).length*s.crew.length
  s.removed+=before-s.objects.length
  while(s.wave<WAVES && s.removed>=batch) {
    s.removed-=batch
    s.wave++
    refill(s)
    // Only count ore that has appeared. Once earned, the clear survives later waves.
    if(s.highLeft>0)s.highLeft+=s.crew.length*[...pack(s.stage)].filter(precious).length
  }
}
function step(s,ms) {
  const contacts=[]
  const water=tidal(s)?waterY(s.round,digTime(s)):Infinity
  for(const p of s.crew) {
    if(p.hook==='aim') {
      p.phase+=ms*.001*speed(s.stage)
      p.angle=sweep(p.phase)
    } else if(p.hook==='out') {
      const dx=Math.sin(p.angle),dy=Math.cos(p.angle)
      const end=Math.min(ropeEnd(p.x,dx,dy,s.crew.length),(water-PIVOT)/dy)
      const old=p.len
      p.len=Math.min(end,p.len+ms*OUT_RATE)
      // Discard rows outside the swept segment before evaluating moving
      // targets and exact contact distances. The hook always flies down.
      const top=old*dy, bottom=p.len*dy
      for(const o of s.objects) {
        const y=o.y-PIVOT, r=minerals[o.t][0]+7
        if(o.y>=water || y+r<top || y-r>bottom)continue
        const x=moving(o,digTime(s))-p.x
        const along=x*dx+y*dy, cross=x*dy-y*dx
        if(Math.abs(cross)>r) continue
        const delta=Math.sqrt(r*r-cross*cross)
        if(along+delta<old||along-delta>p.len) continue
        // All advancing hooks move at the same speed. Distance within this
        // slice is proportional to the time of contact, even on a wall hit.
        const travel=Math.max(0,along-delta-old)
        contacts.push({p,o,len:old+travel,arrival:Math.round(travel*1e6)})
      }
      if(p.len>=end){
        p.hook='in'
        if(water<HEIGHT && p.len*dy>=water-PIVOT-.001)event(s,'splash',...point(p))
      }
    } else {
      p.len=Math.max(REST,p.len-reelRate(p.load,p.boosts)*ms)
      if(p.len<=REST) {
        if(p.load) collect(s,p)
        p.load=null
        p.hook='aim'
        s.aimLeft[p.seat]=s.left
      }
    }
  }
  if(!contacts.length)return
  // Order by contact, independent of the input array and cosmetic effects.
  // A losing hook may still encounter another item in this same slice.
  const n=s.crew.length,turn=s.tieStart
  const priority=p=>(s.crew.indexOf(p)+n-turn)%n
  contacts.sort((a,b)=>a.arrival-b.arrival||a.o.id-b.o.id||priority(a.p)-priority(b.p))
  const before=s.objects.length
  const hit=new Set()
  for(const [index,{p,o,len,arrival}] of contacts.entries()) {
    const i=s.objects.indexOf(o)
    if(hit.has(p)||i<0) continue
    const next=contacts[index+1]
    if(next?.o===o && next.arrival===arrival && !hit.has(next.p))
      s.tieStart=(s.crew.indexOf(p)+1)%n
    hit.add(p)
    s.objects.splice(i,1)
    p.len=len
    p.hook='in'
    if(o.t==='x') boom(s,o.x,o.y,125)
    else { p.load=o; event(s,'hit',...point(p)) }
  }
  restock(s,before)
}
function publicBoard({clock,rng,sequence,tieStart,removed,objects,aimLeft,...v}) { return v }
function project(s) { return {...publicBoard(s),ore:oreList(s.objects)} }
function think(s) {
  const visible=publicBoard(s)
  for(const p of visible.crew) {
    if(!p.bot)continue
    const move=decide(visible,p.seat,s.objects)
    if(move)apply(s,p,action.parse(move),null)
  }
}
function advance(s,duration) {
  const bots=s.crew.some(p=>p.bot)
  while(duration>0 && s.status!=='done') {
    // Only active flights need substeps. During idle swings integrate to
    // the next input or clock boundary without running collision slices.
    const flight=s.status==='dig' && s.crew.some(p=>p.hook!=='aim')
    const interactive=bots && (s.status==='dig'||s.status==='shop')
    const ms=Math.min(duration,s.left,flight?10:Infinity,interactive?(s.left%BOT_TICK||BOT_TICK):Infinity)
    duration-=ms
    s.left-=ms
    for(const e of s.effects) e.age+=ms
    s.effects=s.effects.filter(e=>e.age<950)
    if(s.status==='dig'){
      step(s,ms)
      if(contest(s) && !s.objects.length && !s.crew.some(p=>p.load))s.left=0
    }
    if(s.left>0) {
      if(interactive && s.left%BOT_TICK===0)think(s)
      continue
    }
    if(s.status==='count') { s.status='dig'; s.left=digDuration(s) }
    else if(s.status==='dig') closeShift(s)
    else if(s.status==='shop') enter(s,nextStage(s))
  }
}
function apply(s,p,a,hostSeat) {
  if (a.stage!==s.stage) return
  if (s.status==='shop') {
    if(a.type==='finish' && !contest(s) && p.seat===hostSeat) {s.status='done'; s.left=0;return}
    if(p.ready) return
    if(a.type==='dress') {p.look=a.look;return}
    if(a.type==='buy') {
      const offer=s.offers.find(o=>o.key===a.key)
      if(!offer || p.cash<offer.price || p.boosts.includes(a.key)) return
      if(a.key==='bomb') {
        if(p.bombs>=9) return
        p.bombs++
      } else p.boosts.push(a.key)
      p.cash-=offer.price
    }
    if(a.type==='ready') {
      p.ready=true
      if(s.crew.every(c=>c.ready)) enter(s,nextStage(s))
    }
    return
  }
  if(s.status!=='dig' || p.ready) return
  if(a.type==='leave') {
    if(contest(s) || p.seat!==hostSeat || !canPass(s))return
    // An explicit early finish must not discard a teammate's secured haul.
    for(const miner of s.crew)if(miner.load)collect(s,miner)
    closeShift(s)
    return
  }
  if(a.shot!==p.shot) return
  if(a.type==='drop' && p.hook==='aim') {
    // Reconstruct the indicated point of this swing only. Never backdate
    // movement, item contact, bomb effects or competition with another seat.
    if(a.sight!==undefined){
      const start=s.aimLeft[p.seat]??digDuration(s)
      const age=Math.max(0,Math.min(350,start-s.left,a.sight-s.left))
      p.phase-=age*.001*speed(s.stage)
      p.angle=sweep(p.phase)
    }
    p.hook='out'
    p.shot++
    event(s,'fire',p.x,PIVOT)
  }
  if(a.type==='blast' && p.load && p.bombs>0) {
    const toss={seat:p.seat,shot:p.shot,item:p.load.t}
    p.bombs--
    p.load=null
    const before=s.objects.length
    boom(s,...point(p),70,toss)
    restock(s,before)
  }
}
export default {
  min:1,max:6,action,view,
  bot(v,seat) { return decide(v,seat) },
  setup({seats,bots=[]}) {
    const n=seats.length
    const crew=seats.map((seat,i)=>({
      seat,...(bots.includes(seat)?{bot:true}:{}),look:i,x:slotX(n,i),hook:'aim',phase:0,angle:0,len:REST,load:null,shot:0,
      cash:0,earned:0,stageEarned:0,bombs:1,boosts:[],ready:false
    }))
    return {mode:'coop',round:0,status:'map',stage:1,wave:0,highLeft:0,removed:0,crew,objects:[],effects:[],left:0,cleared:0,stars:0,
      target:0,offers:[],clock:null,tieStart:0,sequence:0,rng:randomInt(2**32)}
  },
  project,
  reduce(s,{seat,hostSeat,action:a}) {
    ensure(s.status==='map','LOCKED','已经开采')
    const player=s.crew.find(p=>p.seat===seat)
    ensure(!player?.bot,'INVALID','机器人由矿场控制')
    if(a.type==='dress'){
      ensure(player && a.stage===s.stage,'INVALID','请在当前矿场选择自己的外观')
      player.look=a.look
      return {}
    }
    ensure(seat===hostSeat && player,'HOST_ONLY','请入座房主选关')
    if(a.type==='mode'){
      ensure(a.stage===s.stage && permits(a.mode,s.crew.length),'INVALID','请确认当前人数与玩法')
      s.mode=a.mode
      return {}
    }
    if(a.type==='select') { s.stage=a.stage; return {} }
    ensure(a.type==='start' && a.stage===s.stage,'INVALID','请确认关卡后再出发')
    ensure(permits(s.mode,s.crew.length),'INVALID','当前人数不适合该玩法')
    enter(s,a.stage)
    return {running:true}
  },
  frame(s,{now,inputs,hostSeat}) {
    if(s.status==='map') return {}
    if(s.clock===null) s.clock=now
    if(now<s.clock) return {}
    const ordered=inputs.filter(x=>Number.isSafeInteger(x?.received)&&x.received<=now&&now-x.received<=700)
      .sort((a,b)=>a.received-b.received)
    for(const {seat,received,action:data} of ordered) {
      const p=s.crew.find(p=>p.seat===seat)
      if(!p || p.bot || received<s.clock) continue
      const parsed=action.safeParse(data)
      if(!parsed.success) continue
      advance(s,received-s.clock)
      s.clock=received
      apply(s,p,parsed.data,hostSeat)
    }
    advance(s,now-s.clock)
    s.clock=now
    return s.status==='done'?{scores:results(s)}:{}
  }
}
