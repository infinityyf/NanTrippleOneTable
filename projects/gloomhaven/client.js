import {root,mount,btn,img,face,avatar,icon,show,esc} from './ui.js'
import {classes,scenarios,roles,shop,goals,quests,ai,aiText,slots,groupNames} from './catalog.js'
import {cards,handFor,halfText,conditions,elements,basic} from './cards.js'
import {unavailable,objective} from './objective.js'
import {asset} from './sdk/resources.js'

let t,v,phase,leader,enabled,hero,mine,focus,section='market',picked=[],selectedGoal,slot,element,zoom=1,previous=''
const phases={recruit:'组建小队',town:'幽港城',deploy:'选择起点',plan:'秘密选牌',turn:'行动阶段',rest:'轮末休整',report:'剧本结算',over:'远征结束'}
const number=n=>String(n).padStart(2,'0')
const scenario=()=>scenarios[t.id-1]
const me=()=>v.me.seat
const heroOf=id=>t.units.find(u=>u.id===id)
const cname=seat=>esc(v.players.find(p=>p.seat===seat)?.name||'旁观者')
const act=(text,cmd,cls='',off=false)=>btn(text,cmd,cls,off||!enabled)
const thumb=(id,name)=>btn(face(id,name),'view-face:'+id,'thumb')
const heading=(small,title,sub='')=>'<small>'+small+'</small><h2>'+title+'</h2><p>'+sub+'</p>'
const bar=()=>'<header><strong>幽港迷城</strong><span>'+phases[phase]+'</span><div class="grow"></div>'+(!me()?'<em>旁观中</em>':'')+btn('剧本图鉴','view-book')+btn('规则','view-help')+btn('回房','back')+'</header>'
const unitTitle=h=>avatar(h)+'<span><b>'+h.name+'</b><small>'+cname(h.seat)+'</small></span>'
const roster=()=>'<div class="team">'+t.units.filter(h=>h.code).map(h=>btn(unitTitle(h)+'<span class="end">'+(h.dead?'力竭':phase==='town'?(h.ready?'已就绪':h.gold+' 金'):'♥ '+h.hp+'/'+h.max)+'<small>'+(phase==='town'?'等级 '+h.level:'手牌 '+h.counts[0])+'</small></span>','hero:'+h.id,'unit '+(h.id===hero?.id?'selected':''))).join('')+'</div>'
function recruitment(){
 const open=Array.from({length:t.size},(_,i)=>i).filter(i=>!heroOf('h'+i))
 const canPick=open.some(i=>v.players[i%v.players.length].seat===me())
 return '<section class="home"><div class="heroart">'+img('boot/cover.webp','幽港迷城')+'</div><div class="recruit"><div class="row"><div>'+
 heading('佣兵公会　 /　'+t.units.length+' / '+t.size,'招募你的佣兵',canPick?'选择一名职业加入小队。每种职业限一名。':'等待其他佣兵加入。')+'</div>'+
 (leader&&!t.units.length?'<div class="row sizes">'+[2,3,4].filter(n=>n>=v.players.length).map(n=>act(n+' 人','size:'+n,t.size===n?'selected':'')).join('')+'</div>':'')+
 '</div><div class="portraits">'+classes.slice(0,6).map((c,i)=>{
 const h=t.units.find(u=>u.code===c.code)
 return act(avatar(c)+'<div><b>'+c.name+'</b><p>'+roles[i]+'</p><span>♥ '+c.hp[0]+'　手牌 '+c.hand+'</span>'+(h?'<em>'+cname(h.seat)+'</em>':'')+'</div>','class:'+c.code,'portrait',!!h||!canPick)
 }).join('')+'</div><footer>'+(v.players.length===1?'单人分控全队，怪物与陷阱等级 +1。':'每名玩家依照席位顺序分控角色。')+' 初版规则测试 · 先从黑冢出发，部分剧本仅开放练习。</footer></div></section>'
}
function questOptions(h,isGoal=false){
 return '<div class="options">'+(isGoal?h.goalOptions:h.questOptions).map(i=>{
  const g=goals[i]
  return act('<b>'+(isGoal?g.name+'　'+'✓'.repeat(g.marks):'任务 '+(510+i))+'</b><p>'+(isGoal?g.text:quests[i])+'</p>','goal:'+i,i===selectedGoal?'selected':'')
 }).join('')+'</div>'
}
function market(h){
 return '<div class="shop">'+shop.map(it=>{
  const own=h.bag.includes(it.id),worn=h.items.includes(it.id)
  const left=it.count-t.units.filter(v=>v.bag?.includes(it.id)).length
  return '<article>'+thumb('item'+it.id,it.name)+'<div><b>'+it.name+'</b><small>'+slots[it.slot]+' · 余 '+left+'</small><p>'+it.desc+'</p>'+
   (own&&h.seat===me()?act(worn?'卸下':'装备','equip:'+it.id,worn?'selected':'',h.ready):'')+
   (h.seat===me()?act(own?'出售 · '+Math.floor(it.cost/2)+' 金':'购买 · '+it.cost+' 金',(own?'sell':'buy')+':'+it.id,own?'selected':'',h.ready||(!own&&(!left||h.gold<it.cost))):'')+'</div></article>'
 }).join('')+'</div>'
}
function hand(list,mode='pick',chosen=picked){
 return '<div class="hand">'+list.map(id=>{
  const c=cards[id],i=chosen.indexOf(id)
  return '<div class="card">'+(mode?act(face(id,c.name)+(i>=0?'<em>'+(mode==='pick'?i+1:'已选')+'</em>':''),mode+':'+id,i>=0?'selected':''):face(id,c.name))+btn(c.name+' ⤢','view-face:'+id,'zoom')+'</div>'
 }).join('')+'</div>'
}
function town(){
 const h=hero
 const chosen=scenario()
 const can=leader&&!t.units.some(v=>v.ready)
 const diff=['简单','普通','困难','极难']
 return '<section class="town"><aside>'+heading('城镇繁荣进度　'+t.prosperity,'幽港城','买入的物品优先装备，部位已占用时收入背包。'+(t.achievements.length?' 小队成就 · '+t.achievements.map(k=>({'first-steps':'初试身手','jekserahs-plans':'婕克瑟拉的计划'}[k]||'新成就')).join('、'):''))+roster()+
 '<div class="route">'+heading(t.practice?'战术练习':'战役行程','第 '+number(t.id)+' 关 · '+chosen.name,objective(t.id,t.size))+
 (can?'<div class="row">'+diff.map((d,i)=>act(d,'diff:'+i,i===t.difficulty+1?'selected':'')).join('')+'</div>'+btn('选择剧本','view-book'):'')+'</div></aside>'+
 '<div class="townbody">'+(h?'<div class="row">'+heading(h.gold+' 金　·　经验 '+h.totalXP+'　·　目标勾 '+h.marks,h.name,'已带 '+h.kit.length+' / '+h.handLimit+' 张牌　'+h.items.map(i=>shop[i-1].name).join('、'))+
 (h.progress?.done&&!h.ready?btn('宣布退休','view-retire','primary'):act(h.ready?'取消准备':'准备出发','ready','primary',!h.ready&&((h.quest==null&&selectedGoal==null)||h.kit.length!==h.handLimit)))+'</div>'+
 (h.progress?'<p>个人任务　'+quests[h.quest]+'　'+h.progress.text+'　·　传承专长 '+h.legacy+'（专长效果待接入）</p>':'')+
 (!h.ready&&h.quest==null?'<h3>选择一项个人任务</h3>'+questOptions(h):'')+
 '<nav>'+btn('初始商店','tab:market',section==='market'?'selected':'')+btn('整理手牌','tab:kit',section==='kit'?'selected':'')+act(h.donated?'已捐赠':'圣所捐赠 · 10 金','donate','',h.ready||h.donated||h.gold<10)+'</nav>'+
 (section==='market'?market(h):hand(handFor(h.code),h.ready?'':'kit',h.kit)):'<h2>等待小队出发</h2>')+
 '<footer>捐赠可使下一关获得两张祝福。当前未包含城镇、道路事件及高等级卡组。</footer></div></section>'
}
function board(){
 const cells=t.cells
 if(!cells.length)return ''
 const x=c=>(c.q+c.r/2)*84,y=c=>c.r*72.75
 const xx=cells.map(x),yy=cells.map(y),left=Math.min(...xx)-48,top=Math.min(...yy)-54
 const W=Math.max(...xx)-left+48,H=Math.max(...yy)-top+54
 const points='0,-47 41,-23.5 41,23.5 0,47 -41,23.5 -41,-23.5'
 const tile={d:'door-stone',o:'obstacle-boulder-1',f:'difficult-terrain-water',h:'hazard-thorns',t:t.id===2?'trap-bear':'trap-spike',c:'treasure-chest',s:'starting-location'}
 const floors=[...new Set(cells.map(c=>c.room))].map(room=>{
  const group=cells.filter(c=>c.room===room&&c.t!=='d'&&!['stone','wooden','corridor','dark-fog','light-fog'].includes(c.obj))
  if(!group.length)return ''
  const rot=group[0].rotation,src=asset('play/map_tiles/'+group[0].tile+'.png')
  const X=group.map(x),Y=group.map(y),cx=(Math.min(...X)+Math.max(...X))/2,cy=(Math.min(...Y)+Math.max(...Y))/2
  const rad=-rot*Math.PI/3
  const width=2*Math.max(...group.map(c=>Math.abs((x(c)-cx)*Math.cos(rad)-(y(c)-cy)*Math.sin(rad))))+128
  const height=2*Math.max(...group.map(c=>Math.abs((y(c)-cy)*Math.cos(rad)+(x(c)-cx)*Math.sin(rad))))+154
  return '<clipPath id="tile'+room+'">'+group.map(c=>'<polygon transform="translate('+x(c)+' '+y(c)+')" points="'+points+'"/>').join('')+'</clipPath><g clip-path="url(#tile'+room+')"><image href="'+src+'" width="'+width+'" height="'+height+'" x="'+(-width/2)+'" y="'+(-height/2)+'" transform="translate('+cx+' '+cy+') rotate('+rot*60+')" preserveAspectRatio="none"/></g>'
 }).join('')
 const src=(path,w=74)=>'<image href="'+asset(path)+'" x="'+(-w/2)+'" y="'+(-w/2)+'" width="'+w+'" height="'+w+'"/>'
 return '<div class="viewport"><svg role="group" aria-label="六角战场" viewBox="'+[left,top,W,H].join(' ')+'" width="'+zoom*100+'%" height="'+zoom*100+'%"><defs><clipPath id="head"><circle r="30"/></clipPath></defs>'+floors+
 cells.map(c=>{
  const u=t.units.find(w=>!w.dead&&w.pos===c.k),choice=t.choices.findIndex(a=>a.k===c.k)
  const start=phase==='deploy'&&c.t==='s'&&!u&&hero&&!hero.pos
  const image=c.t==='o'&&['altar','crystal','barrel','crate','pillar','rock-column','stalagmites','totem','table','sarcophagus','tree','stump','fountain','shelf','bush','nest','mirror','cabinet'].includes(c.obj)?'obstacle-'+c.obj:c.t==='d'&&['wooden','dark-fog','light-fog'].includes(c.obj)?'door-'+c.obj:c.t==='h'&&c.obj==='hot-coals'?'hazard-hot-coals':tile[c.t]
  const cmd=start?'spot:'+c.k:choice>=0?'execute:'+choice:u?'view-unit:'+u.id:'view-tile:'+c.t
  return '<g role="button" tabindex="0" aria-label="'+(u?u.name+' ':'')+(start?'起点 ':choice>=0?t.choices[choice].label+' ':'地格 ')+c.k+'" data-click="'+cmd+'" transform="translate('+x(c)+' '+y(c)+')" class="hex '+(choice>=0||start?'valid ':'')+(slot===c.k?'spot ':'')+(u?.enemy?'foe ':'')+(u?.elite?'elite ':'')+(u&&u.id===t.actor?'acting':'')+'"><polygon points="'+points+'"/>'+
   (image?src('play/overlays/'+image+'.png',72):'')+(c.coins?src('play/overlays/treasure-coin.png',52):'')+
   (u?'<circle r="31"/><g clip-path="url(#head)">'+src(u.npc?'play/icons/actions/heal.png':'play/'+(u.enemy?'foe/'+u.kind:'hero/'+(u.code||'TI').toLowerCase())+'.png',64)+'</g><rect x="-23" y="19" width="46" height="18" rx="4"/><text y="33">'+u.hp+'/'+u.max+'</text><text class="badge" y="-22">'+(u.elite?'★':'')+(u.enemy?u.number:u.name)+'</text>':'')+
   (c.claw||u?.claw?'<text y="-5">巨钳</text>':'')+(c.locked&&c.t==='d'?'<text y="6">锁</text>':'')+(choice>=0&&!u?'<text y="5">'+(t.choices[choice].cost||'＋')+'</text>':'')+'</g>'
 }).join('')+'</svg></div><div class="tools">'+btn('−','smaller')+btn('适应','fit')+btn('＋','larger')+btn('战报','view-log')+'</div>'
}
function items(h,allowed){
 return h.items.filter(i=>allowed.includes(i)&&!h.spent.includes(i)).map(i=>act(shop[i-1].name,'item:'+i,'',i===13&&!h.discard.length)).join('')
}
function control(h){
 if(!h)return '<p>旁观中 · 等待小队决定</p>'
 const header='<div class="row">'+unitTitle(h)+'<b>♥ '+h.hp+' / '+h.max+'</b></div>'
 if(h.dead)return header+'<p>已力竭</p>'
 if(phase==='deploy')return header+(h.pos?'<p>等待队友部署</p>':'<h3>选择战斗目标与起点</h3>'+questOptions(h,true)+act('部署到选中格','deploy','primary',!slot||selectedGoal==null))
 if(phase==='plan')return header+(h.plan?'<p>已密选，等待其他角色。</p>':'<p>点选下方两张牌。第 1 张决定先手，行动时再决定上下半。</p><div class="row">'+act('锁定双牌'+(picked.length?' · '+cards[picked[0]].init:''),'plan','primary',picked.length!==2)+act('长休 · 99','long','',h.discard.length<2)+'</div>')
 if(phase==='rest')return header+(h.decision?'<p>等待其他角色休整。</p>':h.shortCard?'<p>短休将丢失「'+cards[h.shortCard].name+'」</p>'+act('接受','accept','primary')+act('失去 1 生命改抽一次','redraw','',h.hp<2):'<p>可以随机丢失一张弃牌，回收其余弃牌。</p>'+act('短休','short')+act('不休息','continue','primary'))
 if(h.id!==t.actor)return header+'<p>等待 '+(heroOf(t.actor)?.name||'怪物')+' 行动</p>'
 if(t.hit)return header+heading('来自'+esc(t.hit.from),'受到 '+t.hit.amount+' 点伤害','可丢失 1 张手牌或 2 张弃牌抵消伤害，附加状态仍生效。')+
 act('承受伤害','take','primary')+act('丢牌抵消','block','',!(picked.length===1&&h.hand.includes(picked[0])||picked.length===2&&picked.every(x=>h.discard.includes(x))))+
 (t.hit.attack&&h.items.includes(8)&&!h.spent.includes(8)?act('使用盾牌','shield'):'')
 if(t.defend)return header+'<h3>即将受到攻击</h3>'+act('皮甲 · 给予劣势','armor','primary')+act('保留皮甲','pass')
 const gear='<nav>'+items(h,[5,12,13])+'</nav>'
 if(h.rest)return header+(h.discard.length?'<h3>长休 · 选择一张弃牌丢失</h3>':act('长休 · 治疗并刷新装备','rest','primary'))+gear
 if(t.action){
  const a=t.action,f=a.basic?basic[a.side]:cards[a.card].halves[a.side]
  return header+heading(cards[a.card].name+' · '+(a.side?'下半':'上半'),['攻击','移动','治疗','拾取'][['attack','move','heal','loot'].indexOf(f.steps[a.index].type)]||'执行能力',halfText(f))+
   (t.choices.some(c=>c.k)?'<p class="gold">在地图上选择高亮目标。</p>':'')+
   t.choices.map((c,i)=>!c.k?act(c.label,'execute:'+i,'primary'):'').join('')+
   act(t.choices.length?'结束此能力':'下一步','execute:-1')+gear
 }
 if(h.played.length===2)return header+gear+act('结束回合','end','primary')
 return header+h.plan.filter(id=>!h.played.some(p=>p[0]===id)).map(id=>'<h3>'+cards[id].name+'</h3>'+cards[id].halves.map((f,i)=>{
  if(h.played.some(p=>p[1]===i))return ''
  const code=':'+id+':'+i
  return '<div class="half">'+act((i?'下半　':'上半　')+halfText(f),'skill'+code,'skill')+
   t.elements.map((n,j)=>n&&(f.consume===j||f.consume===-1)?act('消耗'+elements[j],'infuse'+code+':'+j):'').join('')+
   act(basic[i].text,'basic'+code)+act('放弃','skip'+code)+'</div>'
 }).join('')).join('')+gear
}
function battle(){
 const h=hero,icons=['fire','ice','air','earth','light','dark']
 const aiCards=Object.entries(t.revealed).map(([g,i])=>btn(groupNames[g]+' '+ai[g][i][0]+(ai[g][i][3]?.review?' ※':''),'view-face:'+g+i)).join('')
 const foot=!h?'':phase==='plan'&&!h.plan?hand(h.hand):phase==='turn'&&t.hit&&h.id===t.actor?'<h3>手牌</h3>'+hand(h.hand)+'<h3>弃牌</h3>'+hand(h.discard):phase==='turn'&&h.rest&&h.id===t.actor?hand(h.discard,'rest'):phase==='turn'&&h.plan?hand(h.plan,''):''
 return '<section class="fight"><div class="field"><div class="row"><div><small>第 '+number(t.id)+' 关 · '+(t.practice?'战术练习':'战役')+'　/　怪物等级 '+t.monsterLevel+'</small><h2>'+scenario().name+'　'+(t.turn?'第 '+t.turn+' 轮':'出发')+'</h2><span>'+objective(t.id,t.size)+(t.id===3?' · 已击杀 '+t.kills:t.spirits?' · 幽魂已出现':'')+'</span></div><div class="elements">'+icons.map((i,j)=>'<span class="e'+t.elements[j]+'">'+icon('elements/'+i)+'<small>'+elements[j]+['','弱','强'][t.elements[j]]+'</small></span>').join('')+'</div></div>'+
 '<div class="arena">'+board()+'</div><nav>'+aiCards+(h?btn('我的牌区','view-piles'):'')+(leader?btn('撤退','view-retreat'):'')+'</nav>'+
 '<div class="recent">'+t.log.slice(0,2).map(esc).join('　 /　')+'</div></div><aside>'+roster()+'<section class="decision">'+control(h)+'</section></aside><div class="deck">'+foot+'</div></section>'
}
function report(){
 return '<section class="summary">'+heading('第 '+number(t.id)+' 关　·　'+scenario().name,t.report.win?'剧本胜利':'远征受挫',t.report.fresh?'战役进度已更新。':'保留本次获得的钱币与经验。')+
 t.report.results.map((r,i)=>'<article>'+avatar(t.units[i])+'<div><b>'+r.name+'</b><p>'+(goals[r.goal]?.name||'未选战斗目标')+'　'+(r.marks?'✓'.repeat(r.marks):'未达成')+'</p></div><span>击杀 '+r.kills+'　经验 +'+r.xp+'　金币 +'+r.gold+'</span></article>').join('')+
 '<p>已解锁　'+t.unlocked.map(i=>'#'+i+' '+scenarios[i-1].name).join('　')+'</p>'+t.notes.map(n=>'<p>'+esc(n)+'</p>').join('')+
 (phase==='over'?btn('返回房间','back'):leader?act('回到幽港城','town','primary')+act('结算并结束远征','finish'):'等待当前房主决定')+'</section>'
}
function display(view,can){
 v=view;t=v.data.table;phase=v.data.phase;enabled=can
 leader=can&&v.status==='active'&&v.canAct&&Number.isInteger(v.hostSeat)&&v.hostSeat>0&&me()===v.hostSeat
 mine=t.units.filter(u=>u.code&&u.seat===me())
 const pending=h=>!h.dead&&(phase==='deploy'&&!h.pos||phase==='plan'&&!h.plan||phase==='town'&&!h.ready||phase==='rest'&&!h.decision)
 const active=mine.find(u=>u.id===t.actor)
 hero=active||mine.find(u=>u.id===focus&&pending(u))||mine.find(pending)||mine.find(u=>u.id===focus)||mine[0]
 focus=hero?.id
 const stamp=[v.matchId,me(),phase,t.turn,focus,t.action?.card,t.hit?.amount,hero?.plan?.join(),hero?.shortCard].join('/')
 if(previous!==stamp){previous=stamp;picked=[];slot=null;selectedGoal=null}
 const scrollers=['.viewport','.hand','.townbody','aside','.deck']
 const offsets=scrollers.map(q=>{const e=root.querySelector(q);return [e?.scrollLeft||0,e?.scrollTop||0]})
 const hostHint=v.status==='active'&&!(Number.isInteger(v.hostSeat)&&v.hostSeat>0)?'<p role="status">房主未入座，请在房间将房主转让给参赛者，以便选择剧本、撤退或结算。</p>':''
 root.innerHTML=bar()+hostHint+(phase==='recruit'?recruitment():phase==='town'?town():['report','over'].includes(phase)?report():battle())
 scrollers.forEach((q,i)=>root.querySelector(q)?.scrollTo(...offsets[i]))
}
function book(){
 return heading('地城档案','剧本图鉴　/　95','第 3 关起有未核验的特殊机制。练习只演练战斗，不解锁后续。锁定与箭头标志以原图为准。')+
 '<div class="list">'+scenarios.map(s=>btn('<small>'+number(s.id)+' · '+s.area+'</small>'+s.name+(unavailable.includes(s.id)?' · 图鉴':t.unlocked.includes(s.id)?' ◆':''),'view-map:'+s.id)).join('')+'</div>'
}
function click(cmd,send,paint){
 const [op,a,b,c]=cmd.split(':'),n=+a,h=hero
 const submit=(type,values={})=>send({type,hero:h?.id,...values})
 switch(op){
  case 'view-face':return show(face(a,cards[a]?.name||'牌面'))
  case 'view-book':return show(book())
  case 'view-map':{
   const s=scenarios[n-1]
   return show(heading('剧本 '+number(n)+' · '+s.area,s.name,objective(n,t.size))+
    (phase==='town'&&leader&&!t.units.some(u=>u.ready)&&!unavailable.includes(n)?act(t.unlocked.includes(n)&&n<=5?'前往此处':'战术练习','mission:'+n,'primary'):'')+
    btn('返回图鉴','view-book')+(n===55?'<p>从指定牌组随机生成三间相连的房间。每人加入三张 −1，末室的宝箱只能用拾取能力取得。部分房间惩罚尚未实现。</p>':img('detail/scenario_maps/scenario_'+number(n)+'.png',s.name,'map'))+'<p>附件地图仅供参考，实战按人数布阵。点位冲突以校对后的布置为准。</p>')
  }
  case 'view-unit':case 'hero':{
   const u=heroOf(a)
   if(op==='hero'&&u.seat===me()){focus=a;paint();break}
   return show(avatar(u)+heading(u.elite?'精英':u.boss?'首领':'单位',u.name,'生命 '+u.hp+' / '+u.max+'　先手 '+(u.init??'未揭示'))+
    '<p>'+(u.enemy?'移动 '+u.speed+' · 攻击 '+u.atk+' · 射程 '+u.range+' · 护盾 '+(u.shield+(u.round.shield||0)):'')+'</p><p>'+Object.keys(u.status).map(c=>conditions[c]).join(' · ')+'</p>')
  }
  case 'view-tile':return show('<h2>'+({d:'关闭的门',o:'障碍物',t:'陷阱',h:'危险地形',f:'困难地形',c:'宝箱'}[a]||'地面')+'</h2>')
  case 'view-piles':return show('<h2>'+h.name+'</h2>'+(h.quest>=0?btn('个人任务牌','view-face:quest'+h.quest):'')+(h.goal!=null?btn('战斗目标牌','view-face:goal'+h.goal):'')+'<p>个人任务 · '+(quests[h.quest]||'无')+'　'+(h.progress?.text||'')+'</p><p>战斗目标 · '+(goals[h.goal]?.text||'未选')+'</p>'+
   ['手牌','弃牌','丢失'].map((s,i)=>'<h3>'+s+'</h3>'+hand([h.hand,h.discard,h.lost][i],'')).join('')+h.active.map(a=>a.key==='round'?'':act('结束持续效果 · '+cards[a.card].name,'release:'+a.card,'',t.actor!==h.id||!!t.hit)).join(''))
  case 'view-log':return show('<h2>战报</h2>'+Object.entries(t.revealed).map(([g,i])=>'<p>'+groupNames[g]+' · '+aiText(ai[g][i])+'</p>').join('')+t.log.map(m=>'<p>'+esc(m)+'</p>').join(''))
  case 'view-retire':return show('<h2>确认让'+h.name+'退休？</h2><p>角色离开，物品退回商店，金币不继承。提升一点繁荣，新佣兵仅可选初始职业。新职业卡组、事件和传承专长效果暂未接入。</p>'+act('退休并重新招募','retire'))
  case 'view-retreat':return show('<h2>确认全队撤退？</h2><p>按失败结算本关，保留已获取的钱币和经验。</p>'+act('全队撤退','retreat'))
  case 'view-help':return show('<h2>佣兵手册</h2><p>在幽港城购买物品，选择个人任务。可用 X 牌替换同数量的初始牌。每名角色选择战斗目标与空起点。</p><p>每轮秘密选择两张牌，第一张的先手决定顺序。行动时任意顺序打出一张上半、另一张下半，也可改用基础攻击 2 或移动 2。高亮地格可选，移动可以分段。走进门格打开房间。</p><p>弃牌至少两张时可长休，先手 99，自选丢失一张，治疗 2 并刷新横置装备。轮末可短休，随机丢失一张弃牌。行动中可使用装备。回合结束拾取脚下物品。</p><p>行动结束注入元素，轮末衰弱。受伤时可丢失一手牌或两弃牌。全队力竭则失败，胜利也须打完本轮。</p><p>测试范围 · 已接入初始六职业与初始商店。特殊行动标 ※，部分范围、推拉路径、元素、召唤与首领效果尚未完全复现。后续剧本仅供练习，跨局战役、事件及部分退休奖励未完成。</p>')
  case 'size':case 'equip':case 'buy':case 'sell':case 'execute':return submit(op,{n})
  case 'class':return submit(op,{key:a})
  case 'tab':section=a;paint();break
  case 'goal':selectedGoal=n;paint();break
  case 'spot':slot=a;paint();break
  case 'kit':case 'release':case 'rest':return submit(op,{card:a})
  case 'ready':return submit(op,selectedGoal!=null?{n:selectedGoal}:{})
  case 'deploy':return submit(op,{key:slot,n:selectedGoal})
  case 'mission':case 'diff':return submit('choose',{n:op==='diff'?t.id:n,element:op==='diff'?n:t.difficulty+1,practice:op==='diff'?!!t.practice:!t.unlocked.includes(n)||n>5})
  case 'pick':
   if(picked.includes(a))picked=picked.filter(k=>k!==a)
   else {if(picked.length===2)picked.shift();picked.push(a)}
   paint();break
  case 'plan':return submit('plan',{ids:picked})
  case 'basic':case 'skip':case 'skill':case 'infuse':return submit('half',{card:a,n:+b,key:op==='infuse'?'skill':op,...(c?{element:+c}:{})})
  case 'take':case 'block':case 'shield':case 'pass':case 'armor':return submit('damage',{key:op,ids:picked})
  case 'item':if(n===13){picked=[];return show('<h2>选择一张或两张弃牌</h2>'+hand(h.discard,'recover')+act('回收','potion'))}return submit('item',{n})
  case 'recover':picked=[a];return show('<h2>再选一张，或直接回收</h2>'+hand(h.discard.filter(k=>k!==a),'second')+act('只回收这张','potion'))
  case 'second':picked.push(a)
  case 'potion':return submit('item',{n:13,ids:picked})
  case 'larger':case 'smaller':case 'fit':zoom=op==='fit'?1:Math.max(1,Math.min(4,zoom+(op==='larger'?.5:-.5)));paint();break
  default:return submit(op)
 }
}
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('g[data-click]'))e.target.dispatchEvent(new MouseEvent('click',{bubbles:true}))})
mount(display,click)
