import { randomInt } from 'node:crypto'
import { z } from 'zod'
import { ensure } from './runtime.js'
import { card, deck, bullion, points, isRoad, tools, shortName, setupFor, game, rewards,
  coord, goals, hidden, size, initialBoard, reach, legal, toolOptions, goalContacts, orient } from './cards.js'
import { bot } from './bot.js'

const seatId=z.int().min(1).max(12)
const pos=z.int().min(0).max(size-1)
const index=z.int().min(0).max(5)
const tool=z.enum(Object.keys(tools))
const action=z.discriminatedUnion('type',[
  z.strictObject({type:z.literal('place'),index,pos,rotation:z.union([z.literal(0),z.literal(180)])}),
  z.strictObject({type:z.literal('tool'),index,target:seatId,tool}),
  z.strictObject({type:z.literal('map'),index,pos}),
  z.strictObject({type:z.literal('fall'),index,pos}),
  z.strictObject({type:z.literal('discard'),index}),
  z.strictObject({type:z.literal('take'),index:z.int().min(0).max(8)}),
])
const role=z.enum(['good','bad'])
const amount=z.int().min(0).max(100)
const board=z.array(z.int().min(-22).max(hidden)).length(size)
const gold=z.array(z.int().min(34).max(36)).max(28)
const secret=z.strictObject({pos,id:z.int().min(2).max(4)})
const member=z.strictObject({
  seat:seatId, count:amount, broken:z.array(tool).max(3), role:role.nullable(),
  gold:gold.nullable(), credit:amount.nullable(), score:amount.nullable(),
})
const view=z.strictObject({
  phase:z.enum(['play','pick','done']), round:z.int().min(1).max(3), turn:seatId.nullable(),
  board, players:z.array(member).min(3).max(10), draw:amount, discarded:amount, pool:amount,
  hand:z.array(z.int().min(7).max(33)).max(6), known:z.array(secret).max(3), choices:gold,
  lastMap:z.strictObject({pos,id:z.int().min(2).max(4),round:amount,step:amount}).nullable(),
  logs:z.array(z.strictObject({seat:seatId,text:z.string().max(100),pos:pos.nullable(),kind:z.string().max(16)})).max(24),
  history:z.array(z.strictObject({round:amount,roles:z.array(role),spare:role,won:role.nullable(),
    last:seatId,board})).max(3),
})
function shuffle(values) {
  const a=[...values]
  for(let i=a.length-1;i>0;i--) {
    const j=randomInt(i+1)
    ;[a[i],a[j]]=[a[j],a[i]]
  }
  return a
}
const next=(s,seat,offset=1)=>s.seats[(s.seats.indexOf(seat)+offset+s.seats.length)%s.seats.length]
const score=p=>points(p.gold)+p.credit
const log=(s,seat,kind,text,pos=null)=>{
  s.logs.unshift({seat,kind,text,pos})
  s.logs.length=Math.min(24,s.logs.length)
}
function deal(s,first) {
  const cfg=setupFor(s.seats.length)
  const roles=shuffle([...Array(cfg.good_pool).fill('good'),...Array(cfg.bad_pool).fill('bad')])
  Object.assign(s,{round:s.round+1,phase:'play',turn:first,deck:shuffle(deck),board:initialBoard(),
    goals:shuffle([2,3,4]),spare:roles.pop(),discards:[],pool:[],logs:[],step:0})
  for(const seat of s.seats) {
    const p=s.people[seat]??={gold:[],credit:0,lastMap:null}
    Object.assign(p,{hand:s.deck.splice(-cfg.starting_hand),broken:[],known:{},role:roles.pop()})
  }
  log(s,first,'start','率先行动')
}
function setup({seats}) {
  if(!setupFor(seats.length) || seats.some((v,i)=>!Number.isInteger(v)||v<1||v>12||(i && v<=seats[i-1])))
    throw Error('需要 3 至 10 个有效席位')
  const s={seats,people:{},gold:shuffle(bullion),round:0,history:[]}
  deal(s,seats[randomInt(seats.length)])
  return s
}
export function reveal(s,trigger) {
  const revealed=[]
  // An old disconnected spur can reach one or two goals after a gap is filled.
  // Resolve the entire contact set, even if the first contact is gold.
  while(true) {
    const live=reach(s.board)
    const contacts=[]
    for(const [i,p] of goals.entries()) {
      if(s.board[p]!==hidden) continue
      const hit=goalContacts(s.board,live,p,trigger)[0]
      if(hit) contacts.push([p,s.goals[i],hit[1]])
    }
    if(!contacts.length) break
    for(const [p,id,edge] of contacts) {
      s.board[p]=orient(s.board,p,id,edge)
      revealed.push(p)
    }
  }
  return revealed
}

