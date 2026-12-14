import {board,groups} from './table.js'
import {streetscape} from './buildings.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {needsControl,viewStream} from './seat.js'
import {visibleFaces} from './dice.js'
import {roles,selectedRole} from './characters.js'

import driver from './rules.js'
import {run} from './runtime.js'
function table(){
  const players=[{seat:2,id:'AA',name:'小港',avatar:0},{seat:8,id:'BB',name:'小港',avatar:0}]
  return {gameId:'property-tycoon',matchId:'test-X',window:4,canAct:true,status:'active',players,
    me:players[0],data:{serial:3,turn:8,phase:'purchase',dice:[3,2]}}
}
test('同名同头像也按席位判定接管，仅提示有待处理操作且无控制权的玩家',()=>{
  const v=table()
  v.data={players:v.players.map(p=>({seat:p.seat,out:false})),turn:2,phase:'roll'}
  assert.equal(needsControl(v),false)
  v.canAct=false
  assert.equal(needsControl(v),true)
  for(const me of [v.players[1],{seat:null}])assert.equal(needsControl({...v,me}),false)
  for(const status of ['finished','aborted'])assert.equal(needsControl({...v,status}),false)
  v.data.players[0].out=true
  assert.equal(needsControl(v),false)
})
test('收租及交易时按实际决策席位提示接管，不能只看轮次',()=>{
  const v=table()
  v.canAct=false
  v.data={players:v.players,turn:8,phase:'rent',claim:{owner:2}}
  assert.equal(needsControl(v),true)
  assert.equal(needsControl({...v,me:v.players[1]}),false)
  v.data={players:v.players,turn:8,phase:'trade',trade:{by:8,other:2}}
  assert.equal(needsControl(v),true)
})
test('同一个窗口内，迟到的同步回复不能撤销新接管或恢复旧标签控制权',async()=>{
  for(const canAct of [true,false]){
    const v=table(),seen=[]
    const stream=viewStream(view=>seen.push(view.canAct))
    let finish
    const pending=stream.refresh(()=>new Promise(resolve=>{finish=resolve}))
    stream.push({...v,canAct})
    finish({...v,canAct:!canAct})
    await pending
    assert.deepEqual(seen,[canAct])
  }
})
test('并行读请求只接受最新回复，断网后的下一次同步仍能恢复',async()=>{
  const seen=[],stream=viewStream(view=>seen.push(view.canAct))
  let finish
  const older=stream.refresh(()=>new Promise(resolve=>{finish=resolve}))
  await stream.refresh(async()=>({...table(),canAct:false}))
  finish(table())
  await older
  await assert.rejects(stream.refresh(async()=>{throw Error('offline')}))
  await stream.refresh(async()=>table())
  assert.deepEqual(seen,[false,true])
})
test('两枚骰子 36 种结果的朝向与权威点数一致，过程中无镜像或非法坐标',()=>{
  for(let a=1;a<=6;a++)for(let b=1;b<=6;b++){
    for(const [value,dir]of [[a,-1],[b,1]]){
      for(let k=0;k<=30;k++){
        const faces=visibleFaces(value,dir,k/30)
        assert.ok(faces.length>=1&&faces.length<=3)
        for(const f of faces){
          assert.ok([...f.n,...f.u,...f.v].every(Number.isFinite))
          assert.ok(Math.abs(f.u[0]*f.v[1]-f.u[1]*f.v[0]-f.n[2])<1e-10)
        }
        if(k===30)assert.equal(faces.at(-1).value,value)
      }
    }
  }
})
test('角色按实际席位公开给同桌、旁观及重连，不修改身份、轨迹和回合',()=>{
  const {players}=table(),seats=[2,8]
  const s=driver.setup({seats})
  s.turn=8
  s.track=[6,7]
  const original=structuredClone(s)
  for(const role of [...roles,roles[0]]){
    const result=run(driver,{op:'act',seats,state:s,seat:2,action:{type:'chooseRole',role:role.id}})
    assert.deepEqual(result.out,{})
    const expected=structuredClone(original)
    expected.players[0].role=role.id
    assert.deepEqual(result.state,expected)
    const reload=run(driver,{op:'project',seats,state:JSON.parse(JSON.stringify(result.state))})
    assert.deepEqual(result.views,reload.views)
    for(const data of reload.views){
      assert.equal(selectedRole({data},players[0]).id,role.id)
      assert.equal(selectedRole({data},players[1]).id,'self')
      assert.ok(!('deck'in data))
    }
    Object.assign(s,result.state)
  }
  assert.deepEqual(s,original)
  assert.equal(driver.setup({seats}).players[0].role,'self')
})
test('旁观、其他席位、非法角色、破产和终局均不可改装，旧快照默认本人',()=>{
  const seats=[2,8],state=driver.setup({seats})
  const tryRole=(seat,extra={})=>run(driver,{op:'act',seats,state,seat,action:{type:'chooseRole',role:'chef',...extra}})
  assert.ok(tryRole(null).error)
  assert.ok(tryRole(3).error)
  assert.ok(tryRole(2,{seat:8}).error)
  assert.ok(tryRole(2,{role:'custom-url'}).error)
  delete state.players[0].role
  assert.equal(run(driver,{op:'project',seats,state}).views[0].players[0].role,'self')
  state.players[0].out=true
  assert.ok(tryRole(2).error)
  state.winner=8
  assert.ok(tryRole(8).error)
})

