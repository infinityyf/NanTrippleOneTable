import {clamp,hits,surfaces,origin,intensity,trajectory} from './feedback.js'
import {moves} from './crews.js'
import {powers} from './kit.js'
const tau=2*Math.PI,ivory='#fffde4',amber='#ffc049',red='#ff5438',mint='#70fbd7',dark='#322315'
const tone=(seat,own)=>seat?own?amber:mint:red
const rand=(seed,i)=>{
  const n=Math.sin(seed*37.129+i*72.83)*24576.743
  return n-Math.floor(n)
}
function ellipse(c,x,y,rx,ry,color){
  c.fillStyle=color;c.beginPath();c.ellipse(x,y,rx,ry,0,0,tau);c.fill()
}
function line(c,x,y,u,v,w,tint){
  c.strokeStyle=tint;c.lineWidth=w;c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke()
}
function ring(c,x,y,r,h,tint,width,stop=tau){
  c.lineWidth=width;c.strokeStyle=tint;c.beginPath()
  c.ellipse(x,y,r,h,0,-Math.PI/2,stop-Math.PI/2);c.stroke()
}
function glow(c,x,y,r,color){
  if(r<=0)return
  const g=c.createRadialGradient(x,y,0,x,y,r)
  g.addColorStop(0,color+'e5');g.addColorStop(.36,color+'7c');g.addColorStop(1,color+'00')
  c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2)
}
function blade(c,x,len,w,color){
  c.beginPath();c.moveTo(x,-w);c.lineTo(x+len,0);c.lineTo(x,w);c.closePath()
  c.fillStyle=color;c.fill()
}
function streak(c,x,y,angle,len,r,tint){
  c.save();c.translate(x,y);c.rotate(angle)
  const tail=c.createLinearGradient(-len,0,0,0)
  tail.addColorStop(0,tint+'00');tail.addColorStop(.7,tint+'af');tail.addColorStop(1,tint)
  blade(c,0,-len,r*1.45,tail)
  glow(c,0,0,r*4.9,tint)
  ellipse(c,0,0,r*1.65,r,'#5425118c')
  ellipse(c,.6,0,r*1.5,r*.89,tint)
  blade(c,0,-len*.82,r*.54,ivory)
  ellipse(c,0,0,r*1.17,r*.6,'#fffffb')
  c.restore()
}
function flash(c,f,P){
  const {screen,unit,s}=P,o=origin(f),a=f.a,t=f.t
  const [x,y]=screen(o.x,o.z,.74),color=tone(f.seat,f.own)
  const r=Math.max(12,unit*.31)*(f.seat?intensity(f.tool):.95)
  const angle=Math.atan2(Math.cos(a)*s,Math.sin(a))
  if(t<94){
    const k=1-t/94
    c.save();c.translate(x,y);c.rotate(angle);c.globalAlpha=Math.sqrt(k)
    glow(c,2,0,r*(1.5+k),color)
    c.scale(.43+.57*k,.4+.6*k)
    for(let i=0;i<8;i++){
      c.save();c.rotate(i*Math.PI/4+(rand(f.seed,i)-.5)*.25)
      const length=i===0?2.12:i===4?.38:.5+rand(f.seed,i+9)*.74
      blade(c,-2,length*r,r*.39,color)
      blade(c,-1,length*r*.78,r*.221,ivory)
      c.restore()
    }
    ellipse(c,0,0,r*.48,r*.42,'#ffffff')
    c.restore()
  }
  if(t<356){
    const k=t/356
    c.save()
    for(let j=0;j<4;j++){
      const d=k*r*(1+j*.267)
      c.globalAlpha=.18*Math.sin(k*Math.PI)
      const X=x+d*Math.cos(angle+j*.28-.42),Y=y+d*Math.sin(angle+j*.28-.42)-k*r*.94
      ellipse(c,X,Y,r*(.21+k*.53),r*(.23+k*.4),j%2?'#f7f0cd':'#847b67')
    }
    c.restore()
  }
  if(f.seat&&t<540){
    const k=t/540,side=1+k*.2,spin=rand(f.seed,21)
    const travel=.36+k*(.93+spin*.82),forward=.5-k*.44
    const X=f.x+Math.cos(a)*travel+Math.sin(a)*forward,Z=f.z-Math.sin(a)*travel+Math.cos(a)*forward
    const h=k<.67?Math.max(.04,.72+2.7*k-5.63*k*k):.04+.13*Math.abs(Math.sin((k-.67)*10))
    const [u,v]=screen(X,Z,h)
    const [cx,cy]=screen(f.x,f.z,1.2)
    if(Math.hypot(u-cx,v-cy)<unit*.54)return
    c.save();c.globalAlpha=clamp((1-k)*4);c.translate(u,v);c.rotate(spin+k*15)
    c.fillStyle='#6e401b';c.fillRect(-3*side,-1.8,6*side,3.6)
    c.fillStyle='#ffdb74';c.fillRect(-2.6*side,-1.4,5*side,2.1);c.restore()
  }
}
function impact(c,f,P){
  const t=f.t/395,{screen,unit}=P,kind=f.kind
  const block=surfaces.includes(kind),kill=kind==='finish',guard=kind==='guard'
  const [x,y]=screen(f.x,f.z,block?.72:.93)
  const color=guard?'#80e6ff':kind==='ouch'?red:kind==='stone'?'#f4dfb1':kind==='wood'?'#ecac60':kill?amber:'#ffcb71'
  const a=Math.atan2(Math.cos(f.a)*P.s,Math.sin(f.a))
  const r=Math.max(15,unit*.44)*(kill?1.33:1)
  if(t<.34){
    c.save();c.globalAlpha=clamp(1-t/.34)
    if(block||hits.includes(kind))streak(c,x,y,a,r*1.43,3.1,tone(f.seat,f.own))
    glow(c,x,y,r*1.45,color)
    c.translate(x,y);c.rotate(.21+rand(f.seed,2))
    for(let i=0;i<6;i++){c.rotate(tau/6);blade(c,-2,r*(i%2?.59:1.15),r*.19,ivory)}
    c.restore()
  }
  if(t>=1)return
  const pieces=kill?16:kind==='metal'?11:8
  c.save()
  if(guard||kill){c.globalAlpha=(1-t)**2;ring(c,x,y,r*(.44+1.46*t),r*(.46+1.19*t),color,3)}
  for(let i=0;i<pieces;i++){
    const k=rand(f.seed,i),v=rand(f.seed,24+i),b=block?a+Math.PI+(k-.5)*2.94:tau*(i+k*.97)/pieces
    const l=r*(.78+v*1.72)*(1-(1-t)**3),dx=Math.cos(b),dy=Math.sin(b)
    const X=x+dx*l,Y=y+dy*l*.78+r*(1.54*t*t-.89*t)
    c.globalAlpha=clamp(1.45-t*1.65)
    if((block&&i<3)||kill&&i<4){
      c.globalAlpha*=.35
      ellipse(c,x+dx*l*.4,y+dy*l*.34-r*t*.37,r*(.13+t*.32),r*(.12+t*.27),block?'#dbc39c':'#fff3c7')
    }else if(kind==='wood'||kind==='stone'||kill&&i%2){
      c.save();c.translate(X,Y);c.rotate(b+8*t)
      const size=r*(.119+.12*v)
      ellipse(c,0,0,size,size*.43,kill?ivory:kind==='wood'?i%2?'#ac6430':'#ffd48a':'#b3a28c')
      c.restore()
    }else{
      const span=(1-t)*r*(.21+v*.47)
      line(c,X,Y,X-dx*span,Y-dy*span,2.9,color)
      line(c,X,Y,X-dx*span*.63,Y-dy*span*.63,1.4,ivory)
    }
  }
  c.restore()
}
function activity(c,f,{screen,unit,s}){
  if(f.kind==='search'||f.kind==='drop')return
  const t=f.t/620
  if(t>=1)return
  const {kind}=f,heal=kind==='heal',dash=kind==='dash',signal=kind==='radio'||kind==='escape'
  const color=heal||signal?mint:kind==='shock'||kind==='lost'?red:amber
  const [x,y]=screen(f.x,f.z,.044)
  c.save();c.globalAlpha=(1-t)**2
  if(dash){
    for(let i=0;i<7;i++){
      const a=f.a+(rand(f.seed,i)-.5)*1.67,k=rand(f.seed,i+8)
      const d=t*(.58+k*.95)*unit
      ellipse(c,x-Math.sin(a)*d,y-Math.cos(a)*d*s-t*18,unit*(.07+.2*t),unit*(.054+t*.14),'#f4dcb4a0')
    }
  }else if(signal||kind==='shock'){
    const d=unit*(.32+2.06*t)
    ring(c,x,y,d,d*s,color,3)
    if(t>.16)ring(c,x,y,d*.7,d*.7*s,color,1.7)
  }else{
    for(let i=0;i<5;i++){
      const k=rand(f.seed,i),X=x+(k-.5)*unit*1.26,Y=y-unit*(.49+rand(f.seed,i+9)*.53+t*1.32)
      const d=(heal?5:3)*(1-t*.26)
      c.globalAlpha=clamp((1-t)*1.64)
      if(kind==='gel'){line(c,X-d,Y,X+d,Y-d,d*.63,color);line(c,X+d,Y-d,X+2*d,Y,d*.63,color)}
      else{line(c,X-d,Y,X+d,Y,heal?3:1.7,color);line(c,X,Y-d,X,Y+d,heal?3:1.7,color)}
    }
  }
  c.restore()
}
function warnings(c,data,{screen,unit,s}){
  for(const e of data.enemies){
    if(!e.wind||!e.move)continue
    const t=clamp(1-e.wind/moves[e.move][1])
    const [x,y]=screen(e.x,e.z,.028),r=unit*(e.boss>=0?1.13:.83)
    const color=['patch','aid'].includes(e.move)?mint:e.move==='guard'?'#9adeff':'#f75939'
    ring(c,x,y,r,r*s,'#4c2c21ab',5);ring(c,x,y,r,r*s,color,3.1,t*tau)
    if(['rush','double','fan','strike'].includes(e.move)){
      c.save();c.translate(x,y);c.scale(1,s);c.rotate(Math.PI/2-e.a)
      const range=e.move==='rush'?2.9:1.36
      for(const a of (e.move==='fan'?[-.33,0,.33]:[0])){
        c.save();c.rotate(a);c.globalAlpha=.38+t*.45
        blade(c,r,range*unit*(.52+.48*t),.11*unit,color);c.restore()
      }
      c.restore()
    }
  }
}
export function paintEffects(c,data,P,fx,W,H){
  c.save();c.lineCap='round'
  warnings(c,data,P)
  for(const q of data.shots){
    const {x,z,len}=trajectory(q,fx.elapsed,fx.map)
    const [u,v]=P.screen(x,z,.72),[x0,y0]=P.screen(x-q.dx*len,z-q.dz*len,.72)
    const d=Math.hypot(u-x0,v-y0)*clamp((q.age+fx.elapsed-22)/47),color=tone(q.seat,q.seat===fx.seat)
    const size=(q.seat?powers[q.kind].spread.length>2?.8:1:1.23)*Math.max(3.9,Math.min(6,P.unit*.09))
    streak(c,u,v,Math.atan2(v-y0,u-x0),d,size,color)
  }
  for(const f of fx.active){
    if(f.kind==='fire')flash(c,f,P)
    else if(hits.includes(f.kind)||surfaces.includes(f.kind)||f.kind==='ouch')impact(c,f,P)
    else activity(c,f,P)
  }
  for(const n of fx.marks){
    const t=n.t/650,k=n.kind==='finish',shield=n.kind==='guard'
    const [x,y]=P.screen(n.x,n.z,1.59)
    const a=x+Math.max(36,P.unit*.77)+8*t,b=y-19-42*t
    c.font='900 '+Math.round((k?18:15)+4*Math.exp(-t*11))+'px system-ui'
    c.textAlign='left';c.globalAlpha=clamp((1-t)*3)
    c.strokeStyle='#221e19ce';c.lineWidth=3;c.lineJoin='round'
    c.fillStyle=k?'#ffda77':shield?'#8df3ff':ivory
    const label=(shield?'格挡 ':'')+n.sum+(k?'  击倒':'')
    c.strokeText(label,a,b);c.fillText(label,a,b)
  }
  if(fx.damage){
    const t=fx.damage.t/460
    c.globalAlpha=(1-t)**2
    const v=c.createRadialGradient(W/2,H/2,H*.22,W/2,H/2,W*.56)
    v.addColorStop(0,'#cc2e1500');v.addColorStop(1,'#b12b17af')
    c.fillStyle=v;c.fillRect(0,0,W,H)
    c.translate(W/2,H/2);c.rotate(Math.atan2(-Math.cos(fx.damage.a)*P.s,-Math.sin(fx.damage.a)))
    const r=88+t*20
    c.beginPath();c.arc(0,0,r,-.47,.47);c.strokeStyle=red;c.lineWidth=6;c.stroke()
    blade(c,r+4,10,8,red)
  }
  c.restore()
}
// Stable center and arms. All temporary states are drawn outside them.
export function reticle(c,mouse,me,m,fx,large=false){
  const kick=clamp(fx.kicks.get(me.seat)||0),mark=fx.marker
  const size=large?1.34:1,ink='#0a181e',core='#84fff0'
  c.save()
  c.translate(mouse.x,mouse.y);c.scale(size,size);c.lineCap='round'
  if(m.refill){
    const progress=clamp(1-m.refill/(m.charge?950:1100))
    ring(c,0,0,26,26,ink,6)
    ring(c,0,0,26,26,'#616c67',3)
    if(progress>0)ring(c,0,0,26,26,'#ffe17a',3.4,tau*progress)
  }
  for(let i=0;i<4;i++){
    c.rotate(Math.PI/2)
    line(c,8,0,18,0,7,ink)
    line(c,8,0,18,0,3.4,'#ffffff')
    line(c,8,0,12,0,3.4,core)
    if(mark){
      const k=mark.kind==='finish',d=12+Math.min(2,mark.t*.014)
      const tint=k?'#ff9252':mark.kind==='guard'?'#8beeff':'#fff19b'
      line(c,d,d,d+5,d+5,6.5,ink)
      line(c,d,d,d+5,d+5,3,tint)
    }
    if(!m.refill&&(kick>.04||powers[me.tool].spread.length>2||!m.charge)){
      const x=23+kick*6
      line(c,x,-2,x,2,5,ink)
      line(c,x,-2,x,2,2.5,m.charge?core:'#ff7058')
    }
  }
  ellipse(c,0,0,4.4,4.4,ink)
  ellipse(c,0,0,2.5,2.5,core)
  c.restore()
}
