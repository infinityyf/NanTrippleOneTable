import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {createRoom} from './room.js'
import {run} from './runtime.js'
import driver,{createDriver} from './rules.js'
import {journey,featureText} from './atlas.js'
import {crossing,floors,goal,premium} from './maps.js'
import {maps,mapOf,player,rent,assets,activeSeat,controls} from './table.js'
import {landscape,animateMap} from './scenery.js'
import {batch} from './render.js'

const seats=[2,5,11]
function attempt(s,type,fields={},seat=activeSeat(s),dice=[1,2]){
  return run(createDriver(()=>dice),{op:'act',seats:s.players.map(p=>p.seat),seat,state:s,action:{type,...fields}})
}
function play(s,...args){
  const result=attempt(s,...args)
  assert.ok(!result.error,JSON.stringify(result.error))
  assert.deepEqual(result.views[0],result.views[1])
  assert.ok(!('deck' in result.views[0]))
  return result.state
}
function start(map,limit=0){
  const s=driver.setup({seats})
  s.chooser=s.turn=2
  return play(s,'start',{limit,map})
}
const mover=s=>player(s,s.turn)
function land(map,at,round=1){
  const s=start(map)
  s.round=round
  // One-step walking exercises landing rules without opening an earlier fork.
  mover(s).at=(at+s.lands.length-1)%s.lands.length
  mover(s).slow=1
  return play(s,'roll')
}
test('九张地图独立闭合，所有地产、路段、目标卡和路线的目的地均有效',()=>{
  assert.equal(Object.keys(maps).length,9)
  for(const map of Object.values(maps)){
    const {board,positions,cards,groups,roadLots}=map
    assert.equal(board.length,positions.length)
    assert.equal(new Set(positions.map(String)).size,board.length)
    assert.deepEqual(groups.flat().sort(),roadLots.flat().sort())
    assert.ok(roadLots.every(xs=>xs.length))
    assert.equal(board[map.JAIL].kind,'jail')
    assert.equal(board[map.START].kind,'start')
    for(const [i,[x,z]] of positions.entries()){
      const [u,v]=positions[(i+1)%board.length]
      assert.equal(Math.abs(u-x)+Math.abs(v-z),1,map.id)
      const b=board[i]
      assert.ok(b.name)
      if(b.price)assert.ok(groups[b.g].includes(i)&&roadLots[map.roadOf[i]].includes(i))
      if(b.kind==='feature')assert.ok(featureText(map,{map:map.id,round:1},i))
    }
    for(const card of cards)if(card.to!=null){
      assert.ok(card.to>=0&&board[card.to])
      assert.ok(card.text.includes(board[card.to].name))
    }
    for(let round=1;round<=4;round++)for(const at of map.gates){
      const edge=crossing(map,{map:map.id,round},at)
      if(edge)assert.equal(board[edge.to].kind,'lot')
    }
  }
})
test('仅开局选择者能预览和确定地图，换图重置资源，旧动作仍默认原城',()=>{
  let s={...driver.setup({seats,bots:[2]}),turn:2,chooser:5}
  assert.ok(attempt(s,'selectMap',{map:'farm'},2).error)
  assert.ok(attempt(s,'start',{map:'invalid',limit:0}).error)
  assert.ok(attempt(s,'selectMap',{map:'__proto__'}).error)
  s=play(s,'selectMap',{map:'island'})
  assert.ok(s.players.every(p=>p.cargo===1&&p.floors===0))
  s=play(s,'selectMap',{map:'park'})
  assert.ok(s.players.every(p=>p.cash===1000&&p.cargo===undefined&&p.floors===undefined))
  s=play(s,'start',{limit:20})
  assert.equal(s.map,'park')
  assert.equal(s.turn,2)
  assert.ok(attempt(s,'selectMap',{map:'farm'}).error)
  assert.ok(attempt(s,'mortgage',{at:31}).error)
  assert.ok(attempt(s,'offer',{give:[43],take:[],pay:0,ask:1,other:5}).error)
  const old=start('city')
  delete old.map
  assert.equal(driver.view.parse(driver.project(old)).map,'city')
  assert.equal(play(old,'roll').lands.length,34)
})
test('田埂保留余点，只能选路一次；收成有上限，售麦款按季节入账',()=>{
  let s=play(start('farm'),'roll',{},2,[2,3])
  assert.equal(s.phase,'route')
  assert.deepEqual(s.track,[1,2,3])
  assert.equal(s.steps,2)
  assert.ok(attempt(s,'route',{via:true},5).error)
  assert.ok(attempt(s,'route',{via:true,to:22}).error)
  assert.equal(mover(play(s,'route',{via:false})).at,5)
  s=play(s,'route',{via:true})
  assert.deepEqual(s.track,[20,21,22])
  assert.equal(s.phase,'purchase')
  assert.ok(attempt(s,'route',{via:true}).error)
  s=play(s,'buy')
  assert.equal(mover(s).cargo,3)
  const cash=mover(s).cash
  s.round=3
  s=play(s,'sellCrop')
  assert.equal(mover(s).cash,cash+144)
  assert.ok(attempt(s,'sellCrop').error)
  const f=start('farm')
  mover(f).cargo=7;mover(f).at=6
  assert.equal(mover(play(f,'roll')).cargo,8)
})
test('量子光门每轮换向，不能指定出口、透支、领跨越薪资或干扰直接移动卡',()=>{
  for(const [round,dest] of [[1,18],[2,32]]){
    const s=start('tech')
    s.round=round
    const r=play(s,'roll',{},2,[1,3])
    assert.equal(r.steps,0)
    const v=driver.view.parse(JSON.parse(JSON.stringify(driver.project(r))))
    assert.equal(driver.bot(v,2).type,'route')
    const trip=journey(mapOf(r),r,4,r.steps,true)
    const next=play(r,'route',{via:true})
    assert.equal(mover(next).at,dest)
    assert.equal(trip.to,dest)
    assert.equal(mover(next).cash,1475)
    mover(s).cash=24
    assert.notEqual(play(s,'roll',{},2,[1,3]).phase,'route')
  }
  const s=start('tech')
  mover(s).at=27
  const jump=play(play(s,'roll'),'route',{via:true})
  assert.equal(mover(jump).at,5)
  assert.equal(mover(jump).cash,1475)
})
test('雪面额外两步可正常领薪，沙旋顺逆风只结算最终落点',()=>{
  const ice=land('snow',34)
  assert.deepEqual(ice.track,[34,35,0])
  assert.equal(mover(ice).cash,1700)
  const drift=land('dunes',2,2)
  assert.deepEqual(drift.track,[2,1,0,33])
  assert.equal(mover(drift).cash,1500)
  assert.equal(drift.phase,'purchase')
  assert.equal(mover(land('dunes',2,1)).at,5)
  const train=play(start('snow'),'roll',{},2,[1,5])
  assert.equal(mover(play(train,'route',{via:true})).cash,1470)
})
test('索道日开夜闭，灯市费用和补贴分离，电区、沙海、乐园与路段公告叠加',()=>{
  assert.equal(mover(land('lantern',8,1)).cash,1470)
  assert.equal(mover(land('lantern',8,3)).cash,1600)
  const s=start('lantern')
  assert.equal(play(s,'roll',{},2,[2,3]).phase,'route')
  s.round=3
  assert.equal(play(s,'roll',{},2,[2,3]).phase,'purchase')
  for(const [id,r,round,boost] of [['tech',1,2,1.5],['lantern',1,3,2],['dunes',2,99,2],['park',0,1,2]]){
    const state=start(id),m=mapOf(state)
    state.round=round
    const at=m.roadLots[r].find(i=>m.board[i].kind==='lot')
    state.lands[at].owner=5
    assert.equal(premium(state,r),boost)
    state.streets[r]={kind:'boom',until:3}
    assert.equal(rent(state,at),Math.round(m.board[at].rents[0]*boost*2))
    state.streets[r].kind='seal'
    assert.equal(rent(state,at),0)
  }
})
test('灯塔每回合只能建一层，石料、造价、共有进度、并列胜者与立即结算一致',()=>{
  let s=land('island',8)
  const initial=assets(s,2)
  assert.equal(mover(s).cargo,4)
  mover(s).cargo=6
  s=play(s,'raiseTower')
  assert.equal(floors(s),1)
  assert.equal(assets(s,2),initial+100)
  assert.ok(attempt(s,'raiseTower').error)
  player(s,11).floors=goal(s)-2
  player(s,11).cash=0
  player(s,5).cash=1700
  s.turns++
  const result=attempt(s,'raiseTower')
  assert.deepEqual(result.out.scores,[1,1,0])
  assert.equal(result.state.ending,'tower')
  assert.ok(attempt(result.state,'raiseTower').error)
})
test('乐园自动买地不附送建设，首人破产立即结算；地契竞价不传送玩家',()=>{
  const s=land('park',1)
  assert.equal(s.limit,12)
  assert.equal(start('park',40).limit,40)
  assert.equal(s.lands[1].owner,2)
  assert.equal(mover(s).cash,900)
  assert.equal(controls(s,2,1).build,false)
  s.phase='debt';s.debt={debtor:2,to:0,amount:2000,reason:'测试'}
  assert.deepEqual(attempt(s,'bankrupt').out.scores,[0,1,1])
  for(const [id,i] of [['park',4],['metro',9]]){
    const a=land(id,i)
    assert.equal(a.phase,'auction')
    assert.equal(a.auction.at,i+1)
    assert.equal(mover(a).at,i)
  }
})
test('定程票只可在正常掷骰前使用，不能用七步、伪造双骰或越过乌龟限制',()=>{
  const s=start('metro')
  assert.ok(attempt(s,'ticket',{steps:7}).error)
  const trip=play(s,'ticket',{steps:5})
  assert.equal(mover(trip).cargo,0)
  assert.equal(mover(trip).at,5)
  assert.equal(trip.dice,null)
  assert.equal(trip.phase,'purchase')
  assert.equal(mover(play(s,'ticket',{steps:3})).cargo,1)
  assert.ok(attempt(trip,'ticket',{steps:2}).error)
  mover(s).slow=1
  assert.ok(attempt(s,'ticket',{steps:1}).error)
  assert.ok(attempt(start('city'),'ticket',{steps:1}).error)
})
test('资产赛等到本轮结束，限期模式不提前触发资产线',()=>{
  for(const limit of [0,20]){
    const s=start('farm',limit)
    s.phase='end';mover(s).cash=5000
    assert.equal(play(s,'end').phase,'roll')
    s.remaining=[2]
    assert.equal(play(s,'end').phase,limit?'roll':'finished')
  }
})
test('32 张主题卡逐一结算、回收，卡片旅行不在岔口暂停',()=>{
  for(const [id,map] of Object.entries(maps)){
    if(id==='city')continue
    assert.equal(map.cards.length,48)
    for(let i=44;i<48;i++){
      const s=start(id),c=map.cards[i]
      s.phase='card';s.card=i
      s.deck[c.deck]=s.deck[c.deck].filter(j=>j!==i)
      const a=driver.bot(driver.project(s),2)
      assert.equal(a.type,'reveal')
      const after=play(s,'reveal',a)
      assert.equal(after.deck[c.deck].at(-1),i)
      if(c.to!==undefined)assert.equal(mover(after).at,c.to)
      if(c.cash)assert.equal(mover(after).cash,map.initial+c.cash)
    }
  }
})
test('完整发布契约和双端回执，2 / 6 人预览同步、重连、旁观与过期指令',()=>{
  const packet=JSON.parse(readFileSync('dist/release.json','utf8'))
  for(const count of [2,6]){
    const send=createRoom(packet.manifest,count)
    const original=send({method:'view',seat:0}).view
    const seat=original.data.actor,match=original.matchId
    const cmd={method:'act',match,seat,body:{window:1,commandId:randomUUID(),action:{type:'selectMap',map:'island'}}}
    assert.equal(send({...cmd,seat:0}).error.code,'CONTROL_LOST')
    const result=send(cmd).result
    assert.deepEqual(send(cmd).result,result)
    assert.deepEqual(send({...cmd,method:'receipt'}).result,result)
    assert.equal(send({...cmd,body:{...cmd.body,commandId:randomUUID()}}).error.code,'STALE_WINDOW')
    const watch=send({method:'view',seat:0}).view
    assert.equal(watch.data.map,'island')
    assert.equal(watch.data.lands.length,44)
    assert.deepEqual(watch.data,send({method:'view',seat}).view.data)
  }
  assert.deepEqual(packet.compatibility.reads,[1])
  assert.doesNotMatch(packet.files['client.js'],/\.read\(|\.write\(|\.remove\(slot/)
})
test('九套微缩场景及昼夜、换季动画全部产生有限的顶点变换',()=>{
  for(const map of Object.values(maps)){
    const s=start(map.id)
    for(const round of [1,3]){
      s.round=round
      const moving=batch()
      animateMap(moving,2.5,{x:0,z:0},map,s)
      for(const mesh of [...landscape(map,s),moving])for(const {buffer,count} of Object.values(mesh.data)){
        assert.ok(buffer.subarray(0,count*16).every(Number.isFinite),map.id)
      }
    }
  }
})
