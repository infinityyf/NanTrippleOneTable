import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {targets} from './events.js'
import driver,{createDriver} from './rules.js'
import {run} from './runtime.js'
import {createRoom} from './room.js'
import {assets,roadLots,board,groups,rent,settings,stock,grid,player,START,JAIL,controls,cards,activeSeat,canBid,canOffer,nameOf,transferable,canThrow,throwItems} from './table.js'
import {checkRoster,avatarIndex,playerTitle} from './identity.js'
import {landmarks} from './landmarks.js'
import './maps.test.js'
const initial=(seats=[1,3,5])=>({...driver.setup({seats}),turn:1,phase:'roll',chooser:null})
const attempt=(s,seat,type,extra={})=>run(driver,{op:'act',state:s,seats:s.players.map(p=>p.seat),seat,action:{type,...extra}})
function play(s,seat,type,extra={}){
  const res=attempt(s,seat,type,extra)
  assert.equal(res.error,undefined,JSON.stringify({seat,type,extra,error:res.error,phase:s.phase}))
  return res.state
}
const own=(s,seat,...lots)=>lots.forEach(i=>{s.lands[i].owner=seat})
function purchase(){
  const s=initial()
  s.phase='purchase'
  player(s,1).at=0
  return s
}
test('34 个坐标互不重复，地块图标、租金与抵押表完整',()=>{
  assert.equal(board.length,grid.length)
  assert.equal(new Set(grid.map(x=>x.join(','))).size,34)
  assert.equal(Object.keys(landmarks).length,19)
  assert.equal(groups.flat().length,23)
  for(const b of board.filter(b=>b.kind==='lot')){
    assert.ok(landmarks[b.name])
    assert.equal(b.rents.length,6)
    assert.ok(b.rents.every(Number.isSafeInteger))
    assert.equal(b.loan*11,b.redeem*10)
  }
})
test('起始现金、空席映射、旁观与暗牌顺序',()=>{
  const s=initial([2,5,9])
  const v=run(driver,{op:'project',seats:[2,5,9],state:s})
  assert.equal(v.views.length,4)
  for(const x of v.views){
    assert.deepEqual(x.players.map(p=>p.seat),[2,5,9])
    assert.ok(x.players.every(p=>p.cash===settings.initial))
    assert.ok(!('deck'in x))
  }
  assert.ok(attempt(s,4,'roll').error)
})
test('只能本人掷骰，不接收客户端点数、任意移动或非法阶段动作',()=>{
  const s=initial()
  for(const [seat,type,body]of [[5,'roll'],[1,'roll',{dice:[6,6]}],[1,'move',{to:10}],[1,'end'],[1,'buy'],[1,'transfer']])
    assert.ok(attempt(s,seat,type,body).error)
  const r=toss(s,[1,3])
  assert.equal(r.track.length,r.dice[0]+r.dice[1])
  assert.ok(attempt(r,1,'roll').error)
})
test('买地及回合交接',()=>{
  let s=play(purchase(),1,'buy')
  assert.equal(s.lands[0].owner,1)
  assert.equal(player(s,1).cash,1400)
  s=play(s,1,'end')
  assert.equal(s.turn,3)
})
test('转入拍卖，放弃原价购买的人能竞得，出价受限，成交只扣一次',()=>{
  let s=play(purchase(),1,'auction')
  assert.ok(canBid(s,1))
  assert.equal(play(s,1,'bid',{price:80}).auction.leader,1)
  assert.ok(attempt(s,3,'bid',{price:50,at:4}).error)
  for(const price of [9,1600,20.2])assert.ok(attempt(s,3,'bid',{price}).error)
  s=play(s,3,'bid',{price:60})
  s=play(s,5,'pass')
  s=play(s,1,'bid',{price:80})
  s=play(s,3,'pass')
  assert.equal(s.phase,'end')
  assert.equal(player(s,1).cash,1420)
  assert.equal(player(s,3).cash,1500)
  assert.equal(s.lands[0].owner,1)
})
test('全员弃拍，不转让也不扣款',()=>{
  let s=play(purchase(),1,'auction')
  for(const seat of [3,5,1])s=play(s,seat,'pass')
  assert.equal(s.phase,'end')
  assert.equal(s.lands[0].owner,null)
})
test('同组租金、抵押与赎回',()=>{
  let s=initial()
  own(s,1,0,1)
  assert.equal(rent(s,0),20)
  s=play(s,1,'mortgage',{at:0})
  assert.equal(rent(s,0),0)
  assert.equal(rent(s,1),24)
  assert.ok(attempt(s,1,'build',{at:1}).error)
  assert.ok(attempt(s,3,'redeem',{at:0}).error)
  s=play(s,1,'redeem',{at:0})
  assert.equal(player(s,1).cash,1495)
})
test('车站按持有数计费',()=>{
  const s=initial()
  for(const [k,i]of groups[7].entries()){
    own(s,5,i)
    assert.equal(rent(s,groups[7][0]),[30,75,165][k])
  }
  assert.ok(!controls(s,5,groups[7][0]).build)
})
// Exercise real movement into the lot rather than granting construction directly.
function arrive(s,at,seat=1){
  s.turn=seat;s.phase='roll';s.doubles=0
  player(s,seat).at=(at+board.length-3)%board.length
  return toss(s,[1,2])
}
test('自有单地每次停留限建一层，四栋再到酒店，卖回只影响本地',()=>{
  let s=initial()
  own(s,1,0);own(s,3,1)
  for(let n=1;n<=5;n++){
    s=arrive(s,0)
    const before=player(s,1).cash
    assert.ok(controls(driver.project(s,1),1,0).build)
    s=play(s,1,'build',{at:0})
    assert.equal(s.lands[0].level,n)
    assert.equal(player(s,1).cash,before-board[0].build)
    assert.ok(attempt(s,1,'build',{at:0}).error)
    assert.ok(attempt(s,1,'mortgage',{at:0}).error)
    assert.ok(controls(s,3,1).mortgage)
    assert.ok(transferable(s,1))
  }
  assert.deepEqual(stock(s),{houses:32,hotels:11})
  s=arrive(s,0)
  assert.ok(attempt(s,1,'build',{at:0}).error)
  s=play(s,1,'sell',{at:0})
  assert.deepEqual(stock(s),{houses:28,hotels:12})
  assert.equal(player(s,1).cash,1275)
})
test('路过、买入当次、同地停留的他人、交易换回和下一回合都不能代替到达',()=>{
  let s=initial()
  own(s,1,8,9);own(s,3,11)
  s=toss(s,[1,3])
  assert.equal(s.buildAt,9)
  assert.ok(attempt(s,1,'build',{at:8}).error)
  player(s,3).at=11
  assert.ok(attempt(s,3,'build',{at:11}).error)
  assert.ok(attempt(play(s,1,'end'),1,'build',{at:9}).error)
  s=play(s,1,'offer',{other:3,give:[9],take:[11],ask:0,pay:0})
  s=play(s,3,'accept')
  s=play(play(s,1,'offer',{other:3,give:[11],take:[9],ask:0,pay:0}),3,'accept')
  assert.ok(attempt(s,1,'build',{at:9}).error)
  assert.ok(attempt(play(purchase(),1,'buy'),1,'build',{at:0}).error)
})
test('双骰后可加盖再走，其他人的抵押动作不消耗我的落点，恢复不重复建造',()=>{
  let s=initial()
  own(s,1,9,11);own(s,3,0)
  s=toss(s,[2,2])
  s=play(s,3,'mortgage',{at:0})
  assert.deepEqual(s.track,[])
  assert.equal(driver.view.parse(driver.project(s,1)).buildAt,9)
  s=play(structuredClone(s),1,'build',{at:9})
  assert.ok(attempt(structuredClone(s),1,'build',{at:9}).error)
  s=toss(s,[1,1])
  assert.equal(s.buildAt,11)
  assert.equal(play(s,1,'build',{at:11}).lands[11].level,1)
})
const offer={other:3,give:[0],take:[3],ask:100,pay:0}
test('掷骰、买地和结束前只有回合玩家能发起交易，轮换后权限随之转移',()=>{
  for(const phase of ['roll','purchase','end']){
    const s=purchase()
    s.phase=phase
    own(s,3,3)
    const sale={other:5,give:[3],take:[],ask:80,pay:0}
    assert.equal(canOffer(s,3),false)
    assert.equal(controls(s,3,3).trade,false)
    assert.ok(attempt(s,3,'offer',sale).error)
    assert.ok(attempt(s,3,'offer',{...sale,other:1}).error)
    assert.equal(canOffer(s,1),true)
    const t=play(s,1,'offer',{other:3,give:[],take:[3],ask:0,pay:80})
    assert.equal(activeSeat(t),3)
    assert.equal(play(t,3,'decline').phase,phase)
    assert.equal(play(t,1,'cancel').phase,phase)
    const accepted=play(t,3,'accept')
    assert.equal(accepted.phase,phase)
    assert.equal(accepted.lands[3].owner,1)
    if(phase==='end'){
      const next=play(s,1,'end')
      assert.equal(next.turn,3)
      assert.equal(canOffer(next,1),false)
      assert.equal(play(next,3,'offer',sale).trade.by,3)
    }
  }
})
test('双方确认交易，不能重复接受、冒领、跟卖建筑或在锁定中变更资产',()=>{
  let s=initial()
  own(s,1,0);own(s,3,3)
  for(const invalid of [{...offer,take:[0]},{...offer,give:[3]},{...offer,ask:1700},{...offer,other:1}])
    assert.ok(attempt(s,1,'offer',invalid).error)
  s=play(s,1,'offer',offer)
  assert.ok(attempt(s,5,'accept').error)
  assert.ok(attempt(s,1,'mortgage',{at:0}).error)
  assert.equal(play(s,3,'decline').lands[0].owner,1)
  assert.equal(play(s,1,'cancel').phase,'roll')
  s=play(s,3,'accept')
  assert.deepEqual([s.lands[0].owner,s.lands[3].owner],[3,1])
  assert.deepEqual(s.players.map(p=>p.cash),[1600,1400,1500])
  assert.ok(attempt(s,3,'accept').error)
})
test('交易抵押地时接收者支付承接费用',()=>{
  let s=initial()
  own(s,1,0);own(s,3,3)
  s=play(s,1,'mortgage',{at:0})
  s=play(play(s,1,'offer',offer),3,'accept')
  assert.equal(player(s,3).cash,1395)
  assert.ok(s.lands[0].mortgaged)
})
function debt(target,amount=100,seats=[1,3,5]){
  const s=initial(seats);s.phase='debt'
  s.debt={debtor:1,to:target,amount,reason:'税款'};s.players[0].cash=15
  return s
}
test('可偿债时拒绝破产，抵押筹够后自动还款',()=>{
  let s=debt(3,60)
  own(s,1,0)
  assert.ok(attempt(s,1,'bankrupt').error)
  s=play(s,1,'mortgage',{at:0})
  assert.equal(s.phase,'end')
  assert.deepEqual(s.players.map(p=>p.cash),[5,1560,1500])
})
test('对玩家破产移交，最后一名获胜，按非连续席位返回分数',()=>{
  const s=debt(5,200,[1,5]);own(s,1,0)
  const r=attempt(s,1,'bankrupt')
  assert.deepEqual(r.out.scores,[0,1])
  assert.equal(r.state.lands[0].owner,5)
  assert.equal(player(r.state,5).cash,1515)
  assert.equal(r.state.winner,5)
  assert.ok(attempt(r.state,5,'roll').error)
})
test('对银行破产清抵押后依次拍卖，幸存者不过回合',()=>{
  let s=debt(0,500);own(s,1,0,1)
  s.lands[0].mortgaged=true
  s=play(s,1,'bankrupt')
  assert.equal(s.auction.at,0)
  assert.equal(s.lands[0].mortgaged,false)
  for(let i=0;i<4;i++)s=play(s,s.auction.next,'pass')
  assert.equal(s.phase,'roll')
  assert.equal(s.turn,3)
})
test('每张卡可以执行且只结算一次，后退不领款',()=>{
  for(let i=0;i<cards.length;i++){
    const s=initial();s.players[0].at=cards[i].deck==='news'?2:12
    const after=draw(s,i)
    assert.equal(after.card,null)
    assert.ok(attempt(after,1,'reveal').error)
    if(cards[i].steps<0)assert.equal(after.players[0].cash,1500)
    if(cards[i].cash)assert.equal(after.players[0].cash,1500+cards[i].cash)
  }
})
test('经过市政厅只领一次，落入他人地块由业主确认收租',()=>{
  const s=initial();s.phase='card';s.players[0].at=26
  s.card=cards.findIndex(c=>c.title==='踏青日')
  const at=cards[s.card].to
  own(s,3,at)
  const due=play(s,1,'reveal')
  assert.equal(due.phase,'rent')
  assert.equal(activeSeat(due),3)
  assert.equal(due.players[0].cash,1700)
  assert.ok(attempt(due,1,'waive').error)
  assert.ok(attempt(due,3,'mortgage',{at}).error)
  assert.equal(play(due,3,'waive').players[0].cash,1700)
  const after=play(due,3,'claim')
  assert.equal(after.players[0].cash,1700-rent(s,at))
  assert.equal(after.players[1].cash,1500+rent(s,at))
  assert.ok(attempt(after,3,'claim').error)
})
function invoice(amount=settings.throwRent){
  const s=initial()
  own(s,3,4,25)
  player(s,1).at=4
  s.phase='rent';s.claim={owner:3,amount}
  return s
}
test('实付满门槛才可投掷，拒绝代投、指定他人、重复和未知道具，全桌共享且不改资产',()=>{
  const s=invoice()
  s.phase='utility';s.claim=null
  const billed=toss(s,[4,6],'meter')
  assert.equal(billed.claim.amount,settings.throwRent)
  const paid=play(billed,3,'claim')
  assert.ok(canThrow(paid,1))
  for(const [seat,extra] of [[1,{item:'tomato',to:5}],[1,{item:'other'}],[5,{item:'poop'}],[3,{item:'tomato'}],[null,{item:'grenade'}]])
    assert.ok(attempt(paid,seat,'throwItem',extra).error)
  for(const item of Object.keys(throwItems)){
    const {state,views}=attempt(paid,1,'throwItem',{item})
    assert.deepEqual(state.players,paid.players)
    assert.deepEqual(state.lands,paid.lands)
    assert.deepEqual(state.deck,paid.deck)
    for(const v of views){
      assert.deepEqual(v.lastThrow,{from:1,to:3,fromAt:4,toAt:START,item,serial:state.serial})
      assert.equal(canThrow(v,1),false)
      assert.equal(v.actor,1)
    }
    assert.ok(attempt(state,1,'throwItem',{item}).error)
    assert.equal(play(state,1,'end').turn,3)
  }
})
test('免租、门槛以下、破产、普通付款、换回合与双骰加掷均无遗留机会',()=>{
  const paid=play(invoice(),3,'claim')
  const poor=invoice()
  player(poor,1).cash=0
  const debt=play(poor,3,'claim')
  const again=toss({...paid,doubles:1},[1,2])
  const cash=initial([1,3])
  cash.phase='debt';cash.debt={amount:150,debtor:1,to:3,reason:'其他付款'}
  own(cash,1,0)
  for(const s of [invoice(),play(invoice(),3,'waive'),play(invoice(settings.throwRent-1),3,'claim'),
    debt,play(debt,1,'bankrupt'),play(cash,1,'mortgage',{at:0}),play(paid,1,'end'),again]){
    assert.equal(s.paidRent,undefined)
    assert.ok(attempt(s,1,'throwItem',{item:'tomato'}).error)
  }
})
test('欠租经抵押或交易补齐才获得一次机会，换装及重连保留原收租人',()=>{
  const s=invoice()
  player(s,1).cash=50
  own(s,1,0)
  const due=play(s,3,'claim')
  const pending=play(due,1,'offer',{other:5,give:[0],take:[],ask:50,pay:0})
  assert.ok(attempt(pending,1,'throwItem',{item:'poop'}).error)
  for(const paid of [play(pending,5,'accept'),play(due,1,'mortgage',{at:0})]){
    const fresh=play(paid,1,'chooseRole',{role:'chef'})
    const restored=run(driver,{op:'project',state:JSON.parse(JSON.stringify(fresh)),seats:[1,3,5]})
    assert.deepEqual(restored.views[1].paidRent,{from:1,to:3,amount:100})
    assert.equal(player(paid,1).cash,0)
    assert.equal(player(paid,3).cash,1600)
    assert.equal(play(fresh,1,'throwItem',{item:'tomato'}).lastThrow.to,3)
  }
})
test('本机房间的回执、重载、旧窗口、换局与旁观隔离',()=>{
  const room=createRoom({id:'property-tycoon',version:'0.2.0'},6)
  const watch=room({method:'view',seat:0}).view
  assert.equal(watch.me.seat,null);assert.equal(watch.canAct,false);assert.equal(watch.players[0].avatar,0)
  const request={method:'act',seat:watch.data.actor,match:watch.matchId,body:{commandId:randomUUID(),window:1,action:{type:'start',limit:0}}}
  assert.ok(room({...request,seat:0}).error)
  const first=room(request)
  assert.deepEqual(room(request).result,first.result)
  assert.deepEqual(room({...request,method:'receipt'}).result,first.result)
  assert.equal(room({...request,body:{...request.body,action:{type:'end'}}}).error.code,'CONFLICT')
  assert.equal(room({...request,body:{...request.body,commandId:randomUUID()}}).error.code,'STALE_WINDOW')
  assert.deepEqual(room({method:'view',seat:0}).view.data,first.view.data)
  assert.ok(room({...request,method:'restart',body:{count:2}}).view)
  assert.equal(room(request).error.code,'STALE_MATCH')
})
test('打包后的单文件规则可独立执行',()=>{
  const packet=JSON.parse(readFileSync('dist/release.json','utf8'))
  const cover=packet.resources.entries.find(e=>e.path==='boot/cover.webp')
  assert.ok(cover)
  assert.equal(cover.sha256,createHash('sha256').update(readFileSync('resources/boot/cover.webp')).digest('hex'))
  const child=spawnSync(process.execPath,['--input-type=module'],{input:'globalThis.nanInput={op:"setup",seats:[1,5]};\n'+packet.worker,encoding:'utf8'})
  assert.equal(child.status,0,child.stderr)
  assert.equal(JSON.parse(child.stdout).views.length,3)
})


