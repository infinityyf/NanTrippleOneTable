import {connect} from './sdk/client.js'
import {asset} from './sdk/resources.js'
import host from '/config.js'
export const root=document.querySelector('main')
export const info=document.querySelector('output')
export const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
export const img=(p,name='',cls='')=>'<img class="'+cls+'" alt="'+esc(name)+'" src="'+asset(p)+'" draggable="false">'
export const face=(id,name='')=>img('play/cn/'+id.toLowerCase()+'.webp',name,'face')
export const avatar=u=>img(u.npc?'play/icons/actions/heal.png':'play/'+(u.enemy?'foe/'+u.kind:'hero/'+(u.code||'TI').toLowerCase())+'.png',u.name,'avatar')
export const icon=k=>img('play/icons/'+k+'.png','','icon')
export const btn=(label,action,cls='',disabled=false)=>'<button type="button" data-click="'+esc(action)+'" class="'+cls+'" '+(disabled?'disabled':'')+'>'+label+'</button>'
const modal=document.querySelector('dialog')
export function show(html){
 modal.innerHTML=btn('关闭','close','close')+html
 if(!modal.open)modal.showModal()
}
export function close(){modal.close();modal.innerHTML=''}
export function mount(render,click){
 let latest,online=true,busy=false,uncertain
 const repaint=()=>{if(latest)render(latest,online&&!busy&&!uncertain&&latest.canAct&&latest.status==='active')}
 const table=connect({host,onView(v){
  if(latest&&(latest.me.seat!==v.me.seat||latest.matchId!==v.matchId||latest.data.phase!==v.data.phase||latest.hostSeat!==v.hostSeat||latest.canAct!==v.canAct||latest.status!==v.status))close()
  if(latest&&(latest.me.seat!==v.me.seat||latest.matchId!==v.matchId))uncertain=null
  latest=v;repaint()
 },onStatus(o){if(!o)close();online=o;info.textContent=o?'':'连接中断，等待重连';repaint()}})
 async function send(action,retry=false){
  if(busy||!online||!latest?.canAct||latest.status!=='active'||(!retry&&uncertain))return
  const req=retry?uncertain:{id:crypto.randomUUID(),window:latest.window,action}
  if(!req)return
  busy=true;info.textContent='';repaint()
  try{
   if(retry){
    try{await table.receipt(req.id);uncertain=null;return}
    catch(e){if(e.code!=='NO_RECEIPT'||req.window!==latest.window)throw e}
   }
   await table.act(req.action,req.window,req.id);uncertain=null
  }catch(e){
   if(['NETWORK','TIMEOUT'].includes(e.code)){
    try{await table.receipt(req.id);uncertain=null}
    catch{uncertain=req;info.innerHTML=btn('结果未知 · 查询回执','retry')}
   }else{uncertain=null;info.textContent=e.message}
  }finally{
   await table.refresh().catch(()=>{});busy=false;repaint()
  }
 }
 document.addEventListener('click',e=>{
  const target=e.target.closest('[data-click]')
  if(!target||target.disabled)return
  const cmd=target.dataset.click
  if(cmd==='close')return close()
  if(cmd==='back')return table.back().catch(e=>info.textContent=e.message)
  if(cmd==='retry')return send(null,true)
  if(!cmd.startsWith('view-'))close()
  click(cmd,send,repaint)
 })
 table.connected.catch(e=>info.textContent=e.message)
 addEventListener('pagehide',()=>table.close(),{once:true})
}
