import test from 'node:test'
import assert from 'node:assert/strict'
import driver from './rules.js'
import {run} from './runtime.js'
import {cards,handFor} from './cards.js'
import {classes,scenarios,ai} from './catalog.js'
import {condition,deck,resetDeck,modify,heal,hurt,expire,openDoor,strike,spawn,automated} from './combat.js'
import {layout,paths,sight,steps,at,focusMove} from './board.js'
import {unavailable} from './objective.js'
import {achieved} from './campaign.js'
import {readFileSync,existsSync} from 'node:fs'
const restore=v=>JSON.parse(JSON.stringify(v))
function table(seats=[1,3],codes=['BR','SW','SC','TI'],id=1) {
 let r=run(driver,{op:'setup',hostSeat:seats[0],seats})
 const send=(type,x={},seat=seats[0])=>{
  const next=run(driver,{op:'act',hostSeat:seats[0],seats,state:restore(r.state),seat,action:{type,...x}})
  assert.ok(!next.error,JSON.stringify([next.error,type,x]));r=next
  return r
 }
 const cmd=(i,type,x={})=>send(type,{hero:'h'+i,...x},seats[i%seats.length])
 const h=i=>r.state.units.find(u=>u.id==='h'+i)
 const count=Math.max(2,seats.length)
 for(let i=0;i<count;i++)cmd(i,'class',{key:codes[i]})
 if(id!==1)send('choose',{n:id,element:1,practice:id>5||id!==1})
 for(let i=0;i<count;i++)cmd(i,'ready',{n:h(i).questOptions[0]})
 for(let i=0;i<count;i++){
  const start=Object.values(r.state.cells).find(c=>c.t==='s'&&!at(r.state,c.k))
  cmd(i,'deploy',{key:start.k,n:h(i).goalOptions[0]})
 }
 return {cmd,send,h,get r(){return r},get s(){return r.state},bad:(seat,action)=>run(driver,{op:'act',hostSeat:seats[0],seats,state:r.state,seat,action}).error}
}
function pair(b){b.cmd(0,'plan',{ids:['BR5','BR2']});b.cmd(1,'plan',{ids:['SW2','SW3']})}
function fixed(b){for(const g of ['guard','archer','bones'])b.s.aiDecks[g]=[3]}
test('78 faces, starter decks, action decks and Chinese artwork',()=>{
 assert.equal(Object.keys(cards).length,78)
 for(const c of classes.slice(0,6))assert.equal(handFor(c.code).length,c.hand+3)
 for(const k of Object.keys(cards))assert.ok(existsSync('resources/play/cn/'+k.toLowerCase()+'.webp'))
 for(const [k,deck] of Object.entries(ai)){
  assert.equal(deck.length,8)
  for(let i=0;i<8;i++)assert.ok(existsSync('resources/play/cn/'+k+i+'.webp'))
 }
 assert.equal(Object.keys(ai).length,29)
})
test('static maps, reachable spawns, starting positions and level tables',()=>{
 assert.equal(scenarios.length,95)
 for(const {id} of scenarios){
  if(id!==55)assert.ok(existsSync('resources/detail/scenario_maps/scenario_'+String(id).padStart(2,'0')+'.png'))
  if(unavailable.includes(id)||id===55)continue
  for(const n of [2,3,4]){
   const {cells,spawns}=layout(id,n)
   const start=new Set(Object.values(cells).filter(c=>c.t==='s').map(c=>c.k))
   assert.ok(start.size>=n,'start '+id)
   for(const k of start){
    for(const x of cells[k].edges)start.add(x)
    if(id===90&&cells[k].obj==='altar'){
     const altars=Object.values(cells).filter(c=>c.obj==='altar')
     assert.equal(altars.length,2)
     for(const c of altars)start.add(c.k)
    }
   }
   assert.equal(new Set(spawns.map(m=>m.k)).size,spawns.length,'overlap '+id)
   for(const m of spawns)assert.ok(start.has(m.k)&&cells[m.k].t!=='d','spawn '+id)
  }
 }
})
test('solo, sparse seats and four-player restoration / out of turn / visibility',()=>{
 for(const seats of [[2],[1,4],[1,2,4],[1,2,3,4]]){
  const b=table(seats),s=b.s
  assert.equal(s.monsterLevel,seats.length===1?2:1);assert.equal(s.rate,2);assert.equal(s.bonus,6)
  assert.equal(s.units.filter(u=>u.enemy).length,[0,3,3,6,6][seats.length])
  assert.deepEqual(restore(run(driver,{op:'project',seats,state:restore(s)}).views),restore(b.r.views))
  const publicBefore=restore(b.r.views)
  assert.ok(b.bad(99,{type:'plan',hero:'h0',ids:['BR2','BR5']}))
  assert.ok(b.bad(seats[0],{type:'plan',hero:'h0',ids:['BR2','BR2']}))
  b.cmd(0,'plan',{ids:['BR2','BR5']})
  assert.ok(b.r.out.private)
  publicBefore.forEach((view,i)=>{if(i!==1)assert.deepEqual(view,b.r.views[i])})
  assert.ok(!JSON.stringify(b.r.views[0]).includes('BR2'))
  assert.ok(!('deck' in b.r.views[1].table.units[0]))
 }
})
test('basic actions discard even loss cards, order enforced and cards unavailable for damage',()=>{
 const b=table();fixed(b)
 b.cmd(0,'plan',{ids:['BR5','BR4']});b.cmd(1,'plan',{ids:['SW2','SW3']})
 assert.equal(b.s.current,'h0')
 assert.ok(!b.h(0).hand.includes('BR4'))
 b.cmd(0,'half',{key:'basic',n:1,card:'BR4'})
 const i=b.r.views[1].table.choices.findIndex(a=>a.cost===1)
 b.cmd(0,'execute',{n:i});b.cmd(0,'execute',{n:-1})
 assert.ok(b.h(0).discard.includes('BR4'))
 assert.ok(b.bad(1,{type:'half',hero:'h0',card:'BR5',n:1,key:'basic'}))
 b.s.hits.push({id:'h0',amount:5,from:'测试'})
 assert.ok(b.bad(1,{type:'damage',hero:'h0',ids:['BR5']}))
 const card=b.h(0).hand[0];b.cmd(0,'damage',{ids:[card]})
 assert.equal(b.h(0).hp,10);assert.ok(b.h(0).lost.includes(card))
})
test('door reveals new enemies, late entry initiative and walls',()=>{
 const b=table();fixed(b);pair(b)
 const s=b.s,c=Object.values(s.cells).find(c=>c.to===1)
 const guard=s.spawns.find(m=>m.room===1)
 assert.equal(sight(s,b.h(0).pos,guard.k),false)
 openDoor(s,c,b.h(0))
 assert.equal(s.rooms.length,2);assert.equal(s.revealed.archer,3)
 assert.ok(s.queue.includes(at(s,guard.k).id))
 assert.equal(sight(s,c.k,guard.k),true)
 const second=Object.values(s.cells).find(c=>c.to===2)
 assert.equal(sight(s,c.k,second.k),false)
})
test('modifier decks, advantage, iron helmet, curse removal and reshuffle',()=>{
 const d=deck();assert.equal(d.draw.length,20)
 d.draw=['诅咒','×2',-1]
 assert.equal(modify(d,3,1).value,6);assert.ok(d.reshuffle)
 assert.equal(modify(d,4,0).value,0);resetDeck(d);assert.equal(d.draw.length,2)
 assert.equal(modify({draw:['×2'],used:[]},3,0,true).value,3)
 assert.equal(modify({draw:['落空',2],used:[]},3,-1).value,0)
})
test('poison and wound heal together, zero damage still applies conditions',()=>{
 const b=table(),h=b.h(0),m=b.s.units.find(u=>u.enemy)
 h.hp=4;condition(b.s,h,'poison');condition(b.s,h,'wound');heal(b.s,h,3)
 assert.equal(h.hp,4);assert.deepEqual(h.status,{})
 h.deck.draw=['落空'];strike(b.s,h,m,{n:5,condition:'disarm'})
 assert.equal(m.hp,m.max);assert.equal(m.status.disarm,1);expire(m);assert.equal(m.status.disarm,undefined)
})
test('rest choice and exhaustion, finish and equal score',()=>{
 const b=table();b.s.phase='rest'
 for(const h of [b.h(0),b.h(1)])h.discard=h.hand.splice(0,3)
 b.cmd(0,'short');const original=b.h(0).shortCard;b.cmd(0,'redraw')
 assert.equal(b.h(0).hp,9);assert.ok(b.h(0).hand.includes(original));assert.equal(b.h(0).lost.length,1)
 b.cmd(1,'continue');assert.equal(b.s.phase,'plan')
 b.send('retreat');assert.equal(b.s.phase,'report')
 assert.deepEqual(b.send('finish').out.scores,[0,0])
})
test('scenario 2 applies bounded curses, side doors are locked and boss summons',()=>{
 const b=table([1,2,3,4],undefined,2)
 assert.equal(b.s.units.filter(u=>u.code).flatMap(u=>u.deck.draw).filter(x=>x==='诅咒').length,10)
 const s=b.s;openDoor(s,Object.values(s.cells).find(c=>c.to===1),b.h(0))
 const boss=s.units.find(m=>m.boss)
 assert.equal(boss.hp,40)
 assert.equal(Object.values(s.cells).filter(c=>c.locked).length,4)
 s.revealed.boss=0;automated(s,boss)
 assert.ok(s.units.some(u=>u.summoned&&u.elite))
})
test('victory only after final round, then earn gold, experience and unlock next scenario',()=>{
 const b=table();fixed(b);pair(b)
 b.s.rooms=[0,1,2];b.s.units.filter(u=>u.enemy).forEach(u=>u.dead=true);b.h(0).coins=2
 assert.ok(achieved(b.s))
 for(const [i,ids] of [[0,['BR5','BR2']],[1,['SW2','SW3']]]){
  assert.equal(b.s.phase,'turn')
  ids.forEach((card,n)=>b.cmd(i,'half',{key:'skip',n,card}));b.cmd(i,'end')
 }
 assert.equal(b.s.phase,'report');assert.ok(b.s.report.win);assert.equal(b.h(0).gold,34);assert.equal(b.h(0).totalXP,6);assert.ok(b.s.unlocked.includes(2))
 b.send('town');assert.equal(b.s.phase,'town');b.send('choose',{n:2,element:1})
})

