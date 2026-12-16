import test from 'node:test'
import assert from 'node:assert/strict'
import driver from './rules.js'
import {fresh,pace} from './kit.js'
import {speed} from './world.js'
import {pack,unpack} from './containers.js'
import {inputPolicy,prediction,teammates} from './motion.js'

const action=(seq,x)=>({type:'move',seq,x,z:0,run:false,a:0,fire:false,op:'',index:0,target:0,rev:0})
function raid(map=0,seats=[1]){
  const s=driver.setup({seats})
  driver.reduce(s,{seat:1,action:{type:'select',map}})
  for(const seat of seats)driver.reduce(s,{seat,action:{type:'join',map,kit:fresh().kit}})
  return s
}
function lane(){
  const s=raid()
  s.enemies=[]
  Object.assign(s.people[0],{x:-47,z:-46})
  return s
}

test('移动只保活，方向、停止与交互及时发送，静止不发包',()=>{
  const policy=inputPolicy()
  const allow=(t,x,urgent=false)=>policy.admit(t,action(1,x),false,0,false,urgent)
  assert.equal(allow(0,0),false)
  for(let t=0;t<1000;t+=10)assert.equal(allow(t,1),t%100===0)
  assert.ok(allow(1000,-1)&&allow(1001,0)&&allow(1002,0,true))
  assert.equal(policy.active(),false)
  assert.equal(allow(1015,0),false)
  policy.reset()
  assert.equal(Array.from({length:50},(_,n)=>allow(n,1,true)).filter(Boolean).length,23)
  assert.ok(allow(55,0),'reserve capacity for a final stop')
})

test('同帧短按按服务器收包间隔移动，不重复计算，私密确认不进旁观视图',()=>{
  const s=lane(),p=s.people[0],x=p.x
  const inputs=[{seat:1,received:1010,action:action(1,1)},{seat:1,received:1035,action:action(2,0)}]
  driver.frame(s,{now:1050,inputs})
  assert.ok(Math.abs(p.x-x-speed(false,false)*pace(p.kit)*.025)<1e-8)
  const stop=p.x
  driver.frame(s,{now:1100,inputs})
  assert.equal(p.x,stop)
  const me=driver.project(s,1).me
  assert.equal(me.seq,2)
  assert.equal(me.motionMs,65)
  const guest=driver.project(s,null)
  assert.equal(guest.me,null)
  for(const key of ['seq','motionMs','dashX','dashZ'])assert.ok(!(key in guest.people[0]))
})

for(const [fps,delay,jitter] of [[60,40,25],[120,80,30]])test('有序抖动下连续前进、松手收敛 '+fps+' FPS',()=>{
  const s=lane(),policy=inputPolicy(),sim=prediction(),outgoing=[],incoming=[]
  let seq=0,tick=17,seed=0,x=-47
  const latency=()=>{
    seed=(1664525*seed+1013904223)>>>0
    return delay+(seed/4294967296*2-1)*jitter
  }
  let view=driver.project(s,1)
  sim.receive(view,view.people[0],0)
  for(let i=0;i<=fps*5;i++){
    const t=1000*i/fps
    while(tick<=t){
      const inputs=[]
      while(outgoing[0]?.received<=10000+tick)inputs.push(outgoing.shift())
      driver.frame(s,{now:10000+tick,inputs})
      incoming.push({time:Math.max(incoming.at(-1)?.time??0,tick+latency()),data:driver.project(s,1)})
      tick+=50
    }
    while(incoming[0]?.time<=t){
      view=incoming.shift().data
      sim.receive(view,view.people[0],t)
    }
    const a=action(seq+1,t>=100&&t<4050?1:0)
    if(policy.admit(t,a,false,0,false,false)){
      seq++
      sim.send(a,t)
      outgoing.push({received:Math.max(outgoing.at(-1)?.received??0,10000+t+latency()),seat:1,action:a})
    }
    const pose=sim.sample(view.people[0],t,0)
    if(t>650&&t<3800){
      assert.ok(pose.x>x,'steady movement never reverses')
      assert.ok(pose.x-x<speed(false,false)*2/fps,'no double stepping')
    }
    x=pose.x
  }
  assert.ok(seq<=41&&seq>=38)
  assert.equal(view.me.seq,seq)
  assert.ok(Math.abs(x-s.people[0].x)<.01)
})

test('换向当帧响应，失联最多外推 240 ms，重连接受权威位置，失去角色清空预测',()=>{
  const s=lane(),sim=prediction(),v=driver.project(s,1),p=v.people[0]
  sim.receive(v,p,1000)
  sim.send(action(1,1),1000)
  const right=sim.sample(p,1040,0)
  assert.ok(right.x>p.x)
  sim.send(action(2,-1),1040)
  assert.ok(sim.sample(p,1056,0).x<right.x)
  const frozen=sim.sample(p,1240,0)
  assert.equal(sim.sample(p,1700,0).x,frozen.x)
  sim.receive(v,p,1710)
  assert.equal(sim.sample(p,1711,0).x,p.x)
  sim.receive(v,{...p,mode:'down'},1730)
  assert.equal(sim.sample(p,1731,0),null)
  sim.reset()
  assert.equal(sim.sample(p,1800,0),null)
})

test('队友沿快照间插值，角度跨越正负 π，不延迟本人、不复活消失角色',()=>{
  const track=teammates()
  const feed=(time,x,a)=>{
    const people=[{seat:1,x,z:0,a,mode:'live'},{seat:2,x,z:0,a,mode:'live'}]
    track.receive({people,map:0,time},time)
    return people
  }
  track.sample(feed(0,0,3.1),1,0)
  track.sample(feed(50,.2,-3.1),1,50)
  const now=feed(100,.4,-3.05),[self,other]=track.sample(now,1,100)
  assert.equal(self,now[0])
  assert.ok(other.x>0&&other.x<.2&&Math.abs(other.a)>3)
  assert.deepEqual(track.sample(now.slice(0,1),1,104),[self])
  assert.equal(track.sample(feed(150,15,0),1,150)[1].x,15)
  assert.equal(track.sample(feed(800,2,0),1,800)[1].x,2)
  track.reset()
  assert.deepEqual(track.sample([],1,810),[])
})

test('六张地图四人状态无损压缩，保留随机内容、搜索进度与个人视图',()=>{
  for(let map=0;map<6;map++){
    const s=raid(map,[1,2,3,4])
    Object.assign(s.crates[0],{progress:.44,by:1})
    Object.assign(s.crates[1],{open:true,rev:3})
    s.crates[2].salvage=false
    s.crates[4].extra=123
    const snapshot=JSON.stringify(s),compact=pack(JSON.parse(snapshot))
    for(let i=0;i<3;i++)assert.deepEqual(compact.crates[i],s.crates[i])
    assert.ok(Array.isArray(compact.crates[3]))
    const bytes=JSON.stringify(compact)
    assert.ok(bytes.length<snapshot.length*.8)
    const recovered=unpack(JSON.parse(bytes))
    assert.deepEqual(recovered,JSON.parse(snapshot))
    for(const seat of [null,1,2,3,4])assert.deepEqual(driver.project(recovered,seat),driver.project(s,seat))
  }
})