// Only the test driver supplies dice. Player commands remain schema-validated.
function toss(s,pair,type='roll'){
  const r=run(createDriver(()=>pair),{op:'act',state:s,seats:s.players.map(p=>p.seat),seat:activeSeat(s),action:{type}})
  assert.ok(!r.error,JSON.stringify(r.error))
  assert.equal(r.views[0].actor,activeSeat(r.state))
  return r.state
}
function jailed(attempts=0){
  const s=initial()
  Object.assign(player(s,1),{at:JAIL,jail:attempts})
  return s
}
function draw(s,i){
  const deck=s.deck[cards[i].deck]
  assert.ok(deck.includes(i))
  deck.splice(deck.indexOf(i),1)
  s.card=i;s.phase='card'
  const target=targets(s)?.[0]
  return play(s,s.turn,'reveal',target===undefined?{}:{target})
}
const passes=cards.flatMap((c,i)=>c.pass?[i]:[])
test('双骰结算后才加掷，第三次直接入狱且不移动领薪',()=>{
  let s=initial()
  own(s,1,7,9)
  s=toss(s,[1,1])
  assert.equal(s.doubles,1)
  assert.ok(attempt(s,1,'end').error)
  s=toss(s,[1,1])
  assert.equal(s.doubles,2)
  player(s,1).at=4
  s=toss(s,[6,6])
  assert.deepEqual(s.track,[JAIL])
  assert.equal(s.doubles,0)
  assert.equal(s.turns,1)
  assert.equal(player(s,1).cash,1500)
  assert.equal(player(s,1).jail,0)
  assert.equal(play(s,1,'end').turn,3)
  assert.ok(attempt(s,1,'roll').error)
})
test('双骰加掷机会在买地、竞拍、收租和交易后保留',()=>{
  let s=toss(initial(),[1,1])
  assert.ok(attempt(s,1,'roll').error)
  const bought=play(s,1,'buy')
  assert.equal(toss(bought,[2,3]).doubles,0)
  s=play(s,1,'auction')
  for(const seat of [1,5,3])s=play(s,seat,'pass')
  assert.equal(s.doubles,1)
  own(s,3,9)
  s=toss(s,[1,1])
  assert.equal(activeSeat(s),3)
  s=play(s,3,'claim')
  assert.ok(attempt(s,3,'offer',{other:5,give:[9],take:[],ask:30,pay:0}).error)
  s=play(s,1,'offer',{other:3,give:[],take:[9],ask:0,pay:30})
  assert.equal(activeSeat(s),3)
  s=play(s,3,'accept')
  assert.equal(s.turn,1)
  assert.equal(s.doubles,2)
  assert.equal(s.lands[9].owner,1)
})
test('探监和免费停车不处罚，移送监狱取消双骰，不额外领薪',()=>{
  const visit=toss(initial(),[2,3])
  assert.equal(player(visit,1).at,JAIL)
  assert.equal(player(visit,1).jail,null)
  const park=toss(initial(),[6,6])
  assert.equal(board[player(park,1).at].kind,'parking')
  assert.equal(player(park,1).cash,1500)
  const prison=toss(park,[5,5])
  assert.equal(player(prison,1).jail,0)
  assert.equal(prison.doubles,0)
  assert.equal(player(prison,1).cash,1500)
  assert.equal(prison.track.at(-1),JAIL)
})
test('支付、持卡和双骰出狱的加掷资格不同',()=>{
  assert.ok(attempt(initial(),1,'bail').error)
  let s=play(jailed(),1,'bail')
  assert.equal(player(s,1).cash,1450)
  assert.equal(player(s,1).jail,null)
  assert.equal(toss(s,[2,2]).doubles,1)
  s=toss(jailed(),[2,2])
  assert.equal(player(s,1).cash,1500)
  assert.equal(player(s,1).jail,null)
  assert.equal(s.doubles,0)
  assert.equal(player(s,1).at,JAIL+4)
  for(const id of passes){
    s=draw(initial(),id)
    const deck=cards[id].deck
    assert.ok(!s.deck[deck].includes(id))
    assert.ok(attempt(s,1,'useCard',{card:id}).error)
    s.phase='roll';player(s,1).jail=0;player(s,1).at=JAIL
    assert.ok(attempt(s,1,'useCard',{card:passes.find(i=>i!==id)}).error)
    s=play(s,1,'useCard',{card:id})
    assert.equal(s.deck[deck].at(-1),id)
    assert.equal(player(s,1).passes.length,0)
    assert.equal(toss(s,[1,1]).doubles,1)
  }
})
test('第三次出狱失败须先偿债再按原点数移动，只结算一次',()=>{
  let s=jailed()
  for(let i=1;i<=2;i++){
    s=toss(s,[1,2])
    assert.equal(player(s,1).jail,i)
    assert.equal(s.phase,'end')
    assert.equal(player(s,1).at,JAIL)
    s.phase='roll'
  }
  own(s,1,0);own(s,3,JAIL+3)
  player(s,1).cash=10
  s=toss(s,[1,2])
  assert.equal(s.debt.amount,50)
  assert.equal(player(s,1).at,JAIL)
  assert.ok(attempt(s,1,'roll').error)
  s=play(s,1,'mortgage',{at:0})
  assert.equal(player(s,1).cash,10)
  assert.equal(player(s,1).jail,null)
  assert.equal(player(s,1).at,JAIL+3)
  assert.equal(s.phase,'rent')
  assert.deepEqual(s.track,[11,12,13])
  s=play(s,3,'claim')
  assert.equal(s.phase,'debt')
  assert.equal(s.debt.to,3)
  assert.equal(s.debt.amount,rent(s,JAIL+3))
})
test('水电单独计租，额外投掷不移动、不累积双骰，抵押时免租',()=>{
  const [first,second]=groups[8]
  for(const n of [1,2]){
    const s=initial();player(s,1).at=first-2
    own(s,3,...groups[8].slice(0,n))
    const due=toss(s,[1,1])
    assert.equal(due.phase,'utility')
    assert.ok(attempt(due,3,'meter').error)
    assert.ok(attempt(due,1,'meter',{dice:[6,6]}).error)
    const billed=toss(due,[4,4],'meter')
    assert.equal(billed.claim.amount,(n===1?4:10)*8)
    assert.equal(billed.doubles,1)
    assert.deepEqual(billed.track,[])
    assert.deepEqual(billed.dice,[1,1])
    const after=play(billed,3,'claim')
    assert.equal(after.players[0].cash,1500-billed.claim.amount)
    assert.equal(after.players[0].at,first)
    const mortgaged=play(s,3,'mortgage',{at:first})
    assert.equal(toss(mortgaged,[1,1]).phase,'end')
  }
  assert.equal(board[second].redeem,83)
})
test('两副牌顺序私密，后退不发薪，出狱卡使用与移交后守恒',()=>{
  let s=initial()
  assert.deepEqual(Object.values(s.deck).flat().sort((a,b)=>a-b),cards.map((_,i)=>i))
  assert.ok(!('deck' in driver.project(s,null)))
  const id=cards.findIndex(c=>c.steps===-3)
  player(s,1).at=2
  s.deck.news=[id,...s.deck.news.filter(i=>i!==id)]
  player(s,1).at=0
  s=toss(s,[1,1])
  assert.equal(s.card,id)
  s=play(s,1,'reveal')
  assert.equal(s.deck.news.at(-1),id)
  assert.equal(player(s,1).at,33)
  assert.equal(player(s,1).cash,1500)
  for(const card of passes)s=draw(s,card)
  const proposal={other:3,give:[],take:[],giveCards:[passes[0]],takeCards:[],ask:20,pay:0}
  assert.ok(attempt(s,5,'offer',proposal).error)
  assert.ok(attempt(s,1,'offer',{...proposal,giveCards:[passes[0],passes[0]]}).error)
  s=play(play(s,1,'offer',proposal),3,'accept')
  assert.deepEqual(player(s,3).passes,[passes[0]])
  assert.deepEqual(player(s,1).passes,[passes[1]])
  assert.equal(player(s,1).cash,1520)
  s.phase='debt';s.debt={debtor:1,to:0,amount:2000,reason:'税款'}
  const bank=play(s,1,'bankrupt')
  assert.equal(bank.deck.news.at(-1),passes[1])
  s.debt.to=3
  const creditor=play(s,1,'bankrupt')
  assert.deepEqual(player(creditor,3).passes,passes)
})

