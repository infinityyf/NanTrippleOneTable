import test from 'node:test'
import assert from 'node:assert/strict'
import { field, goal, minerals, PIVOT, SELECT_MAX, total } from './mine.js'
import driver from './rules.js'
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
  tick(s,60000)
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
test('all 49,995 selectable configurations have bounded, distinct items and enough guaranteed value',()=>{
  for(let n=1;n<=SELECT_MAX;n++)for(let count=1;count<=5;count++){
    const items=field(n,count)
    assert.equal(new Set(items.map(o=>o.id)).size,items.length)
    assert.equal(items.filter(o=>o.t==='s').length,n===1?0:3)
    let worth=0
    for (const {x,y,t,dir} of items){
      const [r,value]=minerals[t]
      assert(x>=r+19*Math.abs(dir)&&x<=1120-r-19*Math.abs(dir)&&y>=PIVOT+43+r&&y+r<=680)
      worth+=value
    }
    assert(worth>=goal(n,count))
  }
})
test('an autonomous crew can clear all ten introductory and recurring categories, plus late maps',()=>{
  for(let count=1;count<=5;count++)for(const stage of [1,2,3,4,5,6,7,8,9,10,37,99,276,9999,10000]){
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
  assert.deepEqual(tick(s,60000).scores.sort((a,b)=>a-b),[0,600])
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
  tick(s,60000)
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
  send(s,'leave')
  assert.equal(s.status,'shop')
  tick(s,28000)
  assert.equal(s.status,'dig')
  assert.equal(s.stage,2)
  assert.equal(p.bombs,2)
  assert.deepEqual(p.boosts,[])
})
test('projection and runner size limits, no random seed or server timestamp in any view',()=>{
  const seats=[1,2,3,4,5], state=setup(seats,65)
  const r=run(driver,{op:'frame',now:3050,inputs:[],state,seats})
  assert.equal(r.views.length,6)
  for(const v of r.views) {
    assert(!('rng' in v || 'clock' in v || 'sequence' in v))
    assert.deepEqual(v,r.views[0])
  }
  assert(Buffer.byteLength(JSON.stringify(r.state))<512*1024)
  assert(Buffer.byteLength(JSON.stringify(r))<2*1024*1024)
  assert.deepEqual(tick(state,86400000).scores,[0,0,0,0,0])
})
import {standings} from './standings.js'

test('leaderboard ranks gross income including ties, preserves seat order, purchases only reduce cash',()=>{
  const s=setup([2,4,5])
  assert.deepEqual(standings(s.crew).map(p=>p.rank),[1,1,1])
  for(const [i,t] of ['G','d','d'].entries())Object.assign(s.crew[i],{hook:'in',load:ore(t),len:44})
  tick(s,15)
  const read=()=>standings(s.crew).map(p=>[p.seat,p.rank,p.earned,p.stageEarned,p.cash])
  assert.deepEqual(read(),[[4,1,600,600,600],[5,1,600,600,600],[2,3,250,250,250]])
  assert.deepEqual(s.crew.map(p=>p.seat),[2,4,5])
  tick(s,60000)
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
    s.objects=[ore('G')]
    s.sequence+=i+7
    const players=[s.crew[1],s.crew[3]]
    for(const p of players)p.angle=Math.atan2(560-p.x,320-PIVOT)
    const samples=players.map(p=>({seat:p.seat,received:s.clock,action:{type:'drop',shot:p.shot,stage:1}}))
    tick(s,300,i%2?samples.reverse():samples)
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
