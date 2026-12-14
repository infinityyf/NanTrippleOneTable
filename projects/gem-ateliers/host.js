// Local host. Only projected views cross the MessageChannel. No access to platform accounts.
import {randomUUID} from 'node:crypto'
import game from './rules.js'
import {run} from './runtime.js'
import {choose} from './bot.js'
export {choose}
const problem=(code,message)=>({error:{code,message}})
export function localTable(manifest,n,computer){
  if(![2,3,4].includes(n))throw Error('非法人数')
  const seats=[[1,3],[1,2,4],[1,2,3,4]][n-2]
  const id=randomUUID(),roomId=randomUUID()
  const people=seats.map((seat,i)=>({seat,name:['旅人','阿尔多','维奥拉','罗伦佐'][i]+(i&&computer?' · 电脑':''),id:'LOCAL-'+randomUUID().slice(0,8),avatar:[0,3,1,2][i]}))
  const guest={id:'LOCAL-'+randomUUID().slice(0,8),name:'观众',avatar:1,seat:null}
  const control=new Map(),receipts=new Map()
  let report=run(game,{op:'setup',seats}),epoch=1
  function snapshot(seat,tab){
    const scores=report.out.scores
    return {
      matchId:id,roomId,gameId:manifest.id,game:{...manifest,minPlayers:2,maxPlayers:4},version:manifest.version,
      me:people.find(x=>x.seat===seat)??guest,players:people,status:scores?'finished':'active',
      canAct:seat!==null&&control.get(seat)===tab&&!scores,window:epoch,
      data:report.views[seats.indexOf(seat)+1],results:scores?seats.map((s,j)=>({seat:s,score:scores[j]})):[]
    }
  }
  function play(seat,action){
    const next=run(game,{op:'act',seats,seat,action,state:report.state})
    if(next.error)return next
    report=next
    epoch++
    return {window:epoch,finished:!!next.out.scores}
  }
  function request(seat,tab,method,body={}){
    if(!tab||typeof tab!=='string'||(seat!==null&&(!seats.includes(seat)||computer&&seat!==seats[0])))return problem('DENIED','无效席位')
    if(method==='claim'&&seat!==null)control.set(seat,tab)
    if(method==='claim'||method==='view')return snapshot(seat,tab)
    const key=seat+'#'+body.commandId
    if(method==='receipt')return receipts.get(key)??problem('NO_RECEIPT','尚无回执')
    if(method!=='act'||typeof body.commandId!=='string')return problem('INVALID','不支持的请求')
    if(seat===null||control.get(seat)!==tab)return problem('CONTROL_LOST','当前窗口只读')
    if(receipts.has(key))return receipts.get(key)
    if(body.window!==epoch)return problem('STALE_WINDOW','牌桌已更新，请重新操作')
    const reply=play(seat,body.action)
    if(reply.error)return reply
    const result={...reply,commandId:body.commandId}
    receipts.set(key,result)
    return result
  }
  function thinking(){
    if(!computer||report.out.scores)return
    const {turn}=report.views[0]
    if(turn!==seats[0])return turn
  }
  function advance(){
    const s=thinking()
    if(s){
      const next=play(s,choose(report.views[seats.indexOf(s)+1],s))
      if(next.error)throw Error(next.error.message)
    }
  }
  return {id,request,seats,advance,thinking}
}
