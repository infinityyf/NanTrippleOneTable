import host from '/config.js'
import {tabletop,reveal} from './gestures.js'
import {connect} from './sdk/client.js'
import {session} from './ui.js'
import {draw,describe,my,local,resourceURL} from './board.js'
import {panel} from './panels.js'
import {titles,blank,total,invoice,position,pickProblem,returnCount,reserveGift,goldToken} from './model.js'

const $=q=>document.querySelector(q)
const root=$('#table'),dialog=$('dialog'),toast=$('output')
const o={panel:'',take:blank(),give:blank(),sound:true}
let state,stamp='',lastSheet='',timer
function message(str){
  toast.textContent=str
  toast.classList.add('visible')
  clearTimeout(timer)
  timer=setTimeout(()=>toast.classList.remove('visible'),2600)
}
const touch=tabletop(root,{
  state:()=>state,
  change:adjust,
  inspect:(key,reserving)=>{
    sound('cardSlide3')
    show(key)
    if(reserving&&key.startsWith('card:'))dialog.querySelector('[data-op^="reserve:"]')?.focus()
  }
})
const sounds=new Map()
function sound(key){
  if(!local||!o.sound)return
  if(!sounds.has(key))sounds.set(key,new Audio(resourceURL('sounds/'+key+'.ogg')))
  const track=sounds.get(key)
  track.volume=.28
  track.currentTime=0
  track.play().catch(()=>{})
}
function clear(){o.take=blank();o.give=blank()}
function close(){
  o.panel='';o.gold=undefined;o.pending=null;o.give=blank();lastSheet=''
  if(dialog.open)dialog.close()
  dialog.replaceChildren()
}
function show(key){
  if(o.panel!==key)o.gold=undefined
  o.panel=key
  const html=panel(state,o)
  if(!html)return close()
  if(dialog.open&&lastSheet===html)return
  const scroll=dialog.open?dialog.scrollTop:0
  dialog.innerHTML=lastSheet=html
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=scroll
}
function flight(node,from,to,delay=0){
  if(!node||!from?.width||!to?.width||matchMedia('(prefers-reduced-motion: reduce)').matches)return
  const copy=node.cloneNode(true)
  for(const item of [copy,...copy.querySelectorAll('[data-op]')]){
    item.removeAttribute('data-op');item.removeAttribute('data-card')
  }
  copy.classList.add('fly')
  const color=node.closest('.token')?.dataset.op?.split(':')[1]
  if(color!==undefined)copy.classList.add('c'+color)
  copy.setAttribute('aria-hidden','true')
  copy.inert=true
  document.body.append(copy)
  const x=to.left-from.left+(to.width-from.width)/2,y=to.top-from.top+(to.height-from.height)/2
  const frames=[[0,0,1,1,0],[x*.52,y*.52-47,.86,1,-7],[x,y,.32,0,4]].map(([dx,dy,k,opacity,r])=>({
    left:from.left+'px',top:from.top+'px',width:from.width+'px',height:from.height+'px',
    opacity,transform:'translate('+dx+'px,'+dy+'px) rotate('+r+'deg) scale('+k+')'
  }))
  copy.animate(frames,{duration:570,delay,easing:'cubic-bezier(.24,.65,.3,1)',fill:'both'}).finished.then(()=>copy.remove(),()=>copy.remove())
}
// A receipt can redraw the same turn several times. Keep one arrival time per purchase.
let award
function showAward(){
  if(!award)return
  const delay=award.at-performance.now()
  if(delay < -680){award=null;return}
  const cell=root.querySelector(award.selector)
  const number=cell?.querySelector('.gain>span')
  if(!number||!cell.offsetWidth)return
  number.dataset.from=award.from?'+'+award.from:''
  cell.style.setProperty('--arrival',delay+'ms')
  cell.classList.add('earned')
}
function updateEffects(prev,v){
  if(!prev||prev.matchId!==v.matchId||prev.me.id!==v.me.id||prev.me.seat!==v.me.seat||prev.window+1!==v.window)return ()=>{}
  const [recent,prior]=v.data.events
  const auto=recent?.type==='claim'&&!prev.data.choice.length
  const e=auto?prior:recent
  if(!e)return ()=>{}
  const source=e.type==='draw'?$('#table [data-op="deck:'+e.source.at(-1)+'"]'):
    e.source?$('#table [data-card="'+e.source+'"]'):null
  const before=source?.getBoundingClientRect()
  return ()=>{
    const actor=$('#table [data-seat="'+e.seat+'"]')
    const own=e.seat===v.me.seat
    const reserve=['reserve','draw'].includes(e.type)
    const card=e.type==='purchase'&&v.data.players.find(p=>p.seat===e.seat)?.stock.find(c=>c.id===e.source)
    const column=card&&'[data-seat="'+e.seat+'"] [data-bal="'+card.color+'"]'
    const stone=column&&root.querySelector(column+' .stone')
    const target=own&&reserve?[...root.querySelectorAll('.slots .mini')].at(-1):stone?.offsetWidth?stone:actor
    if(stone?.offsetWidth&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      const from=prev.data.players.find(p=>p.seat===e.seat)?.discount[card.color]
      award={selector:column,from,at:performance.now()+(before?.width?440:0)}
    }
    const to=target?.getBoundingClientRect()
    const showing=own&&e.type==='draw'&&reveal(prev,v,before,to)
    if(!showing&&source)flight(source,before,to)
    if(e.next&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      const slot=$('#table [data-card="'+e.next+'"]')
      if(slot){
        const dx=slot.closest('.market').querySelector('.deck').getBoundingClientRect().left-slot.getBoundingClientRect().left
        slot.animate([{transform:'translateX('+dx+'px) rotateY(110deg)',opacity:0},{transform:'none',opacity:1}],{duration:480,easing:'ease-out'})
      }
    }
    if(reserve||e.type==='purchase')sound('cardPlace2')
    else if(e.type==='collect')sound('chipsCollide1')
    e.delta.forEach((n,i)=>{
      if(!n)return
      const token=$('#table .token.c'+i+' .piece')
      const pocket=actor?.querySelector('[data-bal="'+i+'"]')
      const a=token.getBoundingClientRect(),b=(pocket?.offsetWidth?pocket:actor)?.getBoundingClientRect()
      for(let j=0;j<Math.abs(n);j++)flight(token,n>0?a:b,n>0?b:a,j*80)
    })
    if(own){
      const paid=describe(e.delta.map(x=>Math.min(0,x))),got=describe(e.delta.map(x=>Math.max(0,x)))
      const text={purchase:'购入 '+e.name+(card?' · 永久'+titles[card.color]+' +1':'')+(e.points?' · +'+e.points+' 声望':'')+(paid?' · 支付 '+paid:''),
        claim:'领取 '+e.name+' · +'+e.points+' 声望',reserve:'已预留 '+e.name,draw:'暗抽 '+v.data.hand.at(-1)?.name,
        collect:[got?'获得 '+got:'',paid?'退回 '+paid:''].filter(Boolean).join(' · ')}
      if(text[e.type])message(text[e.type]+(reserve&&got?' · 获得 '+got:'')+(auto?' · '+recent.name+' 来访 +'+recent.points:''))
    }
  }
}
function render(next){
  const prev=state?.v,v=next.v
  state=next
  if(!v)return
  const changed=!prev||prev.window!==v.window||prev.status!==v.status||prev.matchId!==v.matchId||prev.me.id!==v.me.id||prev.me.seat!==v.me.seat
  if(changed)award=null
  if(changed||!next.mine){
    if(changed||!next.online||!v.canAct)document.querySelectorAll('.reveal').forEach(n=>n.remove())
    if(prev&&(prev.me.id!==v.me.id||prev.me.seat!==v.me.seat||prev.matchId!==v.matchId)){
      document.querySelectorAll('.fly').forEach(n=>n.remove())
      toast.classList.remove('visible')
      toast.textContent=''
    }
    clear()
    if(changed&&o.panel!=='history'&&o.panel!=='rules'||!next.mine&&['trade','give','choose'].includes(o.panel))close()
  }
  const key=JSON.stringify([next,o.take,o.give,o.sound])
  if(key!==stamp){
    touch.stop()
    const animate=updateEffects(prev,v)
    const focus=document.activeElement?.dataset.op
    root.innerHTML=draw(next,o)
    if(focus&&!dialog.open)root.querySelector('[data-op="'+CSS.escape(focus)+'"]')?.focus({preventScroll:true})
    stamp=key
    animate()
    showAward()
  }
  if(changed&&v.status!=='active')show('result')
  else if(next.mine&&v.data.choice.length&&(!prev?.data.choice.length||!prev||!dialog.open&&changed))show('choose')
  else if(o.panel)show(o.panel)
}
const sdk=connect({host,onView:v=>app.accept(v),onStatus:value=>app.change(value)})
const app=session(sdk,render,message)
sdk.connected.catch(e=>message(e.message))
addEventListener('online',()=>app.change(true))
addEventListener('offline',()=>app.change(false))
addEventListener('pagehide',e=>{if(!e.persisted)sdk.close()})
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state?.v)app.refresh()})
dialog.addEventListener('cancel',e=>{e.preventDefault();close()})
dialog.addEventListener('click',e=>{
  if(e.target!==dialog)return
  const b=dialog.getBoundingClientRect()
  if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)close()
})
addEventListener('keydown',e=>{
  if(!dialog.open&&state?.v){
    if(e.key==='Escape'){
      if(touch.active())return touch.stop()
      clear();render(state)
    }
  }
})
function send(action){close();app.act(action)}
function adjust(i,n){
  if(!state.mine||state.v.data.choice.length)return
  const take=[...o.take]
  take[i]+=n
  if(take[i]<0)return message('只有超出十枚时才需要退筹')
  const why=pickProblem(state.v.data,take,true)
  if(why&&n>0)return message(why)
  o.take=take
  sound('chipsCollide2')
  render(state)
}
function acquire(action,take){
  if(returnCount(my(state.v),take)){
    o.pending={action,take}
    o.give=blank()
    return show('give')
  }
  send({...action,give:blank()})
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('button[data-op]')
  if(!state?.v||!btn||btn.disabled)return
  const key=btn.dataset.op
  const [op,arg]=key.split(':')
  const {v,mine}=state,d=v.data,p=my(v)
  switch(op){
    case 'back':return sdk.back().catch(e=>message(e.message))
    case 'close':return close()
    case 'sync':return app.refresh()
    case 'retry':return app.act(null,true)
    case 'sound':o.sound=!o.sound;sound('cardSlide1');return render(state)
    case 'choose':return show('choose')
    case 'card':case 'deck':case 'portrait':sound('cardSlide3');return show(key)
    case 'history':case 'rules':case 'profile':
    case 'observer':case 'overview':case 'trade':case 'how':case 'result':return show(key)
  }
  if(op==='token'&&+arg===5)return show('gold')
  if(!mine)return
  if(d.choice.length&&op!=='claim')return show('choose')
  switch(op){
    case 'token':case 'inc':return adjust(+arg,1)
    case 'dec':case 'remove':return adjust(+arg,-1)
    case 'clear':clear();close();return render(state)
    case 'take':return acquire({type:'collect',take:o.take},o.take)
    case 'reserve':case 'draw':return acquire(op==='reserve'?{type:op,id:arg}:{type:op,pack:+arg},reserveGift(d)?goldToken():blank())
    case 'keep':case 'give':
      o.give[+arg]+=op==='give'?1:-1
      return show('give')
    case 'commit':return send({...o.pending.action,give:o.give})
    case 'claim':return send({type:op,art:+arg})
    case 'less':case 'moreGold':case 'pay':{
      const place=position(d,d.hand,o.panel.split(':')[1])
      if(!place)return close()
      const use=invoice(p,place.card,o.gold).use
      if(op==='pay')return send({type:'purchase',id:place.card.id,gold:use})
      o.gold=[...use];o.gold[+arg]+=op==='less'?-1:1
      return show(o.panel)
    }
  }
})
