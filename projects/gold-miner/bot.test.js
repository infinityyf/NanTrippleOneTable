import test from 'node:test'
import assert from 'node:assert/strict'
import driver from './rules.js'
import {run} from './runtime.js'
import {decide} from './bot.js'
import {PIVOT,REST} from './mine.js'

const seats=[1,3,6],bots=[1,6],hostSeat=3
const context={seats,hostSeat,bots}
const start=(c=context,mode='ffa')=>{
  const s=driver.setup(c)
  s.rng=17
  for(const action of [{type:'mode',mode,stage:1},{type:'start',stage:1}]){
    driver.reduce(s,{seat:c.hostSeat,hostSeat:c.hostSeat,action})
  }
  driver.frame(s,{now:0,inputs:[],hostSeat:c.hostSeat})
  return s
}
const tick=(s,now,inputs=[])=>driver.frame(s,{now,hostSeat,inputs})
const command=(seat,received,type,extra={})=>({seat,received,action:{type,stage:1,...extra}})

test('first bot, skipped seats, host-only map, spectator and absent bots',()=>{
  const {state,views}=run(driver,{op:'setup',...context})
  assert.deepEqual(views[0].crew.map(p=>[p.seat,p.bot]),[[1,true],[3,undefined],[6,true]])
  for(const v of views)assert.deepEqual(v,views[0])
  for(const seat of [1,3,4,6,null])
    assert.deepEqual(run(driver,{op:'bot',seat,seats,view:views[0]}),{action:null})
  for(const action of [{type:'start',stage:1},{type:'dress',stage:1,look:3}]){
    assert(run(driver,{op:'act',seats,state,seat:1,hostSeat:1,action}).error)
  }
  const human=start({seats,hostSeat})
  tick(human,20000)
  assert(human.crew.every(p=>!('bot' in p) && p.shot===0))
})

test('empty batches play only bot seats; forged AI inputs never split simulation',()=>{
  const s=start(),copy=structuredClone(s)
  tick(s,3000,[command(1,3000,'drop',{shot:0}),command(6,3000,'drop',{shot:0})])
  tick(copy,3000)
  assert.deepEqual(s,copy)
  for(let t=3050;t<=17000;t+=50){
    tick(s,t,[command(1,t-17,'drop',{shot:s.crew[0].shot})])
    tick(copy,t)
  }
  assert.deepEqual(s,copy)
  for(const p of s.crew)assert.equal(p.shot>0,!!p.bot)
  assert(s.crew.every(p=>p.bot?p.earned>0:p.earned===0))
  assert.equal(driver.bot(driver.project(s),3),null)
})

test('only the public seat view is needed; broadcast decisions match actual releases',()=>{
  const s=start()
  let drops=0
  for(let t=3000;t<=15000;t+=100){
    tick(s,t-1)
    const last=s.crew.map(p=>p.shot)
    tick(s,t)
    for(const [i,p] of s.crew.entries()){
      if(p.shot===last[i])continue
      const view=driver.project(structuredClone(s))
      assert(!('rng' in view) && !('clock' in view))
      view.crew[i].hook='aim'
      view.crew[i].shot--
      const input={op:'bot',seats,seat:p.seat,view}
      assert.deepEqual(run(driver,input),{action:{type:'drop',stage:s.stage,shot:last[i]}})
      drops++
    }
  }
  assert(drops>1)
})

test('visible obstacles, water and safe blasting influence the same bot policy',()=>{
  const s=start({seats:[2,3],bots:[2],hostSeat})
  tick(s,3800)
  s.round=3
  const v=driver.project(s),p=v.crew[0]
  Object.assign(p,{angle:0,hook:'aim',shot:0,len:REST,load:null})
  const ore=(t,y)=>({id:1,t,x:p.x,y,dir:0})
  assert.equal(decide(v,2,[ore('G',310)]).type,'drop')
  assert.equal(decide(v,2,[ore('G',310),ore('x',240)]),null)
  // At peak tide, a submerged object cannot be targeted.
  v.left=45000-10800
  assert.equal(decide(v,2,[ore('O',585)]),null)
  Object.assign(p,{hook:'in',len:260,load:ore('R',460),shot:1})
  assert.deepEqual(decide(v,2,[]),{type:'blast',stage:1,shot:1})
  assert.equal(decide(v,2,[ore('x',PIVOT+260)]),null)
  p.bombs=0
  assert.equal(decide(v,2,[]),null)
})

test('when contesting a mineral, the human or AI closest to contact wins',()=>{
  for(const winner of [0,1]){
    const s=start({seats:[2,3],bots:[2],hostSeat})
    tick(s,3000)
    s.objects=[{id:0,t:'d',x:400,y:PIVOT+156,dir:0}]
    s.crew.forEach((p,i)=>Object.assign(p,{hook:'out',angle:0,x:400,len:i===winner?130:127}))
    tick(s,3010)
    assert.equal(s.crew[winner].load.t,'d')
    assert.equal(s.crew[1-winner].load,null)
    tick(s,4010)
    assert.deepEqual(s.crew.map(p=>p.earned),winner?[0,600]:[600,0])
  }
})

test('cooperative bots leave the pass button to the human, shop once and wait',()=>{
  const s=start(context,'coop')
  tick(s,3000)
  s.crew[0].earned=s.crew[0].cash=s.target+300
  tick(s,3400,[command(1,3300,'leave')])
  assert.equal(s.status,'dig')
  tick(s,3500,[command(hostSeat,3500,'leave')])
  assert.equal(s.status,'shop')
  tick(s,6000)
  const [first,human,last]=s.crew
  assert.deepEqual(first.boosts,['power'])
  assert.equal(first.earned-first.cash,s.offers.find(o=>o.key==='power').price)
  assert(first.ready && last.ready && !human.ready)
  assert(!last.boosts.length)
  tick(s,6500,[command(hostSeat,6500,'ready')])
  assert.equal(s.status,'count')
  assert.equal(s.stage,2)
  assert.deepEqual(s.crew.map(p=>!!p.bot),[true,false,true])
})

test('mixed matches resume after JSON recovery, with no parallel bot clocks',()=>{
  const s=start()
  tick(s,4150)
  const copy=JSON.parse(JSON.stringify(s)),replay=structuredClone(copy)
  for(let t=4200;t<=48000;t+=50){
    tick(s,t)
    tick(replay,t)
  }
  assert.deepEqual(s,replay)
  for(let t=4650;t<=48000;t+=500)tick(copy,t)
  tick(copy,48000)
  assert.deepEqual(s.crew.map(p=>[p.shot,p.earned]),copy.crew.map(p=>[p.shot,p.earned]))
  // Idle swings integrate different floating point sums for a 500 ms
  // recovery batch. Only those two display values have a tolerance.
  const coarse=driver.project(structuredClone(copy))
  for(const [i,p] of s.crew.entries())for(const key of ['angle','phase']){
    assert(Math.abs(p[key]-coarse.crew[i][key])<1e-10)
    coarse.crew[i][key]=p[key]
  }
  assert.deepEqual(driver.project(s),coarse)
  tick(s,48100,[command(hostSeat,48100,'ready')])
  tick(s,49600)
  assert.equal(s.status,'count')
  assert.equal(s.round,2)
  assert(s.crew.every(p=>!p.ready))
})