import {finalEffects,checkSpecial,reinforcement} from './special.js'
import {loot,exhaust,land} from './combat.js'
import {thicket} from './thicket.js'
test('long rest after losing the last two discarded cards to damage',()=>{
 const b=table();fixed(b)
 for(const m of b.s.units.filter(u=>u.enemy))m.status.stun=1
 for(const i of [0,1]){
  const h=b.h(i);h.discard=h.hand.splice(0,2);h.hp-=3;h.items=[1,12];h.spent=[1,12]
  b.cmd(i,'long')
 }
 const h=b.h(0);assert.equal(b.s.current,h.id)
 b.s.hits.push({id:h.id,amount:4,from:'测试'})
 b.cmd(0,'damage',{ids:h.discard})
 assert.equal(b.h(0).discard.length,0)
 b.cmd(0,'rest')
 assert.equal(b.h(0).hp,9)
 assert.deepEqual(b.h(0).spent,[12])
 b.cmd(1,'rest',{card:b.h(1).discard[0]})
 assert.equal(b.h(1).lost.length,1)
 assert.equal(b.s.phase,'plan')
})
test('initiative, element timing and room effects on round windows',()=>{
 const b=table();fixed(b)
 b.cmd(0,'plan',{ids:['BR5','BR3']});b.cmd(1,'plan',{ids:['SW2','SW3']})
 b.cmd(0,'half',{card:'BR3',key:'skill',n:1})
 const i=b.r.views[1].table.choices.findIndex(a=>a.cost===1)
 assert.ok(i>=0)
 b.cmd(0,'execute',{n:i});b.cmd(0,'execute',{n:-1})
 assert.equal(b.s.elements[2],0)
 b.cmd(0,'half',{card:'BR5',key:'skip',n:0});b.cmd(0,'end')
 assert.equal(b.s.elements[2],2)
 assert.ok(b.bad(1,{type:'end',hero:'h0'}))
})
test('commander jumps clockwise from printed door a, then b, c and d',()=>{
 const b=table([1,2],undefined,2),s=b.s
 openDoor(s,Object.values(s.cells).find(c=>c.to===1),b.h(0))
 const boss=s.units.find(m=>m.boss)
 s.revealed.boss=ai.boss.findIndex(a=>a[3]?.special===1)
 for(const room of [4,2,3,5]){
  automated(s,boss)
  assert.equal(s.cells[boss.pos].to,room)
  assert.ok(s.rooms.includes(room))
 }
})
test('Inox guards arrive at a until the marked door is opened',()=>{
 const b=table([1,2],undefined,3),s=b.s
 const count=()=>s.units.filter(u=>u.kind==='inox-guard').length
 const before=count()
 reinforcement(s,true);assert.equal(count(),before)
 finalEffects(s);assert.equal(count(),before+1)
 assert.equal(at(s,'-7,-3').kind,'inox-guard')
 s.turn=2;finalEffects(s);assert.equal(count(),before+1)
 s.turn=3;finalEffects(s);assert.equal(count(),before+2)
 openDoor(s,s.cells['-8,-3'],b.h(0))
 finalEffects(s);assert.equal(count(),before+2)
 const three=table([1,2,3],undefined,3)
 assert.equal(at(three.s,'-7,-3').kind,'inox-guard')
})
test('thicket random setup and last treasure requiring a Loot ability',()=>{
 for(const n of [2,3,4])for(let i=0;i<30;i++){
  const {cells,dungeon}=thicket(n)
  assert.equal(new Set(dungeon.map(d=>d.name)).size,3)
  assert.equal(new Set(dungeon.map(d=>d.encounter)).size,3)
  assert.ok(Object.values(cells).filter(c=>c.t==='s').length>=n)
  assert.equal(Object.values(cells).filter(c=>c.obj==='target').length,1)
 }
 const b=table([1,2],undefined,55)
 assert.equal(b.h(1).deck.draw.length,23)
 const t=Object.values(b.s.cells).find(c=>c.obj==='target')
 loot(b.s,b.h(0),t);assert.ok(!achieved(b.s))
 loot(b.s,b.h(0),t,true);assert.ok(achieved(b.s))
})
test('plane of water king, claw pickup, handoff, drop, delivery and current',()=>{
 const b=table([1,2],undefined,88),s=b.s
 openDoor(s,Object.values(s.cells).find(c=>c.to===1),b.h(0))
 const king=s.units.find(m=>m.king)
 assert.ok(king?.elite)
 exhaust(s,king,b.h(0))
 const t=s.cells[king.pos];assert.ok(t.claw&&!t.coins)
 const h=b.h(0),v=b.h(1)
 h.pos=t.k;loot(s,h,t);assert.ok(h.claw)
 loot(s,v,t,true);assert.ok(v.claw&&!h.claw)
 exhaust(s,v);assert.ok(s.cells[v.pos].claw)
 loot(s,h,s.cells[v.pos],true)
 checkSpecial(s);assert.ok(achieved(s))
 const space=Object.values(s.cells).find(c=>c.room===2&&c.t==='.'&&!at(s,c.k)&&[1,-1].every(i=>{
  const k=c.q+','+(c.r+i)
  return c.edges.includes(k)&&s.cells[k].t==='.'&&!at(s,k)
 }))
 h.pos=space.k;s.revealed.lurker=ai.lurker.findIndex(a=>!(a[0]%2))
 finalEffects(s);assert.equal(h.pos,space.q+','+(space.r-1))
})
test('demonic rift is disconnected except for character movement. Both rooms must be guarded.',()=>{
 const b=table([1,2,3],undefined,90),s=b.s,h=b.h(0)
 h.pos='0,4'
 assert.ok(!sight(s,h.pos,'-1,8'))
 assert.ok(!paths(s,h,999).some(o=>s.cells[o.k].room>0))
 const portal=paths(s,h,1,{doors:true}).find(o=>o.k==='-1,8')
 assert.equal(portal?.cost,1)
 s.turn=2;finalEffects(s);assert.equal(s.nightCount,1)
 h.pos=portal.k
 for(const u of s.units)if(u.enemy)u.dead=true
 checkSpecial(s)
 const ghosts=s.units.filter(u=>u.kind==='living-spirit')
 assert.equal(ghosts.length,4);assert.equal(ghosts.filter(m=>m.elite).length,2)
 assert.ok(!achieved(s))
 for(const g of ghosts)g.dead=true
 assert.ok(achieved(s))
 h.pos='0,4';assert.equal(checkSpecial(s),'failed')
})

