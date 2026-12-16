import {districts,mapOf} from './table.js'
import {paints} from './characters.js'
import {batch} from './render.js'


const {sin,cos,PI}=Math
const gold='#ffbf2a',white='#fff9ed'
const badges={rail:'#4859af',news:'#fa506c',fund:'#23cf96',start:'#ffa921',parking:'#3696fa',arrest:'#ed555e',jail:'#ff8452',tax:'#d557a8',utility:'#1cc6cf'}
const groups=['#fa714c','#28bded','#ffa515','#aa65ef','#18cc94','#f84276','#5077ed']
// Draw the map inlays once. Each UV cell carries an independent glossy enamel
// medallion. Street prices remain selectable, upright labels at any zoom.
export function inlays({board,positions,color:tint}){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=1536
  const g=canvas.getContext('2d')
  board.forEach((b,i)=>{
    const color=groups[b.g]??badges[b.kind]??tint
    g.save()
    g.translate((i%8+.5)*192,(Math.floor(i/8)+.5)*192)
    function paint(c){
      if(c){g.fillStyle=c;g.fill()}
      else g.stroke()
    }
    function rect(x,y,w,h,r,c){
      g.beginPath();g.roundRect(x,y,w,h,r);paint(c)
    }
    function dot(x,y,r,c){
      g.beginPath();g.arc(x,y,r,0,2*PI);paint(c)
    }
    function gradient(r,...colors){
      const a=g.createLinearGradient(0,-r,0,r)
      colors.forEach((c,i)=>a.addColorStop(i/(colors.length-1),c))
      return a
    }
    function path(points,c){
      g.beginPath()
      for(const [x,y] of points)g.lineTo(x,y)
      if(c)g.closePath()
      paint(c)
    }
    rect(-94,-94,188,188,25,gradient(94,'#ffffff','#fff9e0','#ffcb90'))
    rect(-91,-90,182,180,22,gradient(84,'#fffaf2','#c0eaff','#85c7f9'))
    for(let j=-3;j<=3;j++)for(let k=-3;k<=3;k++)dot(k*25,j*25,3,'#ffffffad')
    g.strokeStyle='#ffffff';g.lineWidth=3
    rect(-86,-86,172,172,17)
    for(const a of [-1,1])for(const k of [-1,1])dot(a*73,k*73,4,'#e5ffff')
    dot(0,4,77,'#669ad4')
    dot(0,0,78,gradient(80,'#ffffff','#ffe6b9'))
    dot(0,0,72,color)
    dot(0,0,71,gradient(74,'#ffffff66','#ffffff00','#52066830'))
    g.lineWidth=2;g.strokeStyle='#ffffff75'
    g.setLineDash([4,6]);dot(0,0,65);g.setLineDash([])
    g.lineCap='round';g.lineJoin='round'
    g.fillStyle=white;g.strokeStyle=white;g.lineWidth=10
    g.shadowColor='#60133d55';g.shadowOffsetY=4
    switch(b.icon??b.kind){
      case 'bell':{
        const mark={田埂:'岔',雪列站:'快',充电舱:'充',麦场:'麦',光门:'跃',冰面:'冰',温泉:'泉',渡口:'渡',礁滩:'石',索道:'索',灯市:'灯',沙旋:'风',绿洲:'泉',巡游:'拍',糖果铺:'糖',票亭:'票',拍卖会:'拍'}
        g.textAlign='center';g.textBaseline='middle';g.font='900 80px "Microsoft YaHei UI",sans-serif'
        g.fillText(mark[b.name],0,4)
        break
      }
      case 'lot':
        path([[-43,0],[0,-38],[43,0]])
        path([[-33,3],[0,-26],[33,3],[33,33],[10,33],[10,9],[-9,9],[-9,33],[-33,33]],white)
        rect(19,-30,10,18,3,white);break
      case 'news':
        rect(-42,-29,84,61,9,white)
        g.strokeStyle=color;g.lineWidth=6
        path([[-39,-23],[0,7],[39,-23]])
        dot(0,7,8,gold);break
      case 'start':
        path([[-46,-14],[0,-41],[46,-14]],white)
        for(const x of [-27,0,27])rect(x-7,-8,14,34,2,white)
        rect(-44,30,88,9,4,white);break
      case 'rail':
        rect(-31,-40,62,62,12,white)
        rect(-24,-30,48,25,5,color)
        for(const x of [-1,1]){
          dot(x*17,10,6,color)
          path([[x*16,25],[x*28,39]])
        }
        break
      case 'fund':
        rect(-35,-11,70,47,6,white)
        rect(-41,-22,82,13,3,white)
        for(const a of [-1,1])dot(a*13,-29,12)
        rect(-4,-22,8,58,0,color);break
      case 'water':
        path([[-30,4],[0,-45],[30,4]],white);dot(0,10,31,white);break
      case 'power':
        path([[-5,-43],[26,-43],[6,-9],[35,-9],[-19,48],[-7,9],[-35,9]],white);break
      case 'jail':
        rect(-37,-35,74,70,5)
        for(const x of [-15,15])path([[x,-34],[x,34]])
        break
      default:
        g.textAlign='center';g.textBaseline='middle';g.font='1000 98px Arial'
        g.fillText(({tax:'%',arrest:'!',parking:'P'})[b.kind],0,6)
    }
    const [x,z]=positions[i],[u,v]=positions[(i+1)%board.length]
    g.shadowOffsetY=0
    g.rotate(Math.atan2(v-z,u-x))
    g.strokeStyle='#2766bb';g.lineWidth=6
    path([[78,-11],[88,0],[78,11]])
    g.restore()
  })
  return canvas
}
export function tiles({positions}){
  const mesh=batch(),add=mesh.group()
  positions.forEach(([x,z],i)=>{
    add('shade','#021b57',x,-.312,z,.91,1,.86,0,0,0,-5.72)
    add('slab','#233775',x,-.21,z,.496,.104,.496)
    add('slab','#6266cd',x,-.119,z,.498,.055,.498)
    add('slab','#228de8',x,-.066,z,.494,.051,.494)
    add('slab','#91dbff',x,-.039,z,.487,.033,.487,0,0,0,1)
    add('plane',white,x,0,z,.497,1,.497,0,0,0,10+i)
  })
  for(const data of Object.values(mesh.data))data.static=true
  return mesh
}
export function houses(mesh,v){
  const {positions,board}=mapOf(v.data)
  mesh.reset()
  v.data.lands.forEach(({level,owner,mortgaged},i)=>{
    if(!owner)return
    const color=paints[v.players.findIndex(p=>p.seat===owner)]
    const [x,z]=positions[i],add=mesh.group(x,.016,z)
    add('slab',mortgaged?'#443964':color,0,.022,.416,.367,.044,.06)
    if(!level)return
    const hotel=level===5,c=districts[board[i].g][1]
    for(let k=0;k<(hotel?1:level);k++){
      const a=mesh.group(x+(hotel?0:k%2*.32-.16),.02,z+(k>1?.12:-.15),hotel?1:.62,-.4)
      const h=hotel?.29:.17
      a('box',white,0,h,0,.205,h,.18)
      for(let j=0;j<(hotel?3:1);j++)
        for(const s of [-1,1])a('box',j%2?gold:'#209ac6',s*.1,h*2-.108-j*.16,.18,.058,.063,.012)
      if(hotel)a('box',color,0,h*2+.04,0,.24,.047,.213)
      else for(const s of [-1,1])a('box',c,s*.12,h*2+.05,0,.168,.049,.228,-s*.6)
    }
  })
}

