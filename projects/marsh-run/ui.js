import {items,rarity,ranks,hues,powers,skins,room,limit,weight,price,capacity,market,contracts,recipes} from './kit.js'
import {zones} from './world.js'
export const $=s=>document.querySelector(s)
export const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
export const gold=n=>n.toLocaleString('zh-CN')+' 元'
export const btn=(name,cmd,cls='',off=false)=>'<button class="'+cls+'" data-cmd="'+cmd+'" '+(off?'disabled':'')+'>'+name+'</button>'
const cell=(id,cmd,text='',allow=true)=>id==null?'<div class="cell empty"><small>'+text+'</small></div>':
  btn('<canvas width="144" height="112"></canvas><span>'+esc(text||items[id][0])+'</span>',cmd,'cell rank'+rarity(id),!allow).replace('class=', 'data-item="'+id+'" class=')
export function grid(list,size,method,allow=true){
  return '<div class="grid">'+Array.from({length:Math.max(size,list.length)},(_,j)=>cell(list[j],method+':'+j,'',allow)).join('')+'</div>'
}
export const bagTitle=k=>'<div class="line label"><b>随身背包　<small>'+k.bag.length+' / '+room(k)+'</small></b><small>负重　'+weight(k.bag)+' / '+limit(k)+' kg</small></div>'
const icons=new Map()
function icon(canvas,id){
  const c=canvas.getContext('2d')
  if(icons.has(id)){c.drawImage(icons.get(id),0,0);return}
  const ink='#132321',sand='#ffdfa6',gold='#efa73f',white='#eef3de',blue='#62969a',brown='#995b36'
  const color=powers[id]?['#879188','#75785e','#af8253','#545f5a'][id%4]:[blue,'#d97846','#d5a945','#b76471','#80b895','#aa87c1'][id%6]
  c.translate(72,57);c.lineJoin='round';c.lineCap='round'
  const path=(p,fill,stroke=ink,width=4)=>{
    c.beginPath();p(c);if(fill){c.fillStyle=fill;c.fill()}
    if(stroke){c.lineWidth=width;c.strokeStyle=stroke;c.stroke()}
  }
  const rect=(x,y,w,h,r,col,line=ink,l=4)=>path(c=>c.roundRect(x,y,w,h,r),col,line,l)
  const oval=(x,y,w,h,col,line=ink,l=4)=>path(c=>c.ellipse(x,y,w,h,0,0,7),col,line,l)
  const poly=(a,col,line=ink,l=4)=>path(c=>{a.forEach(([x,y])=>c.lineTo(x,y));c.closePath()},col,line,l)
  oval(0,37,44,6,'#0c18186b',null)
  c.rotate(-.24)
  if(powers[id]){
    c.rotate(-.17);c.scale(.93,.82)
    rect(-45,0,18,30,5,brown)
    rect(10,-12,43,24,6,'#567171')
    rect(41,-13,20,23,3,ink)
    rect(-45,-23,65,40,11,color);rect(-32,-31,31,11,4,ink)
    rect(-53,-12,9,23,3,'#536c69');rect(-25,-10,31,13,2,ink);rect(-17,-7,13,6,1,sand,null)
    for(let i=0;i<2+id%4;i++)rect(12+i*5,-13,4,23,2,sand,ink,1)
    oval(-32,-11,5,2.4,white,null)
  }else if(id===4){
    poly([[-33,-36],[-14,-40],[-10,-21],[10,-21],[14,-40],[33,-36],[31,-9],[40,9],[34,39],[-34,39],[-40,9],[-31,-9]],'#66775d')
    for(let i=0;i<3;i++)rect(-31+i*21,1,19,28,4,'#465846',ink,3)
    rect(-19,-14,37,8,2,sand,ink,2)
  }else if(id===5){
    rect(-24,-42,48,24,9,brown);rect(-42,-16,84,46,8,'#88633e')
    rect(-32,-33,64,71,12,id===4?'#678769':'#c88642')
    rect(-26,1,52,27,6,'#d39b56');rect(-29,-26,58,26,5,id===4?'#466860':brown)
    for(const x of [-21,10]){rect(x,-29,11,52,3,brown);rect(x-1,-4,13,10,2,gold,ink,2)}
  }else if(id>=126){
    if(id===127){for(const x of [-36,1]){rect(x,-15,36,30,11,'#587778');rect(x+6,-10,14,6,3,'#bedbd7',null)}}
    else if(id===128){oval(0,-3,32,34,null,ink,10);for(const x of [-39,16])rect(x,0,23,36,7,'#5d6551')}
    else{oval(0,0,34,30,id===126?'#667459':'#444f50');rect(-43,5,84,12,5,ink);rect(-24,-8,18,10,2,sand)}
  }else if(id===7){rect(-35,-21,70,54,6,'#767448');rect(-38,-27,76,15,3,'#535837');rect(-16,1,32,18,2,sand);rect(-8,7,17,5,1,brown,null)}
  else if(id===6||id===8||id%6===1){
    rect(-14,-34,28,22,5,white);rect(-20,-41,40,13,3,gold)
    rect(-28,-22,56,58,12,id===6?'#c04c43':color)
    rect(-25,-11,50,33,3,sand,ink,2)
    if(id===6){rect(-5,-7,10,25,1,'#d45039',null);rect(-13,1,26,9,1,'#d45039',null)}
    else if(id===8){rect(-25,-13,50,40,5,'#5699b7',ink,2);oval(0,8,8,10,white,null)}
    else poly([[-8,5],[3,-8],[0,3],[9,3],[-4,18],[0,6]],color)
    oval(-16,-16,6,3,white,null)
  }else if(id===17||id===56){
    rect(-27,-30,54,65,9,'#c07838');oval(0,-30,27,8,'#a5b7af');rect(-29,-18,58,36,4,sand,ink,2);oval(0,0,14,11,'#aa4f30',null)
  }else if(id===14||id===55||id===63){
    rect(-29,-37,58,77,5,brown);rect(-27,-36,53,70,4,sand)
    for(let j=0;j<6;j++)rect(-19,-20+j*7,31-j,2,0,ink,null)
  }else if(id===11||id===12||id>=48&&id<=53||id%6===2){
    for(let i=0;i<8;i++){c.rotate(Math.PI/4);rect(-8,-42,16,24,3,gold)}
    oval(0,0,34,34,brown);oval(0,0,26,26,sand);oval(0,0,18,18,color)
    poly([[0,-14],[5,-4],[13,0],[4,4],[0,14],[-4,4],[-13,0],[-5,-4]],white,ink,2)
  }else if(id===13||id%6===3){
    poly([[-36,8],[-16,-29],[13,-40],[35,-1],[29,24],[0,38],[-30,28]],color)
    poly([[-16,-29],[13,-40],[2,7],[-30,28]],'#c4f9f1',ink,2)
    poly([[2,7],[35,-1],[0,38]],blue,ink,2)
  }else if(id===14||id%6===4){
    rect(-30,-36,60,77,5,brown);rect(-29,-37,57,71,5,sand)
    rect(-22,-35,8,68,1,color,ink,2)
    for(let y=-16;y<=17;y+=10)rect(-6,y,y<13?25:15,3,1,brown,null)
  }else{
    poly([[-38,-22],[10,-37],[39,-20],[39,21],[-7,38],[-38,21]],color)
    poly([[-38,-22],[10,-37],[39,-20],[-7,-4]],sand)
    poly([[-38,-22],[-7,-4],[-7,38],[-38,21]],brown)
    poly([[-21,-13],[24,-28],[32,-24],[-14,-9],[-14,14],[-21,10]],gold,ink,2)
    rect(5,2,22,12,1,white,ink,2)
  }
  icons.set(id,canvas)
}
export function paintIcons(node){
  node.querySelectorAll('[data-item] canvas').forEach(c=>icon(c,+c.parentElement.dataset.item))
}
export function tooltip(){
  const tip=$('#tip')
  window.addEventListener('pointermove',e=>{
    const el=e.target.closest('[data-item]')
    if(!el){tip.textContent='';return}
    const id=+el.dataset.item,[name,type,value,w,desc]=items[id],r=rarity(id)
    tip.innerHTML='<b class="tint rank'+r+'">'+name+' · '+ranks[r]+'</b><p>'+type+'　'+w+' kg<br>'+desc+'</p><em>'+gold(value)+'</em>'
    tip.style.left=Math.max(0,Math.min(innerWidth-234,e.clientX+15))+'px';tip.style.top=Math.max(0,Math.min(innerHeight-155,e.clientY+15))+'px'
  })
}
export function dockUI(v,profile,tab,mode,sell,filter,busy){
  const k=profile.kit,ready=mode==='ready',allow=v.canAct&&!ready&&!busy
  const tabs=['配装','仓库','商店','工坊','委托']
  const gear=[k.tool,k.second,k.helmet||null,k.vest?4:null,k.visor||null,k.headset||null,k.pack?5:null,k.badge||null]
  const sections=[]
  if(tab===0){
    sections.push('<div class="line label"><b>出发装备</b><small>点选卸下 · 仓库右键装副武器</small></div><div class="grid gear">'+
      gear.map((id,j)=>cell(id,'unequip:'+['tool','second','helmet','vest','visor','headset','pack','badge'][j],id==null?['主武器','副武器','头部','身体','眼部','耳机','背包','配饰'][j]:items[id][0],allow)).join('')+'</div>')
  }
  if(tab<=1){
    sections.push(bagTitle(k)+grid(k.bag,room(k),'stash',allow))
    sections.push('<div class="line label"><b>个人仓库　<small>'+profile.store.length+' / '+capacity(profile)+'</small></b><div class="row">'+
      btn(['全部','装备','补给','其他'][filter],'filter','slim')+btn('整理','sort','slim',!allow)+btn(sell?'停止出售':'出售','sellmode','slim '+(sell?'on':''),!allow)+'</div></div>'+
      '<div class="grid">'+profile.store.map((id,i)=>!filter||filter===1&&['武器','防护','背具','配饰'].includes(items[id][1])||filter===2&&items[id][1]==='补给'||filter===3&&id>=8&&(id<42||id>53)?cell(id,(sell?'sell:':'equip:')+i,sell?gold(items[id][2]):'',allow):'').join('')+
      Array.from({length:filter?0:Math.max(0,(tab===1?capacity(profile):16)-profile.store.length)},()=>cell(null)).join('')+'</div>')
  }
  const list=(id,info,command,label,disabled=false)=>'<div class="listrow">'+cell(id,'inspect:'+id,'',true)+'<div class="grow"><b class="tint rank'+rarity(id)+'">'+items[id][0]+'</b><p>'+info+'</p></div>'+btn(label,command,'',disabled||!allow)+'</div>'
  if(tab===2)sections.push('<h3>物资商人</h3><p class="note">工坊每升一级，商人折扣增加。出售物品请前往仓库。</p>'+market.map(id=>list(id,items[id][4],'buy:'+id,gold(price(profile,id)),price(profile,id)>profile.coins)).join(''))
  if(tab===3)sections.push('<div class="line"><h3>地堡工作台　Lv. '+(profile.camp+1)+'</h3>'+btn(profile.camp===3?'已满级':'升级 · '+gold(150*(1+profile.camp)),'expand','',profile.camp===3||!allow)+'</div><p class="note">升级增加 16 格仓库，解锁新配方。制作会消耗仓库材料。</p>'+
    recipes.map(([id,a,b],j)=>list(id,items[a][0]+' ＋ '+items[b][0],'craft:'+j,j>5+profile.camp*2?'未解锁':'制作',j>5+profile.camp*2||!profile.store.includes(a)||!profile.store.includes(b))).join(''))
  if(tab===4)sections.push('<h3>沿岸委托　'+profile.jobs.length+' / '+contracts.length+'</h3><p class="note">接通电台后安全撤离，或将物资存入仓库后交付。</p>'+
    contracts.filter(c=>!profile.jobs.includes(c.key)).sort((a,b)=>+(b.item?profile.store.includes(b.item):profile.survey.includes(b.zone))-+(a.item?profile.store.includes(a.item):profile.survey.includes(a.zone))).map(c=>
      '<div class="listrow"><div class="grow"><b>'+zones[c.zone][2]+'　/　'+(c.item?'交付 '+items[c.item][0]:'接通 '+zones[c.zone][6])+'</b><p>'+gold(c.reward)+' · 15 经验</p></div>'+btn('提交','job:'+c.key,'',!allow||!(c.item?profile.store.includes(c.item):profile.survey.includes(c.zone)))+'</div>').join(''))
  const team=v.data.people.filter(p=>p.mode==='ready').length
  const name=esc(v.me.name)
  return '<div class="brand"><h1>雾汀行动</h1><small>MARSH RUN  /  01</small></div>'+
    '<div id="dock"><div class="skinline">'+btn('‹','skin:-1','',!allow)+'<div class="skintext"><b>'+skins[k.skin]+'</b><br><small>拖动旋转　·　'+(k.skin+1)+' / 4</small></div>'+btn('›','skin:1','',!allow)+'</div><div class="row">'+btn('返回房间','back')+btn('地图','map')+btn('操作','guide')+'</div></div>'+
    '<div class="panel"><header><div><h2>'+name+'　<em>Lv. '+(1+Math.floor(profile.xp/120))+'</em></h2><small>'+profile.xp+' 经验　·　撤离 '+profile.wins+' / '+profile.runs+'　·　'+(busy?'同步中':ready?'配装锁定':'个人地堡')+'</small></div><span class="coin">◉　'+gold(profile.coins)+'</span></header>'+
    '<nav>'+tabs.map((t,i)=>btn(t,'tab:'+i,tab===i?'on':'')).join('')+'</nav><div class="roll">'+sections.map(s=>'<section>'+s+'</section>').join('')+'</div>'+
    '<footer class="line"><div><b>'+(ready?'等待队友　'+team+' / '+v.players.length:sell?'出售中 · 点选仓库物品':'青芦港出发　·　'+v.players.length+' 人')+'</b><p>'+(sell?'交易立即生效':ready?'全员准备后出发':'随身物品在撤离失败时丢失')+'</p></div>'+btn(ready?'已准备':busy?'同步中…':v.players.length>1?'准备出发':'进入行动　↗','join','big',!allow)+'</footer></div>'
}