test('自愿交易的双方可选择立即赎回，禁止替对方指定不属于自己的地契',()=>{
  let s=initial()
  own(s,1,0);own(s,3,3)
  s=play(play(s,1,'mortgage',{at:0}),3,'mortgage',{at:3})
  assert.ok(attempt(s,1,'offer',{...offer,redeem:[0]}).error)
  s=play(s,1,'offer',{...offer,redeem:[3]})
  assert.ok(attempt(s,3,'accept',{redeem:[3]}).error)
  s=play(s,3,'accept',{redeem:[0]})
  assert.equal(s.lands[3].mortgaged,false)
  assert.equal(s.lands[0].mortgaged,false)
  assert.equal(player(s,1).cash,1550+100-77)
  assert.equal(player(s,3).cash,1570-100-55)
})
test('移交抵押产权由债权人逐张选择，处理完回到应行动的玩家',()=>{
  let s=debt(5,200)
  own(s,1,0,1)
  s.lands[0].mortgaged=s.lands[1].mortgaged=true
  s=play(s,1,'bankrupt')
  assert.equal(s.phase,'inherit')
  assert.equal(activeSeat(s),5)
  assert.ok(attempt(s,3,'repay').error)
  s=play(s,5,'repay')
  s=play(s,5,'keep')
  assert.equal(s.lands[0].mortgaged,false)
  assert.equal(s.lands[1].mortgaged,true)
  assert.equal(player(s,5).cash,1515-55-6)
  assert.equal(s.phase,'roll')
  assert.equal(activeSeat(s),3)
})
test('承接费用导致二次破产后回收拍卖，未跳过待行动座位',()=>{
  let s=debt(5,100,[1,3,5,7])
  own(s,1,0);s.lands[0].mortgaged=true
  player(s,1).cash=player(s,5).cash=0
  s=play(play(s,1,'bankrupt'),5,'keep')
  assert.equal(s.debt.debtor,5)
  assert.equal(s.debt.to,0)
  s=play(s,5,'bankrupt')
  assert.equal(s.phase,'auction')
  assert.equal(s.lands[0].mortgaged,false)
  for(const seat of [7,3])s=play(s,seat,'pass')
  assert.equal(s.turn,3)
  assert.equal(s.phase,'roll')
})
function shortageFixture(hotel){
  const s=initial()
  const fill=(g,n,who=1)=>{for(const at of groups[g]){own(s,who,at);s.lands[at].level=n}}
  if(hotel){
    for(const g of [0,2,3,5])fill(g,5)
    fill(1,4,1);fill(4,4,3)
  }else{
    for(const g of [0,1,2])fill(g,4)
    fill(3,1,1);fill(4,0,3)
  }
  return s
}
test('最后一栋只供本次落点，房屋和酒店用尽均禁止超建',()=>{
  for(const hotel of [true,false]){
    let s=shortageFixture(hotel)
    const kind=hotel?'hotels':'houses'
    const first=groups[hotel?1:3][0],second=groups[4][0]
    assert.equal(stock(s)[kind],1)
    s=play(arrive(s,first),1,'build',{at:first})
    assert.equal(s.phase,'end')
    assert.equal(stock(s)[kind],0)
    s=arrive(s,second,3)
    assert.ok(attempt(s,3,'build',{at:second}).error)
  }
})
test('房屋不足时整座售回绝不触碰同色的其他玩家',()=>{
  let s=shortageFixture(false)
  own(s,1,28);own(s,3,31)
  s.lands[28].level=5;s.lands[31].level=1
  assert.ok(attempt(s,1,'sell',{at:28}).error)
  assert.ok(attempt(s,1,'clearGroup',{at:28}).error)
  s=play(s,1,'clearLot',{at:28})
  assert.equal(s.lands[28].level,0)
  assert.equal(s.lands[31].level,1)
  assert.equal(player(s,1).cash,1500+5*board[28].build/2)
})
test('骰子直接落在起点和卡片绕回起点都只领一次，入狱卡中止加掷',()=>{
  let s=initial()
  player(s,1).at=START-3
  s=toss(s,[1,2])
  assert.equal(player(s,1).cash,1700)
  player(s,1).at=21
  s=draw(s,cards.findIndex(c=>c.to===START))
  assert.equal(player(s,1).cash,1900)
  s.doubles=2
  s=draw(s,cards.findIndex(c=>c.jail))
  assert.equal(player(s,1).cash,1900)
  assert.equal(s.doubles,0)
  assert.equal(player(s,1).jail,0)
})


