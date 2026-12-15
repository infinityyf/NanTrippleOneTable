import test from 'node:test'
import assert from 'node:assert/strict'
import driver from './rules.js'
import {run} from './runtime.js'
import {create,begin,tick,advance} from './simulation.js'
import {emptyDrive,enqueue} from './drive.js'
import {track,frame,observe,forecast} from './motion.js'
import {W,STEP} from './gameplay.js'

const seats=[2,4]
function match(mapId=0){
  const s=create(seats,20,mapId)
  s.actors.length=2
  begin(s,Date.now())
  s.tick=0
  return s
}
function steps(s,n){while(n-->0)tick(s)}
const action=(seq,dir,opts={})=>({type:'drive',seq,dir,drop:false,...opts})
function drive(s,seq,dir,opts={},seat=2){
  s.drives??={}
  const c=s.drives[seat]??=emptyDrive()
  return enqueue(s,c,action(seq,dir,opts),s.clock)
}
test('同窗控制仅本人看到序号、待执行操作和回执，服务器恢复不丢队列',()=>{
  const s=match(),act=(state,seat,a)=>run(driver,{op:'act',state,seats,seat,action:a})
  const first=act(s,2,action(1,2,{drop:true}))
  assert.deepEqual(first.out,{private:true})
  assert.deepEqual(first.views[0],first.views[2])
  assert.equal(first.views[1].self.seq,1)
  assert.equal(first.views[1].self.applied,0)
  assert.deepEqual(first.views[0].bombs,[])
  const second=act(first.state,4,action(3,4))
  assert.deepEqual(second.views[1],first.views[1])
  assert.deepEqual(second.views[0],first.views[0])
  const restored=run(driver,{op:'project',state:JSON.parse(JSON.stringify(second.state)),seats})
  assert.deepEqual(restored.views,second.views)
  assert.equal(act(restored.state,4,action(2,2)).error.code,'SUPERSEDED')
  assert.equal(act(restored.state,4,action(3,2)).error.code,'SUPERSEDED')
  assert.equal(act(restored.state,2,{type:'input',dir:2,drop:false}).error.code,'INVALID')
  assert.equal(act(restored.state,null,action(1,1)).error.code,'SEAT')
  steps(restored.state,5)
  assert.equal(restored.state.bombs.length,1)
  assert.deepEqual(restored.state.actors.map(p=>p.pos),[1,163])
  assert.equal(driver.project(restored.state,4).self.applied,3)
  assert.ok(!driver.project(restored.state).self)
})
test('协议拒绝客户端坐标、时间、伪速度和非法方向，不因动作多而跑得更快',()=>{
  for(const bad of [{pos:1},{at:1000},{clock:0},{speed:3},{corner:7},{dir:-1},{tap:0},{seq:0},{seq:1.5}]){
    assert.equal(driver.action.safeParse(action(1,2,bad)).success,false)
  }
  const s=match()
  for(let i=1;i<=50;i++)drive(s,i,2)
  assert.equal(s.drives[2].queue.length,12)
  assert.equal(s.actors[0].pos,0)
  steps(s,2)
  assert.equal(s.actors[0].edge.part,2)
  assert.equal(s.actors[0].pos,0)
  tick(s)
  assert.equal(s.actors[0].pos,1)
})
test('按键后快速反向从格间折返，松开不补走旧方向，时钟停顿不追溯新方向',()=>{
  const s=match(),p=s.actors[0]
  s.map.fill('.');p.pos=7
  drive(s,1,2);steps(s,2)
  assert.equal(p.edge.part,2)
  drive(s,2,4);tick(s)
  assert.equal(p.edge.dir,4)
  assert.equal(p.edge.part,4)
  steps(s,6)
  assert.equal(p.pos,6)
  drive(s,3,0);steps(s,12)
  assert.equal(p.pos,6)
  enqueue(s,s.drives[2],action(4,4),s.clock+400)
  steps(s,7)
  assert.equal(p.edge,undefined)
  tick(s)
  assert.equal(p.edge.part,1)
})
test('短按、合并短按均走一格，放弹不改变当前方向，失联自动停步',()=>{
  for(const merged of [true,false]){
    const s=match(),p=s.actors[0]
    s.map.fill('.')
    if(!merged)drive(s,1,2)
    drive(s,2,0,merged?{tap:2}:{})
    steps(s,13)
    assert.equal(p.pos,1)
    drive(s,3,2);steps(s,5);drive(s,4,2,{drop:true})
    steps(s,5)
    assert.equal(s.bombs[0].pos,2)
    assert.equal(p.pos,3)
    steps(s,22)
    const end=p.pos
    steps(s,10)
    assert.equal(p.pos,end)
    assert.ok(end<=6)
  }
})
test('格间新障碍打断，放下水弹可走出但不能折返穿过，进格触发拾取和伤害',()=>{
  const s=match(),p=s.actors[0]
  drive(s,1,2)
  tick(s)
  s.bombs.push({pos:1,seat:4,range:2,due:60})
  steps(s,4)
  assert.equal(p.pos,0)
  s.bombs=[]
  s.items=[{pos:1,kind:'capacity'}]
  s.waves=[{pos:1,seat:4,until:14}]
  drive(s,2,2,{drop:true});steps(s,4)
  assert.equal(p.pos,1)
  assert.equal(p.capacity,2)
  assert.equal(p.hp,2)
  drive(s,3,4);steps(s,6)
  assert.equal(p.pos,1)
})
test('贴墙预转不斜穿，传送带与冰面在手动时让行，松开恢复',()=>{
  const s=match(),p=s.actors[0]
  drive(s,1,2);steps(s,2);drive(s,2,3,{corner:2})
  steps(s,8)
  assert.equal(p.pos,2)
  steps(s,5)
  assert.equal(p.pos,2+W)
  const belt=match(1),b=belt.actors[0]
  b.pos=W*2+3;belt.map[W*2+1]='#'
  drive(belt,1,4);steps(belt,10)
  assert.equal(b.pos,W*2+2)
  drive(belt,2,0);steps(belt,5)
  assert.equal(b.pos,W*2+3)
  const ice=match(3),a=ice.actors[0]
  a.pos=W*3+7
  drive(ice,1,1);steps(ice,3)
  assert.equal(a.pos,W*2+7)
  drive(ice,2,0);steps(ice,3)
  assert.equal(a.pos,W+7)
})
test('传送门由权威结算，客户端不能预测穿越',()=>{
  const s=match(2),p=s.actors[0]
  p.pos=W+2
  drive(s,1,2)
  const v=driver.project(s,2)
  assert.deepEqual(forecast(v,v.actors[0],0,220,[]).target,[2,1])
  steps(s,5)
  assert.equal(p.pos,9*W+11)
  assert.equal(s.events.filter(e=>e.type==='warp').length,2)
})
test('长按 A 按格间速度持续左行，迟到的确认和新窗口不重播旧输入',()=>{
  const s=match(),p=s.actors[0]
  s.map.fill('.');p.pos=13
  const m=track(p,0),pending=[{...action(1,4),time:0}]
  let prev=13,at=0,v=driver.project(s,2)
  for(let t=10;t<=2000;t+=10){
    if(t===250||t===700||t===1150||t===1600){
      const seq=1+(t-250)/450
      drive(s,seq,4)
      advance(s,s.clock+t-at)
      at=t
      v=driver.project(s,2)
    }
    const [x,y]=frame(m,v,v.actors[0],t,{dir:4,inputs:pending,at})
    assert.equal(y,0)
    assert.ok(x<prev&&prev-x<=.06)
    prev=x
  }
  assert.ok(prev<5.4)
})
test('未确认方向按序重放，过期方向跳过，预测不能修改公开快照',()=>{
  const s=match()
  s.map.fill('.');s.actors[0].pos=7
  drive(s,3,2)
  const v=driver.project(s,2),p=v.actors[0],before=JSON.stringify(v)
  const inputs=[{...action(2,4),time:0},{...action(4,4),time:100}]
  assert.deepEqual(forecast(v,p,0,100,inputs).target,[7.4,0])
  assert.deepEqual(forecast(v,p,0,200,inputs).target,[7,0])
  assert.equal(JSON.stringify(v),before)
  const m=track(p,0)
  m.drawn=[7.4,0]
  for(let t=120;t<=400;t+=10){
    const old=m.drawn[0]
    assert.ok(frame(m,v,p,t,{dir:4,inputs,at:0})[0]<old)
  }
})
test('远端只插值已确认片段，跳过重复快照和星门，不对角穿墙',()=>{
  const p={pos:0},m=track(p,0),s={phase:'running',tick:0}
  p.pos=2;observe(m,p,200)
  assert.deepEqual(frame(m,s,p,300),[1,0])
  observe(m,p,300)
  assert.deepEqual(frame(m,s,p,400),[2,0])
  p.pos=17;observe(m,p,420,true)
  assert.deepEqual(frame(m,s,p,420),[2,1])
  p.pos=0;observe(m,p,500)
  assert.deepEqual(frame(m,s,p,500),[0,0])
})
test('公开时钟中断时保持有限预测，不因超时自动倒退，松手可恢复权威格位',()=>{
  const s=match(),p=s.actors[0]
  p.pos=12;s.map.fill('.')
  const v=driver.project(s,2),m=track(p,0),inputs=[{...action(1,4),time:0}]
  let last=12
  for(let t=10;t<=1600;t+=10){
    const [x]=frame(m,v,p,t,{dir:4,inputs,at:0})
    assert.ok(x<=last&&x>=9.39)
    last=x
  }
  assert.ok(last<10)
  for(let t=1610;t<=2100;t+=10)frame(m,v,p,t,{dir:0,inputs:[],at:0})
  assert.deepEqual(m.drawn,[12,0])
})
test('私密入队时间支持有限前推，重复确认不会延长按键或穿过新水弹',()=>{
  const s=match(),p=s.actors[0]
  s.map.fill('.');p.pos=10
  drive(s,1,4)
  enqueue(s,s.drives[2],action(2,4),s.clock+14*STEP)
  const v=driver.project(s,2)
  const m=track(p,0)
  for(let t=10;t<=760;t+=10)frame(m,v,p,t,{dir:4,inputs:[],at:0})
  assert.ok(m.drawn[0]<7.1)
  const end=forecast(v,p,0,1500,[]).target
  assert.deepEqual(end,forecast(v,p,0,900,[]).target)
  v.bombs=[{seat:4,pos:9,range:1,due:100}]
  assert.deepEqual(frame(m,v,p,770,{dir:4,inputs:[],at:0}),[10,0])
})

