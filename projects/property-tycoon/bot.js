import {journey} from './atlas.js'
import {mayUse,harvest,stopInfo} from './maps.js'
import {targets} from './events.js'
import {mapOf,roadEvent,buildingBlock,player,titles,controls,liquid,settings,canBid,canOperate,canOffer,rent,transferable} from './table.js'

// The only dynamic input is a projected table. Card order and dice are never sampled.
const family=(s,i)=>mapOf(s).groups[mapOf(s).board[i].g]
const missing=(s,seat,i)=>family(s,i).filter(j=>s.lands[j].owner!==seat)
const completes=(s,seat,i)=>family(s,i).every(j=>j===i||s.lands[j].owner===seat)
const reserve=(s,seat)=>{
  const threats=s.lands.map((l,i)=>l.owner&&l.owner!==seat?rent(s,i,7):0)
  return Math.max(100,Math.min(320,Math.round(Math.max(...threats)*.65)))
}
function worth(s,seat,i){
  const {board}=mapOf(s)
  const b=board[i]
  const count=family(s,i).length-missing(s,seat,i).length
  const block=s.players.some(p=>!p.out&&p.seat!==seat&&completes(s,p.seat,i))
  return Math.round(b.price*(completes(s,seat,i)?1.8:block?1.25:1+count*.14))
}
function bid(s,p){
  const a=s.auction
  if(!canBid(s,p.seat))return {type:'pass'}
  const value=worth(s,p.seat,a.at)
  const limit=Math.min(value,p.cash-Math.floor(reserve(s,p.seat)/2))
  if(limit<Math.max(settings.openBid,a.price+1))return {type:'pass'}
  const price=Math.min(limit,Math.max(settings.openBid,a.price+Math.ceil(value*.14)))
  return {type:'bid',price}
}
function yieldGain(s,i){
  const {board}=mapOf(s)
  return board[i].rents[s.lands[i].level+1]-rent(s,i)
}
// Only public holdings and projected rents inform event choices.
export function eventAction(s){
  const {board,cards,roadLots}=mapOf(s)
  const c=cards[s.card],options=targets(s,c)
  if(!options?.length)return {type:'reveal'}
  const impact=i=>{
    const l=s.lands[i],b=board[i]
    if(c.effect==='worker')return yieldGain(s,i)
    if(c.effect==='monster'||c.effect==='remove')
      return b.rents[l.level]-b.rents[c.effect==='monster'?0:l.level-1]
    if(c.effect==='angel'||c.effect==='boom'){
      return roadLots[i].reduce((gain,j)=>{
        const owner=s.lands[j].owner
        if(!owner)return gain
        const benefit=c.effect==='angel'?(buildingBlock(s,j)?0:yieldGain(s,j)):
          rent(s,j,7)||(roadEvent(s,j)?.kind==='seal'?board[j].price/10:0)
        return gain+(owner===s.turn?benefit:-benefit)
      },0)
    }
    return player(s,i).cash
  }
  return {type:'reveal',target:options.sort((a,b)=>impact(b)-impact(a))[0]}
}
function invest(s,p){
  const {board}=mapOf(s)
  const budget=p.cash-reserve(s,p.seat)
  const options=[]
  for(const i of titles(s,p.seat)){
    const c=controls(s,p.seat,i),b=board[i]
    if(c.build&&b.build<=budget)options.push({type:'build',at:i,gain:yieldGain(s,i)/b.build})
    if(c.redeem&&b.redeem<=budget)options.push({type:'redeem',at:i,gain:completes(s,p.seat,i)?1:.2})
  }
  const best=options.sort((a,b)=>b.gain-a.gain)[0]
  if(best)return {type:best.type,at:best.at}
}
function raiseCash(s,p){
  const {board}=mapOf(s)
  if(liquid(s,p.seat)<s.debt.amount)return {type:'bankrupt'}
  // Prefer the smallest rent loss per unit of cash raised.
  const options=[]
  for(const i of titles(s,p.seat)){
    const c=controls(s,p.seat,i),b=board[i],l=s.lands[i]
    if(c.mortgage)options.push({type:'mortgage',at:i,loss:rent(s,i,7)/b.loan})
    if(c.sell)options.push({type:'sell',at:i,loss:(rent(s,i)-b.rents[l.level-1])/(b.build/2)})
    if(c.clearLot)options.push({type:'clearLot',at:i,loss:Infinity})
  }
  const {type,at}=options.sort((a,b)=>a.loss-b.loss)[0]
  return {type,at}
}
function reply(s,p){
  const {board}=mapOf(s)
  const t=s.trade
  if(!canOperate(s,t.by)||!canOperate(s,t.other))return {type:'decline'}
  const fees=t.give.reduce((v,i)=>v+(s.lands[i].mortgaged?board[i].interest:0),0)
  const net=t.pay-t.ask-fees
  const price=(i,owner)=>worth(s,owner,i)-(s.lands[i].mortgaged?board[i].redeem:0)
  const gain=t.give.reduce((v,i)=>v+price(i,p.seat),0)+(t.giveCards?.length??0)*settings.bail
  const loss=t.take.reduce((v,i)=>v+Math.max(price(i,p.seat),price(i,t.by)*.75),0)+(t.takeCards?.length??0)*settings.bail
  return {type:net+gain>loss&&p.cash+net>=Math.min(p.cash,reserve(s,p.seat))?'accept':'decline'}
}
function offer(s,p){
  const {board}=mapOf(s)
  if(s.offeredOn===s.turns||!canOffer(s,p.seat))return
  for(const i of titles(s,p.seat)){
    const rest=missing(s,p.seat,i)
    if(rest.length!==1||board[i].kind!=='lot')continue
    const at=rest[0],other=s.lands[at].owner
    if(!other||s.lands[at].mortgaged||!transferable(s,at))continue
    // Pay a premium for the last title, leaving enough to start construction.
    const pay=Math.ceil(board[at].price*1.45)
    if(p.cash-pay>=reserve(s,p.seat)+board[at].build)
      return {type:'offer',other,give:[],take:[at],pay,ask:0}
  }
}

