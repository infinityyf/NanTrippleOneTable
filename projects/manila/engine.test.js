import {test} from 'node:test'
import assert from 'node:assert/strict'
import {makeDriver} from './rules.js'
import {run} from './runtime.js'
import {think} from './bots.js'
import {net,routes,capacity,canBoard,opening,goods,advance,repay,minimumPrice,prices,payouts,moorage,vacancies,berthFee,costs,price} from './market.js'
const make=(seats=[1,3,5],dice=[])=>{
 const d=makeDriver(()=>dice.shift()??3)
 const s=d.setup({seats})
 const act=(type,fields={},seat=s.turn)=>d.reduce(s,{seat,action:{type,...fields}})
 act('oldest',{seat:seats[0]})
 function setup(starts=[3,3,3]){
   act('bid',{amount:1})
   while(s.phase==='auction')act('bid',{amount:0})
   act('buy',{cargo:null})
   act('plan',{cargo:[0,1,2],starts})
 }
 const fill=()=>{while(s.phase==='place')act('place',{spot:'pass'})}
 return {d,s,act,setup,fill}
}
test('平台开局只选真人，跨空座顺时针竞拍，起拍人不改变座位与手牌',()=>{
 const d=makeDriver(),seats=[1,2,4,5],bots=[1,4]
 const {state,views}=run(d,{op:'setup',seats,bots})
 assert.equal(state.phase,'opening');assert.equal(state.turn,2)
 assert.deepEqual(views[0].humans,[2,5]);assert.equal(views[0].stock,null)
 const choose=(seat,p)=>run(d,{op:'act',state,seats,seat,action:{type:'oldest',seat:p}})
 assert.equal(choose(5,2).error.code,'TURN')
 assert.equal(choose(2,4).error.code,'SEAT')
 assert.equal(choose(2,3).error.code,'SEAT')
 assert.equal(run(d,{op:'act',state,seats,seat:2,action:{type:'bid',amount:1}}).error.code,'PHASE')
 const picked=choose(2,5)
 assert.equal(picked.state.turn,5);assert.deepEqual(picked.state.seats,seats)
 assert.deepEqual(picked.state.hands,state.hands)
 const next=run(d,{op:'act',state:picked.state,seats,seat:5,action:{type:'bid',amount:1}})
 assert.equal(next.state.turn,1)
 assert.equal(run(d,{op:'bot',seats,seat:1,view:next.views[1]}).action.type,'bid')
 const solo=run(d,{op:'setup',seats,bots:[1,2,4]}).state
 assert.equal(solo.phase,'auction');assert.equal(solo.turn,5)
})
test('最高报价必须始终可付，拒绝超额赎回后最后一人仍可退出',()=>{
 const {s,d,act}=make()
 act('loan');act('bid',{amount:54});act('bid',{amount:0})
 const before=structuredClone(s)
 const result=run(d,{op:'act',seats:s.seats,state:s,seat:1,action:{type:'redeem'}})
 assert.equal(result.error.code,'BID_RESERVED')
 assert.deepEqual(s,before)
 act('bid',{amount:0})
 assert.equal(s.phase,'buy');assert.equal(s.captain,1)
 assert.equal(s.cash[1],0);assert.equal(s.debt[1],2)
})
test('恰能支付时允许赎回，被超价后解除限制，非领先者不受影响',()=>{
 for(const amount of [51,52]){
   const {s,act}=make()
   act('loan');act('bid',{amount})
   if(amount===52){
     assert.throws(()=>act('redeem',{},1),{code:'BID_RESERVED'})
     act('bid',{amount:53})
   }
   act('redeem',{},1)
   assert.equal(s.cash[1],27);assert.equal(s.debt[1],0)
   while(s.phase==='auction')act('bid',{amount:0})
   assert.equal(s.captain,amount===51?1:3)
   assert.equal(s.cash[s.captain],amount===51?0:1)
 }
})
test('竞价加价、退出、付款、购股与分配起点',()=>{
 const {d,s,act}=make()
 assert.throws(()=>act('bid',{amount:1},3),{code:'TURN'})
 act('bid',{amount:3});act('bid',{amount:4})
 assert.throws(()=>act('bid',{amount:4}),{code:'BID'})
 act('bid',{amount:0});act('bid',{amount:0})
 assert.equal(s.captain,3);assert.equal(s.cash[3],opening.cash-4)
 act('buy',{cargo:2});assert.equal(s.cash[3],opening.cash-4-minimumPrice)
 assert.throws(()=>act('plan',{cargo:[0,0,1],starts:[3,3,3]}),{code:'PLAN'})
 assert.throws(()=>act('plan',{cargo:[0,1,2],starts:[2,3,3]}),{code:'PLAN'})
 assert(!d.action.safeParse({type:'plan',cargo:[0,1,2],starts:[6,2,1]}).success)
 assert(!d.action.safeParse({type:'roll',dice:[6,6,6]}).success)
 act('plan',{cargo:[3,2,1],starts:[4,3,2]})
 assert.equal(s.turn,3)
})
test('三人先派两圈，退出者不再派人；四五人只派一圈',()=>{
 for(const seats of [[1,3,5],[1,2,4,5],[1,2,3,4,5]]){
  const {s,act,setup}=make(seats);setup()
  const turns=[]
  while(s.phase==='place'){
    turns.push(s.turn);act('place',{spot:turns.length===1?'pass':'boat'+((turns.length-1)%3)})
  }
  assert.deepEqual(turns,seats.length===3?[1,3,5,3,5]:seats)
  assert.equal(s.phase,'roll')
 }
})
test('二掷海盗先后登船，第二名接替，三掷由新船长选择去向',()=>{
 const {s,act,setup,fill}=make([1,3,5],[4,4,4,6,5,5,1,1,6])
 setup();act('place',{spot:'pirate'});act('place',{spot:'pirate'});fill()
 act('roll');act('roll')
 assert.equal(s.phase,'board');assert.equal(s.turn,1)
 act('board',{lane:0});assert.equal(s.turn,3);act('board',{lane:null});assert.equal(s.phase,'roll');assert.deepEqual(s.pirates,[3])
 act('roll');assert.equal(s.phase,'raid');assert.equal(s.turn,3)
 act('raid',{dest:'yard'})
 assert.equal(s.gains[1],goods[0].purse);assert.equal(s.gains[3],goods[1].purse);assert.deepEqual(s.prices,[prices[1],0,prices[1],0])
 assert.equal(s.phase,'ledger')
 act('next');assert.equal(s.round,2)
})
test('小领航先手，推到关口没有海盗触发，过线后大领航不能拉回',()=>{
 const {s,act,setup,fill}=make([1,3,5],[4,4,4,6,5,5])
 setup();act('place',{spot:'pilot2'});act('place',{spot:'pilot1'});fill()
 act('roll');act('roll')
 assert.equal(s.turn,3);assert.equal(s.pilot,1)
 assert.throws(()=>act('pilot',{moves:[1,1,0]}),{code:'PILOT'})
 act('pilot',{moves:[1,0,0]})
 assert.equal(s.turn,1);assert.equal(s.boats[0].dest,'dock')
 assert.throws(()=>act('pilot',{moves:[-1,0,0]}),{code:'PILOT'})
 act('pilot',{moves:[0,1,-1]})
 assert.equal(s.phase,'roll');assert.equal(s.boats[1].pos,13)
})
test('第三掷停关口无海盗正常到港；多船被劫须逐船决定',()=>{
 for(const pirate of [true,false]){
  const {s,act,setup,fill}=make([1,3,5],[3,3,3,3,3,3,4,4,4])
  setup()
  if(pirate)act('place',{spot:'pirate'})
  fill();act('roll');act('roll');act('roll')
  if(pirate){
    for(const i of [0,1,2]){assert.equal(s.target,i);act('raid',{dest:i===1?'yard':'dock'})}
    assert.equal(s.gains[1],goods.slice(0,3).reduce((t,g)=>t+g.purse,0))
  }else assert(s.boats.every(b=>b.dest==='dock'))
  assert.equal(s.phase,'ledger')
 }
})
test('保险人赔付包含无人泊位，公库补足，船厂收到一次货款',()=>{
 const {s,act,setup,fill}=make([1,3,5],Array(9).fill(1))
 setup();s.cash[1]=0;s.debt[1]=opening.handSize
 act('place',{spot:'yard0'});act('place',{spot:'insure'});fill()
 s.cash[3]=1;s.debt[3]=opening.handSize
 act('roll');act('roll');act('roll')
 assert.equal(s.gains[1],moorage[0]);assert.equal(s.covered,payouts.at(-1)-1);assert.equal(s.cash[3],0)
})
test('抵押、赎回，终局先计全股市值再扣未赎回数，分数按真实席位排列',()=>{
 const {s,act,fill}=make([1,3,5],Array(9).fill(6))
 act('bid',{amount:opening.cash+1});act('bid',{amount:0});act('bid',{amount:0})
 assert.equal(s.cash[1],advance-1);assert.equal(s.debt[1],1)
 s.cash[1]+=repay-advance+3;act('redeem');assert.equal(s.cash[1],2);assert.equal(s.debt[1],0)
 act('buy',{cargo:null});act('plan',{cargo:[0,1,2],starts:[3,3,3]})
 s.debt[3]=1;s.prices[1]=prices.at(-2)
 fill();act('roll');act('roll');const out=act('roll')
 assert.equal(s.phase,'end');assert.deepEqual(out.scores,s.seats.map(p=>net(s.cash[p],s.debt[p],s.hands[p],s.prices)))
})
test('所有投影视图隔离，牌数守恒，电脑完整对局 150 局',()=>{
 const d=makeDriver()
 for(let i=0;i<150;i++){
  const seats=[1,3,5,6,9].slice(0,3+i%3)
  let {state:s,views}=run(d,{op:'setup',seats,bots:seats})
  assert.equal(views[0].stock,null);assert(!('hands' in views[0]))
  assert.deepEqual(views[2].stock,s.hands[3])
  let steps=0
  while(s.phase!=='end'){
   assert(++steps<1800)
   const seat=s.turn,view=d.project(s,seat)
   const action=i<3?run(d,{op:'bot',seat,seats,view}).action:think(view)
   if(steps===1)assert.equal(run(d,{op:'bot',seat:seats[1],seats,view:d.project(s,seats[1])}).action,null)
   if(i<3){
    const result=run(d,{op:'act',state:s,seat,seats,action})
    assert(!result.error,JSON.stringify(result.error));s=result.state
   }else d.reduce(s,{seat,action})
   for(const p of seats){assert(s.cash[p]>=0&&Number.isInteger(s.cash[p]));assert(s.debt[p]<=s.counts[p])}
   for(let k=0;k<4;k++)assert.equal(s.bank[k]+seats.reduce((t,p)=>t+s.hands[p][k],0),opening.sharesPerCargo)
   s.boats.forEach((b,i)=>assert(b.pos>=0&&b.pos<=routes[i].line+1&&b.crew.length<=capacity(b)))
  }
 }
})

