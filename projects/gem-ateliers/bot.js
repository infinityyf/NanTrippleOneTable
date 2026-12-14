import {total,blank,invoice,availablePicks,returnCount} from './model.js'
export function choose(view,seat){
  if(view.turn!==seat)return null
  if(view.choice.length)return {type:'claim',art:view.choice[0]}
  const p=view.players.find(x=>x.seat===seat)
  const offers=[...view.hand,...view.rows.flat().filter(Boolean)].map(c=>{
    const bill=invoice(p,c)
    // Value permanent discounts, especially when the next one earns a visit.
    const need=view.portraits.map(n=>n.need.map((v,i)=>Math.max(0,v-p.discount[i])))
    const visit=need.some(row=>row[c.color]===1&&total(row)===1)
    const progress=need.filter(row=>row[c.color]).reduce((v,row)=>v+1/total(row),0)
    const points=c.points+(visit?3:0)
    const win=p.score+points>=view.settings.target
    const worth=points*2+progress+(win&&bill.valid?30:0)-total(bill.short)*5-total(bill.due)*.25
    return {c,bill,worth}
  }).sort((a,b)=>b.worth-a.worth)
  const ready=offers.find(x=>x.bill.valid)
  if(ready)return {type:'purchase',id:ready.c.id,gold:ready.bill.use}
  const best=offers[0]
  if(best&&!view.hand.includes(best.c)&&view.bank[5]&&p.held<view.settings.storage&&
     total(best.bill.short)===1&&total(p.wallet)<view.settings.capacity)
    return {type:'reserve',id:best.c.id}
  // Evaluate legal picks using only the player's visible costs and balances.
  const utility=pocket=>offers.slice(0,8).reduce((sum,{bill},j)=>
    sum+bill.due.reduce((n,need,i)=>n+Math.min(need,pocket[i]),0)/(j+1),pocket[5]*10)
  const plans=availablePicks(view.bank).map(take=>{
    const give=blank(),pocket=p.wallet.map((n,i)=>n+take[i])
    for(let j=returnCount(p,take);j>0;j--){
      const ranks=pocket.map((n,i)=>n?utility(pocket.map((v,k)=>v-Number(k===i))):-Infinity)
      const i=ranks.indexOf(Math.max(...ranks))
      give[i]++
      pocket[i]--
    }
    return {take,give,score:utility(pocket)}
  }).sort((a,b)=>b.score-a.score)
  if(!plans.length){
    const open=offers.find(x=>!view.hand.includes(x.c))
    if(!open||p.held>=view.settings.storage)throw Error('无可用筹码和可预留牌')
    const give=blank()
    if(view.bank[5]&&total(p.wallet)===view.settings.capacity)give[5]=1
    return {type:'reserve',id:open.c.id,give}
  }
  return {type:'collect',take:plans[0].take,give:plans[0].give}
}
