import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import driver from './rules.js'
import {run} from './runtime.js'
import {items,fresh,emptyKit,equip,stash,validKit,readKit,reserve,settle,transact,room,rarity,pace} from './kit.js'
import {region,zones,raidTime} from './world.js'
const {boxes,spawn,exits,blocked,guards,radio}=region(0),stations=[radio]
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
  for(const id of zones.keys()){
    const r=audit(id)
    assert.deepEqual(r.failures,[])
    assert.ok(r.boxes>=130&&r.bridges>=5&&r.huts>=23)
  }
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
  assert.throws(()=>transact(initial,'buy',15));assert.equal(items.length,148)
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
import {leaders,enemy} from './crews.js'
import {spoils} from './economy.js'
import {orders,bid,market,recipes,exchangeFee,craftFee,price,resale} from './kit.js'
import {simulate} from './scripts/balance.mjs'
function depart(map,seats=[1]){
  const s=driver.setup({seats})
  driver.reduce(s,{seat:seats[0],action:{type:'select',map}})
  for(const seat of seats)driver.reduce(s,{seat,action:{type:'join',map,kit:fresh().kit}})
  return s
}
test('领队选图、旧选择拒绝、准备后锁定、重连不串图',()=>{
  const seats=[1,2],s=driver.setup({seats})
  const select=(seat,map)=>driver.reduce(s,{seat,action:{type:'select',map}})
  const join=(seat,map)=>driver.reduce(s,{seat,action:{type:'join',map,kit:fresh().kit}})
  assert.throws(()=>select(2,4));select(1,4)
  assert.throws(()=>join(2,4));assert.throws(()=>join(1,3))
  join(1,4);assert.throws(()=>select(1,1));assert.throws(()=>join(2,0))
  assert.equal(join(2,4).running,true)
  assert.equal(driver.action.safeParse({type:'select',map:6}).success,false)
  const copy=JSON.parse(JSON.stringify(s))
  const r=run(driver,{op:'frame',state:copy,seats,inputs:[],now:500})
  assert.ok(r.views.every(v=>v.map===4))
  assert.deepEqual(s.enemies.filter(e=>e.boss>=0).map(e=>e.boss),[8,9])
  assert.equal(s.crates.length,region(4).boxes.length)
})
test('六图各自的出生点、四个出口、两名首领与独立电台库',()=>{
  for(const id of zones.keys()){
    const s=depart(id,[1,2,3,4]),m=region(id),p=s.people[0]
    assert.equal(s.enemies.filter(e=>e.boss>=0).length,2)
    for(const [x,z] of m.spawn)assert.ok(!m.blocked(x,z))
    for(const a of m.exits)assert.equal(m.risk(a[0],a[1]),-1)
    assert.equal(m.exits.length,4)
    assert.ok(m.boxes.slice(0,3).every(([x,z])=>m.risk(x,z)<0))
    const vault=s.crates[m.sealed]
    assert.equal(vault.tier,2)
    s.enemies=[]
    move(p,m.boxes[m.sealed]);advance(s,50,[[1,'open',{target:m.sealed}]])
    assert.equal(vault.by,0);assert.equal(vault.progress,0)
    move(p,m.radio);advance(s,50,[[1,'tune']]);assert.deepEqual(s.online,[id])
    move(p,m.boxes[m.sealed]);advance(s,50,[[1,'open',{target:m.sealed}]])
    skip(s,610);assert.equal(vault.revealed,0)
    skip(s,5200);assert.ok(vault.open)
    assert.equal(vault.loot.length,6)
    assert.ok(vault.loot.some(i=>rarity(i)===5))
    assert.equal(driver.project(s,null).crates.find(b=>b.idx===vault.idx).loot,null)
  }
})
test('首领半血转阶段、特有动作、信物仅掉一次、四人难度',()=>{
  for(const b of leaders){
    const s=depart(b.crew),p=s.people[0],e=s.enemies.find(q=>q.boss===b.id)
    assert.ok(e.max<enemy(e.x,e.z,2,b.crew,4,0,b.id).max)
    s.enemies=[e];p.x=e.x;p.z=e.z+.24;e.cool=0;e.hp=e.max-1
    advance(s);assert.equal(e.move,b.first)
    e.hp=Math.floor(e.max*.49);e.cool=e.wind=0;advance(s)
    assert.equal(e.phase,2);assert.equal(e.move,b.second)
    e.hp=1;s.shots=[0,1].map(()=>({x:e.x,z:e.z,dx:0,dz:1,ttl:300,seat:1,kind:0}))
    advance(s)
    assert.deepEqual(s.defeated,[b.id]);assert.equal(p.kills,1)
    assert.equal(s.crates.filter(c=>c.tier===3).length,1)
    const last=s.crates.at(-1)
    assert.equal(last.loot[0],130+b.id);assert.equal(last.loot[1],142+b.crew)
    assert.equal(spoils(e,()=>.9)[0],last.loot[0])
    assert.ok(driver.view.safeParse(driver.project(s,1)).success)
  }
})
test('敌对势力相遇会交战，普通成员不会攻击同队',()=>{
  const s=depart(0),p=s.people[0];move(p,[1,14])
  const a=enemy(0,14,1,0,1,0),b=enemy(.7,14,1,1,1,1)
  s.enemies=[a,b];p.mode='down'
  s.people.push({...p,mode:'live',seat:2,x:12,z:14})
  a.cool=b.cool=0;skip(s,800)
  assert.ok(a.hp<a.max||b.hp<b.max)
  assert.equal(s.people[1].kills,0)
  b.crew=a.crew;skip(s,2000)
  assert.ok(!a.alert&&!b.alert)
})
test('丢弃物可捡回，但反复捡回不刷发现次数或津贴',()=>{
  const s=raid(),p=s.people[0],n=s.crates.length
  advance(s,50,[[1,'drop',{index:0,target:6}]])
  assert.equal(s.crates.length,n+1)
  advance(s,50,[[1,'take',{index:0,target:n,rev:0}]])
  assert.equal(p.found,0);assert.equal(p.kit.bag.length,4)
})
test('十二份信物永久换购、旧存档兼容、收购轮换、全等级不能买卖套利',()=>{
  for(const b of leaders){
    let v=fresh()
    v.coins=2000;v.store=[130+b.id,142+b.crew]
    assert.throws(()=>transact(v,'trade',b.id))
    v=transact(v,'job',48+b.id)
    const restored=readKit(JSON.parse(JSON.stringify(v)))
    const goods=transact(restored,'trade',b.id)
    assert.deepEqual(goods.store,[b.trade]);assert.throws(()=>transact(goods,'trade',b.id))
    assert.ok(exchangeFee(b)+items[142+b.crew][2]>=items[b.trade][2])
  }
  const v=fresh(),before=orders(v)
  v.wins=2;assert.notDeepEqual(orders(v),before)
  for(let i=0;i<48;i++){
    v.wins=i
    for(let j=0;j<4;j++){
      v.camp=j
      for(const id of market)assert.ok(price(v,id)>bid(v,id))
      for(const [k,[out,a,b]] of recipes.entries())assert.ok(resale([a,b])+craftFee(k)>=bid(v,out))
    }
  }
})
test('种子模拟验证高危收益、保底恢复与普通路线的相对成本',()=>{
  for(const map of zones.keys()){
    const [low,regular,boss,vault]=[0,1,2,3].map(i=>simulate(map,i,450))
    assert.equal(low.risk,0)
    assert.ok(low.mean<regular.mean&&regular.mean<boss.mean&&boss.mean<vault.mean)
    assert.ok(regular.breakEven<=55&&boss.breakEven>=25&&vault.breakEven>=25)
    assert.ok(vault.mean<2400&&low.mean>=150)
  }
})