import {personal} from './personal.js'
test('owning and equipping items are separate. Selling returns stock at half price.',()=>{
 const b=table()
 b.send('retreat');b.send('town')
 b.cmd(0,'buy',{n:12});b.cmd(0,'buy',{n:13})
 assert.deepEqual(b.h(0).items,[12]);assert.deepEqual(b.h(0).bag,[12,13])
 assert.ok(b.bad(1,{type:'equip',hero:'h0',n:13}))
 b.cmd(0,'equip',{n:12});b.cmd(0,'equip',{n:13})
 assert.deepEqual(b.h(0).items,[13])
 b.cmd(0,'sell',{n:13});assert.equal(b.h(0).gold,15)
 assert.deepEqual(b.h(0).bag,[12]);assert.deepEqual(b.h(0).items,[])
})
test('personal progress is private, retirement replaces the correct seat and preserves a lineage',()=>{
 const b=table();b.h(0).quest=2;b.h(0).gold=200;b.h(0).items=[3];b.h(0).bag=[3]
 for(const q of Array.from({length:24},(_,i)=>i))assert.ok(personal({...b.h(0),quest:q}).text)
 b.send('retreat');b.send('town')
 assert.ok(b.r.views[1].table.units[0].progress.done)
 assert.equal(b.r.views[2].table.units[0].progress,undefined)
 assert.ok(b.bad(1,{type:'ready',hero:'h0'}))
 b.cmd(0,'retire')
 assert.equal(b.s.phase,'recruit');assert.equal(b.s.prosperity,1)
 assert.ok(b.bad(3,{type:'class',key:'BR'}))
 b.cmd(0,'class',{key:'BR'})
 assert.equal(b.s.phase,'town');assert.deepEqual(b.h(0).bag,[]);assert.equal(b.h(0).gold,30)
 assert.equal(b.s.legacy.h0,1);assert.equal(b.h(1).retiredFriends,1)
})

