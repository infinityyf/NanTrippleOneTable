import {think} from './bots.js'
import {z} from 'zod'
import {randomInt} from 'node:crypto'
import {ensure} from './runtime.js'
import {opening,goods,routes,phases,prices,finish,advance,repay,price,credit,loansNeeded,paymentDue,breaksBid,moorage,vacancies,net,canBoard,hazard,totalRounds,legalMoves} from './market.js'
const n=z.int(),p=n.positive(),id=n.min(0).max(3),nums=z.array(n),record=z.record(z.string(),n)
const dest=z.enum(['dock','yard'])
const a=(type,fields={})=>z.strictObject({type:z.literal(type),...fields})
const collateral=z.array(n.min(0).max(opening.sharesPerCargo)).length(goods.length)
const action=z.discriminatedUnion('type',[
 a('bid',{amount:n.nonnegative()}),a('buy',{cargo:id.nullable(),collateral:collateral.optional()}),
 a('pay',{collateral}),
 a('plan',{cargo:z.array(id).length(3),starts:z.array(n.min(0).max(5)).length(3)}),
 a('place',{spot:z.string().max(15),collateral:collateral.optional()}),a('roll'),a('board',{lane:n.min(0).max(2).nullable()}),
 a('pilot',{moves:z.array(n.min(-2).max(2)).length(3)}),a('raid',{dest}),a('next'),a('redeem',{cargo:id.optional()}),a('loan',{cargo:id})
])
const boat=z.strictObject({cargo:id,pos:n,crew:nums,dest:z.enum(['sea','dock','yard']),raided:z.boolean()})
const view=z.strictObject({
 seats:nums,turnId:n,phase:z.enum(Object.keys(phases)),turn:p.nullable(),captain:p.nullable(),first:p,round:p,pass:nums,
 bidder:p.nullable(),bid:n,prices:nums,bank:nums,counts:record,stock:nums.nullable(),pledged:nums.nullable(),debt:record,cash:record,
 boats:z.array(boat),jobs:record,pirates:nums,placement:n,dice:z.array(nums),
 pilot:n,target:n.nullable(),start:record,gains:record,repairs:n,covered:n,results:z.array(z.strictObject({seat:p,stock:nums,score:n})),
 log:z.array(z.strictObject({seat:p.nullable(),text:z.string()}))
})
const note=(s,seat,text)=>{s.log.push({seat,text});if(s.log.length>56)s.log.shift()}
const go=(s,phase,turn)=>{s.phase=phase;s.turn=turn}
const order=(s,first)=>{const i=s.seats.indexOf(first);return s.seats.slice(i).concat(s.seats.slice(0,i))}
const name=(s,i)=>goods[s.boats[i].cargo].name
function begin(s){
 s.round++
 Object.assign(s,{bid:0,bidder:null,pass:[],boats:[],dice:[],jobs:{},pirates:[],placement:0,queue:[],pilot:0,target:null,
   start:{...s.cash},gains:{},repairs:0,covered:0,captain:null})
 go(s,'auction',s.first)
 note(s,s.first,s.round===1?'首航随机选中，先叫价':'第 '+s.round+' 航，上任港务长先叫价')
}
function setup({seats},pickFirst){
 ensure(seats.length>=3&&seats.length<=5&&new Set(seats).size===seats.length,'PLAYERS','请用 3 至 5 个座位开局')
 const s={seats,turnId:0,round:0,first:seats[pickFirst(seats.length)],prices:goods.map(()=>prices[0]),bank:goods.map(()=>opening.sharesPerCargo),cash:{},debt:{},counts:{},hands:{},mortgages:{},log:[],results:[]}
 const pile=goods.flatMap((_,k)=>Array(opening.dealPoolPerCargo).fill(k))
 for(const seat of seats){
   s.cash[seat]=opening.cash;s.debt[seat]=0;s.counts[seat]=opening.handSize
   s.mortgages[seat]=goods.map(()=>0)
   const hand=s.hands[seat]=goods.map(()=>0)
   for(let j=0;j<opening.handSize;j++){
     const [k]=pile.splice(randomInt(pile.length),1)
     hand[k]++;s.bank[k]--
   }
 }
 begin(s);return s
}
function project(s,seat){
 const {hands,mortgages,queue,...pub}=s
 return {...pub,stock:seat===null?null:hands[seat],pledged:seat===null?null:mortgages[seat]}
}
// Public logs only show the count. The collateral is private, even for forced loans.
function mortgage(s,p,amount,chosen){
 ensure(chosen?.reduce((sum,n)=>sum+n,0)===amount,'DEBT','请选择 '+amount+' 股抵押')
 const pledged=s.mortgages[p]
 ensure(chosen.every((n,k)=>n+pledged[k]<=s.hands[p][k]),'DEBT','没有足够的这类股票可抵押')
 chosen.forEach((n,k)=>{pledged[k]+=n})
 s.debt[p]+=amount;s.cash[p]+=advance*amount
 note(s,p,'抵押 '+amount+' 股，借入 '+amount*advance+' 金')
}
function charge(s,p,cost,chosen){
 ensure(cost<=credit(s,p),'FUNDS','现金与可用抵押额度不足')
 const loans=loansNeeded(s,p,cost)
 if(loans)mortgage(s,p,loans,chosen)
 else ensure(!chosen,'DEBT','这笔付款无需抵押')
 s.cash[p]-=cost
}
function bid(s,p,b){
 ensure(!b||b>s.bid&&b<=credit(s,p),'BID','出价应高于当前竞价，且不得超过可用额度')
 if(b){s.bid=b;s.bidder=p}else s.pass.push(p)
 note(s,p,b?'出价 '+b+' 金':'退出竞价')
 const next=order(s,p).slice(1).find(k=>!s.pass.includes(k)&&k!==s.bidder)
 if(next){s.turn=next;return}
 s.captain=s.bidder??s.first
 s.pass=[]
 note(s,s.captain,s.bid?'以 '+s.bid+' 金当选港务长':'无人出价，免费'+(s.round===1?'担任':'留任')+'港务长')
 if(s.cash[s.captain]<s.bid)return go(s,'payBid',s.captain)
 charge(s,s.captain,s.bid)
 go(s,'buy',s.captain)
}
function purchase(s,p,k,chosen){
 if(k!==null){
   ensure(s.bank[k]>0,'EMPTY','该股已售罄')
   const fee=price(s,k)
   charge(s,p,fee,chosen)
   s.hands[p][k]++;s.counts[p]++;s.bank[k]--
   note(s,p,'以 '+fee+' 金买入 1 股'+goods[k].name)
 }else{ensure(!chosen,'DEBT','不购股无需抵押');note(s,p,'本航不购股')}
 go(s,'plan',p)
}
function plan(s,p,a){
 ensure(new Set(a.cargo).size===3&&a.starts.reduce((t,n)=>t+n,0)===9,'PLAN','三种货物不可重复，起点合计应为 9')
 s.boats=a.cargo.map((cargo,i)=>({cargo,pos:a.starts[i],crew:[],dest:'sea',raided:false}))
 note(s,p,'起航 · '+s.boats.map((b,i)=>name(s,i)+'第 '+b.pos+' 格').join('，'))
 placeRound(s)
}
function placeRound(s){
 s.placement++
 s.queue=order(s,s.captain).filter(p=>!s.pass.includes(p))
 nextCrew(s)
}
function nextCrew(s){
 if(s.queue.length){go(s,'place',s.queue.shift());return}
 if(s.seats.length===3&&s.placement===1){placeRound(s);return}
 if(s.placement===totalRounds(s))pilot(s,1)
 else go(s,'roll',s.captain)
}
function place(s,p,key,chosen){
 if(key==='pass'){ensure(!chosen,'DEBT','停派无需抵押');s.pass.push(p);note(s,p,'放弃本航余下派人机会')}
 else{
  const v=vacancies(s,p).find(i=>i.key===key)
  ensure(v,'POSITION','此位置不可用')
   charge(s,p,v.cost,chosen)
  if(key.startsWith('boat'))s.boats[+key.at(-1)].crew.push(p)
  else if(key==='pirate')s.pirates.push(p)
  else s.jobs[key]=p
  note(s,p,'派往'+v.name+' · '+(v.relief?'救济登船，':'')+(v.cost<0?'收入 ':'支付 ')+Math.abs(v.cost)+' 金')
 }
 nextCrew(s)
}
function move(s,i,d){
 const b=s.boats[i]
 if(b.dest!=='sea')return
 b.pos=Math.min(routes[i].line+1,b.pos+d)
 if(b.pos>routes[i].line)b.dest='dock'
}
function pirateTurn(s){
 if(s.queue.length&&s.boats.some((b,i)=>canBoard(s,i))){go(s,'board',s.queue.shift());return}
 placeRound(s)
}
function board(s,p,lane){
 if(lane!==null){
   ensure(canBoard(s,lane)&&s.pirates.includes(p),'BOARD','该船不能登船')
   s.pirates.splice(s.pirates.indexOf(p),1)
   s.boats[lane].crew.push(p)
   note(s,p,'从海盗船转到'+name(s,lane)+'船')
 }else note(s,p,'留在海盗船')
 pirateTurn(s)
}
function pilot(s,from){
 for(let i=from;i<=2;i++)if(s.jobs['pilot'+i]&&s.boats.some(b=>b.dest==='sea')){
  s.pilot=i;go(s,'pilot',s.jobs['pilot'+i]);return
 }
 s.pilot=0;go(s,'roll',s.captain)
}
function steer(s,p,moves){
 ensure(legalMoves(s,moves),'PILOT','移船步数或目标无效')
 const notes=[]
 moves.forEach((d,i)=>{if(d){move(s,i,d);notes.push(name(s,i)+(d>0?'+':'')+d)}})
 note(s,p,notes.length?'领航 · '+notes.join('，'):'放弃领航')
 pilot(s,s.pilot+1)
}
function roll(s,d6){
 const dice=s.boats.map(b=>b.dest==='sea'?d6():0)
 s.dice.push(dice)
 dice.forEach((d,i)=>move(s,i,d))
 note(s,s.captain,'第 '+s.dice.length+' 掷 · '+dice.map((d,i)=>name(s,i)+(d?' '+d:' 已到港')).join('，'))
 if(s.dice.length===1){placeRound(s);return}
 if(s.dice.length===2){s.queue=[...s.pirates];pirateTurn(s);return}
 return land(s)
}
function land(s){
 s.target=null
 for(const [i,b] of s.boats.entries()){
  if(b.dest!=='sea')continue
  if(hazard(s,i)){
   if(s.pirates.length){s.target=i;go(s,'raid',s.pirates[0]);return}
   b.dest='dock'
  }else b.dest='yard'
 }
 return settle(s)
}
function raid(s,p,dest){
 const i=s.target,b=s.boats[i]
 b.dest=dest;b.raided=true;b.crew=[]
 note(s,p,'截获'+name(s,i)+'，送往'+(dest==='dock'?'码头':'船坞'))
 return land(s)
}
function settle(s){
 const pay=(p,n)=>{if(p){s.gains[p]=(s.gains[p]??0)+n;s.cash[p]+=n}}
 // Settle the four payouts before repricing any cargo.
 const docks=s.boats.filter(b=>b.dest==='dock'),yards=s.boats.length-docks.length
 const insurer=s.jobs.insure
 const split=(b,crew)=>{
   for(const p of crew)pay(p,goods[b.cargo].purse/crew.length)
 }
 for(const b of s.boats)if(b.raided)split(b,s.pirates)
 for(const b of docks)if(!b.raided)split(b,b.crew)
 for(let k=0;k<docks.length;k++)pay(s.jobs['dock'+k],moorage[k])
 for(let k=0;k<yards;k++){
   const repairer=s.jobs['yard'+k]
   if(!insurer||repairer!==insurer){
    pay(repairer,moorage[k])
    if(insurer)s.repairs+=moorage[k]
   }
 }
 // Pause after distributing income. Resuming payment must never repeat the payouts.
 if(insurer&&Math.min(credit(s,insurer),s.repairs)>s.cash[insurer])return go(s,'payInsurance',insurer)
 return finishVoyage(s)
}
function finishVoyage(s,chosen){
 const insurer=s.jobs.insure,docks=s.boats.filter(b=>b.dest==='dock')
 if(insurer&&s.repairs){
   const cost=Math.min(credit(s,insurer),s.repairs)
   charge(s,insurer,cost,chosen);s.covered=s.repairs-cost
   s.gains[insurer]=(s.gains[insurer]??0)-cost
   note(s,insurer,`保险赔付 ${cost} 金${s.covered?'，公库补 '+s.covered+' 金':''}`)
 }
 for(const {cargo} of docks)s.prices[cargo]=prices[prices.indexOf(s.prices[cargo])+1]
 note(s,null,`到港 ${docks.length} 艘 · 送修 ${s.boats.length-docks.length} 艘`)
 if(Math.max(...s.prices)>=finish){
   go(s,'end',null)
   s.results=s.seats.map(seat=>({seat,stock:s.hands[seat],score:net(s.cash[seat],s.debt[seat],s.hands[seat],s.prices)}))
   return {scores:s.results.map(r=>r.score)}
 }
 go(s,'ledger',s.captain)
}
export function makeDriver(d6=()=>randomInt(1,7),pickFirst=randomInt){
 return {min:3,max:5,action,view,setup:input=>setup(input,pickFirst),project,
 bot(view,seat){
  if(view.turn!==seat||!view.stock||view.phase==='end')return null
  return think(view)
 },
 reduce(s,{seat:p,action:a}){
  ensure(s.seats.includes(p)&&s.phase!=='end','TURN','不是可操作的座位')
  if(p===s.turn&&paymentDue(s))ensure(a.type==='pay','PAYMENT','请先选择抵押股票并完成付款')
  if(a.type==='loan'){
   mortgage(s,p,1,goods.map((_,k)=>Number(k===a.cargo)));return {}
  }
  if(a.type==='redeem'){
   ensure(s.debt[p]>0&&s.cash[p]>=repay,'DEBT','当前不能赎回')
   ensure(!breaksBid(s,p),'BID_RESERVED','赎回后将无法支付当前最高出价，请等竞拍结束或被超价后再赎回')
   const k=a.cargo??s.mortgages[p].findIndex(n=>n>0)
   ensure(s.mortgages[p][k]>0,'DEBT','没有这类股票可赎回')
   s.mortgages[p][k]--;s.debt[p]--;s.cash[p]-=repay;note(s,p,'支付 '+repay+' 金赎回一股');return {}
  }
  ensure(p===s.turn,'TURN','请等候你的行动')
  ensure(a.type===({auction:'bid',payBid:'pay',payInsurance:'pay',buy:'buy',plan:'plan',place:'place',roll:'roll',board:'board',pilot:'pilot',raid:'raid',ledger:'next'})[s.phase],'PHASE','当前阶段不能执行该动作')
  s.turnId++
  switch(a.type){
   case 'bid':bid(s,p,a.amount);break
   case 'pay':
    if(s.phase==='payInsurance')return finishVoyage(s,a.collateral)??{}
    charge(s,p,s.bid,a.collateral);go(s,'buy',p);break
   case 'buy':purchase(s,p,a.cargo,a.collateral);break
   case 'plan':plan(s,p,a);break
   case 'place':place(s,p,a.spot,a.collateral);break
   case 'roll':return roll(s,d6)??{}
   case 'board':board(s,p,a.lane);break
   case 'pilot':steer(s,p,a.moves);break
   case 'raid':return raid(s,p,a.dest)??{}
   case 'next':s.first=s.captain;begin(s);break
  }
  return {}
 }}
}
export default makeDriver()
