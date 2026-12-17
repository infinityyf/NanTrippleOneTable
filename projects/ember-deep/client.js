import host from '/config.js'
import { connect } from './sdk/client.js'
import { asset } from './sdk/resources.js'
import { session } from './session.js'
import { cards,card,art,thumbnail,coord,goals,hidden,tools,reach,placements,isRoad,toolOptions,shortName,dead,setupFor } from './cards.js'
import { esc,icon } from './icons.js'

const $=id=>document.getElementById(id)
const dialog=$('dialog')
const toolIcons={lantern:'lamp',pickaxe:'pick',cart:'cart'}
const roleName=r=>r==='good'?'淘金者':'破坏者'
function tileImg(id,mode=''){
  const size=mode==='detail'?art:thumbnail
  const options=mode==='lazy'?'loading="lazy" ':mode==='hand'?'fetchpriority="high" ':''
  return '<img class="face'+(id<0?' flipped':'')+'" draggable="false" decoding="async" '+
    options+'data-card="'+Math.abs(id)+'" src="'+asset(size(id))+'" alt="'+esc(card(id).name_zh)+'">'
}
// A failed thumbnail may fall back once, without resending any game action.
document.addEventListener('error',({target:img})=>{
  if(!(img instanceof HTMLImageElement) || !img.dataset.card || !img.isConnected)return
  const id=Number(img.dataset.card)
  if(!img.dataset.fallback){
    img.dataset.fallback='1'
    img.src=asset(img.getAttribute('src')===asset(thumbnail(id))?art(id):thumbnail(id))
  }else img.dataset.failed='1'
},true)
function retryCards(){
  for(const img of document.querySelectorAll('img[data-failed]')){
    delete img.dataset.failed
    delete img.dataset.fallback
    img.src=asset(thumbnail(Number(img.dataset.card)))
  }
}
const name=seat=>esc(view.players.find(p=>p.seat===seat)?.name ?? seat+' 号')
const bySeat=seat=>data.players.find(p=>p.seat===seat)
const seatName=seat=>seat===view.me.seat?'你':name(seat)
const label=id=>({29:'修灯或车',30:'修灯或镐',31:'修镐或车'}[id] ??
  shortName(id).replace('双端','').replace('单口竖向','竖向').replace('单口横向','横向'))
