import {personal} from './personal.js'
import {z} from 'zod'
import {ensure} from './runtime.js'
import {ai,scenarios,shop} from './catalog.js'
import {cards} from './cards.js'
import {at} from './board.js'
import {checkSpecial,reinforcement,finalEffects} from './special.js'
import {abilityChoices,execute,startHalf,currentHalf,check,take} from './abilities.js'
import {init,recruit,town,achieved,report,returnTown,unavailable} from './campaign.js'
import {get,has,spend,expire,exhaust,heal,lose,hurt,group,drawAI,resetDeck,shuffle,loot,automated,afterAuto,strike,log} from './combat.js'

const schema=z.strictObject({
 type:z.enum(['size','class','choose','ready','buy','sell','equip','retire','kit','donate','deploy','plan','long','half','execute','end','rest','continue','short','accept','redraw','damage','item','release','town','finish','retreat']),
 hero:z.string().max(8).optional(),card:z.string().max(8).optional(),n:z.int().min(-1).max(1000).optional(),
 key:z.string().max(32).optional(),ids:z.array(z.string().max(8)).max(2).optional(),element:z.int().min(0).max(5).optional(),practice:z.boolean().optional()
})
// Never rely on object identity across driver invocations. JSON only stores units once.
function attach(s){
 Object.defineProperty(s,'heroes',{configurable:true,get(){return this.units.filter(v=>v.code)}})
 return s
}
const living=s=>s.heroes.filter(u=>!u.dead)
const sortQueue=s=>s.queue.sort((left,right)=>{
 const a=get(s,left),b=get(s,right)
 return a.init-b.init||Number(a.enemy)-Number(b.enemy)||(a.second||0)-(b.second||0)||
 (a.kind||'').localeCompare(b.kind||'')||Number(!!b.elite)-Number(!!a.elite)||(a.number||0)-(b.number||0)||a.id.localeCompare(b.id)
})
function plan(s){
 s.turn++
 s.phase='plan';s.revealed={};s.endEffects=false
 reinforcement(s,true)
 s.units=s.units.filter(u=>u.code||!u.dead)
 for(const h of living(s)){
  h.plan=null;h.rest=false;h.decision=null;h.shortCard=null;h.played=[];h.init=null
  if(!s.units.some(u=>u.enemy&&!u.dead))h.stats.allRounds=false
  if(h.hand.length<2&&h.discard.length<2)exhaust(s,h)
 }
 if(!living(s).length||checkSpecial(s)==='failed')report(s,false)
}
function revealRound(s){
 s.phase='turn'
 for(const u of s.units){
  if(u.dead)continue
  if(u.enemy){drawAI(s,u.kind);const g=group(u.kind);u.init=ai[g][s.revealed[g]][0]}
  else if(u.code){
   u.init=u.rest?99:cards[u.plan[0]].init;u.second=u.rest?99:cards[u.plan[1]].init
   for(const k of u.plan)take(u.hand,k)
  }
 }
 for(const u of s.units)if(u.owner)u.init=get(s,u.owner).init-0.01
 s.queue=s.units.filter(u=>!u.dead&&!u.npc).map(u=>u.id)
 log(s,'第 '+s.turn+' 轮 · 揭示先手')
 next(s)
}
function roundEnd(s){
 for(const u of s.units){
  u.round={}
  if(u.code){
   for(const a of [...u.active])if(a.key==='round'||(a.key.startsWith('a')&&get(s,a.key)?.dead)){
    ;(a.lost?u.lost:u.discard).push(a.card);u.active.splice(u.active.indexOf(a),1)
   }
   if(u.deck.reshuffle)resetDeck(u.deck)
  }
 }
 if(s.monsterDeck.reshuffle)resetDeck(s.monsterDeck)
 for(const [g,i] of Object.entries(s.revealed))if(ai[g][i][3]?.shuffle)delete s.aiDecks[g]
 s.elements=s.elements.map(v=>Math.max(0,v-1))
 if(achieved(s)||!living(s).length)return report(s,achieved(s))
 s.phase='rest'
 for(const u of living(s))u.decision=u.discard.length<2?'continue':null
 if(living(s).every(u=>u.decision))plan(s)
}
function endUnit(s,u){
 if(!u.dead&&u.code){
  loot(s,u,s.cells[u.pos])
  for(const i of u.infuse)s.elements[i]=2
 }
 expire(u)
 s.current=null;s.action=null
}
function next(s){
 // Only resolve automatic effects until another human decision is needed.
 for(let i=0;i<1500&&s.phase==='turn';i++){
  while(s.hits.length&&get(s,s.hits[0].id).dead)s.hits.shift()
  if(checkSpecial(s)==='failed')return report(s,false)
  if(s.hits.length)return
  if(s.strikes.length){
   const x=s.strikes[0],a=get(s,x.attacker),v=get(s,x.target)
   if(!a.dead&&!v.dead&&!x.confirmed&&has(v,4))return
   s.strikes.shift();strike(s,a,v,x.a);continue
  }
  if(s.after){afterAuto(s);continue}
  const u=get(s,s.current)
  if(u){
   if(u.code&&!u.dead){
    if(!u.status.stun||u.rest)return
    if(s.action){
     const f=currentHalf(s.action)
     if(s.action.used&&f.lost){u.lost.push(s.action.card);u.played.push([s.action.card,s.action.side])}
    }
    u.discard.push(...u.plan.filter(k=>!u.played.some(([card])=>card===k)))
   }
   endUnit(s,u);continue
  }
  if(!s.queue.length){
   if(!s.endEffects){s.endEffects=true;finalEffects(s);continue}
   return roundEnd(s)
  }
  sortQueue(s)
  const w=get(s,s.queue.shift())
  if(w.dead)continue
  s.current=w.id
  if(w.status.wound)hurt(s,w,1)
  if(w.code){w.moved=0;w.dealt=0;w.infuse=[]}
  else if(!w.dead)automated(s,w)
 }
}
function rest(u,k,long){
 if(u.discard.length||!long){
  take(u.discard,k);u.lost.push(k);u.hand.push(...u.discard);u.discard=[]
 }
 if(long){
  u.stats.long=true;u.spent=u.spent.filter(i=>!shop[i-1].spent);u.armorUses=0
 }else{u.stats.short=true;u.shortCard=null;u.decision='rest'}
}
function useItem(s,h,a){
 check(has(h,a.n)&&!h.status.stun)
 if(a.n===5)h.status.invisible=2
 else if(a.n===12)heal(s,h,3)
 else if(a.n===13){
  check(a.ids?.length)
  for(const k of a.ids){take(h.discard,k);h.hand.push(k)}
 }else check(false)
 spend(h,a.n)
}
function turn(s,h,a){
 const hit=s.hits[0]
 if(hit){
  check(h.id===hit.id&&a.type==='damage')
  if(a.key==='shield'){
   check(hit.attack&&has(h,8));spend(h,8)
   if(--hit.amount===0)s.hits.shift()
  }else{
   s.hits.shift()
   if(a.key==='take')lose(s,h,hit.amount)
   else{
    check(a.ids?.length>0)
    for(const k of a.ids){take(a.ids.length===1?h.hand:h.discard,k);h.lost.push(k)}
    log(s,h.name+' 丢失卡牌抵消伤害')
   }
  }
  if(hit.retaliation&&s.hits[0]!==hit&&!h.dead){
   const attacker=get(s,hit.by)
   if(attacker&&!attacker.dead)hurt(s,attacker,hit.retaliation,h)
  }
 }else if(s.strikes.length){
  const x=s.strikes[0];check(x.target===h.id&&a.type==='damage')
  if(a.key==='armor'){check(has(h,4));spend(h,4);x.a.disadv=true}
  x.confirmed=true
 }else{
  check(s.current===h.id,'还没轮到你')
  if(a.type==='item')useItem(s,h,a)
  else if(a.type==='release'){
   const ix=h.active.findIndex(v=>v.card===a.card&&v.key!=='round');check(ix>=0)
   const [p]=h.active.splice(ix,1);(p.lost?h.lost:h.discard).push(p.card)
   if(get(s,p.key))get(s,p.key).dead=true
  }else if(h.rest){
   check(a.type==='rest');rest(h,a.card,true);heal(s,h,2);endUnit(s,h)
  }else if(a.type==='half')startHalf(s,h,a)
  else if(a.type==='execute'){check(s.action);execute(s,h,a.n)}
  else if(a.type==='end'){check(!s.action&&h.played.length===2);endUnit(s,h)}
  else check(false)
 }
 next(s)
}
function reduce(state,{seat,hostSeat,action:a}){
 const s=attach(state),h=get(s,a.hero)
 check(s.seats.includes(seat))
 // A transfer need not advance the game window. Only this invocation's host can manage the expedition.
 if(['size','choose','retreat','town','finish'].includes(a.type))
  ensure(Number.isInteger(hostSeat)&&hostSeat>0&&seat===hostSeat,'HOST_ONLY','仅限当前已入座房主')
 if(s.phase==='recruit'){
  if(a.type==='size'){check(!s.units.length&&a.n>=Math.max(2,s.seats.length)&&a.n<=4);s.size=a.n}
  else{check(a.type==='class');recruit(s,seat,a.key)}
 }else if(s.phase==='report'){
  if(a.type==='town')returnTown(s)
  else{
   check(a.type==='finish');s.phase='over'
   return {scores:s.seats.map(()=>s.record.filter(r=>r.win).length)}
  }
 }else if(a.type==='retreat'){
  check(['plan','turn','rest','deploy'].includes(s.phase));report(s,false)
 }else if(a.type==='choose'){
  check(s.phase==='town'&&!s.heroes.some(u=>u.ready))
  check(scenarios[a.n-1]&&!unavailable.includes(a.n)&&[0,1,2,3].includes(a.element))
  check(a.practice||s.unlocked.includes(a.n))
  s.id=a.n;s.practice=!!a.practice||s.completed.includes(a.n)||a.n>5;s.difficulty=a.element-1
 }else{
  check(h?.code&&h.seat===seat&&!h.dead,'不属于当前席位')
  switch(s.phase){
   case 'town':town(s,h,a);break
   case 'deploy':
    check(a.type==='deploy'&&!h.pos&&s.cells[a.key]?.t==='s'&&!at(s,a.key)&&h.goalOptions.includes(a.n))
    h.pos=a.key;h.goal=a.n;delete h.goalOptions
    if(living(s).every(x=>x.pos)){
     for(const c of Object.values(s.cells))if(c.t==='s')c.t='.'
     plan(s)
    }
    break
   case 'plan':
    check(!h.plan,'已提交')
    if(a.type==='long'){check(h.discard.length>=2);h.plan=[];h.rest=true}
    else{
     check(a.type==='plan'&&a.ids?.length===2&&new Set(a.ids).size===2&&a.ids.every(k=>h.hand.includes(k)))
     h.plan=[...a.ids]
    }
    if(!living(s).every(u=>u.plan))return {private:true}
    revealRound(s);break
   case 'turn':turn(s,h,a);break
   case 'rest':
    check(!h.decision)
    if(!h.shortCard){
     if(a.type==='continue')h.decision='continue'
     else {check(a.type==='short'&&h.discard.length>=2);h.shortCard=shuffle([...h.discard])[0]}
    }else{
     check(['accept','redraw'].includes(a.type))
     let k=h.shortCard
     if(a.type==='redraw'){
      check(h.hp>1);h.hp--;h.stats.min=Math.min(h.stats.min,h.hp);k=shuffle(h.discard.filter(c=>c!==k))[0]
     }
     rest(h,k,false)
    }
    if(living(s).every(u=>u.decision))plan(s)
    else if(h.shortCard)return {private:true}
    break
   default:check(false)
  }
 }
 return {}
}
function project(state,seat){
 const s=attach(state)
 const units=s.units.filter(u=>u.code||!u.dead).map(u=>{
  const {id,name,hp,max,kind,pos,code,init,enemy,level,totalXP,gold,items,spent,marks,dead,status,round,elite,boss,number,owner,shield,atk,speed,range,xp,coins,targets,ready}=u
  const common={npc:u.npc,bag:u.bag,claw:u.claw,id,name,hp,max,kind,pos,code,init,enemy,level,totalXP,gold,items,spent,marks,dead,status,round,elite,boss,number,owner,shield,atk,speed,range,xp,coins,targets,ready,seat:u.seat}
  if(!u.code)return common
  common.counts=[u.hand?.length||0,u.discard?.length||0,u.lost?.length||0]
  if(s.phase==='turn')Object.assign(common,{plan:u.plan,played:u.played,rest:u.rest})
  if(seat===u.seat){
   common.progress=personal(u);common.legacy=s.legacy[u.id]||0
   for(const k of ['quest','questOptions','kit','handLimit','hand','discard','lost','goalOptions','goal','active','plan','rest','decision','shortCard','donated'])common[k]=u[k]
  }
  return common
 })
 const hit=s.hits?.[0],defend=!hit&&s.strikes?.[0]?.target
 const actor=get(s,hit?.id||defend||s.current)
 const choices=s.phase==='turn'&&s.action&&!hit&&!defend&&actor?.seat===seat?abilityChoices(s,actor):[]
 const data={units,choices,actor:actor?.id,defend,hit}
 for(const k of ['id','difficulty','practice','size','turn','level','monsterLevel','rate','trap','bonus','log','elements','rooms','revealed','queue','last','action','unlocked','completed','chests','prosperity','donations','report','notes','achievements','kills','spirits'])data[k]=s[k]
 data.cells=Object.values(s.cells||{}).filter(c=>c.open).map(({q,r,k,t,coins,locked,obj,room,tile,rotation,claw})=>({q,r,k,t,coins,locked,obj,room,tile,rotation,claw}))
 return {phase:s.phase,table:JSON.parse(JSON.stringify(data))}
}
export default {min:1,max:4,setup:({seats})=>init(seats),reduce,project,action:schema,
 view:z.strictObject({phase:z.enum(['recruit','town','deploy','plan','turn','rest','report','over']),table:z.object({units:z.array(z.looseObject({id:z.string(),name:z.string()})),cells:z.array(z.looseObject({k:z.string()}))}).catchall(z.unknown())})}
