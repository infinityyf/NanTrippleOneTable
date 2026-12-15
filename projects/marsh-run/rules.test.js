import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import driver from './rules.js'
import {run} from './runtime.js'
import {items,fresh,emptyKit,equip,stash,validKit,readKit,reserve,settle,transact,room,rarity,pace} from './kit.js'
import {boxes,spawn,exits,blocked,stations,raidTime,guards} from './world.js'
import {audit} from './scripts/paths.mjs'
function raid(seats=[1],kit=fresh().kit){
  let r=run(driver,{op:'setup',seats})
  assert.deepEqual(r.out,{})
  assert.deepEqual(r.views,run(driver,{op:'frame',seats,state:r.state,now:90,inputs:[]}).views)
  for(const seat of seats){
    r=run(driver,{op:'act',seats,state:r.state,seat,action:{type:'join',kit}})
    assert.deepEqual(r.out,seat===seats.at(-1)?{running:true}:{})
  }
  return r.state
}
function advance(s,time=50,commands=[]){
  const now=(s.last||1000)+time
  const inputs=commands.map(([seat,op,extra={},seq,delay=0])=>({seat,received:now-delay,
    action:{type:'move',seq:seq??s.people.find(p=>p.seat===seat).seq+1,op,a:0,x:0,z:0,run:false,fire:false,target:0,index:0,rev:0,...extra}}))
  return driver.frame(s,{now,inputs})
}
function skip(s,ms){while(ms>0){advance(s,Math.min(ms,50));ms-=50}}
function move(p,[x,z]){Object.assign(p,{x,z})}
test('全图步行通路与交互点',()=>{
  const r=audit()
  assert.deepEqual(r.failures,[])
  assert.equal(r.boxes,260);assert.equal(r.bridges,16);assert.equal(r.huts+r.annexes,66)
  for(const [x,z] of [...boxes,...spawn,...exits,...guards,...stations])assert.equal(blocked(x,z),false)
})
for(const seats of [[1],[1,3],[1,2,3,4]])test('起步、恢复与输出预算 '+seats.length,()=>{
  const state=raid(seats)
  const first=run(driver,{op:'frame',seats,state,now:5000,inputs:[]})
  assert.equal(first.state.time,50)
  assert.equal(first.views.length,seats.length+1)
  assert.equal(first.views[0].me,null)
  assert.ok(first.views[0].crates.every(c=>c.loot===null))
  assert.deepEqual(first.views,run(driver,{op:'project',seats,state:JSON.parse(JSON.stringify(first.state))}).views)
  assert.ok(Buffer.byteLength(JSON.stringify(first.state))<524288)
  assert.ok(Buffer.byteLength(JSON.stringify(first))<2097152)
})
test('非法配装、额外字段和未入席用户不能开局',()=>{
  const seats=[1],r=run(driver,{op:'setup',seats})
  for(const [seat,kit] of [[1,{...emptyKit(0),bag:Array(10).fill(3)}],[1,{...emptyKit(0),badge:6}],[1,{...emptyKit(0),tool:6}],[1,{...emptyKit(0),cash:99}],[2,fresh().kit]])
    assert.ok(run(driver,{op:'act',seats,state:r.state,seat,action:{type:'join',kit}}).error)
})
test('旧输入与重复序号无效，断线后自动停步',()=>{
  const s=raid([1,3]),p=s.people[0]
  advance(s,50,[[1,'',{x:1}],[3,'',{x:30}],[1,'',{z:1},1],[1,'',{z:1},2,1000]])
  assert.equal(p.seq,1);assert.equal(s.people[1].seq,0)
  assert.ok(p.x>0&&p.x<=.23);assert.equal(p.z,14)
  skip(s,500);const x=p.x;skip(s,500);assert.equal(p.x,x)
})
test('容器按格揭示，遮挡与观众不泄露，共抢只成功一次',()=>{
  const s=raid([1,2,3]);const [a,b,c]=s.people
  move(b,[1.07,14]);move(c,[7,14])
  advance(s,50,[[1,'open']]);skip(s,450)
  const peek=seat=>driver.project(s,seat).crates.find(c=>c.idx===0)?.loot
  assert.equal(peek(1).length,1);assert.equal(peek(2).length,1)
  assert.equal(peek(3),null);assert.equal(peek(null),null)
  skip(s,1500);const rev=s.crates[0].rev
  advance(s,50,[[1,'take',{rev}],[2,'take',{rev}]])
  assert.equal(a.kit.bag.length+b.kit.bag.length,9)
  assert.equal(s.crates[0].loot.length,3)
  assert.equal(driver.project(s,2).people[0].kit,undefined)
})
test('换弹与主副切换守恒，补给消耗一次',()=>{
  const s=raid(),p=s.people[0];s.enemies=[]
  advance(s,50,[[1,'',{fire:true}]]);advance(s,50,[[1,'']])
  assert.equal(p.charge,19);skip(s,200)
  advance(s,50,[[1,'swap',{target:2}]]);assert.equal(p.charge,9)
  skip(s,400);advance(s,50,[[1,'swap',{target:1}]]);assert.equal(p.charge,19)
  advance(s,50,[[1,'refill']]);skip(s,1000)
  assert.equal(p.charge,20);assert.equal(p.ammo,44)
  advance(s,50,[[1,'cell']]);advance(s,50,[[1,'cell']])
  assert.equal(p.ammo,74)
  p.hp=50;advance(s,50,[[1,'heal']]);assert.equal(p.hp,88)
  p.water=31;p.food=22;advance(s,50,[[1,'drink']]);advance(s,50,[[1,'eat']])
  assert.ok(p.water>70&&p.food>60)
})
test('救援需在附近持续完成，团灭后掉落',()=>{
  const s=raid([1,2]);s.enemies=[]
  const [a,b]=s.people;Object.assign(b,{mode:'down',hp:0,bleed:20000})
  advance(s,50,[[1,'revive',{target:2}]]);skip(s,2300)
  assert.equal(b.mode,'live');assert.equal(b.hp,50)
  for(const p of [a,b])Object.assign(p,{mode:'down',bleed:2000})
  advance(s);assert.equal(s.phase,'return');assert.equal(b.mode,'lost')
  assert.equal(s.crates.length,boxes.length+2)
})
test('电台与分批撤离，写回确认后一次性结束',()=>{
  const s=raid([1,4]);s.enemies=[]
  const [a,b]=s.people;move(a,stations[0]);advance(s,50,[[1,'tune']]);assert.deepEqual(s.online,[0])
  move(a,exits[0]);advance(s,50,[[1,'exit']]);skip(s,3300)
  assert.equal(a.mode,'out');assert.equal(s.phase,'raid')
  advance(s,50,[[1,'done']]);move(b,exits[2]);advance(s,50,[[4,'exit']])
  move(b,spawn[1]);skip(s,200);assert.equal(b.escape,0)
  move(b,exits[2]);advance(s,50,[[4,'exit']]);skip(s,3300)
  assert.equal(s.phase,'return')
  assert.deepEqual(advance(s,50,[[4,'done']]),{scores:[100,100]})
})
test('无人写回也能限时结束',()=>{
  const s=raid();s.time=raidTime-1;advance(s)
  assert.equal(s.phase,'return')
  assert.deepEqual(advance(s,90000),{scores:[0]})
})
test('背包与防护、负重和多个装备位',()=>{
  const v=fresh()
  for(const i of [5,4,126,127,128])equip(v,v.store.indexOf(i))
  equip(v,v.store.indexOf(2),true)
  assert.equal(v.kit.second,2);assert.equal(v.kit.helmet,126);assert.equal(room(v.kit),16)
  v.kit.bag=Array(12).fill(4);assert.ok(validKit(v.kit));assert.ok(pace(v.kit)<1)
  assert.throws(()=>stash(v,'pack'));stash(v,'second');assert.equal(v.kit.second,0)
})
test('个人存档和失败损失，不重复入库、不覆盖未知格式',()=>{
  const v=readKit(null),peer=fresh();const held=reserve(v,'a')
  assert.equal(held.kit.bag.length,0);assert.deepEqual(peer,v)
  const p={mode:'out',kit:v.kit,kills:2},n=settle(held,'a',p,[1])
  assert.deepEqual(settle(n,'a',p),n);assert.equal(n.wins,1);assert.deepEqual(n.survey,[1])
  assert.throws(()=>settle(held,'b',p));assert.throws(()=>readKit({...n,schemaVersion:2}))
  const lost=settle(held,'a',{...p,mode:'lost'});assert.deepEqual(lost.store,v.store)
  assert.equal(lost.kit.tool,0)
  assert.ok(Buffer.byteLength(JSON.stringify(n))<16384)
})
test('材料合成、交易、营地升级和委托去重',()=>{
  const initial=fresh();initial.coins=900;initial.survey=[0]
  const paid=transact(initial,'job',0);assert.throws(()=>transact(paid,'job',0))
  const made=transact(paid,'craft',1);assert.equal(made.store.length,initial.store.length-1)
  const bought=transact(made,'buy',6);assert.ok(bought.coins<made.coins)
  const sold=transact(bought,'sell',bought.store.length-1);assert.ok(sold.coins<bought.coins+40)
  assert.equal(transact(sold,'expand').camp,1)
  assert.throws(()=>transact(initial,'buy',15));assert.equal(items.length,130)
  assert.equal(new Set(items.map((_,i)=>rarity(i))).size,6)
})
test('精确构建包的 stream 与空批预检', {skip:!existsSync('dist/release.json')},()=>{
  const pkg=JSON.parse(readFileSync('dist/release.json'))
  assert.deepEqual(pkg.manifest,JSON.parse(readFileSync('game.json')))
  assert.equal(pkg.contract.realtime,1)
  const script="globalThis.nanInput={op:'stream'};"+pkg.worker+"\nconsole.log(JSON.stringify(globalThis.nanFrame("+JSON.stringify({op:'frame',seats:[1],state:raid(),now:5000,inputs:[]})+")));"
  const result=spawnSync(process.execPath,['--input-type=module','--max-old-space-size=64'],{input:script,encoding:'utf8',timeout:3500})
  assert.equal(result.status,0,result.stderr.slice(-300))
  assert.equal(JSON.parse(result.stdout).state.time,50)
})
