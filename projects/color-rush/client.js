import host from '/config.js'
import {bindPlayers} from './identity.js'
import {connect} from './sdk/client.js'
import {asset} from './sdk/resources.js'
import {colors,names,types,title,defaultSet,count,effects,noteEffects,label} from './cards.js'
import {ico,icon,esc,btn,pip,avatar,front,back,badge,describe,layout} from './ui.js'

const $=sel=>document.querySelector(sel)
const table=$('#table'),modal=$('dialog'),overlay=$('#overlay')
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
let view, selected=null, busy=false, online=true, sorted=true, sound=true, drag, timer, modalKind='', warned=false
let motion=!reduced.matches
if(!motion)document.body.classList.add('still')
const can=()=>online&&view?.status==='active'&&view.canAct&&view.me.seat!==null
const mine=()=>view?.me.seat===view?.data.turn
let armed=false
const canPlay=()=>can()&&mine()&&['turn','drawn'].includes(view.data.phase)
const allowed=id=>canPlay()&&view.data.legal.includes(id)
const first=()=>view.me.seat===view.players[0].seat
const person=s=>view.players.find(p=>p.seat===s)
const event=()=>view.data.events.at(-1)
const card=id=>view.data.hand.find(c=>c.id===id)
function notify(str){
  const el=modal.open?(modal.querySelector('.feedback')??modal.appendChild(document.createElement('p'))):$('#toast')
  if(modal.open)el.className='feedback'
  el.textContent=str
  el.classList.add('visible')
  clearTimeout(timer)
  timer=setTimeout(()=>el.classList.remove('visible'),2300)
}
function audio(file){
  if(!sound)return
  const a=new Audio(asset('play/card-'+file+'.ogg'))
  a.volume=.48
  a.play().catch(()=>{})
}
function rect(el){return el?.getBoundingClientRect()}
function fly(face,from,to,ms=320,delay=0,flip=false){
  if(!motion||!from||!to)return
  const el=document.createElement('div')
  el.className='flying'
  el.innerHTML=face
  overlay.append(el)
  const w=to.width,h=to.height
  Object.assign(el.style,{width:w+'px',height:h+'px',left:to.left+'px',top:to.top+'px'})
  const x=from.left+from.width/2-to.left-w/2,y=from.top+from.height/2-to.top-h/2
  const scale=Math.min(from.width/w,from.height/h)
  const spin=flip?'rotateY(100deg)':''
  const anim=el.animate([
    {transform:'translate('+x+'px,'+y+'px) scale('+scale+') rotate(-12deg) '+spin,opacity:.8},
    {transform:'translate('+x*.43+'px,'+(y*.43-35)+'px) scale('+(scale*.4+.67)+') rotate(7deg)',offset:.53},
    {transform:'none'}],{duration:ms,delay,easing:'cubic-bezier(.28,.66,.24,1)'})
  anim.onfinish=()=>el.remove()
}
function spot(seat){
  return rect(seat===view.me.seat?$('.hand .piece:last-child')??$('.self .portrait'):$('[data-player="'+seat+'"] .portrait'))
}
function dealAnimation(){
  if(!motion)return
  const origin=rect($('#stock .back'))
  const cards=[...document.querySelectorAll('.piece,.opponent .back')]
  for(const [i,el] of cards.entries()){
    const dest=rect(el)
    if(!dest?.width)continue
    const delay=i*Math.min(50,1080/cards.length)
    el.animate([{opacity:0},{opacity:0},{opacity:1}],{duration:230,delay,fill:'backwards'})
    fly(back,origin,dest,215,delay)
  }
  audio('shuffle')
}
function pulse(e){
  if(!motion || !['play','signal','agree','challenge','catch'].includes(e.type))return
  const target=e.type==='signal'?document.querySelector('[data-player="'+e.actor+'"] .portrait'):$('#pile')
  const r=rect(target)
  if(!r)return
  const x=r.left+r.width/2,y=r.top+r.height/2
  const count=view.data.result?36:13
  const palette=['#ffce69','#ffdca3','#effff4','#ff8872','#7fe3d5']
  const color={r:'#ff6658',b:'#52bdff',g:'#9be893',y:'#ffdc55'}[e.color??view.data.color]
  for(let i=0;i<count;i++){
    const glint=document.createElement('i')
    glint.className='glint'
    overlay.append(glint)
    const angle=Math.PI*2*(i+.2*Math.random())/count
    const distance=1.25+Math.random()*.75
    const point=k=>'translate('+Math.round(Math.cos(angle)*r.width*.66*k)+'px,'+Math.round(Math.sin(angle)*r.height*.64*k)+'px)'
    Object.assign(glint.style,{left:x+'px',top:y+'px',background:i%3===0&&color?color:palette[i%palette.length]})
    const a=glint.animate([{transform:point(.38)+' scale(0)',opacity:0},{transform:point(1)+' scale(1) rotate(45deg)',opacity:.95,offset:.42},{transform:point(distance)+' scale(.1) rotate(160deg)',opacity:0}],{duration:460+Math.random()*260,delay:e.type==='play'?170:0,fill:'backwards'})
    a.onfinish=()=>glint.remove()
  }
}
function animate(e,from,oldIds){
  pulse(e)
  if(e.type==='deal'||e.type==='next')return dealAnimation()
  if(e.type==='play'){
    const face=$('#pile .face')
    if(motion && from){
      const to=rect(face)
      face.animate([{opacity:0},{opacity:0,offset:.85},{opacity:1}],{duration:290})
      fly(front(e.card),from,to,290,0,e.actor!==view.me.seat)
    }
    audio('place-1')
  }
  if(e.amount){
    const recipient=e.affected??e.target??e.actor
    const fresh=[...document.querySelectorAll('.piece')].filter(el=>!oldIds.has(+el.dataset.card))
    if(fresh.length && $('.hand.scroll'))fresh.at(-1).scrollIntoView({block:'nearest',inline:'center'})
    if(motion)for(const [i,el] of fresh.entries())el.animate([{opacity:0},{opacity:0,offset:.6},{opacity:1}],{duration:325,delay:i*55,fill:'backwards'})
    for(let i=0;i<e.amount;i++){
      const end=rect(fresh[i])??spot(recipient)
      fly(back,rect($('#stock .back')),end,285,i*55,true)
    }
    audio('slide-1')
  }else if(e.type==='agree'){
    fly(back,spot(e.actor),spot(e.target),400)
    fly(back,spot(e.target),spot(e.actor),400)
    audio('fan-1')
  }else if(e.card?.kind==='reverse'||e.type==='signal'){
    if(motion)$(e.card?.kind==='reverse'?'.orbit':'[data-player="'+e.actor+'"]')?.animate(
      e.card?.kind==='reverse'?[{rotate:'-180deg'},{rotate:'0deg'}]:[{scale:1},{scale:1.18},{scale:1}],{duration:450})
    audio('fan-1')
  }
  if(e.signaled||['signal','catch','challenge','agree','decline','accept'].includes(e.type))notify(describe(e,view.players))
}
function update(next){
  if(view?.matchId===next.matchId && next.window<view.window)return
  next=bindPlayers(next,{id:GAME_ID,version:GAME_VERSION})
  if(!next){
    view=undefined
    selected=drag=null
    armed=false
    close()
    overlay.replaceChildren()
    table.innerHTML='<div class="loading">玩家或游戏信息不匹配，请重新进入。<br>'+btn('room','回到房间','gold')+'</div>'
    return
  }
  const changed=!view||view.matchId!==next.matchId||view.me.seat!==next.me.seat||view.window!==next.window||
    view.canAct!==next.canAct||view.status!==next.status||JSON.stringify(view.me)!==JSON.stringify(next.me)||JSON.stringify(view.players)!==JSON.stringify(next.players)
  if(!changed)return
  const old=view,e=next.data.events.at(-1)
  const firstFrame=!old||old.me.id!==next.me.id||old.me.seat!==next.me.seat||old.matchId!==next.matchId
  const recent=!firstFrame && next.window===old.window+1
  const from=recent && e?.type==='play'?(e.actor===old.me.seat?rect($('[data-card="'+e.card.id+'"]')):spot(e.actor)):rect($('#stock'))
  const oldIds=new Set(old?.data.hand.map(c=>c.id))
  const scroll=$('.hand')?.scrollLeft??0
  view=next
  armed=false
  selected=null
  drag=null
  overlay.replaceChildren()
  if(firstFrame || old.canAct!==next.canAct || !['help','history'].includes(modalKind) || next.status!=='active')close()
  render()
  if(!firstFrame && $('.hand') && next.data.round===old.data.round) $('.hand').scrollLeft=scroll
  if(!next.data.set && first() && can())setup()
  if(recent&&e)animate(e,from,oldIds)
  else if(firstFrame && e?.type==='deal' && !old)dealAnimation()
  if(next.data.result)scores()
  else if(next.data.pending&&mine()&&can())respond()
  if(modal.open && modalKind==='history')historyPanel()
}
const sdk=connect({host,onView:update,onStatus:status=>{
  if(online===status)return
  online=status
  if(!status){armed=false;selected=null;close();notify('连接中断，恢复后将自动同步')}
  if(view)render()
  if(status)sdk.refresh().then(next=>{update(next);if(can()&&mine()&&next.data.pending)respond()}).catch(()=>{})
}})
sdk.connected.catch(()=>{table.textContent='连接超时，请从房间重新进入'})
addEventListener('pagehide',e=>{if(!e.persisted)sdk.close()})
addEventListener('resize',layout)
async function act(action) {
  if(!can()||busy)return
  const id=crypto.randomUUID(),win=view.window
  busy=true
  document.body.classList.add('busy')
  try {
    try {await sdk.act(action,win,id)}
    catch(e){
      if(!['NETWORK','TIMEOUT'].includes(e.code))throw e
      let received=false
      for(let i=0;i<3&&!received;i++){
        try{await sdk.receipt(id);received=true}
        catch(err){
          if(!['NO_RECEIPT','NETWORK','TIMEOUT'].includes(err.code))throw err
          await new Promise(resolve=>setTimeout(resolve,400*(i+1)))
        }
      }
      if(!received)notify('提交结果待确认，请先核对记录')
    }
  }catch(e){notify(e.code==='STALE_WINDOW'?'桌面已更新，请重新选择':e.message)}
  finally{
    try{update(await sdk.refresh())}catch{notify('尚未同步，请检查连接')}
    busy=false
    document.body.classList.remove('busy')
  }
}
function header(){
  $('#brand button').innerHTML=ico('room')
  $('#tools').innerHTML=icon('volume',sound?'关闭音效':'打开音效',sound?'volume':'mute')+icon('history','出牌记录','log')+icon('help','操作说明','book')+icon('options','桌面设置','settings')
}
const canArm=()=>canPlay()&&view.data.hand.length===2&&view.data.legal.length>0
const canCatch=()=>can()&&view.data.loose!==null&&view.data.loose!==view.me.seat
function signalButton(){
  if(can()&&view.data.loose===view.me.seat)return btn('signal',ico('bell')+'补报单','declare')
  if(!canArm())return ''
  return '<button class="declare" data-do="arm" aria-pressed="'+armed+'">'+armLabel()+'</button>'
}
const armLabel=()=>armed?ico('check')+'已选报单':ico('bell')+'报单'
function primary(){
  const d=view.data
  if(d.result)return btn('scores','查看结果','gold')
  if(view.me.seat===null)return btn('room','回到房间','gold')
  if(!mine()||!can())return btn('waiting','等待中','gold',true)
  if(d.pending)return btn('respond',d.phase==='challenge'?'回应 +4':'回应换手','gold')
  if(selected!==null)return btn('play','出牌 '+ico('right'),'gold')
  if(d.phase==='drawn')return btn('pass','保留新牌','gold')
  const empty=!d.stock&&d.discard<2
  return btn('draw',empty?'无牌可摸':'摸一张','gold',empty&&d.legal.length>0)
}
function render(){
  header()
  const {data:d,me,players}=view
  const idx=players.findIndex(p=>p.seat===me.seat)
  const order=idx<0?players:[...players.slice(idx+1),...players.slice(0,idx)]
  const item=p=>d.players.find(t=>t.seat===p.seat)
  const opponents=order.map(p=>{
    const n=Math.min(7,item(p).count)
    return '<div class="opponent">'+badge(p,item(p),!d.result&&d.turn===p.seat)+'<div class="fan n'+n+'">'+back.repeat(n)+'</div></div>'
  }).join('')
  table.className=(order.length>3?'many ':'')+(order.length>6?'crowd ':'')+(me.seat===null?'watching':'')
  table.dataset.phase=d.phase
  table.dataset.window=view.window
  const last=event()
  const again=mine()&&d.phase==='turn'&&((last?.actor===me.seat&&last.type==='play'&&last.target)||(['accept','challenge'].includes(last?.type)&&last.target===me.seat))
  const info=!online?'正在重连':view.status==='aborted'?'本桌已中止':d.result?'本局已结束':me.seat===null?'旁观中':!view.canAct?'其他设备正在操作':
    !mine()?esc(person(d.turn).name)+(d.pending?' 正在回应':' 的回合'):
    d.pending?'请你回应':d.phase==='drawn'?'新牌可以出':again?'再次轮到你':d.legal.length?'轮到你了':'没有能接的牌'
  const signal=signalButton()
  const self=idx<0?'':badge(me,item(me),!d.result&&mine())
  const head=btn('help','第 '+d.round+' 局 <span>◆</span> '+(d.set?.extended?'扩展':'基础')+' · '+(d.set?.target?d.set.target+' 分赛':'单局')+' '+ico('down'),'meta')
  const draw=canPlay()&&d.phase==='turn'&&(d.stock>0||d.discard>1||!d.legal.length)
  table.innerHTML=opponents+(d.set?head+
    '<section class="center"><div class="orbit '+(d.direction===1?'':'ccw')+'"><i></i><i></i></div>'+
    '<div class="piles"><div class="stack"><button id="stock" data-do="draw" aria-label="摸一张牌" '+(!draw?'disabled':'')+'>'+back+'</button>'+
    btn('draw','摸牌 <strong>'+d.stock+'</strong>','caption',!draw)+'</div>'+
    '<div class="stack"><button id="pile" aria-label="明牌堆" data-do="pile">'+front(d.top)+'</button>'+
    btn('pile',pip(d.color)+names[d.color]+'色 '+ico('down'),'caption')+'</div></div></section>'+
    '<div class="prompt '+(mine()&&!d.result?'active ':'')+(signal?'calling':'')+'">'+
      '<div role="status"><span>'+info+'</span><small id="hint"></small></div>'+signal+'</div>'+
    '<div class="self">'+self+'</div><div class="hand"></div>'+
    '<div class="actions">'+primary()+(idx<0?'':'<div>'+btn('sort',ico('sort')+'理牌','',!d.hand.length)+(canCatch()?btn('catch','抓漏报','alert'):'')+btn('more',ico('more')+'<span class="sr">更多操作</span>')+'</div>')+'</div>'
    :'<div class="loading">'+(first()&&can()?btn('setup','选择模式并发牌','gold'):'等待首席发牌…')+'</div>')
  if(d.set)drawHand()
  layout()
}
function drawHand(){
  const hand=$('.hand')
  if(!hand)return
  const list=[...view.data.hand]
  if(sorted)list.sort((a,b)=>'rygbx'.indexOf(a.color)-'rygbx'.indexOf(b.color)||types.indexOf(a.kind)-types.indexOf(b.kind))
  hand.innerHTML=list.map(c=>'<button class="piece '+(allowed(c.id)?'legal':canPlay()?'dim':'')+'" aria-label="'+esc(label(c,view.data.set))+'" data-card="'+c.id+'"'+(allowed(c.id)?'':' disabled')+'>'+front(c)+'</button>').join('')
  layout();highlight()
}
function hint(){
  const d=view.data,e=event()
  if(!d.set)return
  const c=card(selected)
  $('#hint').textContent=d.result?'打开记分查看结果':
    can()&&d.loose===view.me.seat?'只剩 1 张，快补报！':
    canArm()?(armed?'出牌时一起报单，再点可取消':'还剩 2 张，出牌前记得报单'):
    canCatch()?person(d.loose).name+' 漏报，可在下一步前指出':
    c?(c.kind==='note'?label(c,d.set):effects[c.kind]??title(c))+' · 再点一次或点明牌打出':
    d.pending&&mine()?'点右下角继续处理':mine()&&d.phase==='drawn'?'仅可出这张新牌，或选择保留':
    canPlay()&&!d.legal.length?'点左侧牌背摸一张':e?.type==='deal'&&mine()?'选择亮起的牌，再点一次或拖到明牌上':
    e?describe(e,view.players):''
}
function highlight(){
  for(const el of document.querySelectorAll('.piece'))el.classList.toggle('selected',+el.dataset.card===selected)
  $('#pile')?.classList.toggle('target',selected!==null)
  const button=$('.actions>button')
  if(button)button.outerHTML=primary()
  hint()
}
function pick(id){
  if(!allowed(id)||busy)return
  if(selected===id)return play()
  selected=id
  highlight()
  audio('slide-1')
}
function play(){
  const c=card(selected)
  if(!c||!allowed(c.id)||busy)return
  const a={type:'play',id:c.id}
  if(armed&&canArm())a.signal=true
  const submit=()=>{
    if(c.color!=='x')return act(a)
    choose(color=>act({...a,color}),c)
  }
  if(c.kind==='swap'&&view.data.hand.length>1){
    const others=view.players.filter(p=>p.seat!==view.me.seat)
    panel('选择换手对象','<p>对方同意后交换余牌。也可以只变色。</p><div class="grid">'+others.map(p=>btn('swapTo',esc(p.name)+' · '+view.data.players.find(t=>t.seat===p.seat).count+' 张')).join('')+'</div>'+btn('onlyColor','只变色','wide'))
    modal.querySelectorAll('[data-do="swapTo"]').forEach((el,i)=>el.onclick=()=>{a.target=others[i].seat;submit()})
    $('[data-do="onlyColor"]').onclick=submit
  }else submit()
}
function close(){modal.close();modalKind=''}
function panel(title,html,kind='other'){
  modalKind=kind
  modal.innerHTML='<div class="dialoghead"><h2>'+title+'</h2>'+icon('close','关闭','cross')+'</div>'+html
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
}
function choose(fn,c){
  const risky=c.kind==='four'&&view.data.hand.some(t=>t.color===view.data.color)
  panel('选择颜色','<p>'+(risky?'手中有'+names[view.data.color]+'牌。若被质疑成功，你将摸 4 张。':esc(label(c,view.data.set))+' · 选择接下来要跟的颜色')+'</p><div class="swatches">'+colors.map(c=>btn('paint',pip(c)+names[c]+'色',c)).join('')+'</div>')
  modal.querySelectorAll('.swatches button').forEach((el,i)=>el.onclick=()=>{close();fn(colors[i])})
}
function playerInfo(seat){
  const p=person(seat),state=view.data.players.find(i=>i.seat===seat)
  panel('玩家信息','<div class="person">'+avatar(p)+'<div><b>'+esc(p.name)+'</b> · '+seat+' 号位<p>玩家 ID　<bdi class="player-id">'+esc(p.id)+'</bdi></p><small>头像编号 '+esc(p.avatar)+' · 平台头像</small></div></div><p>手牌 '+state.count+' 张　累计 '+state.score+' 分</p>'+btn('room','回到房间','wide'))
}
function respond(){
  const d=view.data
  if(!d.pending||!can()||!mine())return
  const {from,prior}=d.pending
  const name=esc(person(from).name)
  const report=d.loose!==null?btn('catch','先指出 '+esc(person(d.loose).name)+' 漏报','wide alert'):''
  if(d.phase==='challenge'){
    panel('接受还是质疑？','<p>'+name+' 打出 +4，选了'+names[d.color]+'色。接受就摸 4 张并跳过。</p>'+
      '<p>如果对方出牌时有'+pip(prior)+names[prior]+'色牌，质疑成功，对方摸 4 张，你继续行动。否则你摸 6 张并跳过。</p>'+
      '<div class="grid">'+btn('challenge','质疑')+btn('accept','接受 +4','gold')+'</div>'+report)
  }else{
    panel('换手请求','<p>'+name+' 有 '+d.players.find(p=>p.seat===from).count+' 张牌，提议和你交换全部手牌。你有 '+d.hand.length+' 张。无论是否交换，接下来跟'+names[d.color]+'色。</p><div class="grid">'+
      btn('decline','谢绝')+btn('agree','同意交换','gold')+'</div>'+report)
  }
}
function notes(d){
  return (d.set?.notes??[]).map((x,i)=>'<p>手写牌 '+(i+1)+' · '+esc(x.label)+' · '+effects[x.effect]+'</p>').join('')
}
function help(){
  const d=view.data
  panel('四色牌桌玩法','<p>先出完手牌的人赢下本局。起牌是一张数字牌，第一局由首席开始，以后每局轮换先手。</p>'+
    '<h3>轮到你时</h3><p>按当前颜色、数字或符号接一张牌。点亮牌再点一次，或拖到中央。也可摸一张，能接就选择打出新牌或保留，否则直接换人。牌堆用完会保留最上方的明牌，洗回其余牌。</p>'+
    '<h3>功能牌</h3><p>跳过让下家停一回合。反转改变方向，双人时跳过对手。+2 让下家摸两张并跳过。罚摸不能叠加，可用牌不足时只摸余下的牌。黑色牌都要先选色。</p>'+
    '<h3>+4 与质疑</h3><p>手里没有当前颜色时可安全使用。下家可以接受并摸四张，或提出质疑。若出牌人当时有该颜色，则由出牌人摸四张，下家正常行动。否则质疑者摸六张。接受或质疑失败均跳过。末牌也须完成罚摸。</p>'+
    '<h3>报单</h3><p>剩两张时点「报单」，出牌时一并声明。漏报可在下一次出牌、摸牌或回应前补报。这期间其他人可以抓漏报，漏报者摸两张。</p>'+
    (d.set?.extended?'<h3>扩展牌</h3><p>换手牌可向一位玩家提议交换全部余牌，对方可以谢绝。你也可以只变色，最后一张换手牌只变色。手写牌按开局选定的效果执行。</p>'+notes(d):'')+
    '<h3>记分</h3><p>对手每剩一张，赢家得一分。'+(d.set?.target?'累计先到 '+d.set.target+' 分获胜。':'这桌只玩一局。')+'无牌可摸且所有人都无法出牌时本局和局，没人加分。</p>'+
    btn('sources','素材与字体授权','wide'),'help')
}
function historyPanel(){
  panel('牌桌记录','<div class="list">'+view.data.events.slice().reverse().map(e=>'<p><em>'+e.no+'</em>'+esc(describe(e,view.players))+'</p>').join('')+'</div>','history')
}
function settings(){
  panel('桌面设置','<p>'+esc(view.game.name)+' · '+esc(view.gameId)+' · v'+esc(view.version)+'</p><div class="grid">'+
    btn('motion',motion?'关闭动画':'开启动画')+btn('volume',sound?'关闭音效':'打开音效')+
    btn('scores','查看记分')+btn('help','查看玩法')+'</div>'+btn('room','回到房间','wide gold'),'settings')
}
function setup(){
  if(!first()||!can()||view.data.set)return
  const cfg=defaultSet
  const fields={hand:'每人起手',numbers:'各色 1–9 每种',zero:'各色 0 每种',actions:'各色功能每种',wild:'变色牌',four:'+4 牌'}
  panel('选择玩法','<div class="tabs">'+btn('base','基础模式')+btn('extra','扩展模式')+'</div>'+
    '<p id="mode"></p><div id="notes">'+[0,1,2].map(i=>'<label><input type="text" placeholder="手写牌 '+(i+1)+'（可选）" maxlength="36"><select aria-label="手写牌 '+(i+1)+' 效果">'+noteEffects.map(k=>'<option value="'+k+'">'+names[k]+'</option>').join('')+'</select></label>').join('')+'</div>'+
    '<label class="goal">赛制<select name="target"><option value="0">单局</option><option value="30">累计 30 分</option><option value="100">累计 100 分</option></select></label>'+
    '<details><summary>调整牌组和起手张数</summary><div class="form">'+
    Object.entries(fields).map(([k,v])=>'<label>'+v+'<input required name="'+k+'" type="number" min="'+(k==='hand'?2:0)+'" max="'+(k==='hand'?20:8)+'" value="'+cfg[k]+'"></label>').join('')+
    '</div></details><small id="total"></small>'+btn('deal','发牌','gold wide'),'setup')
  let extended=false
  function read(){
    const set={extended,target:Number($('[name="target"]').value),notes:extended?[...modal.querySelectorAll('#notes label')].map(el=>({label:el.querySelector('input').value.trim(),effect:el.querySelector('select').value})).filter(x=>x.label):[]}
    for(const key in fields)set[key]=Number(modal.querySelector('[name="'+key+'"]').value)
    return set
  }
  const show=()=>{
    $('#notes').hidden=!extended
    $('#mode').textContent=extended?'加入 1 张换手牌。填写牌名并选效果，每填写一行加入 1 张手写牌。':'按颜色、数字或符号接牌，先出完手牌获胜。'
    for(const b of modal.querySelectorAll('.tabs button'))b.classList.toggle('on',extended===(b.dataset.do==='extra'))
    const s=read(),n=count(s)
    const error=n<=s.hand*view.players.length?'牌数不够，请减少起手牌或增加牌数':!s.numbers&&!s.zero?'请保留数字牌':''
    $('#total').textContent=error||'共 '+n+' 张 · '+view.players.length+' 人 · 每人 '+s.hand+' 张'
    modal.querySelector('[data-do="deal"]').disabled=!!error
  }
  for(const b of modal.querySelectorAll('.tabs button'))b.onclick=()=>{extended=b.dataset.do==='extra';show()}
  for(const el of modal.querySelectorAll('input'))el.oninput=show
  modal.querySelector('[data-do="deal"]').onclick=()=>{
    if([...modal.querySelectorAll('input')].every(i=>i.reportValidity()))act({type:'deal',set:read()})
  }
  show()
}
function scores(){
  const d=view.data,r=d.result,final=d.phase==='finished'
  const subtitle=r?r.winner?esc(person(r.winner).name)+' 出完手牌，赢得 '+r.points+' 分':'无牌可接，本局和局':d.set?.target?'累计先到 '+d.set.target+' 分获胜':'对手每剩一张牌，赢家得一分'
  panel(final?'本桌结算':r?'第 '+d.round+' 局结束':'桌上记分','<p>'+subtitle+'</p>'+
    '<div class="ledger">'+[...d.players].sort((a,b)=>b.score-a.score).map(p=>'<label>'+esc(person(p.seat).name)+' · 余 '+p.count+' 张<strong>'+p.score+' 分</strong></label>').join('')+
    '</div>'+(r&&!final?(first()&&can()?btn('next','开始下一局','gold wide'):'<p>等待首席开始下一局</p>'):'')+btn('room','回到房间',final?'gold wide':'wide'),'scores')
}
function more(){
  panel('牌桌信息','<div class="grid">'+btn('scores','记分')+btn('help','查看玩法')+btn('history','出牌记录')+btn('options','桌面设置')+'</div>'+notes(view.data))
}
function sort(){
  const pos=new Map([...document.querySelectorAll('.piece')].map(el=>[el.dataset.card,rect(el)]))
  sorted=!sorted
  drawHand()
  if(motion)for(const el of document.querySelectorAll('.piece')){
    const old=pos.get(el.dataset.card),now=rect(el)
    el.animate([{translate:(old.left-now.left)+'px '+(old.top-now.top)+'px'},{translate:'0 0'}],{duration:260})
  }
  audio('fan-1')
  notify(sorted?'已按颜色整理':'已恢复摸牌顺序')
}
const commands={
  room:()=>{close();sdk.back().catch(e=>notify(e.message))},close,help,history:historyPanel,more,options:settings,
  draw:()=>act({type:'draw'}),setup,sort,scores,respond,play,
  arm:()=>{
    if(busy||!canArm())return
    armed=!armed
    const control=$('[data-do="arm"]')
    control.setAttribute('aria-pressed',String(armed))
    control.innerHTML=armLabel()
    hint()
  },
  pile:()=>{
    if(selected!==null)return play()
    const c=view.data.top
    panel('当前明牌','<div class="inspect">'+front(c)+'</div><p>'+esc(label(c,view.data.set))+' · 跟'+names[view.data.color]+'色</p>')
  },
  volume:()=>{sound=!sound;header();if(sound)audio('place-1');if(modalKind==='settings')settings()},
  motion:()=>{motion=!motion;document.body.classList.toggle('still',!motion);settings()},
  sources:()=>panel('素材信息','<p>VerzatileDev · 4 Colour Cards<br>Kenney · Casino Audio / Board Game Icons<br>ambientCG · Fabric 030<br>以上素材均为 CC0</p><p>平台头像 · Phosphor Icons</p><pre>'+esc(ICON_LICENSE)+'</pre><pre>'+esc(FONT_LICENSE)+'</pre>')
}
for(const type of ['pass','signal','catch','challenge','accept','agree','decline','next'])commands[type]=()=>{close();act({type})}
document.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(!view&&b?.dataset.do!=='room')return
  if(!b){if(!modal.open && selected!==null){selected=null;highlight()}return}
  if(b.disabled)return
  if(b.dataset.do)return commands[b.dataset.do]?.()
  if(b.dataset.player)return playerInfo(+b.dataset.player)
  if(b.dataset.card!==undefined && !warned)pick(+b.dataset.card)
})
modal.addEventListener('click',e=>{if(e.target===modal){
  const r=rect(modal)
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()
}})
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!modal.open&&selected!==null){selected=null;highlight()}
})
table.addEventListener('pointerdown',e=>{
  warned=false
  const b=e.target.closest('.piece')
  if(!b||b.disabled||!canPlay()||busy||e.button!==0)return
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,el:b,r:rect(b)}
  b.setPointerCapture(e.pointerId)
})
table.addEventListener('pointermove',e=>{
  if(!drag||drag.id!==e.pointerId)return
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y
  if(!drag.ghost&&Math.hypot(dx,dy)>10){
    if(e.pointerType==='touch' && Math.abs(dx)>Math.abs(dy) && $('.hand.scroll'))return
    warned=true
    drag.ghost=document.createElement('div')
    drag.ghost.className='flying'
    drag.ghost.innerHTML=front(card(+drag.el.dataset.card))
    overlay.append(drag.ghost)
    Object.assign(drag.ghost.style,{width:drag.el.offsetWidth+'px',height:drag.el.offsetHeight+'px'})
    drag.el.classList.add('moving')
  }
  if(!drag.ghost)return
  const r=rect($('#pile'))
  drag.over=e.clientX>r.left-36&&e.clientX<r.right+36&&e.clientY>r.top-36&&e.clientY<r.bottom+36
  $('#pile').classList.toggle('target',drag.over)
  drag.ghost.style.transform='translate('+(e.clientX-drag.el.offsetWidth/2)+'px,'+(e.clientY-drag.el.offsetHeight/2)+'px) rotate(4deg)'
})
function release(e){
  const d=drag
  drag=null
  if(!d?.ghost)return
  const origin=rect(d.ghost)
  d.ghost.remove()
  d.el.classList.remove('moving')
  if(d.over&&e.type==='pointerup'){selected=+d.el.dataset.card;play()}
  else fly(d.el.innerHTML,origin,d.r,180)
  highlight()
  setTimeout(()=>warned=false,0)
}
table.addEventListener('pointerup',release)
table.addEventListener('pointercancel',release)
header()