test('街道按地契等级显示栋数，酒店替换房屋，出售后恢复原图',()=>{
  const before=structuredClone(board)
  for(const lot of board){
    for(const level of [0,1,2,3,4,5,4,3,2,1,0]){
      const image=streetscape(lot,level)
      if(lot.kind!=='lot'||!level){assert.equal(image,'');continue}
      assert.equal((image.match(/class="house"/g)??[]).length,level===5?0:level)
      assert.equal((image.match(/class="hotel"/g)??[]).length,level===5?1:0)
      assert.doesNotMatch(image,/NaN|undefined|<script|<image|href=|url\(/)
    }
  }
  assert.deepEqual(board,before)
})
test('同级别有七组街区造型，空地及无效等级没有建筑',()=>{
  const lots=groups.slice(0,7).map(ids=>board[ids[0]])
  for(let level=1;level<=5;level++)
    assert.equal(new Set(lots.map(lot=>streetscape(lot,level))).size,7)
  for(const n of [0,null,undefined,1.5,'3',6,-1])assert.equal(streetscape(lots[0],n),'')
})

test('非连续席位的机器人按座次显示不同角色，真人换装与刷新不改变它们的身份和行动',()=>{
  const seats=[1,3,5],bots=[1,5]
  const {state,views}=run(driver,{op:'setup',seats,bots})
  const ids=data=>data.players.map(p=>p.role)
  for(const data of views)assert.deepEqual(ids(data),['captain','self','courier'])
  const changed=run(driver,{op:'act',seats,state,seat:3,action:{type:'chooseRole',role:'artist'}})
  const reload=run(driver,{op:'project',seats,state:JSON.parse(JSON.stringify(changed.state))})
  for(const data of reload.views){
    assert.deepEqual(ids(data),['captain','artist','courier'])
    assert.equal(data.serial,views[0].serial)
    assert.equal(data.actor,views[0].actor)
    assert.ok(!('deck' in data))
  }
  for(const s of bots){
    const view=reload.views[seats.indexOf(s)+1]
    const {action}=run(driver,{op:'bot',seats,seat:s,view})
    if(s===view.actor)assert.equal(action.type,'roll')
    else assert.equal(action,null)
  }
  const six=[1,2,3,4,5,6]
  assert.equal(new Set(ids(driver.setup({seats:six,bots:six}))).size,6)
})
