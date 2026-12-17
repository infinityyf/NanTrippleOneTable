import {items,rarity,ranks,hues,powers,skins,room,limit,weight,price,capacity,market,contracts,recipes} from './kit.js'
import {zones,region} from './world.js'
import {leaders,crews,moves} from './crews.js'
import {orders,bid,upgrades,exchangeFee,craftFee,canCraft,atRisk} from './kit.js'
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
  }else if(id>=130){
    const b=leaders[id-130],crew=crews[b?b.crew:id-142]
    if(b){
      poly([[-27,-39],[-8,-39],[18,12],[-8,12]],crew.trim)
      poly([[8,-39],[27,-39],[8,11],[-12,11]],crew.coat)
      oval(0,11,29,29,gold);oval(0,11,22,22,crew.coat)
      c.translate(0,11);c.rotate(.24)
      const accent=b.id%2?gold:sand
      if(b.id===0||b.id===10){c.rotate(.56);poly([[-5,0],[0,-19],[5,0],[0,19]],accent);oval(0,0,4,4,white)}
      else if(b.id===1||b.id===6){oval(-6,3,10,10,accent);rect(-4,-6,20,8,1,accent);oval(-6,3,3,3,ink)}
      else if(b.id===2){oval(0,0,17,17,sand);rect(-2,-12,4,14,1,ink,null);rect(-2,-1,12,4,1,ink,null)}
      else if(b.id===3){oval(0,-9,7,7,accent);rect(-2,-3,4,19,1,accent,null);rect(1,10,7,5,1,accent,null)}
      else if(b.id===5||b.id===8){oval(0,0,13,13,null,gold,7);poly([[-8,-10],[0,-20],[8,-10],[0,-3]],white)}
      else if(b.id===7){oval(-2,-1,12,12,blue,accent);oval(-6,-6,5,4,white,null)}
      else{for(let j=-1;j<=1;j++)rect(-12,7*j-2,j?18:26,4,1,accent,null)}
    }else{
      rect(-29,-36,58,72,12,crew.coat);rect(-12,-30,24,7,3,ink)
      for(let i=0;i<=crew.id%3;i++)poly([[-18,i*10-15],[0,i*10-4],[18,i*10-15],[18,i*10-8],[0,i*10+3],[-18,i*10-8]],crew.trim,null)
      rect(-18,24,36,4,1,sand,null)
    }
  }else if(id>=126){
    if(id===127){for(const x of [-36,1]){rect(x,-15,36,30,11,'#587778');rect(x+6,-10,14,6,3,'#bedbd7',null)}}
    else if(id===128){oval(0,-3,32,34,null,ink,10);for(const x of [-39,16])rect(x,0,23,36,7,'#5d6551')}
    else{oval(0,0,34,30,id===126?'#667459':'#444f50');rect(-43,5,84,12,5,ink);rect(-24,-8,18,10,2,sand)}
  }else if(id===7){rect(-35,-21,70,54,6,'#767448');rect(-38,-27,76,15,3,'#535837');rect(-16,1,32,18,2,sand);rect(-8,7,17,5,1,brown,null)}
  else if(id===8){
    poly([[-22,-38],[22,-38],[26,30],[21,39],[-21,39],[-26,30]],'#dca237')
    rect(-21,-33,42,7,1,sand,null);rect(-24,-18,48,44,5,'#665633',ink,2)
    poly([[1,-14],[14,-14],[4,0],[13,0],[-7,23],[-3,7],[-13,7]],'#ffdc64',null)
  }else if(id===6||id%6===1){
    rect(-14,-34,28,22,5,white);rect(-20,-41,40,13,3,gold)
    rect(-28,-22,56,58,12,id===6?'#c04c43':color)
    rect(-25,-11,50,33,3,sand,ink,2)
    if(id===6){rect(-5,-7,10,25,1,'#d45039',null);rect(-13,1,26,9,1,'#d45039',null)}
    else poly([[-8,5],[3,-8],[0,3],[9,3],[-4,18],[0,6]],color)
    oval(-16,-16,6,3,white,null)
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
function mapPreview(canvas){
  const id=+canvas.dataset.region
  const m=region(id),c=canvas.getContext('2d')
  c.translate(60,180);c.fillStyle=zones[id][3];c.fillRect(-60,-180,360,240)
  for(const [w,color,ps] of [...m.roads.map(([w,,p])=>[w,'#dfcc9b',p]),...m.water.map(([w,p])=>[w,'#245965',p])]){
    c.strokeStyle=color;c.lineWidth=w;c.beginPath()
    for(const xy of ps)c.lineTo(...xy)
    c.stroke()
  }
  c.fillStyle='#163e30a8'
  for(const w of m.walls)if(w.type==='tree'){c.beginPath();c.arc(w.x,w.z,1.18,0,7);c.fill()}
  c.fillStyle='#edd9a1'
  for(const [x,z,w,d] of m.bridges)c.fillRect(x-w/2,z-d/2,w,d)
  c.fillStyle='#162d32'
  for(const [x,z,w,d] of m.huts)c.fillRect(x-w/2,z-d/2,w,d)
  for(const [i,[x,z,,radius]] of m.danger.entries()){
    c.beginPath();c.arc(x,z,radius+2,0,7);c.strokeStyle=i===2?'#ffe06c':'#ff7142';c.lineWidth=6;c.stroke()
  }
  for(const [i,[x,z]] of [m.start,...m.exits].entries()){
    c.beginPath();c.arc(x,z,i?9:11,0,7);c.fillStyle=i?'#72ffcb':'#ffc156';c.fill()
    c.strokeStyle='#102f31';c.lineWidth=4;c.stroke()
    if(!i){c.beginPath();c.arc(x,z,4,0,7);c.fillStyle='#142b2e';c.fill()}
  }
}
export function paintIcons(node){
  node.querySelectorAll('[data-region]').forEach(mapPreview)
  node.querySelectorAll('[data-item] canvas').forEach(c=>icon(c,+c.parentElement.dataset.item))
}
export function tooltip(){
  const tip=$('#tip')
  window.addEventListener('pointermove',e=>{
    if(e.pointerType==='touch'){tip.textContent='';return}
    const el=e.target.closest('[data-item]')
    if(!el){tip.textContent='';return}
    const id=+el.dataset.item,[name,type,value,w,desc]=items[id],r=rarity(id)
    tip.innerHTML='<b class="tint rank'+r+'">'+name+' · '+ranks[r]+'</b><p>'+type+'　'+w+' kg<br>'+desc+'</p><em>'+gold(value)+'</em>'
    const rect=el.getBoundingClientRect(),tipWidth=tip.offsetWidth
    const left=rect.left>tipWidth+16?rect.left-tipWidth-10:rect.right+10
    tip.style.left=Math.max(0,Math.min(innerWidth-tipWidth-5,left))+'px'
    tip.style.top=Math.max(0,Math.min(innerHeight-tip.offsetHeight-5,rect.top))+'px'
  })
}
export function dockUI(v,profile,tab,mode,sell,filter,busy,touch=false){
  const k=profile.kit,ready=mode==='ready',allow=v.canAct&&!ready&&!busy
  const tabs=['配装','仓库','商店','工坊','委托','选图']
  const map=v.data.map,area=region(map),leader=v.data.people[0],captain=leader.seat===v.me.seat,locked=leader.mode==='ready'
  const gear=[k.tool,k.second,k.helmet||null,k.vest?4:null,k.visor||null,k.headset||null,k.pack?5:null,k.badge||null]
  const sections=[]
  const list=(id,info,command,label,disabled=false)=>'<div class="listrow">'+cell(id,'inspect:'+id,'',true)+'<div class="grow"><b class="tint rank'+rarity(id)+'">'+items[id][0]+'</b><p>'+info+'</p></div>'+btn(label,command,'',disabled||!allow)+'</div>'
  if(tab===5){
    const crew=crews[map]
    sections.push('<div class="line"><h3>行动目的地</h3><small>'+(locked?'本局地图已锁定':captain?'准备后锁定全队地图':'由领队选择目的地')+'</small></div>'+
      '<div class="areas">'+zones.map((z,i)=>btn('<canvas data-region="'+i+'" width="360" height="240"></canvas><span>'+z[2]+'</span><small>'+['入门','常规','进阶','进阶','困难','困难'][i]+'</small>','select:'+i,'area '+(i===map?'chosen':''),!allow||locked||!captain||map===i)).join('')+'</div>'+
      '<div class="line"><h3>'+area.title+'　/　'+crew.name+'</h3>'+btn('查看路线','map','slim')+'</div><p class="note"><em>入口 · '+area.start[2]+'</em>　<span class="mint">绿色为撤离点</span><br>'+area.hint+'<br>'+crew.habit+'　·　'+area.boxes.length+' 处补给　·　4 个出口。接通'+area.radio[2]+'后可开启'+area.danger[2][2]+'，翻找时会引来守卫。</p>'+
      area.bosses.map(b=>list(130+b.id,b.name+' · '+b.site+'<br>'+moves[b.first][0]+' / 半血后增加'+moves[b.second][0],'map','路线')).join(''))
  }
  if(tab===0){
    sections.push('<div class="line label"><b>出发装备</b><small>点选卸下 · '+(touch?'点仓库武器选主副位':'仓库右键装副武器')+'</small></div><div class="grid gear">'+
      gear.map((id,j)=>cell(id,'unequip:'+['tool','second','helmet','vest','visor','headset','pack','badge'][j],id==null?['主武器','副武器','头部','身体','眼部','耳机','背包','配饰'][j]:items[id][0],allow)).join('')+'</div>')
  }
  if(tab<=1){
    sections.push(bagTitle(k)+grid(k.bag,room(k),'stash',allow))
    sections.push('<div class="line label"><b>个人仓库　<small>'+profile.store.length+' / '+capacity(profile)+'</small></b><div class="row">'+
      btn(['全部','装备','补给','其他'][filter],'filter','slim')+btn('整理','sort','slim',!allow)+btn(sell?'停止出售':'出售','sellmode','slim '+(sell?'on':''),!allow)+'</div></div>'+
      '<div class="grid">'+profile.store.map((id,i)=>!filter||filter===1&&['武器','防护','背具','配饰'].includes(items[id][1])||filter===2&&items[id][1]==='补给'||filter===3&&id>=8&&(id<42||id>53)?cell(id,(sell?'sell:':'equip:')+i,sell?gold(bid(profile,id)):'',allow):'').join('')+
      Array.from({length:filter?0:Math.max(0,(tab===1?capacity(profile):16)-profile.store.length)},()=>cell(null)).join('')+'</div>')
  }
  if(tab===2)sections.push('<h3>加价收购　·　再撤离 '+(2-profile.wins%2)+' 次轮换</h3>'+
    orders(profile).map(id=>list(id,zones[Math.floor((id-54)/12)][2]+'　·　按回收价的 185% 收购','sell:'+profile.store.indexOf(id),'卖出 '+gold(bid(profile,id)),!profile.store.includes(id))).join('')+
    '<h3>物资商人</h3><p class="note">升级工坊可降低进价。出售请前往仓库，首领换购在下方。</p>'+market.map(id=>list(id,items[id][4],'buy:'+id,gold(price(profile,id)),price(profile,id)>profile.coins)).join('')+
    '<h3>首领换购</h3><p class="note">上交信物永久解锁。每次换购从仓库扣除一枚对应凭证。</p>'+
    leaders.map(b=>list(b.trade,b.name+' · '+(profile.jobs.includes(48+b.id)?crews[b.crew].token:'交付'+b.trophy+'解锁'),'trade:'+b.id,gold(exchangeFee(b)),!profile.jobs.includes(48+b.id)||!profile.store.includes(142+b.crew)||profile.coins<exchangeFee(b))).join(''))
  if(tab===3)sections.push('<div class="line"><h3>地堡工作台　Lv. '+(profile.camp+1)+'</h3>'+btn(profile.camp===3?'已满级':'升级 · '+gold(upgrades[profile.camp]),'expand','',profile.camp===3||!allow)+'</div><p class="note">升级增加 16 格仓库，解锁新配方。制作消耗仓库材料及标注的加工费。</p>'+
    recipes.map(([id,a,b],j)=>list(id,items[a][0]+' ＋ '+items[b][0],'craft:'+j,!canCraft(profile,j)?'未解锁':craftFee(j)?gold(craftFee(j)):'制作',!canCraft(profile,j)||profile.coins<craftFee(j)||!profile.store.includes(a)||!profile.store.includes(b))).join(''))
  if(tab===4)sections.push('<h3>沿岸委托　'+profile.jobs.length+' / '+contracts.length+'</h3><p class="note">接通电台后撤离，或将物资存入仓库后交付。首领信物委托可解锁换购。</p>'+
    [...contracts.slice(48),...contracts.slice(0,48)].filter(c=>!profile.jobs.includes(c.key)).sort((a,b)=>+(b.item?profile.store.includes(b.item):profile.survey.includes(b.zone))-+(a.item?profile.store.includes(a.item):profile.survey.includes(a.zone))).map(c=>
      '<div class="listrow"><div class="grow"><b>'+zones[c.zone][2]+'　/　'+(c.item?'交付 '+items[c.item][0]:'接通 '+zones[c.zone][6])+'</b><p>'+gold(c.reward)+(c.key>=48?' · 解锁 '+items[leaders[c.key-48].trade][0]:'')+' · 15 经验</p></div>'+btn('提交','job:'+c.key,'',!allow||!(c.item?profile.store.includes(c.item):profile.survey.includes(c.zone)))+'</div>').join(''))
  const team=v.data.people.filter(p=>p.mode==='ready').length
  const name=esc(v.me.name)
  return '<div class="brand"><h1>雾汀行动</h1><small>MARSH RUN  /  01</small></div>'+
    '<div id="dock"><div class="skinline">'+btn('‹','skin:-1','',!allow)+'<div class="skintext"><b>'+skins[k.skin]+'</b><br><small>拖动旋转　·　'+(k.skin+1)+' / 4</small></div>'+btn('›','skin:1','',!allow)+'</div><div class="row">'+btn('返回房间','back')+btn(area.title+' ▾','areas')+btn('操作','guide')+'</div></div>'+
    '<div class="panel"><header><div><h2>'+name+'　<em>Lv. '+(1+Math.floor(profile.xp/120))+'</em></h2><small>'+profile.xp+' 经验　·　撤离 '+profile.wins+' / '+profile.runs+'　·　'+(busy?'同步中':ready?'配装锁定':'个人地堡')+'</small></div><span class="coin">◉　'+gold(profile.coins)+'</span></header>'+
    '<nav>'+tabs.map((t,i)=>btn(t,'tab:'+i,tab===i?'on':'')).join('')+'</nav><div class="roll">'+sections.map(s=>'<section>'+s+'</section>').join('')+'</div>'+
    '<footer class="line"><div><b>'+(ready?'等待队友　'+team+' / '+v.players.length:sell?'出售中 · 点选仓库物品':area.title+'　·　'+v.players.length+' 人')+'</b><p>'+(sell?'交易立即生效':ready?'全员准备后出发':'携带价值 '+gold(atRisk(k))+' · 失败会丢失')+'</p></div>'+btn(ready?'已准备':busy?'同步中…':!captain&&!locked?'等领队选图':v.players.length>1?'准备出发':'进入行动　↗','join','big',!allow||!captain&&!locked)+'</footer></div>'
}
