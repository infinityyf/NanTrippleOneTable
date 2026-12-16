import {goods,prices,advance,repay,minimumPrice,moorage,berthFee,costs,payouts} from './economy.js'
export * from './economy.js'
export const capacity=b=>goods[b.cargo].fees.length
export const finish=prices.at(-1)
export const routes=['甲线','乙线','丙线'].map(name=>({name,line:13}))
export const stockValue=(shares,prices)=>shares.reduce((total,count,i)=>total+count*prices[i],0)
export const net=(cash,debt,shares,prices)=>cash+stockValue(shares,prices)-repay*debt
export const price=(s,id)=>Math.max(minimumPrice,s.prices[id])
export const credit=(s,p)=>s.cash[p]+(s.counts[p]-s.debt[p])*advance
// A redeemed share can be pledged again. Only the interest reduces available credit.
export const breaksBid=(s,p)=>s.phase==='auction'&&s.bidder===p&&credit(s,p)-repay+advance<s.bid
export const freight=(s,i)=>goods[s.boats[i].cargo].purse
export const positions=[
 ...['码头','船坞'].flatMap((name,side)=>moorage.map((pay,i)=>({
  key:(side?'yard':'dock')+i,name:name+' '+(i+1),cost:berthFee[i],pay,icon:side?'hammer':'anchor',
  hint:'至少 '+(i+1)+' 艘船'+(side?'送修':'到港')+'，领取 '+pay+' 金'
 }))),
 {key:'pirate',name:'海盗',cost:costs.pirate,icon:'skull',hint:'二掷停关口可登船，三掷停关口可夺取整船货款'},
 {key:'pilot1',name:'小领航',cost:costs.pilot1,icon:'wind',hint:'终掷之前先行动，调整一船 1 步'},
 {key:'pilot2',name:'大领航',cost:costs.pilot2,icon:'steering-wheel',hint:'终掷之前后行动，可分配 2 步，可进可退'},
 {key:'insure',name:'保险',cost:-costs.insuranceIncome,icon:'shield-check',hint:'立收 '+costs.insuranceIncome+' 金，按送修艘数承担 '+payouts.join('、')+' 金的维修款'}
]
export function vacancies(s,p){
 const list=[]
 s.boats.forEach((b,i)=>{
  const cargo=goods[b.cargo],next=b.crew.length+1
  if(b.dest!=='sea'||next>capacity(b))return
  const hint='抵港后每人可分 '+freight(s,i)/next+' 金，'+(next===capacity(b)?'上船后满员':'后续上船会摊薄')
  list.push({key:'boat'+i,cost:cargo.fees[next-1],name:cargo.name+'船',hint})
 })
 for(const a of positions)if(a.key==='pirate'?s.pirates.length<2:!s.jobs[a.key])list.push(a)
 const funds=credit(s,p),paid=list.filter(a=>a.cost>0)
 const poor=funds===0||(paid.length>0&&paid.every(a=>a.cost>funds))
 return list.flatMap(a=>poor?(a.cost>0?[{...a,cost:funds,relief:true}]:[]):a.cost<=funds?[a]:[])
}
export const canBoard=(s,i)=>s.boats[i].dest==='sea'&&s.boats[i].pos===routes[i].line&&s.boats[i].crew.length<capacity(s.boats[i])
export const hazard=(s,i)=>s.boats[i].dest==='sea'&&s.boats[i].pos===routes[i].line
export const inc=(n)=>n>0?'+'+n:String(n)
export const phases={opening:'确认首拍',auction:'竞拍港务长',consent:'商定港务长',buy:'购入股份',plan:'装货排船',place:'派遣帮手',roll:'掷骰行船',board:'海盗登船',pilot:'领航调船',raid:'分配劫船',ledger:'本航结算',end:'最终结算'}
export const unresolvedPass=s=>s.round===1&&!s.bidder&&s.pass.length===s.seats.length-1
export const totalRounds=s=>s.seats.length===3?4:3
export function legalMoves(s,moves){
 return moves.length===3&&moves.every((d,i)=>Number.isInteger(d)&&(!d||(s.boats[i].dest==='sea'&&s.boats[i].pos+d>=0&&s.boats[i].pos+d<=routes[i].line+1)))&&moves.reduce((n,d)=>n+Math.abs(d),0)<=s.pilot
}
