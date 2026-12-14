import {board,grid,player,living,money,titles,activeSeat,nameOf,colorOf,districts,liquid,settings,cards,decks,describeCard,canBid,canOffer,utilityRate} from './table.js'
import {make,button,$,bridge,toast} from './ui.js'
import {panels,housing} from './panels.js'
import {animate,showDice,audioSwitch,tick,fly} from './motion.js'
import {icon,symbolFor} from './icons.js'
import {portrait} from './identity.js'
import {needsControl} from './seat.js'
import {model} from './buildings.js'
import {harbor} from './harbor.js'
import {figure,selectedRole} from './characters.js'
let v,animating=false,stamp=0
const squares=[],pieces=new Map()
const me=()=>v?.me.seat,get=()=>v,name=seat=>nameOf(v,seat)
const can=()=>!!(v&&link.active()&&!player(v.data,me())?.out&&!animating)
const act=a=>{if(can())link.send(a)}
const panel=panels({me,get,name,act,can,refreshLooks})
function populate(){
  const root=$('#board')
  $('.mat').prepend(harbor())
  $('#role').prepend(icon('paw'))
  $('.ledger h2').prepend(icon('ledger'))
  board.forEach((b,i)=>{
    const el=button('',()=>panel.deed(i),'square '+b.kind+(b.name.length>3?' long':''))
    const [x,y]=grid[i]
    el.style.gridColumn=x;el.style.gridRow=y
    const cost=b.price??b.amount
    el.setAttribute('aria-label',b.name+(cost?' '+money(cost):'')+' 第'+(i+1)+'格')
    const stripe=make('div','stripe')
    if(b.price)stripe.style.backgroundColor=districts[b.g][1]
    const symbol=make('div','symbol')
    symbol.append(icon(symbolFor(b)),make('div','tokens'))
    el.append(stripe,make('b','',b.name),symbol,make('span','value',cost?money(cost):b.kind==='start'?'+'+money(settings.salary):(b.caption??'翻卡')))
    if(b.kind==='start')el.append(make('i','arrow','→'))
    squares.push(el);root.append(el)
  })
  $('#news').prepend(icon('news'));$('#fund').prepend(icon('fund'))
  $('#manage').prepend(icon('key'));$('#offer').prepend(icon('trade'))
}
// Only rebuild a street when its construction stage changes. The SDK owns all levels.
function updateLot(t,b,l,i,previous){
  const level=l.level, label=level?housing(level):''
  const details=b.name+' '+money(b.price)+' 第'+(i+1)+'格'+(l.owner?' · '+name(l.owner):'')+(label?' · '+label:'')
  t.setAttribute('aria-label',details)
  t.title=details
  if(Number(t.dataset.level||0)===level)return
  const symbol=t.querySelector('.symbol')
  symbol.querySelector(':scope > svg').remove()
  t.querySelector('.countBuild')?.remove()
  t.dataset.level=String(level)
  t.classList.toggle('developed',level>0)
  if(!level){
    symbol.prepend(icon(symbolFor(b)))
    return
  }
  const scene=model(b,level)
  symbol.prepend(scene)
  t.append(make('span','countBuild',level===5?'酒店':level+'栋'))
  if(previous!==undefined&&level>previous){
    animate(scene,[{transform:'translateY(-9%) scale(.72)',opacity:.4},
      {transform:'scale(1.055)',opacity:1,offset:.62},{transform:'none'}],390)
  }
}
function updateBoard(previous){
  const s=v.data
  pieces.clear()
  for(const [i,t]of squares.entries()){
    const l=s.lands[i],b=board[i]
    t.querySelector('.tokens').replaceChildren()
    const tag=t.querySelector('.stripe')
    tag.replaceChildren()
    t.classList.toggle('mortgaged',l.mortgaged)
    t.classList.toggle('landing',i===(s.auction?.at??player(s,s.turn).at))
    if(l.owner){
      const owner=make('span','tag '+colorOf(v,l.owner),String(l.owner))
      owner.title=name(l.owner)
      tag.append(owner)
    }
    if(b.kind==='lot')updateLot(t,b,l,i,previous?.lands[i].level)
    if(b.price)t.querySelector('.value').textContent=l.mortgaged?'已抵押':money(b.price)
  }
  for(const p of living(s)){
    const el=make('i','pawn '+colorOf(v,p.seat)+(s.turn===p.seat?' current':''),String(p.seat))
    el.setAttribute('aria-label',name(p.seat)+'的棋子')
    el.title=name(p.seat)
    pieces.set(p.seat,el)
    squares[p.at].querySelector('.tokens').append(el)
  }
}
function refreshLooks(){
  const actor=activeSeat(v.data)
  const hero=$('#hero')
  for(const p of v.players){
    const role=selectedRole(v,p)
    if(p.seat===actor){
      hero.className=colorOf(v,p.seat)
      hero.replaceChildren(figure(p,role))
      hero.dataset.role=role.id
    }
    const pawn=pieces.get(p.seat)
    const self=role.id==='self'
    if(pawn){
      pawn.dataset.role=role.id
      pawn.classList.toggle('costumed',!self)
      pawn.title=name(p.seat)+(self?'':' · '+role.name)
      pawn.replaceChildren(...(self?[String(p.seat)]:[figure(p,role,true),make('span','tokenNumber',String(p.seat))]))
    }
    const info=$('#player-'+p.seat+' .info')
    info.querySelector('.roleLabel')?.remove()
    if(!self)info.querySelector('strong').append(make('span','roleLabel',role.name))
  }
}
function people(){
  const s=v.data,current=s.winner??activeSeat(s)
  $('#summary').textContent=me()?living(s).length+'/'+v.players.length+' 人':'旁观中'
  $('#role').hidden=!me()||v.status!=='active'||player(s,me())?.out
  const parent=$('#players');parent.replaceChildren()
  for(const p of v.players){
    const stat=player(s,p.seat)
    const el=button('',()=>panel.book(p.seat),'player '+colorOf(v,p.seat)+(p.seat===current?' selected':'')+(stat.out?' out':''))
    el.id='player-'+p.seat
    const avatar=portrait(p)
    const info=make('span','info'),line=make('strong','',p.name)
    if(me()===p.seat)line.append(make('em','','我'))
    const spot=make('small','',stat.out?'已破产':stat.jail!==null?'在押':board[stat.at].name)
    if(!stat.out)spot.append(make('span','holding',' · '+titles(s,p.seat).length+' 张地契'+(stat.passes.length?' · 出狱卡 × '+stat.passes.length:'')))
    info.append(line,spot)
    el.append(avatar,info,make('b','balance',stat.out?'—':money(stat.cash)))
    parent.append(el)
  }
  const logs=$('#log')
  logs.replaceChildren()
  for(const row of s.log)logs.append(make('div','entry',row.replace(/@(\d+)/g,(_,seat)=>name(Number(seat)))))
  $('#tally').textContent=s.log.length+' 条'
  $('#turns').textContent='第 '+s.turns+' 回合'
}
function prompt(){
  const s=v.data,who=activeSeat(s),you=who===me()&&v.canAct
  const mover=player(s,s.turn),spot=mover.at,b=board[spot],box=$('#actions')
  box.replaceChildren()
  const choice=(caption,handler,primary=false,disabled=false)=>{
    const control=button(caption,typeof handler==='function'?handler:()=>act({type:handler}),primary?'primary':'')
    if(disabled)control.dataset.blocked='1'
    box.append(control)
  }
  let title=name(who),msg=''
  const tail=(text)=>{title+=' · '+text}
  switch(s.phase){
    case 'roll':
      if(mover.jail!==null){
        tail('在监狱')
        msg='第 '+(mover.jail+1)+' 次尝试 · '+(mover.jail===2?'未掷出双骰须付出狱费':'双骰可出狱')
        if(you){
          choice('掷骰出狱','roll',true)
          choice('支付 '+money(settings.bail),'bail',false,mover.cash<settings.bail)
          if(mover.passes.length)choice('用出狱卡',panel.usePass)
        }
      }else{
        tail('准备掷骰')
        msg='当前位置　'+b.name
        if(you)choice('掷骰子','roll',true)
      }
      break
    case 'end':
      tail(s.doubles?'双骰加掷':mover.jail!==null?'在监狱':'到达'+b.name)
      msg=s.log[0].replace(/@(\d+)/g,(_,n)=>name(Number(n)))
      if(you){
        if(s.doubles)choice('再掷一次','roll',true)
        else choice('结束回合','end',true)
      }
      break
    case 'utility':
      title=b.name+' · 计租'
      msg=name(who)+' 另掷两枚骰子，按点数 × '+utilityRate(s,spot)+' 计租'
      if(you)choice('掷骰计租','meter',true)
      break
    case 'rent':
      title=name(who)+' · 收租 '+money(s.claim.amount)
      msg=name(s.turn)+' 到达'+b.name+(s.meter?' · '+(s.meter[0]+s.meter[1])+' 点 × '+utilityRate(s,spot):'')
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
      msg=districts[b.g][0]+'组 · '+(b.build?'基础租金 '+money(b.rents[0]):b.kind==='utility'?'另掷骰子计租':'按车站数量计租')
      if(you){
        choice('购买','buy',true,player(s,me()).cash<b.price)
        choice('转入拍卖','auction')
      }
      break
    case 'auction':{
      const a=s.auction,min=Math.max(settings.openBid,a.price+1)
      const inviting=a.supply&&!a.leader
      title='竞拍 · '+(a.supply?(a.supply==='hotel'?'最后一栋酒店':'最后一栋房屋'):board[a.at].name)
      const bidder=canBid(s,me())&&v.canAct
      msg=(inviting?'有人申请购买 · 参与竞拍 '+money(min)+' 起':a.leader?name(a.leader)+' 领先 '+money(a.price):'起拍 '+money(min))
      msg+='　'+name(bidder?me():who)+' 出价'
      if(bidder){
        let target
        if(a.supply){
          target=make('select')
          target.setAttribute('aria-label','建设位置')
          for(const t of a.targets)if(t.seat===me())target.add(new Option(board[t.at].name,t.at))
          box.append(target)
        }
        const input=make('input')
        input.type='number';input.inputMode='numeric';input.min=min;input.max=player(s,me()).cash
        input.value=min;input.setAttribute('aria-label','竞拍金额')
        box.append(input)
        choice('出价',()=>input.value&&input.checkValidity()?act({type:'bid',price:Number(input.value),...(target?{at:Number(target.value)}:{})}):toast('请输入有效报价'),true)
        choice(inviting?'不参与':'退出','pass')
      }
      break
    }
    case 'card':
      title=decks[cards[s.card].deck]+' · '+cards[s.card].title
      msg=describeCard(cards[s.card])
      if(you)choice(cards[s.card].pass?'收下出狱卡':'执行卡片','reveal',true)
      break
    case 'trade':
      title=name(s.trade.by)+' 提出交易'
      msg='等待 '+name(s.trade.other)+' 确认'
      choice('查看报价',panel.reply,true)
      break
    case 'debt':
      title='还差 '+money(s.debt.amount-player(s,who).cash)
      msg='应付 '+name(s.debt.to)+' '+money(s.debt.amount)
      if(you){
        choice('筹款',()=>panel.book(me()),true)
        if(liquid(s,who)<s.debt.amount)choice('申报破产',panel.bankruptcy)
      }
      break
    case 'finished':
      title=name(s.winner)+' 获胜'
      msg='第 '+s.turns+' 回合结束 · 其余玩家均已破产'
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
  if(!box.children.length)box.append(make('small','','等待 '+name(who)+' 操作'))
  $('#decision').textContent=title
  $('#message').textContent=msg
  const dice=s.meter??s.dice
  $('#points').textContent=dice?(s.meter?'计租 ':'合计 ')+(dice[0]+dice[1])+' 点':'两枚骰子'
}
function locks(){
  if(!v)return
  const s=v.data
  $('#role').disabled=!can()
  $('#offer').disabled=!can()||!canOffer(s,me())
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
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function sequence(old,round,isRoll){
  const s=v.data,pawn=pieces.get(s.turn)
  const fast=matchMedia('(prefers-reduced-motion: reduce)').matches
  const route=[player(old.data,s.turn).at,...s.track]
  animating=true
  const here=squares[route[0]]
  if(pawn)here.querySelector('.tokens').append(pawn)
  $('#decision').textContent=name(s.turn)+(isRoll?' 掷骰中':' 移动中')
  $('#message').textContent=''
  $('#actions').replaceChildren()
  if(!fast&&isRoll)await wait(500)
  if(round!==stamp)return
  for(const i of s.track){
    const r=pawn.getBoundingClientRect()
    squares[i].querySelector('.tokens').append(pawn)
    const q=pawn.getBoundingClientRect(),x=r.x-q.x,y=r.y-q.y
    pawn.classList.add('jump')
    const motion=animate(pawn,[{transform:'translate('+x+'px,'+y+'px)'},{transform:'translate('+x*.5+'px,'+(y*.5-9)+'px)'},{transform:'none'}],96)
    if(motion)await motion.finished.catch(()=>{})
    if(round!==stamp)return
    pawn.classList.remove('jump')
    tick(280,.04)
  }
  animating=false
  prompt();locks()
  if(s.phase==='card')animate($('#'+cards[s.card].deck),[{transform:'rotateY(0)'},{transform:'rotateY(90deg)'},{transform:'rotateY(0)'}],290)
}
function render(next,old){
  const same=old?.matchId===next.matchId
  if(same&&old.window===next.window&&next.me.id===old.me.id&&next.me.seat===old.me.seat&&old.status===next.status&&old.canAct===next.canAct&&JSON.stringify(old.players)===JSON.stringify(next.players))return
  stamp++;animating=false
  v=next
  panel.close()
  const s=v.data,changed=same&&old.data.serial+1===s.serial
  const rolling=changed&&!!s.dice&&(
    (old.data.phase==='roll'&&!old.data.dice&&!!s.dice)||
    (old.data.phase==='end'&&old.data.doubles>0&&s.track.length>0)||
    (old.data.phase==='utility'&&s.meter!==null))
  updateBoard(changed?old.data:null);people();refreshLooks()
  showDice(s.meter??s.dice??[1,4],rolling)
  if(changed&&(s.track.length||rolling))sequence(old,stamp,rolling)
  else prompt()
  if(changed){
    const sold=s.lands.findIndex((l,i)=>l.owner&&old.data.lands[i].owner!==l.owner)
    if(sold>=0)fly(make('span','flyingDeed',board[sold].name),squares[sold],$('#player-'+s.lands[sold].owner))
    for(const p of s.players){
      const delta=p.cash-player(old.data,p.seat).cash
      if(!delta)continue
      const row=$('#player-'+p.seat)
      const label=make('span','delta'+(delta>0?' gain':''),(delta>0?'+':'−')+money(Math.abs(delta)))
      row.append(label)
      animate(label,[{opacity:0,transform:'translateY(10px)'},{opacity:1,offset:.18},{opacity:1,offset:.75},{opacity:0,transform:'translateY(-10px)'}],1200)
      setTimeout(()=>label.remove(),1200)
    }
  }
}
populate()
const link=bridge(render,locks)
$('#manage').onclick=()=>panel.book(me())
$('#help').onclick=$('#how').onclick=panel.rules
for(const kind of Object.keys(decks))$('#'+kind).onclick=()=>panel.news(kind)
$('#offer').onclick=()=>panel.trade()
$('#role').onclick=panel.wardrobe
$('#sound').onclick=()=>{
  const mute=audioSwitch()
  $('#sound').textContent=mute?'音效关':'音效开'
  $('#sound').setAttribute('aria-pressed',!mute)
}
$('#exit').onclick=()=>link.back()
