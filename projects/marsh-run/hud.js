import {mapUnderlay} from './atlas.js'
import {zones,landmarks,exits,sector,near,stations,huts,bridges,walls,roads,distance} from './world.js'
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
  c.drawImage(mapUnderlay(),0,0)
  for(const [i,[X,Z,name]] of zones.entries()){
    const [u,v]=[[-22,-44],[-1,-51],[-19,-49],[-19,46],[23,53],[22,-49]][i]
    text(c,x(X+u),y(Z+v),name,24,'#fff0ce','center')
  }
  c.shadowColor='#101d20';c.shadowBlur=4
  for(const [a,b,label] of landmarks)text(c,x(a),y(b),label,15,warm,'center')
  for(const [i,[a,b]] of stations.entries())text(c,x(a),y(b)-10,'◆',26,d.online.includes(i)?mint:gold,'center')
  for(const [a,b] of exits)text(c,x(a),y(b)+10,'⇱',34,mint,'center')
  for(const p of d.people)if(!['out','lost'].includes(p.mode)){
    dot(c,x(p.x),y(p.z),10,ink);dot(c,x(p.x),y(p.z),7,p.seat===seat?'#fff':mint)
    if(p.seat===seat)text(c,x(p.x),y(p.z)+28,'你',19,'#fff','center')
  }
  if(target)text(c,x(target[0]),y(target[1]),'◎',31,gold,'center')
  c.shadowBlur=0
}
export function interaction(d,p){
  if(p?.mode!=='live')return null
  const other=d.people.find(q=>q.mode==='down'&&distance(p,q)<2.25)
  if(other)return {op:'revive',label:'救援队友',target:other.seat}
  const exit=exits.find(e=>near(p,e)<2.1)
  if(exit)return {op:'exit',label:'撤离 · '+exit[2]}
  const i=sector(p.x,p.z)
  if(near(p,stations[i])<2.4)return {op:d.online.includes(i)?'radio':'tune',label:(d.online.includes(i)?'已记录':'接通')+' · '+stations[i][2],target:i}
  const b=d.crates.filter(b=>!b.empty&&distance(p,b)<2.25).sort((a,b)=>distance(p,a)-distance(p,b))[0]
  if(b)return {op:'open',target:b.idx,label:b.open?'查看物资':'搜索补给箱'}
  return null
}
function arrow(c,W,H,cx,cy,to,label,color){
  const dx=to[0]-cx,dy=to[1]-cy,dist=Math.hypot(dx,dy)
  if(dist<128)return
  const m=Math.min(1,(W*.5-93)/Math.abs(dx),(H*.5-99)/Math.abs(dy))
  const x=cx+dx*m,y=cy+dy*m
  box(c,x-57,y-13,114,26,ink)
  text(c,x,y+4,label,12,color,'center')
}
export function hud(c,v,projection,p,me,mouse,target,dialog){
  const d=v.data,{screen,unit}=projection,W=innerWidth,H=innerHeight
  c.clearRect(0,0,W,H)
  const region=sector(p.x,p.z)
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
  if(d.me?.sound>=0){
    const a=(d.me.sound-4)*Math.PI/4
    text(c,W/2+Math.sin(a)*131,H/2-Math.cos(a)*131,'脚步',13,gold,'center')
  }
  box(c,15,15,210,53,ink,7)
  text(c,29,39,zones[region][2],17);text(c,210,41,time,20,seconds<90?red:gold,'right')
  text(c,29,57,d.online.includes(region)?'电台已接通 · 请安全撤离':'接通 '+zones[region][6]+' 或前往撤离点',11,mint)
  let row=0
  for(const t of d.people){
    if(t.seat===me?.seat)continue
    const y=78+row++*29
    box(c,15,y,175,25,ink)
    text(c,25,y+17,v.players.find(a=>a.seat===t.seat)?.name?.slice(0,9)||'队员',13)
    text(c,180,y+17,({down:'待救援',out:'已撤离',lost:'已失联'})[t.mode]||t.hp+' HP',12,t.mode==='down'?red:mint,'right')
    if(t.mode==='live'||t.mode==='down'){
      const [x,z]=screen(t.x,t.z,2.34)
      text(c,x,z,'▼ '+t.seat+'P',15,mint,'center')
    }
  }
  const X=W-99,Y=99
  c.save();c.beginPath();c.arc(X,Y,78,0,Math.PI*2);c.clip()
  box(c,X-80,Y-80,160,160,'#243631e8')
  const radar=(x,z)=>[X+(x-p.x)*2.46,Y+(z-p.z)*2.46]
  for(const [x,z,w,h] of huts){
    const [a,b]=radar(x,z);box(c,a-w*1.23,b-h*1.23,w*2.46,h*2.46,'#a6a38b',1)
  }
  for(const [x,z] of exits)dot(c,...radar(x,z),5,mint)
  for(const [x,z] of stations)dot(c,...radar(x,z),5,gold)
  for(const b of d.crates)if(!b.empty)dot(c,...radar(b.x,b.z),2,'#ffdf8b')
  for(const e of d.enemies)dot(c,...radar(e.x,e.z),3,red)
  for(const t of d.people)if(t.mode==='live')dot(c,...radar(t.x,t.z),4,t.seat===me?.seat?'#fff':mint)
  if(target)dot(c,...radar(...target),4,gold)
  c.restore();c.strokeStyle='#e2d29e';c.lineWidth=2;c.stroke()
  text(c,X,Y-60,'N',13,warm,'center')
  const closest=exits.reduce((a,b)=>near(p,a)<near(p,b)?a:b)
  for(const [xy,color] of [[closest,mint],[target,gold]])if(xy)arrow(c,W,H,W/2,H/2,screen(...xy.slice(0,2)),(xy===closest?'撤离':'标记')+' · '+Math.round(near(p,xy))+' m',color)
  for(const [x,z,title] of landmarks)if(near(p,[x,z])<12){
    const [a,b]=screen(x,z,2.8)
    if(Math.abs(a-W/2)>75||Math.abs(b-H/2)>85){box(c,a-47,b-15,94,22,'#2d3326bd');text(c,a,b,title,12,warm,'center')}
  }
  for(const b of d.crates)if(!b.empty){
    const [x,y]=screen(b.x,b.z,1.05)
    dot(c,x,y,6,ink);dot(c,x,y,3,b.open?mint:gold)
    if(!b.open&&b.progress>0){box(c,x-24,y-13,48,5,ink);box(c,x-24,y-13,48*b.progress,5,gold)}
  }
  for(const e of d.enemies){
    const [x,y]=screen(e.x,e.z,e.kind===2?2.9:2.17)
    box(c,x-22,y,44,6,ink);box(c,x-21,y+1,42*e.hp/e.max,4,red)
    if(e.kind===2)text(c,x,y-5,'巡逻队长',12,gold,'center')
  }
  const a=interaction(d,me)
  if(me?.mode==='live'){
    const k=d.me.kit
    box(c,16,H-123,260,107,ink,8)
    text(c,31,H-100,'饱食  '+d.me.food+'　 水分  '+d.me.water+'　 3 饮水  4 进食',12,mint)
    text(c,31,H-75,me.hp+' / '+me.max+'　生命',16)
    text(c,261,H-75,'背包 '+k.bag.length+'/'+room(k),13,gold,'right')
    box(c,30,H-65,230,8,'#455650');box(c,30,H-65,230*me.hp/me.max,8,me.hp<40?red:mint)
    box(c,30,H-52,230,4,'#455650');box(c,30,H-52,230*d.me.stamina/100,4,gold)
    text(c,31,H-29,'Q 急救 ×'+k.bag.filter(i=>i===6).length+'　 E 弹药盒 ×'+k.bag.filter(i=>i===7).length+'　 空格 闪避',12)
    box(c,W/2-109,H-72,218,56,ink,7)
    text(c,W/2,H-48,items[me.tool][0]+'　'+(d.me.refill?'装填中':d.me.charge+' / '+d.me.ammo),17,gold,'center')
    text(c,W/2,H-29,'1 / 2 切换　　R 装填　　Shift 跑',11,warm,'center')
    if((a||me.escape)&&!dialog){
      const y=H*.5+unit*1.45
      box(c,W/2-100,y,200,36,ink)
      text(c,W/2,y+24,me.escape?'撤离中　'+(me.escape/1000).toFixed(1):'F　'+a.label,15,gold,'center')
    }
    if(!dialog&&mouse.x>=0){
      c.strokeStyle='#fff6cc';c.lineWidth=2;c.beginPath();c.arc(mouse.x,mouse.y,8,0,6.29);c.stroke()
      dot(c,mouse.x,mouse.y,2,warm)
    }
  }else{
    box(c,W/2-150,H-96,300,44,ink)
    text(c,W/2,H-68,me?.mode==='down'?'等待救援 · '+Math.ceil(me.bleed/1000)+' 秒　'+Math.round(me.rescue/21)+'%':'小队视角 · 只读',16,me?.mode==='down'?red:mint,'center')
  }
}
