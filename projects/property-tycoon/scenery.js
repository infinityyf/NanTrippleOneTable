// Miniature sets use the same instanced shapes, shadows and materials as the city.
import {batch} from './render.js'
import {city,tower,tree,traffic} from './city.js'
import {night,floors,goal,crossing} from './maps.js'
const {sin,cos,PI}=Math,tau=2*PI
const milk='#fff6df',snow='#f5ffff',blue='#2675bc',gold='#ffbf32',red='#f8464c',wood='#ad5735'
const ink='#24365d',lemon='#fff773',cyan='#37f9ff',pink='#ff69cb',plum='#493c94'
const colors=[red,gold,'#0bc8ad','#457cff',pink,'#a878f1']
const ground={farm:'#99d451',tech:'#171e50',snow:'#d2efff',island:'#24c7dd',dunes:'#ffc76c',park:'#99e7c6',metro:'#96b3d1'}
const signs=[-1,1]
const round=(n,fn)=>{for(let k=0;k<n;k++){const t=tau*k/n;fn(cos(t),sin(t),t,k)}}
const fixed=mesh=>{for(const item of Object.values(mesh.data))item.static=true}
function pine(a,x,z,h){
  a('tube',wood,x,.12*h,z,.074*h,.18*h,.074*h)
  for(let j=0;j<3;j++){
    const r=(.34-.067*j)*h
    a('cone','#258b92',x,(.48+.22*j)*h,z,r,.32*h,r)
    a('cone',snow,x,(.545+.22*j)*h,z,r*.94,.29*h,r*.94)
  }
}
function palm(a,x,z,h){
  a('tube',wood,x,.43*h,z,.063*h,.45*h,.063*h,-.14)
  round(7,(u,v,t,k)=>{
    a('bud',k%2?'#1abc68':'#93dd39',x+(.06+u*.29)*h,.87*h,z+v*.29*h,.135*h,.077*h,.38*h,0,k%2?.23:-.23,PI/2-t)
  })
  for(const s of signs)a('bud','#995425',x+.07*h,.78*h,z+s*.092*h,.1*h,.11*h,.1*h)
}
function cabin(a,c,ski=false){
  a('box',ski?'#bb6245':red,0,.32,0,.51,.32,.41)
  a('block',wood,0,.24,.42,.18,.24,.02)
  for(const k of signs){
    a('box',ski?snow:c,k*.285,.766,0,.36,.065,.53,-k*.54)
    a('box',milk,.484*k,.32,.402,.037,.32,.035)
    a('box',milk,0,.242,.451,.279,.022,.015,k*.89)
    a('box',milk,.31*k,.394,.417,.091,.115,.019)
    a('block',ski?gold:blue,.31*k,.394,.44,.067,.087,.017,0,0,0,1)
  }
  a('block',milk,0,.598,.43,.52,.034,.025)
  a('box',wood,.285,.88,-.185,.069,.188,.081)
  a('box',milk,.285,1.079,-.185,.09,.03,.102)
}
function mill(mesh,x,z,size,t,blades){
  const a=mesh.group(x,-.25,z,size,-.34)
  if(!blades){
    a('tube',milk,0,.8,0,.53,.8,.53)
    a('tube','#e67941',0,.18,0,.54,.18,.54)
    a('tube',wood,0,1.2,0,.58,.062,.58)
    a('cone',red,0,1.94,0,.72,.48,.72)
    a('ball',gold,0,2.43,0,.095,.095,.095)
    for(const u of signs)a('box',blue,u*.22,.74,.484,.079,.143,.041)
    a('box',wood,0,.22,.538,.128,.22,.04)
    return
  }
  a('tube',wood,0,1.54,.4,.115,.44,.115,0,PI/2)
  round(4,(_,__,angle)=>{
    const r=angle+t*.88+.58,u=cos(r),v=sin(r)
    a('box',wood,.57*u,1.54+.57*v,.79,.653,.042,.034,r)
    a('box',milk,.84*u,1.54+.84*v,.82,.404,.13,.028,r)
    for(let i=0;i<3;i++)a('block',i===2?red:gold,(.56+.26*i)*u,1.54+(.56+.26*i)*v,.855,.056,.125,.017,r)
  })
  a('ball',gold,0,1.54,.89,.18,.18,.139)
}
function towerLab(a,k){
  const h=1.05+k*.42,c=k%2?cyan:pink
  a('box',plum,0,h/2,0,.44,h/2,.44)
  for(let j=0;j<4+k;j++){
    const y=(j+.52)*h/(4+k)
    a('box',j%3===0?c:'#3695fc',0,y,0,.453,.062,.453,0,0,0,j%3===0?1:2)
  }
  for(const x of signs)for(const z of signs)a('box',ink,x*.405,h*.5,z*.405,.072,h*.53,.072)
  a('box',c,0,h,0,.48,.04,.48,0,0,0,1)
  a('tube',ink,0,h+.09,0,.31,.077,.31)
  a('hoop',cyan,0,h+.166,0,.237,.049,.237,0,0,0,1)
  a('tube',milk,.21,h+.21,0,.021,.24,.021)
  a('ball',pink,.21,h+.45,0,.071,.071,.071,0,0,0,1)
}
function pyramid(a,h){
  for(let i=0;i<9;i++){
    const w=(1-i/9)*h*.77
    a('box',i===8?gold:i%2?'#ffd183':'#ed9954',0,(i+.5)*h/9,0,w,h/17.5,w)
  }
  a('cone',gold,0,h*1.03,0,h*.124,h*.119,h*.124)
  a('block',wood,0,h*.106,.77*h,.093*h,.11*h,.03*h)
}
function pagoda(a,n,dark){
  for(let j=0;j<n;j++){
    const y=j*.72,w=1-j*.08
    a('box',red,0,y+.284,0,.52*w,.31,.48*w)
    for(let k=-2;k<=2;k++)a('block',dark?gold:milk,k*w*.186,y+.31,.489*w,.071*w,.17,.013,0,0,0,dark?1:0)
    a('box','#147281',0,y+.57,0,.78*w,.056,.74*w)
    a('box','#22a7aa',0,y+.677,0,.61*w,.06,.62*w)
    for(const x of signs)for(const z of signs){
      a('box',gold,x*.72*w,y+.63,z*.68*w,.115,.043,.06,x*.55)
      a('ball','#ff6432',x*.66*w,y+.43,z*.67*w,.077,.119,.077,0,0,0,1)
    }
  }
  a('cone','#276b8b',0,n*.72+.17,0,.71,.28,.71)
  a('ball',gold,0,n*.72+.51,0,.111,.171,.111)
}
function tent(a,c){
  a('tube',milk,0,.29,0,.59,.31,.59)
  round(12,(u,v,t,i)=>{
    a('box',i%2?c:milk,.564*u,.29,.564*v,.16,.31,.033,0,0,PI/2-t)
    a('bud',i%2?milk:c,.602*u,.555,.602*v,.141,.115,.141)
  })
  a('box',ink,0,.211,.593,.144,.21,.028)
  a('cone',c,0,.887,0,.71,.29,.71)
  a('tube',milk,0,1.22,0,.024,.192,.024)
  a('box',gold,.125,1.37,0,.135,.065,.024)
}
function wheel(a,t){
  const r=1.28,y=1.61
  for(const s of signs){
    a('box',blue,s*.39,y/2,0,.076,.93,.09,s*.48)
    a('hoop',s===1?gold:red,0,y,s*.115,r,.041,r,0,PI/2,0,1)
  }
  round(10,(_,__,angle,k)=>{
    const b=angle+t*.293,u=cos(b),v=sin(b)
    a('box',milk,r*u/2,y+r*v/2,0,.635,.023,.025,b)
    a('box',colors[k%6],r*u,y+r*v-.15,.16,.186,.138,.16)
    a('box',cyan,r*u,y+r*v-.106,.164,.19,.061,.164)
    a('box',milk,r*u,y+r*v+.021,.164,.2,.045,.177)
    a('ball',lemon,r*u,y+r*v-.209,.343,.042,.042,.042,0,0,0,1)
  })
  a('tube',red,0,y,.06,.259,.223,.259,0,PI/2)
  a('ball',gold,0,y,.277,.187,.186,.086)
}
function lighthouse(a,s,t){
  const n=floors(s),h=.72+1.44*n/goal(s)
  a('tube',milk,0,h*.5,0,.424,h*.5,.424)
  for(let i=0;i<n;i++){
    a('tube',i%2?milk:red,0,.72+(i+.5)*1.44/goal(s),0,.445,.72/goal(s),.445)
  }
  a('box',blue,0,.212,.432,.13,.21,.044)
  a('tube',red,0,.538,0,.443,.085,.443)
  a('tube',ink,0,h,0,.57,.063,.57)
  a('tube',lemon,0,h+.264,0,.335,.235,.335,0,0,0,1)
  a('cone',red,0,h+.598,0,.52,.17,.52)
  a('ball',gold,0,h+.813,0,.087,.105,.087)
  round(6,(u,v)=>a('tube',ink,u*.32,h+.24,v*.32,.025,.247,.025))
  for(const k of signs)for(let j=1;j<6;j++){
    const d=k*(.4+j*.23)
    a('ball',lemon,d*cos(t),h+.253,d*sin(t),.053,.061,.053,0,0,0,1)
  }
}
function train(mesh,x,y,z,col,t){
  for(let k=0;k<4;k++){
    const a=mesh.group(((x+t*1.61-k*1.37+30)%22)-11,y,z)
    a('box',milk,0,.24,0,.661,.192,.233)
    a('box',col,0,.136,0,.666,.053,.234)
    a('box',ink,0,.31,0,.635,.085,.239)
    for(let j=-2;j<=2;j++)a('box',cyan,j*.22,.31,0,.084,.058,.244,0,0,0,2)
    for(const u of signs)a('tube',ink,.42*u,.068,0,.088,.225,.088,0,PI/2)
    if(!k)a('ball',col,.614,.197,0,.196,.145,.215)
  }
}

