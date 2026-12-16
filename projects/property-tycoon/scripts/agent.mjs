import {eventAction} from '../bot.js'
import {activeSeat,board,controls,groups,liquid,player,titles,transferable,canOffer} from '../table.js'
export function plan(s){
  const who=activeSeat(s), p=player(s,who), owned=titles(s,who)
  const one=type=>({type})
  if(s.phase==='mode')return {type:'start',limit:0}
  if(s.phase==='rent')return one('claim')
  if(s.phase==='utility')return one('meter')
  if(s.phase==='inherit')return one('keep')
  if(s.phase==='trade')return one('accept')
  if(s.phase==='auction'){
    if(!s.auction.leader&&p.cash>100)return {type:'bid',price:70}
    return one('pass')
  }
  if(s.phase==='card')return eventAction(s)
  if(s.phase==='purchase')return one(p.cash>=board[p.at].price?'buy':'auction')
  if(s.phase==='debt'){
    if(liquid(s,who)<s.debt.amount)return one('bankrupt')
    for(const type of ['mortgage','sell','clearLot']){
      const at=owned.find(i=>controls(s,who,i)[type])
      if(at!==undefined)return {type,at}
    }
    throw Error('No way to liquidate')
  }
  if(s.phase==='roll')return p.jail!==null&&p.passes.length?{type:'useCard',card:p.passes[0]}:one('roll')
  if(s.phase==='end'){
    for(const type of ['redeem','build']){
      const at=owned.find(i=>controls(s,who,i)[type]&&p.cash>=100+(type==='build'?board[i].build:board[i].redeem))
      if(at!==undefined)return {type,at}
    }
    if(!canOffer(s,who))return one(s.doubles?'roll':'end')
    for(const lots of groups.filter(g=>board[g[0]].kind==='lot')){
      const missing=lots.filter(i=>s.lands[i].owner!==who)
      if(missing.length!==1)continue
      const at=missing[0],other=s.lands[at].owner
      if(other&&transferable(s,at)&&p.cash>board[at].price+200)return {type:'offer',give:[],take:[at],other,pay:board[at].price,ask:0}
    }
    return one(s.doubles?'roll':'end')
  }
  throw Error(s.phase)
}
