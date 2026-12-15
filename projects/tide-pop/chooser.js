import {maps,mapFor,features} from './maps.js'
import {thumbnail} from './scenery.js'
import {$,el,modal,dialog} from './ui.js'
const previews=new Map()
function picture(level){
  if(!previews.has(level))previews.set(level,thumbnail(level))
  return previews.get(level)
}
const labels=level=>level.kinds.map(k=>features[k][0]).join(' · ')||'经典对战'
const number=id=>String(id+1).padStart(2,'0')
export function describeMap(id){
  const level=mapFor(id)
  const info=el('div',null,'mapInfo')
  info.append(picture(level),el('p',level.tip))
  for(const k of level.kinds){
    const row=el('p')
    row.append(el('strong',features[k][0]),document.createTextNode('　'+features[k][1]))
    info.append(row)
  }
  dialog(number(id)+'　'+level.name,info)
}
export function chooseMap(id,select){
  const panel=el('div',null,'atlas'),filters=el('div',null,'filters')
  const gallery=el('div',null,'gallery'),summary=el('p',null,'mapSummary')
  const options=[['','全部'],...Object.entries(features).map(([k,v])=>[k,v[0]])]
  let shown=[]
  function pick(i){
    modal.close()
    if(i!==id)select(i)
  }
  function show(key){
    shown=[]
    const buttons=[]
    for(const [i,level] of maps.entries()){
      if(key&&!level.kinds.includes(key))continue
      shown.push(i)
      const button=el('button',null,'mapCard',()=>pick(i))
      button.setAttribute('aria-label',number(i)+' '+level.name+' '+labels(level))
      button.setAttribute('aria-pressed',String(i===id))
      button.title=level.tip
      const name=el('strong',level.name)
      const badge=el('i',i===id?'✓ 当前':number(i))
      button.append(picture(level),badge,name,el('small',level.kinds.length>3?level.kinds.length+' 种机关组合':labels(level)))
      button.onfocus=button.onpointerenter=()=>summary.textContent=level.name+'　'+level.tip
      buttons.push(button)
    }
    gallery.replaceChildren(...buttons)
    gallery.scrollTop=0
    filters.querySelectorAll('[data-kind]').forEach(n=>n.setAttribute('aria-pressed',String(n.dataset.kind===key)))
    summary.textContent=key?features[key][1]:'共 20 张地图，点击地图立即切换。所有玩家同步预览。'
  }
  for(const [key,label] of options){
    const b=el('button',label,null,()=>show(key))
    b.dataset.kind=key
    filters.append(b)
  }
  filters.append(el('button','随机选图','shuffle',()=>{
    const pool=shown.filter(i=>i!==id)
    if(pool.length)pick(pool[Math.floor(Math.random()*pool.length)])
  }))
  panel.append(filters,gallery,summary)
  show('')
  dialog('选择地图',panel)
}
export function mapButton(id,canChoose,pending) {
  const level=mapFor(id)
  const trigger=$('#mapChoice')
  trigger.disabled=pending
  const key=[id,canChoose].join('.')
  if(trigger.dataset.key===key)return
  trigger.dataset.key=key
  trigger.querySelector('span').textContent=level.name
  trigger.querySelector('b').textContent=canChoose?'选择地图':'说明'
  trigger.setAttribute('aria-label',(canChoose?'选择地图':'地图说明')+' · '+level.name)
  trigger.title=level.tip
  $('#board').setAttribute('aria-label',level.name+'竞技场，'+level.tip+'方向键或 WASD 移动，空格放水弹')
  if(modal.open&&modal.querySelector('.atlas,.mapInfo'))modal.close()
}