const markup=new Map()
const set=(id,html)=>{ if(markup.get(id)!==html){$(id).innerHTML=html;markup.set(id,html)} }
let view,data,ui,my,selected=-1,flip=false,hiddenRole=false,modal='',timer,live,legalNow=[]
function message(text) {
  clearTimeout(timer)
  $('notice').hidden=false
  $('notice').textContent=text
  timer=setTimeout(()=>$('notice').hidden=true,3600)
}
const active=()=>!!my && ui.writable && data.turn===my.seat && data.phase==='play'
const selectedId=()=>data.hand[selected]
const currentTile=()=>flip?-selectedId():selectedId()
function show(kind,title,html) {
  modal=kind
  $('content').innerHTML=html
  dialog.querySelector('h2').textContent=title
  if(!dialog.open) dialog.showModal()
  $('content').scrollTop=0
}
function close() {modal='';dialog.close();$('content').replaceChildren()}
const actionButton=(k,caption,disabled=false,style='')=>'<button data-cmd="'+k+'" class="'+style+'"'+(disabled?' disabled':'')+'>'+caption+'</button>'
function renderPlayers(){
  const targetCard=card(selectedId())?.meta.tools && active()
  const prev=$('party').querySelector('.members')
  const left=prev?.scrollLeft??0, top=prev?.scrollTop??0
  const list=data.players.map(p=>{
    const target=targetCard && toolOptions(selectedId(),p.broken).length
    const role=p.role && data.phase!=='play'?'<em>'+roleName(p.role)+'</em>':''
    const active=p.seat===data.turn
    const status=Object.entries(toolIcons).map(([k,ico])=>'<i title="'+tools[k]+(p.broken.includes(k)?'损坏':'正常')+'" class="'+(p.broken.includes(k)?'broken':'')+'">'+icon(ico)+'</i>').join('')
    return '<button data-seat="'+p.seat+'" class="member'+(active?' playing':'')+(target?' target':'')+'">'+
      '<b class="badge">'+p.seat+'</b><span class="who"><strong>'+name(p.seat)+(my===p && name(p.seat)!=='你'?' · 我':'')+'</strong><span class="tools">'+status+role+'</span></span>'+
      '<span class="count">'+icon('cards')+p.count+'</span></button>'
  }).join('')
  set('party','<div class="kicker">矿队成员 <span>'+data.players.length+' 人</span></div><div class="members">'+list+'</div>')
  const listEl=$('party').querySelector('.members')
  if(prev!==listEl){
    listEl.scrollLeft=left
    listEl.scrollTop=top
    const focus=listEl.querySelector(targetCard?'.target':'.playing')
    if(focus) {
      const box=listEl.getBoundingClientRect(), item=focus.getBoundingClientRect()
      listEl.scrollBy(Math.min(0,item.left-box.left)+Math.max(0,item.right-box.right),
        Math.min(0,item.top-box.top)+Math.max(0,item.bottom-box.bottom))
    }
  }
}
function renderBoard(){
  const id=selectedId(), interactive=active()
  const cells=data.board.map((placed,p)=>{
    let enabled=false,body='',cls='cell',title=coord(p)
    if(placed===hidden) {
      const peek=data.known.find(k=>k.pos===p)
      cls+=' covered'
      enabled=interactive && id===32
      body='<span class="seal"><b>?</b><small>终点 '+(goals.indexOf(p)+1)+'</small></span>'
      if(peek)body+='<span class="peek">'+icon('eye')+'</span>'
      title+=peek?' 已查看':' 未知终点'
    } else if(placed) {
      cls+=' laid'
      body=tileImg(placed)
      title+=' '+card(placed).name_zh
      enabled=interactive && id===33 && isRoad(placed)
      if(!live[p]) cls+=' isolated'
      if(data.logs[0]?.pos===p && data.logs[0].kind==='place')cls+=' recent'
    } else {
      enabled=interactive && legalNow.includes(p)
      if(enabled) body='<span class="ghost">'+tileImg(currentTile())+'</span><span class="plus">+</span>'
      else body='<span class="coordinate">'+coord(p)+'</span>'
    }
    if(enabled)cls+=' available'
    return '<button class="'+cls+'" data-pos="'+p+'" title="'+title+'" aria-label="'+title+
      (enabled?' 可选择':'')+'"'+(!placed&&!enabled?' disabled':'')+'>'+body+'</button>'
  }).join('')
  set('board',cells)
}
function logList(){
  return data.logs.map(item=>'<li class="'+item.kind+'"><b>'+seatName(item.seat)+'</b> '+esc(item.text)+'</li>').join('')
}
function renderIntel() {
  const myRole=my?(hiddenRole?'查看身份':roleName(my.role)):'旁观席'
  const cfg=setupFor(data.players.length)
  const rolePic=my&&!hiddenRole?tileImg(my.role==='good'?5:6):icon('eye')
  const identity='<div class="identity"><button data-cmd="role" class="portrait">'+rolePic+'</button>'+
    '<div><small>第 '+data.round+' / 3 轮</small><button data-cmd="role" class="identityName">'+myRole+'</button>'+
    '<button data-cmd="purse" class="coins">'+icon('gem')+(my?(hiddenRole?'我的金矿':my.score+' 金'):'观战中')+'</button></div>'+
    (my?actionButton('hide',icon('eye'),false,'hideRole'):'')+'</div>'
  set('intel',identity+'<div class="resources"><span>牌堆 <b>'+data.draw+'</b></span><span>弃牌 <b>'+data.discarded+'</b></span></div>'+
    '<div class="kicker">行动记录 '+actionButton('logs',icon('log'))+'</div><ol>'+logList()+'</ol>'+
    '<div class="bottomLinks">'+actionButton('logs','记录',false,'mobileLog')+actionButton('history','轮次')+
    actionButton('notes','地图'+(data.known.length?' '+data.known.length:''),!my)+'</div>')
  const hide=$('intel').querySelector('.hideRole')
  if(hide)hide.setAttribute('aria-label',hiddenRole?'显示身份和金矿':'隐藏身份和金矿')
  $('intel').title='本轮阵营池有 '+cfg.good_pool+' 张好矮人，'+cfg.bad_pool+' 张坏矮人，其中一张暗置'
}
function hint() {
  if(view.status==='aborted')return '对局已中止'
  if(data.phase==='done')return '三轮结束 · 最高 '+Math.max(...data.players.map(p=>p.score))+' 金'
  if(!ui.online)return '连接已中断，等待房间同步'
  if(ui.syncing)return '出牌已确认，正在同步手牌'
  if(ui.pending)return '正在确认上次操作'
  if(my&&!view.canAct)return '当前设备为只读，可在房间接管席位'
  if(data.phase==='pick')return '剩余 '+data.pool+' 张金矿卡，逆时针挑选'
  if(!active())return my?'等待其他玩家行动':'旁观中 · 手牌和身份已隐藏'
  const id=selectedId()
  if(!id) return my.broken.length?'工具损坏，请修复、打出行动卡或暗弃':'选择手牌，再选择目标'
  if(isRoad(id)){
    if(my.broken.length)return '工具损坏，修好全部工具后才能铺路'
    if(legalNow.length)return '点击亮格铺路 · '+legalNow.length+' 处可放'
    return placements(data.board,-currentTile(),live).length?'当前朝向无位置，旋转后可铺路':'两种朝向均无合法位置，可换牌或暗弃'
  }
  if(id===32)return '选择一个带问号的终点，只有你能看到结果'
  if(id===33)return data.board.some(isRoad)?'选择要移除的坑道':'暂时没有可移除的坑道'
  if(!data.players.some(p=>toolOptions(id,p.broken).length)) return '没有符合条件的工具，可换牌或暗弃'
  return '选择矿队中亮起的玩家'+(card(id).meta.action==='fix_tool'?'，修复一件工具':'，破坏其工具')
}
// Preserve decoded images and pending requests when selecting, rotating or drawing.
// Match duplicates individually and always send the index in the latest personal view.
function updateCards(ids,pick){
  const hand=$('hand')
  const spare=[...hand.querySelectorAll('.card')]
  const buttons=ids.map((id,i)=>{
    const index=spare.findIndex(b=>b.dataset.id===String(id))
    let b
    if(index>=0) b=spare.splice(index,1)[0]
    else{
      b=document.createElement('button')
      b.dataset.id=String(id)
      b.title=card(id).name_zh
      b.innerHTML=tileImg(id,'hand')+'<span>'+esc(label(id))+'</span>'
      b.className='card'+(dead(id)?' dead':'')
    }
    const chosen=!pick && selected===i
    b.dataset.index=String(i)
    b.setAttribute('aria-pressed',String(chosen))
    b.classList.toggle('selected',chosen)
    b.firstChild.classList.toggle('flipped',chosen && flip)
    return b
  })
  hand.querySelector('.rest')?.remove()
  for(const old of spare)old.remove()
  buttons.forEach((b,i)=>{
    if(hand.children[i]!==b)hand.insertBefore(b,hand.children[i]??null)
  })
}
function renderHand(){
  const mine=active(),pick=data.phase==='pick',final=data.phase==='done'
  const caption=final?'终局':data.turn===my?.seat?(pick?'请你选金':'你的回合'):seatName(data.turn)+(pick?' 选金':' 行动')
  const cta=final?actionButton('result','最终排名',false,'primary'):
    ui.pending?actionButton('receipt','查询回执'):ui.syncing&&ui.online?actionButton('refresh','刷新手牌'):
    pick?actionButton('pick','查看分金',false,'primary'):''
  set('turn','<b class="'+(mine?'glow':'')+'">'+caption+'</b><span>'+hint()+'</span>'+cta)
  const ids=pick?data.choices:final?[]:data.hand
  if(!ids.length){
    const rest=final?'本局结束':pick?'淘金者正在依次挑选金矿':my?'手牌已用完，自动跳过':'旁观席不显示玩家手牌'
    if($('hand').firstChild?.className!=='rest' || $('hand').textContent!==rest)
      $('hand').innerHTML='<span class="rest">'+rest+'</span>'
    set('actions','')
    return
  }
  updateCards(ids,pick)
  if(pick){set('actions','');return}
  const id=selectedId()
  set('actions',actionButton('zoom',icon('search')+'<span>详情</span>',!id)+
    actionButton('flip',icon('rota')+'<span>旋转</span>',!isRoad(id))+
    actionButton('discard',icon('trash')+'<span>暗弃</span>',!mine||!id,'danger'))
}
function paint(){
  if(!view)return
  live=reach(data.board)
  legalNow=active() && !my.broken.length && isRoad(selectedId())?placements(data.board,currentTile(),live):[]
  renderHand()
  renderPlayers()
  renderIntel()
  renderBoard()
}