test('权威帧同时处理多人输入，未提交的步数有限，异常、乱序及重复动作相互隔离',()=>{
  let state=match()
  state.map.fill('.')
  const send=(seat,a)=>({seat,received:state.clock+12,action:a})
  const frame=(inputs=[],ticks=1)=>{
    const result=run(driver,{op:'frame',state,seats,inputs,now:state.clock+ticks*STEP})
    state=result.state
    return result
  }
  const r=frame([send(2,action(1,2,{step:999})),send(2,action(2,9)),send(4,action(1,4,{drop:true}))])
  assert.equal(r.views[1].self.queue[0].at,3)
  assert.equal(r.views[2].self.applied,1)
  assert.ok(!r.views[0].self)
  assert.equal(state.bombs.length,1)
  assert.ok(!state.actors[0].edge)
  frame([send(4,action(1,2)),send(2,action(1,4))],2)
  assert.equal(state.actors[0].edge.part,1)
  assert.equal(state.actors[1].edge.dir,4)
  assert.equal(state.bombs.length,1)
  frame([send(2,action(2,0,{brake:true})),send(4,action(2,0,{brake:true}))])
  const frozen=state.actors.map(p=>structuredClone(p.edge))
  frame([],8)
  assert.deepEqual(state.actors.map(p=>p.edge),frozen)
  assert.equal(state.actors[0].pos,0)
  assert.equal(state.actors[1].pos,163)
  frame([send(2,action(3,3))],3)
  assert.equal(state.actors[0].edge.dir,3)
  assert.equal(state.actors[0].edge.from,0)
})