function roster(){
  const s=initial([1,3,12])
  const players=[{id:'local-test-808',seat:1,name:'同名',avatar:7},
    {id:'local-test-7',seat:3,name:'同名',avatar:0},
    {id:'local-test-1',seat:12,name:'第三位',avatar:7}]
  const game=JSON.parse(readFileSync('game.json','utf8'))
  return {gameId:game.id,game,version:game.version,players,me:{...players[1]},data:driver.project(s)}
}
test('身份按平台 ID 和实际席位关联，重名、同头像和空席不混淆',()=>{
  const v=roster()
  assert.equal(checkRoster(v),'')
  assert.equal(nameOf(v,3),'同名（3席）')
  assert.equal(nameOf(v,1),'同名（1席）')
  assert.equal(nameOf(v,12),'第三位')
  assert.match(playerTitle(v.me),/第 3 席 · 局内 ID local-test-7 · 头像编号 0/)
  v.me={id:'local-test-watch',seat:null,name:'看客',avatar:1}
  assert.equal(checkRoster(v),'')
})
test('零号头像有效，未知编号不会被替换为其他玩家头像',()=>{
  for(let i=0;i<=7;i++)assert.equal(avatarIndex(i),i)
  for(const i of [null,undefined,-1,8,1.5,'0','https://invalid.example/a'])assert.equal(avatarIndex(i),null)
})
test('错误游戏、版本、座位与冒用身份的宿主视图均被拦截',()=>{
  for(const mutate of [
    v=>v.gameId='bad-id',v=>v.game.version='0.1.0',v=>v.game.id='other-game',
    v=>v.me.id=v.players[0].id,v=>v.me.seat=12,v=>v.players[0].seat=3,
    v=>v.players[0].id=v.me.id,v=>v.data.players[1].seat=2,v=>v.game.sdk=2]){
    const v=roster();mutate(v)
    assert.ok(checkRoster(v))
  }
})
test('发布包不含试玩账号、平台账号接口或本地预览地址',()=>{
  const packet=JSON.parse(readFileSync('dist/release.json','utf8'))
  assert.equal(packet.manifest.id,'property-tycoon')
  assert.equal(packet.manifest.driver,'property-tycoon-v1')
  assert.equal(packet.manifest.version,JSON.parse(readFileSync('package-lock.json','utf8')).version)
  assert.deepEqual([packet.contract.min,packet.contract.max],[2,6])
  assert.doesNotMatch(packet.files['client.js'],/local-101|demo-pine|127\.0\.0\.1|\/api\/v1\/|\/step/)
  assert.ok(Buffer.byteLength(JSON.stringify(packet))<=2097152)
})
test('本人回合承接费欠款可交易筹钱，但不能转让待处理的产权',()=>{
  let s=debt(3,100)
  own(s,1,0,1)
  for(const i of [0,1])s.lands[i].mortgaged=true
  player(s,1).cash=player(s,3).cash=0
  s=play(play(s,1,'bankrupt'),3,'keep')
  assert.equal(s.phase,'debt')
  assert.equal(s.turn,3)
  assert.equal(canOffer(s,3),true)
  assert.equal(transferable(s,1),false)
  assert.ok(attempt(s,3,'offer',{other:5,give:[1],take:[],pay:0,ask:15}).error)
  s=play(s,3,'offer',{other:5,give:[0],take:[],pay:0,ask:15})
  s=play(s,5,'accept')
  assert.equal(s.phase,'inherit')
  s=play(s,3,'keep')
  assert.equal(player(s,3).cash,4)
  assert.equal(s.turn,3)
})
test('回合外承接欠款不能交易，仍可卖房后继续原回合',()=>{
  let s=debt(5,100)
  own(s,1,0)
  s.lands[0].mortgaged=true
  own(s,5,3)
  s.lands[3].level=1
  player(s,1).cash=player(s,5).cash=0
  s=play(play(s,1,'bankrupt'),5,'keep')
  assert.equal(s.turn,3)
  assert.equal(activeSeat(s),5)
  assert.equal(canOffer(s,5),false)
  assert.ok(attempt(s,5,'offer',{other:3,give:[0],take:[],pay:0,ask:15}).error)
  s=play(s,5,'sell',{at:3})
  assert.equal(s.debt,null)
  assert.equal(s.phase,'roll')
  assert.equal(activeSeat(s),3)
})

