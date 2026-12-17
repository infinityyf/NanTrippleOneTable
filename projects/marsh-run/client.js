import host from '/config.js'
import {connect} from './sdk/client.js'
import {reticle} from './effects.js'
import {feedback,aimAt,unitSize,rise,slope} from './feedback.js'
import {pointers,touchPanel} from './touch.js'
import {soundscape} from './sound.js'
import {scene} from './scene.js'
import {hud,chart,interaction} from './hud.js'
import {slot,readKit,deliveryPay,resale,settle,reserve,stash,equip,transact,rarity,items,room,fresh} from './kit.js'
import {$,esc,btn,dockUI,paintIcons,tooltip,grid,bagTitle} from './ui.js'
import {inputPolicy,prediction,teammates} from './motion.js'
import {region,zones} from './world.js'

const canvas=$('#scene'),overlay=$('#hud'),ctx=overlay.getContext('2d'),ui=$('#ui'),dialog=$('#dialog')
const sight=$('#sight'),pen=sight.getContext('2d'),center={x:56,y:56}
const panel=touchPanel($('#controls'))
let touch=matchMedia('(pointer: coarse)').matches||navigator.maxTouchPoints>0&&matchMedia('(hover: none)').matches
document.body.classList.toggle('touch',touch)
let overField=false,largeSight=false,session=0
// Widen the portrait view without looking outside the projected area.
const cameraZoom=()=>touch&&innerWidth<innerHeight?zoom*.84:zoom
function point(x,y){
  mouse={x,y};overField=true
  aim=aimAt(mouse,innerWidth,innerHeight,cameraZoom())
  send.turn=true
}
function drawSight(fx){
  const visible=!!(fx&&(overField||touch&&!mouse)&&!pane&&me?.mode==='live'&&allowed())
  sight.hidden=!visible
  if(!visible)return
  const w=innerWidth,h=innerHeight,r=Math.min(w*.25,h*.2,110)
  const x=mouse?.x??w/2+Math.sin(aim)*r
  const y=mouse?.y??h/2+Math.cos(aim)*r*slope-(.72-.53)*unitSize(w,h,cameraZoom())*rise
  sight.style.transform='translate3d('+(x-56)+'px,'+(y-56)+'px,0)'
  pen.clearRect(0,0,112,112)
  reticle(pen,center,me,view.data.me,fx,largeSight)
}
let draw,view,profile,revision=0,tab=0,sell=false,filter=0,busy=false,rotation=.24,target,online=true
let pane='',boxId=-1,toastTimer,uiKey='',popupKey='',note=0,loading=false,writeError='',confirmed='',seq=0,readyToSave=false
let me,drag=null,mouse=null,fire=false,zoom=1,aim=Math.PI,predicted,previous=0,tap=null
const keys=new Set(),events=[],motion=prediction(),remote=teammates(),policy=inputPolicy()
const sound=soundscape(),feedbackBus=feedback(sound.play,matchMedia('(prefers-reduced-motion: reduce)').matches)
const input=pointers({
  point,
  turn(angle){mouse=null;aim=angle;send.turn=true},
  move(){send(performance.now())},
  trigger(pressed){
    if(pressed&&(!allowed()||me?.mode!=='live'||pane))return
    fire=pressed
    if(pressed&&tap===null){
      tap=aim
      if(!events.length)feedbackBus.predict(seq+1,performance.now(),predicted||me,view.data.me,aim)
    }
    send(performance.now())
  },
})
function showControls(){
  if(touch){
    const active=allowed()&&me?.mode==='live'&&!pane&&view.data.phase==='raid'
    panel.show(active?me:null,view?.data.me,active?interaction(view.data,me):null)
  }
}
function toast(s){clearTimeout(toastTimer);$('#toast').textContent=s;toastTimer=setTimeout(()=>$('#toast').textContent='',2450)}
function fatal(s){$('#loading').hidden=false;$('#loading').textContent=s}
function releaseInputs(){
  input.reset();panel.reset()
  keys.clear();fire=false;tap=null;drag=null;mouse=null;overField=false;send.turn=false
}
function stop(sendStop=false){
  releaseInputs();events.length=0;predicted=null
  if(sendStop&&policy.active())send(performance.now())
  policy.reset();motion.reset();remote.reset()
}
function suspend(){stop(true)}
const allowed=()=>online&&view?.canAct&&view.status==='active'
function op(name,target=0,index=0,rev=0){
  if(!allowed()||me?.mode!=='live'||events.length>=5)return
  events.push({op:name,target,index,rev})
}
function hide(){
  pane='';boxId=-1;popupKey='';dialog.innerHTML='';$('#tip').textContent=''
  showControls()
}
function popup(name,id=-1){
  if(pane===name){hide();return}
  releaseInputs()
  if(policy.active()||events.length)send(performance.now())
  sight.hidden=true;pane=name;boxId=id;$('#tip').textContent=''
  showControls();renderPopup(true)
}
function renderPopup(force=false){
  if(!pane||!view)return
  const d=view.data,k=d.me?.kit
  const b=d.crates.find(b=>b.idx===boxId)
  const stamp=[pane,d.map,d.defeated.length,boxId,b?.rev,b?.open,d.online.length,k?.bag.join('.'),me?.mode,view.canAct].join('|')
  if(!force&&stamp===popupKey)return
  popupKey=stamp
  let content='',title=''
  if(pane==='map'){
    title=zones[d.map][2]+'　/　行动地图'
    const area=region(d.map),p=me||{x:area.start[0],z:area.start[1]}
    content='<p><em>入口 · '+area.start[2]+'</em>　'+area.hint+'白点为自己，红圈为首领，金圈为物资库。</p>'+
      '<canvas class="map" width="1440" height="960"></canvas><div class="routes"><small>标记出口 · 直线距离</small>'+
      area.exits.map(([x,z,name],j)=>btn(name+'　'+Math.round(Math.hypot(x-p.x,z-p.z))+' m','route:'+j,'slim'+(target===area.exits[j]?' on':''))).join('')+'</div>'
  }
  if(pane==='guide'){
    title='行动手册'
    const area=region(d.map)
    content=(touch?'<div class="row options">'+btn('拉远','far')+btn('拉近','near')+btn('准星','sight')+btn('震动','shake')+btn('声音','mute')+'</div>':'')+
    '<p>'+area.title+'从'+area.start[2]+'出发，25 分钟内到任一绿圈撤离。'+area.hint+'在地图上标记出口，过河时找桥。队伍共享电台，物品只有一份。队友倒地后可以靠近施救。</p>'+
    (touch?'<h3>双摇杆</h3><p>左侧轻推走路、推远奔跑。右侧向目标拖动并持续开火，松手停火。轻点开火键沿准星射击，也可以直接点按或按住场景射击。</p>'+
    '<h3>探索</h3><p>靠近目标后点亮起的按钮搜索、救援、接通电台或撤离。搜索时留在附近，点物品拾取。打开地图或背包时，对局继续。</p>'+
    '<h3>装备</h3><p>在仓库点武器选择主副位。行动中点主、副切换，点武器名装填。下排可急救、补弹、用凝胶或闪避。</p>':
    '<h3>行动</h3><p>W A S D 移动　·　Shift 跑　·　空格闪避　·　鼠标控制方向　·　点按或按住左键射击　·　滚轮缩放　·　C 放大准星　·　V 镜头震动　·　N 静音</p>'+
    '<h3>探索</h3><p>F 搜索、救援、接通电台或撤离。搜索时留在附近，点击物品拾取。Tab 打开背包，点物品放下。M 地图，Esc 关闭。</p>'+
    '<h3>装备</h3><p>1 / 2 切换主副武器　·　R 装填　·　Q 急救恢复　·　E 备用弹药盒　·　3 运动凝胶。开背包时世界仍在运行。</p>')+
    '<h3>风险</h3><p>出发后随身物从营地预留，成功撤离才能带回。全队倒地、超时、强制中止或离线错过结算窗口可能失去随身物。撤离时请等到进度已保存。仓库物品不参加冒险。</p>'
  }
  if(pane==='weapon'){
    const item=items[profile?.store[boxId]]
    if(!allowed()||me?.mode!=='base'||item?.[1]!=='武器'){hide();return}
    title=item[0]
    content='<p>'+item[4]+'</p><div class="row">'+btn('装到主武器','equip:'+boxId)+btn('装到副武器','second:'+boxId)+'</div>'
  }
  if(pane==='bag'||pane==='loot'){
    if(!k||me?.mode!=='live'||!allowed()){hide();return}
    title=pane==='loot'?'现场搜索':'随身物品'
    if(pane==='loot'){
      if(!b||Math.hypot(me.x-b.x,me.z-b.z)>2.35||b.open&&!b.loot){hide();return}
      content=b.loot?'<p>'+(b.open?'搜索完毕':'逐格搜索中…')+'　·　点选带走</p>'+grid(b.loot,Math.max(5,b.loot.length),'take')+'<hr>':'<p>正在翻找，请留在附近…</p>'
    }
    content+=bagTitle(k)+grid(k.bag,room(k),'drop')+'<p>点击背包物品丢弃'+(touch?'':'　·　Q 急救　E 补充弹药　3 恢复体力')+'</p>'
  }
  const scroll=force?0:dialog.firstElementChild?.scrollTop||0
  dialog.innerHTML='<div class="sheet '+(pane==='map'?'mapbig':'')+'"><div class="line"><h2>'+title+'</h2>'+btn(touch?'关闭':'关闭　Esc','close')+'</div>'+content+'</div>'
  dialog.firstElementChild.scrollTop=scroll
  paintIcons(dialog)
  if(pane==='map')chart($('.map'),d,view.me.seat,target)
}
function paint(force=false){
  if(!view)return
  const {data:d}=view,mode=me?.mode,base=d.phase==='base'
  const ended=mode==='lost'||mode==='out'||view.status!=='active'||d.phase==='return'
  const k=[base,d.map,ended,busy,tab,filter,sell,view.canAct,view.status,revision,writeError,confirmed,d.people.map(p=>p.mode+p.saved)].join('/')
  if(force||k!==uiKey){
    const scroll=$('.roll')?.scrollTop||0
    uiKey=k
    ui.className=base?'base':'raid'
    if(ended){
      if(pane)hide()
      const won=mode==='out',pending=me&&!me.saved&&view.status==='active'
      ui.innerHTML='<div class="sheet result"><h2>'+(view.status==='aborted'?'行动已中止':!me?'小队回程':won?'安全撤离':'行动失利')+'</h2>'+
        (me?'<p>击退敌人 '+me.kills+'　·　带回 '+(won?d.me.kit.bag.length:0)+' 件物品</p>'+(won?'<p>背包估值 '+resale(d.me.kit.bag)+' 元　·　回收津贴 '+deliveryPay(Math.min(d.me.found,d.me.kit.bag.length))+' 元</p>'+grid(d.me.kit.bag,0,'inspect',false):''):'')+
        '<p>'+(writeError?esc(writeError):!me?'旁观结束':confirmed===view.matchId||me.saved?'个人进度已保存':view.status==='aborted'?'撤离结算未完成':pending?'正在写入个人进度…':'写回窗口已关闭')+'</p>'+
        '<p>'+(d.phase==='raid'?'其他队员仍在行动。':view.status==='active'?'等待队员保存进度。':'本局已结束。')+'</p><div class="row">'+(writeError&&allowed()?btn('重试保存','retry'):'')+btn('返回房间','back','big',pending&&!writeError)+'</div></div>'
    }else if(base&&(!profile||!me||!view.canAct)){
      ui.innerHTML='<div class="sheet result"><h2>雾汀行动</h2><p>'+esc(writeError||(me&&view.canAct?'读取个人地堡…':'旁观中 · 等待小队出发'))+'</p>'+btn('返回房间','back')+(writeError?btn('重新读取','retry'):'')+'</div>'
    }else if(base){
      const shown=mode==='ready'?{...profile,kit:d.me.kit}:profile
      ui.innerHTML=dockUI(view,shown,tab,mode,sell,filter,busy||!!writeError,touch)
      $('.roll').scrollTop=scroll
    }else ui.innerHTML='<div class="buttons row">'+btn(touch?'地图':'M 地图','map')+(mode==='live'&&view.canAct?btn(touch?'背包':'Tab 背包','bag'):'')+btn(touch?'操作':'?','guide')+btn('返回','back')+'</div>'
    paintIcons(ui)
  }
  renderPopup()
  showControls()
}
async function loadProfile(){
  if(loading||!me||!view.canAct)return
  const token=++session
  loading=true
  try{
    const save=await sdk.read(slot)
    if(token!==session)return
    revision=save.revision;profile=readKit(save.data)
    if(profile.settled===view.matchId)confirmed=view.matchId
    writeError=''
  }catch(e){if(token===session){writeError=e.message;toast(writeError)}}
  finally{if(token===session){loading=false;paint(true);if(!writeError)void checkReturn()}}
}
async function save(n){
  if(!allowed())throw Error('当前页面没有控制权')
  const token=session
  const result=await sdk.write(slot,revision,readKit(n))
  if(token!==session||!allowed())throw Error('当前页面没有控制权')
  profile=readKit(result.data);revision=result.revision
}
async function checkReturn(){
  if(!me||!profile||busy||loading||writeError||!allowed()||me.saved||!['lost','out'].includes(me.mode))return
  busy=true
  try{
    if(profile.settled!==view.matchId)await save(settle(profile,view.matchId,{...me,found:view.data.me.found,kit:view.data.me.kit},view.data.online))
    confirmed=view.matchId
    if(!readyToSave){
      readyToSave=true
      await sdk.input({type:'move',seq:++seq,a:0,x:0,z:0,run:false,fire:false,op:'done',target:0,index:0,rev:0},crypto.randomUUID())
    }
  }catch(e){writeError=e.message;readyToSave=false}
  finally{busy=false;paint(true)}
}
async function join(){
  if(!view.game.realtime)throw Error('大厅需要支持实时 v1')
  const before=profile,windowId=view.window,map=view.data.map
  await save(reserve(profile,view.matchId))
  const id=crypto.randomUUID()
  try{await sdk.act({type:'join',map,kit:before.kit},windowId,id)}
  catch(e){
    if(['TIMEOUT','NETWORK'].includes(e.code)){
      try{await sdk.receipt(id);return}catch{writeError='出发回执未知，请刷新确认';toast(writeError);return}
    }
    if(allowed()&&me.mode==='base')await save(before)
    throw e
  }
}
async function command(key){
  $('#tip').textContent=''
  const [cmd,arg]=key.split(':'),i=Number(arg)
  sound.play('ui')
  if(cmd==='back'){suspend();await sdk.back();return}
  if(cmd==='near'||cmd==='far'){
    zoom=Math.min(1.34,Math.max(.84,zoom+(cmd==='near'?.1:-.1)))
    toast('视图 '+Math.round(zoom*100)+'%');return
  }
  if(cmd==='mute'){toast(sound.mute()?'已静音':'已开启声音');return}
  if(cmd==='sight'){largeSight=!largeSight;toast(largeSight?'准星已放大':'标准准星');return}
  if(cmd==='shake'){toast(feedbackBus.toggle()?'关闭镜头震动':'开启镜头震动');return}
  if(cmd==='close'){hide();return}
  if(['map','guide','bag'].includes(cmd)){popup(cmd);return}
  if(cmd==='route'&&pane==='map'){
    const exit=region(view.data.map).exits[i]
    target=target===exit?null:exit
    renderPopup(true);return
  }
  if(cmd==='retry'){writeError='';readyToSave=false;await loadProfile();return}
  if(cmd==='tab'||cmd==='areas'){tab=cmd==='areas'?5:i;filter=0;sell=false;paint(true);$('.roll').scrollTop=0;return}
  if(cmd==='filter'){filter=(filter+1)%4;paint(true);return}
  if(cmd==='sellmode'){sell=!sell;paint(true);return}
  if(cmd==='inspect')return
  if(!allowed()||!me)return
  if(cmd==='take'){
    const b=view.data.crates.find(b=>b.idx===boxId)
    if(b?.loot?.[i])op('take',b.idx,i,b.rev)
    return
  }
  if(cmd==='drop'){op('drop',view.data.me.kit.bag[i],i);return}
  if(!profile||busy||me.mode!=='base'||writeError)return
  if(pane==='weapon')hide()
  busy=true
  try{
    let n=readKit(profile)
    switch(cmd){
      case 'join':await join();return
      case 'select':await sdk.act({type:'select',map:i},view.window,crypto.randomUUID());return
      case 'skin':n.kit.skin=(n.kit.skin+i+4)%4;break
      case 'stash':stash(n,i);break
      case 'second':equip(n,i,true);break
      case 'equip':equip(n,i);break
      case 'unequip':stash(n,arg);break
      case 'sort':n.store.sort((a,b)=>rarity(b)-rarity(a)||a-b);break
      default:n=transact(n,cmd,i)
    }
    await save(n)
    if(['craft','buy','sell','job','expand','trade'].includes(cmd))toast('已保存　·　余额 '+profile.coins+' 元')
  }catch(e){
    toast(e.message)
    if(['SAVE_CHANGED','NETWORK','TIMEOUT','CONTROL_LOST'].includes(e.code))await loadProfile()
  }finally{busy=false;paint(true)}
}
function snapshot(v){
  if(view&&v.matchId===view.matchId&&v.window<view.window)return
  const changed=view?.matchId!==v.matchId||view?.me.id!==v.me.id,control=view?.canAct!==v.canAct
  if(changed||control){session++;loading=false;revision=0;hide();seq=0;note=0;profile=null;writeError='';readyToSave=false;confirmed=''}
  if(changed||control||view?.data.map!==v.data.map){target=null;stop();feedbackBus.clear()}
  view=v;me=v.data.people.find(p=>p.seat===v.me.seat)
  if(changed||control)aim=me?.a??Math.PI
  const data=v.data,now=performance.now()
  if(data.phase==='raid')remote.receive(data,now)
  if(me){
    seq=Math.max(seq,data.me.seq)
    if(note!==data.me.note){note=data.me.note;toast(data.me.notice)}
    if(!profile&&!loading&&!writeError&&v.canAct)void loadProfile()
    if(v.canAct&&online&&me.mode==='live')motion.receive(data,me,now)
    else if(predicted||keys.size||events.length||fire||tap!==null||input.movement||input.aiming||policy.active())stop()
    else motion.reset()
    if(['out','lost'].includes(me.mode))void checkReturn()
  }
  feedbackBus.receive(data,v.me.seat,performance.now())
  canvas.style.cursor=me?.mode==='live'&&v.canAct&&online?'none':''
  if(!v.canAct||me?.mode!=='live')sight.hidden=true
  $('#loading').hidden=true
  paint()
}
function status(value){
  online=value;$('#network').textContent=value?'':'已断线 · 等待宿主恢复'
  if(!value){stop();sight.hidden=true;canvas.style.cursor=''}
  showControls()
}
const sdk=connect({host,onView:snapshot,onStatus:status})
sdk.connected.catch(e=>fatal(e.message))
function movement(){
  if(input.movement)return input.movement
  const has=k=>Number(keys.has(k))
  return {x:has('KeyD')-has('KeyA'),z:has('KeyS')-has('KeyW'),run:!!(has('ShiftLeft')||has('ShiftRight'))}
}
function send(now){
  if(!allowed()||me?.mode!=='live')return
  const m=movement()
  if(!policy.admit(now,m,fire,aim,send.turn&&!pane,tap!==null||events.length>0))return
  send.turn=false
  const a={type:'move',seq:++seq,...m,a:Math.round((tap??aim)*1000)/1000,fire,tap:tap!==null,op:'',index:0,target:0,rev:0,...events.shift()}
  tap=null
  motion.send(a,now)
  sdk.input(a,crypto.randomUUID()).catch(e=>{if(allowed()&&e.code!=='TIMEOUT')toast(e.message)})
}
let insets
function resize(){
  const css=getComputedStyle(document.body)
  insets={top:parseFloat(css.paddingTop),left:parseFloat(css.paddingLeft),right:parseFloat(css.paddingRight)}
  const r=Math.min(devicePixelRatio,1.5,1900/innerWidth)
  for(const c of [canvas,overlay]){c.width=Math.round(innerWidth*r);c.height=Math.round(innerHeight*r)}
  ctx.setTransform(r,0,0,r,0,0)
  const ratio=Math.min(3,Math.max(1,devicePixelRatio))
  sight.width=sight.height=Math.round(112*ratio)
  pen.setTransform(sight.width/112,0,0,sight.width/112,0,0)
}
function loop(now){
  requestAnimationFrame(loop)
  if(!view||!draw||document.hidden)return
  const base=view.data.phase==='base',dt=Math.min(.05,(now-previous)/1000)
  if(base&&dt<.027)return
  previous=now
  const W=innerWidth,H=innerHeight
  const k=me?.mode==='ready'?view.data.me.kit:profile?.kit||fresh().kit
  const lens=cameraZoom()
  if(mouse)aim=aimAt(mouse,W,H,lens)
  const clock=performance.now()
  send(clock)
  const local=me?.mode==='live'&&view.canAct&&online
  predicted=local?motion.sample(me,clock,aim):null
  const people=base?view.data.people:remote.sample(view.data.people,local?me.seat:0,clock)
  const data={...view.data,people:predicted?people.map(p=>p.seat===me.seat?predicted:p):people}
  const focus=predicted||(me&&['live','down'].includes(me.mode)?data.people.find(p=>p.seat===me.seat):data.people.find(p=>p.mode==='live')||data.people[0])
  const fx=base?null:feedbackBus.frame(now,data)
  const projection=draw({base,fx,kit:k,data,focus,localSeat:local?me.seat:0,time:now/1000,width:W,height:H,rotation,zoom:lens,
    anchor:W<=750&&!(touch&&W>H)?{x:W*(touch?.7:.66),y:H*.19}:{x:W*.226,y:H*.495}})
  if(base)ctx.clearRect(0,0,W,H)
  else hud(ctx,{...view,data},projection,focus,me,target,pane,fx,touch?insets:null)
  drawSight(fx)
}
window.addEventListener('click',e=>{
  const b=e.target.closest('[data-cmd]')
  if(pane&&b?.closest('.buttons'))return
  if(b&&touch&&!pane&&b.dataset.cmd.startsWith('equip:')&&items[+b.dataset.item][1]==='武器'){
    popup('weapon',+b.dataset.cmd.split(':')[1]);return
  }
  if(b){void command(b.dataset.cmd).catch(err=>toast(err.message));return}
  if(e.target.matches('.map')){
    const r=e.target.getBoundingClientRect(),scale=Math.min(r.width/360,r.height/240)
    const x=120+(e.clientX-r.left-r.width/2)/scale,z=-60+(e.clientY-r.top-r.height/2)/scale
    if(x< -60||x>300||z< -180||z>60)return
    target=region(view.data.map).exits.find(([a,b])=>Math.hypot(a-x,b-z)<6)||[x,z]
    renderPopup(true);return
  }
  if(e.target===dialog)hide()
})
function interact(){
  const a=interaction(view.data,me)
  if(!a){toast('靠近容器、电台、倒地队友或撤离点');return}
  if(a.op==='radio'){toast(a.label);return}
  op(a.op,a.target)
  if(a.op==='open')popup('loot',a.target)
}
function quickAction(name){
  if(pane||!allowed()||me?.mode!=='live')return
  if(name==='interact')interact()
  else if(name==='primary'||name==='secondary')op('swap',name==='primary'?1:2)
  else op(name)
  send(performance.now())
}
const motionKeys=new Set(['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight'])
window.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.altKey||!view)return
  if(e.code==='Tab'||e.code==='Space')e.preventDefault()
  if(e.repeat)return
  const option={KeyN:'mute',KeyC:'sight',KeyV:'shake'}[e.code]
  if(option){void command(option);return}
  if(e.code==='Escape'){hide();return}
  if(e.code==='KeyM'){popup('map');return}
  if(e.code==='Tab'&&me?.mode==='live'&&allowed()){popup('bag');return}
  if(!allowed()||me?.mode!=='live'||pane)return
  if(motionKeys.has(e.code)){keys.add(e.code);send(performance.now())}
  const action={KeyF:'interact',Space:'dash',KeyR:'refill',KeyQ:'heal',KeyE:'cell',Digit3:'gel',Digit1:'primary',Digit2:'secondary'}[e.code]
  if(action)quickAction(action)
})
window.addEventListener('keyup',e=>{if(keys.delete(e.code))send(performance.now())})
window.addEventListener('blur',suspend)
window.addEventListener('resize',()=>{
  if(input.movement||input.aiming||drag)suspend()
  resize()
})
window.addEventListener('wheel',e=>{if(view?.data.phase==='raid'&&!pane)zoom=Math.min(1.34,Math.max(.84,zoom-e.deltaY*.0008))})
canvas.addEventListener('pointerleave',e=>{
  if(e.pointerType==='mouse'&&!input.aiming){overField=false;sight.hidden=true}
})
window.addEventListener('pointermove',e=>{
  const role=input.role(e.pointerId)
  if(role){
    const [x,y]=panel.coords(role,e.clientX,e.clientY)
    input.update(e.pointerId,x,y)
    panel.tilt(role,x,y,input.movement?.run)
  }else if(drag?.id===e.pointerId){
    rotation+=(e.clientX-drag.x)*.012;drag.x=e.clientX
  }else if(e.pointerType==='mouse'&&e.target===canvas&&!pane&&!input.aiming&&me?.mode==='live'&&allowed()){
    point(e.clientX,e.clientY)
  }
})
window.addEventListener('pointerdown',e=>{
  sound.unlock()
  if(!touch&&e.pointerType==='touch'){
    touch=true;document.body.classList.add('touch');uiKey=''
    resize();showControls()
  }
  if(e.button!==0||pane)return
  if(view?.data.phase==='base'&&e.target===canvas&&!drag){
    drag={id:e.pointerId,x:e.clientX};canvas.setPointerCapture(e.pointerId);return
  }
  if(me?.mode!=='live'||!allowed())return
  const nav=e.target.closest('.buttons [data-cmd]')
  if(nav&&e.pointerType==='touch'&&!e.isPrimary&&nav.dataset.cmd!=='back'){
    e.preventDefault()
    popup(nav.dataset.cmd);return
  }
  // Touch browsers only synthesize a click for the primary finger. Combat
  // shortcuts must work while the other thumb is already holding a stick.
  const button=e.target.closest('[data-action]')
  if(button){
    e.preventDefault()
    if(!button.disabled)quickAction(button.dataset.action)
    return
  }
  const pad=e.target===canvas?canvas:e.target.closest('.stick')
  if(!pad)return
  const [x,y]=panel.coords(pad.id,e.clientX,e.clientY)
  if(input.start(e.pointerId,pad.id,x,y)){
    pad.setPointerCapture(e.pointerId)
    panel.tilt(pad.id,x,y,input.movement?.run)
  }
})
$('#controls').addEventListener('click',e=>{
  const button=e.target.closest('[data-action]')
  if(button&&!e.detail)quickAction(button.dataset.action)
})
function endPointer(e){
  if(drag?.id===e.pointerId)drag=null
  const role=input.role(e.pointerId)
  if(!role)return
  panel.release(role)
  input.end(e.pointerId,e.type!=='pointerup')
  if(role==='scene'&&e.pointerType!=='mouse')mouse=null
}
for(const type of ['pointerup','pointercancel','lostpointercapture'])window.addEventListener(type,endPointer)
window.addEventListener('pagehide',suspend)
document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend()})
window.addEventListener('contextmenu',e=>{
  e.preventDefault()
  if(e.pointerType==='touch'||pane)return
  const cell=e.target.closest('[data-cmd]')
  if(cell?.dataset.cmd.startsWith('equip:')&&items[+cell.dataset.item][1]==='武器')void command('second:'+cell.dataset.cmd.split(':')[1])
})
tooltip()
resize()
try{draw=scene(canvas);requestAnimationFrame(loop)}catch(e){fatal(e.message);throw e}
