import {choose} from './bot.js'
import {z} from 'zod'
import {ensure} from './runtime.js'
import {faceUp,deckSizes} from './catalogue.js'
import {packs,commissions} from './collection.js'
import {blank,position,total,invoice,config,validPick,qualify,reserveGift,goldToken,checkReturn} from './model.js'
const obj=z.strictObject
const int=(a,b)=>z.int().min(a).max(b)
const seat=int(1,12), seatOrNull=seat.nullable()
const vector=z.array(int(0,80)).length(5), wallet=z.array(int(0,40)).length(6)
const id=z.string().regex(/^m(?:0[0-7]|1[0-5]|2[0-3])[0-4]$/)
const pack=int(0,2)
const settings=obj({capacity:z.literal(config.capacity),storage:z.literal(config.storage),target:z.literal(config.target)})
const offer=obj({id,pack,color:int(0,4),name:z.string(),points:int(0,5),price:vector,art:z.int()})
const portrait=obj({art:z.int(),name:z.string(),need:vector,points:z.literal(3)})
const player=obj({seat,wallet,discount:vector,score:z.int(),stock:z.array(offer),held:int(0,3),portraits:z.array(portrait)})
const actions={
  collect:{take:wallet,give:wallet},reserve:{id,give:wallet.optional()},draw:{pack,give:wallet.optional()},
  purchase:{id,gold:vector},claim:{art:z.int()}
}
const action=z.discriminatedUnion('type',Object.entries(actions).map(([type,spec])=>obj({type:z.literal(type),...spec})))
const view=obj({
  players:z.array(player).min(2).max(4),turn:seatOrNull,round:z.int(),settings,
  hand:z.array(offer).max(3),bank:wallet,rows:z.array(z.array(offer.nullable()).length(faceUp)).length(3),
  left:z.array(int(0,Math.max(...deckSizes)-faceUp)).length(3),portraits:z.array(portrait).max(5),choice:z.array(z.int()),lastRound:z.boolean(),steps:z.int(),
  events:z.array(obj({seat,round:z.int(),type:z.enum(Object.keys(actions)),name:z.string(),points:z.int(),
    delta:z.array(z.int()).length(6),source:z.string(),next:z.string()})).max(30)
})
function setup({seats}){
  ensure(seats.length>=2&&seats.length<=4&&seats.every((n,i)=>seat.safeParse(n).success&&n>(seats[i-1]??0)),'SEATS','需要 2–4 个不同的有效席位')
  const decks=packs()
  return {
    players:seats.map(seat=>({seat,wallet:blank(),score:0,discount:[0,0,0,0,0],stock:[],hand:[],portraits:[]})),
    turn:seats[0],round:1,steps:0,settings:{...config},rows:decks.map(d=>d.splice(-faceUp)),decks,
    portraits:commissions(seats.length),bank:[...new Array(5).fill([4,5,7][seats.length-2]),5],choice:[],lastRound:false,events:[]
  }
}
function project(s,seat){
  const {turn,round,settings,rows,portraits,bank,choice,lastRound,steps,events}=s
  return {turn,round,settings,rows,portraits,bank,choice,lastRound,steps,events,
    hand:s.players.find(p=>p.seat===seat)?.hand??[],left:s.decks.map(d=>d.length),
    players:s.players.map(({hand,...pub})=>({...pub,held:hand.length}))}
}
function reduce(s,{seat,action:a}){
  const i=s.players.findIndex(p=>p.seat===seat),p=s.players[i]
  ensure(p,'FORBIDDEN','旁观不可操作')
  ensure(s.turn!==null,'FINISHED','本桌已结算')
  ensure(s.turn===seat,'TURN','请等到你的回合')
  const event={type:a.type,seat,round:s.round,points:0,name:'',delta:blank(),source:'',next:''}
  function record(e){
    s.events.unshift(e)
    if(s.events.length>30)s.events.pop()
  }
  function visit(art){
    const index=s.portraits.findIndex(c=>c.art===art)
    ensure(index>=0&&s.choice.includes(art),'REQUIREMENTS','请选择一张符合条件的人物牌')
    const [c]=s.portraits.splice(index,1)
    p.portraits.push(c)
    p.score+=c.points
    s.choice=[]
    record({...event,type:'claim',name:c.name,source:'',next:'',points:c.points,delta:blank()})
  }
  function advance(){
    s.steps++
    if(p.score>=config.target)s.lastRound=true
    const next=(i+1)%s.players.length
    if(next===0){
      if(s.lastRound){
        s.turn=null
        return {scores:s.players.map(player=>player.score)}
      }
      s.round++
    }
    s.turn=s.players[next].seat
    return {}
  }
  if(a.type==='claim'){
    visit(a.art)
    return advance()
  }
  ensure(!s.choice.length,'CHOICE','请先选择来访人物')
  if(a.type==='collect'){
    const why=validPick(s,p,a.take,a.give)
    ensure(!why,'TOKENS',why)
    event.delta=a.take.map((v,j)=>v-a.give[j])
  }
  const hold=a.type==='reserve'||a.type==='draw'
  if(hold){
    ensure(p.hand.length<s.settings.storage,'FULL','预留区已满')
    const take=reserveGift(s)?goldToken():blank(),give=a.give??blank()
    const why=checkReturn(p,take,give)
    ensure(!why,'TOKENS',why)
    event.delta=take.map((n,j)=>n-give[j])
  }
  if(a.type==='draw'){
    ensure(s.decks[a.pack].length,'EMPTY','此牌堆已空')
    p.hand.push(s.decks[a.pack].pop())
    // Deliberately omit all identity fields of a face-down card from the public log.
    event.source='deck-'+a.pack
  }
  if(a.type==='reserve'||a.type==='purchase'){
    const place=position(s,p.hand,a.id)
    ensure(place&&!(hold&&place.stored),'MISSING','找不到可操作的牌')
    const {card,row,index,stored}=place
    if(hold)p.hand.push(card)
    else{
      const q=invoice(p,card,a.gold)
      ensure(q.valid,'PAY','支付不足或抵扣超出费用')
      event.delta=q.payment.map(n=>n?-n:0)
      p.discount[card.color]++
      p.stock.push(card)
      event.points=card.points
    }
    event.source=card.id
    event.name=card.name
    if(stored)row.splice(index,1)
    else{
      const replacement=s.decks[card.pack].pop()??null
      row[index]=replacement
      event.next=replacement?.id??''
    }
  }
  event.delta.forEach((n,j)=>{s.bank[j]-=n;p.wallet[j]+=n})
  ensure(total(p.wallet)<=s.settings.capacity&&[...s.bank,...p.wallet].every(n=>n>=0),'TOKENS','筹码结余不正确')
  p.score+=event.points
  record(event)
  s.choice=s.portraits.filter(c=>qualify(p,c)).map(c=>c.art)
  if(s.choice.length>1)return {}
  if(s.choice.length)visit(s.choice[0])
  return advance()
}
export default {bot:choose,min:2,max:4,setup,reduce,project,action,view}
