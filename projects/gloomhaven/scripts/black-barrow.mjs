// Exercise real command validation and the same views as the client, with no
// injected board, deck ordering, bypass of combat or defeat override.
import {run} from '../runtime.js'
import driver from '../rules.js'
import {cards} from '../cards.js'
import {distance,steps} from '../board.js'
import assert from 'node:assert/strict'
import {writeFileSync,mkdirSync} from 'node:fs'
const seats=[1,2]
const attempt=()=>{
 let r=run(driver,{op:'setup',hostSeat:seats[0],seats}),history=[]
 const send=(seat,type,options={})=>{
  const action={hero:'h'+(seat-1),type,...options}
  const next=run(driver,{op:'act',hostSeat:seats[0],state:r.state,seats,seat,action})
  assert.ok(!next.error,JSON.stringify([action,next.error]))
  history.push({seat,action,log:next.state.log[0]})
  r=next
 }
 const view=i=>r.views[i].table
 const hero=i=>view(i).units.find(h=>h.seat===i)
 send(1,'class',{key:'BR'});send(2,'class',{key:'SW'})
 send(1,'choose',{n:1,element:0})
 for(const i of seats){
  send(i,'buy',{n:12});send(i,'buy',{n:3});send(i,'buy',{n:7})
  send(i,'ready',{n:hero(i).questOptions[0]})
 }
 for(const i of seats)send(i,'deploy',{n:hero(i).goalOptions[0],key:i===1?'2,3':'2,2'})
 let lanes={}
 while(r.state.phase!=='report'&&history.length<480){
  const s=view(0),phase=r.views[0].phase
  const foes=s.units.filter(u=>u.enemy&&!u.dead)
  const board={cells:Object.fromEntries(s.cells.map(c=>[c.k,{...c,open:true,edges:s.cells.filter(n=>distance(n,c)===1).map(n=>n.k)}]))}
  if(phase==='plan'){
   for(const i of seats){
    const h=hero(i)
    if(h.dead)continue
    if(h.hand.length<2){send(i,'long');continue}
    const priority=i===1?['BR5','BR4','BR6','BR8','BR12','BR3','BR10','BR9']:['SW2','SW7','SW3','SW8','SW5','SW4']
    if(i===2&&h.lost.length>=3||i===2&&h.lost.length&&h.hand.length<=3)priority.unshift('SW9')
    const top=priority.find(k=>h.hand.includes(k))||h.hand.at(-1)
    const moves=i===1?['BR2','BR3','BR9','BR4','BR8']:['SW10','SW7','SW9','SW2']
    const bottom=moves.find(k=>k!==top&&h.hand.includes(k))||h.hand.find(k=>k!==top)
    lanes[i]=[top,bottom]
    send(i,'plan',{ids:[top,bottom].sort((a,b)=>cards[a].init-cards[b].init)})
   }
  }else if(phase==='rest'){
   for(const i of seats){
    const h=hero(i)
    if(r.state.phase!=='rest'||h.dead||h.decision)continue
    if(h.hand.length<=1&&h.hp>h.max-2){send(i,'short');send(i,hero(i).shortCard==='SW9'?'redraw':'accept')}
    else send(i,'continue')
   }
  }else{
   const i=s.units.find(u=>u.id===s.actor).seat,h=hero(i),t=view(i)
   const use=id=>h.items.includes(id)&&!h.spent.includes(id)
   if(s.hit){
    if((s.hit.amount>=h.hp||s.hit.amount>=4)&&h.hand.length){
     const pick=h.hand.find(k=>k!=='SW9')||h.hand[0];send(i,'damage',{ids:[pick]})
    }else if(s.hit.amount>=h.hp&&h.discard.length>=2)send(i,'damage',{ids:h.discard.slice(-2)})
    else send(i,'damage',{key:'take'})
   }else if(use(12)&&h.hp<=h.max-3)send(i,'item',{n:12})
   else if(h.rest)send(i,'rest',{card:h.discard.find(c=>!['SW9','SW8','BR5','BR2'].includes(c))||h.discard[0]})
   else if(use(13)&&h.discard.length>=2&&h.hand.length<3)send(i,'item',{n:13,ids:h.discard.slice(0,2)})
   else if(t.action){
    let opts=t.choices.map((o,n)=>({...o,n}))
    const preferred=opts.find(o=>o.item===14&&opts.some(q=>q.id))
    opts=opts.filter(o=>!o.item)
    const goals=foes.length?foes.map(v=>v.pos):s.cells.filter(c=>c.t==='d').map(c=>c.k)
    function cost(k){
     const ds=steps(board,k)
     return Math.min(...goals.map(g=>{
      const d=ds[g]??distance(board.cells[k],board.cells[g])
      return foes.length&&i===2?Math.abs(d-2):d
     }))+Number(board.cells[k].t==='t')*2
    }
    const move=opts.filter(o=>o.path).sort((a,b)=>cost(a.k)-cost(b.k))[0]
    const target=preferred||opts.filter(o=>!o.path).sort((a,b)=>(foes.find(v=>v.id===a.id)?.hp||0)-(foes.find(v=>v.id===b.id)?.hp||0))[0]
    send(i,'execute',{n:target?.n??(move&&cost(move.k)<cost(h.pos)?move.n:-1)})
   }else if(h.played.length===2)send(i,'end')
   else{
    const n=h.played.length?0:1,card=lanes[i][n],f=cards[card].halves[n]
    const basic=n===1?!f.steps.some(v=>v.type==='move')||f.lost&&foes.length>0:!f.steps.some(v=>v.type==='attack'||v.type==='revive')
    send(i,'half',{card,n,key:basic?'basic':'skill'})
   }
  }
 }
 return {history,turn:r.state.turn,kills:r.state.kills,rooms:r.state.rooms,report:r.state.report}
}
mkdirSync('output',{recursive:true})
for(let i=0;i<25;i++){
 const {turn,kills,rooms,report,history}=attempt()
 console.log(i+1,history.length,turn,kills,rooms,report?.win)
 if(report?.win){writeFileSync('output/black-barrow.json',JSON.stringify({turn,kills,report,history},null,2));break}
}