test('普通地面各个格间相位松键不补步、不回吸，放弹按真实占格执行',()=>{
  for(let t=1;t<=9;t++){
    const s=match(),p=s.actors[0]
    s.map.fill('.')
    drive(s,1,2);steps(s,t)
    const before=structuredClone(p)
    drive(s,2,0,{brake:true})
    steps(s,4)
    assert.equal(p.pos,before.pos)
    assert.deepEqual(p.edge,before.edge)
    drive(s,3,0,{drop:true});tick(s)
    assert.equal(s.bombs[0].pos,before.pos)
    assert.deepEqual(p.edge,before.edge)
  }
})

test('无人发动作时实时帧也会完成倒数、到期伤害及结算',()=>{
  const setup=driver.setup({seats})
  assert.deepEqual(driver.frame(setup,{inputs:[],now:10}),{})
  assert.deepEqual(driver.reduce(setup,{seat:2,hostSeat:2,action:{type:'start',fill:false}}),{running:true})
  const step=()=>driver.frame(setup,{inputs:[],now:setup.clock+STEP*25})
  step();step()
  assert.equal(setup.tick,0)
  setup.actors[0].hp=1
  setup.bombs.push({seat:4,pos:0,range:1,due:1})
  const result=step()
  assert.equal(setup.phase,'over')
  assert.equal(result.scores.length,2)
  assert.equal(setup.actors[0].hp,0)
})
