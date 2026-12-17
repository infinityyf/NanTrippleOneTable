import {auctionKey,bidEditor} from './auction.js'
import {forecast,mayUse,harvest,supply,premium,winRule} from './maps.js'
import {journey} from './atlas.js'
import {targets} from './events.js'
import {buildReason,roadEvent,roads,roadLabel,rent,mapOf,player,living,money,titles,activeSeat,nameOf,colorOf,liquid,settings,decks,describeCard,canBid,canOffer,canThrow,throwItems} from './table.js'
import {make,button,$,bridge,toast} from './ui.js'
import {panels} from './panels.js'
import {animate,showDice,audioSwitch,fly,reduce,reduceMotion,cue} from './motion.js'
import {icon} from './icons.js'
import {needsControl} from './seat.js'
import {selectedRole,roles,paints} from './characters.js'
import {portraits} from './dolls.js'
import {scene} from './scene.js'
import {playback} from './playback.js'
import {placeTips} from './place-tip.js'
let v,animating=false
const me=()=>v?.me.seat,get=()=>v,name=seat=>nameOf(v,seat)
const can=()=>!!(v&&link.active()&&!player(v.data,me())?.out&&!animating)
const act=a=>{if(can())link.send(a)}
const cast=portraits()
const panel=panels({me,get,name,act,can,portraits:cast,reduce,toggle:()=>reduceMotion(!reduce()),hello:i=>cue('hello',i)})
const city=scene(panel,cast)
const squares=city.spaces
const hidePlace=placeTips(get)
const rack=$('#throwRack')
for(const [item,label] of Object.entries(throwItems)){
  const el=button(label,()=>act({type:'throwItem',item}))
  el.prepend(icon(item))
  el.dataset.item=item
  rack.append(el)
}
const throwLabel=make('strong')
rack.prepend(throwLabel)
reduceMotion(reduce())
for(const [id,symbol] of Object.entries({role:'paw',manage:'deeds',offer:'swap',news:'news',fund:'fund',camera:'camera',menu:'menu',history:'ledger',sound:'audio'}))
  $('#'+id).prepend(icon(symbol))
