import test from 'node:test'
import assert from 'node:assert/strict'
import { canPass, colors, field, fieldWidth, goal, minerals, pack, PIVOT, refill, SELECT_MAX, STAGE_MS, total, WAVES } from './mine.js'
import { fieldReader, oreList, REST, speed, sweep } from './mine.js'
import { createThrows, throwingHand, projectile, WINDUP } from './toss.js'
import { fieldLayout } from './scene.js'
import { createResponse } from './response.js'
import driver from './rules.js'
import {tidal,warning,waterY} from './arena.js'
import { run } from './runtime.js'
import { simulate } from './scripts/balance.mjs'

function tick(s,ms=0,inputs=[],hostSeat=s.crew[0].seat){
  return driver.frame(s,{now:(s.clock??0)+ms,inputs,hostSeat})
}
function send(s,type,extra={},seat=s.crew[0].seat,hostSeat=s.crew[0].seat){
  return tick(s,0,[{seat,action:{stage:s.stage,type,...extra},received:s.clock}],hostSeat)
}
function setup(seats=[1],stage=1){
  const s=driver.setup({seats})
  for(const type of ['select','start'])driver.reduce(s,{seat:seats[0],hostSeat:seats[0],action:{type,stage}})
  tick(s);tick(s,3000)
  return s
}
function ore(t,x=560,y=320,id=0){return {t,x,y,id,dir:0}}
function deposit(s,t) {
  Object.assign(s.crew[0],{hook:'in',load:ore(t),len:44})
  tick(s,15)
}
function shop(seats=[1],n=1) {
  const s=setup(seats,n)
  s.crew[0].cash=s.crew[0].earned=12000
  tick(s,STAGE_MS)
  return s
}
test('setup, preflight, active host transfer, wrong seat, unknown input',()=>{
  const seats=[2,4,5],state=driver.setup({seats})
  const execute=(seat,hostSeat,action)=>run(driver,{op:'act',seat,hostSeat,action,seats,state})
  assert.deepEqual(tick(state,500),{})
  assert.equal(state.clock,null)
  const action={type:'select',stage:19}
  for(const [seat,host] of [[2,null],[2,4],[null,null],[3,3]]) {
    assert.equal(execute(seat,host,action).error.code,'HOST_ONLY')
  }
  for(const bad of [{...action,stage:10000},{...action,stage:0},{...action,hostSeat:2},{...action,stage:1.2}]){
    assert.equal(execute(2,2,bad).error.code,'INVALID')
  }
  assert.equal(execute(4,4,action).state.stage,19)
  assert.equal(execute(2,2,{type:'start',stage:19}).error.code,'INVALID')
  assert.deepEqual(execute(2,2,{type:'start',stage:1}).out,{running:true})
})
test('cosmetics are seat-owned, shared and carried through the shop without touching play',()=>{
  const seats=[1,2,3,4,5,6]
  const state=driver.setup({seats})
  assert.deepEqual(state.crew.map(p=>p.look),[0,1,2,3,4,5])
  const dress=(seat,extra={})=>run(driver,{op:'act',seats,state,seat,hostSeat:1,action:{type:'dress',stage:1,look:2,...extra}})
  for(const extra of [{look:-1},{look:6},{seat:1},{stage:2},{look:1.5}])assert(dress(6,extra).error)
  assert(dress(null).error)
  const r=dress(6)
  for(const v of r.views)assert.deepEqual(v.crew.map(p=>p.look),[0,1,2,3,4,2])
  const chosen=r.state
  const control=structuredClone(state)
  for(const s of [control,chosen]){
    driver.reduce(s,{seat:1,hostSeat:1,action:{type:'start',stage:1}})
    tick(s);tick(s,3000)
    send(s,'dress',{look:4},6)
    send(s,'drop',{shot:0},6)
    tick(s,5000)
  }
  assert.equal(chosen.crew[5].look,2)
  control.crew[5].look=2
  assert.deepEqual(chosen,control)
  chosen.crew[0].cash=chosen.target
  send(chosen,'leave')
  send(chosen,'dress',{look:4},6)
  send(chosen,'ready',{},6)
  send(chosen,'dress',{look:5},6)
  tick(chosen,28000)
  assert.equal(chosen.crew[5].look,4)
})
test('all 59,994 selectable configurations have bounded, distinct items and enough guaranteed value',()=>{
  for(let n=1;n<=SELECT_MAX;n++)for(let count=1;count<=driver.max;count++){
    const items=field(n,count)
    assert.equal(new Set(items.map(o=>o.id)).size,items.length)
    assert.equal(items.filter(o=>o.t==='s').length,n===1?0:3)
    let worth=0
    for (const {x,y,t,dir} of items){
      const [r,value]=minerals[t]
      assert(x>=r+19*Math.abs(dir)&&x<=fieldWidth(count)-r-19*Math.abs(dir)&&y>=PIVOT+43+r&&y+r<=680)
      worth+=value
    }
    const reserve=[...pack(n)].reduce((sum,t)=>sum+minerals[t][1],0)*WAVES*count
    assert(worth+reserve>=goal(n,count)*1.5)
  }
})
test('wider multiplayer fields and finite reserves keep the per-miner quota fair',()=>{
  assert.equal(driver.max,6)
  assert.equal(new Set(colors).size,driver.max)
  for(let stage=1;stage<=SELECT_MAX;stage++){
    const five=field(stage,5),six=field(stage,6)
    assert.equal(six.length,five.length+5)
    assert.equal(six.filter(o=>o.t==='x').length,five.filter(o=>o.t==='x').length)
    assert(Math.abs(goal(stage,6)/6-goal(stage,5)/5)<2)
    assert(six.length<=61)
  }
  for(let n=1;n<=6;n++){
    const seats=Array.from({length:n},(_,i)=>i+1)
    for(const stage of [1,3,6,9,65,699,9999,10000]) {
      const s=setup(seats,stage),initial=s.objects.length
      if(n>=4)assert(s.crew[1].x-s.crew[0].x>260)
      const batch=pack(stage).length*n
      const cells=(fieldWidth(n)-40)/90*5
      const ids=new Set(s.objects.map(o=>o.id))
      for(s.wave=1;s.wave<=WAVES;s.wave++){
        const removed=s.objects.splice(0,batch)
        s.crew.forEach((p,i)=>p.load=removed[i])
        const copy=structuredClone(s)
        refill(s);refill(copy)
        assert.deepEqual(s.objects,copy.objects)
        assert.equal(s.objects.length,initial)
        const occupied=[...s.objects,...s.crew.map(p=>p.load)]
        assert.equal(new Set(occupied.map(o=>o.id%cells)).size,occupied.length)
        for(const o of s.objects)ids.add(o.id)
        assert.equal(ids.size,initial+batch*s.wave)
      }
    }
  }
})
test('only the current host can finish immediately, secured items are credited once',()=>{
  const s=setup([1,2,3,4,5,6])
  assert.equal(s.left,90000)
  send(s,'leave')
  assert.equal(s.status,'dig')
  s.crew[0].cash=s.crew[0].earned=s.target
  tick(s,3000)
  assert.equal(s.status,'dig')
  send(s,'leave',{},1,6)
  assert.equal(s.status,'dig')
  Object.assign(s.crew[2],{hook:'in',load:ore('G'),len:155})
  send(s,'leave',{},6,6)
  send(s,'leave',{},6,6)
  assert.equal(s.status,'shop')
  assert.equal(s.cleared,1)
  assert.equal(s.crew[2].cash,250)
  assert.equal(s.crew[2].earned,250)
  assert.equal(s.crew[2].load,null)
})
test('target alone never shortens the shift, depleted high-value ore is a second clear condition',()=>{
  const s=setup()
  s.crew[0].cash=s.target
  tick(s,STAGE_MS-1)
  assert.equal(s.status,'dig')
  tick(s,1)
  assert.equal(s.status,'shop')
  const t=setup()
  t.highLeft=1
  t.wave=WAVES
  t.objects=[]
  assert(!canPass(t))
  deposit(t,'O')
  assert(total(t)<t.target && canPass(t))
  assert.equal(t.status,'dig')
  send(t,'leave')
  assert.equal(t.status,'shop')
})
test('collecting the current field can beat the cash target and a later refill keeps the clear',()=>{
  const s=setup([1],4), p=s.crew[0]
  const reel=t=>{
    const o=s.objects.find(item=>item.t===t)
    const angle=Math.atan2(o.x-p.x,o.y-PIVOT)
    const len=Math.hypot(o.x-p.x,o.y-PIVOT)-minerals[t][0]-7-1
    Object.assign(p,{angle,len})
    send(s,'drop',{shot:p.shot})
    tick(s,10)
    assert.equal(p.load?.id,o.id)
    tick(s,5000)
  }
  assert.equal(s.highLeft,3)
  reel('O');reel('O')
  assert(!canPass(s))
  reel('O')
  assert.equal(s.wave,0)
  assert.equal(total(s),1500)
  assert(total(s)<s.target && canPass(s))
  reel('g')
  assert.equal(s.wave,1)
  reel('d')
  assert(total(s)<s.target && canPass(s))
  send(s,'leave')
  assert.equal(s.status,'shop')
})
test('server introduces reserves once per cleared batch, blasts cannot grant a collection clear',()=>{
  const s=setup()
  const initial=s.objects.length
  for(let i=0;i<4;i++){
    const o=s.objects.find(o=>o.t==='g'||o.t==='G')
    o.x=560;o.y=200
    s.crew[0].angle=0
    send(s,'drop',{shot:i})
    tick(s,1500)
  }
  assert.equal(s.wave,1)
  assert.equal(s.objects.length,initial)
  assert.equal(s.objects.filter(o=>o.id>=60).length,4)
  assert.equal(s.highLeft,4)
  const t=setup()
  t.wave=WAVES;t.highLeft=1
  t.objects=[ore('x'),ore('O',600,320,1)]
  send(t,'drop',{shot:0})
  tick(t,1600)
  assert.equal(t.objects.length,0)
  assert(!canPass(t))
})
test('all six hooks arriving at once rotate priority and never duplicate a payout',()=>{
  const s=setup([1,2,3,4,5,6])
  for(let round=0;round<6;round++){
    s.objects=[ore('G')]
    for(const p of s.crew){
      p.angle=Math.atan2(560-p.x,320-PIVOT)
      p.len=Math.hypot(560-p.x,320-PIVOT)-minerals.G[0]-7-2
    }
    const inputs=s.crew.map(p=>({seat:p.seat,received:s.clock,action:{type:'drop',shot:p.shot,stage:1}}))
    tick(s,10,round%2?inputs:inputs.reverse())
    assert.deepEqual(s.crew.filter(p=>p.load).map(p=>p.seat),[round+1])
    tick(s,5500)
    assert.equal(total(s),(round+1)*250)
  }
  assert.deepEqual(s.crew.map(p=>p.earned),Array(6).fill(250))
})
test('an autonomous crew can clear all ten introductory and recurring categories, plus late maps',()=>{
  for(let count=1;count<=driver.max;count++)for(const stage of [1,2,3,4,5,6,7,8,9,10,37,99,276,9999,10000]){
    const r=simulate(stage,count)
    assert(r.amount>=r.target,JSON.stringify(r))
  }
})
test('left and right rays hit a symmetric deposit and take the same time to haul it',()=>{
  for(const side of [-1,1]){
    const s=setup()
    s.objects=[ore('O',560+side*220,PIVOT+220)]
    s.crew[0].angle=side*Math.PI/4
    send(s,'drop',{shot:0})
    tick(s,400)
    assert.equal(s.crew[0].load?.t,'O')
    assert.equal(total(s),0)
    tick(s,3000)
    assert.equal(total(s),500)
    assert.equal(s.crew[0].hook,'aim')
  }
})
test('nearest object wins, rejected inputs cannot move hook, spoof time, replay a drop or spend a bomb',()=>{
  const s=setup()
  s.objects=[ore('d',560,450,2),ore('G')]
  const action={type:'drop',shot:0,stage:1}
  const good={seat:1,received:s.clock,action}
  tick(s,0,[null,{...good,seat:7},{...good,received:0},{...good,received:90000},
    {...good,action:{...action,angle:0}},{...good,action:{...action,stage:2}}])
  assert.equal(s.crew[0].shot,0)
  tick(s,250,[good,good])
  assert.equal(s.crew[0].load.t,'G')
  send(s,'blast',{shot:0})
  assert.equal(s.crew[0].bombs,1)
  send(s,'blast',{shot:1})
  tick(s,2000)
  send(s,'drop',{shot:0})
  assert.equal(s.crew[0].shot,1)
  assert.equal(s.crew[0].bombs,0)
  assert.equal(total(s),0)
  assert.equal(s.objects[0].t,'d')
})
test('two nonconsecutive seats race for one item, restart without any private stream state',()=>{
  const s=setup([2,5])
  s.objects=[ore('d')]
  for(const p of s.crew)p.angle=Math.atan2(560-p.x,320-PIVOT)
  tick(s,100,s.crew.map(p=>({received:s.clock,seat:p.seat,action:{type:'drop',stage:1,shot:0}})))
  const copy=JSON.parse(JSON.stringify(s))
  tick(s,3500);tick(copy,3500)
  assert.deepEqual(s,copy)
  assert.equal(total(s),600)
  assert.equal(s.objects.length,0)
  assert.deepEqual(tick(s,STAGE_MS).scores.sort((a,b)=>a-b),[0,600])
})
test('larger mine maps the rope, ore centres and effects together without rescaling any mineral',()=>{
  for(const stretch of [.8,1,1.5,2.8,4.2])for(const width of [1120,1300,1480,1660]){
    const {size,pivot,screenY,depth,room}=fieldLayout(stretch,width,30)
    assert.equal(size,Math.min(width>1120?1.65:1.35,Math.sqrt(stretch)))
    assert(pivot<PIVOT*stretch && depth>stretch && 168*room<=pivot-30+.0001)
    assert.equal(screenY(PIVOT),pivot)
    assert(Math.abs(screenY(680)-680*stretch)<1e-8)
    const angle=.31,len=289
    assert(Math.abs(screenY(PIVOT+Math.cos(angle)*len)-(pivot+Math.cos(angle)*len*depth))<1e-8)
  }
})
test('six throws in a batch have independent origins, hand poses, arcs and confirmed impacts',()=>{
  const s=setup([1,2,3,4,5,6]),fx=createThrows(),layout=fieldLayout()
  s.objects=[]
  for(const p of s.crew)Object.assign(p,{load:ore('R'),hook:'in',angle:p.seat%2?.25:-.25,len:375,shot:2})
  const press=fx.start(s.crew[0],0)
  assert(!fx.start(s.crew[0],1))
  const inputs=s.crew.map(p=>({seat:p.seat,received:s.clock,action:{stage:1,shot:2,type:'blast'}}))
  tick(s,50,[...inputs,...inputs])
  assert(s.crew.every(p=>!p.load && p.bombs===0 && p.cash===0))
  const events=driver.view.parse(driver.project(s)).effects
  assert.equal(events.length,6)
  for(const e of events)fx.confirm(e,s.crew,80)
  assert(!fx.waiting() && !fx.cancel(press))
  let sounds=0
  const hit=()=>sounds++
  const live=fx.frame(110,hit)
  assert.equal(live.length,6)
  for(const t of live){
    assert.equal(t.side,t.seat%2?1:-1)
    assert.equal(t.item,'R')
    assert(throwingHand(t,t.at+90).y<-55)
    const release=t.at+WINDUP
    const a=projectile(t,release,.7,layout)
    const b=projectile(t,release+t.flight*.5,.7,layout)
    const c=projectile(t,t.impact,.7,layout)
    assert(b.y<(a.y+c.y)*.5)
    assert(Math.abs(c.x-t.x)<1e-7 && Math.abs(c.y-layout.screenY(t.y))<1e-7)
  }
  assert.equal(sounds,0)
  fx.frame(590,hit);fx.frame(610,hit)
  assert.equal(sounds,6)
  assert.equal(fx.frame(1200,hit).length,0)
})
test('rejected, unconfirmed and stale TNT cannot invent a blast and chain effects share one impact',()=>{
  const s=setup(),p=s.crew[0],fx=createThrows()
  Object.assign(p,{load:ore('G'),hook:'in',len:169})
  s.objects=[ore('x',560,320),ore('x',670,320,1)]
  const press=fx.start(p,0)
  fx.frame(800,()=>assert.fail('unconfirmed impact'))
  assert(fx.cancel(press))
  const next=fx.start(p,900)
  assert(!fx.cancel(press) && fx.waiting()===next)
  fx.reconcile(p,2000)
  assert(!fx.waiting())
  send(s,'blast',{shot:2})
  assert.equal(s.effects.length,0)
  send(s,'blast',{shot:0})
  const [root,...chain]=s.effects
  assert.equal(chain.length,2)
  assert(chain.every(e=>e.after===root.id && !e.toss))
  for(const e of s.effects)fx.confirm(e,s.crew,2100)
  assert.equal(fx.frame(2200,assert.fail)[0].chain.length,2)
  fx.reset()
  assert.equal(fx.frame(2600,assert.fail).length,0)
})
test('blasting creates a chain reaction but leaves distant ones intact',()=>{
  const s=setup()
  s.objects=[ore('x'),ore('x',690,320,1),ore('d',810,320,2),ore('O',250,320,3)]
  send(s,'drop',{shot:0})
  tick(s,400)
  assert.deepEqual(s.objects.map(o=>o.t),['O'])
  assert.equal(s.effects.filter(e=>e.type==='boom').length,2)
})
test('individual wallet, purchase cap, next-round boosts, manual finish and host transfer',()=>{
  const s=shop([2,4],9999)
  const amount=total(s)
  assert.equal(s.status,'shop')
  send(s,'buy',{key:'bomb'},4)
  assert.equal(s.crew[1].bombs,1)
  for(const {key} of s.offers)send(s,'buy',{key})
  send(s,'buy',{key:'oil'})
  assert.equal(total(s),amount-s.offers.reduce((sum,x)=>sum+x.price,0))
  assert.equal(s.crew[0].bombs,2)
  send(s,'ready')
  send(s,'ready',{},4)
  assert.equal(s.stage,10000)
  tick(s,3000)
  const before=total(s)
  for(const t of ['d','M','r','R','s','s','s'])deposit(s,t)
  assert.equal(total(s)-before,1800+33+78+420+480)
  const p=s.crew[0]
  Object.assign(p,{hook:'in',load:ore('O'),len:213})
  tick(s,1000)
  assert.equal(p.hook,'aim')
  tick(s,STAGE_MS)
  assert.equal(s.status,'shop')
  assert.deepEqual(p.boosts,[])
  assert.equal(p.bombs,2)
  send(s,'finish',{},2,4)
  assert.equal(s.status,'shop')
  assert.deepEqual(send(s,'finish',{},4,4).scores,[p.earned,0])
})
test('lucky bag branches, auto progression and inventory carry',()=>{
  const s=setup()
  const p=s.crew[0]
  s.rng=500
  p.boosts=['luck']
  deposit(s,'b')
  assert.equal(p.cash,700)
  s.rng=0;deposit(s,'b')
  assert(p.boosts.includes('power'))
  s.rng=2200;deposit(s,'b')
  assert.equal(p.bombs,2)
  deposit(s,'O')
  send(s,'leave')
  assert.equal(s.status,'shop')
  tick(s,28000)
  assert.equal(s.status,'dig')
  assert.equal(s.stage,2)
  assert.equal(p.bombs,2)
  assert.deepEqual(p.boosts,[])
})
test('a drop starts at receipt, only the stale cutoff discards a queued valid release',()=>{
  for(const age of [0,1,49,50,51,250,699,700,701]){
    const s=setup()
    const received=s.clock+20
    const input={seat:1,received,action:{type:'drop',shot:0,stage:1}}
    tick(s,20+age,[input,input])
    const p=s.crew[0]
    assert.equal(p.shot,age<=700?1:0)
    if(age<=50){
      assert(Math.abs(p.angle-sweep(.020*speed(1)))<1e-9)
      assert(Math.abs(p.len-(REST+age*.78))<1e-9)
    }
  }
})
test('control, goal and shot checks still hold with reordered or invalid batch samples',()=>{
  const s=setup([2,5])
  const drop={type:'drop',stage:1,shot:0}
  const now=s.clock
  const entry=(seat,delay,action=drop)=>({seat,received:now+delay,action})
  const invalid=[entry(2,5,{...drop,angle:0}),entry(2,5,{...drop,received:now-1}),
    entry(2,4,{...drop,shot:1}),entry(2,5,{...drop,stage:2}),entry(5,0,{type:'leave',stage:1}),
    entry(3,2),entry(5,-1),entry(2,51)]
  tick(s,50,[entry(5,42),...invalid,entry(2,12),entry(2,30)],5)
  assert.equal(s.status,'dig')
  assert.deepEqual(s.crew.map(p=>p.shot),[1,1])
  assert(Math.abs(s.crew[0].len-REST-38*.78)<1e-8)
  assert(Math.abs(s.crew[1].len-REST-8*.78)<1e-8)
})
test('a cold client can recover every deposit from a single view even after missing waves',()=>{
  const read=fieldReader()
  for(let count=1;count<=6;count++){
    for(const level of [1,2,3,4,6,7,9,65,9999,10000]){
      const s=setup(Array.from({length:count},(_,i)=>i+1),level)
      assert.deepEqual(read(level,count),s.objects)
      for(let wave=0;wave<=WAVES;wave++){
        if(wave){
          s.objects.splice(0,4*count)
          s.wave=wave
          refill(s)
        }
        const v=driver.view.parse(driver.project(s))
        assert(!('objects' in v))
        const items=read(level,count,v.ore)
        assert.deepEqual(items,s.objects)
        assert.equal(read(level,count,v.ore),items)
        assert.deepEqual(fieldReader()(level,count,v.ore),s.objects)
        assert(v.ore.length<320)
      }
      assert.deepEqual(read(level,count,oreList([])),[])
    }
  }
})
test('one press renders a complete outbound, return and swing without a second packet',()=>{
  const control=createResponse(),s=setup(),p=s.crew[0]
  s.objects=[]
  control.sync(s,1,0)
  const frozen=structuredClone(s)
  const visual=control.pose(p,0)
  const press=control.start(p,1,1)
  assert.equal(control.start(p,1,2),undefined)
  assert(control.pose(p,2).len>REST)
  const outgoing=control.pose(p,300)
  assert.equal(outgoing.hook,'out')
  assert.equal(outgoing.angle,visual.angle)
  assert(outgoing.len>250)
  const peak=control.pose(p,605)
  assert(peak.len>510)
  const back=control.pose(p,800)
  assert.equal(back.hook,'in')
  assert(back.len<peak.len)
  assert.equal(control.pose(p,1300).hook,'aim')
  assert.equal(control.pose(p,1400).len,REST)
  assert.deepEqual(s,frozen)
  assert(control.cancel(press))
})
test('an in-flight echo cannot halt the rope, confirmation preserves the launch time and adjusts aim',()=>{
  const control=createResponse(),s=setup(),p=s.crew[0]
  s.objects=[]
  control.sync(s,1,0)
  const a=control.pose(p,10)
  control.start(p,1,15)
  control.sync({...s,crew:[{...p,phase:.05}]},1,50)
  assert(control.waiting())
  assert.equal(control.pose(p,95).angle,a.angle)
  const at200=control.pose(p,200)
  const out={...p,shot:1,phase:.17,angle:sweep(.17),hook:'out',len:65}
  control.sync({...s,crew:[out]},1,200)
  assert(!control.waiting())
  assert(Math.abs(control.pose(out,200).angle-at200.angle)<.001)
  assert(control.pose(out,220).len>at200.len)
  assert.equal(control.pose(out,300).angle,out.angle)
  control.sync({...s,crew:[{...out,len:155}]},1,340)
  assert(control.pose(out,350).len>at200.len+100)
})
test('a late turnaround on the expected item cannot extend a returning rope a second time',()=>{
  const motion=createResponse(),s=setup(),p=s.crew[0]
  s.objects=[ore('G',560,300)]
  motion.sync(s,1,0)
  motion.pose(p,0)
  motion.start(p,1,0)
  const before=motion.pose(p,200)
  assert.equal(before.hook,'in')
  const back={...p,shot:1,hook:'in',load:s.objects[0],len:116}
  motion.sync({...s,objects:[],crew:[back]},1,200)
  assert.equal(motion.pose(back,200).len,before.len)
  const later=motion.pose(back,230)
  assert(later.len<before.len)
  assert(motion.pose(back,260).len<later.len)
})
test('the first cast holds the painted direction through delayed acceptance, including across vertical',()=>{
  for(const delay of [25,120,240,340]){
    const s=setup([1,2]),motion=createResponse(),p=s.crew[0]
    s.objects=[]
    const sync=t=>motion.sync({...s,crew:structuredClone(s.crew)},1,t)
    sync(0)
    const visible=motion.pose(p,130)
    const press=motion.start(p,1,136)
    const before=motion.pose(p,140)
    assert.equal(before.angle,visible.angle)
    tick(s,136+delay)
    send(s,'drop',{shot:0,sight:press.sight})
    tick(s,20)
    assert.equal(p.shot,1)
    assert(Math.abs(p.len-(REST+20*.78))<1e-9)
    assert(Math.abs(p.angle-visible.angle)<1e-9,'receipt turned a shot with '+delay+' ms latency')
    sync(156+delay)
    for(const dt of [0,20,50,90,160]){
      assert(Math.abs(motion.pose(p,156+delay+dt).angle-visible.angle)<1e-9)
    }
  }
})
test('sight is bounded by the current swing and cannot backdate a collision or reuse another shot',()=>{
  const s=setup(),p=s.crew[0]
  s.objects=[]
  tick(s,700)
  send(s,'drop',{shot:0,sight:STAGE_MS})
  assert(Math.abs(p.phase-.35*speed(1))<1e-9)
  assert.equal(p.len,REST)
  const previous=p.phase
  while(p.hook!=='aim')tick(s,10)
  tick(s,25)
  send(s,'drop',{shot:0,sight:s.left})
  assert.equal(p.hook,'aim')
  send(s,'drop',{shot:1,sight:STAGE_MS})
  assert(Math.abs(p.phase-previous)<1e-9)
  assert.equal(p.shot,2)
  assert(!('aimLeft' in driver.project(s)))
  assert(!driver.action.safeParse({type:'blast',stage:1,shot:2,sight:s.left}).success)
  assert(!driver.action.safeParse({type:'drop',stage:1,shot:2,sight:-1}).success)
  const fresh=setup()
  tick(fresh,50)
  const current=fresh.crew[0].phase
  send(fresh,'drop',{shot:0,sight:0})
  assert.equal(fresh.crew[0].phase,current)
})
test('a delayed drop resumes the swing without a jump or a backwards correction',()=>{
  const motion=createResponse(),s=setup(),p=s.crew[0]
  s.objects=[]
  const sync=now=>motion.sync({...s,crew:[{...p}]},1,now)
  sync(0)
  motion.pose(p,0)
  motion.start(p,1,0)
  // The host receives the press 120 ms later. Send real 50 ms rule frames.
  let previous,returned=false,confirmed=false
  for(let t=10;t<=2050;t+=10){
    if(t%50===0){
      if(t===150){
        tick(s,20)
        send(s,'drop',{shot:0})
        tick(s,30)
      }else tick(s,50)
      sync(t)
    }
    const pose=motion.pose(p,t)
    if(pose.hook==='aim'){
      returned ||= p.hook==='in'
      confirmed ||= p.hook==='aim' && p.shot===1
      // This shot is still within the increasing part of the first sweep.
      const step=pose.angle-previous.angle
      assert(step>=0 && step<.03,'unexpected swing at '+t+' ms: '+step)
    }
    previous=pose
  }
  assert(returned && confirmed)
  // The next shot no longer needs to guess an input lead.
  assert(Math.abs(previous.phase-p.phase)<.001*speed(1))
  motion.start(p,1,2050)
  assert.equal(motion.pose(p,2051).angle,previous.angle)
})
test('a burst of delayed aim snapshots cannot wind the swing clock backwards',()=>{
  const motion=createResponse(),s=setup(),p=s.crew[0]
  motion.sync(s,null,0)
  const before=motion.pose(p,480)
  for(const t of [100,150,200,250,300,350,400,450]){
    const phase=t*.001*speed(1)
    motion.sync({...s,crew:[{...p,phase,angle:sweep(phase)}]},null,480)
  }
  assert(Math.abs(motion.pose(p,480).angle-before.angle)<1e-9)
  const later=motion.pose(p,500)
  assert(later.angle>before.angle && later.angle-before.angle<.05)
  assert(Math.abs(motion.pose(p,700).angle-sweep(.67*speed(1)))<1e-6)
})
test('a missed outbound update cannot make a confirmed empty reel extend a second time',()=>{
  const motion=createResponse(),s=setup(),p=s.crew[0]
  s.objects=[]
  motion.sync(s,1,0)
  motion.pose(p,0)
  motion.start(p,1,0)
  const before=motion.pose(p,800)
  assert.equal(before.hook,'in')
  const phase=.12*speed(1)
  const back={...p,shot:1,hook:'in',phase,angle:sweep(phase),len:503}
  motion.sync({...s,crew:[back]},1,800)
  const after=motion.pose(back,890)
  assert(after.len<before.len)
  assert.equal(after.angle,back.angle)
})
test('a late blast confirmation cannot stretch a reeling rope back towards the ore',()=>{
  const motion=createResponse(),s=setup(),p=s.crew[0]
  Object.assign(p,{shot:1,hook:'in',len:420,load:ore('g')})
  motion.sync(s,1,0)
  const before=motion.pose(p,300)
  const blasted={...p,load:null,len:410}
  motion.sync({...s,crew:[blasted]},1,300)
  assert(motion.pose(blasted,330).len<before.len)
  assert.equal(motion.pose(blasted,650).hook,'aim')
})
test('an unanswered input stays locked until a fresh view rules out the pending shot',()=>{
  const motion=createResponse(),s=setup(),p=s.crew[0]
  s.objects=[]
  motion.sync(s,1,0)
  const press=motion.start(p,1,0)
  motion.sync(s,1,999)
  assert.equal(motion.pose(p,1050).hook,'in')
  assert.equal(motion.pose(p,1400).hook,'aim')
  assert.equal(motion.waiting(),press)
  assert(!motion.start(p,1,1410))
  motion.sync(s,1,1600)
  assert(!motion.waiting())
  assert(motion.start(p,1,1610))
})
test('a contested item can reverse a visual prediction but cannot produce a phantom award',()=>{
  const motion=createResponse(),s=setup(),p=s.crew[0]
  s.objects=[ore('G',560,300)]
  motion.sync(s,1,0)
  motion.pose(p,0)
  motion.start(p,1,0)
  assert.equal(motion.pose(p,125).hook,'in')
  assert.equal(p.cash,0)
  assert.equal(p.load,null)
  const out={...p,shot:1,hook:'out',len:120}
  motion.sync({...s,objects:[],crew:[out]},1,125)
  const continued=motion.pose(out,260)
  assert.equal(continued.hook,'out')
  assert(continued.len>230)
  const back={...out,hook:'in',load:ore('G'),len:265}
  motion.sync({...s,objects:[],crew:[back]},1,280)
  assert.equal(motion.pose(back,440).len,235.4)
  const blasted={...back,len:230,load:null}
  motion.sync({...s,objects:[],crew:[blasted]},1,450)
  assert.equal(motion.pose(blasted,750).hook,'aim')
  assert.equal(total(s),0)
})
test('other seats and spectators animate between packets and stop predicting on stage exit',()=>{
  const motion=createResponse(),s=setup([2,5])
  const [p,q]=s.crew
  s.objects=[]
  p.angle=0;p.hook='out'
  motion.sync(s,null,0)
  const aim=motion.pose(q,0)
  assert(motion.pose(p,300).len>250)
  assert.notEqual(motion.pose(q,310).angle,aim.angle)
  assert(!motion.start(q,1,310))
  motion.sync({...s,status:'shop'},null,330)
  assert(!motion.pose(q,340))
})
test('lost control, cancellation, stage changes and a late reply cannot leave a phantom launch',()=>{
  const motion=createResponse(),s=setup(),p=s.crew[0]
  for(const [view,seat] of [[null,1],[s,null],[{...s,stage:2},1]]){
    motion.sync(s,1,0)
    assert(motion.start(p,1,1))
    motion.sync(view,seat,2)
    assert(!motion.waiting())
  }
  motion.sync(s,1,0)
  const old=motion.start(p,1,10)
  motion.reset()
  motion.sync(s,1,500)
  const fresh=motion.start(p,1,501)
  assert(!motion.cancel(old))
  assert.equal(motion.waiting(),fresh)
  assert(motion.cancel(fresh))
  assert.equal(motion.pose(p,510).hook,'aim')
})
test('projection and runner size limits, no random seed or server timestamp in any view',()=>{
  const seats=[1,2,3,4,5,6], state=setup(seats,65)
  const r=run(driver,{op:'frame',now:3050,inputs:[],state,seats})
  assert.equal(r.views.length,7)
  for(const v of r.views) {
    assert(!('rng' in v || 'clock' in v || 'sequence' in v))
    assert.deepEqual(v,r.views[0])
  }
  assert(Buffer.byteLength(JSON.stringify(r.state))<512*1024)
  assert(Buffer.byteLength(JSON.stringify(r))<2*1024*1024)
  assert.deepEqual(tick(state,86400000).scores,[0,0,0,0,0,0])
})
import {standings} from './standings.js'

