import {catalogue,patrons} from './catalogue.js'
import {resourceURL,picturePath,gem,amount,describe,pad} from './board.js'
import {shops,titles} from './model.js'
const $=s=>document.querySelector(s)
const dialog=$('dialog'),grid=$('.collection')
const cards=catalogue()
cards.push(patrons.map((c,i)=>({...c,id:'p'+i,pack:3})))
const groups=[...shops,'人物']
let tab=0,color=-1,visible=[],focus=0
const src=(c,tier='play')=>resourceURL(picturePath(c.art,c.id),tier)
const original=c=>document.body.dataset.native?'/media/'+picturePath(c.art,c.id):src(c,'detail')
const caption=c=>groups[c.pack]+' · '+c.name+'，'+c.points+' 声望'+(c.price?'，减免'+titles[c.color]+'，费用'+describe(c.price):'，要求'+describe(c.need))
const count=(n,max)=>pad(n)+' / '+pad(max)
const source=c=>c.art<900000?'大都会艺术博物馆 · 开放馆藏':'宝石牌桌 · 数字油画'
function show(){
  $('nav').innerHTML=groups.map((t,k)=>'<button data-tab="'+k+'" aria-pressed="'+(tab===k)+'">'+t+' <small>'+pad(cards[k].length)+'</small></button>').join('')
  $('#filters').innerHTML=tab===3?'<span>达到人物要求后，来访可得 3 声望</span>':
    '<button data-color="-1" aria-pressed="'+(color===-1)+'">全部</button>'+
    titles.slice(0,5).map((t,k)=>'<button data-color="'+k+'" aria-label="减免'+t+'" aria-pressed="'+(color===k)+'">'+gem(k)+'<span>'+t+'</span></button>').join('')
  visible=cards[tab].filter(c=>color===-1||c.color===color)
  $('#count').textContent=visible.length+' 张'
  grid.innerHTML=visible.map((c,i)=>'<button data-index="'+i+'" class="frame" aria-label="'+caption(c)+'">'+
    '<span class="window"><img class="scene" data-file="'+picturePath(c.art,c.id)+'" loading="lazy" decoding="async" src="'+src(c)+'" alt="">'+
    (c.price?'<span class="badge">'+gem(c.color)+'</span>':'')+
    '<span class="caption"><b>'+c.name+'</b><strong>'+c.points+' <span>分</span></strong></span></span>'+
    '<span class="cost">'+amount(c.price??c.need)+'</span></button>').join('')
}
function inspect(i){
  focus=(i+visible.length)%visible.length
  const c=visible[focus]
  const info=c.price?'<p>永久减免<b>'+gem(c.color)+' 1</b></p><p>购买费用<b>'+amount(c.price)+'</b></p>':'<p>永久宝石要求<b>'+amount(c.need)+'</b></p>'
  dialog.innerHTML='<div class="detail"><div class="canvas"><img src="'+src(c,'detail')+'" alt="'+c.name+'"></div>'+
    '<div class="details"><button autofocus aria-label="关闭" data-close>×</button><div class="small">'+groups[tab]+'　'+count(focus+1,visible.length)+'</div>'+
    '<h2 id="art-title">'+c.name+'</h2><p>声望<b>'+c.points+' 分</b></p>'+info+
    '<div class="credit">'+source(c)+'</div><a href="'+original(c)+'" target="_blank" rel="noopener">'+(document.body.dataset.native?'查看原图':'单独打开大图')+' ↗</a>'+
    '<div class="turn"><button data-skip="-1">←　上一张</button><button data-skip="1">下一张　→</button></div></div></div>'
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
}
document.addEventListener('click',e=>{
  const el=e.target.closest('button')
  if(!el){
    if(e.target===dialog){
      const r=dialog.getBoundingClientRect()
      if(e.clientX<r.left||e.clientY<r.top||e.clientX>r.right||e.clientY>r.bottom)dialog.close()
    }
    return
  }
  const d=el.dataset
  if('tab'in d){tab=Number(d.tab);color=-1;show()}
  if('color'in d){color=Number(d.color);show()}
  if('index'in d)inspect(+d.index)
  if('close'in d)dialog.close()
  if('skip'in d){inspect(focus+Number(d.skip));dialog.querySelector('[data-skip="'+d.skip+'"]').focus({preventScroll:true})}
})
window.addEventListener('keydown',e=>{
  if(dialog.open&&['ArrowLeft','ArrowRight'].includes(e.key)){
    e.preventDefault()
    inspect(focus+(e.key==='ArrowRight'?1:-1))
  }
})
if(location.hash==='#table'){
  $('#join').textContent='返回牌桌'
  $('#join').onclick=e=>{if(history.length===1){e.preventDefault();window.close()}}
}
show()
