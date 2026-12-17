import { pens, miner, jewel, dark, claw } from './paint.js'
import { random, regions, colors, theme, speed, sweep, PIVOT, minerals, moving, STAGE_MS, fieldWidth, WIDTH } from './mine.js'

export function deposits(c,items,sy,width=WIDTH) {
  const {oval}=pens(c)
  const size=Math.min(width>WIDTH?1.65:1.35,Math.sqrt(sy))
  for(const o of items)if(!o.dir) {
    const center=65+Math.round((o.x-65)/90)*90
    const r=Math.min(minerals[o.t][0]*size,44-Math.abs(center-o.x))
    oval(o.x,o.y*sy+5,r+3,r*.86,'#210e214f')
    jewel(c,o.t,o.x,o.y*sy,r/31,o.id)
  }
}
export function board(c,s,seat,now,lag,sy=1,local) {
  const {path,at,glint,label,oval}=pens(c)
  const width=fieldWidth(s.crew.length)
  const size=Math.min(width>WIDTH?1.65:1.35,Math.sqrt(sy)), pivot=PIVOT*sy
  const time=now/1000, elapsed=STAGE_MS-s.left+lag
  for(const o of s.objects) {
    const x=moving(o,elapsed)
    const r=minerals[o.t][0]*size
    if(o.dir) {
      oval(x,o.y*sy+5,r+3,r*.86,'#210e214f')
      jewel(c,o.t,x,o.y*sy,r/31,time+o.id)
    }
    if('dGO'.includes(o.t) && Math.sin(time*2+o.id)>.72) glint(x+r*.51,o.y*sy-r*.61,10*Math.sin(time*2+o.id))
  }
  const self=s.crew.find(p=>p.seat===seat)
  for(const p of [...s.crew.filter(p=>p!==self),...(self?[self]:[])]) {
    const i=s.crew.indexOf(p),color=colors[i],mine=p===self
    const pose=mine?local:null
    const angle=pose?.angle??(p.hook==='aim'?sweep(p.phase+lag*.001*speed(s.stage)):p.angle)
    const sin=Math.sin(angle),cos=Math.cos(angle)
    const len=pose?.len??(p.hook==='aim'?p.len:p.hook==='out'?p.len+lag*.78:
      Math.max(43,p.len-lag*(p.load?minerals[p.load.t][2]*(p.boosts.includes('power')?1.8:1):810)*.001))
    const x=p.x+sin*len,y=pivot+cos*len*sy
    const scale=s.crew.length===1?Math.min(1.95,.91*sy):Math.min(1.04*width/WIDTH,.68*sy)
    miner(c,p.x,pivot-scale*26,scale,color,time+i,p.hook==='in',p.look)

    c.save()
    if(!mine&&self)c.globalAlpha=.73
    if(mine&&p.hook==='aim'&&!p.ready&&!pose?.launching) {
      for(let j=77;j<235;j+=16) oval(p.x+sin*j,pivot+cos*j*sy,3*size,3*size,'#fffcbd','#713e31',1)
    }
    path([p.x,pivot,x,y],null,dark,7)
    path([p.x,pivot,x,y],null,s.crew.length===1?'#efc982':color,3.6)
    if(p.load) jewel(c,p.load.t,x+sin*18,y+cos*18*size,minerals[p.load.t][0]*size/31,time)
    claw(c,x,y,(mine?1:.84)*size,-Math.atan2(sin,cos*sy),!!p.load,color)
    c.restore()
  }
  for(const e of s.effects) {
    const t=(e.age+lag)/950
    c.save()
    c.globalAlpha=Math.max(0,1-t*t)
    if(e.type==='pay') {
      const owner=s.crew.findIndex(p=>p.x===e.x)
      const tint=s.crew.length>1?colors[owner]:'#ffea52'
      const font=Math.min(32*size, (s.crew.length>1?170:295)/e.text.length)
      label(e.text,e.x,e.y*sy-46*t,font,tint,dark,7)
    }
    if(e.type==='hit'||e.type==='boom') {
      const r=e.type==='boom'?100:29
      if(e.type==='boom') oval(e.x,e.y*sy,4+t*r,4+t*r,'#ffa41255','#ffda66',6)
      for(let j=0;j<11;j++) at(e.x,e.y*sy,1,()=>glint(0,r*Math.sqrt(t),r*.16,'#fff178'),j*2.4)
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
export function landscape(c,zone,stretch=1,width=WIDTH) {
  const {path,box,oval,grad,at}=pens(c)
  const roll=random(972+zone),p=sky[zone]
  west(c,zone,154*stretch,width)
  c.scale(1,stretch)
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
  c.scale(1,1/stretch)
  c.translate(0,151*(stretch-1))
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
