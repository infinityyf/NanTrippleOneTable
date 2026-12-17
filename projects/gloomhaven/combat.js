import {randomInt} from 'node:crypto'
import {conditions} from './cards.js'
import {at,steps,near,sight,distance,focusMove} from './board.js'
import {ai,aiText,shop} from './catalog.js'
import monsters from './data/monsters.json' with {type:'json'}
import groups from './data/groups.json' with {type:'json'}

export const shuffle=a=>{
 for(let i=a.length-1;i>0;i--){const j=randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}
 return a
}
export const seq=n=>Array.from({length:n},(_,i)=>i)
export const log=(s,msg)=>{s.log.unshift(msg);s.log.length=Math.min(s.log.length,45)}
export const deck=(armor=false)=>({draw:shuffle([...Array(6).fill(0),...Array(5).fill(1),...Array(armor?7:5).fill(-1),2,-2,'×2','落空']),used:[]})
export const resetDeck=d=>{d.draw=shuffle(d.draw.concat(d.used));d.used=[];d.reshuffle=false}
function draw(d){
 if(!d.draw.length)resetDeck(d)
 const a=d.draw.pop()
 if(a==='×2'||a==='落空')d.reshuffle=true
 if(!['诅咒','祝福'].includes(a))d.used.push(a)
 return a
}
export function modify(d,n,adv,helmet=false){
 const power=a=>typeof a==='number'?n+a:a==='祝福'?2*n:a==='×2'?(helmet?n:2*n):0
 const faces=[draw(d)]
 if(adv)faces.push(draw(d))
 return {faces,value:(adv<0?Math.min:Math.max)(...faces.map(power))}
}
export const get=(s,id)=>s.units.find(u=>u.id===id)
export const owner=(s,u)=>u?.code?u:get(s,u?.owner)
export const mod=(s,u)=>u.enemy?s.monsterDeck:owner(s,u).deck
export const nonempty=(s,c)=>at(s,c.k)||c.t!=='.'||c.coins
export const adjacent=(s,u)=>near(s,u.pos).map(c=>at(s,c.k)).filter(Boolean)
export const has=(u,id)=>u?.items?.includes(id)&&!u.spent.includes(id)
export function spend(u,id){u.spent.push(id);u.stats.uses++}
export function condition(s,u,c){
 if(!c||u.dead||u.immune?.includes('%'+c+'%'))return
 if(c==='bless'||c==='curse'){
  if(u.npc)return
  const name=conditions[c],pools=c==='bless'?[s.monsterDeck,...s.heroes.map(h=>h.deck)]:u.enemy?[s.monsterDeck]:s.heroes.map(h=>h.deck)
  if(pools.reduce((n,d)=>n+d.draw.filter(x=>x===name).length,0)<10){
   const d=mod(s,u);d.draw.push(name);shuffle(d.draw)
  }
 }else u.status[c]=['poison','wound'].includes(c)?-1:s.current===u.id?2:1
}
export function heal(s,u,n){
 const before=u.hp
 if(!u.status.poison)u.hp=Math.min(u.max,u.hp+n)
 delete u.status.poison;delete u.status.wound
 log(s,u.name+' 治疗，恢复 '+(u.hp-before))
}
export function expire(u){
 for(const c in u.status)if(u.status[c]>0&&!--u.status[c])delete u.status[c]
}
export function exhaust(s,u,by,amount=0,attack=false){
 if(u.dead)return
 u.dead=true
 log(s,u.name+(u.code?' 力竭':' 倒下'))
 if(u.code){
  if(u.claw){s.cells[u.pos].claw=true;u.claw=false}
  for(const summon of s.units.filter(a=>a.owner===u.id))summon.dead=true
  return
 }
 if(!u.enemy)return
 if(u.king)s.cells[u.pos].claw=true
 else if(!u.summoned){const c=s.cells[u.pos];c.coins=(c.coins||0)+1}
 const h=owner(s,by)
 s.kills++
 if(u.kind?.endsWith('-drake'))s.drakes++
 if(u.boss)s.bossKilled=true
 if(h){
  const m=h.stats;m.kills++;m.elites+=Number(u.elite)
  if(s.kills===1)m.first=true
  if(amount+u.hp>=0&&u.hp<=-4)m.overkill=true
  if(attack&&u.hp+amount===u.max)m.execution=true
  h.hunt[u.kind]=(h.hunt[u.kind]||0)+1
 }
}
export function lose(s,u,n,by,attack=false){
 if(!n||u.dead)return
 u.hp-=n
 if(u.code)u.stats.min=Math.min(u.stats.min,u.hp)
 if(u.hp<1)exhaust(s,u,by,n,attack)
}
export function active(u,key){return u.active?.find(a=>a.key===key)}
export function consume(u,key){
 const a=active(u,key)
 if(!a)return false
 if(a.left>0){
  a.left--
  if(key==='frost'||key==='ammo'||(a.left%2===0&&['potions','sparks','isolate','wind','armor','thorns'].includes(key)))u.xp++
  if(key==='smoke')u.xp+=2
  if(!a.left){u.active.splice(u.active.indexOf(a),1);(a.lost?u.lost:u.discard).push(a.card)}
 }
 return true
}
export function hurt(s,u,amount,by,attack=false){
 if(u.dead||amount<=0)return
 if(!u.code)return lose(s,u,amount,by,attack)
 if(u.round.cancel){delete u.round.cancel;return}
 if(consume(u,'frost'))return
 s.hits.push({id:u.id,amount,from:by?.name||'环境',attack,by:by?.id})
}
export function loot(s,u,c,ability=false){
 if(!u.code)return
 if(s.id===88){
  const ally=at(s,c.k)
  if(c.claw||ability&&ally!==u&&ally?.claw){
   if(ally)ally.claw=false
   delete c.claw;u.claw=true;log(s,u.name+' 获得巨钳')
  }
 }
 if(c.coins){u.coins+=c.coins;log(s,u.name+' 拾取钱币 ×'+c.coins);delete c.coins}
 if(c.t==='c'){
  if(c.obj==='target'&&!ability)return
  c.t='.';u.stats.chests++
  if(s.id===55){
   if(c.obj==='target'){s.thicketWon=true;log(s,u.name+' 取得最后一间房的宝箱')}
   if(c.obj==='cure')for(const k of Object.keys(u.status))if(!['strengthen','invisible'].includes(k))delete u.status[k]
   if(c.obj==='gold5'||c.obj==='gold10')u.gold+=Number(c.obj.slice(4))
   return
  }
  const chest=s.scenario.chests.find(t=>+t.id===+c.obj)
  if(!chest||s.chests.includes(chest.id))return
  s.chests.push(chest.id)
  log(s,u.name+' 开启宝箱 #'+chest.id)
  for(const part of chest.reward.split('|')){
   const [type,v]=part.split(':')
   if(type==='gold')u.gold+=+v
   else if(type==='experience')u.totalXP+=+v
   else if(type==='damage')hurt(s,u,+v)
   else if(type==='condition')v.split('+').forEach(c=>condition(s,u,c))
   else if(type==='scenario')s.unlocked.push(+v)
   else if(type==='randomScenario'){
    const id=shuffle(seq(9).map(i=>i+63).filter(id=>!s.unlocked.includes(id)))[0]
    if(id){s.unlocked.push(id);log(s,'发现支线 #'+id)}
   }else if(type==='battleGoal')u.marks+=+v
   else s.notes.push('宝箱 #'+chest.id+' 的额外奖励待核对')
  }
 }
}
export function land(s,u,c,by){
 u.pos=c.k
 if(u.flying)return
 if(c.t==='t'){
  const a=owner(s,get(s,s.current))
  if(a)a.stats.trap=true
  const trap=c.trap||{n:s.id===2?0:s.trap,condition:s.id===2?'stun':s.id===88?'muddle':c.obj==='poison'?'poison':null}
  c.t='.';delete c.trap
  if(trap.owner&&u.enemy&&trap.n===6)get(s,trap.owner).xp+=2
  log(s,u.name+' 触发陷阱')
  condition(s,u,trap.condition);condition(s,u,trap.extra)
  hurt(s,u,trap.n,get(s,trap.owner)||by)
 }else if(c.t==='h')hurt(s,u,Math.floor(s.trap/2),by)
}
export function force(s,by,v,n,smash=false){
 for(let i=0;i<Math.abs(n)&&!v.dead;i++){
  const ds=steps(s,by.pos)
  const opts=near(s,v.pos).filter(c=>c.t!=='d'&&(!at(s,c.k))&&(c.t!=='o'||smash||v.flying)&&Math.sign(n)*(ds[c.k]-ds[v.pos])>0)
  if(!opts.length)return
  const c=opts[0]
  if(!v.flying&&c.t==='o'){c.t='.';hurt(s,v,2,by);if(by.code)by.xp++}
  land(s,v,c,by)
 }
}
export const shields=u=>(u.shield||0)+(u.round.shield||0)
export function strike(s,u,v,a){
 if(!v||v.dead||u.dead||u.status.stun||u.status.disarm||v.status.invisible)return
 if(u.enemy&&!v.enemy)v=adjacent(s,v).find(w=>!w.enemy&&w.round.taunt&&!w.status.invisible)||v
 const ranged=!!a.range,melee=!ranged,close=s.cells[u.pos].edges.includes(v.pos)
 let base=a.n+(u.round.power||0)+(u.round[ranged?'ranged':'melee']||0)+(a.plus||0)+Number(!!v.status.poison)
 const others=adjacent(s,v).filter(x=>x!==u),friends=others.filter(x=>x.enemy===u.enemy).length
 if(a.flank&&friends){base+=2;u.xp++}
 if(a.team)base+=friends*(a.double?2:1)
 if(a.negative){
  const count=Object.keys(v.status).filter(c=>!['strengthen','invisible'].includes(c)).length
  base+=count*a.negative;if(a.negative===2)u.xp+=count
 }
 if(!others.some(x=>x.enemy===v.enemy)){
  if(a.backstab){base+=2;u.xp++}
  if(consume(u,'isolate'))base+=2
 }
 if(a.reverse)base+=2*shields(v)
 if(melee&&active(u,'mind'))base+=2
 if(melee&&active(u,'feedback'))u.round.shield=(u.round.shield||0)+1
 if(melee&&active(u,'leech'))heal(s,u,2)
 const spark=active(u,'sparks')
 if(spark){base+=spark.double?2:1;consume(u,'sparks')}
 if(u.status.invisible&&consume(u,'smoke'))base*=2
 const adv=Number(!!(u.status.strengthen||u.adv||a.adv))-Number(!!(u.status.muddle||v.hide||a.disadv||(ranged&&close)))
 const {faces,value}=modify(mod(s,u),Math.max(0,base),adv,has(v,7))
 let armor=shields(v)
 const pierce=a.ignore?99:(a.pierce||0)+(u.pierce||0)
 if(value>Math.max(0,armor-pierce)&&has(v,3)){
  armor++;v.armorUses=(v.armorUses||0)+1;if(v.armorUses===2)spend(v,3)
 }
 if(value>Math.max(0,armor-pierce)&&consume(v,'armor'))armor++
 const damage=Math.max(0,value-Math.max(0,armor-pierce))
 s.last={by:u.id,to:v.id,base,damage,faces,adv}
 log(s,u.name+' → '+v.name+' · 攻击 '+base+' ['+faces.join('/')+'] 伤害 '+damage)
 if(u.code){u.dealt+=damage;u.xp+=a.perTarget||0}
 const thorns=melee&&consume(v,'thorns')
 hurt(s,v,damage,u,true)
 if(!v.dead){
  for(const c of [a.condition,a.extraCondition,...(u.onHit||[]),...(melee&&active(u,'claw')?['muddle','poison']:[])])condition(s,v,c)
  if(a.push)force(s,u,v,a.push,a.smash)
  if(!v.dead){
   const dist=steps(s,v.pos)[u.pos]
   let retaliation=dist<=(v.retRange||1)?(v.retaliate||0):0
   if(dist<=(v.round.retRange||1))retaliation+=v.round.retaliate||0
   if(dist===1){
    if(v.round.counter){retaliation+=v.round.counter;v.xp++}
    if(thorns)retaliation+=2
   }
   if(retaliation){
    const pending=v.code&&s.hits.find(hit=>hit.id===v.id&&hit.attack&&hit.by===u.id)
    if(pending)pending.retaliation=retaliation
    else hurt(s,u,retaliation,v)
   }
  }
 }
 if(a.splash)for(const w of adjacent(s,v))hurt(s,w,1,u)
}
export const group=m=>monsters[m].boss?'boss':groups[m][0]==='living-bones'?'bones':groups[m][0]
export function drawAI(s,kind){
 const g=group(kind)
 if(s.revealed[g]!=null)return
 const draw=s.aiDecks[g]??=shuffle(seq(ai[g].length))
 if(!draw.length)draw.push(...shuffle(seq(ai[g].length)))
 s.revealed[g]=draw.pop()
}
export function spawn(s,{k,kind,elite},summoned=false,actNow=true){
 const data=monsters[kind],limit=groups[kind]?.[1]||1
 const free=seq(limit).map(i=>i+1).filter(i=>!s.units.some(u=>u.kind===kind&&!u.dead&&u.number===i))
 if(!free.length||at(s,k))return
 const number=shuffle(free)[0],level=data.levels[s.monsterLevel],stats=data.boss?level:level[elite?'elite':'normal']
 const attr=stats.attributes||[]
 const num=k=>Number(attr.find(v=>v.startsWith('%'+k+'%'))?.split(' ')[1]?.replace(':','')||0)
 const hp=typeof stats.health==='number'?stats.health:parseInt(stats.health)*s.heroes.length
 let attack=stats.attack
 if(typeof attack==='string'){
  const [base,variable]=attack.includes('+')?attack.split('+'):[0,attack]
  attack=Number(base)+(variable==='C'?s.size:0)
  if(variable!=='C')log(s,data.name+' 的可变攻击尚未核定，仅取固定部分')
 }
 const u={id:'m'+s.uid++,name:data.name+number,kind,elite,boss:data.boss,number,summoned,pos:k,enemy:true,dead:false,max:hp,hp,
  speed:stats.move,atk:attack,range:stats.range,targets:num('target')||1,pierce:num('pierce'),shield:num('shield'),retaliate:num('retaliate'),
  retRange:+attr.join(' ').match(/%range% (\d+)/)?.[1]||1,flying:attr.includes('%flying%'),adv:attr.includes('Advantage'),hide:attr.includes('Attackers gain Disadvantage'),
  onHit:Object.keys(conditions).filter(k=>attr.includes('%'+k+'%')),immune:stats.immunities||[],round:{},status:{}}
 if(s.id===88&&kind==='lurker'&&s.cells[k].edges.some(id=>s.cells[id].obj==='crystal')){
  u.king=true;u.name='潜伏者王'
 }
 s.units.push(u)
 if(actNow&&s.phase==='turn'&&!summoned){drawAI(s,kind);u.init=ai[group(kind)][s.revealed[group(kind)]][0];s.queue.push(u.id)}
 return u
}
export function reveal(s,room,from){
 if(s.rooms.includes(room))return
 s.rooms.push(room)
 for(const pair of s.passages||[])if(pair.includes(room))for(const id of pair)reveal(s,id,from)
 const cells=Object.values(s.cells)
 for(const c of cells)if(c.room===room||c.to===room)c.open=true
 const setup=s.spawns.filter(x=>x.room===room)
 if(from)setup.sort((a,b)=>distance(s.cells[from],s.cells[a.k])-distance(s.cells[from],s.cells[b.k]))
 if(s.id===55){
  const d=s.dungeon[room],penalty=d.penalty
  log(s,'第 '+(room+1)+' 间 · '+d.encounter+' / '+d.name)
  if(room===1&&penalty===1){const m=setup.find(x=>!x.elite);if(m)m.elite=true}
  if(room===1&&penalty===2)s.elements.fill(0)
  if(room===1&&penalty===0)for(const h of s.heroes)for(const id of h.items)if(shop[id-1].spent&&has(h,id))h.spent.push(id)
  if(room===2&&penalty===2)s.banElements=true
  if(room===2&&penalty===0)s.haste=true
  if(room>0&&[3,4,5].includes(penalty)||room===2&&penalty===1)log(s,'此房间的额外惩罚尚未自动执行')
 }
 setup.forEach(a=>spawn(s,a))
 for(const c of cells)if(c.open&&c.to!=null&&c.obj==='corridor')reveal(s,c.room===room?c.to:c.room,from)
}
export function openDoor(s,c,u){
 c.t='.'
 for(const room of [c.room,c.to])if(!s.rooms.includes(room)){reveal(s,room,c.k);if(u.code)u.stats.explorer=true}
 log(s,u.name+' 开门 · 已探索 '+s.rooms.length+' 个房间')
}