test('ruinous rift is a ten-round escort, with no victory on an empty opening board',()=>{
 const b=table([1,2,3],undefined,27),s=b.s
 const npc=s.units.find(u=>u.npc)
 assert.equal(npc.hp,6)
 assert.equal(npc.init,99)
 assert.equal(achieved(s),false)
 for(let i=1;i<=4;i++){s.turn=i;finalEffects(s)}
 assert.deepEqual(s.units.filter(u=>u.enemy).map(u=>[u.kind,u.elite]),[
  ['night-demon',false],['wind-demon',true],['frost-demon',false],['sun-demon',true],['earth-demon',false],['flame-demon',true]
 ])
 s.turn=9;assert.ok(!achieved(s))
 s.turn=10;assert.ok(achieved(s))
 exhaust(s,npc);assert.equal(checkSpecial(s),'failed');assert.ok(!achieved(s))
})

import {startHalf,execute,abilityChoices} from './abilities.js'
test('all 156 printed halves enter and complete via legal choices or skip',()=>{
 let halves=0
 for(const {code} of classes.slice(0,6)){
  const b=table([1,2],[code,code==='BR'?'SW':'BR'])
  for(const card of handFor(code))for(const n of [0,1]){
   const s=restore(b.s)
   s.heroes=s.units.filter(u=>u.code)
   const [h,ally]=s.heroes
   s.phase='turn';s.current=h.id
   h.pos='0,3';ally.pos='1,3';h.infuse=[];h.moved=0;h.dealt=0
   h.plan=[card];h.hand=h.hand.filter(k=>k!==card)
   const consume=cards[card].halves[n].consume
   s.elements.fill(2)
   startHalf(s,h,{card,n,key:'skill',element:consume==null?undefined:Math.max(0,consume)})
   let moves=0
   while(s.action){
    assert.ok(moves++<24,card+' '+n)
    const choices=abilityChoices(s,h)
    execute(s,h,choices.length?0:-1)
   }
   assert.deepEqual(h.played,[[card,n]])
   assert.equal([...h.discard,...h.lost,...h.active.map(v=>v.card)].filter(k=>k===card).length,1)
   halves++
  }
 }
 assert.equal(halves,156)
})
test('a lethal hit prevents retaliation, while negating damage keeps it',()=>{
 for(const take of [true,false]){
  const b=table();fixed(b);pair(b)
  const h=b.h(0),m=b.s.units.find(u=>u.enemy&&!u.elite)
  h.pos='0,2';h.round.retaliate=2;h.hp=1;b.s.monsterDeck.draw=[0]
  strike(b.s,m,h,{n:2})
  assert.equal(m.hp,m.max)
  b.cmd(0,'damage',take?{key:'take'}:{ids:[h.hand[0]]})
  assert.equal(b.s.units.find(u=>u.id===m.id).hp,m.max-(take?0:2))
 }
})

