import {balloon,icon,canvasOf,mascot,spark,box,ink} from './pixels.js'
import {upgrades} from './gameplay.js'
import {mapFor,features} from './maps.js'
export const $=s=>document.querySelector(s)
export function el(tag,text,cls,click){
  const node=document.createElement(tag)
  if(text!=null)node.textContent=text
  if(cls)node.className=cls
  if(click)node.onclick=click
  return node
}
import {user,avatarSkin} from './identity.js'
export {user}
export function setupArt(){
  const g=$('#logo').getContext('2d')
  for(const [x,y] of [[4,7],[35,31],[38,4]])spark(g,x,y,'#fffacf')
  box(g,ink,18,1,11,10);box(g,'#ffb938',20,3,7,6)
  balloon(g,22,25,19)
  for(const x of [16,27]){
    box(g,ink,x,22,4,8);box(g,'#fff',x,22,2,2)
  }
  box(g,'#fff',9,15,6,3);box(g,'#ff9c86',12,30,5,3);box(g,'#ff9c86',31,30,5,3)
  box(g,ink,22,31,4,2)
  document.querySelectorAll('[data-art]').forEach(n=>n.append(canvasOf(icon(n.dataset.art))))
}
let timeout
export function notify(msg){
  clearTimeout(timeout)
  const output=$('output')
  output.hidden=false
  output.textContent=msg
  timeout=setTimeout(()=>output.hidden=true,2400)
}
export const modal=$('dialog')
export function dialog(title,...nodes){
  $('.dialogHead h2').textContent=title
  $('article').replaceChildren(...nodes)
  if(!modal.open)modal.showModal()
}
export function details(v,p){
  const u=user(v,p)
  const face=canvasOf(mascot(avatarSkin(u.avatar),0,false,u.avatar),'avatar')
  const id=p.seat<0?'电脑玩家':'局内 ID　'+u.id
  dialog(u.name,face,el('p',id),el('p',(p.seat>0?'座位 '+u.seat+'　·　':'')+'头像编号 '+u.avatar),
    el('p','命中 '+p.hits+' 次　·　积分 '+p.points),el('p','弹量 '+p.capacity+'　射程 '+p.range+'　移速 '+p.speed+'　护盾 '+Number(p.shield)))
}
export function roster(v,open){
  const result=[]
  for(const p of v.data.actors){
    const u=user(v,p),own=v.me.seat===p.seat
    const btn=el('button',null,'player c'+p.skin+(own?' self':'')+(p.hp?'':' dead'),()=>open(p.seat))
    btn.title=u.name+' · '+(p.seat<0?'电脑玩家':'ID '+u.id)+' · 头像 '+u.avatar
    const portrait=el('span',null,'portrait')
    portrait.append(canvasOf(mascot(avatarSkin(u.avatar),0,false,u.avatar)),el('small','P'+(p.skin+1)))
    const identity=el('span',null,'identity')
    identity.append(el('strong',u.name+(own?' · 我':'')),el('small',p.seat<0?'电脑玩家':'ID '+u.id))
    const lives=el('span',null,'lives')
    lives.setAttribute('aria-label','剩余 '+p.hp+' 颗心')
    if(!p.hp)lives.textContent='已出局'
    else for(let n=0;n<3;n++)lives.append(canvasOf(icon(p.hp>n?'heart':'empty')))
    btn.append(portrait,identity,lives)
    result.push(btn)
  }
  $('#roster').replaceChildren(...result)
}
export function instructions(id){
  const level=mapFor(id)
  const info=['可同时放置的水弹数，最多 5 颗。','十字水浪的长度，最多 6 格。','提升移动速度，最高 3 级。','自动抵挡一次水浪，不能叠加。']
  dialog('怎么玩',el('strong',level.name+'　'+level.tip),
    ...level.kinds.map(k=>el('p',features[k].join('　'))),
    el('p','黄色「我」标记和脚下光圈指向你的角色。用方向键或 WASD 移动，按空格放水弹。触屏可同时按方向和放水弹键。'),
    el('p','水弹在 2.3 秒后向四方爆开。绕到石块后躲避，留意连锁水浪。冲开木箱、灌木和圆桶，走到道具上就能拾取。'),
    ...upgrades.map((type,i)=>{
      const row=el('div',null,'power')
      row.append(canvasOf(icon(type)),el('span',['弹量','射程','移速','护盾'][i]+'　'+info[i]))
      return row
    }),
    el('p','每人三颗心，自己也会被击中。坚持到最后获胜，三分钟到时先比剩余生命，再比命中、破箱和拾取获得的积分。'),
    el('button','知道了','secondary',()=>modal.close()))
}
let audio,muted=false
export function soundInit(){
  if(!audio&&window.AudioContext)audio=new AudioContext()
  if(audio?.state==='suspended')audio.resume().catch(()=>{})
}
export function toggleSound(){
  soundInit()
  muted=!muted
  $('#sound').classList.toggle('mute',muted)
  $('#sound').setAttribute('aria-label',muted?'开启音效':'关闭音效')
  if(!muted)play('get')
}
export function play(kind){
  if(!audio||muted)return
  const notes={place:[290,520,.09],burst:[210,43,.31],get:[660,1320,.17],hurt:[360,108,.18],defend:[800,600,.12],warp:[455,1230,.17],go:[525,1040,.26],beep:[410,410,.1]}
  if(!notes[kind])return
  const [a,b,d]=notes[kind],osc=audio.createOscillator(),amp=audio.createGain(),t=audio.currentTime
  osc.type=kind==='burst'?'triangle':'sine'
  osc.frequency.setValueAtTime(a,t)
  osc.frequency.exponentialRampToValueAtTime(b,t+d)
  amp.gain.setValueAtTime(.001,t)
  amp.gain.exponentialRampToValueAtTime(.105,t+.01)
  amp.gain.exponentialRampToValueAtTime(.001,t+d)
  osc.connect(amp).connect(audio.destination)
  osc.start(t);osc.stop(t+d)
}