function garden(a,k){
  a('box','#d99241',0,.021,0,.744,.05,.72)
  for(let j=-3;j<=3;j++){
    a('box',k%3===0?'#78b933':'#fcd747',j*.204,.112,0,.075,.062,.686)
    if(j%2===0)for(const z of signs)a('bud',k%3===0?'#ff842a':lemon,j*.204,.18,z*.41,.103,.092,.102)
  }
  for(const z of signs)a('block',milk,0,.187,z*.746,.742,.044,.024)
  for(const x of signs)for(const z of signs)a('box',milk,x*.674,.18,z*.731,.041,.19,.044)
}
function scenery(mesh,id,x,z,k,dark){
  const size=.74+.071*(k%5)
  const a=mesh.group(x,-.29,z,size,(k%5-2)*.16)
  switch(id){
    case 'farm':
      if(k%4===0)cabin(a,blue)
      else if(k%4===1)tree(mesh.group(),x,z,size*1.34,k)
      else garden(a,k)
      break
    case 'tech':
      a('slab',plum,0,.04,0,.647,.06,.647)
      if(k%4)towerLab(a,k%4)
      else for(let j=0;j<3;j++)a('hoop',j%2?pink:cyan,0,.152+j*.105,0,.481-j*.129,.04,.481-j*.129,0,0,0,1)
      break
    case 'snow':
      a('bud',snow,0,.054,0,.826,.174,.753)
      if(k%5===0)cabin(a,red,true)
      else if(k%3)for(const u of signs)pine(a,.311*u,.198*u,1+.24*u)
      else{
        a('cone','#65b4db',0,.786,0,.956,.963,.956)
        a('cone',snow,0,1.239,0,.564,.57,.564)
      }
      break
    case 'island':
      a('ball','#ffc263',0,.047,0,.928,.149,.837)
      a('ball','#fff097',0,.11,0,.833,.137,.741)
      palm(a,-.15,0,1.39)
      for(let j=0;j<3;j++)a('bud',j===1?red:'#63c537',.32+.053*j,.215,.25*j-.233,.183,.183,.121)
      break
    case 'dunes':
      if(k%4===1)pyramid(a,1.17)
      else if(k%3){
        a('bud','#eba149',0,.102,0,.837,.193,.613)
        a('tube','#00a784',0,.448,0,.109,.492,.109)
        for(const u of signs){
          a('tube','#51b248',u*.148,.524+.106*u,0,.062,.154,.062,PI/2)
          a('tube','#51b248',u*.278,.654+.108*u,0,.076,.165,.076)
        }
        a('bud',red,0,.962,0,.113,.082,.111)
      }else palm(a,0,0,1.4)
      break
    case 'lantern':
      if(k%3===0)pagoda(a,1,dark)
      else{
        a('tube',wood,0,.38,0,.085,.392,.085)
        for(let j=0;j<3;j++)a('ball',j===1?'#ff9cb5':'#ffc2ce',.27*(j-1),.78+.234*(j%2),.08*(j%2),.394,.342,.431)
        a('ball',dark?gold:red,.3,.498,.316,.135,.179,.135,0,0,0,1)
        a('tube',red,.3,.275,.316,.025,.067,.025)
      }
      break
    case 'park':
      if(k%3)tent(a,colors[k%6])
      else for(const u of signs){
        a('tube',milk,u*.254,.48,0,.034,.476,.034)
        a('ball',u>0?red:gold,u*.254,.884,0,.265,.266,.131)
        a('hoop',milk,u*.254,.884,.105,.167,.037,.167,0,PI/2)
      }
      break
    case 'metro':
      if(k%3)tower(mesh,x,z,2+k%4,k,size)
      else tree(mesh.group(),x,z,1.18,k)
  }
}
const railHeight=id=>id==='snow'?.02:.725
export function landscape(map,s){
  if(map.id==='city')return city()
  const mesh=batch(),sky=batch(),a=mesh.group(),{id,positions}=map
  const dark=night(s),ice=id==='snow',water=id==='island'
  const floor=id==='farm'?['#99d451','#7dca56','#edbb56','#dcf3fe'][(s.round-1)%4]:ground[id]??(dark?'#393461':'#91bc8d')
  a('ground',floor,0,-.33,0,32,1,32,0,0,0,water?-2:id==='tech'?-3:-1)
  const h=Math.max(...positions.map(p=>Math.abs(p[1])))
  // Keep a clear band around the walking route at every bend.
  for(let i=-7;i<=7;i++)for(let j=-6;j<=6;j++){
    const x=i*1.76,z=j*1.74,k=(i+9)*17+(j+7)*11+(i*j+71)%5
    if(Math.abs(x)<3.21&&Math.abs(z)<1.82)continue
    if(id==='metro'&&Math.abs(z)<2.15&&Math.abs(x)<4.53)continue
    if(positions.some(([u,v])=>Math.abs(u-x)<1.58&&Math.abs(v-z)<1.52))continue
    if((ice||id==='metro')&&Math.abs(z+h+1.48)<1.08)continue
    if(water&&(k%3||Math.abs(z-h-1.51)<1))continue
    if(z>h&&z<h+3&&k%2&&id!=='farm')continue
    if(Math.abs(x)>9||Math.abs(z)>7.2){
      if(water)continue
      if(k%3)continue
    }
    scenery(mesh,id,x,z,k,dark)
  }
  if(ice||id==='metro'){
    const z=-h-1.48,y=railHeight(id)
    a('block',ink,0,y-.082,z,14,.084,.4)
    for(const k of signs)a('block',milk,0,y,z+k*.176,14,.032,.038)
    for(let i=-30;i<=30;i++)a('block',wood,i*.4,y-.014,z,.061,.019,.32)
    for(let i=-6;i<=6;i++)a('box','#8a93ae',i*1.7,(y-.39)*.5,z,.156,(y+.28)*.5,.254)
  }
  if(id==='farm'){
    a('block','#efc374',0,-.309,.45,.374,.019,2.02)
    a('block','#e6b465',0,-.303,-.134,3.33,.013,.245)
    for(const k of signs)for(let j=0;j<8;j++){
      const x=k*(.53+.351*j),z=1.77+.076*sin(j*2)
      a('bud','#4da946',x,-.182,z,.183,.147,.154)
      a('bud',j%2?milk:gold,x,-.045,z,.068,.084,.069)
    }
    mill(mesh,0,-.21,1,0,false)
    cabin(mesh.group(1.85,-.28,-.39,1.3,-.24),blue)
    for(const x of [-2.39,-1.14,1.24,2.41])garden(mesh.group(x,-.308,.846,.75),Math.round(x*3))
    for(const u of signs)tree(a,-1.92+u*.368,-.63,1.3,u+2)
  }
  if(id==='tech'){
    for(const k of signs)for(const u of signs){
      for(let j=0;j<3;j++){
        const end=k*(2.83+.42*j),z=u*(1.56+.27*j)
        a('block',j%2?pink:cyan,end/2,-.287,z,Math.abs(end/2),.014,.024,0,0,0,1)
        a('tube',cyan,end,-.268,z,.087,.027,.087,0,0,0,1)
        a('block',cyan,j*k*.28,-.283,z/2,.022,.016,Math.abs(z/2),0,0,0,1)
      }
    }
    a('tube',plum,0,-.15,0,1.33,.164,1.33)
    for(let i=0;i<3;i++)a('hoop',i===1?pink:cyan,0,.079+i*.095,0,1.26-.12*i,.047,1.26-.12*i,0,0,0,1)
    for(const u of signs)for(const k of signs)towerLab(sky.group(2.1*u,-.27,k*.724,.95),k===1?1:4)
  }
  if(ice){
    for(const u of signs){
      cabin(mesh.group(u*1.55,-.283,.15,1.29,-u*.45),blue,true)
      for(let k=0;k<4;k++)pine(mesh.group(0,-.268,0),u*(.5+k*.67),-1.35,1.42+k*.23)
    }
    a('ball',snow,0,.123,.506,.517,.479,.517)
    a('ball',snow,0,.81,.506,.385,.373,.385)
    a('tube',red,0,.521,.506,.397,.079,.397)
    a('tube',ink,0,1.144,.506,.46,.055,.46)
    a('tube',red,0,1.32,.506,.3,.166,.3)
    for(const k of signs)a('ball',ink,k*.143,.869,.855,.042,.054,.05)
    a('cone','#ff8430',0,.76,.961,.075,.165,.075,0,PI/2)
  }
  if(water){
    a('ball','#ffdc85',0,-.22,0,1.63,.157,1.18)
    for(const u of signs)palm(mesh.group(0,-.1,0),u*.958,-.13,1.12)
  }
  if(id==='dunes'){
    pyramid(mesh.group(-.85,-.29,-.057,1,.32),1.896)
    a('ball','#08c7d5',1.62,-.269,.274,1.1,.108,.933)
    for(const u of signs)palm(mesh.group(0,-.27,0),1.58+.769*u,-.314,1.61)
  }
  if(id==='lantern'){
    a('slab',dark?'#423464':'#e5a776',0,-.29,0,2.86,.052,1.374)
    for(const k of signs)for(const u of signs){
      for(let i=0;i<3;i++)a('box',dark?'#8e5573':'#ffd29a',k*1.435,-.267+.05*i,u*1.4,1.427,.045,.25-i*.055)
      for(let i=0;i<5;i++){
        const x=3.25*k,z=u*(.165+.307*i)
        a('tube',wood,x,-.099,z,.047,.195,.047)
        a('ball',i%2?gold:red,x,.137,z,.116,.177,.116,0,0,0,1)
      }
    }
    pagoda(mesh.group(0,-.291,0,1.22),3,dark)
    for(const u of signs)pagoda(mesh.group(u*1.838,-.31,0,.86),2,dark)
    a('block',wood,0,1.39,.927,2.77,.017,.018)
    for(const u of signs)a('tube',wood,u*2.75,.56,.927,.07,.92,.07)
  }
  if(id==='park'){
    for(const u of signs){
      a('block',milk,u*1.71,-.275,0,1.63,.023,.83)
      for(let i=0;i<8;i++){
        const x=(.35+i*.37)*u
        a('bud',colors[i%6],x,-.115,1.414,.188,.173,.18)
        a('ball',milk,x,.034,1.414,.057,.053,.057)
      }
    }
    for(const u of signs)tent(mesh.group(u*2.28,-.266,.334,1.12),u===1?red:pink)
    a('tube','#ffe98a',0,-.235,0,1.544,.083,1.544)
  }
  if(id==='metro'){
    a('slab','#f1f0dd',0,-.269,0,3.893,.039,1.2)
    for(let k=-2;k<=2;k++)tower(sky,k*1.28,-.67,8-Math.abs(k*2),k+2)
    for(let i=-4;i<=4;i++)tree(a,i*.64,.85,.93,i+5)
    a('block',ink,0,-.171,1.56,4,.058,.42)
    for(let j=-9;j<=9;j++)a('block',milk,j*.404,-.098,1.56,.134,.014,.02)
  }
  fixed(mesh);fixed(sky)
  return [mesh,sky]
}