test('leaderboard ranks gross income including ties, preserves seat order, purchases only reduce cash',()=>{
  const s=setup([2,4,5])
  s.target=1400
  assert.deepEqual(standings(s.crew).map(p=>p.rank),[1,1,1])
  for(const [i,t] of ['G','d','d'].entries())Object.assign(s.crew[i],{hook:'in',load:ore(t),len:44})
  tick(s,15)
  const read=()=>standings(s.crew).map(p=>[p.seat,p.rank,p.earned,p.stageEarned,p.cash])
  assert.deepEqual(read(),[[4,1,600,600,600],[5,1,600,600,600],[2,3,250,250,250]])
  assert.deepEqual(s.crew.map(p=>p.seat),[2,4,5])
  tick(s,STAGE_MS)
  assert.equal(s.status,'shop')
  const price=s.offers.find(o=>o.key==='book').price
  send(s,'buy',{key:'book'},4)
  assert.deepEqual(read()[0],[4,1,600,600,600-price])
  const snapshot=run(driver,{op:'project',seats:[2,4,5],state:s})
  for(const v of snapshot.views)assert.deepEqual(standings(v.crew),standings(s.crew))
  assert.deepEqual(send(structuredClone(s),'finish').scores,[250,600,600])
  tick(s,28000)
  assert.deepEqual(read()[0],[4,1,600,0,600-price])
  deposit(s,'O')
  assert.deepEqual(read()[0],[2,1,750,500,750])
  assert.deepEqual(standings(s.crew).map(p=>p.rank),[1,2,2])
})
test('earliest physical contact wins within a 10 ms slice, independent of input and seat order',()=>{
  for(const reverse of [false,true]){
    const s=setup([1,5])
    const [a,b]=s.crew
    s.objects=[ore('G')]
    for(const p of s.crew)p.angle=Math.atan2(560-p.x,320-PIVOT)
    const samples=[a,b].map(p=>({received:s.clock+(p===a?2:0),seat:p.seat,action:{type:'drop',stage:1,shot:0}}))
    tick(s,310,reverse?samples.reverse():samples)
    assert.equal(b.load?.t,'G')
    assert.equal(a.load,null)
    assert.equal(a.hook,'out')
    assert.equal(s.objects.length,0)
    tick(s,3000)
    assert.deepEqual(s.crew.map(p=>p.cash),[0,250])
  }
})
test('a later drop can beat a farther hook, which continues to the next mineral',()=>{
  const s=setup([1,3])
  const [far,near]=s.crew
  const x=710,y=300,dx=x-far.x,dy=y-PIVOT
  s.objects=[ore('d',x,y),ore('r',Math.round(x+dx*.45),Math.round(y+dy*.45),1)]
  for(const p of s.crew)p.angle=Math.atan2(x-p.x,y-PIVOT)
  send(s,'drop',{shot:0},1)
  tick(s,100)
  near.angle=Math.atan2(x-near.x,y-PIVOT)
  send(s,'drop',{shot:0},3)
  tick(s,190)
  assert.equal(near.load?.t,'d')
  assert.equal(far.hook,'out')
  tick(s,4500)
  assert.deepEqual(s.crew.map(p=>p.earned),[11,600])
})
test('exact ties rotate between contenders, unrelated seat, cosmetic events and restart do not bias them',()=>{
  let s=setup([1,2,4,5,7])
  for(let i=0;i<4;i++){
    const center=fieldWidth(s.crew.length)/2
    s.objects=[ore('G',center)]
    s.sequence+=i+7
    const players=[s.crew[1],s.crew[3]]
    for(const p of players)p.angle=Math.atan2(center-p.x,320-PIVOT)
    const samples=players.map(p=>({seat:p.seat,received:s.clock,action:{type:'drop',shot:p.shot,stage:1}}))
    tick(s,430,i%2?samples.reverse():samples)
    assert.equal(players[i%2].load?.t,'G')
    assert.equal(players[1-i%2].load,null)
    tick(s,2200)
    s=JSON.parse(JSON.stringify(s))
    assert(!('tieStart' in driver.project(s)))
  }
  assert.deepEqual(s.crew.map(p=>p.earned),[0,500,0,500,0])
})
test('a load already hooked is protected when another player detonates a barrel',()=>{
  const s=setup([2,3])
  const [first,second]=s.crew
  Object.assign(first,{hook:'in',load:ore('O',560,300,7),angle:Math.PI/4,len:215})
  Object.assign(second,{hook:'out',angle:-Math.PI/4,len:210})
  s.objects=[ore('x',573,325,1),ore('d',600,335,2)]
  tick(s,3500)
  assert.equal(s.objects.length,0)
  assert.deepEqual(s.crew.map(p=>p.cash),[500,0])
})
function arena(mode,seats,stage=1){
  const s=driver.setup({seats})
  const seat=seats[0]
  for(const type of ['select','mode','start']){
    driver.reduce(s,{seat,hostSeat:seat,action:{type,stage,...(type==='mode'?{mode}:{})}})
  }
  tick(s);tick(s,3000)
  return s
}
test('the table owner alone can choose a valid format on the current map',()=>{
  for(let n=1;n<=6;n++){
    const seats=Array.from({length:n},(_,i)=>i+2)
    const s=driver.setup({seats})
    const choose=(mode,seat=2,stage=1)=>driver.reduce(s,{seat,hostSeat:2,action:{type:'mode',mode,stage}})
    assert.equal(s.mode,'coop')
    assert.throws(()=>choose('ffa',3))
    assert.throws(()=>choose('coop',2,2))
    for(const [key,ok] of [['duo',n===4],['trio',n===6],['ffa',n>=2],['coop',true]]){
      if(ok){choose(key);assert.equal(s.mode,key)}
      else assert.throws(()=>choose(key))
    }
  }
  assert(!driver.action.safeParse({type:'mode',mode:'ffa',stage:1,team:1}).success)
  const s=arena('ffa',[2,4])
  assert.throws(()=>driver.reduce(s,{seat:2,hostSeat:2,action:{type:'mode',mode:'coop',stage:1}}))
  send(s,'mode',{mode:'coop'})
  assert.equal(s.mode,'ffa')
})
test('six rounds rotate positions without changing teams, even from stage 9999, with no early host win',()=>{
  for(const [mode,seats] of [['ffa',[2,5]],['ffa',[1,4,6]],['ffa',[1,2,4,5,6]],['duo',[1,3,4,6]],['trio',[1,2,3,4,5,6]]]){
    const s=arena(mode,seats,9999)
    const locations=new Set()
    let lastStage=0
    for(let r=1;r<=6;r++){
      const p=s.crew[0]
      assert.equal(s.round,r)
      assert.equal(s.status,'dig')
      assert.equal(s.left,45000)
      assert(s.stage>lastStage)
      if(r>1)tick(s,0,[{seat:p.seat,received:s.clock,action:{type:'drop',shot:p.shot,stage:lastStage}}])
      assert.equal(p.hook,'aim')
      lastStage=s.stage
      if([2,5,6].includes(r))assert(s.objects.some(o=>o.t==='x'))
      assert.deepEqual(s.crew.map(c=>c.seat),seats)
      assert.equal(p.stageEarned,0)
      locations.add(p.x)
      send(s,'leave')
      assert.equal(s.status,'dig')
      deposit(s,'O')
      const result=tick(s,s.left)
      assert.equal(s.cleared,r)
      if(r===6){
        assert.equal(s.status,'done')
        assert.deepEqual(result.scores,seats.map((_,i)=>(mode==='ffa'?i===0:i%2===0)?3000:0))
        break
      }
      assert.equal(s.status,'shop')
      assert.equal(s.left,15000)
      send(s,'finish')
      assert.equal(s.status,'shop')
      send(s,'buy',{key:'power'})
      assert(p.cash<p.earned)
      assert.equal(p.earned,500*r)
      if(r%2===0)tick(s,15000)
      else for(const seat of seats)send(s,'ready',{},seat)
      assert.equal(s.status,'count')
      tick(s,3000)
    }
    assert.equal(locations.size,seats.length)
  }
})
test('team ties share the same final score, lamps pay individually, the last held mineral delays an empty board',()=>{
  const s=arena('duo',[2,4,5,6])
  deposit(s,'s')
  assert.equal(s.crew[0].earned,300)
  assert.equal(s.stars,0)
  s.round=6;s.cleared=5
  s.objects=[]
  Object.assign(s.crew[1],{hook:'in',len:70,load:ore('s')})
  tick(s,20)
  assert.equal(s.status,'dig')
  const out=tick(s,200)
  assert.equal(s.status,'done')
  assert.deepEqual(out.scores,[300,300,300,300])
})
test('high water repels a hook without deleting ore, ebb exposes it, secured items stay safe',()=>{
  const s=arena('ffa',[1,2]),p=s.crew[0],q=s.crew[1]
  s.round=6;s.left=36000
  s.objects=[ore('O',p.x,505),ore('x',q.x,560,1)]
  p.phase=p.angle=0
  const fx=createResponse()
  fx.sync(s,1,0);fx.pose(p,0);fx.start(p,s.stage,0)
  assert.equal(fx.pose(p,410).hook,'in')
  assert(fx.pose(p,425).len<327)
  send(s,'drop',{shot:0})
  tick(s,420)
  assert.equal(p.hook,'in')
  assert.equal(p.load,null)
  assert.equal(s.effects.filter(e=>e.type==='splash').length,1)
  assert.equal(s.objects.length,2)
  tick(s,3700)
  p.phase=p.angle=0
  send(s,'drop',{shot:1})
  tick(s,420)
  assert.equal(p.load.t,'O')
  s.left=36000
  tick(s,3200)
  assert.equal(p.earned,500)
  assert.equal(s.objects[0].t,'x')
})
test('competition tides give two seconds of warning, repeat three times per round and stay out of co-op',()=>{
  assert(!tidal({...setup(),round:3}))
  for(const r of [3,6]){
    assert(tidal({mode:'ffa',round:r}))
    for(const base of [0,14000,28000]){
      assert.equal(warning(base+4999),false)
      assert.equal(warning(base+5000),true)
      assert.equal(warning(base+6999),true)
      assert.equal(warning(base+7000),false)
      assert.equal(waterY(r,base+7000),680)
      assert.equal(waterY(r,base+9000),r===6?478:508)
      assert.equal(waterY(r,base+13000),680)
    }
  }
})