export function automated(s,u){
 if(u.status.stun)return
 const info=u.enemy?ai[group(u.kind)][s.revealed[group(u.kind)]]:[u.init,0,u.atk?0:null,{}]
 const [,m,a,e={}]=info
 if(u.enemy)log(s,u.name+' · '+aiText(info))
 if(e.special){
  if(u.kind==='bandit-commander'){
   if(e.special===1){
    const to=[4,2,3,5][s.bossDoor++%4]
    const c=Object.values(s.cells).find(c=>c.to===to)
    if(c&&!u.status.immobilize){
     if(!at(s,c.k))u.pos=c.k
     if(c.t==='d')openDoor(s,c,u)
    }
   }else summonEnemy(s,u,'living-bones',s.heroes.length>=3)
  }else log(s,'此首领特殊行动仍需核对')
  return
 }
 if(e.shield)u.round.shield=e.shield
 if(e.retaliate){u.round.retaliate=e.retaliate;u.round.retRange=e.retRange||1}
 const move=m===null||u.status.immobilize?0:Math.max(0,u.speed+m-Number(s.id===88&&!u.enemy)+Number(!!(u.enemy&&s.haste)))
 const attacking=a!==null&&!u.status.disarm
 const range=attacking?Math.max(0,(e.range??u.range+(e.delta||0))+Number(!!(u.enemy&&s.haste))):0
 const count=e.targets||u.targets||1
 const chosen=focusMove(s,u,move,range,e.single?1:count,e.jump)
 for(const k of chosen.path){
  if(e.jump&&k!==chosen.path.at(-1))u.pos=k
  else land(s,u,s.cells[k])
  if(u.dead||u.status.stun)return
 }
 if(attacking){
  const aim=e.single?Array(count).fill(chosen.targets[0]):chosen.targets
  for(const v of aim)if(v)s.strikes.push({attacker:u.id,target:v.id,a:{n:Math.max(0,u.atk+a),range,pierce:e.pierce,condition:e.condition,push:e.push}})
 }
 s.after={id:u.id,e}
}
function summonEnemy(s,u,kind,elite=false){
 const opts=nearestEmpty(s,u)
 if(!opts)return
 const m=spawn(s,{kind,k:opts.k,elite},true)
 if(m&&kind==='ooze')m.hp=Math.min(m.max,u.hp)
}
function nearestEmpty(s,u){
 const ds=s.units.filter(x=>x.enemy!==u.enemy&&!x.dead).map(v=>steps(s,v.pos))
 const cost=c=>Math.min(...ds.map(d=>d[c.k]??999))
 return near(s,u.pos).filter(c=>!nonempty(s,c)).sort((a,b)=>cost(a)-cost(b))[0]
}
export function afterAuto(s){
 const {id,e}=s.after,u=get(s,id);s.after=null
 if(u.dead)return
 if(e.trap){
  const c=nearestEmpty(s,u)
  if(c){c.t='t';c.trap={n:e.trap}}
 }
 if(e.heal){
  const ds=steps(s,u.pos,e.reach||0)
  const target=s.units.filter(v=>!v.dead&&v.enemy===u.enemy&&v.pos in ds&&sight(s,u.pos,v.pos))
   .sort((v,w)=>(w.max-w.hp)-(v.max-v.hp))[0]
  if(target)heal(s,target,e.heal)
 }
 if(e.strengthen)condition(s,u,'strengthen')
 if(e.pushAll)for(const v of adjacent(s,u))if(v.enemy!==u.enemy)force(s,u,v,e.pushAll)
 if(e.aura){
  const ds=steps(s,u.pos,Number(e.aim.split(':')[1])||1)
  let targets=e.aim==='self'?[u]:s.units.filter(v=>!v.dead&&v.pos in ds&&v.enemy===(e.aim.startsWith('allies')?u.enemy:!u.enemy)&&!v.status.invisible)
  if(e.aim==='enemyAdjacent')targets=targets.sort((a,b)=>a.init-b.init).slice(0,1)
  for(const v of targets)for(const c of e.aura)condition(s,v,c)
 }
 if(e.loot)for(const k of Object.keys(steps(s,u.pos,e.loot)))delete s.cells[k].coins
 if(e.generate>=0)s.elements[e.generate]=2
 if(e.woundSelf)hurt(s,u,e.woundSelf)
 if(e.summon&&!u.dead)summonEnemy(s,u,e.summon)
}