function robot(s,seat=activeSeat(s)){
  const view=driver.project(s,seat)
  assert.ok(!('deck' in view))
  return run(driver,{op:'bot',seats:view.players.map(p=>p.seat),seat,view}).action
}
test('机器人评估现金缓冲，成组地块优先于普通地块，竞拍不会超支',()=>{
  const s=purchase()
  s.players[0].cash=120
  assert.equal(robot(s,3),null)
  assert.equal(robot(s).type,'auction')
  own(s,1,1)
  assert.equal(robot(s).type,'buy')
  const a=play(s,1,'auction')
  const bid=robot(a)
  assert.equal(bid.type,'bid')
  assert.ok(bid.price<=player(a,a.auction.next).cash)
  a.auction.price=1200
  assert.equal(robot(a).type,'pass')
})
test('机器人协商最后一块地，拒绝低价，成交后须再落地才建设，不循环发起报价',()=>{
  const s=initial()
  own(s,1,0);own(s,3,1);s.phase='end'
  const plan=robot(s)
  assert.equal(plan.type,'offer')
  assert.deepEqual(plan.take,[1])
  const ask=play(s,1,'offer',plan)
  assert.equal(robot(ask).type,'accept')
  assert.equal(robot(play(s,1,'offer',{...plan,pay:1})).type,'decline')
  assert.equal(robot(play(ask,3,'decline')).type,'end')
  let bought=play(ask,3,'accept')
  assert.notEqual(robot(bought).type,'build')
  bought=arrive(bought,0)
  const build=robot(bought)
  assert.equal(build.type,'build')
  bought=play(bought,1,'build',build)
  assert.notEqual(robot(bought).at,build.at)
})
test('机器人向实际租户收租、抵押孤立地块、资产耗尽后才破产',()=>{
  const s=initial()
  own(s,1,3)
  own(s,3,0,1)
  s.phase='rent';s.claim={owner:3,amount:50};s.players[0].cash=10
  assert.equal(robot(s).type,'claim')
  const d=play(s,3,'claim')
  assert.deepEqual(robot(d),{type:'mortgage',at:3})
  d.debt.amount=500
  assert.equal(robot(d).type,'bankrupt')
})
test('两人和六人从各席投影独立决策，行动合法直至最后一人胜出',()=>{
  for(const seats of [[1,5],[1,2,3,4,5,6]]){
    let seed=41
    const die=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return 1+Math.floor(seed/4294967296*6)}
    const d=createDriver(()=>[die(),die()])
    const s=d.setup({seats})
    s.turn=seats[0]
    for(const deck of Object.values(s.deck))deck.sort((a,b)=>a-b)
    let out
    // With one build per landing the six-seat classic fixture resolves after
    // 5,290 commands. Use the same budget as the independent stress runner.
    for(let i=0;i<16000&&!s.winner;i++){
      const seat=activeSeat(s)
      const action=robot(s,seat)
      assert.ok(action,s.phase)
      out=d.reduce(s,{seat,action})
      assert.ok(s.players.every(p=>p.cash>=0))
    }
    assert.ok(s.winner)
    assert.deepEqual(out.scores,seats.map(p=>Number(p===s.winner)))
    assert.equal(robot(s),null)
  }
})