test('only the currently seated host may manage the expedition, including after a transfer',()=>{
 const seats=[2,4]
 let s=run(driver,{op:'setup',seats,hostSeat:4}).state
 const act=(hostSeat,seat,action)=>run(driver,{op:'act',seats,state:s,seat,hostSeat,action})
 const allowed=(hostSeat,seat,action)=>{
  const result=act(hostSeat,seat,action)
  assert.ok(!result.error,JSON.stringify(result.error))
  s=result.state
 }
 const hostOnly=(host,action)=>{
  for(const seat of seats){
   if(seat!==host)assert.equal(act(host,seat,action).error?.code,'HOST_ONLY')
   for(const absent of [undefined,null,0,-1,'2',99])
    assert.equal(act(absent,seat,action).error?.code,'HOST_ONLY')
   assert.equal(act(host,seat,{...action,hostSeat:seat}).error?.code,'INVALID')
  }
  allowed(host,host,action)
 }
 hostOnly(4,{type:'size',n:2})
 allowed(4,2,{type:'class',key:'BR'})
 allowed(4,4,{type:'class',key:'SW'})
 hostOnly(4,{type:'choose',n:1,element:1})
 hostOnly(2,{type:'choose',n:1,element:0})
 for(const i of [0,1])allowed(null,seats[i],{type:'ready',hero:'h'+i,n:s.units[i].questOptions[0]})
 hostOnly(4,{type:'retreat'})
 hostOnly(2,{type:'town'})
 for(const i of [0,1])allowed(2,seats[i],{type:'ready',hero:'h'+i})
 hostOnly(2,{type:'retreat'})
 hostOnly(4,{type:'finish'})
 assert.equal(s.phase,'over')
})
