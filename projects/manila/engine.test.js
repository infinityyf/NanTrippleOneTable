import {test} from 'node:test'
import assert from 'node:assert/strict'
import {makeDriver} from './rules.js'
import {run} from './runtime.js'
import {think} from './bots.js'
import {net,routes,capacity,canBoard,opening,goods,advance,repay,minimumPrice,prices,payouts,moorage,vacancies,berthFee,costs,price} from './market.js'
const make=(seats=[1,3,5],dice=[])=>{
 const d=makeDriver(()=>dice.shift()??3,()=>0)
 const s=d.setup({seats})
 const act=(type,fields={},seat=s.turn)=>d.reduce(s,{seat,action:{type,...fields}})
 const borrow=(seat=s.turn)=>act('loan',{cargo:s.hands[seat].findIndex((n,k)=>n>s.mortgages[seat][k])},seat)
 const pay=()=>d.reduce(s,{seat:s.turn,action:d.bot(d.project(s,s.turn),s.turn)})
 function setup(starts=[3,3,3]){
   act('bid',{amount:1})
   while(s.phase==='auction')act('bid',{amount:0})
   act('buy',{cargo:null})
   act('plan',{cargo:[0,1,2],starts})
 }
 const fill=()=>{while(s.phase==='place')act('place',{spot:'pass'})}
 return {d,s,act,setup,fill,borrow,pay}
}
test('随机起拍覆盖每个在座玩家和电脑，跳过空席，重连不重抽',()=>{
 const seats=[1,2,4,5],bots=[1,4]
 for(const [i,p] of seats.entries()){
   const d=makeDriver(undefined,n=>{assert.equal(n,seats.length);return i})
   const {state,views}=run(d,{op:'setup',seats,bots})
   assert.equal(state.phase,'auction');assert.equal(state.turn,p);assert.equal(state.first,p)
   assert.deepEqual(state.seats,seats)
   assert.deepEqual(run(d,{op:'project',state:structuredClone(state),seats}).views,views)
   assert.equal(run(d,{op:'bot',seats,seat:p,view:views[i+1]}).action.type,'bid')
   const next=run(d,{op:'act',state,seats,seat:p,action:{type:'bid',amount:1}})
   assert.equal(next.state.turn,seats[(i+1)%seats.length])
   assert.deepEqual(next.state.hands,state.hands)
   for(const action of [{type:'oldest',seat:p},{type:'consent',accept:true},{type:'bid',amount:0,agreed:p}])
     assert.equal(run(d,{op:'act',state,seats,seat:p,action}).error.code,'INVALID')
 }
})
test('最高报价必须始终可付，拒绝超额赎回后最后一人仍可退出',()=>{
 const {s,d,act,borrow,pay}=make()
 borrow();act('bid',{amount:54});act('bid',{amount:0})
 const before=structuredClone(s)
 const result=run(d,{op:'act',seats:s.seats,state:s,seat:1,action:{type:'redeem'}})
 assert.equal(result.error.code,'BID_RESERVED')
 assert.deepEqual(s,before)
 act('bid',{amount:0})
 assert.equal(s.phase,'payBid');assert.equal(s.cash[1],42);assert.equal(s.debt[1],1)
 pay()
 assert.equal(s.phase,'buy');assert.equal(s.captain,1)
 assert.equal(s.cash[1],0);assert.equal(s.debt[1],2)
})
test('恰能支付时允许赎回，被超价后解除限制，非领先者不受影响',()=>{
 for(const amount of [51,52]){
   const {s,act,borrow,pay}=make()
   borrow();act('bid',{amount})
   if(amount===52){
     assert.throws(()=>act('redeem',{},1),{code:'BID_RESERVED'})
     act('bid',{amount:53})
   }
   act('redeem',{},1)
   assert.equal(s.cash[1],27);assert.equal(s.debt[1],0)
   while(s.phase==='auction')act('bid',{amount:0})
   assert.equal(s.captain,amount===51?1:3)
   assert.equal(s.phase,'payBid');pay()
   assert.equal(s.cash[s.captain],amount===51?0:1)
 }
})
test('超现金出价只在中标后选股，未中标不借钱，刷新与公开视图不泄露抵押种类',()=>{
 const {s,d,act}=make()
 s.hands[3]=[1,0,0,1]
 act('bid',{amount:31});act('bid',{amount:32});act('bid',{amount:0});act('bid',{amount:0})
 assert.equal(s.phase,'payBid');assert.equal(s.turn,3)
 assert.equal(s.debt[1],0);assert.equal(s.debt[3],0)
 const seats=s.seats,state=structuredClone(s)
 const attempt=(action,seat=3)=>run(d,{op:'act',state,seats,seat,action})
 const pay={type:'pay',collateral:[0,0,0,1]}
 assert.equal(attempt(pay,1).error.code,'TURN')
 for(const action of [{type:'loan',cargo:0},{type:'redeem'},{type:'buy',cargo:null}]){
  assert.equal(attempt(action).error.code,'PAYMENT')
 }
 for(const collateral of [[0,0,0,0],[0,1,0,0],[1,0,0,1]])assert.equal(attempt({type:'pay',collateral}).error.code,'DEBT')
 assert.equal(attempt({type:'pay',collateral:[-1,0,0,2]}).error.code,'INVALID')
 const result=attempt(pay),other=attempt({type:'pay',collateral:[1,0,0,0]})
 assert.equal(result.state.phase,'buy');assert.equal(result.state.cash[3],10)
 assert.deepEqual(result.views[2].pledged,pay.collateral)
 for(const i of [0,1,3])assert.deepEqual(result.views[i],other.views[i])
 assert.deepEqual(run(d,{op:'project',seats,state:result.state}).views,result.views)
 assert.deepEqual(s,state)
})
test('买股和派人一次确认所选抵押，不能押尚未买到的股票、重押或超额借款',()=>{
 const {s,d,act}=make()
 s.hands[1]=[1,0,0,1]
 for(const p of s.seats)act('bid',{amount:0})
 s.cash[1]=0
 const attempt=action=>run(d,{op:'act',state:s,seats:s.seats,seat:1,action})
 assert.equal(attempt({type:'loan'}).error.code,'INVALID')
 for(const collateral of [undefined,[0,1,0,0],[1,0,0,1]]){
  assert.equal(attempt({type:'buy',cargo:1,collateral}).error.code,'DEBT')
 }
 assert.equal(s.debt[1],0);assert.equal(s.counts[1],2)
 act('buy',{cargo:1,collateral:[0,0,0,1]})
 assert.equal(s.cash[1],7);assert.equal(s.counts[1],3)
 assert.deepEqual(s.mortgages[1],[0,0,0,1])
 act('plan',{cargo:[0,1,2],starts:[3,3,3]})
 const place={type:'place',spot:'pirate'}
 assert.equal(attempt({...place,collateral:[0,1,0,0]}).error.code,'DEBT')
 s.cash[1]=1
 for(const collateral of [undefined,[0,0,0,1]])assert.equal(attempt({...place,collateral}).error.code,'DEBT')
 assert.deepEqual(s.pirates,[])
 act('place',{spot:'pirate',collateral:[0,1,0,0]})
 assert.deepEqual(s.pirates,[1]);assert.equal(s.cash[1],8);assert.deepEqual(s.mortgages[1],[0,1,0,1])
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
 const {s,act,setup,fill,borrow}=make([1,3,5],Array(9).fill(1))
 setup()
 act('place',{spot:'yard0'});act('place',{spot:'insure'});fill()
 borrow(3);borrow(3);s.cash[3]=1
 act('roll');act('roll');act('roll')
 assert.equal(s.gains[1],moorage[0]);assert.equal(s.covered,payouts.at(-1)-1);assert.equal(s.cash[3],0)
})
test('抵押、赎回，终局先计全股市值再扣未赎回数，分数按真实席位排列',()=>{
 const {s,act,fill,pay,borrow}=make([1,3,5],Array(9).fill(6))
 act('bid',{amount:opening.cash+1});act('bid',{amount:0});act('bid',{amount:0})
 pay()
 assert.equal(s.cash[1],advance-1);assert.equal(s.debt[1],1)
 s.cash[1]+=repay-advance+3;act('redeem');assert.equal(s.cash[1],2);assert.equal(s.debt[1],0)
 act('buy',{cargo:null});act('plan',{cargo:[0,1,2],starts:[3,3,3]})
 borrow(3);s.prices[1]=prices.at(-2)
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
   if(steps===1)assert.equal(run(d,{op:'bot',seat:seats.find(p=>p!==seat),seats,view:d.project(s,seats.find(p=>p!==seat))}).action,null)
   if(i<3){
    const result=run(d,{op:'act',state:s,seat,seats,action})
    assert(!result.error,JSON.stringify(result.error));s=result.state
   }else d.reduce(s,{seat,action})
   for(const p of seats){assert(s.cash[p]>=0&&Number.isInteger(s.cash[p]));assert(s.debt[p]<=s.counts[p])
     assert.equal(s.debt[p],s.mortgages[p].reduce((a,b)=>a+b,0))
     assert(s.mortgages[p].every((n,k)=>n>=0&&n<=s.hands[p][k]))
   }
   for(let k=0;k<4;k++)assert.equal(s.bank[k]+seats.reduce((t,p)=>t+s.hands[p][k],0),opening.sharesPerCargo)
   s.boats.forEach((b,i)=>assert(b.pos>=0&&b.pos<=routes[i].line+1&&b.crew.length<=capacity(b)))
  }
 }
})