const cardWhere=predicate=>{
  const id=cards.findIndex(predicate)
  assert.notEqual(id,-1)
  return id
}
test('城市快报只管事件、基金只管钱，两副牌分别保留原卡组的金额和效果',()=>{
  const news=cards.filter(c=>c.deck==='news'),fund=cards.filter(c=>c.deck==='fund')
  assert.equal(news.length,24)
  assert.equal(fund.length,20)
  assert.ok(news.every(c=>!c.cash&&!c.each&&!c.house&&!(c.effect==='tax')))
  assert.ok(fund.every(c=>c.cash||c.each||c.house||(c.effect==='tax')))
  assert.ok(fund.every(c=>!c.pass&&!c.jail&&!c.nearest&&!c.steps&&c.to==null))
  assert.equal(news.filter(c=>c.pass).length,2)
  assert.equal(news.filter(c=>c.jail).length,2)
  assert.deepEqual(fund.filter(c=>c.cash).map(c=>c.cash).sort((a,b)=>a-b),[-150,-100,-50,-50,-15,10,20,25,50,50,100,100,100,150,200])
  assert.deepEqual(news.filter(c=>c.to!=null).map(c=>board[c.to].name).sort(),['明珠路','市政厅','日光湾','松园','江北站'].sort())
  assert.deepEqual(news.filter(c=>c.nearest).map(c=>c.nearest).sort(),['rail','rail','utility'])
  assert.deepEqual(news.filter(c=>c.steps).map(c=>c.steps),[-3])
  assert.deepEqual(fund.filter(c=>c.each).map(c=>c.each),[-50,10])
  assert.deepEqual(fund.filter(c=>c.house).map(c=>[c.house,c.hotel]),[[25,100],[40,115]])
})
test('前方车站按路线查找，可绕行领薪，双倍只适用这次，定点车站按原租金',()=>{
  const express=cardWhere(c=>c.nearest==='rail')
  for(const [from,target,cash] of [[2,7,1700],[21,30,1500],[32,7,1700]]){
    let s=initial()
    own(s,3,7,30)
    player(s,1).at=from
    s=draw(s,express)
    assert.equal(player(s,1).at,target)
    assert.equal(player(s,1).cash,cash)
    assert.equal(s.claim.amount,150)
    assert.equal(rent(s,target===7?30:7),75)
    s=play(s,3,'claim')
    assert.equal(player(s,1).cash,cash-150)
    assert.equal(player(s,3).cash,1650)
    assert.equal(rent(s,target),75)
    assert.ok(!('specialRent' in s))
  }
  const s=initial()
  player(s,1).at=32
  own(s,3,7)
  assert.equal(draw(s,cardWhere(c=>c.to===7)).claim.amount,30)
})
test('水电巡检单家也按十倍，另掷不移动或加掷，放弃后不影响普通计租',()=>{
  let s=initial()
  player(s,1).at=32
  s.doubles=1
  own(s,3,4)
  s=draw(s,cardWhere(c=>c.nearest==='utility'))
  assert.equal(s.phase,'utility')
  s=toss(s,[4,4],'meter')
  assert.equal(s.claim.amount,80)
  assert.equal(player(s,1).at,4)
  assert.equal(player(s,1).cash,1500)
  assert.equal(s.doubles,1)
  s=play(s,3,'waive')
  assert.equal(rent(s,4,8),32)
  assert.ok(!('specialRent' in s))
})
test('车站和水电卡对待售地触发购买或竞拍，自有或已抵押时免租',()=>{
  for(const [kind,at] of [['rail',30],['utility',25]]){
    const s=initial(),id=cardWhere(c=>c.nearest===kind)
    player(s,1).at=21
    const pending=draw(structuredClone(s),id)
    assert.equal(pending.phase,'purchase')
    assert.equal(play(pending,1,'auction').auction.at,at)
    for(const owner of [1,3]){
      own(s,owner,at)
      s.lands[at].mortgaged=owner===3
      const result=draw(structuredClone(s),id)
      assert.equal(result.phase,'end')
      assert.equal(result.specialRent,undefined)
    }
  }
})
test('后退三格能连抽基金并按顺序归还两张牌，不重复领薪',()=>{
  let s=initial()
  player(s,1).at=32
  const back=cardWhere(c=>c.steps===-3),fund=cardWhere(c=>c.deck==='fund'&&c.cash===200)
  s.deck.fund=[fund,...s.deck.fund.filter(i=>i!==fund)]
  s=draw(s,back)
  assert.equal(s.deck.news.at(-1),back)
  assert.deepEqual(s.track,[31,30,29])
  assert.equal(s.card,fund)
  assert.equal(player(s,1).cash,1500)
  s=play(s,1,'reveal')
  assert.equal(s.deck.fund.at(-1),fund)
  assert.equal(player(s,1).at,29)
  assert.equal(player(s,1).cash,1700)
  assert.ok(attempt(s,1,'reveal').error)
})
test('维修只算个人现有建筑，酒店与交回的房屋不重复，出售后账单不重算',()=>{
  for(const [house,cost] of [[25,200],[40,275]]){
    const id=cardWhere(c=>c.deck==='fund'&&c.house===house)
    assert.equal(player(draw(initial(),id),1).cash,1500)
    let s=initial()
    own(s,1,0,1);own(s,3,3,6)
    s.lands[0].level=5;s.lands[1].level=4;s.lands[3].level=1
    player(s,1).cash=cost-1
    s=draw(s,id)
    assert.equal(s.debt.amount,cost)
    assert.equal(s.debt.to,0)
    s=play(s,1,'sell',{at:0})
    assert.equal(player(s,1).cash,24)
    assert.equal(s.phase,'end')
  }
})
test('多人付费只对在局对手生效，先统一筹款，随后每人收取一次',()=>{
  let s=initial([1,3,5,7])
  player(s,5).out=true
  player(s,1).cash=60
  own(s,1,0)
  s=draw(s,cardWhere(c=>c.each===-50))
  assert.equal(s.debt.amount,100)
  assert.equal(player(s,3).cash,1500)
  s=play(s,1,'mortgage',{at:0})
  assert.deepEqual(s.players.map(p=>p.cash),[10,1550,1500,1550])
  assert.equal(s.phase,'end')
})
test('付费给多家而破产时余款和地契折价平分，零头顺位，地契拍卖；单家直接接收',()=>{
  const id=cardWhere(c=>c.each===-50)
  let s=initial()
  own(s,1,0)
  player(s,1).cash=1
  s=play(draw(s,id),1,'bankrupt')
  assert.deepEqual(s.players.map(p=>p.cash),[0,1551,1550])
  assert.equal(s.phase,'auction')
  assert.equal(s.auction.at,0)
  assert.equal(s.lands[0].owner,null)
  s=initial([1,5])
  player(s,1).cash=12
  s=play(draw(s,id),1,'bankrupt')
  assert.equal(s.winner,5)
  assert.equal(player(s,5).cash,1512)
})
test('生日收款逐人暂停，欠款人可抵押，重连后不漏收，保留原玩家加掷',()=>{
  let s=initial([1,3,5,7])
  s.doubles=1
  player(s,5).cash=3
  own(s,5,0)
  s=draw(s,cardWhere(c=>c.each===10))
  assert.equal(activeSeat(s),5)
  assert.equal(s.debt.to,1)
  assert.equal(s.turn,1)
  assert.equal(canOffer(s,5),false)
  assert.equal(canOffer(s,1),false)
  assert.ok(attempt(s,5,'offer',{other:3,give:[0],take:[],pay:0,ask:15}).error)
  assert.ok(attempt(s,1,'offer',{other:5,give:[],take:[0],pay:15,ask:0}).error)
  assert.deepEqual(s.players.map(p=>p.cash),[1510,1490,3,1500])
  assert.ok(!('collection' in driver.project(s,null)))
  s=play(JSON.parse(JSON.stringify(s)),5,'mortgage',{at:0})
  assert.deepEqual(s.players.map(p=>p.cash),[1530,1490,43,1490])
  assert.equal(s.phase,'end')
  assert.equal(s.doubles,1)
  assert.equal(activeSeat(s),1)
  assert.ok(!('collection' in s))
})
test('生日送礼人破产并移交抵押地后继续收下一笔，最后一人胜出时结束',()=>{
  let s=initial()
  s.doubles=1
  player(s,3).cash=2
  own(s,3,0)
  s.lands[0].mortgaged=true
  s=draw(s,cardWhere(c=>c.each===10))
  s=play(s,3,'bankrupt')
  assert.equal(s.phase,'inherit')
  assert.equal(s.inherit.seat,1)
  s=play(s,1,'keep')
  assert.equal(s.phase,'end')
  assert.equal(s.doubles,1)
  assert.deepEqual(s.players.map(p=>p.cash),[1507,0,1490])
  player(s,5).cash=0
  s=play(draw(s,cardWhere(c=>c.each===10)),5,'bankrupt')
  assert.equal(s.winner,1)
  assert.ok(!('collection' in s))
})
test('全部颜色均可独立盖楼，检查本地抵押和余额，车站水电不可建',()=>{
  for(const [at,...rest] of groups){
    let s=initial()
    own(s,3,at);own(s,5,...rest)
    s.lands[rest[0]].mortgaged=true
    player(s,3).at=at
    assert.ok(attempt(s,3,'build',{at}).error)
    s=arrive(s,at,3)
    if(board[at].kind!=='lot'){assert.ok(attempt(s,3,'build',{at}).error);continue}
    s.lands[at].mortgaged=true
    assert.ok(attempt(s,3,'build',{at}).error)
    s=play(s,3,'redeem',{at})
    player(s,3).cash=board[at].build-1
    assert.ok(attempt(s,3,'build',{at}).error)
    player(s,3).cash++
    s=play(s,3,'build',{at})
    assert.equal(s.lands[at].level,1)
    assert.equal(player(s,3).cash,0)
  }
})
test('入狱起至出狱前所有地契免租，不询问业主，也不触发水电计租',()=>{
  for(const jail of [0,1,2]){
    for(const at of [0,7,25]){
      const s=initial()
      Object.assign(player(s,3),{at:JAIL,jail})
      own(s,3,at)
      player(s,1).at=(at+board.length-3)%board.length
      if(at===0){own(s,3,1);s.lands[0].level=s.lands[1].level=5}
      const after=toss(s,[1,2])
      assert.equal(rent(after,at,8),0)
      assert.equal(after.phase,'end')
      assert.equal(activeSeat(after),1)
      assert.equal(after.claim,null)
      assert.equal(after.meter,null)
      assert.equal(player(after,1).cash,at===7?1700:1500)
      assert.equal(player(after,3).cash,1500)
      assert.ok(attempt(after,3,'claim').error)
      assert.ok(attempt(after,1,'meter').error)
    }
  }
})
test('前方车站、水电巡检和定点卡都不能绕过在押免租，也不吞掉加掷',()=>{
  for(const [id,at] of cards.map((c,i)=>[i,c.nearest==='rail'?30:c.nearest==='utility'?25:c.to]).filter(([,at])=>[30,25,24].includes(at))){
    const s=initial()
    s.doubles=1
    player(s,1).at=21
    Object.assign(player(s,3),{at:JAIL,jail:0})
    own(s,3,at)
    const after=draw(s,id)
    assert.equal(player(after,1).at,at)
    assert.equal(after.specialRent,undefined)
    assert.equal(after.phase,'end')
    assert.equal(after.doubles,1)
    assert.equal(player(after,1).cash,1500)
    assert.equal(robot(after).type,'roll')
  }
})
test('在押不能发出、接收或接受交易，含出狱卡。两名自由玩家仍能成交',()=>{
  let s=initial()
  own(s,1,0);own(s,3,3);own(s,5,6)
  s=draw(s,passes[0])
  const pending=play(s,1,'offer',offer)
  Object.assign(player(pending,3),{at:JAIL,jail:0})
  assert.ok(attempt(pending,3,'accept').error)
  assert.equal(robot(pending).type,'decline')
  Object.assign(player(s,3),{at:JAIL,jail:0})
  assert.ok(!transferable(s,3))
  assert.ok(!canOffer(s,3))
  assert.ok(attempt(s,1,'offer',offer).error)
  assert.ok(attempt(s,3,'offer',{other:5,give:[3],take:[],ask:80,pay:0}).error)
  const gift={other:3,give:[],take:[],giveCards:[passes[0]],ask:0,pay:0}
  assert.ok(attempt(s,1,'offer',gift).error)
  assert.ok(attempt(s,3,'offer',{...gift,other:1,giveCards:[],takeCards:[passes[0]]}).error)
  s=play(play(s,1,'offer',{...gift,other:5}),5,'accept')
  assert.deepEqual(player(s,5).passes,[passes[0]])
})
test('在押不准建房或升酒店，能卖房、抵押与赎回，且不受可交易人数影响',()=>{
  let s=initial([1,3])
  own(s,1,0,1)
  own(s,3,3,6)
  Object.assign(player(s,3),{at:JAIL,jail:1})
  assert.ok(!canOffer(s,1))
  assert.ok(!canOffer(s,3))
  s=play(arrive(s,0),1,'build',{at:0})
  assert.ok(attempt(s,3,'build',{at:3}).error)
  s.lands[3].level=s.lands[6].level=4
  assert.ok(attempt(s,3,'build',{at:6}).error)
  assert.ok(attempt(s,3,'mortgage',{at:6}).error)
  for(const at of [3,6,3,6,3,6,3,6])s=play(s,3,'sell',{at})
  s=play(s,3,'mortgage',{at:6})
  assert.ok(s.lands[6].mortgaged)
  s=play(s,3,'redeem',{at:6})
  assert.ok(!s.lands[6].mortgaged)
  assert.equal(player(s,3).jail,1)
})
test('在押可以正常参加银行地契拍卖',()=>{
  const s=purchase()
  Object.assign(player(s,3),{at:JAIL,jail:0})
  const a=play(s,1,'auction')
  assert.ok(canBid(a,3))
  assert.equal(play(a,3,'bid',{price:30}).auction.leader,3)
})
test('机器人不向在押业主报价，自己入狱后不交易或建设，欠款仍可抵押',()=>{
  let s=initial()
  own(s,1,0);own(s,3,1);s.phase='end'
  Object.assign(player(s,3),{at:JAIL,jail:0})
  assert.equal(robot(s).type,'end')
  player(s,3).jail=null
  Object.assign(player(s,1),{at:JAIL,jail:0})
  own(s,1,3,6)
  assert.equal(robot(s).type,'end')
  s.phase='roll'
  player(s,1).cash=0
  player(s,1).jail=2
  s=toss(s,[1,2])
  const action=robot(s)
  assert.equal(action.type,'mortgage')
  assert.ok(attempt(s,1,'offer',{other:5,give:[0],take:[],pay:0,ask:100}).error)
  const paid=play(s,1,action.type,{at:action.at})
  assert.equal(player(paid,1).jail,null)
})
test('探监不受影响，付费、用卡或双骰出狱后立即恢复经营权限',()=>{
  const visit=toss(initial(),[2,3])
  const card=draw(jailed(),passes[0])
  card.phase='roll'
  for(const s of [visit,play(jailed(),1,'bail'),play(card,1,'useCard',{card:passes[0]}),toss(jailed(),[2,2])]){
    own(s,1,0,1,7)
    assert.ok(rent(s,7)>0)
    assert.ok(canOffer(s,1))
    assert.ok(transferable(s,7))
    assert.ok(attempt(s,1,'build',{at:0}).error)
    assert.equal(play(arrive(s,0),1,'build',{at:0}).lands[0].level,1)
  }
})
test('在押仍需付生日礼金，第三次未掷双数交费出狱并结算落点租金',()=>{
  let s=initial()
  Object.assign(player(s,3),{at:JAIL,jail:2})
  own(s,5,JAIL+3)
  s=draw(s,cardWhere(c=>c.each===10))
  assert.equal(player(s,3).cash,1490)
  assert.equal(player(s,3).jail,2)
  s=play(s,1,'end')
  s=toss(s,[1,2])
  assert.equal(player(s,3).jail,null)
  assert.equal(player(s,3).cash,1440)
  assert.equal(s.phase,'rent')
  s=play(s,5,'claim')
  assert.equal(player(s,3).cash,1440-board[JAIL+3].rents[0])
})

