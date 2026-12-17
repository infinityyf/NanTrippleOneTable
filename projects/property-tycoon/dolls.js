import {styles,avatarIndex,portrait} from './identity.js'
import {batch,renderer} from './render.js'

const white='#fff7e9',midnight='#202040',gold='#ffbd28',red='#ff425c',blue='#174692'
const {sin,cos}=Math
// Local +Z is the face. Limbs pivot around the shoulder/hip, and the head
// looks up towards the camera independently of the body.
export function doll(mesh,person,role,paint,{x=0,y=0,z=0,size=1,yaw=0,look=.27,t=0,jump=0,squash=0,lean=0,mood='',wave=0,throwArm=0}={}){
  const {id}=role,avatar=avatarIndex(person.avatar)??-1
  const [,skin,hair]=styles[avatar]??[null,white,midnight],fur=role.fur??skin,coat=role.coat??paint
  const cat=id==='captain',rabbit=id==='courier',bear=id==='pilot',frog=id==='artist',panda=id==='chef',human=id==='self'
  const phase=t+person.seat*2.37,breath=.016*sin(phase*2.6)
  const sad=mood==='sad',happy=mood==='happy',wow=mood==='wow'
  const nod=breath+wave*.025-squash*.105+jump*.045,body=mesh.group(x,y,z,size,yaw,0,lean*.08)
  const eyeBlink=t>0&&phase%3.75<.14
  for(const side of [-1,1]){
    const step=jump*side
    body('ball',midnight,.104*side,.083+step*.045,.035+step*.115,.097,.082,.138,-.08*side,-.16+step*.45)
    body('ball',white,.104*side,.055+step*.045,.048+step*.115,.099,.046,.143,0,step*.45)
    const angle=throwArm*side>0?.42+throwArm*side*2.3:
      .42+breath*3+jump*1.18+(wave&&side===1?wave*(1.72+.32*sin(t*18)):happy?.95:0)
    const sx=.147,sy=.367+nod*.5
    body('ball',coat,side*(sx+.079*sin(angle)),sy-.079*cos(angle),0,.078,.122,.092,side*angle)
    body('ball',fur,side*(sx+.195*sin(angle)),sy-.195*cos(angle),.036,.075,.073,.079)
  }
  body('ball',coat,0,.277+nod*.48,0,.225,.213+nod*.32,.181)
  body('ball',white,0,.35+nod*.5,.09,.153,.085,.107)
  body('hoop',panda||cat||bear?red:gold,0,.422+nod,0,.225,.033,.197)
  for(const yy of [.2,.27])body('bud',panda?midnight:gold,0,yy+nod*.5,.177,.023,.024,.016)
  if(rabbit){
    body('box',gold,.02,.29,.183,.03,.21,.016,-.8)
    body('slab','#ff942c',.136,.225,.196,.118,.081,.04,-.13)
    body('box',white,.13,.241,.24,.085,.04,.007,-.13)
  }else if(cat||panda||bear){
    for(const a of [-1,1])body('ball',red,a*.062,.381+nod,.19,.082,.047,.031,a*.48)
    body('ball',gold,0,.381+nod,.21,.038,.04,.027)
  }
  if(frog){
    body('tube','#a45532',.28,.35,.16,.016,.17,.016,-.18)
    body('cone',red,.31,.55,.16,.041,.081,.041,-.18)
  }
  const head=mesh.group(x+size*.035*lean,y+size*(.726+nod),z,size,yaw+.1*sin(phase*1.7)+lean*.39,-look+.05*cos(phase*2.6)+(sad?.18:0),.064*sin(phase*2.1)+lean*.09+wave*.09)
  function oval(c,x,y,z,w,h,d,rz=0,rx=0,ry=0,m=0){
    head('ball',c,x,y,z,w,h,d,rz,rx,ry,m)
  }
  const acc=human?hair:fur
  head('pearl',fur,0,0,0,.395,.335,.342)
  for(const a of [-1,1]){
    if(human){
      oval(fur,a*.378,-.04,0,.071,.09,.07)
      oval('#ef8f78',a*.394,-.04,.049,.034,.051,.023)
    }else if(cat){
      head('cone',fur,a*.282,.292,0,.126,.166,.11,-a*.41)
      head('cone','#ff8990',a*.3,.308,.067,.076,.1,.061,-a*.41)
      for(let k=0;k<2;k++)oval('#e76a20',a*(.34-k*.016),-.024-k*.053,.151,.065,.019,.027,a*.17,0,a*.71)
      oval(white,a*.082,-.142,.204,.194,.144,.116,a*.1)
    }else if(rabbit){
      const tilt=-a*(.24+.08*sin(phase*2.8)+jump*.6)
      oval(fur,a*.226,.357,0,.095,.235,.095,tilt)
      oval('#ff9fbb',a*.226,.361,.052,.057,.195,.058,tilt)
    }else if(!frog){
      oval(panda?midnight:fur,a*.3,.225,0,.127,.127,.095)
      oval(panda?'#4a3d58':'#8e4a32',a*.3,.225,.059,.081,.086,.052)
      if(panda)oval('#2c2a45',a*.167,.004,.278,.109,.131,.054,a*.42,0,a*.43)
    }
    if(frog){
      oval(fur,a*.215,.169,.177,.156,.155,.115)
      oval(white,a*.212,.157,.248,.119,.122,.082)
    }
    if(bear)oval('#ffe4af',0,-.117,.282,.15,.097,.072)
    if(frog)oval('#eeffcb',0,-.16,.146,.294,.161,.139)
    const ix=a*(frog?.205:.155),iy=frog?.15:.005,iz=panda||frog?.326:.311
    if(human&&[1,5,6].includes(avatar)){
      head('hoop','#583443',ix,iy,.339,.117,.012,.12,0,Math.PI/2)
      oval('#583443',0,.022,.344,.055,.013,.012)
    }
    const awake=!(eyeBlink||happy)
    if(awake){
      oval(white,ix,iy,iz,.078,.1,.041,0,0,a*.33)
      oval(midnight,ix-.004*a,iy+.009,iz+.016,.069,.092,.04,0,0,a*.32)
      oval(cat?'#00a895':human?'#97513b':'#71468c',ix,iy-.021,iz+.04,.057,.055,.022)
      oval('#251831',ix-.003*a,iy+.017,iz+.046,.054,.068,.022)
      oval('#ffffff',ix-.019,iy+.048,iz+.067,.022,.024,.012,0,0,0,1)
      oval('#ffffff',ix+.025,iy-.025,iz+.062,.01,.011,.01,0,0,0,1)
    }else{
      for(const k of [-1,1])oval(midnight,ix+.028*k,iy,.354,.046,.016,.014,-k*.58)
    }
    if(!frog)oval(acc===hair?hair:'#75443d',a*.158,.134,.278,.047,.014,.016,(sad?-.5:.2)*a)
    oval('#ff8793',a*.249,frog?.018:-.095,.252,.061,.031,.018,0,0,a*.69)
  }
  if(cat||bear||panda||rabbit)oval(rabbit?'#fa7789':'#47223a',0,-.067,.358,.042,.026,.022)
  const mouth=human||frog?-.092:-.135
  if(wow||happy||jump>.32||wave>.35){
    oval('#642540',0,mouth,.348,wow?.038:.064,wow?.05:.052,.016)
    oval('#ff7380',0,mouth-.022,.359,.033,.021,.009)
  }else for(const a of [-1,1])oval('#622638',a*.025,mouth,.348,.033,.012,.011,(sad?-.45:.35)*a)
  if(human){
    oval(hair,0,.165,-.059,.414,.239,.37)
    for(const a of [-1,1])oval(hair,a*.34,.11,.064,.069,.159,.136,-a*.39)
    for(let k=-2;k<3;k++){
      const h=avatar===4?0:sin(k+avatar)*.04
      oval(hair,k*.129,.237+h,.184,.119,.105,.115,.65-k*.12)
    }
    if([4,7].includes(avatar))oval(hair,.172,.391,-.01,.174,.148,.148)
    if(avatar===5)oval('#ffeece',0,-.065,.344,.12,.035,.021)
    if(avatar===2)for(let k=-2;k<=2;k++)oval(hair,k*.15,.355-.035*k*k,0,.143,.135,.16)
    if(avatar===3){
      oval('#2d9e97',0,.3,-.02,.37,.15,.338)
      oval('#75f4cd',.02,.29,.226,.363,.037,.24)
    }
    for(const a of [-1,1]){
      oval(paint,a*.397,-.009,0,.057,.128,.12)
      oval(gold,a*.43,-.009,.011,.036,.082,.084)
    }
    head('hoop',paint,0,.015,-.05,.442,.029,.401,0,Math.PI/2)
    if(avatar===7)oval(gold,.255,.216,.286,.069,.023,.022,.74)
  }else if(panda){
    head('tube',white,0,.322,0,.25,.082,.224)
    for(let i=-1;i<=1;i++)oval('#fffdf6',i*.167,.42-.056*Math.abs(i),0,.152,.144,.176)
    head('hoop',red,0,.289,0,.275,.022,.252)
  }else if(bear){
    oval('#7e412c',0,.242,-.055,.36,.13,.324)
    for(const a of [-1,1]){
      oval(gold,.155*a,.269,.206,.15,.147,.084)
      oval(blue,.155*a,.269,.224,.125,.122,.088)
      oval('#34bfe9',.155*a,.274,.243,.105,.101,.088,0,0,0,3)
      oval(white,.155*a-.033,.311,.325,.045,.016,.009,.65)
    }
  }else if(frog){
    oval('#ee3350',.061,.343,-.033,.312,.105,.284,-.2)
    oval('#b61842',.085,.449,0,.025,.044,.025,-.48)
  }else{
    oval(cat?white:red,0,.317,-.03,.291,.141,.252)
    head('tube',cat?blue:'#bd264d',0,.259,0,.264,.047,.235)
    oval(cat?'#16428a':red,0,.225,.2,.264,.03,.2,.06)
    if(cat){
      oval(gold,0,.317,.239,.068,.068,.02)
      for(const a of [0,1.57])oval(white,0,.317,.26,.013,.046,.009,a)
    }else{
      head('box',white,0,.308,.249,.09,.053,.012)
      for(const a of [-1,1])oval(red,.044*a,.319,.263,.049,.008,.007,a*.56)
    }
  }
}