function people(){
  const s=v.data,current=activeSeat(s),map=mapOf(s),{board,roadLots}=map
  $('#summary').textContent=me()?'':'旁观中'
  $('#role').hidden=!me()||v.status!=='active'||player(s,me())?.out
  $('#role').title='更换我的角色'
  const parent=$('#players');parent.replaceChildren()
  for(const [i,p] of v.players.entries()){
    const stat=player(s,p.seat),r=selectedRole(v,p)
    const el=button('',()=>panel.book(p.seat),'player '+colorOf(v,p.seat)+(p.seat===current?' selected':'')+(stat.out?' out':''))
    el.id='player-'+p.seat
    el.dataset.role=r.id
    const face=make('span','face')
    face.append(cast.figure(p,r,paints[i],true),make('span','number',String(p.seat)))
    const info=make('span','info'),line=make('strong','',p.name)
    if(me()===p.seat)line.append(make('em','','我'))
    const spot=stat.out?'已破产':stat.jail!==null?'在押':titles(s,p.seat).length+' 张地契'+(stat.passes.length?' · 卡 × '+stat.passes.length:'')
    const balance=make('b','balance',stat.out?'—':money(stat.cash))
    info.append(line,balance,make('small','',stat.slow&&!stat.out?'乌龟 · 还剩 '+stat.slow+' 次':!stat.out&&supply(s)&&stat.jail===null?titles(s,p.seat).length+' 地契 · '+stat.cargo+' '+supply(s):spot))
    el.append(face,info)
    if(p.seat===current)el.append(icon('crown'))
    el.title=p.name+' · '+r.name+' · '+board[stat.at].name+' · '+spot
    parent.append(el)
  }
  const active=parent.querySelector('.selected')
  if(active&&active.offsetLeft+active.clientWidth>parent.offsetWidth)parent.scrollLeft=active.offsetLeft+active.clientWidth-parent.offsetWidth+8
  const alerts=$('#streets')
  alerts.replaceChildren()
  if(s.map!=='city'||s.phase==='mode'){
    const info=forecast(s)
    alerts.append(button(map.name+(info?' · '+info:'')+' ›',panel.mapGuide,'forecast'))
  }
  for(const [r,side] of roads.entries()){
    const effect=roadEvent(s,roadLots[r][0])
    if(effect)alerts.append(button(side+'区'+roadLabel(s,effect),()=>panel.news('news'),effect.kind))
  }
  $('#turns').textContent=s.phase==='mode'?'开局设置':(s.limit?s.round+'/'+s.limit+'轮 · ':s.map!=='city'?s.round+'轮 · ':'')+s.turns+'回合'
}
let editor
function prompt(){
  const s=v.data,who=activeSeat(s),you=who===me()&&v.canAct
  const map=mapOf(s),{board,cards,districts}=map
  const mover=player(s,s.turn),spot=mover.at,b=board[spot],box=$('#actions')
  const key=auctionKey(v)
  if(editor?.key!==key)editor=null
  const bidder=!!key&&canBid(s,me())
  if(!bidder)box.replaceChildren()
  const choice=(caption,handler,primary=false,disabled=false)=>{
    const control=button(caption,typeof handler==='function'?handler:()=>act({type:handler}),primary?'primary':'')
    if(disabled)control.dataset.blocked='1'
    box.append(control)
  }
  let title=name(who),msg=''
  const tail=(text)=>{title+=' · '+text}
  switch(s.phase){
    case 'mode':
      title=you?map.name+' · '+map.tag:name(who)+' 正在选择地图'
      msg=map.board.length+' 格 · '+winRule(s)+' · '+money(map.initial)+' 起步'
      if(you){
        choice('选地图',panel.mapMenu)
        choice(s.map==='city'?'经典开局':'开始游戏',()=>act({type:'start',limit:0}),true)
        choice('限期模式',panel.durationMenu)
      }
      break
    case 'route':{
      const direct=journey(map,s,spot,s.steps),jump=journey(map,s,spot,s.steps,true)
      title=name(who)+' · '+map.fork+' · 余 '+s.steps+' 步'
      msg='直走 · '+board[direct.to].name+'　换线 · '+board[jump.to].name+'（'+(map.cost?money(map.cost):'免费')+'）'
      if(you){
        choice('直走',()=>act({type:'route',via:false}))
        choice('换线',()=>act({type:'route',via:true}),true)
        choice('看路线',panel.routeMenu)
      }
      break
    }
    case 'roll':
      if(mover.jail!==null){
        tail('在监狱')
        msg='停租、禁交易和建设，可抵押 · 第 '+(mover.jail+1)+' 次 · '+(mover.jail===2?'未掷出双骰须付出狱费':'双骰可出狱')
        if(you){
          choice('掷骰出狱','roll',true)
          choice('支付 '+money(settings.bail),'bail',false,mover.cash<settings.bail)
          if(mover.passes.length)choice('用出狱卡',panel.usePass)
        }
      }else{
        if(you)title='轮到你啦，'+name(who)
        else tail('准备掷骰')
        msg='现在在'+b.name+(you?'，掷骰出发吧！':'')
        if(mover.slow)msg='乌龟卡 · 每次走一格，还剩 '+mover.slow+' 次'
        if(supply(s)&&!mover.slow)msg+=' · '+mover.cargo+' '+supply(s)
        if(you&&mayUse(s,mover))choice('用定程票',panel.ticketMenu)
        if(you)choice(mover.slow?'走一格':'掷骰子','roll',true)
      }
      break
    case 'end':
      tail(s.doubles?'双骰加掷':mover.jail!==null?'在监狱':'到达'+b.name)
      msg=s.log[0].replace(/@(\d+)/g,(_,n)=>name(Number(n)))
      if(you){
        const landed=s.buildAt===spot
        const blocked=landed&&buildReason(s,who,spot)
        if(landed){
          const level=s.lands[spot].level
          const multiplier=premium(s,map.roadOf[spot])*(roadEvent(s,spot)?.kind==='boom'?2:1)
          msg=blocked||(roadEvent(s,spot)?.kind==='seal'?'路段停租，恢复后租金 '+money(b.rents[level+1])
            :'租金 '+money(rent(s,spot))+' → '+money(Math.round(b.rents[level+1]*multiplier)))
          if(!blocked)choice((level===4?'升酒店 ':'加盖 ')+money(b.build),()=>act({type:'build',at:spot}),true)
        }
        if(mayUse(s,mover)){
          if(s.map==='farm')choice('卖麦 +'+money(harvest(s)*mover.cargo),'sellCrop')
          if(s.map==='island')choice('建灯塔 3 石 + ¥40','raiseTower')
        }
        choice(s.doubles?'再掷一次':'结束回合',s.doubles?'roll':'end',!landed||!!blocked)
      }
      break
    case 'utility':
      title=b.name+(s.specialRent===spot?' · 水电巡检':' · 计租')
      msg=name(who)+' 另掷两枚骰子，按点数 × '+rent(s,spot,1)+' 计租'
      if(you)choice('掷骰计租','meter',true)
      break
    case 'rent':
      title=name(who)+(s.specialRent===spot&&b.kind==='rail'?' · 双倍租金 ':' · 收租 ')+money(s.claim.amount)
      msg=name(s.turn)+' 到达'+b.name+(you?'，是否收租？':'，等待业主确认')+(s.meter?' · '+(s.meter[0]+s.meter[1])+' 点 × '+rent(s,spot,1):'')
      if(you){choice('收取租金','claim',true);choice('不收取','waive')}
      break
    case 'inherit':{
      const deed=board[s.inherit.lots[0]]
      title=name(who)+' · 接收'+deed.name
      msg='已抵押 · 剩余 '+s.inherit.lots.length+' 张待处理'
      if(you){
        choice('赎回 '+money(deed.redeem),'repay',true,player(s,who).cash<deed.redeem)
        choice('保留抵押 '+money(deed.interest),'keep')
      }
      break
    }
    case 'purchase':
      title=b.name+'　'+money(b.price)
      msg=districts[b.g][0]+'组 · '+(b.build?'基础租金 '+money(Math.round(b.rents[0]*premium(s,map.roadOf[spot]))):b.kind==='utility'?'另掷骰子计租':'按车站数量计租')
      if(you){
        const left=player(s,me()).cash-b.price
        msg+=left>=0?' · 买后剩 '+money(left):' · 还差 '+money(-left)
        choice('购买','buy',true,left<0)
        choice('转入拍卖','auction')
      }
      break
    case 'auction':{
      const a=s.auction,min=Math.max(settings.openBid,a.price+1)
      title='竞拍 · '+board[a.at].name
      msg=a.leader?(a.leader===me()?'你暂时领先':name(a.leader)+' 领先')+' '+money(a.price):'尚无人出价'
      if(bidder){
        msg+=' · 最低 '+money(min)+' · 现金 '+money(player(s,me()).cash)
        editor??=bidEditor(key,v,{make,button,act,can})
        // Removing and re-appending even the same node would blur the mobile keyboard.
        if(editor.root.parentNode!==box)box.replaceChildren(editor.root)
        editor.update(s)
      }
      break
    }
    case 'card':
      title=decks[cards[s.card].deck]+' · '+cards[s.card].title
      msg=describeCard(cards[s.card])
      if(you){
        const options=targets(s)
        if(options?.length)choice('选择目标',()=>panel.news(cards[s.card].deck),true)
        else{
          if(options)msg='本次没有可用目标'
          choice(options?'收起卡片':cards[s.card].pass?'收下出狱卡':'执行卡片','reveal',true)
        }
      }
      break
    case 'trade':
      title=me()===s.trade.other?name(s.trade.by)+' 想和你交易':name(s.trade.by)+' 提出交易'
      msg='等待 '+name(s.trade.other)+' 确认'
      choice('查看报价',panel.reply,true)
      break
    case 'debt':
      title='还差 '+money(s.debt.amount-player(s,who).cash)
      msg=s.debt.reason+' · 应付 '+(s.debt.resume==='split'?'其余玩家合计':name(s.debt.to))+' '+money(s.debt.amount)
      if(you){
        choice('筹款',()=>panel.book(me()),true)
        if(liquid(s,who)<s.debt.amount)choice('申报破产',panel.bankruptcy)
      }
      break
    case 'finished':
      title=s.winners.map(name).join('、')+(s.winners.length>1?' 并列获胜':' 获胜')
      msg=s.ending?({tower:'灯塔封顶',bankruptcy:'首人破产',wealth:'资产达到 ¥5,000'})[s.ending]+' · 按总资产结算':living(s).length>1?'第 '+s.limit+' 轮结束 · 按总资产结算':'第 '+s.turns+' 回合结束 · 其余玩家均已破产'
      choice('资产排行',panel.standings)
      choice('返回房间',link.back,true)
      break
  }
  if(v.status==='aborted'){title='对局已中止';msg='';box.replaceChildren();choice('返回房间',link.back,true)}
  if(needsControl(v)){
    const rolling=s.phase==='roll'||s.phase==='utility'||(s.phase==='end'&&s.doubles)
    title=rolling?'轮到你掷骰了':'轮到你操作了'
    msg='请点页面顶部的「接管座位」'
    const sync=button('刷新状态',link.sync)
    sync.dataset.recovery='sync'
    const back=button('返回房间',link.back)
    back.dataset.recovery='back'
    box.replaceChildren(sync,back)
  }
  if(!box.children.length)box.append(make('small','','等待 '+name(who)+'…'))
  const detail=$('#detail')
  detail.hidden=!['purchase','utility','rent','auction','end'].includes(s.phase)||v.status!=='active'||needsControl(v)
  detail.onclick=()=>panel.deed(s.auction?.at??spot)
  detail.textContent=board[s.auction?.at??spot].price?'看地契 ›':'看地块 ›'
  document.body.dataset.phase=s.phase
  $('#decision').textContent=title
  $('#message').textContent=msg
  const dice=s.meter??s.dice
  $('#points').textContent=dice?(s.meter?'计租 ':'合计 ')+(dice[0]+dice[1])+' 点':'双骰'
}
function locks(){
  if(!v)return
  const s=v.data
  $('#role').disabled=!can()
  $('#offer').disabled=!can()||!canOffer(s,me())
  rack.hidden=animating||!v.canAct||v.status!=='active'||!canThrow(s,me())||!!link.status()
  if(!rack.hidden){
    throwLabel.textContent='扔给 '+name(s.paidRent.to)
    for(const el of rack.querySelectorAll('button'))el.disabled=!can()
  }
  const msg=$('#message')
  if(link.status()){msg.dataset.notice='1';msg.textContent=link.status()}
  else if(msg.dataset.notice&&!animating){delete msg.dataset.notice;prompt()}
  for(const control of document.querySelectorAll('#actions button,#actions input')){
    if(control.dataset.recovery){
      control.disabled=control.dataset.recovery==='sync'&&link.syncing()
      continue
    }
    control.disabled=!!control.dataset.blocked||(s.trade?false:v.status==='active'?!can():false)
  }
}
// A small reaction above the acting character leaves the decision and invoice
// visible. It never replaces a rule message or asks for another confirmation.
let speechTimer
function say(line){
  const bubble=$('#speech')
  clearTimeout(speechTimer)
  bubble.textContent=line
  bubble.hidden=!line
  if(line)speechTimer=setTimeout(()=>bubble.hidden=true,2600)
}
function reaction(old){
  const s=v.data
  const {board,cards}=mapOf(s)
  if(old.phase==='mode')return
  const sold=s.lands.findIndex((l,i)=>l.owner&&old.lands[i].owner!==l.owner)
  const built=s.lands.flatMap((l,i)=>l.level>old.lands[i].level?[i]:[])
  let kind=''
  if(sold>=0){
    fly(make('span','flyingDeed',board[sold].name),squares[sold],$('#player-'+s.lands[sold].owner))
    city.burst(sold,'buy')
    kind='buy'
  }
  for(const i of built){kind='build';city.burst(i,'build')}
  for(const p of s.players){
    const delta=p.cash-player(old,p.seat).cash
    if(!delta)continue
    const row=$('#player-'+p.seat)
    const label=make('span','delta'+(delta>0?' gain':''),(delta>0?'+':'−')+money(Math.abs(delta)))
    row.append(label)
    animate(label,[{opacity:0,transform:'translateY(10px)'},{opacity:1,offset:.18},{opacity:1,offset:.75},{opacity:0,transform:'translateY(-10px)'}],1800)
    setTimeout(()=>label.remove(),1800)
    if(activeSeat(s)===p.seat&&!kind)kind=delta>0?'gain':'sad'
  }
  if(s.phase==='card'){
    animate($('#'+cards[s.card].deck),[{transform:'rotateY(0)'},{transform:'rotateY(90deg)'},{transform:'rotateY(0)'}],360)
    kind='card'
  }
  if(s.phase==='trade'||old.phase==='trade')kind='trade'
  if(s.winner){kind='win';city.burst(player(s,s.winner).at,'win')}
  if(s.phase==='debt'||player(s,s.turn).jail===0&&s.track.length)kind='sad'
  if(!kind&&activeSeat(old)!==activeSeat(s)&&me()===activeSeat(s))kind='turn'
  if(kind)cue(kind)
  const at=player(s,s.turn).at
  const line={
    buy:'新地契到手！',build:'新楼落成啦！',gain:'又攒下一笔！',card:'来看看这张卡！',
    turn:'轮到我啦！',win:'谢谢你们陪我玩！',trade:s.trade?'我来看看报价。':'谈好啦！'
  }[kind]
  if(kind==='sad')say(s.phase==='debt'?'先看看手里有哪些地契。':'下一步再接再厉！')
  else if(old.trade&&!s.trade)say(s.log[0].includes('完成交易')?'合作愉快！':'下次再商量吧。')
  else if(s.phase==='rent')say('有客人来啦！')
  else if(s.phase==='purchase')say('看看这里的租金吧！')
  else if(s.track.length&&board[at].kind==='parking')say('歇一会儿，停车免费！')
  else if(line)say(line)
  if(old.phase==='end'&&s.map==='island'&&s.players.some(p=>p.floors>player(old,p.seat).floors)){
    city.burst(at,'build');cue('build');toast(forecast(s))
  }
  if(kind==='buy')toast(name(s.lands[sold].owner)+' 拿到了「'+board[sold].name+'」地契')
  if(kind==='build')toast(built.length===1?board[built[0]].name+' 建好啦！':built.length+' 块地产已加盖')
  if(old.phase==='trade'&&s.phase!=='trade')toast(s.log[0].replace(/@(\d+)/g,(_,n)=>name(Number(n))))
  city.setMood(kind==='sad'?'sad':['card','trade'].includes(kind)?'wow':'happy')
}
function render(next,old){
  hidePlace()
  const same=old?.matchId===next.matchId
  const stable=same&&next.me.id===old.me.id&&next.me.seat===old.me.seat&&old.status===next.status&&old.canAct===next.canAct&&JSON.stringify(old.players)===JSON.stringify(next.players)
  v=next
  const s=v.data,changed=same&&old.data.serial+1===s.serial
  const costume=stable&&old.data.serial===s.serial
  const thrown=same&&s.lastThrow?.serial>old.data.serial&&!document.hidden
  city.sync(v)
  people()
  if(costume){
    // Never rewind a roll or destroy a trade draft for someone else's outfit.
    const p=v.players.find(p=>selectedRole(old,p)!==selectedRole(v,p))
    if(p){
      const role=selectedRole(v,p)
      city.greet(p.seat)
      if(p.seat===activeSeat(s))say('准备好啦，一起出发！')
      cue('hello',roles.indexOf(role))
      city.burst(player(s,p.seat).at,'hello')
      toast((me()===p.seat?'你':name(p.seat))+(role.id==='self'?' 换回了本人形象':' 换上了'+role.name))
    }
    return
  }
  say('')
  if(!old)city.cancel()
  $('#skipMove').hidden=true
  animating=false
  panel.close()
  const rolling=changed&&!!s.dice&&(
    (old.data.phase==='roll'&&!old.data.dice)||
    (old.data.phase==='end'&&old.data.doubles>0&&s.track.length>0)||
    (old.data.phase==='utility'&&s.meter!==null))
  showDice(s.meter??s.dice??[1,4],rolling)
  const ready=()=>{
    animating=false
    document.body.classList.remove('rolling')
    prompt();locks()
    if(changed&&s.lastThrow?.serial!==s.serial)reaction(old.data)
  }
  if(thrown){
    const {from,to,item}=s.lastThrow
    animating=true
    $('#decision').textContent=name(from)+' 向 '+name(to)+' 扔了'+throwItems[item]
    $('#message').textContent=''
    $('#detail').hidden=true
    $('#actions').replaceChildren()
    city.toss(s.lastThrow,()=>{ready();timeline.finish()})
    return true
  }
  if(changed&&(s.track.length||rolling&&!reduce())&&!document.hidden){
    animating=true
    document.body.classList.toggle('rolling',rolling)
    $('#decision').textContent=name(s.turn)+(rolling?' 掷骰中':' 出发啦')
    $('#message').textContent=''
    $('#points').textContent=rolling?'掷骰中':'移动中'
    $('#detail').hidden=true
    $('#actions').replaceChildren()
    const route=[player(old.data,s.turn).at,...s.track]
    city.move(route,s.turn,performance.now()+(rolling&&!reduce()?540:0),()=>{
      $('#skipMove').hidden=true
      ready()
      timeline.finish()
    },timeline.backlog)
    return true
  }else{
    if(changed&&s.track.length)city.burst(s.track.at(-1),'land')
    ready()
  }
}
new ResizeObserver(([entry])=>{
  document.documentElement.style.setProperty('--promptHeight',entry.target.offsetHeight+'px')
}).observe($('.prompt'))
const timeline=playback(render)
const link=bridge(timeline.push,locks,timeline.seek)
$('#skipMove').onclick=city.skip
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&animating)timeline.seek()
})
$('#manage').onclick=()=>panel.book(me())
$('#help').onclick=panel.rules
$('#menu').onclick=panel.options
$('#history').onclick=panel.history
for(const kind of Object.keys(decks))$('#'+kind).onclick=()=>panel.news(kind)
$('#offer').onclick=()=>panel.trade()
$('#role').onclick=panel.wardrobe
function switchSound(manual){
  const mute=audioSwitch(manual)
  $('#sound').title=mute?'开启音效':'关闭音效'
  $('#sound').setAttribute('aria-pressed',String(!mute))
  if(manual)toast(mute?'音效已关闭':'音效已开启')
}
$('#sound').onclick=()=>switchSound(true)
// Unlock Web Audio on the first gesture. An explicit mute always wins.
document.addEventListener('click',e=>{
  if(!e.target.closest('#sound'))switchSound(false)
},{once:true,capture:true})
$('#exit').onclick=()=>link.back()
document.addEventListener('click',e=>{if(e.target.closest('button:not(#sound):not(:disabled)'))cue('tap')})
