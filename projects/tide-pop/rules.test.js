import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import driver from './rules.js'
import {run} from './runtime.js'
import {next,W,H,FUSE,LIMIT,footprint,upgrades} from './gameplay.js'
import {track,observe,frame} from './motion.js'
import {create,begin,input,control,tick,advance,scores} from './simulation.js'
import {Room} from './room.js'
import {user,avatarSkin} from './identity.js'
test('玩家按席位匹配，头像零值及完整 ID 保留，同一头像换座不变',()=>{
  const players=[{seat:2,id:'s2',avatar:6},{seat:4,id:'s4',avatar:0}]
  const view={players,me:{seat:null,avatar:1}}
  assert.equal(user(view,{seat:4}).id,'s4')
  assert.equal(user(view,{seat:4}).avatar,0)
  view.me={seat:2,id:'game-22',avatar:0}
  assert.equal(user(view,{seat:2}).id,'game-22')
  assert.equal(avatarSkin(user(view,{seat:2}).avatar),avatarSkin(user(view,{seat:4}).avatar))
})
const match=()=>{
  const s=create([1,4],23)
  s.actors=s.actors.slice(0,2)
  begin(s,Date.now())
  s.tick=0
  return s
}
function steps(s,n){for(let i=0;i<n;i++)tick(s)}
test('实际席位与观众投影，不泄露掉落、时钟、随机数或后续意图',()=>{
  const seats=[2,4,8,12]
  const data=run(driver,{op:'setup',seats})
  assert.deepEqual(data.views[0].actors.map(p=>p.seat),seats)
  assert.equal(data.views.length,5)
  assert.ok(Object.keys(data.state.hidden).length)
  for(const view of data.views){
    assert.deepEqual(view,data.views[0])
    for(const k of ['hidden','clock','seed'])assert.ok(!(k in view))
    for(const p of view.actors)assert.ok(!('direction' in p || 'botAt' in p))
  }
  assert.deepEqual(run(driver,{op:'project',seats,state:JSON.parse(JSON.stringify(data.state))}).views,data.views)
})
test('拒绝人数、席位、未知动作及客户端时间和坐标',()=>{
  for(const seats of [[],[2,2],[1,2,3,4,5],[0],[4,1]])assert.throws(()=>driver.setup({seats}))
  for(const action of [{type:'input',dir:9,drop:true},{type:'input',dir:2,drop:true,pos:8},{type:'pulse',clock:123},{type:'reset'}])
    assert.equal(driver.action.safeParse(action).success,false)
})
test('仅首位玩家可开局，单人有电脑，真人可以选择纯双人',()=>{
  const seats=[2,4],state=driver.setup({seats})
  const act=seat=>run(driver,{op:'act',seats,state,seat,action:{type:'start',fill:false}})
  for(const seat of [4,null,1,-3])assert.ok(act(seat).error)
  const res=act(2)
  assert.equal(res.state.actors.length,2)
  assert.equal(res.state.phase,'running')
  assert.equal(state.phase,'waiting')
  assert.equal(driver.setup({seats:[3]}).actors.length,4)
})
test('边缘无环绕，硬墙阻断，箱子只挡住当次水浪',()=>{
  assert.equal(next(14,2),-1)
  assert.equal(next(15,4),-1)
  assert.equal(next(W*H-1,3),-1)
  assert.equal(next(0,1),-1)
  const s=match()
  assert.deepEqual(footprint(s.map,1,6).sort((a,b)=>a-b),[0,1,2,3])
  assert.ok(s.items.every(i=>s.map[i.pos]==='.'))
})
test('首个合法方向当次结算，持续转向不能绕过冷却，排队的短按只走一步',()=>{
  const s=match(),p=s.actors[0]
  const move=(dir,once=false)=>input(s,p,{dir,drop:false,once})
  move(2)
  assert.deepEqual([p.pos,p.moveAt,p.tap],[1,5,0])
  for(let i=0;i<10;i++)move(4)
  assert.equal(p.pos,1)
  move(4,true)
  steps(s,4)
  assert.equal(p.pos,1)
  tick(s)
  assert.equal(p.pos,0)
  move(2,true)
  steps(s,15)
  assert.equal(p.pos,1)
  assert.equal(p.direction,0)
  assert.equal(p.tap,0)
})
test('输入到达即结算碰撞、放弹和水浪伤害，倒计时与终局拒绝移动',()=>{
  const s=match(),p=s.actors[0]
  s.tick=-1
  input(s,p,{dir:2,drop:true})
  assert.deepEqual([p.pos,s.bombs.length],[0,0])
  s.tick=0
  input(s,p,{dir:4,drop:false})
  assert.equal(p.pos,0)
  p.hp=1
  s.waves.push({pos:1,seat:4,until:7})
  input(s,p,{dir:2,drop:true})
  assert.deepEqual([s.bombs[0].pos,p.pos,p.hp,s.phase],[0,1,0,'over'])
  assert.equal(s.actors[1].hits,1)
  input(s,s.actors[1],{dir:4,drop:true})
  assert.equal(s.bombs.length,1)
})
test('并发短按仅暂存各席意图，不改变公开视图，下一步同时结算',()=>{
  const seats=[1,4],s=match(),initial=driver.project(s)
  const tap=(state,seat,dir)=>run(driver,{op:'act',seats,seat,state,action:{type:'tap',dir}})
  assert.equal(tap(s,null,1).error.code,'SEAT')
  assert.equal(tap(s,1,0).error.code,'INVALID')
  assert.equal(tap({...s,tick:-2},1,2).error.code,'WAIT')
  const first=tap(s,1,2),second=tap(first.state,4,4)
  for(const result of [first,second]){
    assert.equal(result.out.private,true)
    for(const view of result.views)assert.deepEqual(view,initial)
  }
  steps(second.state,12)
  assert.deepEqual(second.state.actors.map(p=>p.pos),[1,163])
})
test('本机只提前一格，确认不中断，拒绝平滑归位，墙和水弹不穿越',()=>{
  const s=driver.project(match()),p=s.actors[0],m=track(p.pos)
  const saved=JSON.stringify(s)
  frame(m,s,p,0,4)
  assert.deepEqual(frame(m,s,p,20,4),[0,0])
  frame(m,s,p,30,2)
  assert.deepEqual(frame(m,s,p,155,2),[.5,0])
  assert.deepEqual(frame(m,s,p,370,2),[1,0])
  assert.equal(JSON.stringify(s),saved)
  p.pos=1
  observe(m,p,380)
  assert.deepEqual(frame(m,s,p,380,2),[1,0])
  assert.deepEqual(frame(m,s,p,505,2),[1.5,0])
  assert.deepEqual(frame(m,s,p,1120,2),[2,0])
  assert.deepEqual(frame(m,s,p,1230,2),[2,0])
  frame(m,s,p,1240,0)
  assert.deepEqual(frame(m,s,p,1340,0),[1,0])
  s.bombs.push({pos:2})
  frame(m,s,p,1350,2)
  assert.deepEqual(frame(m,s,p,1400,2),[1,0])
  observe(m,{pos:164},1420,true)
  assert.deepEqual(frame(m,s,p,1420),[14,10])
})
test('确认到达后沿用原始起步时间，远端跳过一格仍连续移动',()=>{
  const s=driver.project(match()),p=s.actors[0],m=track(p.pos)
  frame(m,s,p,20,2)
  p.pos=1
  observe(m,p,120)
  assert.deepEqual(frame(m,s,p,145),[.5,0])
  assert.deepEqual(frame(m,s,p,270),[1,0])
  const remote=track(0)
  observe(remote,{...p,pos:2},300)
  assert.deepEqual(frame(remote,s,p,400),[1,0])
  assert.deepEqual(frame(remote,s,p,500),[2,0])
})
test('短按只走一格，连续输入受移速限制，失联自动停止',()=>{
  const s=match(),p=s.actors[0]
  control(s,p,2,false,true);control(s,p,0,false);steps(s,6)
  assert.equal(p.pos,1)
  control(s,p,2,false);tick(s)
  assert.equal(p.pos,2)
  control(s,p,3,false);tick(s)
  assert.equal(p.pos,2)
  steps(s,26)
  const pos=p.pos
  steps(s,10)
  assert.equal(p.pos,pos)
})
test('放下水弹可以走出，无法穿过，消耗弹量，到期恢复',()=>{
  const s=match(),p=s.actors[0]
  control(s,p,2,true);tick(s)
  assert.equal(p.pos,1)
  control(s,p,4,true);steps(s,6)
  assert.equal(s.bombs.length,1)
  assert.equal(p.pos,1)
  steps(s,FUSE-8)
  assert.equal(p.hp,3)
  tick(s)
  assert.equal(p.hp,2)
  assert.equal(s.bombs.length,0)
  steps(s,10)
  assert.equal(p.hp,2)
  control(s,p,0,true)
  assert.equal(s.bombs.length,1)
})
test('连锁爆开、遮挡、固定掉落和积分，每处障碍只结算一次',()=>{
  const s=match()
  s.bombs=[{pos:0,due:1,seat:1,range:2},{pos:2,due:40,seat:4,range:4}]
  tick(s)
  assert.equal(s.bombs.length,0)
  assert.equal(s.events.filter(e=>e.type==='burst').length,2)
  assert.equal(s.map[3],'.')
  assert.equal(s.items.filter(i=>i.pos===3&&i.kind==='capacity').length,1)
  assert.ok(!s.waves.some(w=>w.pos===4))
  assert.deepEqual(s.events.filter(e=>e.type==='break').map(e=>e.pos),[3,47])
  assert.equal(s.actors[1].hits,1)
  assert.equal(s.actors[1].points,2*10+100)
})
test('四种道具进格拾取，护盾一次抵挡，水浪不会逐帧扣血',()=>{
  for(const kind of upgrades){
    const s=match(),p=s.actors[0],old=p[kind]
    s.items.push({kind,pos:1})
    control(s,p,2,false);tick(s);control(s,p,0,false)
    assert.equal(p[kind],kind==='shield'?true:old+1)
    assert.equal(p.points,20)
    s.bombs.push({due:2,pos:0,range:2,seat:4})
    steps(s,15)
    assert.equal(p.shield,false)
    assert.equal(p.hp,kind==='shield'?3:2)
    assert.equal(s.actors[1].hits,kind==='shield'?0:1)
  }
})
test('三分钟与淘汰结算，已结束局不能继续操作',()=>{
  const s=match()
  s.tick=LIMIT-1
  s.actors[0].points=40
  tick(s)
  assert.equal(s.phase,'over')
  assert.deepEqual(scores(s),[30040,30000])
  assert.throws(()=>driver.reduce(s,{seat:1,action:{type:'pulse'}}))
  const end=match()
  end.actors[0].hp=1
  end.bombs.push({due:1,pos:0,range:2,seat:4})
  tick(end)
  assert.equal(end.phase,'over')
  assert.deepEqual(scores(end),[0,30250])
})
test('服务端计时，同一时间不重复推进，长时间断线限制追帧',()=>{
  const s=match(),now=s.clock
  advance(s,now+251)
  advance(s,now+251)
  assert.equal(s.tick,5)
  advance(s,now+999999)
  assert.equal(s.tick,35)
})
test('房间邀请、满员旁观、回执去重、旧窗口与控制权交接',()=>{
  const r=new Room('demo',{}),key=randomUUID()
  const clients=[r.join({},key),...Array.from({length:4},()=>r.join({},randomUUID()))]
  const [first,,,,spec]=clients
  assert.equal(r.view(spec).me.seat,null)
  assert.equal(r.view(first).me.avatar,0)
  assert.equal(r.view(first).players.length,4)
  const start={action:{type:'start',fill:false},window:r.window,commandId:randomUUID()}
  assert.equal(r.call(spec,'act',start).error.code,'SEAT')
  const ack=r.call(first,'act',start)
  assert.ok(ack.result)
  assert.deepEqual(r.call(first,'act',start),ack)
  assert.deepEqual(r.call(first,'receipt',start),ack)
  assert.equal(r.call(first,'act',{...start,commandId:randomUUID()}).error.code,'STALE_WINDOW')
  const second=r.join({},key)
  assert.equal(r.view(first).canAct,false)
  assert.equal(r.call(first,'act',start).error.code,'CONTROL_LOST')
  r.leave(first)
  assert.deepEqual(r.call(second,'receipt',start),ack)
  assert.equal(r.view(second).me.id,'T1001')
  assert.equal(r.view(second).canAct,true)
  assert.equal(r.view(r.join({},randomUUID())).me.seat,null)
})
test('同房两端并行放弹，重复动作无副作用，重连和再战',()=>{
  const r=new Room('demo',{}),key=randomUUID(),a=r.join({},key),b=r.join({},randomUUID())
  const send=(who,action)=>r.call(who,'act',{window:r.window,commandId:randomUUID(),action})
  send(a,{type:'start',fill:false})
  r.state.tick=0
  const cmd={action:{type:'input',dir:2,drop:true},window:r.window,commandId:randomUUID()}
  const ack=r.call(a,'act',cmd)
  send(b,{type:'input',dir:4,drop:true})
  tick(r.state)
  assert.deepEqual(ack,r.call(a,'act',cmd))
  assert.equal(r.state.bombs.length,2)
  r.leave(a)
  const c=r.join({},key)
  assert.deepEqual(r.view(b).data,r.view(c).data)
  r.state.tick=LIMIT-1
  tick(r.state)
  assert.equal(r.view(b).results.length,2)
  const old=r.matchId
  r.call(c,'back',{})
  assert.notEqual(r.matchId,old)
  assert.equal(r.view(b).data.phase,'waiting')
})
test('电脑能主动破箱、拾取和避险，完整对局有界且可序列化',()=>{
  for(const seed of [7,31,810]){
    const s=create([4],seed)
    begin(s,1)
    for(let i=0;i<LIMIT+55;i++){
      tick(s)
      if(i%61===0)driver.view.parse(driver.project(s,null))
      if(s.phase==='over')break
    }
    assert.equal(s.phase,'over')
    assert.ok(s.actors.some(p=>p.seat<0&&p.points>0))
    assert.ok(s.actors.some(p=>p.capacity>1||p.speed>1||p.range>2))
    assert.ok(Buffer.byteLength(JSON.stringify(s))<512*1024)
  }
})