function deal(s,effect,road){
  const id=cardWhere(c=>c.effect===effect&&(road===undefined||c.road===road))
  const deck=s.deck[cards[id].deck]
  const index=deck.indexOf(id)
  assert.ok(index>=0)
  deck.splice(index,1);s.card=id;s.phase='card';s.buildAt=null
  return s
}
test('四区停租对每位业主都生效，持续接下来三个玩家回合，加掷和管理不会消耗回合',()=>{
  assert.ok(roadLots[0].includes(25)&&roadLots[1].includes(11)&&roadLots[2].includes(7)&&roadLots[3].includes(30))
  assert.deepEqual(roadLots.flat().sort((a,b)=>a-b),groups.flat().sort((a,b)=>a-b))
  for(let side=0;side<4;side++){
    let s=initial()
    const [first,other]=roadLots[side]
    own(s,3,first);own(s,5,other)
    own(s,3,roadLots[(side+1)%4][0])
    s=play(deal(s,'seal',side),1,'reveal')
    assert.equal(rent(s,first,7),0)
    assert.equal(rent(s,other,7),0)
    assert.ok(rent(s,roadLots[(side+1)%4][0],7)>0)
    assert.equal(arrive(structuredClone(s),first).phase,'end')
    assert.equal(arrive(structuredClone(s),other).phase,'end')
    const event=s.streets[side]
    assert.equal(event.until,4)
    assert.deepEqual(driver.view.parse(driver.project(s,null)).streets,s.streets)
    for(let k=1;k<=3;k++){
      s=play(s,s.turn,'end')
      assert.equal(rent(s,first,7),0)
      player(s,s.turn).at=15
      s=toss(s,[1,1])
      assert.equal(s.streets[side].until,event.until)
      s=toss(s,[4,5])
    }
    s=play(s,s.turn,'end')
    assert.equal(s.streets[side],null)
    assert.ok(rent(s,first,7)>0)
  }
})
test('查封时特殊车站、水电也免租，涨价与查封互抵，其他路段不变',()=>{
  let s=initial()
  own(s,3,7,4)
  s=play(deal(s,'seal',2),1,'reveal')
  for(const kind of ['rail','utility']){
    const copy=structuredClone(s)
    player(copy,1).at=2
    const result=draw(copy,cardWhere(c=>c.nearest===kind))
    assert.equal(result.phase,'end')
    assert.equal(result.claim,null)
    assert.equal(result.specialRent,undefined)
  }
  s=play(deal(s,'boom'),1,'reveal',{target:2})
  assert.equal(s.streets[2],null)
  assert.equal(rent(s,7),30)
  s=play(deal(s,'boom'),1,'reveal',{target:2})
  assert.equal(rent(s,7),60)
  assert.equal(rent(s,4,7),56)
  s=play(deal(s,'seal',0),1,'reveal')
  s=play(deal(s,'seal',2),1,'reveal')
  assert.equal(s.streets[2],null)
  assert.equal(s.streets[0].kind,'seal')
})
test('机器工人和拆除严格校验目标、操作者和库存，不允许多扣或重复获利',()=>{
  let s=initial()
  own(s,1,0,1);own(s,3,3)
  s.lands[1].mortgaged=true
  s.lands[3].level=3
  player(s,1).cash=0
  deal(s,'worker')
  assert.deepEqual(targets(s),[0])
  for(const target of [undefined,1,3,27])assert.ok(attempt(s,1,'reveal',{target}).error)
  assert.ok(attempt(s,3,'reveal',{target:0}).error)
  assert.ok(attempt(s,1,'reveal',{target:0,level:5}).error)
  assert.deepEqual(robot(s),{type:'reveal',target:0})
  s=play(s,1,'reveal',{target:0})
  assert.equal(s.lands[0].level,1)
  assert.equal(player(s,1).cash,0)
  assert.ok(attempt(s,1,'reveal',{target:0}).error)
  deal(s,'remove')
  assert.ok(attempt(s,1,'reveal',{target:0}).error)
  s=play(s,1,'reveal',{target:3})
  assert.equal(s.lands[3].level,2)
  s=play(deal(s,'monster'),1,'reveal',{target:3})
  assert.equal(s.lands[3].owner,3)
  assert.equal(s.lands[3].level,0)
  assert.equal(player(s,3).cash,1500)
  assert.equal(play(deal(s,'remove'),1,'reveal').phase,'end')
})
test('天使卡惠及整条路的不同业主，排除抵押地和在押者，不越界不突破库存',()=>{
  let s=initial()
  own(s,1,0,3,11);own(s,3,1);own(s,5,6)
  player(s,5).jail=0
  s.lands[3].mortgaged=true
  s.lands[0].level=4
  s=play(deal(s,'angel'),1,'reveal',{target:2})
  assert.deepEqual([0,1,3,6,11].map(i=>s.lands[i].level),[5,1,0,0,0])
  assert.deepEqual(stock(s),{houses:31,hotels:11})
  s=shortageFixture(false)
  s.lands[11].level=0
  s.lands[11].mortgaged=true
  own(s,1,23)
  s.lands[23].level=4
  s=play(deal(s,'angel'),1,'reveal',{target:1})
  assert.equal(stock(s).houses,0)
  assert.equal(s.lands[13].level,2)
  assert.equal(s.lands[14].level,1)
})
test('抢夺卡只转移一张出狱卡，乌龟卡只改变三次移动，查税按现金取整守恒',()=>{
  let s=initial()
  s.turn=3;s=draw(s,passes[0]);s.turn=1
  s=play(deal(s,'take'),1,'reveal',{target:3})
  assert.deepEqual(player(s,1).passes,[passes[0]])
  assert.equal(player(s,3).passes.length,0)
  player(s,3).cash=109
  s=play(deal(s,'tax'),1,'reveal',{target:3})
  assert.deepEqual([player(s,1).cash,player(s,3).cash],[1521,88])
  s=play(deal(s,'slow'),1,'reveal',{target:3})
  s=play(s,1,'end')
  for(let i=2;i>=0;i--){
    player(s,3).at=16
    s=toss(s,[6,6])
    assert.equal(player(s,3).at,17)
    assert.equal(player(s,3).slow,i)
    assert.equal(s.doubles,0)
    s.phase='roll'
  }
  assert.equal(player(toss(s,[1,2]),3).at,20)
})
test('快报真实落地允许一次普通建设，只有经过不能加盖',()=>{
  let s=initial()
  own(s,1,8,11)
  player(s,1).at=2
  s=draw(s,cardWhere(c=>c.to===11))
  assert.equal(s.buildAt,11)
  assert.ok(attempt(s,1,'build',{at:8}).error)
  s=play(s,1,'build',{at:11})
  assert.equal(s.lands[11].level,1)
})