test('首航不擅自指派港务长，后续无人出价由上任留任',()=>{
 const {s,act,fill}=make()
 assert.throws(()=>act('bid',{amount:1,agreed:1}),{code:'RULING'})
 act('bid',{amount:0});act('bid',{amount:0})
 assert.throws(()=>act('bid',{amount:0}),{code:'RULING'})
 assert.throws(()=>act('bid',{amount:0,agreed:2}),{code:'RULING'})
 act('bid',{amount:0,agreed:3})
 assert.equal(s.phase,'consent');assert.equal(s.captain,null)
 act('consent',{accept:true});act('consent',{accept:true})
 assert.equal(s.captain,3)
 act('buy',{cargo:null});act('plan',{cargo:[0,1,2],starts:[3,3,3]})
 fill();act('roll');act('roll');act('roll');act('next')
 assert.equal(s.turn,3)
 for(let j=0;j<3;j++)act('bid',{amount:0})
 assert.equal(s.captain,3)
})
test('首航协商有人反对时从原起拍人重拍，不重发股票',()=>{
 const seats=[1,2,4,5],d=makeDriver()
 let {state:s}=run(d,{op:'setup',seats,bots:[2]})
 const hands=structuredClone(s.hands)
 const submit=action=>{
   const result=run(d,{op:'act',state:JSON.parse(JSON.stringify(s)),seat:s.turn,seats,action})
   assert(!result.error,result.error?.message);s=result.state
 }
 submit({type:'oldest',seat:4})
 for(const p of [4,5,1,2]){
   assert.equal(s.turn,p)
   submit({type:'bid',amount:0,...(p===2?{agreed:1}:{})})
 }
 assert.equal(s.turn,4);assert.equal(s.proposal,1)
 submit({type:'consent',accept:true})
 assert.equal(s.turn,5)
 submit({type:'consent',accept:false})
 assert.equal(s.phase,'auction');assert.equal(s.turn,4);assert.equal(s.first,4)
 assert.equal(s.round,1);assert.equal(s.proposal,null);assert.deepEqual(s.pass,[])
 assert.deepEqual(s.hands,hands)
 submit({type:'bid',amount:1});assert.equal(s.turn,5)
})
test('提案发起者和电脑不重复确认，只有在座真人可确认',()=>{
 const seats=[1,2,3,4],d=makeDriver()
 const s=d.setup({seats,bots:[2,3]})
 const play=(seat,action)=>d.reduce(s,{seat,action})
 play(1,{type:'oldest',seat:1})
 for(const p of [1,2,3])play(p,{type:'bid',amount:0})
 play(4,{type:'bid',amount:0,agreed:1})
 assert.equal(s.turn,1)
 for(const p of [null,4,2])assert.throws(()=>play(p,{type:'consent',accept:true}),{code:'TURN'})
 play(1,{type:'consent',accept:true})
 assert.equal(s.phase,'buy');assert.equal(s.captain,1);assert.equal(s.cash[1],30)
})
test('2005 年救济按全部可用额度判定，交余款可派海盗，不能借机拿保险',()=>{
 for(const cash of [0,1,2]){
   const {s,act,setup}=make()
   setup()
   // Leave the cheapest charged space at 2.
   s.boats[0].crew=[3]
   s.cash[1]=cash
   assert(vacancies(s,1).some(a=>a.key==='insure'))
   s.debt[1]=s.counts[1]
   const options=vacancies(s,1)
   if(cash===2){
     assert(options.some(a=>a.key==='insure'))
     assert(!options.some(a=>a.key==='pirate'))
     act('place',{spot:'boat0'})
   }else{
     assert(!options.some(a=>a.key==='insure'))
     assert(options.every(a=>a.relief&&a.cost===cash))
     assert.throws(()=>act('place',{spot:'insure'}),{code:'POSITION'})
     act('place',{spot:'pirate'})
     assert.deepEqual(s.pirates,[1])
   }
   assert.equal(s.cash[1],0)
 }
})
test('五人局两掷后全部抵港，收费位全满时仍可正常投保',()=>{
 const {s,setup,act}=make([1,2,3,4,5],Array(6).fill(6))
 setup()
 for(const side of ['dock','yard']){
   for(const spot of [side+'0',side+'1',side+'2','pirate',side==='dock'?'pilot1':'pilot2'])act('place',{spot})
   act('roll')
 }
 assert(s.boats.every(b=>b.dest==='dock'))
 assert.deepEqual(vacancies(s,1).map(a=>a.key),['insure'])
 const before=s.cash[1]
 act('place',{spot:'insure'})
 assert.equal(s.cash[1],before+10)
})
test('三、四、五人各派满全部帮手，领航先小后大，三掷后整航分账',()=>{
 for(const count of [3,4,5]){
   const {s,act,setup}=make([1,2,3,4,5].slice(0,count),[3,3,3,3,3,3,4,4,4])
   const spots=['pilot1','pilot2','insure','dock0','dock1','dock2','yard0','yard1','yard2','boat0','boat1','boat2','boat0','boat1','boat2']
   setup()
   const turns=[]
   for(let roll=0;roll<3;roll++){
     const expected=roll===0&&count===3?2*count:count
     for(let i=0;i<expected;i++){
       assert.equal(s.phase,'place');assert.equal(s.turn,1+i%count)
       turns.push(s.turn);act('place',{spot:spots.shift()})
     }
     if(roll===2){
       assert.equal(s.turn,1);act('pilot',{moves:[1,0,0]})
       assert.equal(s.turn,2);act('pilot',{moves:[0,-1,0]})
     }
     assert.equal(s.phase,'roll');act('roll')
   }
   assert.equal(turns.length,count===3?12:3*count)
   assert.equal(s.phase,'ledger')
   assert.deepEqual(s.boats.map(b=>b.dest),['dock','yard','dock'])
   assert.deepEqual(s.prices,[5,0,5,0])
   // In a four-player game seat 3 also occupies the first repair berth.
   assert.equal(s.repairs,count===4?0:6)
 }
})
test('持股者等待中可抵押赎回，行动权不变，观众不能借款',()=>{
 const {s,act}=make()
 assert.throws(()=>act('loan',{},null),{code:'TURN'})
 for(let i=0;i<opening.handSize;i++)act('loan',{},3)
 assert.equal(s.cash[3],opening.cash+advance*opening.handSize);assert.equal(s.turn,1)
 assert.throws(()=>act('loan',{},3),{code:'DEBT'})
 act('redeem',{},3);assert.equal(s.debt[3],opening.handSize-1);assert.equal(s.cash[3],opening.cash+advance*opening.handSize-repay)
 assert.equal(s.turnId,1)
 act('bid',{amount:2})
 assert.equal(s.turnId,2)
})

