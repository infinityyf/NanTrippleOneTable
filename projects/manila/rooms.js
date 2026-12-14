import {start,isFinal,command,gameView} from './matches.js'
import {randomBytes,randomInt,randomUUID} from 'node:crypto'
import {ensure} from './runtime.js'
export const capacity=5
const token=()=>randomBytes(24).toString('base64url')
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const newCode=()=>Array.from({length:6},()=>alphabet[randomInt(alphabet.length)]).join('')
function nameOf(name){
 ensure(typeof name==='string','NAME','请填写昵称')
 const n=name.trim().replace(/[\p{Cc}\p{Cf}]/gu,'')
 ensure(n&&[...n].length<=12,'NAME','请输入 1 到 12 个字的昵称')
 return n
}
function publicPlayer({id,name,seat,avatar,ready}){return {id,name,seat,avatar,ready}}
function addPlayer(r,name,avatar,wanted){
 ensure(!r.people.some(p=>p.name===name),'NAME','昵称已被使用，请换一个')
 const seat=wanted??Array.from({length:capacity},(_,i)=>i+1).find(s=>!r.people.some(p=>p.seat===s))
 ensure(seat,'FULL','座位已满，可以旁观')
 ensure(Number.isInteger(seat)&&seat>=1&&seat<=capacity&&!r.people.some(p=>p.seat===seat),'SEAT','请选择空位')
 const p={name,avatar,ready:true,seat,id:randomUUID().slice(0,8),token:token(),control:token()}
 r.people.push(p)
 return p
}
function addBot(r,seat){
 const names=['椰风','海盐','小鲸','灯塔','阿帆','白浪']
 const idx=names.findIndex(n=>!r.people.some(p=>p.name===n))
 const b=addPlayer(r,names[idx],idx+1,seat)
 b.ready=true;b.bot=true
}
export class Tables {
 constructor(manifest={id:'manila',version:'1.6.0'}){this.manifest=manifest;this.rooms=new Map()}
 cleanup(){
  for(const [code,r] of this.rooms)if(Date.now()-r.time>86400000)this.rooms.delete(code)
 }
 handle(input){
  const {op,code}=input
  if(op==='create'||op==='join'){
   this.cleanup()
   const create=op==='create'
   if(create)ensure(this.rooms.size<120,'BUSY','本地房间已满')
   let id=code
   if(create)do {id=newCode()}while(this.rooms.has(id))
   const r=create?{code:id,people:[],rev:0}:this.rooms.get(id)
   ensure(r,'MISSING','找不到这个房间，请核对房间号')
   ensure(!r.game,'PLAYING','已经开始，可选择旁观或恢复原座位')
   const name=nameOf(input.name), avatar=input.avatar
   ensure(Number.isInteger(avatar)&&avatar>=0&&avatar<8,'AVATAR','请选择头像')
   const p=addPlayer(r,name,avatar)
   if(create){
    if(input.solo===true){
     addBot(r);addBot(r);start(r)
    }
    this.rooms.set(id,r)
   }
   r.time=Date.now();r.rev++
   return {code:id,token:p.token,control:p.control,...this.describe(r,p,true)}
  }
  const r=this.rooms.get(code)
  ensure(r,'MISSING','房间不存在或已关闭')
  let p=r.people.find(v=>!v.bot&&v.token===input.token)
  if(!p)ensure(!input.token&&op==='view','AUTH','无法恢复这个座位')
  if(op==='take'){
   p.control=token()
   r.rev++
   return {control:p.control,...this.describe(r,p,true)}
  }
  const controls=!!p&&input.control===p.control
  if(op==='view'){
   r.time=Date.now()
   return input.rev===r.rev&&input.controls===controls?{same:true}:this.describe(r,p,controls)
  }
  ensure(controls,'CONTROL_LOST','此座位已在其他页面接管')
  if(op==='act'||op==='receipt'){
   const receipt=command(r,p,input)
   return {...this.describe(r,p,true),receipt}
  }
  ensure(input.rev===r.rev,'STALE_WINDOW','房间状态已更新，请再操作一次')
  if(op==='reset'){
   ensure(p===r.people[0]&&isFinal(r),'RESET','只有房主能在结束后重开')
   r.game=null;r.rev++
   return this.describe(r,p,true)
  }
  ensure(!r.game,'PLAYING','对局已开始')
  if(op==='leave'){
   if(r.oldest===p.seat)delete r.oldest
   r.people=r.people.filter(v=>v!==p)
   r.people.sort((a,b)=>Number(!!a.bot)-Number(!!b.bot))
   if(!r.people.some(v=>!v.bot))this.rooms.delete(code)
   r.rev++
   return {left:true}
  }
  if(op==='oldest'){
   ensure(p===r.people[0],'HOST','请让房主标记年长者')
   ensure(r.people.some(v=>v.seat===input.seat&&!v.bot),'SEAT','请选择在场玩家')
   r.oldest=input.seat
  }else if(op==='start'||op==='bot'){
   ensure(p===r.people[0],'HOST','只有房主可以操作')
   if(op==='bot')addBot(r,input.seat)
   else start(r)
  }else if(op==='remove'){
   ensure(p===r.people[0],'HOST','只有房主可以操作')
   const target=r.people.find(v=>v.seat===input.seat&&v!==p)
   ensure(target,'SEAT','座位无效')
   if(r.oldest===target.seat)delete r.oldest
   r.people=r.people.filter(v=>v!==target)
  }else ensure(false,'INVALID','未开放该操作')
  r.time=Date.now();r.rev++
  return this.describe(r,p,true)
 }
 describe(r,p,controls){
  const players=r.people.map(publicPlayer)
  const me=p?publicPlayer(p):{id:'guest',seat:null,avatar:0,name:'观众'}
  return {rev:r.rev,controls,players,me,oldest:r.oldest??r.people[0].seat,owner:r.people[0].seat,bots:r.people.filter(p=>p.bot).map(p=>p.seat),view:gameView(r,this.manifest,me,players,controls)}
 }
}
