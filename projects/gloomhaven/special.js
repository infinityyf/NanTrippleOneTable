// First-edition scenario book, pp. 5–6, 111 and 113. Coordinates follow the
// rotation of our board, which differs from the printed page for #3 and #90.
import {steps,at,key} from './board.js'
import {spawn,nonempty,land,hurt,log,drawAI} from './combat.js'
import {ai} from './catalog.js'

function arrive(s,k,kind,elite=false,actNow=false){
 const range=steps(s,k)
 const c=Object.keys(range).map(id=>s.cells[id]).find(v=>!nonempty(s,v))
 if(!c)return
 const u=spawn(s,{kind,k:c.k,elite},false,actNow)
 if(u)log(s,u.name+' 增援到达')
}
export function reinforcement(s,begin){
 if(s.id!==3||s.rooms.includes(10))return
 if(begin?s.size>2:s.size===2&&s.turn%2===1)arrive(s,'-7,-3','inox-guard')
}
const team=s=>s.heroes.filter(h=>!h.dead)
const inRoom=(s,left)=>team(s).some(h=>(s.cells[h.pos].room===0)===left)
export function checkSpecial(s){
 if(s.id===88){
  if(team(s).some(h=>h.claw&&s.cells[h.pos].edges.some(k=>s.cells[k].obj==='crystal')))s.delivered=true
 }
 if(s.id===27&&!s.units.some(u=>u.npc&&!u.dead))return 'failed'
 if(s.id!==90)return
 if(!inRoom(s,true)||team(s).length<=1||s.spirits&&!inRoom(s,false)){
  log(s,'守卫裂隙的佣兵不足')
  return 'failed'
 }
 if(!s.spirits&&inRoom(s,false)&&!s.units.some(u=>u.enemy&&!u.dead)){
  s.spirits=true
  log(s,'裂隙开启 · 两侧必须始终有人驻守')
  for(const k of ['0,4','1,4','-3,8','-1,8'])arrive(s,k,'living-spirit',s.size>=(s.cells[k].room===0?3:4),true)
 }
}
export function finalEffects(s){
 reinforcement(s,false)
 if(s.id===27){
  const b='1,6',c='4,0',d='1,0',e='-2,6'
  const order=['night','wind','frost','sun','earth','flame']
  for(const k of s.turn===1?[b]:s.turn===2?[c]:s.turn%2?[d,e]:[c,b]){
   const i=s.demons++%6
   arrive(s,k,order[i]+'-demon',s.size===4||s.size===3&&i%2===1)
  }
 }
 if(s.id===90&&!s.spirits&&!(s.turn%2)&&!inRoom(s,false)){
  s.nightCount++
  arrive(s,'1,3','night-demon',s.size===4||s.size===3&&s.nightCount%2===0)
 }
 if(s.id!==88||!s.rooms.includes(1))return
 drawAI(s,'lurker')
 const dx=ai.lurker[s.revealed.lurker][0]%2
 log(s,'水流向左上'.replace('左',dx?'右':'左'))
 const targets=s.units.filter(u=>!u.enemy&&!u.dead&&s.cells[u.pos].room!==0).sort((a,b)=>s.cells[a.pos].r-s.cells[b.pos].r)
 for(const u of targets){
  const c=s.cells[u.pos]
  const peek=i=>{
   const k=key(c.q+dx*i,c.r-i)
   return c.edges.includes(k)&&s.cells[k].open&&s.cells[k].t!=='d'&&s.cells[k].t!=='o'?s.cells[k]:null
  }
  if(!peek(-1))continue
  const to=peek(1)
  if(!to||at(s,to.k))hurt(s,u,3)
  else land(s,u,to)
 }
}