test('开局现金、股数、空位报价和海盗登船上限来自同一配置',()=>{
 const {s,setup}=make([1,2,3,4,5])
 for(const seat of s.seats){
   assert.equal(s.cash[seat],opening.cash)
   assert.equal(s.hands[seat].reduce((t,c)=>t+c,0),opening.handSize)
 }
 setup()
 const b=s.boats[0];b.pos=routes[0].line
 for(const [i,g] of goods.entries()){
   b.cargo=i
   for(let filled=0;filled<=g.fees.length;filled++){
    b.crew=Array(filled).fill(1)
    const price=vacancies(s,1).find(a=>a.key==='boat0')?.cost
    assert.equal(price,g.fees[filled])
    assert.equal(canBoard(s,0),filled<g.fees.length)
   }
 }
})
test('不同船舱容量独立计算，满员后两个上船入口都关闭',()=>{
 const {s,setup}=make();setup()
 const b=s.boats[0],g=goods[b.cargo],saved=g.fees
 try{
   g.fees=saved.slice(0,2);b.crew=[1,3];b.pos=routes[0].line
   assert.equal(capacity(b),2);assert.equal(canBoard(s,0),false)
   const open=vacancies(s,5).map(x=>x.key)
   assert(!open.includes('boat0'));assert(open.includes('boat1'))
 }finally{g.fees=saved}
})