// Bounded knapsack over the actual remaining cards. Pay in the fewest cards,
// with a virtual credit only for a remainder that cannot be made exactly.
export function pay(s,seat,value) {
  const best=Array(value+1).fill(null)
  best[0]=[]
  for(const [i,id] of s.gold.entries()){
    const worth=card(id).meta.nuggets
    for(let n=value;n>=worth;n--){
      const prev=best[n-worth]
      if(prev && (!best[n] || prev.length+1<best[n].length)) best[n]=[i,...prev]
    }
  }
  let total=value
  while(!best[total]) total--
  const player=s.people[seat]
  for(const i of best[total]) player.gold.push(s.gold.splice(i,1)[0])
  player.credit+=value-total
}
function finishRound(s) {
  if(s.round===game.rounds) {
    s.phase='done'
    s.turn=null
    return {scores:s.seats.map(id=>score(s.people[id]))}
  }
  deal(s,next(s,s.history.at(-1).last))
  return {}
}
function picker(s,from,inclusive=false) {
  let id=inclusive?from:next(s,from,-1)
  while(s.people[id].role!=='good') id=next(s,id,-1)
  return id
}
export function settle(s,last,found) {
  const bad=s.seats.filter(id=>s.people[id].role==='bad')
  s.history.push({round:s.round,roles:s.seats.map(id=>s.people[id].role),spare:s.spare,
    won:found?'good':bad.length?'bad':null,last,board:[...s.board]})
  if(found){
    s.pool=s.gold.splice(-setupFor(s.seats.length).good_win_gold_cards)
    s.phase='pick'
    s.turn=picker(s,last,true)
    if(s.pool.length) return {}
  } else {
    for(const seat of bad) pay(s,seat,rewards[bad.length])
  }
  return finishRound(s)
}

function reduce(s,{seat,action:a}) {
  ensure(s.phase!=='done','ENDED','对局已结束')
  ensure(s.turn===seat,'OUT_OF_TURN','请等待自己的回合')
  const p=s.people[seat]
  if(s.phase==='pick') {
    ensure(a.type==='take' && a.index<s.pool.length,'INVALID_CARD','请选择一张金矿卡')
    p.gold.push(s.pool.splice(a.index,1)[0])
    log(s,seat,'take','选取了一张金矿卡')
    if(!s.pool.length) return finishRound(s)
    s.turn=picker(s,seat)
    return {}
  }
  const id=p.hand[a.index], meta=card(id)?.meta
  ensure(meta && a.type!=='take','INVALID_CARD','手牌已变化，请重新选择')
  let won=false
  const invalid=msg=>ensure(false,'INVALID_TARGET',msg)
  const step=s.step+1
  switch(a.type) {
    case 'place': {
      ensure(!p.broken.length,'BROKEN_TOOL','请先修好全部工具')
      const tile=a.rotation===180?-id:id
      if(!legal(s.board,a.pos,tile)) invalid('坑道必须四边匹配并且连通起点')
      s.board[a.pos]=tile
      const opened=reveal(s,a.pos)
      const extra=opened.map(i=>coord(i)+(s.board[i]===2?' 金矿':' 石头'))
      won=opened.some(i=>s.board[i]===2)
      log(s,seat,'place','在 '+coord(a.pos)+' 铺设'+shortName(id)+(extra.length?'，揭开 '+extra.join('、'):''),a.pos)
      break
    }
    case 'map':
      if(meta.action!=='peek_goal'||s.board[a.pos]!==hidden) invalid('只能查看暗置的终点')
      p.known[a.pos]=s.goals[goals.indexOf(a.pos)]
      p.lastMap={round:s.round,step,pos:a.pos,id:p.known[a.pos]}
      log(s,seat,'map','查看了终点 '+coord(a.pos),a.pos)
      s.discards.push(id)
      break
    case 'fall':
      if(meta.action!=='destroy_path'||!isRoad(s.board[a.pos])) invalid('落石只能移除普通坑道')
      s.discards.push(id,Math.abs(s.board[a.pos]))
      s.board[a.pos]=0
      log(s,seat,'fall','用落石移除了 '+coord(a.pos),a.pos)
      break
    case 'tool': {
      const t=s.people[a.target]
      if(!t || !toolOptions(id,t.broken).includes(a.tool)) invalid('工具或目标不符合牌面')
      const repair=meta.action==='fix_tool'
      if(repair){
        t.broken.splice(t.broken.indexOf(a.tool),1)
        s.discards.push(id,{lantern:24,pickaxe:26,cart:28}[a.tool])
      } else t.broken.push(a.tool)
      log(s,seat,repair?'fix':'break',(repair?'修复':'破坏')+'了 '+a.target+' 号的'+tools[a.tool])
      break
    }
    case 'discard':
      s.discards.push(id)
      log(s,seat,'discard','暗弃了一张牌')
      break
    default: invalid('请选择有效动作')
  }
  s.step=step
  p.hand.splice(a.index,1)
  if(won) return settle(s,seat,true)
  if(s.deck.length) p.hand.push(s.deck.pop())
  for(let i=1;i<=s.seats.length;i++) {
    const id=next(s,seat,i)
    if(s.people[id].hand.length) {s.turn=id;return {}}
  }
  return settle(s,seat,false)
}
function project(s,seat) {
  const me=s.people[seat], final=s.phase==='done'
  const players=s.seats.map(id=>{
    const p=s.people[id], visible=final || id===seat
    return {seat:id,count:p.hand.length,broken:p.broken,role:visible||s.phase==='pick'?p.role:null,
      gold:visible?p.gold:null,credit:visible?p.credit:null,score:visible?score(p):null}
  })
  const known=me?Object.entries(me.known).map(([pos,id])=>({pos:Number(pos),id})):[]
  return {players,board:s.board,phase:s.phase,round:s.round,turn:s.turn,draw:s.deck.length,
    discarded:s.discards.length,pool:s.pool.length,hand:me?.hand??[],known,lastMap:me?.lastMap??null,
    choices:s.phase==='pick'&&s.turn===seat?s.pool:[],logs:s.logs,history:s.history}
}
export default {min:game.players_min,max:game.players_max,action,view,setup,project,reduce,bot}
