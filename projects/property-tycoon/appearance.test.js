import {auctionKey,bidEditor,quote} from './auction.js'
import {board,groups} from './table.js'
import {streetscape} from './buildings.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {needsControl,viewStream} from './seat.js'
import {playback,advanceHop,hopTime,pawnTile} from './playback.js'
import {visibleFaces} from './dice.js'
import {roles,selectedRole} from './characters.js'

import driver from './rules.js'
import {run} from './runtime.js'
function table(){
  const players=[{seat:2,id:'AA',name:'小港',avatar:0},{seat:8,id:'BB',name:'小港',avatar:0}]
  return {gameId:'property-tycoon',matchId:'test-X',window:4,canAct:true,status:'active',players,
    me:players[0],data:{serial:3,turn:8,phase:'purchase',dice:[3,2]}}
}
test('点击棋子查看脚下地块，移动中跟随已落脚位置，不提前跳到终点',()=>{
  const piece={seat:8,at:0},trip={seat:8,steps:[32,33,0],last:-1}
  assert.equal(pawnTile(piece,null),0)
  assert.equal(pawnTile(piece,trip),32)
  trip.last=1
  assert.equal(pawnTile(piece,trip),33)
  assert.equal(pawnTile({seat:2,at:9},trip),9)
  trip.last=2
  assert.equal(pawnTile(piece,trip),0)
})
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

test('移动中先收下购买、结束回合与下一掷，落地后按顺序显示，重复推送不重播',()=>{
  const events=[],t=playback((v,old)=>{
    events.push([v.data.serial,old?.data.serial])
    return !!old&&!!v.data.track.length&&old.data.serial!==v.data.serial
  })
  const view=(serial,track=[])=>({...table(),window:serial+1,data:{serial,track}})
  t.push(view(0))
  t.push(view(1,[6,7,8,9]))
  t.push(view(1,[6,7,8,9]))
  t.push(view(2));t.push(view(3));t.push(view(4,[6,7]))
  t.push(view(2))
  t.push(view(5))
  assert.deepEqual(events,[[0,undefined],[1,0]])
  assert.equal(t.backlog(),1)
  t.finish()
  assert.deepEqual(events.slice(2),[[2,1],[3,2],[4,3]])
  assert.equal(t.backlog(),0)
  t.finish()
  assert.deepEqual(events.at(-1),[5,4])
})

test('接管和换装不打断当前移动，中止、重连和换桌取消旧动画与待播消息',()=>{
  for(const mode of ['abort','reconnect','new','hide']){
    const seen=[],t=playback((v,old)=>{
      seen.push([v.window,old?.window])
      return !!old&&!!v.data.track.length
    })
    const first=table(),roll={...first,window:5,data:{serial:4,track:[1,2,3]}}
    t.push(first)
    t.push(roll)
    t.push({...roll,canAct:false})
    t.push({...roll,window:6,canAct:false})
    assert.equal(seen.length,2)
    const last={...roll,window:7,data:{serial:5,track:[]}}
    if(mode==='hide'){t.push(last);t.seek()}
    if(mode==='reconnect')t.push(last,true)
    if(mode==='abort')t.push({...last,status:'aborted'})
    if(mode==='new')t.push({...last,matchId:'new',window:1})
    assert.deepEqual(seen.at(-1),[mode==='new'?1:7,undefined])
    t.finish()
    assert.equal(seen.length,3)
  }
})

test('低帧率、卡帧、追赶连续机器人和减弱动态时，每一格都有中间画面',()=>{
  assert.equal(hopTime,375)
  for(const backlog of [0,1,2,6]){
    for(const quiet of [false,true]){
      let progress=0
      const seen=new Set()
      for(let i=0;progress<12&&i<1000;i++){
        seen.add(Math.floor(progress))
        progress=advanceHop(progress,i%3===1?2500:16,backlog,quiet)
      }
      assert.equal(seen.size,12)
      assert.ok(progress>=12)
    }
  }
})


test('竞拍草稿只属于本局、本席和本次地块，其他人出价或退出不重置',()=>{
  const v=table()
  v.data={...v.data,phase:'auction',turns:5,players:v.players,auction:{at:0,price:0,passed:[]}}
  const key=auctionKey(v)
  assert.ok(key)
  const next={...v,window:5,data:{...v.data,serial:4,auction:{at:0,price:80,leader:8,next:2,passed:[]}}}
  assert.equal(auctionKey(next),key)
  assert.equal(auctionKey({...next,data:{...next.data,auction:{...next.data.auction,passed:[8]}}}),key)
  for(const patch of [{matchId:'another'}, {me:v.players[1]}, {me:{...v.me,id:'another'}},
    {data:{...v.data,turns:6}}, {data:{...v.data,auction:{...v.data.auction,at:1}}}])
    assert.notEqual(auctionKey({...v,...patch}),key)
  for(const patch of [{canAct:false},{status:'aborted'},{me:{seat:null}},{data:{...v.data,phase:'end'}},
    {data:{...v.data,auction:{...v.data.auction,passed:[2]}}}])
    assert.equal(auctionKey({...v,...patch}),null)
})

test('竞价变化只重验手填金额，最低价和加价操作均需主动确认',()=>{
  const v=table()
  v.data={phase:'auction',turns:5,players:v.players.map(p=>({...p,cash:1500})),auction:{at:0,price:0,passed:[]}}
  const sent=[]
  // Track all writes to the amount field, including a rewrite to the same value.
  const make=()=>({dataset:{},children:[],isConnected:true,setAttribute(){},append(...nodes){this.children.push(...nodes)}})
  const button=(textContent,onclick)=>({...make(),textContent,onclick})
  const editor=bidEditor(auctionKey(v),v,{make,button,act:a=>sent.push(a),can:()=>true})
  const [row,steps]=editor.root.children
  const [field,submit]=row.children
  const [minimum,one,ten,fifty]=steps.children
  editor.update(v.data)
  assert.equal(field.value,'10')
  for(const amount of ['50','200','']){
    const input=Object.getOwnPropertyDescriptor(field,'value')
    Object.defineProperty(field,'value',{...input,value:amount,writable:false})
    v.data.auction.price=80
    editor.update(v.data)
    assert.equal(submit.disabled,amount!=='200')
    submit.onclick()
    Object.defineProperty(field,'value',{...input,value:amount,writable:true})
  }
  assert.deepEqual(sent,[{type:'bid',price:200}])
  minimum.onclick()
  assert.equal(field.value,'81')
  for(const control of [one,ten,fifty])control.onclick()
  assert.equal(field.value,'142')
  assert.equal(sent.length,1)
  submit.onclick()
  assert.deepEqual(sent.at(-1),{type:'bid',price:142})
  for(const amount of ['','80','1501','81.5','1e2','+100','-100'])
    assert.equal(quote(amount,81,1500).price,undefined)
  for(const amount of ['81','1500'])assert.equal(quote(amount,81,1500).price,Number(amount))
})
