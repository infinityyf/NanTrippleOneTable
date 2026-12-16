import {think} from './bots.js'
import {z} from 'zod'
import {randomInt} from 'node:crypto'
import {ensure} from './runtime.js'
import {opening,goods,routes,phases,prices,finish,advance,repay,price,credit,breaksBid,freight,moorage,vacancies,net,canBoard,hazard,totalRounds,legalMoves,unresolvedPass} from './market.js'
const n=z.int(),p=n.positive(),id=n.min(0).max(3),nums=z.array(n),record=z.record(z.string(),n)
const dest=z.enum(['dock','yard'])
const a=(type,fields={})=>z.strictObject({type:z.literal(type),...fields})
const action=z.discriminatedUnion('type',[
 a('oldest',{seat:p}),a('consent',{accept:z.boolean()}),
 a('bid',{amount:n.nonnegative(),agreed:p.optional()}),a('buy',{cargo:id.nullable()}),
 a('plan',{cargo:z.array(id).length(3),starts:z.array(n.min(0).max(5)).length(3)}),
 a('place',{spot:z.string().max(15)}),a('roll'),a('board',{lane:n.min(0).max(2).nullable()}),
 a('pilot',{moves:z.array(n.min(-2).max(2)).length(3)}),a('raid',{dest}),a('next'),a('redeem'),a('loan')
])
const boat=z.strictObject({cargo:id,pos:n,crew:nums,dest:z.enum(['sea','dock','yard']),raided:z.boolean()})
const view=z.strictObject({
 seats:nums,humans:nums,proposal:p.nullable(),turnId:n,phase:z.enum(Object.keys(phases)),turn:p.nullable(),captain:p.nullable(),first:p,round:p,pass:nums,
 bidder:p.nullable(),bid:n,prices:nums,bank:nums,counts:record,stock:nums.nullable(),debt:record,cash:record,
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
 if(s.round===1&&s.humans.length>1){
   go(s,'opening',s.humans[0])
   note(s,null,'请同桌确认最年长的玩家，由其开始竞拍')
   return
 }
 startAuction(s)
}
function startAuction(s){
 s.pass=[];s.queue=[];s.proposal=null
 go(s,'auction',s.first)
 note(s,null,`第 ${s.round} 航 · 竞拍港务长`)
}
function setup({seats,bots=[]}){
 ensure(seats.length>=3&&seats.length<=5&&new Set(seats).size===seats.length,'PLAYERS','请用 3 至 5 个座位开局')
 const humans=seats.filter(p=>!bots.includes(p))
 const s={seats,humans,proposal:null,turnId:0,round:0,first:humans[0]??seats[0],prices:goods.map(()=>prices[0]),bank:goods.map(()=>opening.sharesPerCargo),cash:{},debt:{},counts:{},hands:{},log:[],results:[]}
 const pile=goods.flatMap((_,k)=>Array(opening.dealPoolPerCargo).fill(k))
 for(const seat of seats){
   s.cash[seat]=opening.cash;s.debt[seat]=0;s.counts[seat]=opening.handSize
   const hand=s.hands[seat]=goods.map(()=>0)
   for(let j=0;j<opening.handSize;j++){
     const [k]=pile.splice(randomInt(pile.length),1)
     hand[k]++;s.bank[k]--
   }
 }
 begin(s);return s
}
function project(s,seat){
 const {hands,queue,...pub}=s
 return {...pub,stock:seat===null?null:hands[seat]}
}
function charge(s,p,cost){
 ensure(cost<=credit(s,p),'FUNDS','现金与可用抵押额度不足')
 const loans=Math.max(0,Math.ceil((cost-s.cash[p])/advance))
 if(loans){s.debt[p]+=loans;s.cash[p]+=advance*loans;note(s,p,'抵押 '+loans+' 股，借入 '+loans*advance+' 金')}
 s.cash[p]-=cost
}
function bid(s,p,b,agreed){
 const missing=!b&&unresolvedPass(s)
 ensure(missing?s.seats.includes(agreed):agreed===undefined,'RULING','首航无人竞价，没有上任港务长。请同桌确认人选。')
 ensure(!b||b>s.bid&&b<=credit(s,p),'BID','出价应高于当前竞价，且不得超过可用额度')
 if(b){s.bid=b;s.bidder=p}else s.pass.push(p)
 note(s,p,b?'出价 '+b+' 金':'退出竞价')
 const next=order(s,p).slice(1).find(k=>!s.pass.includes(k)&&k!==s.bidder)
 if(next){s.turn=next;return}
 if(missing){
   s.proposal=agreed
   s.queue=order(s,p).slice(1).filter(seat=>s.humans.includes(seat))
   s.pass=[]
   note(s,p,'提议由 '+agreed+' 号位担任首航港务长')
   if(s.queue.length){go(s,'consent',s.queue.shift());return}
 }
 appoint(s)
}
function consent(s,p,accept){
 note(s,p,accept?'同意首航人选':'请求重新竞拍')
 if(!accept){startAuction(s);return}
 if(s.queue.length){s.turn=s.queue.shift();return}
 appoint(s)
}
function appoint(s){
 const agreed=s.proposal
 s.captain=s.bidder??agreed??s.first
 s.proposal=null
 charge(s,s.captain,s.bid)
 s.pass=[];go(s,'buy',s.captain)
 note(s,s.captain,agreed?'经同桌确认担任首航港务长':s.bid?'以 '+s.bid+' 金当选港务长':'留任港务长')
}
function purchase(s,p,k){
 if(k!==null){
   ensure(s.bank[k]>0,'EMPTY','该股已售罄')
   const fee=price(s,k)
   charge(s,p,fee)
   s.hands[p][k]++;s.counts[p]++;s.bank[k]--
   note(s,p,'以 '+fee+' 金买入 1 股'+goods[k].name)
 }else note(s,p,'本航不购股')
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
function place(s,p,key){
 if(key==='pass'){s.pass.push(p);note(s,p,'放弃本航余下派人机会')}
 else{
  const v=vacancies(s,p).find(i=>i.key===key)
  ensure(v,'POSITION','此位置不可用')
  charge(s,p,v.cost)
  if(key.startsWith('boat'))s.boats[+key.at(-1)].crew.push(p)
  else if(key==='pirate')s.pirates.push(p)
  else s.jobs[key]=p
  note(s,p,'派往'+v.name+' · '+(v.relief?'救济 ':'')+(v.cost<0?'收入 ':'支付 ')+Math.abs(v.cost)+' 金')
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
 let docks=0,yards=0
 const insurer=s.jobs.insure
 for(const [i,b] of s.boats.entries()){
  const group=b.raided?s.pirates:b.dest==='dock'?b.crew:[]
  for(const p of group)pay(p,freight(s,i)/group.length)
  if(b.dest==='dock'){
    pay(s.jobs['dock'+docks],moorage[docks]);docks++
    s.prices[b.cargo]=prices[prices.indexOf(s.prices[b.cargo])+1]
  }else yards++
 }
 // Revenue and self-insured repair positions are resolved before net liabilities.
 for(let k=0;k<yards;k++){
   const repairer=s.jobs['yard'+k]
   if(!insurer||repairer!==insurer){
    pay(repairer,moorage[k])
    if(insurer)s.repairs+=moorage[k]
   }
 }
 if(insurer&&s.repairs){
   const cost=Math.min(credit(s,insurer),s.repairs)
   charge(s,insurer,cost);s.covered=s.repairs-cost
   s.gains[insurer]=(s.gains[insurer]??0)-cost
   note(s,insurer,`保险赔付 ${cost} 金${s.covered?'，公库补 '+s.covered+' 金':''}`)
 }
 note(s,null,`到港 ${docks} 艘 · 送修 ${yards} 艘`)
 if(Math.max(...s.prices)>=finish){
   go(s,'end',null)
   s.results=s.seats.map(seat=>({seat,stock:s.hands[seat],score:net(s.cash[seat],s.debt[seat],s.hands[seat],s.prices)}))
   return {scores:s.results.map(r=>r.score)}
 }
 go(s,'ledger',s.captain)
}
export function makeDriver(d6=()=>randomInt(1,7)){
 return {min:3,max:5,action,view,setup,project,
 bot(view,seat){
  if(view.turn!==seat||!view.stock||view.phase==='end')return null
  return think(view)
 },
 reduce(s,{seat:p,action:a}){
  ensure(s.seats.includes(p)&&s.phase!=='end','TURN','不是可操作的座位')
  if(a.type==='loan'){
   ensure(s.debt[p]<s.counts[p],'DEBT','没有可抵押的股份')
   s.debt[p]++;s.cash[p]+=advance;note(s,p,'抵押一股，借入 '+advance+' 金');return {}
  }
  if(a.type==='redeem'){
   ensure(s.debt[p]>0&&s.cash[p]>=repay,'DEBT','当前不能赎回')
   ensure(!breaksBid(s,p),'BID_RESERVED','赎回后将无法支付当前最高出价，请等竞拍结束或被超价后再赎回')
   s.debt[p]--;s.cash[p]-=repay;note(s,p,'支付 '+repay+' 金赎回一股');return {}
  }
  ensure(p===s.turn,'TURN','请等候你的行动')
  ensure(a.type===({opening:'oldest',auction:'bid',consent:'consent',buy:'buy',plan:'plan',place:'place',roll:'roll',board:'board',pilot:'pilot',raid:'raid',ledger:'next'})[s.phase],'PHASE','当前阶段不能执行该动作')
  if(a.type==='oldest')ensure(s.humans.includes(a.seat),'SEAT','请选择已入座的真人玩家')
  s.turnId++
  switch(a.type){
   case 'oldest':s.first=a.seat;note(s,a.seat,'经同桌确认，从此座位起拍');startAuction(s);break
   case 'consent':consent(s,p,a.accept);break
   case 'bid':bid(s,p,a.amount,a.agreed);break
   case 'buy':purchase(s,p,a.cargo);break
   case 'plan':plan(s,p,a);break
   case 'place':place(s,p,a.spot);break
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
