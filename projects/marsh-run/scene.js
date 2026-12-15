import {terrain} from './atlas.js'
import {decoration} from './sites.js'
import {batch,renderer} from './gl.js'
import {zones,region,randomize,distance} from './world.js'
import {courier,chest,sentry} from './models.js'
import {powers} from './kit.js'

const wood='#8c5739',oak='#c3864d',metal='#37474a',pine='#3e684d',cream='#ffdfa7'
function tree(g,x,z,i,rnd){
  const source=g
  g={...source}
  for(const shape of ['cone','gem','ball'])g[shape]=(...args)=>source[shape](...args,args[1]>1.6?5:3)
  const {local,tube,cone,gem,ball,plume}=g
  const leaf=zones[i][4],snow=i===3
  local(x,0,z,rnd()*6,.83+rnd()*.38,()=>{
    cone(0,1.25,0,.75,3,.73,wood)
    for(let j=0;j<4;j++)local(0,.78,0,j*1.51,1,()=>cone(0,0,.191,.35,1.77,.36,wood),-.52)
    if(snow||i===5){
      for(let j=0;j<3;j++){
        cone(0,2.04+j*.856,0,3.23-j*.55,2.68,3.2-j*.55,leaf)
        if(snow)cone(0,2.37+j*.856,0,2.83-j*.55,2.39,2.83-j*.55,'#ebf3ea')
      }
    }else{
      gem(0,2.91,0,3.28,2.84,3.28,leaf)
      for(let j=0;j<6;j++){
        local(0,0,0,j*1.047,1,()=>{
          cone(.1,1.92,.62,.23,1.53,.27,wood)
          gem(0,2.42+rnd()*.87,1.08,1.76,2.08,1.797,j%3?leaf:i===1?'#c2aa46':'#76984c')
          if(i===1||j===1)ball(0,2.59,1.902,.335,.321,.35,'#eb852c')
        })
      }
      gem(-.2,3.76,0,2.4,1.891,2.3,i===1?'#bcba42':'#7fa151')
    }
  })
}
function flag(g,x,z,tint){
  const {box,tube,ball}=g
  tube(x,1.83,z,.113,3.66,.113,wood);ball(x,3.712,z,.215,.215,.215,cream)
  for(let i=0;i<8;i++)box(x+.107+i*.15,3.17-.012*i,z+Math.sin(i*.736)*.084,.158,.75-.017*i,.048,i===2?cream:tint)
}
function pier(g){
  const {box,tube,pouch,local,jar,ring,ball}=g
  // Recessed concrete shelter, wood packing bench, file board, piping and work lamps.
  for(let j=-8;j<=8;j++)for(let i=-5;i<7;i++){
    box(j*.91,-.054,i*.91,.9,.102,.9,(i+j)%3?'#726956':'#696251')
  }
  box(0,2,-3.78,18,9,.195,metal)
  box(0,-.181,0,18,.156,14,metal)
  for(let j=0;j<14;j++)for(let i=-7;i<7;i++)
    box(i*1.32+j%2*.66,j*.53+.256,-3.48,1.314,.521,.34,j<3?'#38443f':['#665f52','#5a574f','#645f56'][Math.abs(i+j)%3])
  box(0,1.56,-3.24,12,.087,.118,'#987146')
  for(const x of [-2.2,1.89]){
    box(x,2.1,-3.172,.209,4.73,.264,metal)
    for(let i=0;i<3;i++)tube(x+i*.131,2,-2.932,.098,4.74,.098,i?'#78543b':metal)
    for(let i=0;i<5;i++)box(x+.111,i*.91+.12,-2.93,.51,.089,.18,'#474445')
  }
  box(-.12,1.62,-3.186,2.78,1.47,.172,wood)
  box(-.12,1.62,-3.065,2.71,1.36,.068,'#373c34')
  for(let j=0;j<13;j++)local(-1.197+j%7*.34,1.937-Math.floor(j/7)*.536,-3+j*.008,0,1,()=>{
    box(0,0,0,.297,.401,.016,j%3?'#b2a273':'#88938a')
    for(let i=0;i<5;i++)box(0,.02-i*.037,.014,.221-i*.016,.012,.009,'#6f6854')
    ball(0,.163,.027,.041,.042,.02,'#9f3521')
  },0,Math.sin(j*3.4)*.154)
  for(let j=0;j<2;j++){
    box(0,2.693+j*.08,-2.87,2.1,.055,.11,j?metal:'#ffd58b',+!j)
    box(j?1:-1,2.923,-2.87,.03,.412,.026,metal)
  }
  box(0,.764,-2.473,3.5,.154,.853,wood)
  for(const s of [-1,1]){
    box(s*1.51,.395,-2.45,.174,.79,.71,'#433931')
    local(s*1.562,0,-1.06,s*-.31,1,()=>chest(g,false,false))
    for(let i=0;i<5;i++)jar(s*(.711+i*.146),.993,-2.55,.144,.32,.143,i%2?'#798264':'#98653b')
    local(s*2.58,0,-.31,0,1,()=>{
      tube(0,.59,0,1,1.152,1,'#3b534c')
      for(const y of [.096,.476,.827,1.14])tube(0,y,0,1.027,.053,1.027,metal)
    })
  }
  box(-1.75,.751,-.902,.379,.075,.25,cream)
  box(-1.753,.798,-.902,.325,.024,.215,'#6b886b')
  for(let i=0;i<13;i++)box(i*.079-1.562,.041,1.11,.068,.09,.36,metal)
  tube(0,.037,0,2.322,.113,2.322,'#393b36')
  tube(0,.111,0,2.27,.077,2.27,'#5a5547')
  ring(0,.158,0,2.158,.12,2.158,'#b58f53')
}
function field(g,x,z,map){
  const {id,bridges,huts,walls,onLand,onPath,annexes,radio,exits}=map
  const {box,local,gem,cone,tube,ring,plume,jar,pouch}=g
  const close=(X,Z,pad=0)=>Math.abs(X-x)<24+pad&&Math.abs(Z-z)<23+pad
  const rnd=randomize(334)
  box(x,-.47,z,82,.35,80,'#4f999b',2)
  box(120,-.308,-60,360,.61,240,'#ffffff',4)
  for(const [X,Z,w,d] of bridges)if(close(X,Z,12)){
    const width=Math.min(w,d),len=Math.max(w,d)
    local(X,.022,Z,w>d?Math.PI/2:0,1,()=>{
      for(let k=-len;k<len;k++)box(0,0,k*.5+.25,width,.04,.485,k%2?'#835c40':'#987454')
      for(const s of [-1,1]){
        for(let j=-1;j<=1;j++)tube(s*(width/2-.12),.35,j*(len/2-.5),.26,.7,.26,wood)
        box(s*(width/2-.12),.55,0,.153,.13,len,wood)
      }
    })
  }
  // Deterministic painted ground flecks and meadow clumps, stable across chunk boundaries.
  for(let i=x-23;i<x+24;i++)for(let j=z-23;j<z+23;j++){
    const rand=randomize((Math.imul(i,87477931)^Math.imul(j,5678472))>>>0)
    if(rand()>.54||i< -60||j< -180||i>299||j>59)continue
    const X=i+rand(),Z=j+rand(),k=id,[cx,cz]=zones[k]
    if(!onLand(X,Z)||onPath(X,Z))continue
    if(Math.abs(cx-X)<2||Math.abs(cz-Z)<2){if(rand()<.24)gem(X,.008,Z,.24,.021,.18,'#938365');continue}
    if(huts.some(([a,b,w,d])=>Math.abs(X-a)<w/2&&Math.abs(Z-b)<d/2))continue
    const leaf=zones[k][4]
    gem(X,-.008,Z,.13+rand()*.384,.069,.167,rand()<.54?leaf:'#d8c78a')
    if(rand()<.37){
      for(let f=-1;f<=1;f++)local(X+.079*f,.098,Z,0,1,()=>cone(0,0,0,.062,.236+rand()*.226,.047,leaf),rand()*.453,f*-.447)
      if(rand()<.22)gem(X,.254,Z,.12,.116,.11,rand()<.5?'#ffd652':'#fff7de')
    }
  }
  for(const [X,Z,w,d,i] of annexes)if(close(X,Z,9)){
    box(X,.005,Z,w,.045,d,i===1?'#9a7247':'#827e6e')
    for(const a of [-1,1])tube(X+a*w*.46,1.12,Z+d*.475,.16,2.24,.16,wood)
    for(let j=0;j<6;j++)box(X,2.32,Z-d/2+d*j/6,w+.387,.155,.144,metal,3)
    box(X,2.346,Z-d*.21,w+.298,.146,d*.66,zones[i][5],3)
  }
  g.layer=3
  for(const [room,[X,Z,w,d]] of huts.entries())if(close(X,Z,15)){
    g.layer=3
    const i=id
    box(X,.008,Z,w,.026,d,i===4?'#7e9288':'#9a744e')
    for(let k=-d/2+.5;k<d/2;k+=1)box(X,.024,Z+k,w,.016,.034,'#655646')
    for(const s of [-1,1]){
      box(X+s*(w/2-.11),1.436,Z-d/2,.36,2.917,.436,wood)
      box(X+s*(w/2-.11),1.436,Z+d/2,.36,2.917,.436,wood)
      tube(X+s*1.39,.5,Z+d/2,.197,1,.197,wood)
    }
    box(X,.035,Z+d/2+.086,2.39,.055,1.33,zones[i][5])
    for(let j=0;j<3;j++){
      if(i===1){
        box(X-w*.34,.572,Z+j*.591,1.35,.973,.536,'#856443')
        for(let k=0;k<4;k++)gem(X-w*.34-.45+k*.29,1.113,Z+j*.591,.278,.27,.294,j===1?'#c95e35':'#e6ad3b')
      }
      if(i===4||i===5){
        box(X+w*.295,.96,Z+j*.819-2,.871,1.858,.779,i===4?'#a8c1b6':'#474a44')
        box(X+w*.295-.456,1.243,Z+j*.819-2,.051,.58,.57,metal)
        box(X+w*.295-.496,1.41,Z+j*.819-2,.061,.079,.42,'#85cfac',1)
      }
    }
    {
      g.layer=10+room
      if(i===2||i===4||i===5&&w<20){
        box(X,3.14,Z,w+.37,.283,d+.416,i===4?'#79948f':'#665d4f')
        for(const s of [-1,1])box(X+s*w*.5,3.32,Z,.22,.29,d,'#4e5654')
        for(let j=0;j<3;j++){box(X+w*.229-j*1.74,3.44,Z-1,1.52,.364,2.34,metal);tube(X+w*.229-j*1.74,3.655,Z-1,1.13,.091,1.13,'#758483')}
        if(i===2)for(let k=0;k<6;k++)box(X-w/2+1.2+k*.75,3.32,Z+d*.29,.54,.053,1.33,k%2?'#272f30':'#d5a540')
        if(i===4){box(X,3.334,Z+2.3,3,.105,.91,cream);box(X,3.336,Z+2.3,.91,.105,3,cream)}
        continue
      }
      // Folded standing-seam roof with ridge, skylight strips and chimney.
      for(const s of [-1,1])local(X,3.11+d*.092,Z+s*d*.25,0,1,()=>{
        const color=i===3?'#d4dfd9':i===1&&w>15?'#69878a':zones[i][5]
        box(0,0,0,w+.733,.169,d*.539+.53,color)
        for(let j=0;j<=w;j++)box(j-w/2,.112,0,.044,.081,d*.539+.47,i===3?'#eef3ee':'#695149')
        if(i===4)box(.2,.13,0,w*.48,.082,d*.247,'#84b9b9')
      },s*.346)
      box(X,3.23+d*.182,Z,w+.9,.27,.39,'#523d34')
      box(X-w*.29,3.31+d*.117,Z-d*.184,.77,1.89,.74,wood)
      box(X-w*.29,4.29+d*.117,Z-d*.184,.933,.182,.93,metal)
    }
  }
  g.layer=3
  for(const b of walls){
    const {x:X,z:Z,w,d,h,type}=b
    if(!close(X,Z,4))continue
    const i=id
    if(decoration(g,b,i))continue
    if(type==='tree'){
      tree(g,X,Z,i,randomize(Math.floor((X+83)*4831+Z*357)))
      for(let j=0;j<6;j++){
        local(X,.02,Z,j*1.05,1,()=>{
          gem(0,0,.56,.22,.151,.32,j%2?'#706847':'#617044')
          for(const dir of [-1,1])plume(.05*dir,.113,.63,.109,.392,.075,'#658343')
        },-.16)
      }
      continue
    }
    if(type==='wall'){
      const H=h
      box(X,H/2,Z,w,H,d,i===4?'#52797a':'#d4b180')
      box(X,H,Z,w+.045,.151,d+.047,wood)
      box(X,.186,Z,w+.08,.358,d+.084,wood)
      if(w>2){
        for(let j=-w*.5+1.2;j<w*.5-.7;j+=3.5){
          box(X+j,1.535,Z,1.537,1.198,.455,wood);box(X+j,1.535,Z,1.347,1,.475,'#477979')
          box(X+j,1.535,Z,.065,1.02,.494,cream);box(X+j,1.535,Z,1.33,.066,.494,cream)
        }
      }
    }else if(type==='mill'){
      cone(X,2,Z,2.85,5.73,2.86,'#cfb47d');cone(X,4.09,Z,2.862,1.87,2.861,'#b75839')
    }else if(type==='rock'){
      for(let j=-1;j<=1;j++)gem(X+j,.333,Z,1.68,h+rnd(),1.729,i===3?'#ebf0e5':'#847d64')
    }else if(type==='shelf'||type==='desk'){
      for(let j=0;j<3;j++){
        box(X,h*j/2+.097,Z,w,.123,d,wood)
        if(j<2)for(let n=-1;n<=1;n++)pouch(X+w*n*.293,.22+h*j/2,Z+d*n*.211,.353,.325,.43,n?oak:pine)
      }
      for(const a of [-1,1])for(const c of [-1,1])box(X+a*(w/2-.072),h*.5,Z+c*(d/2-.072),.13,h,.13,metal)
    }else{
      for(let j=1;j<6;j++)box(X,j*h/6,Z,w+.009,.027,d+.011,'#654937')
      for(const s of [-1,1])local(X,h*.49,Z+s*(d/2+.018),0,1,()=>{
        box(0,0,0,Math.hypot(w-.26,h-.28),.103,.044,wood)
      },0,Math.atan2(h-.27,w-.28))
      box(X,h*.501,Z,w,h,d,i===2?'#5c8890':oak)
      for(const s of [-1,1]){
        box(X+s*(w*.5-.168),h/2,Z,.16,h+.07,d+.05,wood)
        box(X,h/2,Z+s*(d*.5-.158),w+.045,h+.078,.155,wood)
      }
      box(X,h+.012,Z,w*.283,.042,d*.27,cream)
      box(X,h*.527,Z+d/2+.053,w*.27,.249,.022,cream)
    }
  }
  g.layer=0
  if(close(...radio)){
    const i=id,[X,Z]=radio
    tube(X,.152,Z,1.26,.305,1.26,metal);box(X,.87,Z,.94,1.448,.594,zones[i][5])
    box(X,1.179,Z+.31,.684,.47,.036,'#72f2ca',1)
    tube(X-.204,2.123,Z,.047,1.743,.049,metal);gem(X-.204,3,Z,.22,.2,.22,'#ffcc55',1)
    ring(X,.055,Z,3.86,.33,3.86,'#eda640',1)
  }
  // Mark the radio depot with lamps and a striped threshold.
  for(const [i,[X,Z]] of map.danger.entries())if(close(X,Z,12)){
    if(i===2){
      const site=huts.find(([x,z])=>x===X&&z===Z)
      const front=Z+(site?.[3]||10)*.5+.3
      for(const s of [-1,1]){
        const x=X+s*1.52
        box(x,1.37,front,.138,2.75,.235,metal,3)
        jar(x,2.84,front,.186,.249,.184,'#ff793e',1)
        for(let n=0;n<5;n++)box(x,.32+n*.414,front,.152,.136,.264,'#e6b54b',3)
      }
      for(let k=-3;k<=3;k++)local(X+k*.37,.051,front+.717,.36,1,()=>box(0,0,0,.212,.024,.71,'#edbe5e'))
    }
  }
  for(const [X,Z] of exits)if(close(X,Z)){
    ring(X,.057,Z,4.32,.33,4.32,'#73ffcc',1)
    for(const a of [-1,1]){flag(g,X+a*1.76,Z-.981,'#3cac86');tube(X+a*1.8,.22,Z+1.3,.287,.433,.287,metal);jar(X+a*1.8,.528,Z+1.3,.241,.312,.241,'#97ffee',1)}
  }
}
export function scene(canvas){
  const {upload,paint,useTerrain}=renderer(canvas,terrain)
  const dock=upload(batch(pier)),floor=[],rooms=new Float32Array(48)
  let current=-1
  let prev='',world=[],last=0
  const smoothing=new Map(),effects=new Map()
  function follow(key,p,dt,local){
    let q=smoothing.get(key)
    if(!q||distance(q,p)>2.6)smoothing.set(key,q={x:p.x,z:p.z})
    const gap=distance(q,p),amt=1-Math.exp(-dt*(local?32:16))
    q.z+=(p.z-q.z)*amt;q.x+=(p.x-q.x)*amt
    return {...p,...q,motion:Math.min(1,gap*6)}
  }
  return function draw({base,kit,data,focus,localSeat,time,width,height,anchor,rotation,zoom=1}){
    const dt=Math.min(.1,time-last);last=time
    const factor=base?.172:.785
    const s=Math.sin(factor),c=Math.cos(factor)
    const unit=base?Math.min(height*.242,width*.137):Math.max(width/28,height/15.8)*zoom
    const q=base?null:follow('eye',focus,dt,true)
    const feet=base?[0,0,1.24]:[]
    const groundShadow=(p,r)=>{if(feet.length<36)feet.push(p.x,p.z,r)}
    const cam={rooms,feet,doorway:[0,0,0],x:base?(width/2-anchor.x)/unit:q.x,y:base?1.15+(anchor.y-height/2)/(unit*c):.53,z:base?0:q.z,base,unit,width,height,s,c}
    const screen=(x,z,y=.3)=>[width*.5+(x-cam.x)*unit,height*.5+((z-cam.z)*s-(y-cam.y)*c)*unit]
    if(!base){
      const map=region(data.map),{huts}=map
      if(current!==map.id){
        current=map.id;prev='';rooms.fill(0);effects.clear();smoothing.clear()
        useTerrain(current)
      }
      if(huts.length>rooms.length)throw Error('建筑数量超过渲染容量')
      const x=Math.round(q.x/8)*8,z=Math.round(q.z/8)*8
      const rate=prev?1-Math.exp(-Math.max(0,dt)*15):1
      for(const [i,[X,Z,w,d]] of huts.entries()){
        const edge=Math.max(Math.abs(q.x-X)-w*.5,Math.abs(q.z-Z)-d*.5)
        const target=Math.min(1,Math.max(0,(1.45-edge)/1.54))
        rooms[i]+=(target-rooms[i])*rate
        if(rooms[i]>cam.doorway[2])cam.doorway=[X,Z+d*.5-1,rooms[i]]
      }
      const key=x+','+z
      if(prev!==key){prev=key;world=upload(batch(g=>field(g,x,z,map)),floor)}
    }
    const actors=batch(g=>{
      const {local,box,tube,gem,ball,ring}=g
      if(base){
        local(0,.103,0,rotation+.043*Math.sin(time*.7),1,()=>courier(g,kit,time))
        return
      }
      for(const p of data.people){
        if(p.mode!=='live'&&p.mode!=='down'||distance(q,p)>17)continue
        const me=p.seat===localSeat,r=me?q:follow('p'+p.seat,p,dt,false)
        const down=p.mode==='down'
        groundShadow(r,down?.91:1.19)
        local(r.x,down?.375:.037,r.z,p.a,1,()=>courier(g,p,time,r.motion),down?1.43:p.dash?Math.PI*2*p.dash/180:0)
        ring(r.x,.043,r.z,1.46,.216,1.46,down?'#ff6759':me?'#fff7be':'#62e3cf',1)
      }
      for(const e of data.enemies){
        const r=follow('e'+e.idx,e,dt,false)
        groundShadow(r,e.boss>=0?.77:e.kind===2?.98:1.32)
        local(r.x,.05,r.z,e.a,e.boss>=0?1.54:e.kind===2?1.21:1,()=>sentry(g,e,time))
      }
      for(const b of data.crates){
        groundShadow(b,1.13)
        local(b.x,.038,b.z,0,b.tier===2?1.22:.87,()=>chest(g,b.open,b.tier>0,b.tier))
      }
      for(const shot of data.shots)ball(shot.x,.672,shot.z,.157,.157,.157,shot.seat?'#ffde88':'#ef6648',1)
      if(!data.map&&distance(q,{x:12,z:1})<19)for(let i=0;i<4;i++)local(12,3.57,2.15,0,1,()=>{
        box(0,1.37,0,.135,3.014,.134,wood);box(.163,1.758,.015,.533,2.148,.076,cream)
      },0,time*.723+i*Math.PI/2)
      for(const f of data.fx)if(!effects.has(f.id))effects.set(f.id,{...f,born:time})
      for(const [id,f] of effects){
        const t=(time-f.born)*2
        if(t>=1){effects.delete(id);continue}
        for(let i=0;i<9;i++){
          const tint={ouch:'#ff6444',heal:'#6fffba',find:'#fff5bc',burst:'#f47f22'}[f.kind]||'#ffdf84'
          gem(f.x+Math.sin(i*2.4)*t,.5+Math.sin(t*3.14)*(i%4*.27+.3),f.z+Math.cos(i*2.4)*t,.113,.223,.106,tint,1)
        }
      }
    })
    paint(base?dock:world,actors,cam,time)
    return {screen,unit,s}
  }
}
