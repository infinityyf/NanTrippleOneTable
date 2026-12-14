import { decide } from './bot.js'
import { randomInt } from 'node:crypto'
import { z } from 'zod'
import { ensure } from './runtime.js'
import { colors, types, black, count, matches, effect, noteEffects } from './cards.js'

const seatNo=z.int().min(1).max(12)
const hue=z.enum(colors)
const id=z.int().nonnegative()
const card=z.strictObject({id,color:z.enum([...colors,'x']),kind:z.enum([...types,...black]),slot:id.optional()})
const quantity=z.int().min(0).max(8)
const set=z.strictObject({
  numbers:quantity,zero:quantity,actions:quantity,wild:quantity,four:quantity,
  hand:z.int().min(2).max(20),target:z.int().min(0).max(9999),extended:z.boolean(),
  notes:z.array(z.strictObject({label:z.string().trim().min(1).max(36),effect:z.enum(noteEffects)})).max(3)
})
const simple=type=>z.strictObject({type:z.literal(type)})
const verbs=['draw','pass','signal','catch','accept','challenge','agree','decline','next']
const action=z.discriminatedUnion('type',[
  z.strictObject({type:z.literal('deal'),set}),
  z.strictObject({type:z.literal('play'),id,color:hue.optional(),target:seatNo.optional(),signal:z.boolean().optional()}),
  ...verbs.map(simple)
])
const event=z.strictObject({
  no:id,actor:seatNo,type:z.enum(['deal','play',...verbs]),
  target:seatNo.optional(),amount:id.optional(),color:hue.optional(),card:card.optional(),
  signaled:z.boolean().optional(),success:z.boolean().optional(),affected:seatNo.optional()
})
const phase=z.enum(['setup','turn','drawn','challenge','exchange','round','finished'])
const view=z.strictObject({
  players:z.array(z.strictObject({seat:seatNo,count:id,score:id})),hand:z.array(card),legal:z.array(id),
  top:card.nullable(),color:hue.nullable(),turn:seatNo,direction:z.literal([-1,1]),
  stock:id,discard:id,events:z.array(event).max(30),set:set.nullable(),round:id,phase,
  pending:z.strictObject({from:seatNo,prior:hue}).nullable(),loose:seatNo.nullable(),
  result:z.strictObject({winner:seatNo.nullable(),points:id}).nullable()
})
function shuffle(a) {
  for(let n=a.length;n>1;n--) {
    const i=randomInt(n)
    ;[a[n-1],a[i]]=[a[i],a[n-1]]
  }
  return a
}
function deck(set) {
  const faces=[]
  for(const color of colors) for(const kind of types) {
    const n=kind==='0'?set.zero:kind.length===1?set.numbers:set.actions
    for(let i=0;i<n;i++) faces.push({color,kind})
  }
  for(const kind of ['wild','four']) for(let i=0;i<set[kind];i++) faces.push({color:'x',kind})
  if(set.extended) {
    faces.push({color:'x',kind:'swap'})
    set.notes.forEach((_,i)=>faces.push({color:'x',kind:'note',slot:i+1}))
  }
  return shuffle(shuffle(faces).map((face,id)=>({...face,id})))
}