export function animateMap(mesh,t,c,map,s){
  const {id,positions}=map,a=mesh.group()
  if(id==='city')return traffic(mesh,t,c)
  const zMax=Math.max(...positions.map(p=>Math.abs(p[1])))
  for(const at of map.gates){
    const edge=crossing(map,s,at)
    if(!edge)continue
    const [x,z]=positions[at]
    const [u,v]=positions[edge.to]
    a('hoop',id==='tech'?cyan:lemon,x,.061,z,.478,.04,.478,0,0,0,1)
    if(s.phase==='route'&&s.players.find(p=>p.seat===s.turn).at===at){
      for(let k=0;k<22;k++){
        const f=(k+t*5)%22/22
        a('ball',k%2?lemon:cyan,x+(u-x)*f,2.45*sin(f*PI)+.16,z+(v-z)*f,.064,.064,.064,0,0,0,1)
      }
    }
  }
  if(id==='farm'){
    mill(mesh,0,-.21,1,t,true)
    round(26,(u,v,angle,k)=>{
      const x=(u*9+t*.48+30)%16-8,z=v*5+sin(t+angle)
      a('bud',['#ffbcd3','#fff884','#f78922',snow][(s.round-1)%4],x,.9+.64*sin(angle+t),z,.049,.026,.103,t+k,t*.4,angle)
    })
  }
  if(id==='tech'){
    const y=1.32+.133*sin(2*t)
    a('pearl','#58e8ff',0,y,0,.481,.481,.481,0,0,0,3)
    round(3,(_,__,r,k)=>{
      a('hoop',[cyan,pink,lemon][k],0,y,0,1.06,.052,1.06,0,1.14,t*.48+r,1)
      const ship=mesh.group(8.86*cos(r+t*.344),.74+.2*cos(t*2+r),6.75*sin(r+t*.344),.94,-t*.344-r)
      ship('tube',plum,0,0,0,.326,.067,.326)
      ship('hoop',cyan,0,0,0,.334,.047,.334,0,0,0,1)
      ship('ball',pink,0,.064,0,.191,.146,.191)
    })
  }
  if(id==='metro'||id==='snow'){
    train(mesh,0,railHeight(id),-zMax-1.48,id==='metro'?gold:red,t)
    if(id==='snow')for(let k=0;k<106;k++){
      const x=(k*2.57%15)-7.5+.243*sin(t+k)
      a('bud',snow,x,3.52-(k*.819+t*.68)%3.74,k*1.479%11-5.5,.04,.042,.04,0,0,0,1)
    }
    if(id==='metro')for(let i=0;i<5;i++){
      const car=mesh.group((i*1.52+t*.866)%7.6-3.8,-.079,1.57)
      car('box',colors[i],0,.113,0,.29,.092,.138)
      car('box',ink,-.04,.22,0,.157,.06,.127)
    }
  }
  if(id==='island'){
    lighthouse(mesh.group(0,-.05,0,c.tilt>.85?.79:.92),s,t)
    for(const k of signs){
      const boat=mesh.group(((t*.87+10+k*3)%18-9)*k,-.281+.035*sin(t*4),k*(zMax+1.61),1,0,0,.073*sin(t*2))
      boat('ball',red,0,.029,0,.68,.167,.239)
      boat('tube',wood,0,.463,0,.021,.481,.021)
      for(let j=1;j<=6;j++)boat('box',k===1?milk:gold,.036*j,1.01-.134*j,0,.036*j,.068,.024)
      for(let j=1;j<=5;j++)boat('bud',snow,-k*(.653+j*.153),-.011,.04*sin(j+t),.069,.02,.094)
    }
  }
  if(id==='dunes'){
    for(const [i,b] of map.board.entries())if(b.name==='沙旋'){
      const [x,z]=positions[i]
      for(let j=0;j<8;j++){
        const r=t*(s.round%2?3:-3)+j*2.27,d=.13+.03*j
        a('bud',j%2?gold:milk,x+d*sin(r),.139+.08*j,z+d*cos(r),.06,.051,.061)
      }
    }
  }
  if(id==='lantern'){
    for(let j=-5;j<=5;j++){
      const lamp=mesh.group(j*.471,1.37,.927,1,0,0,.23*sin(t*1.76+j))
      lamp('tube',gold,0,-.115,0,.025,.122,.025)
      lamp('ball',j%2?red:gold,0,-.261,0,.134,.163,.134,0,0,0,night(s)?1:0)
      lamp('tube',lemon,0,-.463,0,.04,.086,.04)
    }
    if(!night(s))for(const k of signs){
      const cable=mesh.group(k*2.39*sin(t*.65),.861,.936)
      cable('box',blue,0,0,0,.309,.231,.21)
      cable('box',cyan,0,.043,0,.316,.097,.218,0,0,0,2)
      cable('tube',ink,0,.329,0,.032,.224,.032)
    }
  }
  if(id==='park'){
    wheel(mesh.group(0,-.112,0,1,-.23),t)
    round(9,(u,v,r,k)=>{
      const balloon=mesh.group(u*6.9+.254*cos(t+r),.943+.55*sin(t+r),v*6.1)
      balloon('bud',colors[k%6],0,0,0,.217,.284,.217)
      balloon('tube',milk,0,-.486,0,.012,.21,.012)
    })
  }
}
