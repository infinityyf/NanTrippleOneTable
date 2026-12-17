import driver from '../rules.js'
import {run} from '../runtime.js'
import {cards} from '../cards.js'
import {at,steps,distance} from '../board.js'
import {unavailable} from '../objective.js'
import assert from 'node:assert/strict'
const sizes={state:0,out:0}
export function play(id,seats,codes,rounds=80){
 let r=run(driver,{op:'setup',hostSeat:seats[0],seats}),s=r.state,total=0
 function send(type,h,body={}){
  const seat=h?.seat||seats[0],action={type,hero:h?.id,...body}
  const next=run(driver,{op:'act',hostSeat:seats[0],seats,seat,action,state:s})
  assert.ok(!next.error,JSON.stringify({id,type,action,phase:s.phase,error:next.error}))
  r=next;s=r.state
  const out=JSON.stringify(r)
  sizes.state=Math.max(sizes.state,Buffer.byteLength(JSON.stringify(s)))
  sizes.out=Math.max(sizes.out,Buffer.byteLength(out))
  assert.ok(sizes.state<512*1024&&sizes.out<2*1024*1024)
  assert.ok(++total<2500,'stalled')
 }
 const team=()=>s.units.filter(u=>u.code&&!u.dead)
 const first=()=>team()[0]
 for(let i=0;i<Math.max(2,seats.length);i++)send('class',{seat:seats[i]||seats[0]},{key:codes[i]})
 send('choose',null,{n:id,element:0,practice:id!==1})
 for(const h of team())send('ready',h,{n:h.questOptions[0]})
 for(const h of team()){
  const cell=Object.values(s.cells).find(c=>c.t==='s'&&!at(s,c.k))
  send('deploy',h,{key:cell.k,n:h.goalOptions[0]})
 }
 while(s.phase!=='report'&&s.turn<=rounds){
  if(s.phase==='plan'){
   for(const h of team()){
    if(h.hand.length<2)send('long',h)
    else send('plan',h,{ids:h.hand.slice(0,2)})
   }
  }else if(s.phase==='rest'){
   for(const h of team().filter(h=>!h.decision)){
    if(h.hand.length<2){send('short',h);send('accept',h)}
    else send('continue',h)
   }
  }else if(s.phase==='turn'){
   const actor=r.views[0].table.actor,h=team().find(h=>h.id===actor)
   assert.ok(h,'missing actor '+id+' '+actor)
   if(s.hits.length||s.strikes.length){send('damage',h,{key:'take'});continue}
   if(h.rest){send('rest',h,{card:h.discard[0]});continue}
   if(s.action){
    const targets=r.views[seats.indexOf(h.seat)+1].table.choices
    const options=targets.map((o,i)=>({...o,i})).filter(o=>!o.item&&!o.wind)
    const foes=s.units.filter(v=>v.enemy&&!v.dead).map(v=>v.pos)
    const goals=foes.length?foes:Object.values(s.cells).filter(c=>c.open&&c.t==='d'&&!c.locked).map(c=>c.k)
    const cost=o=>Math.min(...goals.map(k=>distance(s.cells[o.k],s.cells[k])))
    const move=options.filter(o=>o.path).sort((a,b)=>cost(a)-cost(b))[0]
    const selected=move&&cost(move)<cost({k:h.pos})?move:options.find(o=>!o.path)
    send('execute',h,{n:selected?.i??-1})
   }else if(h.played.length===2)send('end',h)
   else {
    const card=h.plan.find(k=>!h.played.some(p=>p[0]===k))
    const n=h.played.length?1-h.played[0][1]:1
    send('half',h,{key:'skill',n,card})
   }
  }else throw Error(s.phase)
 }
 return {id,rounds:s.turn,commands:total,phase:s.phase,win:s.report?.win||false,kills:s.kills,rooms:s.rooms.length}
}
const all=process.argv.includes('--all')
const ids=all||process.argv.includes('--maps')?Array.from({length:95},(_,i)=>i+1).filter(i=>!unavailable.includes(i)):[1,2,3,4,5,55]
for(const [i,id] of ids.entries()){
 const codes=['BR','SW','SC','TI','CH','MT']
 const order=codes.slice(i%6).concat(codes.slice(0,i%6))
 const result=play(id,[[1],[1,3],[2,3,4],[1,2,3,4]][i%4],order,!all&&ids.length>6?1:80)
 console.log(JSON.stringify(result))
 if(ids.length<=6||all)assert.equal(result.phase,'report')
 if(id===27)assert.ok(!result.win||result.rounds>=10)
}
console.log(JSON.stringify(sizes))
