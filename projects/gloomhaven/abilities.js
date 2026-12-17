import {basic,cards,elements,conditions} from './cards.js'
import {near,paths,sight,steps,directions,key,at,distance} from './board.js'
import {get,active,consume,has,spend,nonempty,heal,strike,force,land,condition,adjacent,loot,hurt,openDoor,log} from './combat.js'
import {shop} from './catalog.js'
import {ensure} from './runtime.js'
export const check=(yes,message='当前操作不可用')=>ensure(yes,'ILLEGAL',message)
export function take(a,item){check(a.includes(item),'所选牌已不可用');a.splice(a.indexOf(item),1)}
export const currentHalf=t=>t.basic?basic[t.side]:cards[t.card].halves[t.side]
const moveLimit=(s,u,n)=>n-(s.id===88&&!u.enemy?1+(u.claw?2:0):0)
const stepOf=t=>currentHalf(t).steps[t.index]
export function doneHalf(s,h){
 const t=s.action,half=currentHalf(t)
 if(!h.active.some(a=>a.card===t.card)){
  if(t.used&&half.steps.some(v=>v.type==='bonus'))h.active.push({card:t.card,key:'round',lost:!!half.lost})
  else (t.used&&half.lost?h.lost:h.discard).push(t.card)
 }
 h.played.push([t.card,t.side])
 s.action=null
}
function advance(s,h){
 const t=s.action
 t.index++;t.hits=[];t.items=[];t.travel=0;t.actor=null;t.anchor=null
 if(!stepOf(t))doneHalf(s,h)
}
function mark(s,h){
 const t=s.action,f=currentHalf(t)
 if(t.used)return
 t.used=true
 h.xp+=(f.xp||0)+(t.up?f.extra||0:0)
 if(f.element!=null)h.infuse.push(f.element)
 if(t.up?.after)h.round[t.up.after]=(h.round[t.up.after]||0)+2
}
export function startHalf(s,h,a){
 check(h.plan.includes(a.card)&&[0,1].includes(a.n)&&!s.action&&!h.rest)
 check(!h.played.some(([c,n])=>c===a.card||n===a.n))
 s.action={card:a.card,side:a.n,basic:a.key==='basic',index:0,travel:0,hits:[],passed:[],items:[],start:h.pos}
 if(a.key==='skip'||h.status.stun)return doneHalf(s,h)
 check(a.key==='basic'||a.key==='skill')
 const f=currentHalf(s.action)
 if(a.element!=null){
  check(!s.banElements&&s.elements[a.element]>0&&(a.element===f.consume||f.consume===-1),'该元素不可消耗')
  s.elements[a.element]=0;s.action.up=f.upgrade
 }
}
function shapes(s,u,v){
 const from=s.cells[u.pos],out=[]
 const off=(cell,i)=>{const [q,r]=directions[i%6];return s.cells[key(cell.q+q,cell.r+r)]}
 const add=cells=>out.push(cells.filter(c=>c?.open&&c.t!=='d').map(c=>c.k))
 if(['arc','opposite','line','flame'].includes(v.shape)){
  for(let i=0;i<6;i++){
   const a=off(from,i),b=off(from,i+1)
   if(v.shape==='arc')add([a,b,...(v.targets===3?[off(from,i+2)]:[])])
   if(v.shape==='opposite')add([a,off(from,i+3)])
   if(v.shape==='line')add([a,a&&off(a,i)])
   if(v.shape==='flame')add([a,b,a&&off(a,i+1)])
  }
 }else{
  const ds=steps(s,u.pos,v.range)
  for(const k of Object.keys(ds)){
   const c=s.cells[k]
   if(!sight(s,u.pos,k))continue
   if(v.shape==='burst')add([c,...near(s,k)])
   else for(let i=0;i<6;i++)add([c,off(c,i),off(c,i+1)])
  }
 }
 return out
}
function rockSafe(s,c){
 const all=Object.values(s.cells).filter(x=>x.open&&x.t!=='o'&&x!==c)
 const visit=new Set(all.length?[all[0].k]:[])
 for(const k of visit)for(const n of near(s,k))if(n!==c&&n.t!=='o')visit.add(n.k)
 return all.length===visit.size
}
export function abilityChoices(s,h){
 const t=s.action,v=stepOf(t),up=t.up||{},u=t.actor?get(s,t.actor):h
 const n=(typeof v.n==='string'?h[v.n]:v.n),plus=up.plus||0
 const choices=[], add=(label,k='',extra={})=>choices.push({label,k,...extra})
 const use=id=>t.items.includes(id)
 const item=id=>{if(has(h,id))add('使用'+shop[id-1].name,'',{item:id})}
 const ds=steps(s,u.pos)
 const inRange=(p,r)=>ds[p]<=r&&sight(s,u.pos,p)
 const targets=(friendly,r,include=true)=>s.units.filter(w=>!w.dead&&(include||w!==u)&&!t.hits.includes(w.id)&&
  (w.enemy===u.enemy)===friendly&&(friendly||!w.status.invisible)&&inRange(w.pos,r))
 const primary=v.type
 const type=t.actor?(primary==='controlAttack'||(primary==='grant'&&!v.move)?'attack':'move'):primary
 if(!u.dead&&!u.status.stun)switch(type){
  case 'move':{
   if(u.status.immobilize)break
   const jump=v.jump||use(2),limit=moveLimit(s,u,n)+(use(1)?2:0)-t.travel
   if(!t.actor){item(1);if(!jump)item(2)}
   for(const p of paths(s,u,limit,{jump,doors:!!u.code})){
    if(!p.cost||v.adjacent&&!s.cells[h.pos].edges.includes(p.k))continue
    if(jump&&s.cells[p.k].t==='f'&&p.cost+1>limit)continue
    add('移动 '+p.cost,p.k,{path:p.path,cost:p.cost+(jump&&s.cells[p.k].t==='f'?1:0),jump})
   }
   // A loop may return to its origin via a neighbouring enemy.
   if(v.loop&&limit>=2)for(const w of adjacent(s,u).filter(w=>w.enemy))add('折返并混乱',w.pos,{path:[w.pos,u.pos],cost:2,jump})
   break
  }
  case 'attack':{
   if(u.status.disarm)break
   const range=(t.actor?u.range||0:v.range)+(t.wind?2:0)
   if(!t.actor&&!t.hits.length){
    item(6);item(14)
    if(range){item(9);if(active(h,'wind')&&s.elements[2]&&!t.wind)add('耗风 · 射程 +2','',{wind:true})}
    else {item(10);item(11)}
   }
   const shapesList=v.shape?shapes(s,u,{...v,range}):null
   const victims=s.units.filter(w=>w!==u&&!w.dead&&w.enemy===(primary==='controlAttack'?true:!u.enemy)&&!w.status.invisible&&!t.hits.includes(w.id))
   for(const w of victims){
    const bonus=range&&(t.ammo||active(u,'ammo'))?1:0
    if(v.passed){if(!t.passed.includes(w.id))continue}
    else if(v.shape){
     if(!sight(s,u.pos,w.pos))continue
     if(!shapesList.some(shape=>[...t.hits,w.id].every(id=>shape.includes(get(s,id).pos)))&&!(bonus&&inRange(w.pos,range)))continue
    }else if(!inRange(w.pos,v.wide&&up.wide?2:range||1))continue
    add('攻击 '+w.name,w.pos,{id:w.id,range,count:(v.targets||1)+bonus})
   }
   break
  }
  case 'heal':for(const w of targets(true,v.range,v.targets!==6))add('治疗 '+w.name,w.pos,{id:w.id});break
  case 'condition':for(const w of targets(!v.range,v.range))add(conditions[v.condition],w.pos,{id:w.id});break
  case 'control':case 'controlAttack':case 'push':case 'pull':
   for(const w of targets(false,v.range||1))add('选择 '+w.name,w.pos,{id:w.id})
   break
  case 'grant':case 'restore':
   for(const w of targets(true,v.range,false))if(!w.npc&&(v.type==='grant'||w.discard?.length))add(w.name,w.pos,{id:w.id})
   break
  case 'summon':case 'rock':case 'trap':case 'break':case 'disarmTrap':
   for(const c of near(s,h.pos)){
    if(type==='break'?c.t!=='o':type==='disarmTrap'?c.t!=='t':nonempty(s,c))continue
    if(['crystal','altar'].includes(c.obj)&&[27,88,90].includes(s.id))continue
    if(type==='rock'&&!rockSafe(s,c))continue
    add('选择位置',c.k)
   }
   break
  default:add('执行效果')
 }
 return choices
}
export function execute(s,h,i){
 const t=s.action,f=currentHalf(t),v=stepOf(t)
 if(i===-1){advance(s,h);return}
 const c=abilityChoices(s,h)[i];check(c)
 if(c.item){spend(h,c.item);t.items.push(c.item);return}
 if(c.wind){s.elements[2]=0;consume(h,'wind');t.wind=true;return}
 const u=t.actor?get(s,t.actor):h,w=get(s,c.id),cell=s.cells[c.k],up=t.up||{}
 const n=typeof v.n==='string'?h[v.n]:v.n
 mark(s,h)
 if(c.path){
  for(const k of c.path){
   const tile=s.cells[k],who=at(s,k)
   if(who&&who.enemy!==u.enemy){t.passed.push(who.id);if(v.pin)condition(s,who,'immobilize')}
   if(tile.t==='d')openDoor(s,tile,u)
   if(v.collect)loot(s,u,tile,true)
   if(u.code)u.moved++
   if(c.jump&&k!==c.path.at(-1))continue
   land(s,u,tile)
   if(u.dead||u.status.stun||u.status.immobilize)break
  }
  t.travel+=c.cost
  if(t.travel<moveLimit(s,u,n)+(t.items.includes(1)?2:0)&&!u.status.immobilize)return
  if(v.loop&&u.pos===t.start)for(const id of t.passed)condition(s,get(s,id),'muddle')
 }else if(v.type==='attack'||t.actor){
  if(c.range&&!t.hits.length&&consume(u,'ammo'))t.ammo=true
  const effects={...v,...up,n,range:c.range,plus:(up.plus||0)+Number(t.items.includes(14)),adv:t.items.includes(6),ignore:t.items.includes(9)}
  if(t.items.includes(10))effects.extraCondition='stun'
  if(t.items.includes(11)&&!t.hits.length)conditionAfter(effects,'poison')
  if(v.ray){
   const ds=steps(s,u.pos),back=steps(s,w.pos)
   for(const other of s.units)if(other!==w&&!other.dead&&other.enemy&&ds[other.pos]+back[other.pos]===ds[w.pos]&&sight(s,u.pos,other.pos))strike(s,u,other,effects)
  }
  strike(s,u,w,effects)
  t.hits.push(w.id)
  if(v.shape==='burst')for(const a of adjacent(s,w))if(!a.enemy)condition(s,a,'muddle')
  if(t.hits.length<c.count)return
 }else switch(v.type){
  case 'heal':
   if(!t.hits.length)t.potion=consume(h,'potions')
   heal(s,w,n+(t.potion?2:0));t.hits.push(w.id);if(t.hits.length<v.targets)return
   break
  case 'loot':for(const k of Object.keys(steps(s,h.pos,n)))loot(s,h,s.cells[k],true);break
  case 'condition':condition(s,w,v.condition);break
  case 'push':case 'pull':
   if(v.all)for(const e of adjacent(s,h).filter(e=>e.enemy))force(s,h,e,n)
   else force(s,h,w,v.type==='push'?n:-n)
   break
  case 'control':case 'grant':case 'controlAttack':t.actor=w.id;return
  case 'restore':{
   const list=w.discard.splice(-Math.min(w.discard.length,n+(up.plus||0)));w.hand.push(...list);break
  }
  case 'revive':h.hand.push(...h.lost);h.lost=[];break
  case 'rock':cell.t='o';break
  case 'break':case 'disarmTrap':cell.t='.';if(v.type==='disarmTrap')h.stats.trap=true;break
  case 'trap':cell.t='t';cell.trap={n,condition:v.condition,owner:h.id};break
  case 'quake':for(const z of (v.all?s.units:adjacent(s,h)))if(z!==h&&(!v.allies||!z.enemy)&&!z.dead)hurt(s,z,n+(v.boost?up.plus||0:0),h);break
  case 'bonus':{
   const allies=v.area==='all'?s.units.filter(x=>x!==h&&!x.dead&&!x.enemy):[h,...(v.area?adjacent(s,h).filter(w=>!w.enemy):[])]
   for(const z of allies)z.round[v.key]=(z.round[v.key]||0)+n+(up.plus||0)
   break
  }
  case 'persist':
   if(n===-1){
    const a=h.active.find(a=>a.left===-1)
    if(a){h.active.splice(h.active.indexOf(a),1);h.discard.push(a.card)}
   }
   h.active.push({card:t.card,key:v.key,left:n,double:!!up.double,lost:!!f.lost})
   break
  case 'summon':{
   const id='a'+s.uid++
   h.active.push({card:t.card,key:id,lost:true})
   s.units.push({id,name:v.name,owner:h.id,enemy:false,hp:n,max:n,atk:v.atk,range:v.range,speed:v.speed,onHit:v.condition?[v.condition]:[],status:{},round:{},pos:c.k})
   break
  }
 }
 log(s,h.name+' · '+cards[t.card].name)
 advance(s,h)
}
function conditionAfter(effects,c){if(!effects.condition)effects.condition=c;else effects.extraCondition=c}
