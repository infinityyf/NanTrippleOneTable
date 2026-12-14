import { z } from 'zod'
import { ensure } from './runtime.js'

import {randomInt} from 'node:crypto'

const dice=[4,6,8,10,12,20,100]
function bot({seats,totals,bots,counts,lastSides,largest},seat){
  if(!bots?.includes(seat))return null
  const humans=seats.flatMap((s,i)=>bots.includes(s)?[]:[i])
  const index=seats.indexOf(seat)
  if(!humans.length){
    if(!counts[index])return {type:'roll',sides:20}
    return counts.every(Boolean)&&seat===seats[0]?{type:'finish'}:null
  }
  const target=Math.max(...humans.map(i=>counts[i]))
  // Only match a human's pace. Other robots must never trigger extra rolls.
  if(counts[index]>=target)return null
  const behind=totals[index]<Math.max(...totals)
  return {type:'roll',sides:behind?largest:lastSides}
}

export default {
  min:1,max:8,bot,
  action:z.union([z.strictObject({type:z.literal('roll'),sides:z.union(dice.map(n=>z.literal(n)))}),
    z.strictObject({type:z.literal('finish')})]),
  view:z.strictObject({seats:z.array(z.int()),totals:z.array(z.int()),
    rolls:z.array(z.strictObject({seat:z.int(),sides:z.int(),value:z.int()})).max(24),
    bots:z.array(z.int()).optional(),counts:z.array(z.int()).optional(),
    largest:z.int().optional(),lastSides:z.int().optional()}),
  setup({seats,bots=[]}){
    const s={seats,totals:seats.map(()=>0),rolls:[]}
    if(bots.length)Object.assign(s,{bots,counts:seats.map(()=>0),largest:0,lastSides:0})
    return s
  },
  project:s=>s,
  reduce(s,{seat,action}){
    const i=s.seats.indexOf(seat)
    ensure(i>=0,'NO_SEAT','请先入座')
    if(action.type==='finish')return {scores:s.totals}
    const {sides}=action,value=randomInt(1,sides+1)
    s.rolls.unshift({seat,sides,value})
    s.rolls.length=Math.min(s.rolls.length,24)
    s.totals[i]+=value
    if(s.bots){
      s.counts[i]++
      if(!s.bots.includes(seat)){
        s.largest=Math.max(s.largest,sides)
        s.lastSides=sides
      }
    }
    return {}
  }
}
