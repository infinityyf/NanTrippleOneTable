import {mapUnderlay} from './atlas.js'
import {zones,region as getMap,near,distance} from './world.js'
import {crews,leaders,moves} from './crews.js'
import {items,powers,room} from './kit.js'
const ink='#122423e6',gold='#ffd076',mint='#88f7cc',warm='#fff2cf',red='#ff8564'
function box(c,x,y,w,h,color,r=5){
  c.fillStyle=color;c.beginPath();c.roundRect(x,y,w,h,r);c.fill()
}
function text(c,x,y,str,size=13,color=warm,align='left'){
  c.textAlign=align;c.font='700 '+size+'px "Microsoft YaHei",sans-serif'
  c.fillStyle=color;c.fillText(str,x,y)
}
function dot(c,x,y,r,fill){
  c.fillStyle=fill;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()
}
export function chart(canvas,d,seat,target){
  const c=canvas.getContext('2d')
  c.fillStyle='#24474b';c.fillRect(0,0,1440,960)
  const x=a=>(a+60)*4,y=b=>(b+180)*4
  function rect(X,Z,w,h,fill){c.fillStyle=fill;c.fillRect(x(X)-2*w,y(Z)-2*h,w*4,h*4)}
  const map=getMap(d.map),{landmarks,exits,radio,danger}=map
  c.drawImage(mapUnderlay(d.map),0,0)
  for(const [i,[a,b,,r]] of danger.entries()){
    const boss=map.bosses[i],cleared=boss?d.defeated.includes(boss.id):d.online.includes(d.map)
    const fill=cleared?mint:i===2?gold:red
    c.strokeStyle=fill;c.lineWidth=3;c.setLineDash([8,5])
    dot(c,x(a),y(b),r*4,fill+'38');c.stroke();c.setLineDash([])
    const line=boss?(cleared?'已击退 ':'首领 ')+boss.name:cleared?'物资库已解锁':'物资库 · 需电台'
    const v=Math.min(933,y(b)+46)
    const u=Math.max(79,Math.min(1361,x(a)+(d.map===0&&boss?66:0)))
    box(c,u-77,v-19,154,26,ink)
    text(c,u,v,line,17,fill,'center')
  }
  c.shadowColor='#101d20';c.shadowBlur=4
  for(const [a,b,label] of landmarks)text(c,x(a),y(b),label,15,warm,'center')
  text(c,x(radio[0]),y(radio[1])-10,'◆',26,d.online.includes(d.map)?mint:gold,'center')
  // Pin names toward the outer edge to keep the interior legible.
  function pin(a,b,name,color,entry){
    const u=x(a),v=y(b),w=26+name.length*20
    const cx=Math.max(w/2+5,Math.min(1435-w/2,u))
    const cy=v>850?v+32:v-32
    box(c,cx-w/2,cy-16,w,32,ink,6)
    text(c,cx,cy+7,name,20,color,'center')
    dot(c,u,v,16,ink)
    c.strokeStyle=color;c.lineWidth=3;c.stroke()
    text(c,u,v+7,entry?'入':'出',19,color,'center')
  }
  pin(...map.start,'#ffbc62',true)
  for(const [a,b,name] of exits)pin(a,b,name,mint,false)
  for(const p of d.people)if(!['out','lost'].includes(p.mode)){
    dot(c,x(p.x),y(p.z),10,ink);dot(c,x(p.x),y(p.z),7,p.seat===seat?'#fff':mint)
    if(p.seat===seat)text(c,x(p.x)+(p.x>284?-32:32),y(p.z)+7,'你',19,'#fff','center')
  }
  if(target){
    c.beginPath();c.arc(x(target[0]),y(target[1]),exits.includes(target)?21:13,0,Math.PI*2)
    c.strokeStyle=gold;c.lineWidth=4;c.stroke()
  }
  c.shadowBlur=0
}
export function interaction(d,p){
  if(p?.mode!=='live')return null
  const other=d.people.find(q=>q.mode==='down'&&distance(p,q)<2.25)
  if(other)return {op:'revive',label:'救援队友',target:other.seat}
  const {exits,radio}=getMap(d.map)
  const exit=exits.find(e=>near(p,e)<2.1)
  if(exit)return {op:'exit',label:'撤离 · '+exit[2]}
  const i=d.map
  if(near(p,radio)<2.4)return {op:d.online.includes(i)?'radio':'tune',label:(d.online.includes(i)?'已记录':'接通')+' · '+radio[2],target:i}
  const b=d.crates.filter(b=>!b.empty&&distance(p,b)<2.25).sort((a,b)=>(b.tier===3?1:0)-(a.tier===3?1:0)||distance(p,a)-distance(p,b))[0]
  if(!b)return null
  if(b.tier===2&&!d.online.includes(i))return {op:'radio',label:'请先接通'+radio[2]}
  return {op:'open',target:b.idx,label:b.tier===3?'查看首领遗物':b.open?'查看物资':b.tier===2?'开启物资库':b.tier?'搜索高价值箱':'搜索补给箱'}
}
function arrow(c,W,H,cx,cy,to,label,color){
  const dx=to[0]-cx,dy=to[1]-cy,dist=Math.hypot(dx,dy)
  if(dist<128)return
  const m=Math.min(1,(W*.5-93)/Math.abs(dx),(H*.5-99)/Math.abs(dy))
  const x=cx+dx*m,y=cy+dy*m
  box(c,x-57,y-13,114,26,ink)
  text(c,x,y+4,label,12,color,'center')
}
function bearing(c,x,y,from,to,label,color){
  const a=Math.atan2(to[1]-from.z,to[0]-from.x)
  box(c,x-66,y-12,132,24,ink)
  text(c,x+9,y+4,label,12,color,'center')
  c.save();c.translate(x-53,y);c.rotate(a)
  c.fillStyle=color;c.beginPath();c.moveTo(7,0);c.lineTo(-5,-6);c.lineTo(-2,0);c.lineTo(-5,6);c.fill()
  c.restore()
}
import {paintEffects} from './effects.js'
export function hud(c,v,projection,p,me,target,dialog,fx,insets){
  const d=v.data,{screen,unit}=projection,W=innerWidth,H=innerHeight
  const compact=!!insets,narrow=W<560
  const left=insets?.left||0,top=insets?.top||0,right=insets?.right||0
  c.clearRect(0,0,W,H)
  const region=d.map,map=getMap(region),{huts,exits,landmarks,radio}=map
  const seconds=Math.ceil(d.left/1000)
  const time=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
  if(region===3||region===5){
    c.fillStyle=region===3?'#e5f7ff14':'#5d463326';c.fillRect(0,0,W,H)
    for(let i=0;i<115;i++){
      const x=(i*274.371+d.time*(region===3?.024:.111))%W,y=(i*113.124+d.time*.063)%H
      if(region===3)dot(c,x,y,1+i%3*.54,'#ffffff9d')
      else box(c,x,y,6,1,'#f3c48155')
    }
  }
  paintEffects(c,d,projection,fx,W,H)
  if(d.me?.sound>=0){
    const a=(d.me.sound-4)*Math.PI/4
    text(c,W/2+Math.sin(a)*131,H/2-Math.cos(a)*131,'脚步',13,gold,'center')
  }
  if(compact){
    const x=left+8,y=top+8,live=me?.mode==='live'
    box(c,x,y,158,live?70:27,ink,8)
    text(c,x+10,y+18,zones[region][2],13)
    text(c,x+148,y+18,time,14,seconds<90?red:gold,'right')
    if(live){
      const bar=(dy,name,value,max,color)=>{
        text(c,x+10,y+dy,name,11,color)
        box(c,x+39,y+dy-8,75,6,'#41524c')
        box(c,x+39,y+dy-8,75*value/max,6,color)
        text(c,x+148,y+dy,Math.ceil(value),12,color,'right')
      }
      bar(39,'生命',me.hp,me.max,me.hp<40?red:mint)
      bar(59,'体力',d.me.stamina,100,gold)
    }
  }else{
    box(c,15,15,210,53,ink,7)
    text(c,29,39,zones[region][2],17);text(c,210,41,time,20,seconds<90?red:gold,'right')
    text(c,29,57,d.online.includes(region)?map.danger[2][2]+'已解锁 · 可撤离':'接通 '+zones[region][6]+' 或前往撤离点',11,mint)
  }
  let row=0
  for(const t of d.people){
    if(t.seat===me?.seat)continue
    const y=compact?top+(narrow?131:82)+row*21:78+row*29
    const x=compact?left+8:15
    row++
    box(c,x,y,compact?140:175,compact?19:25,ink)
    text(c,x+8,y+(compact?14:17),v.players.find(a=>a.seat===t.seat)?.name?.slice(0,compact?6:9)||'队员',compact?11:13)
    text(c,x+(compact?132:165),y+(compact?14:17),({down:'待救援',out:'已撤离',lost:'已失联'})[t.mode]||t.hp+' HP',12,t.mode==='down'?red:mint,'right')
    if(t.mode==='live'||t.mode==='down'){
      const [x,z]=screen(t.x,t.z,2.34)
      text(c,x,z,'▼ '+t.seat+'P',15,mint,'center')
    }
  }
  const X=W-99,Y=99
  if(compact){
    c.save()
    const radius=narrow?Math.min(52,W*.14):Math.min(56,H*.135)
    c.translate(W-right-radius-10,top+radius+10)
    c.scale(radius/78,radius/78);c.translate(-X,-Y)
  }
  c.save();c.beginPath();c.arc(X,Y,78,0,Math.PI*2);c.clip()
  box(c,X-80,Y-80,160,160,'#243631e8')
  const radar=(x,z)=>[X+(x-p.x)*2.46,Y+(z-p.z)*2.46]
  for(const [x,z,w,h] of huts){
    const [a,b]=radar(x,z);box(c,a-w*1.23,b-h*1.23,w*2.46,h*2.46,'#a6a38b',1)
  }
  for(const [x,z] of exits)dot(c,...radar(x,z),5,mint)
  dot(c,...radar(...radio),5,gold)
  for(const b of d.crates)if(!b.empty)dot(c,...radar(b.x,b.z),2,'#ffdf8b')
  for(const e of d.enemies)dot(c,...radar(e.x,e.z),e.boss>=0?5:3,e.boss>=0?gold:red)
  for(const t of d.people)if(t.mode==='live')dot(c,...radar(t.x,t.z),4,t.seat===me?.seat?'#fff':mint)
  if(target)dot(c,...radar(...target),4,gold)
  c.restore();c.beginPath();c.arc(X,Y,78,0,Math.PI*2);c.strokeStyle='#e2d29e';c.lineWidth=2;c.stroke()
  text(c,X,Y-60,'N',13,warm,'center')
  if(compact)c.restore()
  const closest=exits.reduce((a,b)=>near(p,a)<near(p,b)?a:b)
  const goal=exits.includes(target)?target:closest
  const marked=target&&target!==goal
  function route(to,name,color,second){
    const label=name+' · '+Math.round(near(p,to))+' m'
    if(!compact)return arrow(c,W,H,W/2,H/2,screen(to[0],to[1]),label,color)
    const x=narrow?W-right-74:W/2+(marked?(second?68:-68):0)
    bearing(c,x,top+(narrow?(second?169:142):69),p,to,label,color)
  }
  route(goal,goal[2],mint,false)
  if(marked)route(target,'标记',gold,true)
  for(const [x,z,title] of landmarks)if(near(p,[x,z])<12){
    const [a,b]=screen(x,z,2.8)
    if(Math.abs(a-W/2)>75||Math.abs(b-H/2)>85){box(c,a-47,b-15,94,22,'#2d3326bd');text(c,a,b,title,12,warm,'center')}
  }
  for(const b of d.crates)if(!b.empty){
    const [x,y]=screen(b.x,b.z,1.05)
    dot(c,x,y,6,ink);dot(c,x,y,3,b.open?mint:b.tier?red:gold)
    if(b.tier>=2)text(c,x,y-14,b.tier===3?'首领遗物':'物资库',12,gold,'center')
    if(!b.open&&b.progress>0){box(c,x-24,y-13,48,5,ink);box(c,x-24,y-13,48*b.progress,5,gold)}
  }
  let seenBoss
  for(const e of d.enemies){
    const b=leaders[e.boss],crew=crews[e.crew]
    const [x,y]=screen(e.x,e.z,b?3.31:e.kind===2?2.74:2.17)
    const len=b?86:44
    box(c,x-len/2,y,len,6,ink);box(c,x-len/2+1,y+1,(len-2)*e.hp/e.max,4,e.guard?mint:red)
    if(b)seenBoss=e
    if(b||e.alert||e.kind===2){
      const label=e.move?moves[e.move][0]:e.guard?'防守中':b?b.name:crew.name+(e.kind===2?'队长':'')
      box(c,x-38,y-21,76,20,ink);text(c,x,y-6,label,12,e.move?red:crew.trim,'center')
    }
  }
  const hot=map.risk(p.x,p.z)
  if(compact&&(seenBoss||hot>=0)){
    const e=seenBoss,y=top+(narrow?199:84)
    const title=e?leaders[e.boss].name+' · '+(e.move?moves[e.move][0]:e.hp+' / '+e.max):'高危 · '+map.danger[hot][2]
    box(c,W/2-86,y,172,25,ink)
    text(c,W/2,y+17,title,12,gold,'center')
  }else if(W>685&&(seenBoss||hot>=0)){
    const e=seenBoss,b=e&&leaders[e.boss],x=W/2
    box(c,x-157,16,314,e?65:37,ink)
    const title=e?crews[e.crew].name+'  /  '+b.name+'　'+(e.phase===2?'第二阶段':'首领'):'高危区域　/　'+map.danger[hot][2]
    text(c,x,40,title,15,gold,'center')
    if(e){
      box(c,x-140,49,280,6,'#574940');box(c,x-140,49,280*e.hp/e.max,6,e.guard?mint:red)
      text(c,x-140,71,e.rush?'冲撞':e.move?moves[e.move][0]+'  '+(e.wind/1000).toFixed(1)+' 秒':e.guard?'正在防守':'守卫 '+b.site,11,warm)
      text(c,x+140,71,e.hp+' / '+e.max,11,warm,'right')
    }
  }
  if(me?.mode==='live'&&v.canAct){
    if(compact)return
    const a=interaction(d,me)
    const k=d.me.kit
    box(c,16,H-117,260,101,ink,8)
    text(c,31,H-91,me.hp+' / '+me.max+'　生命',16)
    text(c,261,H-91,'背包 '+k.bag.length+'/'+room(k),13,gold,'right')
    box(c,30,H-81,230,8,'#455650');box(c,30,H-81,230*me.hp/me.max,8,me.hp<40?red:mint)
    text(c,31,H-57,'体力  '+Math.ceil(d.me.stamina),11,gold)
    text(c,261,H-57,d.me.cd?'闪避冷却 '+(d.me.cd/1000).toFixed(1)+'s':d.me.stamina<22?'体力不足':'空格 闪避',11,gold,'right')
    box(c,30,H-52,230,4,'#455650');box(c,30,H-52,230*d.me.stamina/100,4,gold)
    text(c,31,H-29,'Q 急救×'+k.bag.filter(i=>i===6).length+'    E 弹药×'+k.bag.filter(i=>i===7).length+'    3 凝胶×'+k.bag.filter(i=>i===8).length,12)
    box(c,W/2-109,H-72,218,56,ink,7)
    text(c,W/2,H-48,items[me.tool][0]+'　'+(d.me.refill?'装填中':d.me.charge+' / '+d.me.ammo),17,gold,'center')
    text(c,W/2,H-29,'1 / 2 切换　　R 装填　　Shift 跑',11,warm,'center')
    if((a||me.escape)&&!dialog){
      const y=H*.5+unit*1.45
      box(c,W/2-100,y,200,36,ink)
      text(c,W/2,y+24,me.escape?'撤离中　'+(me.escape/1000).toFixed(1):'F　'+a.label,15,gold,'center')
    }
  }else{
    box(c,W/2-150,H-96,300,44,ink)
    text(c,W/2,H-68,me?.mode==='down'?'等待救援 · '+Math.ceil(me.bleed/1000)+' 秒　'+Math.round(me.rescue/21)+'%':'小队视角 · 只读',16,me?.mode==='down'?red:mint,'center')
  }
}
