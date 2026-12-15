import {connect} from './sdk/client.js'
import host from '/config.js'
import {checkRoster} from './identity.js'
import {needsControl,viewStream} from './seat.js'
export const $=s=>document.querySelector(s)
export const make=(tag,cls='',text='')=>{
  const el=document.createElement(tag)
  if(cls)el.className=cls
  if(text!==undefined)el.textContent=text
  return el
}
export function button(text,fn,cls=''){
  const el=make('button',cls,text)
  el.type='button'
  el.onclick=fn
  return el
}
let timer
export function toast(message){
  const node=$('dialog')?.open?$('#tip'):$('output')
  if(timer){$('output').hidden=true;$('#tip').hidden=true}
  node.textContent=message
  node.hidden=false
  clearTimeout(timer)
  timer=setTimeout(()=>{node.hidden=true},2800)
}
export function bridge(render,locks,reset){
  let recovering=false
  let v, online=true, busy=false, unresolved=null, invalid=''
  const active=()=>!!(online&&!invalid&&v?.me.seat!=null&&v?.canAct&&v.status==='active'&&!busy&&!unresolved)
  const update=view=>{
    if(v && v.matchId===view.matchId && view.window<v.window)return
    invalid=checkRoster(view)
    if(invalid){locks();toast(invalid);return}
    const last=v
    v=view
    render(v,recovering||document.hidden)
    recovering=false
    locks()
    // Recheck once on entering a decision without control. Reading a view
    // must never claim the seat from another page or trigger a read loop.
    if(online&&!busy&&needsControl(v)&&
      (last?.matchId!==v.matchId||last.window!==v.window||!needsControl(last)))void sync()
  }
  const stream=viewStream(update)
  const refresh=()=>stream.refresh(()=>sdk.refresh())
  // A rejected action cannot be retried under a different controller. Show
  // recovery immediately, even if the following read is slow or unavailable.
  function revoke(at){
    if(v===at&&v.canAct)stream.push({...at,canAct:false})
  }
  async function reconcile(){
    const pending=unresolved
    if(!pending || busy || !online || invalid)return
    if(v.matchId!==pending.match || v.me.id!==pending.player || v.me.seat!==pending.seat){
      unresolved=null
      locks()
      return
    }
    busy=true
    try{
      await sdk.receipt(pending.id)
      unresolved=null
    }catch(err){
      if(err.code==='NO_RECEIPT'){
        if(pending.window!==v.window||pending.match!==v.matchId||pending.seat!==v.me.seat||
          pending.player!==v.me.id||invalid||!online||v.status!=='active'||!v.canAct)unresolved=null
        else{
          const at=v
          try{await sdk.act(pending.action,pending.window,pending.id);unresolved=null}
          catch(retry){
            if(retry.code==='CONTROL_LOST')revoke(at)
            if(!['NETWORK','TIMEOUT'].includes(retry.code)){unresolved=null;toast(retry.message)}
          }
        }
      }
    }finally{
      await refresh().catch(()=>{})
      busy=false
      locks()
      if(unresolved)setTimeout(reconcile,2000)
    }
  }
  let syncing=false
  async function sync(manual=false){
    if(syncing||!v||document.hidden)return
    syncing=true
    locks()
    try{
      await refresh()
      if(manual&&needsControl(v))toast('此页尚未接管，请点顶部「接管座位」')
    }catch{
      if(manual)toast('同步失败，请检查网络或返回房间重进')
    }finally{
      syncing=false
      locks()
    }
    if(online&&unresolved)void reconcile()
  }
  const sdk=connect({
    host,onView:stream.push,
    onStatus(value){
      online=value
      if(!online){recovering=true;reset()}
      locks()
      if(online)void sync()
    }
  })
  async function send(action){
    if(!active())return false
    const id=crypto.randomUUID()
    const at=v
    busy=true
    locks()
    try{
      await sdk.act(action,at.window,id)
      return true
    }catch(e){
      if(e.code==='CONTROL_LOST')revoke(at)
      else if(['TIMEOUT','NETWORK'].includes(e.code)){
        unresolved={id,action,match:at.matchId,player:at.me.id,seat:at.me.seat,window:at.window}
        toast('正在核对操作回执')
        setTimeout(reconcile,600)
      }else toast(e.message)
      return false
    }finally{
      await refresh().catch(()=>{})
      busy=false
      locks()
    }
  }
  sdk.connected.catch(e=>toast(e.message))
  addEventListener('focus',()=>sync())
  document.addEventListener('visibilitychange',()=>sync())
  addEventListener('pageshow',e=>{if(e.persisted)void sync()})
  addEventListener('pagehide',e=>{if(!e.persisted)sdk.close()})
  return {active,send,sync:()=>sync(true),syncing:()=>syncing,back:()=>sdk.back().catch(e=>toast(e.message)),status:()=>invalid?invalid:!online?'已断线，正在重连':unresolved?'正在核对回执':''}
}