test('泊位表的门槛、实际费用预览及保险人自占船坞',async()=>{
 const {berthInfo,berthChoice}=await import('./berths.js')
 const {s,setup}=make()
 setup()
 for(let i=0;i<=3;i++){
   s.boats.forEach((b,k)=>b.dest=k<i?'dock':'yard')
   for(let j=0;j<3;j++){
     assert.equal(berthInfo(s,'dock'+j).hit,i>=j+1)
     assert.equal(berthInfo(s,'yard'+j).hit,3-i>=j+1)
   }
 }
 s.jobs.insure=3
 const special={key:'yard0',cost:0,relief:true}
 assert.equal(berthInfo(s,'yard0',special).fee,0)
 assert.match(berthChoice(s,special,3),/少赔.*不亏钱/)
 assert.match(berthChoice(s,special,1),/领.*不亏钱/)
 s.jobs.yard0=3
 assert.equal(berthInfo(s,'yard0').insured,true)
 s.phase='ledger'
 assert.equal(berthInfo(s,'yard0').result,'未达标')
 assert.equal(berthInfo(s,'dock2').result,'达标')
})


test('基础经济表与实际开局、库存和最低购股价一致',()=>{
 assert.deepEqual(goods.map(g=>g.reference),['人参','丝绸','玉石','肉豆蔻'])
 assert.deepEqual(opening,{cash:30,sharesPerCargo:5,dealPoolPerCargo:3,handSize:2})
 assert.deepEqual([minimumPrice,advance,repay],[5,12,15])
 assert.deepEqual(prices,[0,5,10,20,30])
 assert.deepEqual(goods.map(g=>[g.name,g.fees,g.purse]),[
  ['朱漆',[1,2,3],18],['白瓷',[3,4,5],30],['靛蓝',[3,4,5,5],36],['金茶',[2,3,4],24]
 ])
 assert.deepEqual(berthFee,[4,3,2])
 assert.deepEqual(moorage,[6,8,15])
 assert.deepEqual(costs,{pirate:5,pilot1:2,pilot2:5,insuranceIncome:10})
 assert.deepEqual(payouts,[0,6,14,29])
 const {s,act}=make([1,2,3,4,5])
 assert.equal(s.bank.reduce((a,b)=>a+b),10)
 assert(s.bank.every(n=>n>=2&&n<=5))
 assert.equal(price(s,2),5)
 assert.throws(()=>act('bid',{amount:55}),{code:'BID'})
 act('bid',{amount:54})
 while(s.phase==='auction')act('bid',{amount:0})
 assert.equal(s.debt[1],2)
 assert.equal(s.cash[1],0)
 assert.equal(net(30,2,[1,2,1,0],[5,10,20,30]),45)
})
test('靛蓝四席依次付 3、4、5、5，满船不能再派，四名帮手各分 9',()=>{
 const {s,act,setup,fill}=make([1,2,3,4,5],[1,1,4,1,1,4,1,1,4])
 setup()
 const fees=[3,4,5,5]
 for(const [index,fee] of fees.entries()){
   const p=s.turn,cash=s.cash[p]
   assert.equal(p,index+1)
   const offer=vacancies(s,p).find(a=>a.key==='boat2')
   assert.equal(offer.hint.includes('上船后满员'),index===3)
   act('place',{spot:'boat2'})
   assert.equal(cash-s.cash[p],fee)
 }
 assert.throws(()=>act('place',{spot:'boat2'}),{code:'POSITION'})
 fill();act('roll');fill();act('roll');act('roll')
 assert.equal(s.phase,'ledger')
 assert.deepEqual(s.gains,{1:9,2:9,3:9,4:9})
 assert.deepEqual(s.prices,[0,0,5,0])
})
test('第二掷海盗可以登上靛蓝第四个空位，满员后副手不能替换船员',()=>{
 const {s,act,setup,fill}=make([1,2,3,4,5],[1,1,5,1,1,5,1,1,1])
 setup()
 for(const spot of ['pirate','pirate','boat2','boat2','boat2'])act('place',{spot})
 act('roll');fill();act('roll')
 assert.equal(s.phase,'board')
 act('board',{lane:2})
 assert.deepEqual(s.boats[2].crew,[3,4,5,1])
 assert.deepEqual(s.pirates,[2])
 assert.equal(s.phase,'roll')
 act('roll')
 assert.deepEqual(s.gains,{1:9,3:9,4:9,5:9})
})
test('保险先收 10，两船送修赔 14，两个船坞分别领 6 和 8',()=>{
 const {s,act,setup,fill}=make([1,2,3,4],[1,1,4,1,1,4,1,1,4])
 setup()
 const initial=s.cash[1]
 for(const spot of ['insure','yard0','yard1','dock0'])act('place',{spot})
 assert.equal(s.cash[1],initial+10)
 act('roll');fill();act('roll');act('roll')
 assert.equal(s.repairs,14)
 assert.equal(s.cash[1],initial-4)
 assert.deepEqual(s.gains,{1:-14,2:6,3:8,4:6})
})
test('连续四航到港才触及 30 金，未赎回股份每股扣 15',()=>{
 const {s,act,setup,fill}=make([1,3,5],Array(36).fill(4))
 for(const value of [5,10,20,30]){
   if(value>5)act('next')
   setup()
   if(value===5)act('loan',{},3)
   fill();act('roll');act('roll');act('roll')
   assert.deepEqual(s.prices,[value,value,value,0])
   assert.equal(s.phase,value===30?'end':'ledger')
 }
 const result=s.results.find(r=>r.seat===3)
 assert.equal(result.score,30+12+30*(2-s.hands[3][3])-15)
})