test('首航全员退出由起拍人免费就任，以后由上任免费留任',()=>{
 const {s,act,fill}=make()
 const pass=()=>{for(let j=0;j<3;j++)act('bid',{amount:0})}
 const before=structuredClone(s.cash)
 pass()
 assert.equal(s.phase,'buy');assert.equal(s.captain,1);assert.deepEqual(s.cash,before)
 const finishRound=()=>{
   act('buy',{cargo:null});act('plan',{cargo:[0,1,2],starts:[3,3,3]})
   fill();act('roll');act('roll');act('roll');act('next')
 }
 finishRound()
 act('bid',{amount:0});act('bid',{amount:2});act('bid',{amount:0})
 assert.equal(s.captain,3)
 finishRound()
 assert.equal(s.turn,3)
 pass()
 assert.equal(s.captain,3);assert.equal(s.turn,3);assert.equal(s.cash[3],28)
})
test('最后一个待出价的电脑没有钱时可退出，不强制出价',()=>{
 const {s,d,act,borrow}=make()
 act('bid',{amount:0});act('bid',{amount:0})
 borrow();borrow();s.cash[5]=0
 const bid=d.bot(d.project(s,5),5)
 assert.deepEqual(bid,{type:'bid',amount:0})
 d.reduce(s,{seat:5,action:bid})
 assert.equal(s.captain,1)
})
test('救济须无股可押且付不起最低收费，只能交出余款上最便宜的在航船',()=>{
 for(const cash of [0,1,2]){
   const {s,act,setup,borrow}=make()
   setup();s.boats[0].crew=[3];s.cash[1]=cash
   assert(vacancies(s,1).some(a=>a.key==='insure'))
   borrow();borrow();s.cash[1]=cash
   const options=vacancies(s,1)
   if(cash===2){
     assert(options.some(a=>a.key==='insure'))
     assert(!options.some(a=>a.relief))
   }else{
     assert.deepEqual(options.map(a=>a.key),['boat0'])
     assert(options.every(a=>a.relief&&a.cost===cash))
     for(const spot of ['insure','pirate','pilot1','dock0','yard1','boat2'])
       assert.throws(()=>act('place',{spot}),{code:'POSITION'})
   }
   act('place',{spot:'boat0'})
   assert.equal(s.cash[1],0);assert.deepEqual(s.boats[0].crew,[3,1])
 }
})
test('救济允许并列最低价，满船和已到港船除外，若无空船位只能停派',()=>{
 const {s,act,setup,borrow}=make()
 setup();borrow();borrow();s.cash[1]=1
 s.boats[0].dest='dock'
 const keys=()=>vacancies(s,1).map(a=>a.key)
 assert.deepEqual(keys(),['boat1','boat2'])
 s.cash[1]=2
 assert(keys().includes('yard2'));assert(!keys().includes('boat1'))
 s.cash[1]=0;s.boats[1].crew=[1,3,5]
 assert.deepEqual(keys(),['boat2'])
 s.boats[2].dest='dock';assert.deepEqual(keys(),[])
 act('place',{spot:'pass'});assert.equal(s.turn,3)
})
test('第二掷早到按到港艘数锁住对应码头，已占者照领，未到的码头仍开放',()=>{
 for(const taken of [false,true]){
   const {s,act,setup}=make([1,2,3,4],[6,6,1,6,6,1,1])
   setup()
   for(const spot of [taken?'dock0':'yard0','boat0','boat1','boat2'])act('place',{spot})
   act('roll')
   for(const spot of ['yard1','pass','pass','pass'])act('place',{spot})
   act('roll')
   assert.equal(s.phase,'place')
   assert.deepEqual(s.boats.map(b=>b.dest),['dock','dock','sea'])
   for(const spot of ['boat0','boat1','dock0','dock1'])assert.throws(()=>act('place',{spot}),{code:'POSITION'})
   assert(vacancies(s,1).some(a=>a.key==='yard2'))
   act('place',{spot:'dock2'});act('roll')
   assert.equal(s.gains[1],6);assert.equal(s.gains[2],18);assert.equal(s.gains[3],30)
   assert.equal(s.dice[2][0],0)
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
 const {s,act,borrow}=make()
 assert.throws(()=>act('loan',{},null),{code:'TURN'})
 for(let i=0;i<opening.handSize;i++)borrow(3)
 assert.equal(s.cash[3],opening.cash+advance*opening.handSize);assert.equal(s.turn,1)
 assert.throws(()=>act('loan',{cargo:0},3),{code:'DEBT'})
 act('redeem',{},3);assert.equal(s.debt[3],opening.handSize-1);assert.equal(s.cash[3],opening.cash+advance*opening.handSize-repay)
 assert.equal(s.turnId,0)
 act('bid',{amount:2})
 assert.equal(s.turnId,1)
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
 const {s,act,pay}=make([1,2,3,4,5])
 assert.equal(s.bank.reduce((a,b)=>a+b),10)
 assert(s.bank.every(n=>n>=2&&n<=5))
 assert.equal(price(s,2),5)
 assert.throws(()=>act('bid',{amount:55}),{code:'BID'})
 act('bid',{amount:54})
 while(s.phase==='auction')act('bid',{amount:0})
 assert.equal(s.phase,'payBid');pay()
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
   if(value===5)act('loan',{cargo:s.hands[3].findIndex(n=>n>0)},3)
   fill();act('roll');act('roll');act('roll')
   assert.deepEqual(s.prices,[value,value,value,0])
   assert.equal(s.phase,value===30?'end':'ledger')
 }
 const result=s.results.find(r=>r.seat===3)
 assert.equal(result.score,30+12+30*(2-s.hands[3][3])-15)
})

