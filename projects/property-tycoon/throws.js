// All points are board coordinates, in the same 3D batch as the pawns.
const {sin,cos,PI}=Math
const clip=n=>Math.min(1,Math.max(0,n))
export function throwPath(event,map){
  const {fromAt,toAt}=event
  const [x,z]=map.positions[fromAt],[u,v]=map.positions[toAt]
  const dx=u-x,dz=v-z,distance=Math.hypot(dx,dz)
  const height=1.03+distance*.255,travel=755+distance*48
  return {...event,x:(x+u)/2,z:(z+v)/2,dx,dz,height,travel,duration:travel+1550}
}
export function throwFrame(path,ms){
  const launch=570,f=clip((ms-launch)/path.travel)
  const hit=clip((ms-launch-path.travel)/940)
  const arm=sin(PI*clip((ms-225)/550))
  const recoil=sin(PI*clip(hit*2))
  return {f,hit,arm,recoil,ready:clip(ms/280),phase:ms<launch?'aim':f<1?'flight':'hit'}
}
// Use the actual pawn offsets (also for two seats sharing one tile), hand
// height at release and head height on arrival. The vertical term is gravity.
export function arcPoint(a,b,p,height){
  return [a[0]+(b[0]-a[0])*p,a[1]+(b[1]-a[1])*p+4*height*p*(1-p),a[2]+(b[2]-a[2])*p]
}
export function throwPose(path,frame,seat,side){
  if(seat===path.from)return {
    mood:frame.phase==='aim'?'sad':'happy',lean:side*frame.arm,
    throwArm:side*frame.arm,jump:.64*frame.arm
  }
  if(seat===path.to)return {
    mood:frame.hit?'wow':'',lean:-side*frame.recoil,jump:frame.recoil,
    squash:sin(PI*clip(frame.hit*6))
  }
  return {}
}
function prop(mesh,item,at,size,yaw,spin){
  const add=mesh.group(...at,size,yaw,spin*.64,-spin)
  if(item==='tomato'){
    add('pearl','#f32417',0,0,0,1,.92,1,0,0,0,3)
    for(let i=0;i<6;i++){
      const a=i*PI/3
      add('ball','#62c525',.39*sin(a),.84,.39*cos(a),.155,.09,.43,0,.22,a)
    }
    add('tube','#3c9126',0,1,0,.09,.21,.09,.22)
    add('ball','#ffdaa6',-.4,.42,.72,.22,.105,.11,.54,0,0,1)
  }else if(item==='grenade'){
    add('pearl','#277052',0,0,0,.88,.96,.88,0,0,0,3)
    add('tube','#12335a',0,.94,0,.36,.22,.36)
    add('hoop','#ffca34',.32,1.28,0,.34,.087,.34,0,PI/2)
    for(const k of [-1,1]){
      add('hoop','#143c44',0,k*.48,0,.804,.078,.804)
      add('box','#ffcf36',0,0,k*.86,.33,.33,.054,PI/4,0,0,1)
    }
  }else{
    for(let i=0;i<3;i++)add('ball',i===1?'#ad5729':'#92411c',0,i*.49-.47,0,1-i*.185,.43,.78-i*.145)
    add('cone','#9e4620',-.11,.89,0,.435,.42,.353,.38)
    for(const k of [-1,1]){
      add('ball','#fff9e7',k*.288,0,.62,.22,.25,.12)
      add('ball','#281329',k*.288,0,.72,.116,.163,.06)
    }
  }
}
const colors={
  tomato:['#ef2118','#ff4727','#ffb034','#64b532'],
  grenade:['#fff3a7','#ffbf25','#ff6519','#f6fdff'],
  poop:['#873b1b','#d37937','#cde832','#83b738']
}
export function drawThrow(mesh,path,frame,c,a,b){
  const {item,height}=path,{f,hit,ready}=frame
  const size=Math.min(.62,Math.max(.22,23/c.scale))*(.8+.2*a.size)
  const sign=Math.sign((b.x-a.x)*c.cos-(b.z-a.z)*c.sin)||1
  const source=[a.x+sign*.35*a.size*c.cos,a.y+.72*a.size,a.z-sign*.35*a.size*c.sin]
  const target=[b.x,b.y+.82*b.size,b.z]
  const add=mesh.group()
  if(frame.phase!=='hit'){
    if(!ready)return
    const point=arcPoint(source,target,f,height)
    prop(mesh,item,point,size*ready*(1+.16*sin(PI*f)),c.yaw,f*4*PI)
    add('shade','#0b204d',point[0],.08,point[2],size,1,size,0,0,0,-5.45)
    for(let i=1;i<=18;i++){
      const t=f-i*.011
      if(t<0)break
      const r=size*.38*(1-i/19)
      add('bud',colors[item][i%4],...arcPoint(source,target,t,height),r,r,r,0,0,0,1)
    }
    return
  }
  if(hit>=1)return
  const spread=1-(1-hit)**4,pulse=sin(PI*Math.sqrt(hit))
  const [x,y,z]=target
  const surface=mesh.group(x,y,z,size,c.yaw,-c.tilt)
  if(item==='grenade'&&pulse>0){
    for(let i=0;i<10;i++){
      const angle=i*PI/5,r=(i%2?2.5:3.6)*pulse
      surface('cone',i%2?'#ff7418':'#ffcb23',-sin(angle)*r*.57,cos(angle)*r*.57,.47,.46*pulse,r*.69,.44*pulse,angle,0,0,1)
      const p=sin(PI*hit)*.94
      surface('ball','#e2e6ea',3.5*spread*sin(angle),3.3*spread*cos(angle),0,p,p,p)
    }
    surface('ball','#ffef86',0,0,1,1.65*pulse,1.65*pulse,1.65*pulse,0,0,0,1)
  }else if(item==='tomato'&&pulse>0){
    for(let i=0;i<8;i++){
      const angle=i*PI/4
      surface('ball',i%2?'#ff4823':'#ed2118',.92*sin(angle)*pulse,.92*cos(angle)*pulse-1.3*hit,1.35,.73*pulse,.68*pulse,.42*pulse)
    }
  }else if(item==='poop'){
    prop(mesh,item,[x,y+.48*b.size,z],size*(1-hit**4),c.yaw,0)
    for(let j=0;j<3;j++)for(let i=0;i<6;i++){
      const r=.18*(1-hit)
      surface('bud','#c2dc44',(j-1)*.9+.21*sin(i+hit*9),2.9+i*.24+hit*1.56,.1,r,r,r,0,0,0,1)
    }
  }
  for(let i=0;i<29;i++){
    const angle=i*2.4,r=size*(.14+.042*(i%5))*(1-hit),d=size*spread*(1.8+i%6*.63)
    add('bud',colors[item][i%4],x+d*cos(angle),Math.max(.06,y+d*(1+i%3)*.34-3.8*hit*hit),z+d*sin(angle),r,r*1.42,r,angle+hit*9,0,0,1)
  }
}
