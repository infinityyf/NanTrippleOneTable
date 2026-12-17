import {classes,shop,scenarios,goals} from './catalog.js'
import {personal,recordProgress,retire} from './personal.js'
import {handFor} from './cards.js'
import {thicket} from './thicket.js'
import {layout} from './board.js'
import {deck,seq,shuffle,condition,reveal,log} from './combat.js'
import {check,take} from './abilities.js'
import config from './data/config.json' with {type:'json'}
import {objective,unavailable} from './objective.js'
export {unavailable}
export function achieved(s){
 const foes=s.units.some(u=>u.enemy&&!u.dead)
 const clear=!foes&&s.spawns.every(x=>s.rooms.includes(x.room))
 const treasure=s.heroes.reduce((sum,u)=>sum+u.stats.chests,0)
 if(s.id===27)return s.turn>=10&&s.units.some(u=>u.npc&&!u.dead)
 if(s.id===88)return !!s.delivered
 if(s.id===90)return s.spirits&&!foes
 if(s.id===55)return !!s.thicketWon
 if(s.id===2)return s.bossKilled&&!foes
 if(s.id===3)return s.kills>=5*s.heroes.length
 if([20,21,34,46,47,48,51].includes(s.id))return s.bossKilled
 if(s.id===15)return treasure>0
 if(s.id===7)return treasure>0&&!Object.values(s.cells).some(c=>c.t==='c')
 if(s.id===24)return Object.values(s.cells).every(c=>c.t!=='d')
 if(s.id===43)return s.drakes>=4*s.heroes.length
 if(s.id===59)return clear&&treasure>0
 return clear
}
export function init(seats){
 return {seats,units:[],phase:'recruit',size:Math.max(2,seats.length),id:1,difficulty:0,unlocked:[1],completed:[],chests:[],legacy:{},achievements:[],prosperity:0,donations:0,log:[],notes:[],quests:shuffle(seq(24)),record:[]}
}
export function recruit(s,seat,code){
 const c=classes.slice(0,6).find(x=>x.code===code)
 const slot=seq(s.size).find(i=>s.seats[i%s.seats.length]===seat&&!s.units.some(u=>u.id==='h'+i))
 check(c&&slot!=null&&!s.units.some(u=>u.code===code),'职业不可选')
 const h={id:'h'+slot,seat,code,name:c.name,enemy:false,gold:30,totalXP:0,level:1,marks:0,hunt:{},items:[],bag:[],wins:[],bossWins:[],elites:0,witness:0,fatigue:0,given:0,retiredFriends:0,goalMarks:0,questOptions:s.quests.splice(0,2),max:c.hp[0],hp:c.hp[0],
  handLimit:c.hand,kit:handFor(code).filter(k=>!c.x.includes(+k.slice(2))),status:{},round:{}}
 if(!h.questOptions.length)h.quest=-1
 s.units.push(h)
 if(s.units.length===s.size)s.phase='town'
}
export function town(s,h,a){
 if(a.type==='ready'){
  if(h.quest==null){
   check(h.questOptions.includes(a.n),'请选个人任务')
   h.quest=a.n;s.quests.push(...h.questOptions.filter(k=>k!==a.n));shuffle(s.quests)
   delete h.questOptions
  }
  check(h.ready||!personal(h)?.done,'个人任务已完成，请先退休')
  check(h.kit.length===h.handLimit,'请带满技能牌')
  h.ready=!h.ready
  if(s.heroes.every(x=>x.ready))prepare(s)
  return
 }
 check(!h.ready)
 if(a.type==='retire'){
  check(personal(h)?.done)
  return retire(s,h)
 }
 if(a.type==='kit'){
  check(handFor(h.code).includes(a.card))
  h.kit.includes(a.card)?take(h.kit,a.card):h.kit.push(a.card)
 }else if(a.type==='donate'){
  check(!h.donated&&h.gold>=10);h.donated=true;h.gold-=10;h.given+=10;s.donations+=10
 }else{
  const item=shop.find(i=>i.id===a.n);check(item)
  if(a.type==='sell'){
   take(h.bag,a.n)
   if(h.items.includes(a.n))take(h.items,a.n)
   h.gold+=Math.floor(item.cost/2);return
  }
  if(a.type==='equip'){
   check(h.bag.includes(a.n))
   if(h.items.includes(a.n))return take(h.items,a.n)
  }else{
   check(a.type==='buy'&&!h.bag.includes(a.n)&&h.gold>=item.cost,'金币不足或重复购买')
   check(s.heroes.filter(x=>x.bag.includes(a.n)).length<item.count,'该物品已售罄')
   h.gold-=item.cost;h.bag.push(a.n)
  }
  const slots=h.items.map(i=>shop[i-1].slot).concat(item.slot)
  const fit=slots.filter(x=>x==='One Hand').length+2*slots.filter(x=>x==='Two Hands').length<=2&&
   slots.filter(x=>x===item.slot).length<=({'Small Item':Math.ceil(h.level/2),'One Hand':2}[item.slot]||1)
  if(fit)h.items.push(a.n)
  else check(a.type==='buy','请先卸下相应部位的装备')
 }
}
function prepare(s){
 const n=s.heroes.length
 const level=Math.max(0,Math.min(7,Math.ceil(s.heroes.reduce((x,h)=>x+h.level,0)/n/2)+s.difficulty))
 const row=config.scenario_level_formula.table_normal[level],solo=Number(s.seats.length===1)
 Object.assign(s,{dungeon:[],delivered:false,nightCount:0,spirits:false,endEffects:false,thicketWon:false,banElements:false,haste:false},s.id===55?thicket(n):layout(s.id,n),{level,monsterLevel:Math.min(7,level+solo),trap:row.trap_damage+solo,rate:row.gold_per_coin,bonus:row.bonus_xp,
  phase:'deploy',scenario:scenarios[s.id-1],rooms:[],revealed:{},aiDecks:{},monsterDeck:deck(),queue:[],current:null,action:null,
  turn:0,uid:1,log:[],elements:Array(6).fill(0),hits:[],strikes:[],kills:0,drakes:0,bossDoor:0,bossKilled:false,last:null,after:null,report:null})
 const objectives=shuffle(seq(24))
 for(const h of s.heroes){
  Object.assign(h,{hp:h.max,claw:false,pos:null,dead:false,ready:false,hand:[...h.kit],lost:[],discard:[],active:[],spent:[],armorUses:0,
   deck:deck(h.items.includes(3)),goalOptions:objectives.splice(0,2),goal:null,xp:0,coins:0,plan:null,rest:false,status:{},round:{},played:[],
   stats:{min:h.max,kills:0,elites:0,chests:0,uses:0,allRounds:true}})
 }
 for(const h of s.heroes){
  if(h.donated){condition(s,h,'bless');condition(s,h,'bless');h.donated=false}
  if(s.id===55){h.deck.draw.push(-1,-1,-1);shuffle(h.deck.draw)}
  if(s.id===2)for(let i=0;i<3;i++)condition(s,h,'curse')
  if(s.id===5)condition(s,h,'disarm')
 }
 for(const c of Object.values(s.cells))if(c.t==='c'&&s.chests.includes(+c.obj))c.t='.'
 reveal(s,0)
 if(s.id===27){
  const hp=4+2*level
  s.units.push({id:'hail',npc:true,name:'海尔',pos:'1,3',hp,max:hp,enemy:false,dead:false,init:99,round:{},status:{}})
  s.demons=0
 }
 if(s.id===90)reveal(s,1)
 for(const c of Object.values(s.cells))if(c.t==='s')reveal(s,c.room)
 if(s.id>2)log(s,'部分专属规则尚未全部核对')
 log(s,'进入'+s.scenario.name+' · '+objective(s.id,n))
}
export function goalMet(s,h){
 const m=h.stats,c=h.hand.length+h.discard.length
 return !![m.allRounds,m.min>=Math.ceil(h.max/2),m.overkill,m.execution,m.explorer,h.hp===h.max,h.coins>=5,m.elites>0,
  !h.coins&&!m.chests,h.xp<=7,h.hp<=2,m.trap,m.first,m.kills<=3,m.chests,m.uses>=h.level+2,s.heroes.every(v=>v===h||!v.dead),
  !m.uses,m.kills>=5,!m.long,!m.short,c>=5,h.xp>=13,c<=3][h.goal]
}
export function report(s,win){
 if(s.phase==='report')return
 const fresh=win&&!s.completed.includes(s.id)&&!s.practice
 const awards=fresh?s.scenario.rewards:{}
 if(fresh){
  s.completed.push(s.id)
  for(const k of awards.partyAchievements||[])if(!s.achievements.includes(k))s.achievements.push(k)
  s.unlocked=[...new Set([...s.unlocked,...s.scenario.unlocks.map(Number).filter(id=>id>0&&id<=95)])]
  s.prosperity+=Number(awards.prosperity)||0
 }
 s.phase='report';s.current=null;s.action=null
 s.report={win,fresh,results:s.heroes.map(h=>{
  const gold=h.coins*s.rate+(Number(awards.gold)||0),xp=h.xp+(win?s.bonus:0)
  const marks=win&&goalMet(s,h)?goals[h.goal].marks:0
  h.marks=Math.min(18,h.marks+marks);h.gold+=gold;h.totalXP+=xp
  recordProgress(s,h,win,marks)
  return {name:h.name,goal:h.goal,kills:h.stats.kills,gold,xp,marks}
 })}
 s.record.push({id:s.id,win});s.record=s.record.slice(-50)
}
export function returnTown(s){
 s.units=s.heroes
 for(const h of s.units){
  h.level=config.leveling_and_creation.level_xp_thresholds.filter(x=>h.totalXP>=x.xp).length
  h.max=classes.find(c=>c.code===h.code).hp[h.level-1]
  h.ready=false;h.dead=false;h.hp=h.max;h.pos=null;h.init=null;h.status={};h.round={};h.plan=null
 }
 if(s.completed.includes(s.id))s.practice=true
 s.phase='town';s.cells={};s.log=[];s.revealed={};s.queue=[];s.last=null;s.hits=[]
}