test('按货物选择抵押与赎回，只有本席能看抵押明细，刷新后保持一致',()=>{
 const {s,d,act}=make()
 const {seats}=s
 const held=s.hands[3].findIndex(n=>n>0)
 const other=s.hands[3].findIndex(n=>!n)
 assert.throws(()=>act('loan',{cargo:other},3),{code:'DEBT'})
 const step=run(d,{op:'act',state:s,seats,seat:3,action:{type:'loan',cargo:held}})
 const [observer,opponent,owner]=step.views
 assert.equal(owner.pledged[held],1);assert.equal(owner.turn,1)
 assert.equal(observer.pledged,null);assert.deepEqual(opponent.pledged,[0,0,0,0])
 for(const view of step.views){
   assert(!('mortgages' in view));assert(!('hands' in view))
   assert.equal(view.debt[3],1);assert.equal(view.cash[3],42)
   assert(!view.log.at(-1).text.includes(goods[held].name))
 }
 const restored=run(d,{op:'project',seats,state:JSON.parse(JSON.stringify(step.state))})
 assert.deepEqual(restored.views,step.views)
 const redeem=cargo=>run(d,{op:'act',seats,state:restored.state,seat:3,action:{type:'redeem',cargo}})
 assert.equal(redeem(other).error.code,'DEBT')
 assert.equal(redeem(held).views[2].pledged[held],0)
 assert.equal(redeem(held).state.cash[3],27)
})
test('海盗船长登船后可以补海盗，留守两人平分被劫船货款，货物送港也涨价',()=>{
 const {s,act,setup}=make([1,2,3,4],[5,3,1,5,3,1,1,4,1])
 setup()
 for(const spot of ['pirate','pirate','boat1','dock0'])act('place',{spot})
 act('roll')
 for(const spot of ['pass','pass','boat1','pass'])act('place',{spot})
 act('roll');assert.equal(s.phase,'board')
 const cash=s.cash[1]
 act('board',{lane:0});act('board',{lane:null})
 assert.equal(s.cash[1],cash);assert.deepEqual(s.pirates,[2])
 assert.equal(s.turn,3);act('place',{spot:'pirate'})
 assert.deepEqual(s.pirates,[2,3])
 act('roll');assert.equal(s.target,1);assert.equal(s.turn,2)
 act('raid',{dest:'dock'})
 assert.deepEqual(s.boats[1].crew,[])
 assert.deepEqual(s.gains,{1:18,2:15,3:15,4:6})
 assert.deepEqual(s.prices,[5,5,0,0])
})
test('本航停派仅影响本人，已派帮手保留，全员停派仍掷三次，下一航重新派人',()=>{
 const {s,act,setup,fill}=make([1,3,5],Array(9).fill(6))
 setup()
 act('place',{spot:'pass'});act('place',{spot:'boat0'});act('place',{spot:'pass'})
 assert.equal(s.placement,2);assert.equal(s.turn,3)
 fill()
 for(let i=0;i<3;i++){assert.equal(s.phase,'roll');act('roll')}
 assert.equal(s.phase,'ledger');assert.equal(s.gains[3],goods[0].purse)
 act('next');setup()
 assert.deepEqual(s.pass,[]);assert.equal(s.turn,1)
})
test('保险人收到收入后自选抵押，刷新不会重复发钱，付清后才涨价和判定终局',()=>{
 const {s,d,act,setup,fill}=make([1,3,5],[4,1,1,4,1,1,4,1,1])
 setup();s.prices[0]=20;s.hands[3]=[1,0,1,0]
 for(const spot of ['yard0','insure','dock0'])act('place',{spot})
 s.cash[3]=3;fill();act('roll');act('roll');act('roll')
 assert.equal(s.phase,'payInsurance');assert.equal(s.turn,3);assert.equal(s.prices[0],20)
 assert.equal(s.repairs,14);assert.equal(s.cash[3],3);assert.deepEqual(s.gains,{1:6,5:6})
 const state=structuredClone(s),seats=s.seats
 assert.deepEqual(run(d,{op:'project',state,seats}).views[2],d.project(s,3))
 const a={type:'pay',collateral:[0,0,1,0]}
 const result=run(d,{op:'act',state,seats,seat:3,action:a})
 assert.equal(result.state.phase,'end');assert.equal(result.state.prices[0],30)
 assert.equal(result.state.cash[3],1);assert.equal(result.out.scores[1],16)
 assert.deepEqual(result.state.gains,{1:6,3:-14,5:6})
 assert.equal(run(d,{op:'act',state:result.state,seats,seat:3,action:a}).error.code,'TURN')
})
test('保险先收取船员和码头的钱，再赔船坞，有足够现金就不抵押',()=>{
 const {s,act,setup}=make([1,2,3,4],[4,1,1,4,1,1,4,1,1])
 setup()
 for(const spot of ['insure','yard0','yard1','pass'])act('place',{spot})
 act('roll')
 for(const spot of ['boat0','pass','pass'])act('place',{spot})
 act('roll');act('place',{spot:'dock0'})
 s.cash[1]=0
 act('roll')
 assert.equal(s.repairs,14);assert.equal(s.debt[1],0)
 assert.equal(s.cash[1],18+6-14)
 assert.deepEqual(s.gains,{1:10,2:6,3:8})
})
test('三艘送修，保险人先抵押两股，欠的 5 金由公库承担，船坞照收全款',()=>{
 const {s,act,setup,fill,pay}=make([1,2,3,4],Array(9).fill(1))
 setup()
 for(const spot of ['insure','yard0','yard1','yard2'])act('place',{spot})
 s.cash[1]=0
 act('roll');fill();act('roll');act('roll')
 assert.equal(s.phase,'payInsurance');assert.equal(s.turn,1);assert.equal(s.debt[1],0)
 pay()
 assert.equal(s.repairs,29);assert.equal(s.covered,5)
 assert.equal(s.debt[1],2);assert.deepEqual(s.mortgages[1],s.hands[1])
 assert.equal(s.cash[1],0);assert.deepEqual(s.gains,{1:-24,2:6,3:8,4:15})
})
test('三种股价同时到 30，停 13 无海盗也分货款，最高分相同共同获胜',()=>{
 const {s,act,fill}=make([1,3,5],Array(6).fill(3).concat([4,4,4]))
 for(const p of s.seats)act('bid',{amount:0})
 act('buy',{cargo:null});act('plan',{cargo:[0,1,2],starts:[3,3,3]})
 s.prices=[20,20,20,0]
 s.hands={1:[2,0,0,0],3:[0,2,0,0],5:[0,0,0,2]}
 s.bank=[3,3,5,3]
 act('place',{spot:'boat0'});act('place',{spot:'boat0'})
 s.cash[1]=s.cash[3]=20
 act('loan',{cargo:3},5)
 fill();act('roll');act('roll')
 const out=act('roll')
 assert.equal(s.phase,'end')
 assert.deepEqual(s.prices,[30,30,30,0])
 assert.deepEqual(out.scores,[89,89,27])
 assert.equal(net(42,1,[1,1,2,0],[5,20,30,10]),112)
})