// Pavement runs under the track. The roads inside and outside it share a
// centre line, so the little cars can take a continuous route round each block.
const asphalt='#5a6782',curb='#edf1ef',glass='#3489bf',ink='#233a61'
const roofs=['#f7644d','#388bee','#febc3c','#e78b66','#07b399','#fa6178']
function road(a,x,z,length,vertical,crossings){
  const mark=(p,q,w,d,c,h=.01)=>{
    a('block',c,x+(vertical?q:p),-.309+h,z+(vertical?p:q),vertical?d:w,.008,vertical?w:d,0,0,0,4)
  }
  mark(0,0,length,.47,asphalt,0)
  for(const s of [-1,1])mark(0,s*.444,length,.018,curb)
  for(let j=-length+.16;j<length;j+=.47)
    if(crossings.every(k=>Math.abs(j-k)>.74))mark(j,0,.127,.012,'#ffdf7d',.016)
  for(const cross of crossings){
    mark(cross,0,.46,.46,asphalt,.02)
    for(const s of [-1,1]){
      for(let j=-3;j<=3;j++)mark(cross+s*.61,j*.115,.099,.037,white,.027)
      mark(cross+s*.774,s*.226,.013,.21,white,.027)
    }
  }
}
export function tree(a,x,z,size,k=0){
  a('shade','#264066',x,-.199,z,.41*size,1,.31*size,0,0,0,-5.37)
  a('tube','#88543c',x,-.22+.195*size,z,.047*size,.21*size,.047*size)
  const color=['#43bd72','#8ace44','#06ac88','#64c642','#ff9971'][k%5]
  if(k%4===2){
    for(let j=0;j<3;j++)a('cone',j===2?'#89d950':color,x,-.22+(.45+.15*j)*size,z,(.232-.035*j)*size,.242*size,(.232-.035*j)*size)
    return
  }
  for(let j=0;j<3;j++)a('ball',color,x+(j-1)*.098*size,(-.22+(.546-(j%2===0?.093:0))*size),z+.081*(j%2)*size,.207*size,.228*size,.221*size)
  a('bud',k%5===4?'#ffbc88':'#bee94b',x-.057*size,-.22+.724*size,z+.102*size,.087*size,.056*size,.091*size)
}
function lamp(a,x,z){
  a('tube',ink,x,.08,z,.021,.313,.021)
  a('tube','#485c78',x,-.139,z,.052,.081,.052)
  a('tube',gold,x,.384,z,.055,.044,.055)
  a('ball','#fffac4',x,.464,z,.087,.093,.087,0,0,0,1)
}
function shop(mesh,x,z,k,yaw=0){
  const a=mesh.group(x,-.2,z,1,yaw),c=roofs[k%roofs.length]
  const wall=['#ffe2a5','#ffeec4','#f5ad91','#ffdcc7'][k%4]
  const floors=k%2+1,h=.43*floors
  a('box',wall,0,h/2,0,.534,h/2,.383)
  a('block',glass,0,.167,.384,.474,.159,.008,0,0,0,2)
  a('block',ink,-.195,.157,.395,.115,.157,.01)
  for(let j=-2;j<3;j++)a('block',white,j*.18,.17,.395,.012,.165,.014)
  if(floors>1)for(let j=-1;j<=1;j++){
    a('block',white,j*.309,.602,.388,.128,.137,.012)
    a('block',glass,j*.309,.602,.401,.108,.11,.012,0,0,0,2)
    a('block',c,j*.309,.489,.416,.135,.022,.043)
  }
  for(let i=-4;i<=4;i++){
    const cloth=i%2?white:c
    a('block',cloth,i*.113,.387,.458,.057,.023,.122,0,.38)
    a('ball',cloth,i*.113,.34,.56,.058,.052,.031)
  }
  a('box',c,0,h,0,.592,.061,.412)
  a('box',wall,0,h+.05,0,.52,.016,.343)
  if(k%2===0){
    a('box',c,0,h+.13,.194,.36,.129,.094)
    for(let j=-2;j<=2;j++)a('block',white,j*.117,h+.137,.292,.036,.048,.012,j%2?.19:-.19)
    a('ball',gold,0,h+.304,.173,.108,.108,.108)
    a('hoop',white,0,h+.304,.25,.076,.012,.076,0,PI/2)
  }else{
    a('box','#94a9c3',.19,h+.15,-.121,.19,.089,.13)
    a('tube',ink,.19,h+.24,-.121,.085,.013,.085)
  }
  for(let j=-1;j<=1;j++)a('block',glass,-.536,h-.22,j*.186,.009,.11,.062,0,0,0,2)
}
export function tower(mesh,x,z,floors,k,scale=1){
  const a=mesh.group(x,-.205,z,scale)
  const c=roofs[k%6],h=floors*.315+.15,wall=k%2?'#fff0ce':'#dcedfc'
  const panes=['#2595cd','#548dd7','#53bdce','#677acf'][k%4]
  a('box',wall,0,h*.5,0,.56,h*.5,.51)
  for(let n=0;n<floors;n++){
    const y=.195+n*.315
    for(const i of [-1,1]){
      a('block',panes,0,y,i*.511,.526,.113,.006,0,0,0,2)
      a('block',panes,i*.562,y,0,.006,.113,.49,0,0,0,2)
      for(let j=-1;j<=1;j++){
        a('block',wall,j*.269,y,i*.52,.013,.119,.01)
        a('block',wall,i*.572,y,j*.248,.01,.12,.013)
      }
    }
    if(n%2===0)a('box',n===0?c:wall,0,y+.145,0,.598,.028,.551)
  }
  a('box',c,0,h,0,.599,.054,.555)
  a('box','#c9d6dc',0,h+.053,0,.508,.014,.468)
  a('box',wall,.126,h+.156,-.092,.28,.094,.244)
  a('box',c,.126,h+.25,-.092,.296,.024,.258)
  for(const i of [-1,1])a('tube',ink,.13+i*.129,h+.278,-.1,.092,.01,.092)
  // Staggered terrace and clock faces on the two corner towers.
  if(k===1||k===0){
    a('box',wall,0,h-.215,.54,.252,.254,.038)
    a('tube',c,0,h-.215,.582,.206,.022,.206,0,PI/2)
    a('tube',white,0,h-.215,.601,.17,.012,.17,0,PI/2)
    a('box',ink,.041,h-.174,.614,.073,.013,.01,.72)
    a('box',ink,-.034,h-.203,.617,.051,.013,.012,-.35)
  }
  if(floors>=5){
    a('tube',white,-.34,h+.332,-.29,.032,.315,.032)
    a('ball','#ff5a42',-.34,h+.65,-.29,.055,.055,.055,0,0,0,1)
    a('block',c,-.34,h+.46,-.29,.034,.081,.034)
  }
}
export function city(){
  const mesh=batch(),skyline=batch()
  const a=mesh.group()
  a('ground','#bdbbc4',0,-.33,0,32,1,32,0,0,0,-1)
  // The inner ring frames a compact downtown. Outer boulevards are wider
  // than the silhouettes of foreground buildings, leaving clear sight lines.
  for(const s of [-1,1]){
    road(a,0,s*2.38,4.37,false,[-3.85,3.85])
    road(a,s*3.85,0,2.89,true,[-2.38,2.38])
    road(a,0,s*4.72,16,false,[-6.2,0,6.2])
    road(a,s*6.2,0,16,true,[-4.72,0,4.72])
    road(a,0,s*8.55,16,false,[-6.2,0,6.2])
    road(a,s*9.86,0,16,true,[-4.72,0,4.72])
    road(a,0,s*8.32,3.18,true,[])
    road(a,s*9.75,0,3.08,false,[])
  }
  function block(x,z,w,d){
    a('box','#a9b4c8',x,-.277,z,w,.049,d)
    a('box',curb,x,-.225,z,w-.04,.022,d-.04)
  }
  block(0,0,3.31,1.84)
  a('slab','#90d765',0,-.203,0,3.17,.018,1.676)
  a('block','#f5d599',0,-.18,.83,3.14,.016,.267)
  a('block','#ffdfb5',-.94,-.174,0,.233,.009,1.637)
  tower(skyline,-2.22,-.611,5,0,1.07)
  tower(skyline,-.69,-.815,8,2,1.08)
  tower(skyline,.67,-.914,6,3,1.05)
  tower(skyline,2.19,-.51,4,1,1.27)
  shop(mesh,-2.18,.81,1)
  shop(mesh,1.91,.81,0)
  const plaza=mesh.group(0,-.148,.81)
  plaza('tube','#ffd991',0,.01,0,.684,.031,.684)
  plaza('tube',white,0,.08,0,.507,.075,.507)
  plaza('tube','#3dbbeb',0,.16,0,.437,.022,.437)
  plaza('tube','#ffc960',0,.33,0,.099,.183,.099)
  plaza('hoop',white,0,.493,0,.246,.035,.246)
  plaza('tube','#36cfec',0,.475,0,.222,.027,.222)
  plaza('ball',gold,0,.633,0,.119,.119,.119,0,0,0,3)
  for(let j=0;j<10;j++){
    const t=j*.628
    plaza('ball','#9beeff',.26*cos(t),.344,.26*sin(t),.016,.186,.016,0,.32,t+PI/2,1)
  }
  for(let k=0;k<11;k++){
    const x=-2.85+.57*k
    if(k!==5)tree(a,x,1.458,.47+.32*(k%2),k)
    if(k%2===0)lamp(a,x,1.68)
    if(k%3===0)tree(a,x,-1.41,.8,k+4)
  }
  for(let j=0;j<5;j++)for(const s of [-1,1]){
    tree(a,3.02*s,j*.57-1.11,.67,j)
    a('box','#64bd54',s*1.155,-.07,j*.4-.92,.122,.13,.24)
  }
  for(const s of [-1,1]){
    // Pocket gardens and benches at each crossing.
    for(const k of [-1,1]){
      const x=2.76*k,z=s*5.72
      a('box','#e6b599',x,-.132,z,.534,.088,.231)
      a('box','#479a54',x,-.034,z,.506,.051,.201)
      for(let j=-3;j<=3;j++){
        a('bud','#88c74d',x+j*.14,.028,z,.123,.126,.136)
        a('bud',j%2?'#ff6f80':'#fff4ac',x+j*.14,.124,z+.073,.058,.071,.053)
      }
      const bench=mesh.group(k*4.32,-.201,z,1,s===1?PI:0)
      for(const d of [-1,1])bench('block',ink,d*.24,.069,0,.027,.069,.08)
      bench('box','#d5864a',0,.148,0,.343,.024,.115)
      bench('box','#e99e5e',0,.262,-.115,.344,.073,.024,0,-.19)
      for(let j=0;j<4;j++){
        const t=j*1.13-.21
        a('bud',j%2?'#ff7974':'#ffe062',s*(.769+j*.059),-.093,k*(.72+.19*sin(t)),.075,.081,.064)
      }
    }
    for(const t of [-1,1]){
      block(s*3.35,t*6.84,2.78,1.55)
      block(s*8.03,t*2.36,1.28,1.791)
      block(s*8.03,t*6.84,1.28,1.55)
      for(let k=0;k<4;k++){
        const x=s*(1.49+k*1.235)
        if(t===-1)tower(mesh,x,t*6.86,3+(k*5+(s+1))%6,k+2)
        else shop(mesh,x,t*6.3,k+(s+1),PI)
        tree(a,x-.246,t*5.586,.9,k+2)
        lamp(a,x+.337,t*5.552)
        tree(a,s*7.04,t*(.864+k*.92),.86,k+1)
        if(k!==3){
          if(s===1)tower(mesh,s*8.31,t*(1.225+k*1.147),3+k,k+3,.92)
          else shop(mesh,-7.99,t*(1.181+k*1.149),k,-PI/2)
        }
      }
      for(let j=0;j<2;j++){
        shop(mesh,s*(7.48+j*1.13),t*6.161,j+1,t===1?PI:0)
        tree(a,s*(7.18+j*1.3),t*5.56,.78,j+1)
        tower(mesh,s*(7.5+j*1.2),t*7.467,4+j*2,j+1)
      }
    }
    for(let k=-4;k<=4;k++){
      if(k!==0){
        tower(mesh,k*1.48,s*9.96,4+Math.abs(k)%3,k+5)
        tower(mesh,s*11.46,k*1.77,3+Math.abs(k)%5,k+4)
      }
    }
  }
  for(const part of [mesh,skyline])
    for(const data of Object.values(part.data))data.static=true
  return [mesh,skyline]
}
export function traffic(mesh,time,camera){
  for(let i=0;i<22;i++){
    const outer=i>=8,dir=i%2?1:-1,offset=dir*.203
    const w=(outer?6.2:3.85)+offset,h=(outer?4.72:2.38)+offset
    const length=4*(w+h),spacing=length/(outer?7:4)
    const distance=((Math.floor(i/2)+.31*(dir+1))*spacing+time*.73*dir%length+length)%length
    let x,z,yaw
    if(distance<2*w){x=-w+distance;z=-h;yaw=PI/2}
    else if(distance<2*(w+h)){x=w;z=-h+distance-2*w;yaw=0}
    else if(distance<4*w+2*h){x=w-(distance-2*(w+h));z=h;yaw=-PI/2}
    else{x=-w;z=h-(distance-4*w-2*h);yaw=PI}
    if(Math.abs(x-camera.x)>9||Math.abs(z-camera.z)>8)continue
    const bus=i%6===3,car=mesh.group(x,-.265,z,1,yaw+(dir<0?PI:0)),c=[gold,'#e93d49',white,'#16b8be','#64a2ff'][i%5],d=bus?.398:.244
    car('shade','#222143',0,.012,0,.235,1,d+.14,0,0,0,-5.65)
    car('box',c,0,.125,0,.127,.073,d)
    car('box','#274a75',0,.224,-.029,.109,.067,bus?.35:.141)
    car('box',bus?white:c,0,.293,-.03,.11,.022,bus?.356:.117)
    if(i%5===0)car('box',white,0,.336,0,.064,.024,.031)
    for(const s of [-1,1]){
      for(const k of [-1,1])car('tube','#252740',s*.12,.064,k*(d-.085),.059,.022,.059,PI/2)
      car('block','#fff29a',s*.072,.135,d,.03,.021,.01,0,0,0,1)
      car('block',c,s*.11,.231,0,.009,.05,.012)
    }
  }
}
