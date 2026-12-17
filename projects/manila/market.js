import {goods,prices,advance,repay,minimumPrice,moorage,berthFee,costs,payouts} from './economy.js'
export * from './economy.js'
export const capacity=b=>goods[b.cargo].fees.length
export const finish=prices.at(-1)
export const routes=['甲线','乙线','丙线'].map(name=>({name,line:13}))
export const stockValue=(shares,prices)=>shares.reduce((total,count,i)=>total+count*prices[i],0)
export const net=(cash,debt,shares,prices)=>cash+stockValue(shares,prices)-repay*debt
export const price=(s,id)=>Math.max(minimumPrice,s.prices[id])
export const credit=(s,p)=>s.cash[p]+(s.counts[p]-s.debt[p])*advance
export const loansNeeded=(s,p,cost)=>Math.max(0,Math.ceil((cost-s.cash[p])/advance))
export const paymentDue=s=>s.phase==='payBid'?s.bid:s.phase==='payInsurance'?Math.min(s.repairs,credit(s,s.turn)):0
// A redeemed share can be pledged again. Only the interest reduces available credit.
export const breaksBid=(s,p)=>s.phase==='auction'&&s.bidder===p&&credit(s,p)-repay+advance<s.bid
export const freight=(s,i)=>goods[s.boats[i].cargo].purse
export const positions=[
 ...['码头','船坞'].flatMap((name,side)=>moorage.map((pay,i)=>({
  key:(side?'yard':'dock')+i,name:name+' '+(i+1),cost:berthFee[i],pay,icon:side?'hammer':'anchor',
  hint:'至少 '+(i+1)+' 艘船'+(side?'送修':'到港')+'，领取 '+pay+' 金'
 }))),
 {key:'pirate',name:'海盗',cost:costs.pirate,icon:'skull',hint:'第 2 掷停在 13 可免费上船，第 3 掷停在 13 可劫货'},
 {key:'pilot1',name:'小领航',cost:costs.pilot1,icon:'wind',hint:'第 3 掷前先行动，可让一艘船前进或后退 1 格'},
 {key:'pilot2',name:'大领航',cost:costs.pilot2,icon:'steering-wheel',hint:'小领航之后行动，可移一艘船 1 至 2 格，或两艘各 1 格'},
 {key:'insure',name:'保险',cost:-costs.insuranceIncome,icon:'shield-check',hint:'先领 '+costs.insuranceIncome+' 金，送修 0 至 3 艘分别赔 '+payouts.join('、')+' 金'}
]
export const arrived=(s,key)=>key.startsWith('dock')&&s.boats.filter(b=>b.dest==='dock').length>Number(key.slice(4))
// The minimum for relief includes all open paid jobs. Only ship seats can receive relief.
export function vacancies(s,p){
 const list=[]
 s.boats.forEach((b,i)=>{
  const cargo=goods[b.cargo],next=b.crew.length+1
  if(b.dest!=='sea'||next>capacity(b))return
  const hint='正常到港每个帮手可分 '+freight(s,i)/next+' 金，'+(next===capacity(b)?'上船后满员':'再有人上船，每份会变少')
  list.push({key:'boat'+i,cost:cargo.fees[next-1],name:cargo.name+'船',hint})
 })
 const ships=list.slice()
 for(const a of positions){
   if(a.key==='pirate'?s.pirates.length===2:s.jobs[a.key]||arrived(s,a.key))continue
   list.push(a)
 }
 const funds=credit(s,p),paid=list.filter(a=>a.cost>0)
 if(s.debt[p]===s.counts[p]&&(funds===0||paid.length&&paid.every(a=>a.cost>funds))){
   const cheapest=Math.min(...ships.map(a=>a.cost))
   return ships.filter(a=>a.cost===cheapest).map(a=>({...a,cost:funds,relief:true}))
 }
 return list.filter(a=>a.cost<=funds)
}
export const canBoard=(s,i)=>s.boats[i].dest==='sea'&&s.boats[i].pos===routes[i].line&&s.boats[i].crew.length<capacity(s.boats[i])
export const hazard=(s,i)=>s.boats[i].dest==='sea'&&s.boats[i].pos===routes[i].line
export const inc=(n)=>n>0?'+'+n:String(n)
export const phases={auction:'竞拍港务长',payBid:'支付竞拍款',payInsurance:'支付保险赔款',buy:'购入股份',plan:'装货排船',place:'派遣帮手',roll:'掷骰行船',board:'海盗登船',pilot:'领航调船',raid:'决定被劫船去向',ledger:'本航结算',end:'最终结算'}
export const totalRounds=s=>s.seats.length===3?4:3
export function legalMoves(s,moves){
 return moves.length===3&&moves.every((d,i)=>Number.isInteger(d)&&(!d||(s.boats[i].dest==='sea'&&s.boats[i].pos+d>=0&&s.boats[i].pos+d<=routes[i].line+1)))&&moves.reduce((n,d)=>n+Math.abs(d),0)<=s.pilot
}