function inspect(id,subtitle='',fromBook=false){
  const c=card(id)
  show('detail',c.name_zh,'<div class="inspect">'+tileImg(id,'detail')+'<article><small>'+esc(c.code)+' · 共 '+c.count+' 张</small><p>'+esc(c.summary)+'</p><b>'+esc(subtitle)+'</b>'+(fromBook?actionButton('atlas','返回图鉴'):'')+'</article></div>')
}
function showAtlas(){
  show('atlas','牌组图鉴 · 36 种 / 110 张','<div class="gallery">'+Object.entries(cards).map(([id,c])=>
    '<button data-art="'+id+'">'+tileImg(id,'lazy')+'<span>'+label(id)+' ×'+c.count+'</span></button>').join('')+'</div>')
}
function showHelp(){
  show('help','玩法说明',`<article>
    <h3>阵营与目标</h3><p>每轮重发身份，多一张暗置。淘金者把左侧梯子连到右侧暗藏金矿的终点，破坏者设法让所有手牌用尽仍找不到金矿。三轮后个人累计金矿最多者获胜，可并列。</p>
    <h3>每回合选一张牌</h3><p>先点手牌，再点发光的格子或队员。可旋转坑道 180°，也可以暗弃一张手牌。未结束时自动补一张，抽完后继续出牌。手牌用完自动跳过。</p>
    <h3>坑道与终点</h3><p>只能在 9 × 5 矿区铺设。与明牌相接的每条边必须路对路、墙对墙，且能沿路走回起点。死路的开口互不连通。接到问号时自动翻开，石头可以继续接路。断路区域会变暗。</p>
    <h3>工具与行动</h3><p>灯、镐子或矿车受损都不能铺路。同种破坏不可叠加。修复牌可帮助自己或他人，双工具牌只修一件。落石移除一张普通坑道，地图私看一处暗置终点。点身份、地图或金矿查看个人信息。</p>
    <h3>分金</h3><p>淘金者胜时抽取与人数相同的金矿卡（上限 9 张），挖通者先选并逆时针传给下一位淘金者，直到选完。破坏者误挖时从其右手的第一位淘金者开始。破坏者胜时，1 人独得 4 金，2 或 3 人各 3 金，4 人各 2 金。没有破坏者又未挖通时无人得分。</p>
    </article>`)
}
function showHistory(){
  const history=data.history.map(h=>'<article><h3>第 '+h.round+' 轮 · '+(h.won?roleName(h.won)+'胜':'无人得分')+'</h3>'+
    '<p>最后行动 · '+name(h.last)+'　暗置身份 · '+roleName(h.spare)+'</p>'+
    h.roles.map((r,i)=>'<span class="chip">'+name(data.players[i].seat)+' · '+roleName(r)+'</span>').join('')+
    '<div class="miniBoard">'+h.board.map(id=>'<div>'+(id===hidden?'?':id?tileImg(id):'')+'</div>').join('')+'</div></article>').join('')
  const cfg=setupFor(data.players.length)
  show('history','轮次记录','<p>本桌 '+data.players.length+' 人 · 每人起手 '+cfg.starting_hand+' 张</p><p>淘金者 '+cfg.good_pool+' 张，破坏者 '+cfg.bad_pool+' 张，随机暗置 1 张。</p>'+(history||'<p>本轮尚未结束。</p>'))
}
function results(){
  const ranks=[...data.players].sort((a,b)=>b.score-a.score)
  show('result','三轮结算','<div class="winners">'+icon('gem')+' '+ranks.filter(p=>p.score===ranks[0].score).map(p=>name(p.seat)).join('、')+' 获胜</div>'+
    ranks.map(p=>'<div class="rank"><span>'+name(p.seat)+'</span><div>'+p.gold.map(id=>tileImg(id)).join('')+'</div><b>'+p.score+' 金</b></div>').join('')+
    '<div class="row">'+actionButton('history','查看每轮阵营')+actionButton('back','返回房间',false,'primary')+'</div>')
}
function pickGold(){
  const list=data.choices.map((id,i)=>'<button data-take="'+i+'">'+tileImg(id)+'<span>'+label(id)+'</span></button>').join('')
  show('pick',list?'请选择一张金矿卡':'淘金者分金中','<p>本轮已找到金矿，'+seatName(data.turn)+'正在挑选。剩余 '+data.pool+' 张。</p>'+
    '<div class="gallery">'+list+'</div>'+actionButton('history','本轮身份'))
}
function chooseSeat(id){
  const p=bySeat(id)
  const choice=active() && selectedId()?toolOptions(selectedId(),p.broken):[]
  if(choice.length===1) return send({type:'tool',target:id,tool:choice[0]})
  const toolButtons=choice.map(t=>'<button class="primary" data-fix="'+id+'" data-tool="'+t+'">修复'+tools[t]+'</button>').join('')
  show('member',view.players.find(x=>x.seat===id).name+' · '+id+' 号席',
    '<p>手牌 '+p.count+' 张 · '+(p.broken.length?'损坏的工具有 '+p.broken.map(k=>tools[k]).join('、'):'工具完好')+'</p>'+
    (toolButtons?'<p>这张牌只能修一件工具。</p><div class="row">'+toolButtons+'</div>':''))
}
function selectCell(pos){
  const placed=data.board[pos]
  if(active()){
    if(legalNow.includes(pos))return send({type:'place',pos,rotation:flip?180:0})
    if(selectedId()===32 && placed===hidden) return send({type:'map',pos})
    if(selectedId()===33 && isRoad(placed)){
      show('fall','移除 '+coord(pos)+' 的坑道？','<div class="inspect">'+tileImg(placed)+'<button class="danger" data-fall="'+pos+'">确认落石</button></div>')
      return
    }
  }
  if(placed===hidden){
    const memory=data.known.find(k=>k.pos===pos)
    if(memory)inspect(memory.id,'你用地图查看过 '+coord(pos))
    else message('暗置终点，使用地图可以秘密查看')
  } else if(placed)inspect(placed,coord(pos)+(live[pos]?' · 与入口相连':' · 已断开'))
}
function send(action){
  if(!ui.writable || my?.seat!==data.turn) return
  if(action.type!=='take'){
    if(!active() || !selectedId())return
    action.index=selected
  }
  close()
  table.send(action)
}
const commands={
  refresh:()=>{retryCards();table.refresh()}, back:()=>table.back(), receipt:()=>table.confirm(), logs:()=>show('logs','行动记录','<ol>'+logList()+'</ol>'),
  flip:()=>{if(isRoad(selectedId())){flip=!flip;paint()}},
  zoom:()=>{if(selectedId())inspect(currentTile())},
  discard:()=>{if(active() && selectedId())show('discard','暗弃这张手牌？','<div class="inspect">'+tileImg(selectedId())+
    '<article><p>只有你知道这张牌的内容。</p>'+actionButton('confirm','确认暗弃',false,'danger')+'</article></div>')},
  confirm:()=>send({type:'discard'}),
  hide:()=>{hiddenRole=!hiddenRole;paint()},
  role:()=>my?inspect(my.role==='good'?5:6,'你的本轮身份'):showHelp(),
  purse:()=>my?show('purse','我的金矿 · '+my.score+' 金','<div class="gallery">'+my.gold.map(id=>'<div>'+tileImg(id)+'</div>').join('')+
    '</div>'+(my.credit?'<p>补足代币 '+my.credit+' 金</p>':'')+(!my.score?'<p>暂未获得金矿。</p>':'')):showHistory(),
  notes:()=>show('notes','地图 · 仅自己可见',data.known.length?'<div class="gallery">'+data.known.map(k=>'<div>'+tileImg(k.id)+'<span>终点 '+coord(k.pos)+'</span></div>').join('')+'</div>':'<p>本轮还没有使用地图。</p>'),
  pick:pickGold, result:results, history:showHistory, atlas:showAtlas,
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('button')
  if(!btn || btn.disabled)return
  const d=btn.dataset
  if(d.cmd)return commands[d.cmd]?.()
  if(d.art)return inspect(Number(d.art),'',true)
  if(!view)return
  if(d.take)return send({type:'take',index:Number(d.take)})
  if(d.fall)return send({type:'fall',pos:Number(d.fall)})
  if(d.fix)return send({type:'tool',target:Number(d.fix),tool:d.tool})
  if(d.seat)return chooseSeat(Number(d.seat))
  if(d.pos)return selectCell(Number(d.pos))
  if(d.index){
    $('notice').hidden=true
    const i=Number(d.index)
    if(data.phase==='pick')return send({type:'take',index:i})
    selected=i===selected?-1:i
    flip=false
    if(selectedId() && isRoad(selectedId()) && !placements(data.board,currentTile(),live).length &&
      placements(data.board,-currentTile(),live).length)flip=true
    paint()
  }
})
$('back').innerHTML=icon('back')+'返回房间'
$('help').innerHTML=icon('book')+'规则'
$('atlas').innerHTML=icon('cards')+'图鉴'
$('help').onclick=showHelp
$('atlas').onclick=showAtlas
$('back').onclick=commands.back
$('close').onclick=close
dialog.oncancel=close
dialog.onclick=e=>{if(e.target===dialog)close()}
document.addEventListener('keydown',e=>{
  if(!dialog.open && view){
    if(e.key==='Escape'){selected=-1;flip=false;paint()}
    if(e.key.toLowerCase()==='r')commands.flip()
  }
})
function draw(next,state){
  if(state.online && !ui?.online)retryCards()
  ui=state
  $('link').textContent=state.online?'已连接':'已断线'
  $('link').classList.toggle('offline',!state.online)
  if(!next)return
  const changed=!view || view.matchId!==next.matchId || view.me.id!==next.me.id || view.me.seat!==next.me.seat
  const newRound=!changed && data.round!==next.data.round
  const moved=changed || view.window!==next.window || next.canAct!==view.canAct || next.status!==view.status
  const newMap=!changed && next.data.lastMap && JSON.stringify(next.data.lastMap)!==JSON.stringify(data.lastMap)
  const enterPick=next.data.phase==='pick' && (changed || data.phase!=='pick'||view.window!==next.window)
  const finished=next.data.phase==='done' && (changed || data.phase!=='done')
  if(changed || (moved&&['discard','fall','member','pick','role','purse'].includes(modal)) || (newRound&&!['atlas','help'].includes(modal)))close()
  if(moved){selected=-1;flip=false}
  view=next
  data=view.data
  my=bySeat(view.me.seat)
  document.body.classList.toggle('watching',!my || data.phase==='done')
  $('back').disabled=false
  paint()
  if(changed)$('notice').hidden=true
  if(finished && my && navigator.userActivation?.hasBeenActive)results()
  else if(newMap && navigator.userActivation?.hasBeenActive)inspect(data.lastMap.id,'你查看了终点 '+coord(data.lastMap.pos)+' · 仅自己可见')
  else if(enterPick && my?.seat===data.turn && ui.writable && navigator.userActivation?.hasBeenActive)pickGold()
  else if(newRound){
    const last=data.history.at(-1)
    message('第 '+last.round+' 轮'+(last.won?' · '+roleName(last.won)+'获胜':' · 无人得分')+'，新一轮已发牌。可在「轮次」查看详情。')
  }
}
const table=session(connect,host,draw,message)
window.addEventListener('pagehide',e=>{if(!e.persisted)table.close()})
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)commands.refresh()
})
