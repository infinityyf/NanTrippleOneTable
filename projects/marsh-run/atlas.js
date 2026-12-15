import {randomize,zones,region} from './world.js'
import {spline} from './terrain.js'
let sheet,poster,current=-1
export function terrain(id=0){
  if(current===id&&sheet)return sheet
  current=id;poster=null
  const {huts,walls,water,roads,rails}=region(id)
  const cv=document.createElement('canvas'),rnd=randomize(26122)
  cv.width=2880;cv.height=1920
  const c=cv.getContext('2d')
  c.scale(8,8);c.translate(60,180);c.lineCap='round';c.lineJoin='round'
  const path=(points,w,col,dashes=[])=>{
    c.beginPath();c.strokeStyle=col;c.lineWidth=w;c.setLineDash(dashes)
    for(const [x,z] of points)c.lineTo(x,z)
    c.stroke()
  }
  const rect=(x,z,w,d,col)=>{c.fillStyle=col;c.fillRect(x-w/2,z-d/2,w,d)}
  const wash=(x,z,size,col)=>{
    const g=c.createRadialGradient(x,z,size*.42,x,z,size)
    g.addColorStop(0,col);g.addColorStop(1,col+'00')
    rect(x,z,2*size,2*size,g)
  }
  rect(120,-60,360,240,zones[id][3])
  const patches=[['#6e8756','#bba86f'],['#a69043','#d3c765'],['#85765c','#c49466'],['#8fa9ac','#eef2e8'],['#477e6d','#93ac8c'],['#624e54','#ad9172']]
  for(let i=0;i<63;i++)wash(rnd()*360-60,rnd()*240-180,12+rnd()*33,patches[id][i%2])
  c.globalAlpha=.24
  for(let i=0;i<800;i++)wash(rnd()*360-60,rnd()*240-180,3+rnd()*22,rnd()>.5?'#f8e6c1':'#464c31')
  c.globalAlpha=1
  if(id===1)for(const [x,z,w,d,a] of [[65,-12,21,22,.24],[115,-23,17,10,-.25],[145,22,20,17,.27],[99,28,11,26,-.13],[136,-28,20,13,.19]]){
    c.save();c.translate(x,z);c.rotate(a);rect(0,0,w,d,'#9c794c')
    for(let j=-w/2+1;j<w/2;j+=1.4)path([[j,-d*.46],[j,d*.46]],.724,j>4?'#908b3e':'#676e32')
    c.restore()
  }
  for(const [X,Z,w,d] of huts){
    rect(X,Z,w+4,d+5,['#92714a8c','#94764fbb','#786f62da','#abb39fcc','#6a807ce6','#625f57db'][id])
    const start=[X,Z+d/2];let nearest,min=1e6
    for(const [,,ps] of roads)for(const p of ps)if(p[1]>start[1]+2){
      const dist=Math.hypot(p[0]-start[0],p[1]-start[1])
      if(dist<min){min=dist;nearest=p}
    }
    if(nearest&&min<26)path(spline([start,[X,Z+d/2+3.2],nearest]),2.46,'#d5b77ecd')
  }
  const offsets=(ps,r)=>ps.map(([x,z],j)=>{
    const next=ps[Math.min(j+1,ps.length-1)],a=Math.atan2(next[1]-z,next[0]-x)
    return [x-r*Math.sin(a),z+r*Math.cos(a)]
  })
  for(const [w,t,ps] of [...roads].reverse()){
    path(ps,w+1.32,'#86765d88')
    path(ps,w,t==='main'?'#817868':t==='snow'?'#a6ad9f':t==='gravel'?'#a28d71':'#c7aa71')
    if(t==='main')path(ps,.157,'#e5d7a8',[1.9,2.46])
    for(const s of [-1,1])path(offsets(ps,s*w*.23),.315,'#473c2922')
  }
  for(const ps of rails){
    path(ps,4.24,'#706c62')
    c.lineCap='butt';path(ps,3.05,'#564634',[.26,.581]);c.lineCap='round'
    for(const s of [-1,1])path(offsets(ps,s*.88),.178,'#b8b4a8')
  }
  for(const [w,ps] of water){path(ps,w+3.37,'#6c744c99');path(ps,w+1.35,'#c4ae7e')}
  for(const [w,ps] of water){path(ps,w,'#609b94');path(ps,w*.76,'#377f80');path(ps,w*.43,'#37767c')}
  c.globalAlpha=.42
  for(const b of walls)if(b.type!=='wall')wash(b.x,b.z,Math.max(b.w,b.d)*.72+.22,'#3e4029')
  c.globalAlpha=1
  for(let j=0;j<37000;j++)rect(rnd()*360-60,rnd()*240-180,.045+rnd()*.296,.138,rnd()<.64?'#27282624':'#ffebc448')
  sheet=cv;return cv
}
export function mapUnderlay(id){
  const ground=terrain(id),{walls,features,huts,annexes,bridges}=region(id)
  if(poster)return poster
  const cv=document.createElement('canvas')
  cv.width=1440;cv.height=960
  const c=cv.getContext('2d')
  c.drawImage(ground,0,0,1440,960)
  c.fillStyle='#091a2277';c.fillRect(0,0,1440,960)
  c.scale(4,4);c.translate(60,180)
  for(const [x,z,w,d] of bridges){c.fillStyle='#c1ae81';c.fillRect(x-w/2,z-d/2,w,d)}
  for(const [x,z,w,d,type] of features){c.fillStyle=type==='cliff'?'#434036':'#a88e6b';c.fillRect(x-w/2,z-d/2,w,d)}
  for(const w of walls)if(w.type==='tree'){
    c.fillStyle='#1d3d32aa';c.beginPath();c.arc(w.x,w.z,.97,0,Math.PI*2);c.fill()
  }
  for(const [x,z,w,d] of [...huts,...annexes]){
    c.fillStyle='#171f20';c.fillRect(x-w/2,z-d/2,w,d)
    c.strokeStyle='#bfa16e';c.lineWidth=.314;c.strokeRect(x-w/2,z-d/2,w,d)
  }
  poster=cv;return cv
}
