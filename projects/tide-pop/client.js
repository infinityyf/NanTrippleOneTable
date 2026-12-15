import * as config from '/config.js'
import {mapButton,chooseMap,describeMap} from './chooser.js'
import {connect} from './sdk/client.js'
import {arena} from './arena.js'
import {controller} from './controls.js'
import {LIMIT,STEP} from './gameplay.js'
import {$,el,dialog,modal,user,details,roster,notify,instructions,setupArt,soundInit,toggleSound,play} from './ui.js'

const local=Reflect.get(config,'local')===true,lan=local&&Reflect.get(config,'lan')===true
setupArt()
const render=arena($('#board'),$('#sea'),()=>mayMove()?direction():0,()=>input.pending(),()=>input.lead())
let v,online=true,recovering=false,pending=false,lastRoster,seen=0
const held=new Map(),touch=new Map(),pressedAt=new Map()
const actor=()=>v?.data.actors.find(p=>p.seat===v.me.seat)
const enabled=()=>online&&v?.canAct&&v.status==='active'&&v.me.seat!==null
const canManage=()=>enabled()&&v.data.phase==='waiting'&&v.hostSeat>0&&v.hostSeat===v.me.seat
const running=()=>enabled()&&v.data.phase==='running'
const canDrive=()=>running()&&actor()?.hp>0&&v.data.tick>=0
const mayMove=()=>canDrive()&&!modal.open
const direction=()=>Array.from(held.values()).at(-1)||0
const corner=()=>held.size>1?Array.from(held.values()).at(-2):0
const sdk=connect({host:config.default,onView:update,onStatus(value){
  if(online===value)return
  online=value
  if(!online){recovering=true;input.reset();release();render.cancel()}
  else sdk.refresh().then(update).catch(()=>{})
  if(v)controls()
}})
const input=controller({sdk,local,view:()=>v,update,canDrive,running,notify})
setInterval(input.pump,25)
sdk.connected.catch(e=>notify(e.message))
function controls(){
  const s=v.data,waiting=s.phase==='waiting'&&v.status==='active'
  const spectator=v.me.seat===null,canStart=canManage()
  if(!canStart&&modal.open&&modal.querySelector('.atlas'))modal.close()
  mapButton(s.mapId??0,canStart,waiting&&pending)
  $('#start').hidden=!waiting
  $('#start').disabled=!canStart||pending
  $('#start span').textContent=canStart?'开始游戏':waiting&&v.hostSeat===null?'请房主转让权限':spectator?'旁观中':!online?'正在重连':!v.canAct?'等待控制权':'等待房主开始'
  $('#start svg').hidden=!canStart
  $('#invite').hidden=!waiting||!local
  $('#room span').textContent=online?(lan?'局域网房间 ':local?'本机房间 ':'房间 ')+v.roomId.slice(0,10):'连接中断 · 重连中'
  $('#room').classList.toggle('offline',!online)
  $('#number').textContent=waiting?v.players.length+' / 4':s.actors.filter(a=>a.hp).length+' 存活'
  const focusHint=!local&&running()&&!document.hasFocus()&&!document.hidden&&matchMedia('(pointer:fine)').matches
  const reason=!online?'连接中断，正在恢复':spectator?'正在旁观':!v.canAct?'此窗口没有控制权':!actor()?.hp?'已出局 · 继续观战':focusHint?'点击地图启用键盘控制':''
  $('#note').hidden=!reason||v.status!=='active'
  $('#note').textContent=reason
  document.body.classList.toggle('play',!!(running()&&actor()?.hp))
}
function update(view){
  if(!view || view.gameId!=='tide-pop')return
  const s=view.data,changed=view.matchId!==v?.matchId
  if(!changed && (view.window<v.window || (view.window===v.window&&s.phase==='running'&&s.tick<v.data.tick)))return
  const reset=changed||view.me.seat!==v.me.seat||view.canAct!==v.canAct||view.status!==v.status
  if(!reset&&view.window===v.window&&s.tick===v.data.tick&&(s.self?.seq??0)<(v.data.self?.seq??0))return
  if(reset){input.reset();release(false)}
  if(changed){
    modal.close()
    lastRoster=null
    seen=s.events.at(-1)?.id??0
  }
  if(changed||v?.data.phase!==s.phase){
    modal.close()
    if(s.phase==='running'&&(local||document.hasFocus()))$('#board').focus({preventScroll:true})
  }
  const ended=view.status!=='active'&&(changed||v.status==='active')
  const go=!changed&&v.data.tick<0&&s.tick>=0
  input.observe(view,v)
  v=view
  if(!enabled()||!actor()?.hp)release(false)
  else if(go&&direction()&&mayMove())input.sample(direction(),corner())
  else if((reset||recovering)&&canDrive()&&!direction()&&(s.self?.queue.at(-1)?.dir??s.self?.dir))input.sample(0)
  if(online)recovering=false
  render(v)
  controls()
  const info=JSON.stringify([v.me,v.players,s.actors.map(p=>[p.seat,p.hp])])
  if(lastRoster!==info){
    roster(v,seat=>{
      const p=v.data.actors.find(p=>p.seat===seat)
      if(p)details(v,p)
    })
    lastRoster=info
  }
  const feed=$('#feed')
  feed.hidden=s.phase==='waiting'||v.status!=='active'
  if(!feed.hidden&&feed.dataset.stamp!==v.matchId+'-'+s.history[0]?.id){
    feed.dataset.stamp=v.matchId+'-'+s.history[0]?.id
    const news=s.history.map(e=>{
      const a=s.actors.find(p=>p.seat===e.seat)
      const label={capacity:'弹量',range:'射程',speed:'加速',shield:'护盾'}[e.kind]
      const line=el('p',null,'c'+a.skin)
      line.append(el('strong',user(v,a).name),el('span',e.type==='hurt'?'失去一颗心':e.type==='defend'?'护盾抵挡了水浪':'拾取了'+label))
      return line
    })
    if(!news.length)news.push(el('p','水弹放下后，记得绕到掩体后！'))
    $('#feed div').replaceChildren(...news)
  }
  const own=actor()
  $('#myTitle').textContent=own?'我的道具':'道具图鉴'
  document.querySelectorAll('[data-item]').forEach(n=>{
    const key=n.dataset.item
    n.querySelector('b').textContent=own?Number(own[key]):''
  })
  const left=Math.ceil((LIMIT-Math.max(0,s.tick))*STEP/1000)
  $('time').textContent=Math.floor(left/60).toString().padStart(2,'0')+':'+(left%60).toString().padStart(2,'0')
  $('#timer').classList.toggle('low',left<=20)
  const count=s.phase==='running'&&s.tick<10?(s.tick<0?String(Math.ceil(-s.tick/20)):'GO!'):''
  if(count&&count!==$('#count').textContent)play(count==='GO!'?'go':'beep')
  $('#count').textContent=count
  $('#count').hidden=!count
  const heard=new Set()
  for(const e of s.events){
    if(e.id<=seen)continue
    seen=e.id
    if((e.type==='burst'||e.seat===v.me.seat)&&!heard.has(e.type)){
      play(e.type);heard.add(e.type)
    }
  }
  if(ended)result()
}
function result(){
  const rows=v.data.actors.map(p=>({name:user(v,p).name,score:p.hp*10000+p.points,p})).sort((a,b)=>b.score-a.score)
  const winners=rows.filter(a=>a.score===rows[0].score)
  const title=v.status==='aborted'?'本局已中止':rows.filter(a=>a.p.hp).length>1&&v.data.tick<LIMIT?'挑战结束':winners.length>1?'平局':winners[0].p.seat===v.me.seat?'你赢了！':rows[0].name+' 获胜'
  dialog(title,...rows.map(({name,p})=>el('p',name+'　'+p.hp+' 心 · '+p.points+' 分 · 命中 '+p.hits+' 次')),
    el('button',local&&actor()?'回房再战':'返回房间','primary',back))
}
async function back(){
  try{await sdk.back()}catch(e){notify(e.message)}
}
// Map and start are discrete host actions, separate from steering.
async function submit(action){
  if(!canManage()||pending)return
  pending=true
  controls()
  const id=crypto.randomUUID(),match=v.matchId
  try{await sdk.act(action,v.window,id)}
  catch(e){
    if(e.code==='TIMEOUT'||e.code==='NETWORK')await sdk.receipt(id).catch(()=>notify('未能确认操作，正在同步'))
    else notify(e.message)
  }finally{
    if(match===v.matchId)await sdk.refresh().then(update).catch(()=>{})
    pending=false
    controls()
  }
}
function press(key,dir){
  if(!mayMove())return
  let along=direction()
  if(dir){
    held.delete(key)
    held.set(key,dir)
    along=corner()||along
  }else along=corner()
  input.sample(direction(),along,!dir)
}
function lift(key,tap=false){
  const before=direction()
  if(held.delete(key)&&canDrive()&&before!==direction())input.sample(direction(),corner(),false,tap)
}
function release(stop=true){
  const moving=held.size>0
  held.clear()
  touch.clear()
  pressedAt.clear()
  document.querySelectorAll('.pressed').forEach(n=>n.classList.remove('pressed'))
  if(stop&&moving&&canDrive())input.sample(0)
}
const codes={ArrowUp:1,ArrowRight:2,ArrowDown:3,ArrowLeft:4,KeyW:1,KeyD:2,KeyS:3,KeyA:4,Space:0}
window.addEventListener('keydown',e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||modal.open||!Object.hasOwn(codes,e.code)||!running())return
  e.preventDefault()
  if(e.repeat)return
  const dir=codes[e.code]
  if(dir&&actor()?.hp&&v.data.tick<0)held.set(e.code,dir)
  else press(e.code,dir)
})
window.addEventListener('keyup',e=>lift(e.code))
$('#board').addEventListener('pointerdown',()=>$('#board').focus({preventScroll:true}))
window.addEventListener('focus',()=>{if(v)controls()})
window.addEventListener('blur',()=>{release();if(v)controls()})
document.addEventListener('visibilitychange',()=>{
  release()
  if(!document.hidden)sdk.refresh().then(update).catch(()=>{})
})
document.addEventListener('pointerdown',soundInit,{once:true})
document.addEventListener('keydown',soundInit,{once:true})
const panel=$('#touch')
panel.addEventListener('pointerdown',e=>{
  const b=e.target.closest('button')
  if(!b || !mayMove())return
  e.preventDefault()
  panel.setPointerCapture(e.pointerId)
  pressedAt.set(e.pointerId,performance.now())
  touch.set(e.pointerId,b)
  b.classList.add('pressed')
  press(e.pointerId,Number(b.dataset.dir||0))
})
panel.addEventListener('pointermove',e=>{
  const old=touch.get(e.pointerId)
  if(!old||old.id==='drop')return
  const b=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-dir]')
  if(!b||b===old)return
  old.classList.remove('pressed')
  touch.set(e.pointerId,b)
  b.classList.add('pressed')
  press(e.pointerId,Number(b.dataset.dir))
})
for(const event of ['pointerup','pointercancel','lostpointercapture'])panel.addEventListener(event,e=>{
  touch.get(e.pointerId)?.classList.remove('pressed')
  touch.delete(e.pointerId)
  lift(e.pointerId,event==='pointerup'&&performance.now()-pressedAt.get(e.pointerId)<105)
  pressedAt.delete(e.pointerId)
})
$('#mapChoice').onclick=()=>{
  if(!v)return
  const id=v.data.mapId??0
  if(canManage()&&!pending){
    chooseMap(id,mapId=>submit({type:'map',mapId}))
  }else describeMap(id)
}
$('#start').onclick=()=>{
  if(!canManage()||pending)return
  const n=v.players.length
  if(!local&&n>1)return submit({type:'start',fill:false})
  if(n>1&&n<4){
    dialog('选择对战人数',el('p','房间里有 '+n+' 位玩家。'),el('button','仅真人对战','primary',()=>{modal.close();submit({type:'start',fill:false})}),
      el('button','加入电脑，补满四人','secondary',()=>{modal.close();submit({type:'start',fill:true})}))
  }else submit({type:'start',fill:true})
}
$('#invite').onclick=()=>{
  if(!local||!v)return
  const link=new URL('/',config.default)
  link.searchParams.set('room',v.roomId)
  const field=el('input')
  field.value=link.href
  field.readOnly=true
  field.onclick=()=>field.select()
  const open=el('a','在新标签页加入')
  open.href=link.href;open.target='_blank';open.rel='noopener'
  const copy=el('button','复制房间链接','primary',async()=>{
    try{await navigator.clipboard.writeText(link.href);copy.textContent='链接已复制'}
    catch{field.select();copy.textContent='已选中，按 Ctrl+C 复制'}
  })
  dialog('邀请好友',el('p',lan?'在同一局域网的手机或电脑上打开链接即可加入。最多四人，开局后加入会进入旁观。':'在这台电脑上用另一个窗口打开链接，即可加入同一房间。最多四人，开局后加入会进入旁观。'),field,copy,open)
}
$('#exit').onclick=()=>{
  if(v?.status!=='active'){if(v)result();return}
  dialog(local?'离开房间':'返回房间',el('p',local?'离开后将进入新的本机房间。':'返回网站房间，其他玩家可继续对战。'),
    el('button','确认离开','primary',back),el('button','取消','secondary',()=>modal.close()))
}
$('#sound').onclick=toggleSound
$('#help').onclick=()=>instructions(v?.data.mapId)
document.querySelectorAll('[data-item]').forEach(n=>n.onclick=$('#help').onclick)
$('#full').onclick=async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
  catch{notify('当前页面不支持全屏，可用浏览器全屏模式')}
}
$('#close').onclick=()=>modal.close()
modal.addEventListener('click',e=>{if(e.target===modal)modal.close()})
modal.addEventListener('beforetoggle',e=>{if(e.newState==='open')release()})
window.addEventListener('pagehide',()=>sdk.close(),{once:true})
