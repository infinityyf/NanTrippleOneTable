import host from '/config.js'
import { contest, digDuration } from './arena.js'
import { modePicker, matchUI } from './arena-ui.js'
import { createGameLogger } from './sdk/log.js'
import { connect } from './sdk/client.js'
import { regions, types, theme, kind, goal, goods, total, fieldReader, SELECT_MAX, fieldWidth, WIDTH, HEIGHT, WAVES, canPass, nextGoal, looks, colors } from './mine.js'
import { board, landscape, deposits, fieldLayout } from './scene.js'
import { jewel, miner } from './paint.js'
import { createStandingsUI } from './standings.js'

import { createResponse } from './response.js'
import { createThrows } from './toss.js'

const response=createResponse(), throws=createThrows(), readField=fieldReader()
const $=id=>document.getElementById(id)
const updateStandings=createStandingsUI($),updateMenu=modePicker($,send)
const surface=$('field'), ctx=surface.getContext('2d')
const background=document.createElement('canvas')
const target=background.getContext('2d')
const terrain=document.createElement('canvas')
const ground=terrain.getContext('2d')
let stretch=1, world=WIDTH, layout=fieldLayout()
let current, mine, names, picture, stamp=0, zone=-1, layer='', lastDraw=-Infinity, muted=false, audio
let connection=true, pending=false, candidate=1, page=0, toastTimer, lastSound=0
const allowed=()=>!!(connection && current?.canAct && mine && current.status==='active' && current.game.realtime===1)
const isHost=()=>allowed() && current.hostSeat===mine.seat
function say(message,ms=2400) {
  clearTimeout(toastTimer)
  $('toast').hidden=!message
  $('toast').textContent=message
  if(message && ms)toastTimer=setTimeout(()=>say(''),ms)
}
function resize() {
  if(!surface.clientWidth||!surface.clientHeight)return
  const width=Math.round(Math.max(840,Math.min(2240,surface.clientWidth*devicePixelRatio)))
  stretch=Math.max(.8,surface.clientHeight/surface.clientWidth*world/HEIGHT)
  const field=surface.getBoundingClientRect()
  const badges=Math.max(0,$('crew').getBoundingClientRect().bottom-field.top)
  layout=fieldLayout(stretch,world,badges*HEIGHT*stretch/field.height)
  for(const [canvas,c] of [[surface,ctx],[background,target]]) {
    canvas.width=width;canvas.height=Math.round(width*HEIGHT*stretch/world)
    c.scale(width/world,width/world)
  }
  // Bound the extra scenery cache to about 4 MiB at any aspect ratio.
  const scale=Math.min(width/world,Math.sqrt(1024*1024/(world*HEIGHT*stretch)))
  terrain.width=Math.ceil(world*scale)
  terrain.height=Math.ceil(HEIGHT*stretch*scale)
  ground.scale(terrain.width/world,terrain.height/(HEIGHT*stretch))
  zone=-1
  layer=''
}
const sizes=new ResizeObserver(resize)
sizes.observe(surface)
sizes.observe($('crew'))
resize()
function animate(now) {
  requestAnimationFrame(animate)
  if(picture && now-lastDraw>=14) {
    lastDraw=Math.max(lastDraw+1000/60,now-5)
    const region=theme(picture.stage)
    // A refill can restore the same item count between two received views.
    const key=picture.objects
    if(region!==zone){
      ground.save()
      landscape(ground,region,layout)
      ground.restore()
      zone=region
    }
    if(key!==layer){
      target.drawImage(terrain,0,0,world,HEIGHT*stretch)
      deposits(target,picture.objects,layout)
      layer=key
    }
    ctx.drawImage(background,0,0,world,HEIGHT*stretch)
    if(picture.status==='map'){
      for(const [i,p] of picture.crew.entries())p.phase=now*.00145+i*.33
    }
    // A view can arrive after the browser timestamps this animation frame.
    // Sample on the same clock as accept() so a fresh track never starts in the future.
    const drawTime=performance.now()
    const lag=picture.status==='dig' && connection ? Math.max(0,drawTime-stamp):0
    board(ctx,picture,mine?.seat,drawTime,lag,layout,response,throws.frame(drawTime,impactSound))
  }
}
requestAnimationFrame(animate)
function wake(){
  if(!muted && window.AudioContext) {
    audio??=new AudioContext()
    if(audio.state==='suspended')audio.resume().catch(()=>{})
  }
}
function chime(f,end,len=.12,shape='sine',delay=0) {
  if(!audio || muted || document.hidden)return
  const osc=audio.createOscillator(), gain=audio.createGain(), at=audio.currentTime+delay
  osc.type=shape;osc.frequency.setValueAtTime(f,at);osc.frequency.exponentialRampToValueAtTime(end,at+len)
  gain.gain.setValueAtTime(.07,at);gain.gain.exponentialRampToValueAtTime(.0001,at+len)
  osc.connect(gain).connect(audio.destination);osc.start(at);osc.stop(at+len)
}
function impactSound(){ chime(158,24,.43,'sawtooth') }
function sound(e) {
  if(e.type==='fire')chime(650,126,.16,'triangle')
  if(e.type==='boom')impactSound()
  if(e.type==='hit')chime(260,430,.08,'square')
  if(e.type==='pay'){chime(760,980);chime(1200,1450,.24,'sine',.087)}
}
function icon(canvas,t) {
  const c=canvas.getContext('2d')
  jewel(c,t,canvas.width/2,canvas.height*.55,canvas.width/79)
}
icon($('blast').querySelector('canvas'),'bomb')
for(const [key,[title,tip]] of Object.entries(goods)) {
  const button=document.createElement('button')
  const img=document.createElement('canvas')
  img.width=img.height=150;icon(img,key)
  const detail=document.createElement('small')
  detail.textContent=tip
  button.id='buy-'+key
  button.append(img,title,detail,document.createElement('b'))
  button.onclick=()=>send('buy',{key})
  $('shelf').append(button)
}
function drawPicker() {
  $('numbers').replaceChildren()
  for(let n=page*10+1;n<=Math.min(SELECT_MAX,page*10+10);n++) {
    const el=document.createElement('button')
    el.textContent=n
    el.classList.toggle('wide',n>=100)
    el.setAttribute('aria-pressed',n===candidate)
    el.onclick=()=>choose(n)
    $('numbers').append(el)
  }
  $('prev').disabled=page===0
  $('next').disabled=(page+1)*10>=SELECT_MAX
  $('chapter').textContent=regions[theme(candidate)]+' · '+types[kind(candidate)]
  $('stage').value=candidate
  $('goal').textContent=contest(current.data)?'首轮采用第 '+candidate+' 关，后五轮为主题矿场':'第 '+candidate+' 关　目标 $'+goal(candidate,current.players.length)
}
function choose(n){
  if(!Number.isInteger(n)||n<1||n>SELECT_MAX)return
  candidate=n;page=Math.floor((n-1)/10);drawPicker()
}
$('pick').onclick=()=>{if(isHost()){choose(current.data.stage);$('picker').hidden=false}}
$('prev').onclick=()=>choose(Math.max(1,candidate-10))
$('next').onclick=()=>choose(Math.min(SELECT_MAX,candidate+10))
$('jump').onsubmit=e=>{e.preventDefault();choose($('stage').valueAsNumber)}
$('cancel').onclick=()=>{$('picker').hidden=true}
$('accept').onclick=()=>{
  if(!$('stage').reportValidity())return
  choose($('stage').valueAsNumber)
  $('picker').hidden=true
  if(current.data.stage!==candidate)send('select',{stage:candidate})
}
const canDress=()=>allowed()&&!pending&&(picture.status==='map'||(picture.status==='shop'&&!mine.ready))
$('dress').onclick=$('redress').onclick=()=>{
  if(!canDress())return
  const tint=colors[picture.crew.findIndex(p=>p.seat===mine.seat)]
  const cards=looks.map((name,i)=>{
    const button=document.createElement('button')
    const portrait=document.createElement('canvas')
    portrait.width=300;portrait.height=300
    miner(portrait.getContext('2d'),150,232,1.64,tint,0,false,i)
    button.append(portrait,name)
    button.dataset.look=i
    button.setAttribute('aria-pressed',String(i===mine.look))
    button.onclick=()=>{
      $('wardrobe').close()
      if(canDress() && mine.look!==i)send('dress',{look:i})
    }
    return button
  })
  $('outfits').replaceChildren(...cards)
  $('wardrobe').showModal()
}
$('keep').onclick=()=>$('wardrobe').close()
$('start').onclick=()=>send('start')
$('finish').onclick=()=>send('finish')
$('ready').onclick=()=>send('ready')
$('leave').onclick=()=>send('leave')
$('back').onclick=$('exit').onclick=()=>sdk.back().catch(e=>say(e.message))
$('rank').onclick=()=>{$('scoreboard').showModal();render()}
$('hide-rank').onclick=()=>$('scoreboard').close()
$('help').onclick=()=>$('guide').showModal()
$('close').onclick=()=>$('guide').close()
$('sound').onclick=()=>{
  muted=!muted
  $('sound').setAttribute('aria-pressed',!muted)
  wake();chime(350,720)
}
function play(type){
  if(!allowed() || picture.status!=='dig' || mine.ready || $('guide').open || $('scoreboard').open)return
  let press
  if(type==='blast'){
    press=throws.start(mine,performance.now())
    if(!press)return
  }else{
    press=response.start(mine,picture.stage,performance.now())
    if(!press)return
    // A batch receipt does not guarantee acceptance. Never replay the input.
    setTimeout(()=>{
      if(response.waiting()===press){press.slow=true;render()}
    },280)
  }
  lastDraw=-Infinity
  send(type,{shot:mine.shot,...(type==='drop'?{sight:press.sight}:{})},press)
  render()
  if(type==='drop')chime(650,126,.16,'triangle')
  else chime(290,640,.16,'triangle')
}
$('blast').onpointerdown=e=>{if(e.button===0&&e.isPrimary)play('blast')}
$('blast').onclick=e=>{if(e.detail===0)play('blast')}
// Fire on contact, even if the player holds the button. Keep keyboard/AT
// activation, but never fire again from the pointer's later click event.
function pressDrop(e){if(e.button===0&&e.isPrimary)play('drop')}
$('drop').onpointerdown=pressDrop
$('drop').onclick=e=>{if(e.detail===0)play('drop')}
surface.addEventListener('pointerdown',pressDrop)
document.addEventListener('pointerdown',wake,{passive:true})
document.addEventListener('keydown',e=>{
  if(e.repeat||e.ctrlKey||e.altKey||e.metaKey)return
  if(e.key==='Escape')$('picker').hidden=true
  if(!$('picker').hidden||$('guide').open||$('formats').open||$('scoreboard').open||picture?.status!=='dig')return
  const drop=['ArrowDown','KeyS','Space'].includes(e.code)
  if(!drop&&!['ArrowUp','KeyW'].includes(e.code))return
  e.preventDefault();wake();play(drop?'drop':'blast')
})
async function send(type,extra={},press) {
  if(!allowed())return
  const action={type,stage:current.data.stage,...extra}
  const map=picture.status==='map', id=crypto.randomUUID()
  if(map) {
    if((type==='dress'?!canDress():!isHost())||pending)return
    pending=true;render()
  }
  const oldWindow=current.window,oldSeat=mine.seat,oldMatch=current.matchId
  try {
    try {
      if(map)await sdk.act(action,oldWindow,id)
      else await sdk.input(action,id)
    } catch(err) {
      if(!['TIMEOUT','NETWORK'].includes(err.code))throw err
      await sdk.receipt(id)
    }
    if(map && current.window===oldWindow)accept(await sdk.refresh())
  } catch(err){
    if(err.code==='STALE_WINDOW' && type==='dress' && map){
      // Other players can confirm a look at the same moment. Retry only
      // rejected changes in the same lobby, never an unconfirmed command.
      try{
        for(let i=0;i<5;i++){
          accept(await sdk.refresh())
          if(!allowed() || current.matchId!==oldMatch || mine.seat!==oldSeat || picture.status!=='map' ||
              picture.stage!==action.stage || mine.look===extra.look)return
          try{
            await sdk.act(action,current.window,crypto.randomUUID())
            return
          }catch(e){if(e.code!=='STALE_WINDOW')throw e}
        }
      }catch(e){err=e}
    }
    if(press && !(type==='blast'?throws:response).cancel(press))return
    if(press)render()
    say(err.code==='NO_RECEIPT'?'操作尚未确认，请检查局面':err.message)
    sdk.refresh().then(accept).catch(()=>{})
  } finally {
    if(map) {pending=false;render()}
  }
}
function render(){
  if(!current)return
  const s=current.data, n=s.stage, active=allowed(), owner=isHost(), map=s.status==='map'
  const seconds=Math.ceil(s.left/1000), cash=total(s), quota=map?goal(n,names.length):s.target
  const ready=s.crew.filter(p=>p.ready).length+'/'+names.length
  const role=!connection?'正在重连':!mine?'旁观中':!current.canAct?'仅观看':!current.hostSeat&&map?'请房主入座':!owner&&map?'等待房主开局':''
  const vs=contest(s)
  $('game').className=s.status
  $('game').dataset.versus=vs
  if(map)updateMenu(s,owner&&!pending)
  else if($('formats').open)$('formats').close()
  $('role').textContent=''
  $('launch').hidden=!map
  $('dress').disabled=$('redress').disabled=!canDress()
  if(!canDress() && $('wardrobe').open)$('wardrobe').close()
  $('level').textContent='第 '+n+' 关'+(stretch>1.25?'\n':' · ')+regions[theme(n)]
  $('timer').textContent=(map||s.status==='count'?digDuration(s)/1000:seconds)+'s'
  $('timer').classList.toggle('urgent',!map && seconds<=10 && s.status==='dig')
  $('totals').hidden=false
  $('money').textContent=(names.length>1?'团队 $':'$')+cash
  $('mark').textContent='目标 $'+quota
  $('bar').max=quota||1;$('bar').value=cash
  if(!map||!owner)$('picker').hidden=true
  if(current.status!=='active')$('guide').close()
  if(map) {
    $('pick').disabled=$('start').disabled=!owner || pending
    const bots=s.crew.filter(p=>p.bot).length
    const roster=bots?(names.length-bots)+' 真人 + '+bots+' AI':names.length+' 人'
    $('mission').textContent=role||roster+' · 合作闯关 · '+types[kind(n)]
    $('start').textContent=owner?'开始探矿':'等待开局'
  }
  const digging=s.status==='dig'
  $('count').hidden=s.status!=='count'
  $('count').textContent=seconds
  $('tools').hidden=!digging
  if(digging) {
    if($('drop').dataset.shot!==String(mine?.shot||0))$('drop').dataset.shot=String(mine?.shot||0)
    const launching=response.waiting()
    $('drop').textContent=launching?.slow?'等待同步':mine?.hook==='in'?'收钩中':launching||mine?.hook==='out'?'放钩中':'放钩 ↓'
    $('drop').disabled=!active||mine.ready||mine.hook!=='aim'||launching
    $('blast').disabled=!active||!mine.load||!mine.bombs||!!throws.waiting()
    $('blast').querySelector('span').textContent='雷管 ×'+(mine?.bombs||0)+' ↑'
    const cleared=canPass(s)
    $('leave').hidden=!owner||vs
    $('leave').disabled=!owner||!cleared
    const buffs=mine?.boosts.map(t=>goods[t][0]).join(' ')
    const progress=(names.length>1?'余额 $'+mine?.cash+' · ':'')+'补矿 '+s.wave+'/'+WAVES
    const notice=cleared?(cash>=quota?'已达标':'高价值矿已收齐')+(owner?' · 可继续挖矿':' · 房主可过关'):
      n>1?'星灯 '+s.stars+'/3':'点矿场或按 ↓ 放钩'
    $('status').textContent=role || progress+'　'+notice+(buffs?'　'+buffs:'')
  }
  const done=s.status==='done'||current.status!=='active', shop=s.status==='shop'&&!done
  updateStandings(s,names,mine?.seat,done)
  $('shade').hidden=!shop&&!done
  $('shop').hidden=!shop
  $('done').hidden=!done
  if(shop) {
    $('shop-title').textContent='矿谷补给站'
    $('purse').textContent=(mine?'我的余额 $'+mine.cash+'　雷管 ×'+mine.bombs:'旁观中')+'　团队 $'+cash
    $('finish').hidden=!owner||vs
    $('ready').disabled=!active||mine.ready
    $('ready').textContent=(mine?.ready?'已准备':'继续探矿')+' '+ready+' · '+seconds+'s'
    for(const {key,price} of s.offers) {
      const b=$('buy-'+key)
      const has=mine?.boosts.includes(key)||(key==='bomb'&&mine?.bombs>=9)
      b.disabled=!active||mine.ready||mine.cash<price||has
      b.querySelector('b').textContent=has?'已购足':'$'+price
    }
    $('nextGoal').textContent='下关 '+types[kind(n+1)]+' · 目标 $'+nextGoal(s,n+1)+' · 增益仅下关有效'
  }
  if(done) {
    $('verdict').textContent=current.status==='aborted'?'对局中止':s.offers.length?'满载而归':'未达目标'
    $('report').textContent='通过 '+s.cleared+' 关 · 余额 $'+cash+' · 目标 $'+quota

  }
  if(vs && current.status!=='aborted')matchUI($,s,mine,names,role,owner,done)
  else{
    $('rank-hint').textContent='按累计采得排名，同额并列。购物只扣余额。对局计时继续。'
    $('status').classList.remove('hot')
  }
}
// Movement-only snapshots still update the canvas. Leave the DOM alone unless
// a displayed value or control actually changed.
function sameHud(a,b,oldNames){
  const prev=a?.data,s=b.data
  if(s.status!=='dig' || prev?.status!=='dig' || s.stage!==prev.stage ||
    a.matchId!==b.matchId || a.me.seat!==b.me.seat || a.canAct!==b.canAct ||
    a.hostSeat!==b.hostSeat || a.status!==b.status ||
    Math.ceil(prev.left/1000)!==Math.ceil(s.left/1000) ||
    s.wave!==prev.wave || s.stars!==prev.stars || s.highLeft!==prev.highLeft)return false
  return s.crew.every((p,i)=>{
    const last=prev.crew[i]
    if(names[i]!==oldNames[i] || last?.seat!==p.seat || last.earned!==p.earned || last.cash!==p.cash)return false
    return p!==mine || (last.shot===p.shot && last.hook===p.hook && last.bombs===p.bombs &&
      !!last.load===!!p.load && last.boosts.length===p.boosts.length)
  })
}
function accept(v){
  if(current && v.matchId===current.matchId && v.window<current.window)return
  const changed=!current || v.matchId!==current.matchId
  const previous=current,oldNames=names
  if(changed){lastSound=0;say('')}
  if(changed || v.me.seat!==current?.me.seat){response.reset();throws.reset()}
  if(v.game.realtime!==1)say('当前大厅不支持实时对局',0)
  stamp=performance.now()
  current=v
  const s=v.data
  if(changed || world!==fieldWidth(s.crew.length)) {
    world=fieldWidth(s.crew.length)
    $('game').dataset.size=s.crew.length
    resize()
  }
  mine=s.crew.find(p=>p.seat===v.me.seat)
  names=s.crew.map(p=>v.players.find(a=>a.seat===p.seat)?.name||'矿工 '+p.seat)
  const map=s.status==='map'
  const objects=readField(s.stage,s.crew.length,map?undefined:s.ore)
  picture=map?{...s,crew:s.crew.map(p=>({...p})),objects,left:digDuration(s)}:{...s,objects}
  const wasWaiting=response.waiting(), throwing=throws.waiting()
  const digging=connection && s.status==='dig' && current.status==='active'
  if(!digging) throws.reset()
  response.sync(connection?picture:null,allowed()?mine.seat:null,stamp)
  for(const e of s.effects) if(e.id>lastSound){
    lastSound=e.id
    if(e.toss || e.after){
      if(digging) throws.confirm(e,s.crew,stamp)
      continue
    }
    if(!changed && e.age<280 && !(e.type==='fire' && mine?.x===e.x && allowed()))sound(e)
  }
  throws.reconcile(allowed()?mine:null,stamp)
  if(wasWaiting!==response.waiting() || throwing!==throws.waiting() || !sameHud(previous,v,oldNames))render()
}
const sdk=connect({host,onView:accept,onStatus:online=>{
  if(connection===online)return
  connection=online;response.reset();throws.reset();render()
  say(online?'':'连接中断，正在重连',0)
}})
createGameLogger({sdk,captureGlobal:true})
sdk.connected.then(()=>sdk.refresh()).then(accept).catch(e=>say(e.message,0))
