// Local preview only. The installed version gets players, authority,
// windows and receipts from the host instead.
import { randomUUID } from 'node:crypto'
import driver,{project} from './rules.js'
import { advance,scores,setSeats } from './simulation.js'
const names=['海盐小鲨','蜜桃兔','橘子喵','青柠蛙']
const error=(code,message)=>({error:{code,message}})
export class Room {
  constructor(id,manifest) {
    this.id=id
    this.game={...manifest,minPlayers:driver.min,maxPlayers:driver.max}
    this.members=new Map()
    this.clients=new Set()
    this.reset()
  }
  reset(){
    this.updated=Date.now()
    this.matchId=randomUUID()
    this.window=1
    const previous=this.state?.mapId
    this.state=driver.setup({seats:[1]})
    if(previous)driver.reduce(this.state,{seat:1,hostSeat:1,action:{type:'map',mapId:previous}})
    this.receipts=new Map()
    this.seats()
  }
  seats(){
    const used=new Set(this.players.map(p=>p.seat))
    for(const m of this.members.values()){
      if(!m.socket||m.user.seat!==null||used.size>=4)continue
      const seat=[1,2,3,4].find(n=>!used.has(n))
      used.add(seat)
      m.user={id:'T'+(1000+seat),name:names[seat-1],avatar:seat-1,seat}
    }
    if(!this.members.has(this.hostKey))this.hostKey=[...this.members].find(([,m])=>m.user.seat!==null)?.[0]
    if(used.size)setSeats(this.state,this.players.map(p=>p.seat),true)
    this.window++
  }
  get hostSeat(){return this.members.get(this.hostKey)?.user.seat??null}
  get players(){
    return [...this.members.values()].map(m=>m.user).filter(p=>p.seat!==null).sort((a,b)=>a.seat-b.seat)
  }
  join(socket,key){
    if(!this.members.has(key))this.members.set(key,{user:{id:'S'+this.members.size,name:'观众',avatar:0,seat:null}})
    const member=this.members.get(key)
    member.socket=socket
    const client={socket,member,key}
    this.clients.add(client)
    this.updated=Date.now()
    if(this.state.phase==='waiting'&&member.user.seat===null)this.seats()
    return client
  }
  leave(c,explicit=false){
    this.clients.delete(c)
    if(c.member.socket!==c.socket)return
    c.member.socket=null
    c.member.last=Date.now()
    this.updated=Date.now()
    if(explicit && this.state.phase==='waiting')this.expire(c.key)
    if(explicit && this.state.phase==='running'){
      const p=this.state.actors.find(p=>p.seat===c.member.user.seat)
      if(p)p.hp=0
    }
  }
  expire(key){
    this.members.delete(key)
    for(const c of this.clients)if(c.key===key)c.socket.close()
    this.seats()
  }
  advance(now){
    const s=this.state
    if(s.phase==='waiting'){
      for(const [k,m] of this.members)if(!m.socket && now-m.last>8000)this.expire(k)
    }
    const before=s.tick
    if(this.clients.size) advance(s,now)
    return before!==s.tick
  }
  view(c){
    const s=this.state, me=c.member.user, players=this.players, result=s.phase==='over'?scores(s):null
    return {
      matchId:this.matchId,roomId:this.id,game:this.game,gameId:this.game.id,version:this.game.version,
      window:this.window, hostSeat:this.hostSeat,me,players,canAct:me.seat!==null && c.member.socket===c.socket && !result,
      status:result?'finished':'active',data:project(s,me.seat),
      results:result?players.map(p=>({seat:p.seat,score:result[s.actors.findIndex(a=>a.seat===p.seat)]})):[],
    }
  }
  call(c,method,body){
    if(!this.clients.has(c))return error('CONTROL_LOST','连接已关闭')
    const {seat}=c.member.user
    if(method==='view')return {result:this.view(c)}
    if(method==='back'){
      const stay=this.state.phase==='over'&&seat!==null&&c.socket===c.member.socket
      if(stay)this.reset()
      else this.leave(c,true)
      return {result:{ok:true,stay}}
    }
    if(!['act','receipt'].includes(method)||!seat)return error('SEAT','旁观中')
    if(c.member.socket!==c.socket)return error('CONTROL_LOST','控制权已转移')
    if(!/^[0-9a-f-]{36}$/i.test(body.commandId))return error('INVALID','指令号无效')
    const key=c.key+':'+body.commandId
    const old=this.receipts.get(key)
    if(old)return {result:old}
    if(method==='receipt')return error('NO_RECEIPT','尚无回执')
    if(body.window!==this.window)return error('STALE_WINDOW','房间状态已更新')
    const parsed=driver.action.safeParse(body.action)
    if(!parsed.success)return error('INVALID','无效动作')
    try{driver.reduce(this.state,{seat,hostSeat:this.hostSeat,action:parsed.data})}
    catch(e){if(e.rejected)return error(e.code,e.message);throw e}
    // A preview window stays open to simultaneous inputs until the phase changes.
    if(['start','map'].includes(parsed.data.type))this.window++
    const result={commandId:body.commandId,window:this.window,finished:this.state.phase==='over'}
    this.receipts.set(key,result)
    if(this.receipts.size>5000)this.receipts.delete(this.receipts.keys().next().value)
    return {result}
  }
}
