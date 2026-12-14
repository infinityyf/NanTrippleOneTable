import { z } from 'zod'
import { ensure } from './runtime.js'

const deck=[1,2,3,4,5,6]
const left=(history,seat)=>deck.filter(card=>!history.some(row=>row[seat]===card))
export function bot({pick,history,points,seats},seat) {
  if(pick!==null||history.length===6)return null
  const mine=left(history,seat)
  const others=seats.filter(s=>s!==seat).map(s=>{
    const cards=left(history,s)
    // A player who has been saving big cards is more likely to spend them late.
    const recent=history.slice(-2).map(row=>row[s])
    const bias=recent.reduce((n,c)=>n+(c-3.5),0)/12
    const weights=cards.map(c=>1+bias*(c-3.5)/2)
    const sum=weights.reduce((a,b)=>a+b,0)
    return {max:cards.at(-1),chance:c=>cards.reduce((n,v,i)=>n+(v<=c?weights[i]:0),0)/sum}
  })
  const sure=mine.find(c=>others.every(o=>o.max<=c))
  const behind=points[seats.indexOf(seat)]<Math.max(...points)
  const saving=behind ? .45 : .7
  if(sure && sure!==mine.at(-1))return {type:'pick',card:sure}
  const rated=mine.map((card,i)=>{
    const chance=others.reduce((n,o)=>n*o.chance(card),1)
    return {card,utility:chance-saving*i/mine.length}
  })
  // When no low card can win, vary between attacking and sacrificing a weak card.
  const weights=rated.map(r=>Math.exp(r.utility*6))
  let draw=Math.random()*weights.reduce((a,b)=>a+b,0)
  const choice=rated.find((_,i)=>(draw-=weights[i])<0)
  return {type:'pick',card:choice?.card??mine[0]}
}

export default {
  min:2,max:6,bot,
  action:z.strictObject({type:z.literal('pick'),card:z.int().min(1).max(6)}),
  view:z.strictObject({seats:z.array(z.int()),points:z.array(z.int()),
    history:z.array(z.record(z.string(),z.int())),pick:z.int().nullable()}),
  setup:({seats})=>({seats,history:[],picks:{},points:seats.map(()=>0)}),
  project:({seats,history,points,picks},seat)=>({seats,history,points,pick:picks[seat]??null}),
  reduce(s,{seat,action:{card}}){
    ensure(s.seats.includes(seat)&&!s.picks[seat]&&left(s.history,seat).includes(card),'INVALID_CARD','已选牌或该牌已打出')
    s.picks[seat]=card
    if(s.seats.some(p=>!s.picks[p]))return {private:true}
    const high=Math.max(...Object.values(s.picks))
    s.seats.forEach((p,i)=>{if(s.picks[p]===high)s.points[i]++})
    s.history.push(s.picks)
    s.picks={}
    return s.history.length===6?{scores:s.points}:{}
  }
}
