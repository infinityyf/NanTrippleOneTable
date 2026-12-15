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
    assert.ok(r.routes.every(route=>route.minimum>=200&&route.walk>=205&&route.walk<600&&route.crossings>=1))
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
  assert.ok(p.x>spawn[0][0]&&p.x<=spawn[0][0]+.23);assert.equal(p.z,spawn[0][1])
  skip(s,500);const x=p.x;skip(s,500);assert.equal(p.x,x)
})
test('容器按格揭示，遮挡与观众不泄露，共抢只成功一次',()=>{
  const s=raid([1,2,3]);const [a,b,c]=s.people
  move(b,[spawn[0][0]+1.07,spawn[0][1]]);move(c,boxes[2])
  advance(s,50,[[1,'open']]);skip(s,450)
  const peek=seat=>driver.project(s,seat).crates.find(c=>c.idx===0)?.loot
  assert.equal(peek(1).length,1);assert.equal(peek(2).length,1)
  assert.equal(peek(3),null);assert.equal(peek(null),null)
  skip(s,1500);const rev=s.crates[0].rev
  advance(s,50,[[1,'take',{rev}],[2,'take',{rev}]])
  assert.equal(a.kit.bag.length+b.kit.bag.length,7)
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
  assert.throws(()=>settle(held,'b',p));assert.throws(()=>readKit({...n,schemaVersion:3}))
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
  assert.throws(()=>transact(initial,'buy',15));assert.equal(items.filter(Boolean).length,147)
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
test('147 件物品有唯一中文名，配装和收藏品保留原编号',()=>{
  const active=items.filter(Boolean),names=active.map(it=>it[0])
  assert.equal(active.length,147)
  assert.equal(new Set(names).size,names.length)
  for(const [name,,price,weight,details] of active){
    assert.match(name,/^[\p{Script=Han}]{2,5}$/u)
    assert.ok(price>=0&&weight>0&&details.length>3&&!details.includes('架空型号'))
  }
  assert.equal(active.filter(it=>it[1]==='武器').length,10)
  const old=fresh()
  old.store=items.flatMap((it,i)=>i>0&&it?[i]:[]).slice(0,48)
  const loaded=readKit(JSON.parse(JSON.stringify(old)))
  assert.deepEqual(loaded,old)
  assert.equal(items[loaded.kit.tool][0],'轻型冲锋枪')
  assert.equal(items[loaded.kit.second][0],'随身手枪')
})
test('六图四人出生安全，撤离必须穿越地图，每个出口都能完成结算',()=>{
  for(const id of zones.keys()){
    const m=region(id),s=depart(id,[1,2,3,4])
    const guards=[...s.enemies]
    assert.equal(new Set(m.exits.map(e=>e[2])).size,4)
    for(const [i,p] of s.people.entries()){
      assert.deepEqual([p.x,p.z],m.spawn[i])
      assert.equal(m.risk(p.x,p.z),-1)
      assert.ok(guards.every(q=>Math.hypot(p.x-q.x,p.z-q.z)>20))
      assert.ok(m.exits.every(([x,z])=>Math.hypot(p.x-x,p.z-z)>=200))
      assert.ok(Math.hypot(p.x-m.boxes[0][0],p.z-m.boxes[0][1])<5)
    }
    const escape=s.people.map(p=>[p.seat,'exit'])
    advance(s,50,escape);skip(s,3400)
    assert.ok(s.people.every(p=>p.mode==='live'&&!p.escape&&p.hp===p.max))
    s.enemies=[];s.shots=[]
    for(const [i,[x,z]] of m.exits.entries()){
      assert.equal(m.blocked(x,z,2.5),false)
      assert.ok(guards.every(q=>Math.hypot(x-q.x,z-q.z)>12))
      for(let j=0;j<24;j++)assert.ok(!m.blocked(x+2.1*Math.cos(j*Math.PI/12),z+2.1*Math.sin(j*Math.PI/12)))
      move(s.people[i],[x,z])
    }
    advance(s,50,escape);skip(s,3300)
    assert.ok(s.people.every(p=>p.mode==='out'))
    assert.equal(s.phase,'return')
  }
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
  assert.equal(p.found,0);assert.equal(p.kit.bag.length,3)
})
test('十二份信物永久换购、新档读写、收购轮换、全等级不能买卖套利',()=>{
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
import {feedback,aimAt,unitSize,slope,rise,trajectory} from './feedback.js'
import {validId,contracts} from './kit.js'
import {crews} from './crews.js'
import {cacheGoods} from './economy.js'
import {randomize} from './world.js'

test('短按同帧松手保留角度，只结算一次，换弹与闪避期间不补发',()=>{
  const s=raid(),p=s.people[0];s.enemies=[]
  advance(s,50,[[1,'',{fire:true,a:1.1},1],[1,'',{a:2.2},2]])
  assert.equal(p.charge,19)
  const v=driver.view.parse(driver.project(s,1))
  assert.equal(v.fx[0].kind,'fire');assert.equal(v.fx[0].seq,1);assert.equal(v.fx[0].a,1.1)
  assert.ok(Math.abs(v.shots[0].dx-Math.sin(1.1))<.0001)
  assert.equal(driver.project(s,null).fx[0].seq,undefined)
  advance(s,50,[[1,'',{tap:true},2]]);skip(s,290);assert.equal(p.charge,19)
  advance(s,50,[[1,'',{tap:true}]]);assert.equal(p.charge,18)
  advance(s,50,[[1,'refill',{tap:true}]]);skip(s,1050);assert.equal(p.charge,20)
  advance(s,50,[[1,'dash',{tap:true}]]);skip(s,250);assert.equal(p.charge,20)
})

test('可见弹丸、火光与碰撞只发给看得见的席位，遮挡表面区分材质',()=>{
  const s=raid([1,2]);s.enemies=[];move(s.people[0],[0,14]);move(s.people[1],[90,14])
  advance(s,50,[[1,'',{tap:true,a:Math.atan2(5.6,-3)}]])
  const far=driver.project(s,2),near=driver.project(s,1)
  assert.equal(far.shots.length,0);assert.equal(far.fx.length,0)
  assert.equal(near.shots.length,1);assert.ok(near.shots[0].id)
  skip(s,275);assert.ok(driver.project(s,1).fx.some(f=>f.kind==='wood'))
  const r=region(0)
  assert.equal(r.surface(-5,17),'wood');assert.equal(r.surface(-12,1.5),'stone')
  const m=region(2),truck=m.walls.find(b=>b.type==='truck')
  assert.equal(m.surface(truck.x,truck.z),'metal')
})

test('格挡、有效伤害、多人终击归属与准星去重',()=>{
  const s=raid([1,2]),e=enemy(1,14,1,0,1,12);s.enemies=[e];e.guard=1000
  move(s.people[0],[0,14]);move(s.people[1],[-1,14])
  const hit=seat=>{
    s.shots.push({id:++s.serial,seat,x:e.x,z:e.z,dx:0,dz:1,kind:1,ttl:430})
    advance(s)
    return s.fx.findLast(f=>f.target===12)
  }
  const blocked=hit(1);assert.equal(blocked.kind,'guard');assert.equal(blocked.value,6)
  e.guard=0;assert.equal(hit(1).value,15);e.hp=3
  const end=hit(2);assert.equal(end.value,3);assert.equal(end.kind,'finish')
  assert.deepEqual(s.people.map(p=>p.kills),[0,1])
  for(const seat of [1,2,null]){
    const view=driver.project(s,seat),bus=feedback()
    bus.receive(view,seat,900);bus.receive(view,seat,905)
    const fx=bus.frame(910,view)
    assert.equal(fx.active.filter(f=>f.kind==='finish').length,1)
    if(!seat){assert.equal(fx.marker,undefined);assert.deepEqual(fx.marks,[])}
    else{
      assert.equal(fx.marker.kind,seat===1?'hit':'finish')
      assert.equal(fx.marks[0].sum,seat===1?21:3)
    }
  }
})

test('预测只播一次声画，服务端连发单独触发且不预判命中',()=>{
  const s=raid(),sounds=[],bus=feedback(k=>sounds.push(k),true);s.enemies=[]
  const v=driver.project(s,1)
  bus.receive(v,1,0)
  assert.ok(bus.predict(1,10,v.people[0],v.me,1.5))
  assert.equal(bus.predict(2,11,v.people[0],v.me,1.5),false)
  advance(s,50,[[1,'',{fire:true,a:1.5,tap:true}]])
  const first=driver.project(s,1);bus.receive(first,1,60);bus.receive(first,1,65)
  const fx=bus.frame(70,first);assert.equal(fx.marker,undefined)
  assert.equal(fx.shiftX,0);assert.equal(fx.shiftY,0);assert.equal(fx.lights.length,4)
  assert.equal(fx.active.length,1);assert.equal(sounds.filter(k=>k==='fire').length,1)
  skip(s,150)
  const next=driver.project(s,1);bus.receive(next,1,220)
  assert.equal(sounds.filter(k=>k==='fire').length,2)
  assert.equal(bus.frame(1450,next).active.length,0)
  bus.clear();assert.equal(bus.frame(1510,next).lights.length,0)
})

test('鼠标和镜头投影互逆，渲染补间不穿遮挡且不超出 48 毫秒',()=>{
  for(const [w,h] of [[1440,880],[920,740]])for(const zoom of [.84,1,1.34])for(const a of [-2.33,-.68,0,1.48,2.5]){
    const u=unitSize(w,h,zoom),mouse={x:w/2+Math.sin(a)*u*4,y:h/2+(Math.cos(a)*4*slope-.19*rise)*u}
    assert.ok(Math.abs(aimAt(mouse,w,h,zoom)-a)<1e-8)
  }
  const q={x:0,z:14,seat:1,age:30,dx:1,dz:0}
  assert.ok(trajectory(q,800,region(0)).x<=.0245*48)
  assert.ok(trajectory(q,61,{blocked:x=>x>.4}).x<=.4)
})

test('只保留生命与体力，体力补给有上限，满值不扣件，闪避和跑动仍耗体力',()=>{
  const s=raid(),p=s.people[0];s.enemies=[]
  for(const a of ['drink','eat'])advance(s,50,[[1,a]])
  assert.equal(p.seq,0)
  advance(s,50,[[1,'gel']]);advance(s,50,[[1,'heal']])
  assert.deepEqual(p.kit.bag,[6,7,8])
  advance(s,50,[[1,'dash']]);assert.ok(p.stamina<80)
  skip(s,200);advance(s,50,[[1,'gel']]);assert.equal(p.stamina,100)
  assert.deepEqual(p.kit.bag,[6,7])
  p.stamina=15;p.kit.bag.push(8);advance(s,50,[[1,'gel']])
  assert.ok(p.stamina>=60&&p.stamina<=61)
  const normal=structuredClone(s);p.kit.visor=127
  for(const state of [normal,s])advance(state,50,[[1,'',{x:1,run:true}]])
  assert.ok(p.stamina>normal.people[0].stamina)
  for(const field of ['food','water']){
    assert.ok(!(field in p));assert.ok(!(field in driver.project(s,1).me))
  }
})

test('独立新档往返，废弃物品不能购买、携带、产出或进入配方',()=>{
  const v=fresh()
  assert.equal(v.schemaVersion,2);assert.deepEqual(readKit(v),v)
  assert.throws(()=>readKit({...v,schemaVersion:1}))
  assert.equal(validId(17),false);assert.throws(()=>transact(v,'buy',17))
  assert.equal(validKit({...v.kit,bag:[17]}),false);assert.throws(()=>readKit({...v,store:[17]}))
  assert.deepEqual(items.flatMap((it,id)=>it?.[1]==='补给'?[id]:[]),[6,7,8])
  const pool=[...market,...recipes.flat(),...crews.flatMap(c=>c.goods),...contracts.map(c=>c.item).filter(Boolean)]
  const rng=randomize(21)
  for(const m of zones.keys()){
    const map=region(m)
    for(const i of map.boxes.keys())pool.push(...cacheGoods(map,i,rng))
    for(const k of [0,1,2])pool.push(...spoils({kind:k,crew:m,boss:-1},rng))
  }
  assert.ok(pool.every(validId))
})
import {reticle} from './effects.js'
test('准星固定中心与四臂，连发、空仓、装填和命中只改变外围',()=>{
  for(const large of [false,true])for(const [refill,charge] of [[0,9],[0,0],[710,0],[935,3]]){
    for(const kind of [null,'hit','finish','guard']){
      const lines=[],dots=[]
      let path,rot=0
      const pen={save(){},restore(){},scale(x){assert.equal(x,large?1.34:1)},translate(x,y){assert.deepEqual([x,y],[56,56])},
        rotate(r){rot+=r},beginPath(){path=null},moveTo(x,y){path=[x,y]},lineTo(x,y){path.push(x,y)},
        stroke(){if(path)lines.push([rot,...path,this.lineWidth,this.strokeStyle])},
        ellipse(x,y,r){if(r<5)dots.push([x,y,r])},fill(){}}
      reticle(pen,{x:56,y:56},{tool:2,seat:1},{refill,charge},
        {kicks:new Map([[1,1.3]]),marker:kind?{kind,t:82}:null},large)
      assert.deepEqual(dots,[[0,0,4.4],[0,0,2.5]])
      for(const [width,color] of [[7,'#0a181e'],[3.4,'#ffffff']]){
        assert.deepEqual(lines.filter(l=>l[6]===color&&l[5]===width),
          [1,2,3,4].map(i=>[i*Math.PI/2,8,0,18,0,width,color]))
      }
    }
  }
})
test('正式客户端仅经宿主 SDK 读写个人进度，本机模拟和调试入口不入包',{skip:!existsSync('dist/release.json')},()=>{
  const pkg=JSON.parse(readFileSync('dist/release.json'))
  const client=pkg.files['client.js']
  assert.equal(pkg.compatibility.saveSchema,2)
  assert.ok(client.includes('marsh-kit')&&client.includes('nan.connect'))
  assert.doesNotMatch(client,/localStorage|sessionStorage|indexedDB|127\.0\.0\.1|marsh-run\.v[12]\./)
  assert.ok(pkg.files['index.html'].includes('id="sight"'))
  assert.deepEqual(Object.keys(pkg.files).sort(),['client.js','game.css','index.html'])
})