function setup({seats}) {
  return {seats,hands:Object.fromEntries(seats.map(s=>[s,[]])),deck:[],pile:[],turn:seats[0],direction:1,
    color:null,pending:null,loose:null,drawn:null,events:[],step:0,set:null,round:0,phase:'setup',
    scores:seats.map(()=>0),result:null}
}
function playable(s,c){
  return (s.phase==='turn'||(s.phase==='drawn'&&s.drawn===c.id)) && matches(c,s.pile.at(-1),s.color)
}
function project(s,seat) {
  const {turn,direction,color,events,set,round,phase,loose,result}=s
  const hand=s.hands[seat]??[]
  return {turn,direction,color,events,set,round,phase,loose,result,
    pending:s.pending?{from:s.pending.from,prior:s.pending.prior}:null,
    players:s.seats.map((seat,i)=>({seat,count:s.hands[seat].length,score:s.scores[i]})),
    top:s.pile.at(-1)??null,stock:s.deck.length,discard:s.pile.length,hand,
    legal:turn===seat?hand.filter(c=>playable(s,c)).map(c=>c.id):[]}
}
function next(s,seat) {
  const n=s.seats.length
  return s.seats[(s.seats.indexOf(seat)+s.direction+n)%n]
}
function take(s,seat,n){
  let amount=0
  while(amount<n){
    if(!s.deck.length && s.pile.length>1)s.deck=shuffle(s.pile.splice(0,s.pile.length-1))
    if(!s.deck.length)break
    s.hands[seat].push(s.deck.pop())
    amount++
  }
  if(amount&&s.loose===seat)s.loose=null
  return amount
}
function deal(s,cfg){
  ensure(count(cfg)>cfg.hand*s.seats.length,'SHORT','牌数不足，请调整牌组或起手张数')
  ensure(cfg.numbers+cfg.zero>0,'OPEN','请保留数字牌作为起始牌')
  ensure(cfg.extended||!cfg.notes.length,'MODE','手写牌只适用于扩展模式')
  s.set=cfg
  s.deck=deck(cfg)
  // Reserve a number before dealing so even a small custom pack can start.
  const opening=s.deck.findIndex(c=>c.kind.length===1)
  s.pile=s.deck.splice(opening,1)
  s.color=s.pile[0].color
  s.direction=1
  s.turn=s.seats[s.round%s.seats.length]
  s.round++
  s.phase='turn'
  s.events=[]
  s.pending=s.result=s.loose=s.drawn=null
  for(const p of s.seats)s.hands[p]=[]
  for(let i=0;i<cfg.hand;i++)for(const p of s.seats)s.hands[p].push(s.deck.pop())
}
function finish(s,winner){
  const points=winner===null?0:s.seats.reduce((total,p)=>total+s.hands[p].length,0)
  s.result={winner,points}
  s.pending=s.loose=s.drawn=null
  if(winner!==null)s.scores[s.seats.indexOf(winner)]+=points
  s.phase=Math.max(...s.scores)>=s.set.target?'finished':'round'
  s.turn=s.seats[0]
}
function advance(s,seat){
  s.turn=seat
  s.phase='turn'
  s.drawn=s.pending=null
  const winner=s.seats.find(p=>s.hands[p].length===0)
  if(winner!==undefined)return finish(s,winner)
  if(!s.deck.length&&s.pile.length===1&&!s.seats.some(p=>s.hands[p].some(c=>playable(s,c))))finish(s,null)
}
function play(s,seat,a,e){
  const hand=s.hands[seat],c=hand.find(c=>c.id===a.id)
  ensure(c&&playable(s,c),'BAD_CARD','请按颜色、数字或符号接牌。摸牌后只能出新牌')
  ensure((c.color==='x')===!!a.color,'COLOR','只有黑色牌需要指定颜色')
  ensure(!a.signal||hand.length===2,'SIGNAL','出牌后只剩一张才可报单')
  if(a.target!==undefined){
    ensure(c.kind==='swap'&&hand.length>1&&a.target!==seat&&s.seats.includes(a.target),'TARGET','换手对象无效')
  }
  const prior=s.color,kind=effect(c,s.set)
  hand.splice(hand.indexOf(c),1)
  s.drawn=null
  s.pile.push(c)
  s.color=a.color??c.color
  e.card=c
  if(a.color)e.color=a.color
  if(hand.length===1){
    if(a.signal)e.signaled=true
    else s.loose=seat
  }
  const other=next(s,seat)
  if(kind==='four'){
    // Freeze the check before any report penalty can change this hand.
    s.pending={from:seat,prior,hadColor:hand.some(x=>x.color===prior)}
    s.phase='challenge'
    s.turn=e.target=other
    return
  }
  if(kind==='swap'&&a.target!==undefined){
    s.pending={from:seat,prior}
    s.phase='exchange'
    s.turn=e.target=a.target
    return
  }
  if(kind==='reverse')s.direction*=-1
  if(kind==='two'||kind==='skip'||(kind==='reverse'&&s.seats.length===2)){
    if(kind==='two')e.amount=take(s,other,2)
    e.target=other
    advance(s,next(s,other))
  }else advance(s,next(s,seat))
}

function resolve(s,seat,a,e){
  const {from,hadColor}=s.pending
  e.target=from
  if(s.phase==='challenge'){
    ensure(['accept','challenge'].includes(a.type),'PENDING','请先接受或质疑')
    const challenged=a.type==='challenge',success=challenged&&hadColor
    if(challenged)e.success=success
    e.affected=success?from:seat
    e.amount=take(s,e.affected,success||!challenged?4:6)
    advance(s,success?seat:next(s,seat))
  }else{
    ensure(['agree','decline'].includes(a.type),'PENDING','请先回应换手请求')
    if(a.type==='agree'){
      const other=s.hands[from]
      s.hands[from]=s.hands[seat]
      s.hands[seat]=other
    }
    advance(s,next(s,from))
  }
}
function reduce(s,{seat,action:a}){
  ensure(s.seats.includes(seat)&&s.phase!=='finished','INACTIVE','当前不可操作')
  const e={actor:seat,type:a.type,no:s.step+1}
  if(s.phase==='setup'||s.phase==='round'){
    ensure(s.seats[0]===seat,'DEALER','请由首席发牌')
    ensure(a.type===(s.phase==='setup'?'deal':'next'),'WAIT','请先发牌')
    deal(s,a.set??s.set)
    advance(s,s.turn)
  }else if(a.type==='signal'||a.type==='catch'){
    ensure(s.loose!==null&&((a.type==='signal')===(s.loose===seat)),'SIGNAL','当前没有可处理的漏报')
    e.target=s.loose
    if(a.type==='catch')e.amount=take(s,s.loose,2)
    s.loose=null
  }else{
    ensure(s.turn===seat,'NOT_TURN','请等待你的回合')
    // Only a valid primary action closes a previous player's reporting window.
    s.loose=null
    if(s.pending)resolve(s,seat,a,e)
    else if(a.type==='play')play(s,seat,a,e)
    else if(a.type==='draw'&&s.phase==='turn'){
      e.amount=take(s,seat,1)
      const c=s.hands[seat].at(-1)
      if(e.amount&&playable(s,c)){
        s.phase='drawn'
        s.drawn=c.id
      }else{
        ensure(e.amount||!s.hands[seat].some(x=>playable(s,x)),'EMPTY','牌堆已空，请出一张可接的牌')
        advance(s,next(s,seat))
      }
    }else if(a.type==='pass'&&s.phase==='drawn')advance(s,next(s,seat))
    else ensure(false,'PHASE','当前阶段无法执行此操作')
  }
  s.step++
  s.events.push(e)
  if(s.events.length>30)s.events.shift()
  return s.phase==='finished'?{scores:s.scores}:{}
}
export default {bot:decide,min:2,max:10,action,view,setup,reduce,project}
