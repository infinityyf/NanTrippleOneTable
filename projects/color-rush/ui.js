import {asset} from './sdk/resources.js'
import {portraitIndex,portraits} from './identity.js'
import {names,title} from './cards.js'
import planet from '@phosphor-icons/core/regular/planet.svg'
import sun from '@phosphor-icons/core/regular/sun.svg'
import club from '@phosphor-icons/core/regular/club.svg'
import diamond from '@phosphor-icons/core/regular/diamond.svg'
import lightning from '@phosphor-icons/core/regular/lightning.svg'
import spade from '@phosphor-icons/core/regular/spade.svg'
import leaf from '@phosphor-icons/core/regular/leaf.svg'
import heart from '@phosphor-icons/core/regular/heart.svg'
const avatarIcons={planet,sun,club,diamond,lightning,spade,leaf,heart}
const strokes={
 room:'M20 12H4m7-7-7 7 7 7',right:'M4 12h16m-7-7 7 7-7 7',
 volume:'M11 4 6 9H3v6h3l5 5zM15 8a5 5 0 0 1 0 8m3-11a9 9 0 0 1 0 14',
 mute:'M11 4 6 9H3v6h3l5 5zM16 9l6 6m0-6-6 6',
 book:'M12 6C8 4 5 4 2 5v14c4-1 6-1 10 1 4-2 6-2 10-1V5c-3-1-6-1-10 1v14',
 more:'M5 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2m7 0a1 1 0 1 0 0 2 1 1 0 1 0 0-2m7 0a1 1 0 1 0 0 2 1 1 0 1 0 0-2',
 log:'M3 4v6h6M4 9a9 9 0 1 1 0 7m8-9v6l3 2',
 sort:'M3 7h13m-4-4 4 4-4 4M21 17H8m4-4-4 4 4 4',
 cross:'M5 5l14 14M19 5 5 19',down:'M6 9l6 6 6-6',
 check:'M4 12l5 5L20 6',
 bell:'M4 17h16c-2-3-2-5-2-7a6 6 0 1 0-12 0c0 2 0 4-2 7m6 3q2 3 4 0M12 2v2',
 settings:'M3 6h4m4 0h10M3 18h10m4 0h4M3 12h10m4 0h4M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
 swap:'M3 7h17l-5-5M21 17H4l5 5',pencil:'M4 16 17 3l4 4L8 20l-5 1zM15 5l4 4M4 16l4 4',
 eye:'M2 12Q12-2 22 12 12 26 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 cw:'M21 4v6h-6m5 0a8.5 8.5 0 1 0 0 6'
}
export const ico=(key)=>'<svg class="symbol" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.85"><path d="'+strokes[key]+'"/></svg>'
export const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
export const btn=(action,text,cls='',disabled=false)=>'<button data-do="'+action+'" class="'+cls+'" '+(disabled?'disabled':'')+'>'+text+'</button>'
export const icon=(key,name,type=key)=>'<button data-do="'+key+'" class="icon" title="'+name+'" aria-label="'+name+'">'+ico(type)+'</button>'
export const pip=c=>'<i class="pip '+c+'"></i>'
export function front(c){
  const special=['swap','note'].includes(c.kind)
  const src=asset('play/'+(special?'xblank':c.color+c.kind)+'.webp')
  return '<span class="face"><img alt="'+esc(title(c))+'" draggable="false" src="'+src+'">'+
    (special?'<strong>'+ico(c.kind==='swap'?'swap':'pencil')+'<b>'+title(c)+'</b></strong>':'')+'</span>'
}
export const back='<span class="back"><i></i></span>'
export function avatar(p) {
  const index=portraitIndex(p.avatar)
  if(index===null)return '<span class="portrait fallback" aria-label="默认头像">'+esc(Array.from(p.name.trim())[0]??'？')+'</span>'
  return '<span class="portrait" data-avatar="'+index+'" data-icon="'+portraits[index]+'" aria-hidden="true">'+avatarIcons[portraits[index]]+'</span>'
}
export function badge(p,item,active) {
  return '<button class="badge '+(item.count===1?'last ':'')+(active?'lit':'')+'" data-player="'+p.seat+'" title="查看 '+esc(p.name)+' 的桌位 · '+p.seat+' 号位">'+avatar(p)+'<span class="who"><b>'+esc(p.name)+'</b><span class="left"><i></i><strong>'+item.count+'</strong> 张</span></span></button>'
}
export function describe(e,players){
  const name=seat=>players.find(p=>p.seat===seat)?.name??'玩家'
  const to=name(e.target),card=e.card?title(e.card):''
  const effect=e.card?.kind==='four'?'，等待 '+to+' 回应':
    e.card?.kind==='swap'&&e.target?'，向 '+to+' 提议换手':
    e.amount!==undefined?'，'+to+' 摸 '+e.amount+' 张并跳过':
    e.target?'，跳过 '+to:''
  return name(e.actor)+' '+({
    play:'打出 '+card+(e.color?' · '+names[e.color]+'色':'')+effect+(e.signaled?' · 已报单':''),
    draw:e.amount?'摸了一张牌':'无牌可摸，跳过',pass:'保留了新牌',signal:'报单！',
    catch:'指出 '+to+' 漏报，对方摸 '+e.amount+' 张',
    challenge:'质疑'+(e.success?'成功':'失败')+'，'+name(e.affected)+' 摸 '+e.amount+' 张',
    accept:'接受 +4，摸 '+e.amount+' 张',agree:'与 '+to+' 交换了手牌',decline:'谢绝换手',
    deal:'发好了牌',next:'开始下一局'
  }[e.type])
}
export function layout(){
  const compact=innerWidth<=860, short=innerHeight<=500
  const hand=document.querySelector('.hand'),others=[...document.querySelectorAll('.opponent')]
  const count=others.length
  for(const [i,el] of others.entries()){
    const side=!compact && count<=3 && count>1
    const top=!side || (i===1&&count===3)
    el.className='opponent '+(top?'north':i===0?'west':'east')
    if(top){
      const rows=short?1:compact?(count<=3?1:count<=6?2:3):1
      const columns=Math.ceil(count/rows), row=Math.floor(i/columns)
      const width=compact?98:short?78:82
      const nx=Math.min(columns,count-row*columns)
      el.style.left=(side?50:50+((i%columns+.5)/nx-.5)*Math.min(width,nx*(compact?33:18)))+'%'
      el.style.top=(rows===1?'var(--north)':(compact?60:54)+row*(innerHeight<620?32:43)+'px')
    }
  }
  if(!hand)return
  const cards=Array.from(hand.children)
  const n=cards.length
  if(!n)return
  // Reserve room for the full 16% lift before a card is selected. This keeps
  // the announcement button stationary while selecting, dragging and sorting.
  const call=document.querySelector('.prompt.calling')
  if(call){
    const piece=getComputedStyle(cards[0])
    const top=document.querySelector('.piles .caption').getBoundingClientRect().bottom
    const bottom=hand.getBoundingClientRect().bottom-parseFloat(piece.bottom)-parseFloat(piece.height)*1.16
    const space=bottom-top
    call.classList.toggle('compact',space<65)
    call.classList.toggle('docked',space<48)
    call.style.setProperty('--call-y',(top+bottom)/2-1+'px')
  }
  const available=hand.clientWidth, w=cards[0].offsetWidth
  const spacing=Math.max(Math.min(w*.74,(available-w-10)/Math.max(1,n-1)),Math.min(w*.45,compact?38:42))
  const total=w+(n-1)*spacing
  const overflow=total>available
  hand.classList.toggle('scroll',overflow)
  for(const [i,el] of cards.entries()){
    const t=(i-(n-1)/2)/Math.max(3,(n-1)/2)
    el.style.left=((overflow?8:(available-total)/2)+i*spacing)+'px'
    el.style.setProperty('--angle',(overflow?0:t*(compact?6:10))+'deg')
    el.style.setProperty('--lift',(overflow?0:t*t*w*.24)+'px')
  }
}
