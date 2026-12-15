import {randomUUID} from 'node:crypto'
import driver from './rules.js'
import {run,ensure} from './runtime.js'
import {think} from './bots.js'

export function start(r){
 ensure(r.people.length>=driver.min&&r.people.length<=driver.max,'COUNT','需要 3 至 5 人，可以添加电脑')
 const seats=r.people.map(p=>p.seat).sort((a,b)=>a-b)
 const bots=r.people.filter(p=>p.bot).map(p=>p.seat)
 let step=run(driver,{op:'setup',seats,bots})
 if(r.oldest&&step.state.phase==='opening'){
   step=run(driver,{op:'act',seats,state:step.state,seat:step.state.turn,action:{type:'oldest',seat:r.oldest}})
   if(step.error)ensure(false,step.error.code,step.error.message)
 }
 r.game={id:randomUUID(),seats,window:1,step,receipts:new Map()}
 schedule(r)
}
export function isFinal(r){return !!r.game?.step.out.scores}
function apply(r,seat,action){
 const g=r.game
 const result=run(driver,{op:'act',seats:g.seats,state:g.step.state,seat,action})
 if(result.error)ensure(false,result.error.code,result.error.message)
 g.step=result;g.window++;r.rev++;r.time=Date.now()
 if(!['loan','redeem'].includes(action.type))schedule(r)
}
function schedule(r){
 clearTimeout(r.timer)
 if(!r.game||isFinal(r))return
 const g=r.game,seat=g.step.state.turn
 if(!r.people.find(p=>p.seat===seat)?.bot)return
 const projection=g.step.views[g.seats.indexOf(seat)+1]
 const delay=projection.phase==='ledger'?5400:projection.phase==='roll'?1200:780
 r.timer=setTimeout(()=>{
   if(g===r.game&&g.step.state.turn===seat)apply(r,seat,think(projection))
 },delay)
 r.timer.unref()
}
export function command(r,p,input){
 const {commandId:id,window,match,op,action}=input
 const g=r.game
 ensure(g&&match===g.id,'STALE_WINDOW','已切换到其他对局')
 ensure(typeof id==='string'&&/^[0-9a-f-]{32,40}$/i.test(id),'COMMAND','指令编号无效')
 const key=p.seat+'|'+id
 let found=g.receipts.get(key)
 if(found){
   if(op==='act')ensure(found.window===window&&found.action===JSON.stringify(action),'DUPLICATE','指令号已使用')
   return found.receipt
 }
 ensure(op==='act','NO_RECEIPT','还没有收到该操作')
 ensure(!isFinal(r)&&g.window===window,'STALE_WINDOW','局面已改变，请重新选择')
 apply(r,p.seat,action)
 const receipt={commandId:id,window:g.window,finished:isFinal(r)}
 g.receipts.set(key,{window,action:JSON.stringify(action),receipt})
 return receipt
}
export function gameView(r,manifest,me,players,controls){
 const g=r.game
 if(!g)return
 const scores=g.step.out.scores
 return {players:[...players].sort((a,b)=>a.seat-b.seat),me,gameId:manifest.id,version:manifest.version,matchId:g.id,roomId:r.code,
  game:{...manifest,minPlayers:driver.min,maxPlayers:driver.max},window:g.window,
  data:g.step.views[g.seats.indexOf(me.seat)+1],canAct:controls&&!scores,
  status:scores?'finished':'active',results:scores?g.seats.map((seat,i)=>({seat,score:scores[i]})):[]}
}