import {maps,beltDir,ventWarning,ventActive} from './maps.js'
const tile=(x,y)=>y*W+x
function stage(id){
  const s=create([2,4],29,id)
  s.actors=s.actors.slice(0,2)
  begin(s,Date.now())
  s.tick=0
  return s
}
test('20 张独立布局，四角可退，障碍清除后全图连通，通道和奖励合法',()=>{
  assert.equal(maps.length,20)
  for(const key of ['grid','name'])assert.equal(new Set(maps.map(m=>m[key])).size,20)
  for(const [id,m] of maps.entries()){
    assert.equal(m.grid.length,W*H)
    assert.match(m.grid,/^[.xo#]+$/)
    const reachable=new Set([0])
    for(const n of reachable)for(let d=1;d<=4;d++){
      const to=next(n,d)
      if(to>=0&&m.grid[to]!=='#')reachable.add(to)
    }
    assert.equal(reachable.size,m.grid.replaceAll('#','').length,m.name)
    for(const dx of [0,W-1])for(const dy of [0,H-1]){
      for(const [x,y] of [[0,0],[1,0],[0,1],[2,0],[0,2]]){
        const n=tile(Math.abs(dx-x),Math.abs(dy-y))
        assert.equal(m.grid[n],'.',m.name+' corner '+n)
        assert.equal(m.floor[n],'.',m.name+' mechanism near spawn')
      }
    }
    for(const {pos,c} of m.pads){
      assert.equal(m.grid[pos],'.')
      if(beltDir[c])assert.equal(m.grid[next(pos,beltDir[c])],'.')
      if(c==='A'||c==='B'){
        assert.notEqual(m.links[pos],pos)
        assert.equal(m.links[m.links[pos]],pos)
        assert.equal(m.floor[m.links[pos]],c)
      }
    }
    const s=create([1],14,id)
    assert.equal(s.items.length,5)
    for(const {pos} of s.items)assert.equal(m.grid[pos]+m.floor[pos],'..')
    for(const pos of Object.keys(s.hidden))assert.ok('ox'.includes(m.grid[pos]))
  }
})
test('房主才能选图，开局锁图，重复回执、旁观、刷新和再战保持一致',()=>{
  const room=new Room('map-test',{})
  const a=room.join({},randomUUID()),b=room.join({},randomUUID())
  const cmd={action:{type:'map',mapId:19},window:room.window,commandId:randomUUID()}
  assert.equal(room.call(b,'act',cmd).error.code,'MAP_LOCKED')
  const ack=room.call(a,'act',cmd)
  assert.equal(ack.result.window,cmd.window+1)
  assert.deepEqual(room.call(a,'act',cmd),ack)
  assert.equal(room.view(b).data.mapId,19)
  assert.equal(room.view(b).data.map,maps[19].grid)
  const start={action:{type:'start',fill:false},window:room.window,commandId:randomUUID()}
  assert.ok(room.call(a,'act',start).result)
  const spec=room.join({},randomUUID())
  assert.equal(room.view(spec).data.mapId,19)
  const change={...cmd,window:room.window,commandId:randomUUID()}
  assert.equal(room.call(spec,'act',change).error.code,'SEAT')
  assert.equal(room.call(a,'act',change).error.code,'MAP_LOCKED')
  room.state.tick=LIMIT-1
  tick(room.state)
  room.call(a,'back',{})
  assert.equal(room.view(a).data.mapId,19)
  for(const mapId of [-1,20,1.5,'1',null])assert.equal(driver.action.safeParse({type:'map',mapId}).success,false)
})
test('传送带推动角色和水弹，允许侧出，运送时不重置引爆时间或叠弹',()=>{
  const s=stage(1),p=s.actors[0]
  p.pos=tile(2,2)
  control(s,p,0,true)
  tick(s)
  assert.equal(p.pos,tile(3,2))
  steps(s,4)
  assert.equal(s.bombs[0].pos,tile(3,2))
  assert.equal(s.bombs[0].due,FUSE)
  s.bombs.push({pos:tile(4,2),seat:4,range:2,due:60})
  s.map[tile(3,3)]='.'
  control(s,p,3,false)
  tick(s)
  assert.equal(p.pos,tile(3,3))
  steps(s,4)
  assert.equal(s.bombs[0].pos,tile(3,2))
  assert.equal(s.bombs[1].pos,tile(5,2))
})
test('星门只在入格瞬移一次，堵塞出口时留在入口，传送后能被出口水浪击中',()=>{
  const src=tile(3,1),dest=tile(11,9)
  for(const mode of ['free','blocked','wet']){
    const s=stage(2),p=s.actors[0]
    p.pos=src-1
    if(mode==='blocked')s.bombs.push({pos:dest,seat:4,range:2,due:40})
    if(mode==='wet')s.waves.push({pos:dest,seat:4,until:6})
    control(s,p,2,false);tick(s);control(s,p,0,false);steps(s,8)
    assert.equal(p.pos,mode==='blocked'?src:dest)
    assert.equal(p.hp,mode==='wet'?2:3)
    assert.equal(s.events.filter(e=>e.type==='warp').length,mode==='blocked'?0:2)
  }
})
test('冰面保持方向，遇水弹停下，泥潭与加速板只影响当前步长',()=>{
  const s=stage(3),p=s.actors[0]
  p.pos=tile(7,0)
  control(s,p,3,false);tick(s);control(s,p,0,false)
  assert.equal(p.moveTicks,3)
  steps(s,9)
  assert.equal(p.pos,tile(7,4))
  s.bombs.push({pos:tile(7,5),seat:4,range:2,due:50})
  steps(s,6)
  assert.equal(p.pos,tile(7,4))
  assert.equal(p.glide,0)
  for(const [id,x,y,ticks]of [[4,3,2,8],[6,2,1,2]]){
    const a=stage(id),q=a.actors[0]
    q.pos=tile(x,y-1)
    control(a,q,3,false);tick(a)
    assert.equal(q.moveAt,a.tick+ticks)
    assert.equal(q.speed,1)
  }
})
test('喷泉预警、喷发、护盾、连锁与中立伤害计分',()=>{
  assert.equal(ventWarning(49),false)
  assert.ok(ventWarning(50)&&ventWarning(69)&&ventActive(70)&&!ventActive(80))
  const s=stage(5),[a,b]=s.actors
  s.tick=68
  a.pos=tile(2,2);b.pos=tile(12,2);b.shield=true
  tick(s)
  assert.equal(a.hp,3)
  tick(s)
  assert.equal(a.hp,2)
  assert.equal(b.shield,false)
  assert.deepEqual(scores(s),[20000,30000])
  const spot=tile(7,5)
  s.bombs.push({pos:spot,range:1,seat:2,due:105})
  tick(s)
  assert.equal(s.bombs.length,0)
  assert.ok(s.events.some(e=>e.type==='burst'&&e.pos===spot))
})
test('20 图电脑对局推进至结算，所有快照可验证并从 JSON 恢复',()=>{
  for(const [id,m] of maps.entries()){
    let s=create([2],231,id)
    begin(s,0)
    for(let i=0;i<LIMIT+51&&s.phase==='running';i++){
      tick(s)
      if(i%100===0){
        const data=driver.view.parse(driver.project(s,null))
        assert.equal(data.mapId,id)
        assert.ok(data.actors.every(a=>s.map[a.pos]==='.'))
        assert.equal(new Set(s.bombs.map(b=>b.pos)).size,s.bombs.length)
        s=JSON.parse(JSON.stringify(s))
      }
    }
    assert.equal(s.phase,'over',m.name)
    assert.ok(s.actors.some(a=>a.points>0),m.name)
  }
})
test('D 切 A 时不补走旧方向，长按逐格向左，松开不补步',()=>{
  for(const delay of [260,370,810,1400]){
    const s=match(),p=s.actors[0]
    s.map.fill('.');s.items=[];p.pos=10
    input(s,p,{dir:2,drop:false})
    assert.equal(p.pos,11)
    s.clock=Date.now()-delay
    driver.reduce(s,{seat:1,action:{type:'input',dir:4,drop:false}})
    assert.deepEqual([p.pos,p.face],[10,4])
    for(let i=0;i<3;i++){
      steps(s,5)
      assert.equal(p.pos,9-i)
    }
    s.clock=Date.now()-360
    driver.reduce(s,{seat:1,action:{type:'input',dir:0,drop:false}})
    steps(s,10)
    assert.equal(p.pos,7)
  }
})
test('同窗口转向和松键只写本席，短按可被新方向取代，连续方向会超时停止',()=>{
  const s=match(),p=s.actors[0]
  s.map.fill('.');s.items=[];p.pos=9
  const original=driver.project(s)
  function act(type,dir){
    assert.equal(driver.reduce(s,{seat:1,action:{type,dir}}).private,true)
  }
  act('tap',2);act('steer',4)
  assert.deepEqual(driver.project(s),original)
  steps(s,6)
  assert.equal(p.pos,7)
  act('steer',0)
  steps(s,8)
  assert.equal(p.pos,7)
  act('steer',4)
  steps(s,30)
  assert.equal(p.pos,3)
  steps(s,10)
  assert.equal(p.pos,3)
  for(const bad of [-1,5,1.5,null])assert.ok(!driver.action.safeParse({type:'steer',dir:bad}).success)
  assert.ok(!driver.action.safeParse({type:'steer',dir:2,drop:true}).success)
})
test('长按 A 超过 720ms 不向右回弹，遇到新障碍或释放后以服务器为准',()=>{
  const s=driver.project(match()),p=s.actors[0]
  p.pos=2
  const m=track(2)
  let x=2
  for(let now=0;now<=1650;now+=25){
    const [next]=frame(m,s,p,now,4)
    assert.ok(next<=x&&next>=1)
    x=next
  }
  assert.equal(x,1)
  p.pos=1;observe(m,p,1670)
  frame(m,s,p,1670,4)
  assert.equal(frame(m,s,p,1920,4)[0],0)
  s.bombs.push({pos:0})
  frame(m,s,p,1930,4)
  assert.equal(frame(m,s,p,2040,4)[0],1)
})
test('传送带和冰面可逆行、受阻不反推，松键恢复地形',()=>{
  const s=stage(1),p=s.actors[0]
  p.pos=tile(3,2)
  input(s,p,{dir:4,drop:false})
  assert.equal(p.pos,tile(2,2))
  s.map[tile(1,2)]='#'
  steps(s,6)
  assert.equal(p.pos,tile(2,2))
  input(s,p,{dir:0,drop:false})
  tick(s)
  assert.equal(p.pos,tile(3,2))
  const ice=stage(3),a=ice.actors[0]
  a.pos=tile(7,3);a.glide=3
  input(ice,a,{dir:1,drop:false})
  assert.deepEqual([a.pos,a.glide],[tile(7,2),1])
  input(ice,a,{dir:0,drop:false})
  steps(ice,3)
  assert.equal(a.pos,tile(7,1))
})

test('换向后迟到的反向确认不会把本机拉回，远端仍按实际位置播放',()=>{
  for(const [dir,end] of [[4,1],[1,W]]){
    const s=driver.project(match()),p=s.actors[0],m=track(0),remote=track(0)
    const axis=dir===4?0:1
    frame(m,s,p,0,dir===4?2:3)
    frame(m,s,p,250,dir===4?2:3)
    frame(m,s,p,270,dir)
    let last=frame(m,s,p,340,dir)[axis]
    assert.ok(last>0&&last<1)
    p.pos=end
    observe(m,p,342)
    observe(remote,p,342)
    for(let now=350;now<=1100;now+=10){
      const pos=frame(m,s,p,now,dir)[axis]
      assert.ok(pos<=last&&pos>=0)
      last=pos
    }
    assert.equal(last,0)
    assert.equal(frame(remote,s,p,1100)[axis],1)
    assert.equal(p.pos,end)
    p.pos=0
    observe(m,p,1110)
    assert.equal(frame(m,s,p,1120,dir)[axis],0)
  }
})

test('预按垂直方向可再直走一格到路口后转弯，未松键也不重复拐弯',()=>{
  for(const [dir,corner,start,via,exit] of [[3,2,1,2,W+2],[1,4,163,162,162-W]]){
    const s=match(),p=s.actors[0]
    Object.assign(p,{pos:start,face:corner,moveAt:1})
    const action={type:'steer',dir,corner}
    assert.ok(driver.action.safeParse(action).success)
    const view=driver.project(s),local=view.actors[0],m=track(start)
    frame(m,view,local,0,dir,corner)
    assert.equal(m.target,via)
    driver.reduce(s,{seat:1,action})
    assert.deepEqual(driver.project(s),view)
    tick(s)
    assert.equal(p.pos,via)
    steps(s,5)
    assert.equal(p.pos,exit)
    assert.equal(p.face,dir)
  }
})
test('提前转弯不能穿过水弹或墙体，也不允许相反方向或单键带动',()=>{
  for(const mode of ['bomb','wall','exit','opposite','single','stop']){
    const s=match(),p=s.actors[0]
    Object.assign(p,{pos:1,face:2,moveAt:1})
    if(mode==='bomb')s.bombs.push({seat:4,pos:2,range:1,due:50})
    if(mode==='wall')s.map[2]='#'
    if(mode==='exit')s.map[W+2]='#'
    if(mode==='opposite')s.map[0]='#'
    input(s,p,{dir:mode==='opposite'?4:3,corner:mode==='single'?0:2,drop:false})
    if(mode==='stop')input(s,p,{dir:0,drop:false})
    steps(s,8)
    assert.equal(p.pos,1,mode)
  }
  for(const corner of [0,5,1.5,'4'])assert.ok(!driver.action.safeParse({type:'steer',dir:2,corner}).success)
})
test('转向时先走完尚未确认的一段，到路口再转，不斜穿墙角',()=>{
  const s=driver.project(match()),p=s.actors[0],m=track(1)
  Object.assign(p,{pos:1,face:2,moveAt:1})
  frame(m,s,p,0,2)
  for(let t=150;t<=300;t+=10)assert.deepEqual(frame(m,s,p,t,3),[Math.min(2,1+t/250),0])
  p.pos=2
  observe(m,p,310)
  frame(m,s,p,310,3)
  assert.deepEqual(frame(m,s,p,435,3),[2,.5])
})

test('同窗口预按转向不吞掉已接受的直行首步，反向仍立即取消',()=>{
  for(const kind of ['public','private','reverse']){
    const s=match(),p=s.actors[1]
    const act=action=>driver.reduce(s,{seat:4,action})
    act({type:'tap',dir:4})
    if(kind==='reverse'){
      act({type:'steer',dir:2,corner:4})
      steps(s,8)
      assert.equal(p.pos,164)
      continue
    }
    if(kind==='public')act({type:'input',dir:1,drop:false,corner:4})
    else {act({type:'steer',dir:1,corner:4});tick(s)}
    assert.equal(p.pos,163)
    steps(s,5)
    assert.equal(p.pos,162)
    steps(s,5)
    assert.equal(p.pos,147)
  }
})

test('首席 AI 等待真人选图，指定的空席不自动补齐，实际席位能行动并计分',()=>{
  const seats=[1,4],bots=[1]
  const setup=run(driver,{op:'setup',seats,bots})
  assert.equal(run(driver,{op:'bot',seat:1,seats,view:setup.views[1]}).action,null)
  const map=run(driver,{op:'act',seats,state:setup.state,seat:4,action:{type:'map',mapId:2}})
  const r=run(driver,{op:'act',seats,state:map.state,seat:4,action:{type:'start',fill:true}})
  assert.deepEqual(r.views[0].actors.map(p=>p.seat),seats)
  assert.deepEqual(r.views[0].bots,bots)
  assert.equal(run(driver,{op:'bot',seats,seat:1,view:r.views[1]}).action.type,'pulse')
  const clone=structuredClone(r.state)
  clone.seed=987654;clone.hidden={}
  steps(r.state,80);steps(clone,80)
  assert.ok(r.state.actors[0].moveAt>0)
  assert.equal(r.state.actors[0].pos,clone.actors[0].pos)
  assert.deepEqual(r.state.bombs,clone.bombs)
  r.state.tick=LIMIT-1;r.state.clock=Date.now()-150
  const end=run(driver,{op:'act',seats,state:r.state,seat:1,action:{type:'pulse'}})
  assert.equal(end.out.scores.length,2)
  assert.deepEqual(end.out.scores,scores(end.state))
})
test('全机器人席位可自动开局，只有一个时钟发送者',()=>{
  const seats=[1,2,3,4],r=run(driver,{op:'setup',seats,bots:seats})
  const action=run(driver,{op:'bot',seats,seat:1,view:r.views[1]}).action
  assert.deepEqual(action,{type:'start',fill:false})
  const played=run(driver,{op:'act',seats,state:r.state,seat:1,action})
  assert.equal(run(driver,{op:'bot',seats,seat:2,view:played.views[2]}).action,null)
  steps(played.state,LIMIT+60)
  assert.equal(played.state.phase,'over')
  assert.ok(played.state.actors.every(a=>a.moveAt>0))
})
