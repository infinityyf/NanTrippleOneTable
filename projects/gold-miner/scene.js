import { tidal, digTime, waterY, warning } from './arena.js'
import { throwingHand, projectile, BURST } from './toss.js'
import { pens, miner, jewel, dark, claw } from './paint.js'
import { random, regions, colors, theme, sweep, PIVOT, minerals, moving, fieldWidth, WIDTH, HEIGHT } from './mine.js'

// Stretch distances below the winch, never the artwork or the hit radii.
// Count the actual nameplates above the miner on narrow and square screens.
export function fieldLayout(stretch=1,width=WIDTH,badges=0){
  const pivot=130*stretch, depth=(HEIGHT*stretch-pivot)/(HEIGHT-PIVOT)
  const size=Math.min(width>WIDTH?1.65:1.35,Math.sqrt(stretch))
  return {pivot,depth,size,width,stretch,room:Math.max(0,pivot-badges)/168,
    screenY:y=>pivot+(y-PIVOT)*depth}
}

export function deposits(c,items,{size,screenY}) {
  const {oval}=pens(c)
  for(const o of items)if(!o.dir) {
    const center=65+Math.round((o.x-65)/90)*90
    const r=Math.min(minerals[o.t][0]*size,44-Math.abs(center-o.x))
    oval(o.x,screenY(o.y)+5,r+3,r*.86,'#210e214f')
    jewel(c,o.t,o.x,screenY(o.y),r/31,o.id)
  }
}
function flood(c,s,elapsed,layout){
  const {width,size,screenY}=layout
  const {oval,path,grad,box}=pens(c)
  const y=screenY(waterY(s.round,elapsed)),bottom=screenY(HEIGHT)
  const drift=elapsed*.004
  if(warning(elapsed)){
    const tip=screenY(waterY(s.round,9000))
    c.save()
    c.globalAlpha=.65+.28*Math.sin(drift*2)
    c.setLineDash([12,9])
    path([0,tip,width,tip],null,'#aeffff',3*size)
    c.setLineDash([])
    for(let x=60;x<width;x+=100){
      const t=bottom-(elapsed%500)*.085*size
      path([x-9,t,x,t-8,x+9,t],null,'#a6ffff',4*size)
    }
    c.restore()
  }
  if(y>=bottom)return
  const wave=[]
  for(let x=-16;x<=width+32;x+=18)
    wave.push(x,y+size*(3*Math.sin(x/37+drift)+2*Math.cos(x/22-drift)))
  path([...wave,width+32,bottom+10,-16,bottom+10],grad(y,bottom-y,'#46d7f0bc','#105284eb'))
  path(wave,null,'#147795',9*size)
  path(wave,null,'#b2fffa',4*size)
  for(let i=0;i<25;i++){
    const x=(i*137+45)%width+6*Math.sin(drift+i)
    const by=bottom-((elapsed*.0006+i*.73)%1)*(bottom-y)
    if(by>y+10*size)oval(x,by,(i%4+2)*size,(i%4+2)*size,'#8ceaff44','#c7fffba6',1.5)
  }
  for(const x of [10,width-22])
    for(let j=bottom-8;j>y+9;j-=19)box(x,j,12,3,1,'#c2fcf7ca')
}
function drawThrows(c,throws,now,layout,scale){
  const {at,glint,oval,path}=pens(c)
  const {size,screenY}=layout
  function burst(x,y,age,radius){
    const t=age/BURST
    if(t<0 || t>=1)return
    const r=radius*size,spread=Math.sqrt(t)
    at(x,screenY(y),1,()=>{
      c.globalAlpha=1-t
      oval(0,0,r*spread,r*spread,'#f34b1922','#ffcd59',5*(1-t))
      for(let i=0;i<10;i++){
        const a=i*2.4,dx=Math.cos(a),dy=Math.sin(a)
        const d=r*spread*(.8+.18*(i%3))
        if(i%2===0){
          const k=r*(.17+.13*t)
          oval(dx*d*.65,dy*d*.6-t*22,k,k,'#633231b5','#421c2966',2)
        }
        path([dx*d*.73,dy*d*.73,dx*d,dy*d],null,i%2?'#ffef9a':'#ff9327',4*(1-t))
      }
      if(t<.66){
        const k=r*(.27+.6*Math.sin(t*5))*(1-t)
        const points=[]
        for(let j=0;j<22;j++){
          const a=j*Math.PI/11,d=k*(j%2?.63:1.34)
          points.push(Math.cos(a)*d,Math.sin(a)*d)
        }
        path(points,'#ffcc38','#f34612',5)
        oval(0,0,k*.46,k*.46,'#fff9ca')
      }
    })
  }
  for(const t of throws){
    if(t.id && now>=t.impact){
      burst(t.x,t.y,now-t.impact,77)
      for(const e of t.chain)burst(e.x,e.y,now-t.impact-35,105)
      continue
    }
    const {x,y,u,angle}=projectile(t,now,scale,layout)
    // Hold the discarded load at the blast point until the fuse arrives.
    if(t.id)jewel(c,t.item,t.x,screenY(t.y),minerals[t.item][0]*size/31,now*.001)
    if(u>=1)continue
    const k=size*(.59+.14*Math.sin(u*Math.PI))
    at(x,y,k,()=>{
      jewel(c,'bomb',0,0,1)
      for(let i=0;i<5;i++){
        const a=now*.022+i*2.4,r=8+i*3
        glint(19+Math.cos(a)*r,-31+Math.sin(a)*r,4+i,i%2?'#ff9a22':'#fff189')
      }
    },angle)
  }
}
export function board(c,s,seat,now,lag,layout,motion,throws) {
  const {path,at,glint,label,oval}=pens(c)
  const {size,pivot,width,depth,screenY,room}=layout
  const time=now/1000, elapsed=digTime(s)+lag
  for(const o of s.objects) {
    const x=moving(o,elapsed)
    const r=minerals[o.t][0]*size
    if(o.dir) {
      oval(x,screenY(o.y)+5,r+3,r*.86,'#210e214f')
      jewel(c,o.t,x,screenY(o.y),r/31,time+o.id)
    }
    if('dGO'.includes(o.t) && Math.sin(time*2+o.id)>.72) glint(x+r*.51,screenY(o.y)-r*.61,10*Math.sin(time*2+o.id))
  }
  if(tidal(s) && s.status==='dig')flood(c,s,elapsed,layout)
  const self=s.crew.find(p=>p.seat===seat)
  const scale=Math.min(s.crew.length===1?1.95:1.04*width/WIDTH,room)
  for(const p of [...s.crew.filter(p=>p!==self),...(self?[self]:[])]) {
    const i=s.crew.indexOf(p),color=colors[i],mine=p===self
    const pose=motion?.pose(p,now)
    const angle=pose?.angle??(p.hook==='aim'?sweep(p.phase):p.angle)
    const hook=pose?.hook??p.hook
    const sin=Math.sin(angle),cos=Math.cos(angle)
    const len=pose?.len??p.len
    const x=p.x+sin*len,y=pivot+cos*len*depth
    const opening=throws.length && throws.findLast(t=>t.seat===p.seat)
    miner(c,p.x,pivot-scale*26,scale,color,time+i,hook==='in',p.look,opening&&throwingHand(opening,now))

    c.save()
    if(!mine&&self)c.globalAlpha=.73
    if(mine&&p.hook==='aim'&&hook==='aim'&&!p.ready&&!motion?.waiting()) {
      for(let j=77;j<235;j+=16) oval(p.x+sin*j,pivot+cos*j*depth,3*size,3*size,'#fffcbd','#713e31',1)
    }
    path([p.x,pivot,x,y],null,dark,7)
    path([p.x,pivot,x,y],null,s.crew.length===1?'#efc982':color,3.6)
    if(p.load && hook==='in') jewel(c,p.load.t,x+sin*18,y+cos*18*size,minerals[p.load.t][0]*size/31,time)
    claw(c,x,y,(mine?1:.84)*size,-Math.atan2(sin,cos*depth),!!p.load && hook==='in',color)
    c.restore()
  }
  if(throws.length)drawThrows(c,throws,now,layout,scale)
  for(const e of s.effects) {
    if(e.toss || e.after)continue
    const t=(e.age+lag)/950
    if(t>=1)continue
    c.save()
    c.globalAlpha=Math.max(0,1-t*t)
    if(e.type==='pay') {
      const owner=s.crew.findIndex(p=>p.x===e.x)
      const tint=s.crew.length>1?colors[owner]:'#ffea52'
      const font=Math.min(32*size, (s.crew.length>1?170:295)/e.text.length)
      label(e.text,e.x,screenY(e.y)-46*t,font,tint,dark,7)
    }
    if(e.type==='splash' && t<.52){
      for(let i=-4;i<=4;i++){
        const r=(6-8*t)*size
        oval(e.x+i*t*32*size,screenY(e.y)-size*Math.sin(6*t)*(18+29*Math.cos(i*2)**2),r,1.45*r,'#aefaff','#2a9bde',2)
      }
    }
    if(e.type==='hit'||e.type==='boom') {
      const r=e.type==='boom'?100:29
      if(e.type==='boom') oval(e.x,screenY(e.y),4+t*r,4+t*r,'#ffa41255','#ffda66',6)
      for(let j=0;j<11;j++) at(e.x,screenY(e.y),1,()=>glint(0,r*Math.sqrt(t),r*.16,'#fff178'),j*2.4)
    }
    c.restore()
  }
}
// Different light and mineral strata along the same western mining district.
const sky=[
  ['#71c7ec','#fff8cd','#ebac64','#bb6436','#d6954e','#894025'],
  ['#efa366','#fff6ad','#d97541','#b84630','#ce7b3a','#803221'],
  ['#6ebfe3','#fff3cb','#d6ae72','#a56c46','#c6935c','#71452d'],
  ['#da9271','#ffe5a4','#dc925f','#a65041','#b46837','#612d26'],
  ['#55678d','#ffcb8a','#98634f','#693835','#9a5c38','#492729'],
  ['#ffab58','#ffefaa','#c86942','#984232','#c87935','#713623']
]
function west(c,zone,base,width) {
  const {path,box,oval,at,grad}=pens(c)
  const p=sky[zone],roll=random(500+zone)
  box(0,0,width,base,0,grad(0,base,p[0],p[1]))
  const sun=(base>480?760:870)*width/WIDTH
  oval(sun,base*.47,base*.21,base*.21,'#fffab2')
  for(let i=0;i<11;i++) {
    at(roll()*(width+80)-50,base*(.12+roll()*.38),.54+roll()*.45,()=>{
      path('M-92 5 Q-88 -2 -57 -1 Q-45 -21 -22 -15 Q4 -43 27 -13 Q53 -16 62 0 Q92 0 94 6Z','#fffce4ce')
    })
  }
  for(let layer=0;layer<2;layer++) {
    for(let i=-1;i<width/128+2;i++) {
      const h=base*(.18+roll()*.46)*(1-.38*layer)
      const x=i*128+roll()*66
      at(x,base,1,()=>{
        path([-120,0,-46,-h*.53,-37,-h,25,-h,33,-h*.82,50,-h*.71,53,-h*.45,130,0],p[2+layer])
        path([25,-h,33,-h*.82,50,-h*.71,53,-h*.45,130,0,25,0,11,-h*.52],'#68312742')
        path([-37,-h,25,-h,23,-h*.91,-27,-h*.87,-34,-h*.58,-44,-h*.58],'#fff1ac77')
      })
    }
  }
  box(0,base-16,width,16,0,'#f6c778')
  for(let i=0;i<13;i++) {
    const x=roll()*width
    at(x,base-8,roll()*.38+.35,()=>{
      path('M-8 0 L-8 -29 Q-40 -28 -34 -61 Q-27 -69 -24 -58 Q-26 -42 -8 -44 L-8 -81 Q0 -98 8 -82 L8 -59 Q22 -60 20 -74 Q27 -84 31 -72 Q35 -44 8 -46 L8 0Z','#627441','#56432c',3)
      path([0,-77,0,-10],null,'#a9b452',3)
    })
  }
  for(const [x,k] of [[72,.9],[width-110,.65]]) at(x,base-5,k,()=>{
    for(let side of [-1,1]){
      path([side*42,0,side*22,-84],null,'#65412f',10)
      path([side*35,-5,-side*28,-65],null,'#7a4125',7)
    }
    box(-38,-88,76,24,1,'#974623','#4e301e',4)
    path([-44,-88,-34,-103,20,-103,43,-88],'#6d3a2a','#402615',3)
    for(let i=0;i<3;i++)box(-28+i*21,-83,12,13,0,'#ffdb78','#57321c',2)
    path([-22,-97,-22,-129,15,-120,-22,-113],'#cf4020','#774021',3)
  })
}
export function landscape(c,zone,{stretch,width,pivot,depth}) {
  const {path,box,oval,grad,at}=pens(c)
  const roll=random(972+zone),p=sky[zone]
  west(c,zone,pivot+3*stretch,width)
  c.save()
  c.translate(0,pivot)
  c.scale(1,depth)
  c.translate(0,-PIVOT)
  box(0,152,width,528,0,grad(152,528,p[4],p[5]))
  for(let y=158;y<680;y+=62+roll()*34) {
    const dots=[-10,690]
    let phase=roll()*5
    for(let x=-10;x<=width+50;x+=48)dots.push(x,y+Math.sin(x/87+phase)*17+roll()*24)
    dots.push(width+50,690)
    path(dots,'#52221016','#fad48230',3)
  }
  for(let i=0;i<1050;i++) {
    at(roll()*width,155+roll()*525,.18+roll()*.66,()=>{
      path([-13,0,-5,-9,5,-7,10,0,1,3],i%3?'#41160621':'#ffe07a26')
      if(i%7===0) oval(12,6,4,2,'#48150528')
    },roll())
  }
  for(let i=0;i<26;i++) {
    const x=roll()*width,y=170+roll()*510
    path([x,y,x+17,y+18,x+12,y+33,x+35,y+55],null,'#6428052b',2)
    path([x+17,y+18,x+39,y+15],null,'#6428052b',1.5)
  }
  c.restore()
  c.translate(0,pivot-PIVOT)
  for(let x=0;x<width+30;x+=28){
    oval(x,154,23,10+roll()*13,'#753819')
    oval(x,149,22,6+roll()*11,'#ae5e2a')
    oval(x,147,19,3+roll()*7,'#f2bb5b')
  }
}
export function poster(c,zone) {
  const {path,box,grad,glint,at}=pens(c)
  west(c,zone,507)
  box(0,502,1120,178,0,grad(500,180,'#df984c','#733819'))
  const roll=random(395)
  for(let i=0;i<85;i++)jewel(c,i%4?'G':'r',roll()*width,509+roll()*190,.6+roll()*1.1)
  // Keep the lamp, crank and gold inside the narrowest centered crop.
  const light=c.createRadialGradient(804,348,65,804,348,285)
  light.addColorStop(0,'#fff369df')
  light.addColorStop(1,'#ffcd5500')
  box(490,60,630,520,0,light)
  for(let i=0;i<16;i++)at(804,348,1,()=>path([0,0,-21,252,27,212],'#fff6ae57'),i*Math.PI/8)
  miner(c,437,419,2.34,'#d64122',.95)
  at(835,262,3.62,()=>{
    path([0,-240,0,-18],null,'#33201c',7)
    path([0,-240,0,-18],null,'#f2d297',3)
    jewel(c,'O',0,29,1.16)
    claw(c,0,-4,1.39,0,true)
    glint(-28,26,15)
  },.29)
  jewel(c,'d',184,437,2.06)
  glint(935,341,37);glint(707,239,22);glint(875,453,20)
  for(let i=0;i<21;i++)glint(roll()*width,430+roll()*163,5+roll()*14)
}
