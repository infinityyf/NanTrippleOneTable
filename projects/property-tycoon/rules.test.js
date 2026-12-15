import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import driver,{createDriver} from './rules.js'
import {run} from './runtime.js'
import {createRoom} from './room.js'
import {board,groups,rent,settings,stock,grid,player,START,JAIL,controls,cards,activeSeat,canBid,canOffer,nameOf,transferable} from './table.js'
import {checkRoster,avatarIndex,playerTitle} from './identity.js'
import {landmarks} from './landmarks.js'
const initial=(seats=[1,3,5])=>({...driver.setup({seats}),turn:1})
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
test('均衡建设、房屋与酒店库存、卖回、限制抵押',()=>{
  let s=initial()
  own(s,1,0,1)
  s=play(s,1,'build',{at:0})
  assert.ok(attempt(s,1,'build',{at:0}).error)
  assert.ok(attempt(s,1,'mortgage',{at:1}).error)
  for(const at of [1,0,1,0,1,0,1,0])s=play(s,1,'build',{at})
  assert.equal(s.lands[0].level,5)
  assert.deepEqual(stock(s),{houses:28,hotels:11})
  assert.ok(attempt(s,1,'sell',{at:1}).error)
  s=play(s,1,'sell',{at:0})
  assert.deepEqual(stock(s),{houses:24,hotels:12})
  assert.equal(player(s,1).cash,1075)
})
const offer={other:3,give:[0],take:[3],ask:100,pay:0}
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
test('本机房间的回执、重载、旧窗口、换局与旁观隔离',()=>{
  const room=createRoom({id:'property-tycoon',version:'0.2.0'},6)
  const watch=room({method:'view',seat:0}).view
  assert.equal(watch.me.seat,null);assert.equal(watch.canAct,false);assert.equal(watch.players[0].avatar,0)
  const request={method:'act',seat:watch.data.turn,match:watch.matchId,body:{commandId:randomUUID(),window:1,action:{type:'roll'}}}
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
  return play(s,s.turn,'reveal')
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
  s=play(s,3,'offer',{other:5,give:[9],take:[],ask:30,pay:0})
  assert.equal(activeSeat(s),5)
  s=play(s,5,'accept')
  assert.equal(s.turn,1)
  assert.equal(s.doubles,2)
  assert.equal(s.lands[9].owner,5)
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
  assert.equal(bank.deck.fund.at(-1),passes[1])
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
test('最后一栋房屋或酒店有人争购时竞拍，无人争购才按标价建设',()=>{
  for(const hotel of [true,false]){
    const s=shortageFixture(hotel),kind=hotel?'hotels':'houses'
    const first=groups[hotel?1:3][0],second=groups[4][0]
    assert.equal(stock(s)[kind],1)
    const busy=play(s,1,'build',{at:first})
    assert.equal(activeSeat(busy),3)
    assert.equal(busy.phase,'auction')
    assert.ok(attempt(busy,1,'bid',{at:first,price:30}).error)
    assert.ok(attempt(busy,3,'bid',{at:first,price:30}).error)
    assert.ok(attempt(busy,5,'bid',{at:second,price:30}).error)
    const solo=play(busy,3,'pass')
    assert.equal(player(solo,1).cash,1500-board[first].build)
    assert.equal(stock(solo)[kind],0)
    let duel=play(busy,3,'bid',{price:35,at:second})
    duel=play(duel,1,'bid',{price:65,at:first})
    duel=play(duel,3,'bid',{price:95,at:second})
    duel=play(duel,1,'pass')
    assert.equal(duel.phase,'roll')
    assert.equal(player(duel,3).cash,1405)
    assert.equal(duel.lands[second].level,hotel?5:1)
    assert.equal(stock(duel)[kind],0)
    assert.equal(duel.lands[first].level,s.lands[first].level)
  }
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
test('承接费未支付时，不允许提前把待处理的产权转让出去',()=>{
  let s=debt(5,100)
  own(s,1,0,1)
  for(const i of [0,1])s.lands[i].mortgaged=true
  player(s,1).cash=player(s,5).cash=0
  s=play(play(s,1,'bankrupt'),5,'keep')
  assert.equal(s.phase,'debt')
  assert.equal(transferable(s,1),false)
  assert.ok(attempt(s,5,'offer',{other:3,give:[1],take:[],pay:0,ask:15}).error)
  s=play(s,5,'offer',{other:3,give:[0],take:[],pay:0,ask:15})
  s=play(s,3,'accept')
  assert.equal(s.phase,'inherit')
  s=play(s,5,'keep')
  assert.equal(player(s,5).cash,4)
  assert.equal(s.turn,3)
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
test('机器人协商最后一块地，拒绝低价，成交后均衡建设，不循环发起报价',()=>{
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
    for(let i=0;i<5000&&!s.winner;i++){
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
test('两副牌各 16 张，金额、移动、免狱和维修参数逐项核对',()=>{
  const ids=kind=>cards.filter(c=>c.deck===kind)
  const news=ids('news'),fund=ids('fund')
  for(const deck of [news,fund]){
    assert.equal(deck.length,16)
    assert.equal(deck.filter(c=>c.pass).length,1)
    assert.equal(deck.filter(c=>c.jail).length,1)
    assert.equal(deck.filter(c=>c.to===START).length,1)
  }
  const amounts=deck=>deck.filter(c=>c.cash).map(c=>c.cash).sort((a,b)=>a-b)
  assert.deepEqual(amounts(news),[-15,50,150])
  assert.deepEqual(amounts(fund),[-100,-50,-50,10,20,25,50,100,100,100,200])
  assert.deepEqual(news.filter(c=>c.to!=null).map(c=>board[c.to].name).sort(),['明珠路','市政厅','日光湾','松园','江北站'].sort())
  assert.deepEqual(news.filter(c=>c.nearest).map(c=>c.nearest).sort(),['rail','rail','utility'])
  assert.deepEqual(news.filter(c=>c.steps).map(c=>c.steps),[-3])
  assert.deepEqual(cards.filter(c=>c.each).map(c=>c.each),[-50,10])
  assert.deepEqual(cards.filter(c=>c.house).map(c=>[c.house,c.hotel]),[[25,100],[40,115]])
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
  const back=cardWhere(c=>c.steps===-3),fund=cardWhere(c=>c.deck==='fund'&&c.to===START)
  s.deck.fund=[fund,...s.deck.fund.filter(i=>i!==fund)]
  s=draw(s,back)
  assert.equal(s.deck.news.at(-1),back)
  assert.deepEqual(s.track,[31,30,29])
  assert.equal(s.card,fund)
  assert.equal(player(s,1).cash,1500)
  s=play(s,1,'reveal')
  assert.equal(s.deck.fund.at(-1),fund)
  assert.equal(player(s,1).at,START)
  assert.equal(player(s,1).cash,1700)
  assert.ok(attempt(s,1,'reveal').error)
})
test('维修只算个人现有建筑，酒店与交回的房屋不重复，出售后账单不重算',()=>{
  for(const [deck,cost] of [['news',200],['fund',275]]){
    const id=cardWhere(c=>c.deck===deck&&c.house)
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
test('建房取决于完整色组，不看棋子位置，抵押、非均衡建设均不可绕过',()=>{
  for(const group of groups.slice(0,7)){
    let s=initial()
    const [at,...rest]=group
    player(s,3).at=at
    own(s,3,at)
    assert.ok(attempt(s,3,'build',{at}).error)
    own(s,3,...rest)
    player(s,3).at=START
    s.lands[rest[0]].mortgaged=true
    assert.ok(attempt(s,3,'build',{at}).error)
    s.lands[rest[0]].mortgaged=false
    s=play(s,3,'build',{at})
    assert.equal(s.lands[at].level,1)
    assert.equal(s.turn,1)
    assert.ok(attempt(s,3,'build',{at}).error)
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
  s=play(s,1,'build',{at:0})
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
test('在押不能通过短缺竞拍拿到建筑，仍可参加银行地契拍卖',()=>{
  for(const hotel of [false,true]){
    const s=shortageFixture(hotel)
    Object.assign(player(s,3),{at:JAIL,jail:2})
    const done=play(s,1,'build',{at:groups[hotel?1:3][0]})
    assert.equal(done.auction,null)
    assert.equal(stock(done)[hotel?'hotels':'houses'],0)
  }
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
    assert.equal(play(s,1,'build',{at:0}).lands[0].level,1)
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
