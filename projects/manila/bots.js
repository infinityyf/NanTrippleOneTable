// The room and practice host both supply the acting seat’s projection only.
import {prices,payouts,advance,goods,routes,price,vacancies,canBoard,freight,loansNeeded,paymentDue} from './market.js'
export function think(s,r=Math.random){
 const p=s.turn,cash=s.cash[p],fav=k=>s.stock[k]*(1+prices[prices.indexOf(s.prices[k])+1]-s.prices[k])+r()
 const order=goods.map((_,i)=>[i,fav(i)]).sort((a,b)=>b[1]-a[1]).map(a=>a[0])
 switch(s.phase){
  case 'payBid':
  case 'payInsurance':{
   let need=loansNeeded(s,p,paymentDue(s))
   const collateral=s.stock.map((n,k)=>{
    const take=Math.min(need,n-s.pledged[k])
    need-=take
    return take
   })
   return {type:'pay',collateral}
  }
  case 'auction':return {type:'bid',amount:s.bid<Math.min(cash-5,2+Math.max(...s.stock))?s.bid+1:0}
  case 'buy':return {type:'buy',cargo:order.find(k=>s.bank[k]&&cash>=price(s,k)+advance&&s.prices[k]<prices.at(-1))??null}
  case 'plan':return {type:'plan',cargo:[order[1],order[0],order[2]],starts:[2,5,2]}
  case 'place':{
   const actions=vacancies(s,p)
   const evalSpot=a=>{
     if(a.key.startsWith('boat')){
       const i=+a.key.at(-1),b=s.boats[i]
       const lead=b.pos+(3-s.dice.length)*3.5-routes[i].line
       return Math.min(1,Math.max(.05,.5+lead*.155))*freight(s,i)/(2+b.crew.length)-a.cost
     }
     if(a.key.startsWith('pilot'))return s.dice.length===2?2:0
     if(a.key==='pirate')return .75
     if(a.key==='insure'){
       const likely=s.boats.filter((b,i)=>b.dest==='yard'||b.dest==='sea'&&b.pos+(3-s.dice.length)*3.5<routes[i].line).length
       return -a.cost-payouts[likely]
     }
     return a.key.endsWith('0')?1.1:a.key.endsWith('1')?.8:.22
   }
   const pick=actions.filter(a=>a.cost<=cash).map(a=>[a.key,evalSpot(a)+r()]).sort((a,b)=>b[1]-a[1])[0]
   return {type:'place',spot:pick?.[0]??'pass'}
  }
  case 'roll':return {type:'roll'}
  case 'board':return {type:'board',lane:[2,1,0].find(i=>canBoard(s,i))??null}
  case 'pilot':{
   const moves=[0,0,0]
   const target=s.boats.map((b,i)=>[i,(b.crew.includes(p)?10:0)+s.stock[b.cargo]*2+r()]).filter(([i])=>s.boats[i].dest==='sea').sort((a,b)=>b[1]-a[1])[0]
   if(target){const i=target[0];moves[i]=Math.min(s.pilot,routes[i].line+1-s.boats[i].pos)}
   return {type:'pilot',moves}
  }
  case 'raid':return {type:'raid',dest:s.stock[s.boats[s.target].cargo]||s.jobs.insure===p?'dock':'yard'}
  case 'ledger':return {type:'next'}
  default:throw Error(s.phase)
 }
}