// Single extra small context for all DOM portraits. The menu and score strip
// are snapshots; only the acting figure needs to keep moving.
export function portraits(){
  const source=document.createElement('canvas')
  source.width=source.height=240
  let gl=renderer(source)
  source.onwebglcontextlost=e=>e.preventDefault()
  source.onwebglcontextrestored=()=>{gl=renderer(source)}
  const mesh=batch()
  function draw(target,p,r,paint,face=false,t=0,mood='',wave=0){
    if(!gl)return
    mesh.reset()
    doll(mesh,p,r,paint,{t,yaw:-.15,look:.045,mood,wave})
    const camera={x:0,y:face?.745:.655,z:0,cx:120,cy:120,w:240,h:240,scale:face?219:177,yaw:0,tilt:.09}
    gl.draw(camera,t,[mesh])
    const ctx=target.getContext('2d')
    ctx.clearRect(0,0,target.width,target.height)
    ctx.drawImage(source,0,0,target.width,target.height)
  }
  function figure(p,r,paint,face=false){
    if(!gl)return portrait(p)
    const el=document.createElement('canvas')
    el.className='figure'
    el.width=el.height=face?144:240
    el.setAttribute('aria-hidden','true')
    draw(el,p,r,paint,face)
    return el
  }
  return {figure,draw}
}
