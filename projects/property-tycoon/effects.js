import {reduce} from './motion.js'
const tau=Math.PI*2
const {sin,cos}=Math
function ellipse(g,x,y,w,h,fill,edge,width){
  g.beginPath();g.ellipse(x,y,w,h,0,0,tau)
  if(fill){g.fillStyle=fill;g.fill()}
  if(edge){g.strokeStyle=edge;g.lineWidth=width;g.stroke()}
}
function star(g,x,y,r,c){
  g.beginPath()
  for(let k=0;k<8;k++){
    const a=k*tau/8,s=r*(k%2?.28:1)
    g.lineTo(x+cos(a)*s,y+sin(a)*s*1.21)
  }
  g.closePath();g.fillStyle=c;g.fill()
}
export function effects(canvas){
  const g=canvas.getContext('2d'),bursts=[]
  function burst(at,kind='land'){
    if(reduce())return
    bursts.push({at,kind,time:performance.now()})
    if(bursts.length>10)bursts.shift()
  }
  function render(c,project,t,now,ride){
    const {w,h,scale:u}=c
    g.setTransform(canvas.width/w,0,0,canvas.height/h,0,0)
    g.clearRect(0,0,w,h)
    if(ride&&!reduce()){
      const side=Math.sign(sin(t*16)),{heading,carX,carZ}=ride
      const [x,y]=project(carX+.16*side*cos(heading)+.15*sin(heading),.86,carZ-.16*side*sin(heading)+.15*cos(heading))
      const glow=g.createRadialGradient(x,y,0,x,y,.44*u)
      glow.addColorStop(0,'#ffffff')
      glow.addColorStop(.24,side>0?'#54deffdd':'#ff373ddd')
      glow.addColorStop(1,side>0?'#008bff00':'#ff192000')
      ellipse(g,x,y,.44*u,.44*u,glow)
      star(g,x,y,.16*u,'#ffffff')
    }
    // Gilded glints around the centrepiece.
    const [cx,cy]=project(0,.51,.81)
    for(let i=0;i<9;i++){
      const x=cx+u*.58*sin(i*3.57+t*.36),y=cy+u*.31*cos(i*6.03+t*.36)
      star(g,x,y,(1+sin(i+t*2.5))*u*.019,'#fff7af')
    }
    if(reduce())bursts.length=0
    for(let j=bursts.length-1;j>=0;j--){
      const {at,kind,time}=bursts[j],small=kind==='step'
      const f=Math.max(0,(now-time)/(small?410:1340))
      if(f>=1){bursts.splice(j,1);continue}
      const [x,y]=project(...at),r=u*(small?.49:1),ease=1-(1-f)**3
      g.save()
      g.globalAlpha=(1-f)**.64
      g.globalCompositeOperation='lighter'
      const warm=['buy','build','win','gain'].includes(kind)
      const col=warm?'#ffdc61':'#82eaff'
      const light=g.createRadialGradient(x,y,0,x,y,r)
      light.addColorStop(0,col+'99');light.addColorStop(1,col+'00')
      ellipse(g,x,y,r,r*.64,light)
      for(let k=0;k<(small?1:3);k++){
        const rr=r*(ease*1.08+.18-k*.195)
        if(rr>0)ellipse(g,x,y,rr,rr*.47,null,k===1?'#fffac1':col,Math.max(1,r*.035*(1-f)))
      }
      if(!small)for(let i=0;i<13;i++){
        const a=i*2.4,dx=cos(a)*r*ease,dy=sin(a)*r*ease*.54
        const len=r*(.31+.66*(i%4)/3)*sin(f*Math.PI)
        g.fillStyle=col+'39'
        g.beginPath();g.moveTo(x+dx*.68,y+dy*.65);g.lineTo(x+dx*.81,y+dy*.65);g.lineTo(x+dx,y+dy-len);g.fill()
      }
      g.globalCompositeOperation='source-over'
      for(let i=0;i<(small?6:31);i++){
        const a=i*2.4,dx=cos(a)*r*ease*(.53+i%5*.185),dy=r*(sin(a)*ease*.48-(.55+i%6*.22)*4*f*(1-f))
        const px=x+dx,py=y+dy,size=r*(.023+.012*(i%4))*(1-f*.6)
        if(i%3===0){
          g.save();g.translate(px,py);g.rotate(i+f*7)
          g.fillStyle=['#ff6f62','#70e1ff','#ffcd27','#ab85ff'][i%4]
          g.fillRect(-size*.7,-size,size*1.3,size*2)
          g.restore()
        }
        else if(warm&&i%2)ellipse(g,px,py,size*(.55+.45*cos(f*27+i)),size,'#ffca22','#fffac2',1.6)
        else star(g,px,py,size*1.36,i%2?'#fff':'#ffe44d')
      }
      g.restore()
    }
  }
  return {burst,render}
}