test('开局仅指定真人决定模式，默认经典无上限，开局后无法重选',()=>{
  const s=driver.setup({seats:[2,6,11],bots:[2,11]})
  assert.equal(activeSeat(s),6)
  assert.equal(s.limit,0)
  assert.ok(attempt(s,2,'start',{limit:20}).error)
  assert.ok(attempt(s,6,'start',{limit:5}).error)
  assert.ok(attempt(s,6,'roll').error)
  for(const limit of [0,20,40,60]){
    const game=play(s,6,'start',{limit})
    assert.equal(activeSeat(game),s.turn)
    assert.equal(game.limit,limit)
    assert.equal(game.phase,'roll')
    assert.ok(attempt(game,6,'start',{limit:60}).error)
  }
  const classic=play(s,6,'start',{limit:0})
  classic.round=200;classic.phase='end';classic.remaining=[classic.turn]
  assert.equal(play(classic,classic.turn,'end').round,201)
})
test('限期按完整轮次结算，双骰不多算，抵押、酒店、并列及非连续席位计分正确',()=>{
  let s=initial([1,4,8])
  s.limit=20;s.round=20
  own(s,1,0,1);s.lands[0].level=5;s.lands[1].mortgaged=true
  assert.equal(assets(s,1),1910)
  s.phase='end';s.doubles=1
  assert.ok(attempt(s,1,'end').error)
  s.doubles=0
  s=play(s,1,'end')
  assert.equal(s.phase,'roll')
  assert.equal(s.round,20)
  s.phase='end';s=play(s,4,'end')
  s.phase='end'
  player(s,8).cash=1910
  const result=attempt(s,8,'end')
  assert.deepEqual(result.out.scores,[1,0,1])
  assert.deepEqual(result.views[0].winners,[1,8])
  assert.equal(result.state.phase,'finished')
  assert.ok(attempt(result.state,1,'roll').error)
})
test('末轮破产须先拍卖清算或承接抵押，结算后不能重领分',()=>{
  for(const to of [0,3]){
    let s=initial()
    s.limit=20;s.round=20;s.remaining=[1]
    own(s,1,0)
    s.lands[0].mortgaged=true
    s.phase='debt';s.debt={debtor:1,to,reason:'测试',amount:3000}
    s=play(s,1,'bankrupt')
    assert.equal(s.winner,null)
    if(to===0){
      assert.equal(s.phase,'auction')
      s=play(s,activeSeat(s),'bid',{price:10})
      const r=attempt(s,activeSeat(s),'pass')
      assert.equal(r.state.phase,'finished')
      assert.equal(r.out.scores[0],0)
    }else{
      assert.equal(s.phase,'inherit')
      const r=attempt(s,3,'keep')
      assert.deepEqual(r.out.scores,[0,1,0])
    }
  }
})
test('限期未到只剩一人立即获胜，不足一轮时也不再等候',()=>{
  const s=initial([1,5])
  s.limit=60;s.phase='debt';s.debt={debtor:1,to:5,reason:'租金',amount:2500}
  const result=attempt(s,1,'bankrupt')
  assert.equal(result.state.winner,5)
  assert.deepEqual(result.out.scores,[0,1])
})