// Evaluate only visible destinations, never the next card or roll.
function landingValue(s,p,steps,via){
  const map=mapOf(s)
  const {to,cost,payroll}=journey(map,s,p.at,steps,via)
  const b=map.board[to],l=s.lands[to]
  const bonus=(payroll?map.salary:0)-cost
  if(!b.price)return bonus+(stopInfo(s,b).cash??(b.kind==='arrest'?-150:b.amount?-b.amount:0))
  if(l.owner===p.seat)return bonus+(!buildingBlock(s,to)?100:0)
  if(l.owner)return bonus-rent(s,to,7)
  return bonus+(p.cash+bonus>=b.price?worth(s,p.seat,to)*.32:0)
}
export function decide(s,seat){
  const {board}=mapOf(s)
  if(s.actor!==seat||s.winner!==null)return null
  const p=player(s,seat)
  switch(s.phase){
    case 'mode':return {type:'start',limit:0}
    case 'route':return {type:'route',via:landingValue(s,p,s.steps,true)>landingValue(s,p,s.steps,false)}
    case 'trade':return reply(s,p)
    case 'auction':return bid(s,p)
    case 'debt':return raiseCash(s,p)
    case 'inherit':{
      const cost=board[s.inherit.lots[0]].redeem
      return {type:p.cash>=cost+reserve(s,seat)?'repay':'keep'}
    }
    case 'rent':return {type:canOperate(s,seat)?'claim':'waive'}
    case 'card':return eventAction(s)
    case 'utility':return {type:'meter'}
    case 'purchase':{
      const cost=board[p.at].price
      const safety=completes(s,seat,p.at)?0:reserve(s,seat)
      return {type:p.cash>=cost+safety?'buy':'auction'}
    }
    case 'roll':
      if(p.jail!==null){
        if(p.passes.length)return {type:'useCard',card:p.passes[0]}
        if(p.cash>=settings.bail+reserve(s,seat)&&s.turns<30)return {type:'bail'}
      }
      if(mayUse(s,p)){
        const values=Array.from({length:6},(_,k)=>landingValue(s,p,k+1,false))
        const best=Math.max(...values)
        if(best>=70||p.cargo===2)return {type:'ticket',steps:values.indexOf(best)+1}
      }
      return invest(s,p)??{type:'roll'}
    case 'end':
      if(mayUse(s,p)){
        if(s.map==='island')return {type:'raiseTower'}
        if(harvest(s)===48||p.cash<300||p.cargo===8||s.round===s.limit)return {type:'sellCrop'}
      }
      return invest(s,p)??offer(s,p)??{type:s.doubles?'roll':'end'}
    default:return null
  }
}
