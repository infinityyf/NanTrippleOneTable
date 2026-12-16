import {make,$} from './ui.js'
import {mapOf} from './table.js'
import {icon,symbolFor} from './icons.js'
import {placeInfo,placeMatches} from './places.js'

// Decorate text only. Preserve all existing buttons, listeners and form state.
export function placeTips(get){
  const tip=make('div')
  tip.id='placeTip'
  tip.setAttribute('role','tooltip')
  let anchor
  function hide(){
    anchor?.removeAttribute('aria-describedby')
    anchor=null
    tip.remove()
  }
  function show(el){
    if(!el||el===anchor||!get())return
    hide()
    const space=el.closest('.space'),label=space?space.querySelector('b'):el
    const name=label.textContent
    const info=placeInfo(get(),name,Number(space?.dataset.index??el.dataset.at))
    if(!info)return
    anchor=el
    el.setAttribute('aria-describedby',tip.id)
    const header=make('header'),title=make('strong','',name)
    title.append(make('small','',info.subtitle))
    header.append(icon(info.b?symbolFor(info.b):info.symbol),title)
    tip.replaceChildren(header)
    tip.style.setProperty('--district',info.color)
    if(info.text)tip.append(make('div','',info.text))
    for(const [key,value] of info.rows){
      const row=make('div','',key)
      row.append(make('b','',value))
      tip.append(row)
    }
    // Native modal dialogs live in the top layer. Keep the tip out of the
    // scrolling sheet, and put it to the right of the dialog when possible.
    const modal=el.closest('dialog')
    const parent=modal??document.body
    parent.append(tip)
    const r=label.getBoundingClientRect(),w=tip.offsetWidth,h=tip.offsetHeight
    const right=modal?.getBoundingClientRect().right??r.right
    const x=right+w+18<innerWidth?right+10:r.right+w+18<innerWidth?r.right+10:
      r.left>w+18?r.left-w-10:innerWidth-w-8
    let y=x<r.right&&x+w>r.left?(r.top>h+12?r.top-h-8:r.bottom+8):r.top-14
    if(el.closest('.prompt')){
      const edge=$('.prompt').getBoundingClientRect().top
      y=Math.min(y,edge-h-10)
    }
    tip.style.left=Math.max(8,x)+'px'
    tip.style.top=Math.max(8,Math.min(y,innerHeight-h-8))+'px'
  }
  const target=e=>e.target.closest?.('.placeName,.space')
  // Camera motion under a stationary cursor must not open a new tooltip.
  document.addEventListener('pointermove',e=>{
    if(e.pointerType==='touch'||e.buttons)return
    const label=e.target.closest('.space b,.placeName')
    if(label)show(target(e))
    else if(anchor)hide()
  })
  document.addEventListener('pointerout',e=>{if(anchor&&!anchor.contains(e.relatedTarget))hide()})
  document.addEventListener('pointerdown',e=>{
    hide()
    if(e.pointerType==='touch'&&!e.target.closest('button,label'))show(target(e))
  })
  document.addEventListener('focusin',e=>{
    if(e.target.matches(':focus-visible'))show(target(e)??e.target.querySelector('.placeName:only-child'))
  })
  document.addEventListener('focusout',hide)
  document.addEventListener('keydown',e=>{if(e.key==='Escape')hide()})
  document.addEventListener('scroll',hide,true)
  $('dialog').addEventListener('close',hide)
  window.addEventListener('resize',hide)
  function decorate(text){
    if(!text.parentElement||text.parentElement.closest('.placeName,#throwRack,svg,select,option,.playerId,input,textarea'))return
    const str=text.data,parts=[]
    let start=0
    for(const match of placeMatches(mapOf(get().data),str)){
      const el=make('span','placeName',match[0])
      if(!text.parentElement.closest('button,label'))el.tabIndex=0
      const numbered=str.slice(0,match.index).match(/第 (\d+) 格 · $/)
      if(numbered)el.dataset.at=Number(numbered[1])-1
      if(start<match.index)parts.push(str.slice(start,match.index))
      parts.push(el)
      start=match.index+match[0].length
    }
    if(!parts.length)return
    if(start<str.length)parts.push(str.slice(start))
    if(parts.length>1&&text.parentElement.matches('button')){
      const wrap=make('span')
      wrap.append(...parts)
      text.replaceWith(wrap)
    }else text.replaceWith(...parts)
  }
  const observer=new MutationObserver(records=>{
    if(anchor&&(!anchor.isConnected||anchor.closest('[hidden]')))hide()
    if(!get())return
    const texts=new Set()
    for(const record of records)for(const child of record.addedNodes){
      if(!child.isConnected)continue
      if(child.nodeType===Node.TEXT_NODE)texts.add(child)
      else{
        const walker=document.createTreeWalker(child,NodeFilter.SHOW_TEXT)
        while(walker.nextNode())texts.add(walker.currentNode)
      }
    }
    texts.forEach(decorate)
  })
  for(const el of document.querySelectorAll('.copy,#sheet,#streets,output,#tip'))
    observer.observe(el,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']})
  return hide
}
