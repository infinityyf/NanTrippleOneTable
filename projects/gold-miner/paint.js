// Canvas artwork, in local coordinates. Reused by the stage, the map and the cover.
const shapes=new Map()
export function pens(c) {
  function ink(fill,line,w) {
    if(fill) { c.fillStyle=fill; c.fill() }
    if(line){ c.lineWidth=w; c.strokeStyle=line; c.stroke() }
  }
  function path(points,fill,line,w=3) {
    c.beginPath()
    if(typeof points==='string') {
      let d=shapes.get(points)
      if(!d){d=new Path2D(points);shapes.set(points,d)}
      if(fill) {c.fillStyle=fill;c.fill(d)}
      if(line){c.lineWidth=w;c.strokeStyle=line;c.stroke(d)}
      return
    }
    for(let i=0;i<points.length;i+=2) i?c.lineTo(points[i],points[i+1]):c.moveTo(...points.slice(0,2))
    if(fill) c.closePath()
    ink(fill,line,w)
  }
  function box(x,y,w,h,r,fill,line,l=3) {
    c.beginPath();c.roundRect(x,y,w,h,r);ink(fill,line,l)
  }
  function oval(x,y,a,b,fill,line,w=3) {
    c.beginPath();c.ellipse(x,y,a,b,0,0,Math.PI*2);ink(fill,line,w)
  }
  function at(x,y,k,fn,angle=0) {
    c.save();c.translate(x,y);c.rotate(angle);c.scale(k,k);fn();c.restore()
  }
  function grad(y,h,...stops) {
    const g=c.createLinearGradient(0,y,0,y+h)
    stops.forEach((v,i)=>g.addColorStop(i/(stops.length-1),v))
    return g
  }
  function label(t,x,y,size,fill,line,w=3,weight=900) {
    c.font=weight+' '+size+'px "Arial Black","Microsoft YaHei",sans-serif'
    c.textAlign='center';c.textBaseline='middle'
    if(line){c.lineWidth=w;c.strokeStyle=line;c.strokeText(t,x,y)}
    c.fillStyle=fill;c.fillText(t,x,y)
  }
  function glint(x,y,r,color='#fffde2') {
    at(x,y,r,()=>path('M0 -1 Q.12 -.1 .85 0 Q.12 .1 0 1 Q-.12 .1 -.85 0 Q-.12 -.1 0 -1',color))
  }
  c.lineJoin=c.lineCap='round'
  return {path,box,oval,at,grad,label,glint}
}
export const dark='#382038'
export function claw(c,x,y,k,a,closed,color='#ffbd32') {
  const {at,path,box,oval,grad}=pens(c)
  at(x,y,k,()=>{
    for(const s of [-1,1]) {
      c.save();c.scale(s,1)
      at(0,-7,1,()=>{
        path('M-3 -3 L15 -3 L24 11 L20 25 L9 32 L15 20 L14 13 L-2 5Z',grad(0,30,'white','#8da9c4','#375876'),dark,3.5)
        path([7,0,14,0,20,11],null,'white',2)
      },closed?.18:-.29)
      c.restore()
    }
    box(-10,-22,20,18,5,color,dark,3)
    oval(0,-7,8,8,'#ffac37',dark,3)
    oval(0,-8,3,3,'#fff4b7')
  },a)
}
export function jewel(c,t,x,y,k=1,tm=0) {
  const {at,path,box,oval,grad,label,glint}=pens(c)
  at(x,y,k,()=>{
    if('gGOrR'.includes(t)) {
      const rock=t==='r'||t==='R'
      const [hi,mid,lo,base,edge]=rock?['#b2a2ac','#827693','#554964','#403852','#291f34']:['#fff573','#ffbe10','#ff8510','#bb4513','#672c21']
      path([-33,8,-28,-14,-13,-28,10,-30,26,-18,33,5,22,23,4,29,-21,24],lo,edge,4)
      path([-32,8,-19,14,-10,23,4,27,22,21,31,5,17,10,1,19],base)
      path([-28,-13,-13,-26,10,-28,24,-17,19,5,-3,16,-23,8],mid)
      path([-28,-12,-13,-26,9,-28,0,-16,-16,-13,-24,1],hi)
      path([8,-26,23,-16,18,0,9,-9],hi)
      path([-8,12,-15,0,-9,-7,1,-6,4,6],lo)
      path([-7,11,4,6,9,9,1,15],mid)
      if(rock) path([11,-19,4,-10,9,-5,5,1],null,base,2)
      else glint(-14,-15,9+Math.sin(tm*4)*3)
    } else if(t==='d') {
      path([-31,-8,-16,-25,16,-25,31,-8,0,28],'#31cafa','#112b53',4)
      path([-30,-8,30,-8,0,25],'#2677de')
      path([-14,-8,13,-8,0,25],'#30eaff')
      path([-16,-23,-14,-8,0,-23,13,-8,16,-23],'#ccffff')
      path([-28,-8,28,-8],null,'#ddffff',2)
      glint(-14,-16,10)
    } else if(t==='x') {
      box(-23,-26,46,52,8,'#c53422',dark,4)
      path([-13,-20,-13,22],null,'#f76336',6)
      oval(0,-24,23,7,'#e35831',dark,3)
      for(const y of [-19,14])box(-26,y,52,7,3,'#56434a',dark,2.5)
      path([-6,-26,-3,-34,8,-35,12,-31],null,dark,4)
      glint(12,-31,9,'#ffe45a')
      path([0,-14,-13,10,13,10],'#ffe653',dark,2)
      path([0,-6,0,2],null,dark,3)
      oval(0,6,2,2,dark)
    } else if(t==='bomb') {
      path('M0 -18 Q7 -46 18 -31',null,dark,5)
      glint(19,-31,9,'#ffdf42')
      for(let i=-1;i<=1;i++) box(i*15-8,-22,16,47,5,'#ea3735',dark,3)
      box(-26,-10,52,23,3,'#ffe5b2',dark,3)
      label('TNT',0,2,20,'#a62635')
    } else if(t==='m'||t==='M') {
      oval(0,1,28,22,'#a25c49',dark,4)
      oval(-16,-15,8,7,'#ff9980',dark,3)
      oval(-10,7,21,15,'#ffe0b6',dark,3)
      oval(-24,1,10,7,'#f77170',dark,3)
      oval(-7,-4,3,5,dark)
      box(-22,13,11,9,2,'white',dark,2)
      for(let i of [-1,1]) oval(15*i,20+i*3*Math.sin(tm*18),9,6,'#f1b199',dark,3)
      if(t==='M') jewel(c,'d',11,-17,.72,tm)
    } else if(t==='b') {
      path('M-13 -13 L-22 -30 L0 -25 L20 -30 L12 -13 C43 20 17 29 0 28 C-36 30 -30 4 -13 -13Z',grad(-25,50,'#ffec9d','#e49455','#b5542c'),dark,4)
      box(-15,-18,30,7,3,'#f05c3e',dark,2)
      label('?',0,8,36,'#fffabe','#713439',4)
    } else if(t==='s') {
      oval(0,-20,8,10,'#895539',dark,3)
      box(-22,-20,44,46,12,'#f67941',dark,4)
      box(-23,-23,46,8,4,'#ffc447',dark,3)
      glint(0,2,19,'#ffff9d')
    } else if(t==='f') {
      at(0,1,1,()=>{
        path('M-17 -6 C-25 -24 -38 -8 -31 0 C-38 11 -25 21 -17 6 L17 6 C25 21 38 12 31 0 C38 -11 24 -21 17 -6Z','#ffedce',dark,4)
      },-.58)
    } else if(t==='book') {
      box(-22,-27,44,55,6,'#fff1c5',dark,3)
      box(-22,-27,44,46,4,'#b95637',dark,3)
      jewel(c,'r',2,-4,.46)
    } else if(t==='luck') {
      path([0,0,-7,27],null,'#357341',6)
      for(let i=0;i<4;i++){c.rotate(Math.PI/2);path('M0 0 C-34 -15 -11 -36 0 -22 C12 -36 33 -15 0 0Z','#76da43','#256445',3)}
    } else {
      box(-9,-29,18,23,3,'#e98734',dark,3)
      box(-22,-17,44,45,14,t==='power'?'#ff692d':'#2aceef',dark,4)
      box(-17,-11,5,18,3,'#ffefaf')
      if(t==='oil') jewel(c,'d',2,6,.51)
      else path([0,-11,11,-11,4,2,13,2,-4,24,0,9,-9,9],'#ffec44',dark,2)
    }
  })
}
// Shared geometry for the wardrobe portraits and the animated crew.
const costumes=[
  ['#ef9c58','#ffca86','#fff7d8','#ae9b7e','#456958','#648169'],
  ['#ffc188','#ffe4aa','#e66628','#953015','#a42c23','#e95e31'],
  ['#a85831','#d68a50','#40262b','#201b26','#225178','#4f82a0'],
  ['#f5ab75','#ffdaad','#403039','#241c2f','#02746b','#21aa94'],
  ['#da854e','#ffc79a','#eee9db','#8895a2','#7c3324','#aa5e33'],
  ['#c3784c','#f6b875','#44213d','#311632','#533e91','#9768c6']
]
function headgear(c,look) {
  const {path,oval,box,grad,glint}=pens(c),ink='#40261e'
  if(look===1 || look===2) {
    const paint=look===1?['#ff9650','#f0451c','#a42215']:['#fff588','#ffbb1f','#e57808']
    path('M-42 -19 Q-42 -58 0 -60 Q42 -58 42 -18Z',grad(-62,43,...paint),ink,4)
    box(-9,-64,18,41,6,paint[1],ink,3)
    box(-49,-26,98,12,5,paint[1],ink,4)
    path([-36,-32,-30,-43,-20,-48],null,'#fff4c4',4)
    if(look===1) {
      box(-42,-42,84,12,4,'#80382c',ink,2)
      for(const side of [-1,1]) {
        oval(18*side,-36,16,14,'#ffba46',ink,3)
        oval(18*side,-36,11,10,'#35718c',ink,2)
        path([18*side-6,-34,18*side,-42],null,'#ccfcff',4)
      }
    } else {
      box(-17,-48,34,27,5,'#47586a',ink,3)
      oval(0,-35,11,11,'#ffffcc',ink,2)
      glint(-3,-38,7)
    }
  } else if(look===3) {
    path('M-43 -12 Q-52 -56 -6 -58 Q40 -62 41 -8 Q18 -10 6 -31 Q-2 -5 -43 -12Z','#422638',ink,4)
    path('M-44 -24 Q-27 -49 37 -39 L43 -27 Q-16 -36 -41 -13Z','#22cbb0',ink,3)
    path('M32 -35 Q49 -52 61 -39 L45 -29 Q57 -31 61 -16 Q36 -16 32 -35Z','#08a694',ink,3)
    path([20,-43,30,-35,21,-24,12,-32],'#ffd45d',ink,2)
  } else if(look===4) {
    oval(11,-60,13,12,'#ffeea5',ink,3)
    path('M-41 -19 Q-39 -56 10 -57 Q40 -54 43 -16Z',grad(-60,45,'#ff8161','#d22e24'),ink,4)
    for(const x of [-26,-11,5,22]) path([x,-29,x+5,-46],null,'#972423',3)
    box(-47,-31,94,18,7,'#e83f2b',ink,4)
    path([-37,-22,36,-22],null,'#ffcb63',4)
  } else {
    path('M-46 -4 L-43 -39 Q-23 -68 7 -62 Q44 -58 45 -25 L44 9 L31 0 L26 -24 L-27 -18 L-33 3Z',grad(-59,57,'#cfa7ff','#7751bd','#473778'),ink,4)
    path('M-47 -24 Q-21 -35 33 -27 L51 -17 Q8 -10 -49 -15Z','#9474ed',ink,3)
    path([-7,-57,-2,-46,10,-45,1,-37,4,-26,-7,-32,-17,-26,-15,-38,-23,-44,-12,-46],'#ffdb68',ink,2)
    for(const side of [-1,1]) oval(side*43,1,8,15,'#ecad43',ink,3)
  }
}
// A prospector with a felt hat, a bandanna, a waistcoat and a crank-driven timber winch.
export function miner(c,x,y,k,color,time=0,pull=false,look=0,hand) {
  const {at,path,oval,box,grad,glint}=pens(c)
  const ink='#40261e',[skin,light,hair,shade,shirt,sleeve]=costumes[look]
  const beard=look===0||look===2||look===4
  at(x,y,k,()=>{
    const winding=pull?time*8:.47
    const work=pull?Math.cos(winding)*3:0
    for(let side of [-1,1]) {
      c.save();c.scale(side,1)
      // Bent legs, boots, belt
      path('M6 1 Q47 -35 55 -7 L56 16 L36 19 L33 6 L9 19Z','#285a76',ink,4)
      path('M36 11 Q51 15 57 10 Q73 8 71 23 L35 23Z','#693b24',ink,4)
      path([48,15,62,15],null,'#b07740',3)
      c.restore()
    }
    at(0,work,1,()=>{
      path('M-42 7 L-39 -33 Q-33 -55 0 -54 Q33 -55 39 -33 L42 7Z',shirt,ink,4)
      for(let side of [-1,1]){
        c.save();c.scale(side,1)
        path('M33 -42 Q65 -39 61 -10 L45 -4 L30 -21Z',sleeve,ink,4)
        if(hand?.side!==side){
          path([53,-14,58,-1],null,ink,19)
          path([53,-13,58,-1],null,skin,13)
        }
        path('M12 -39 L30 -44 L33 -4 L12 2Z','#884024',ink,3)
        c.restore()
      }
      path('M-25 -46 L62 -62 L52 -48 L67 -39 L-4 -9Z','#cb3f1f',ink,3)
      path('M-29 -36 L-3 -15 L32 -42Z',color,ink,3)
      at(-3,-69+Math.sin(time*2.4)*1.2,1,()=>{
        if(look===1||look===3){
          for(const side of [-1,1]){
            for(let i=0;i<3;i++)oval(side*(36+i*3),16+i*12,12-i,13,hair,ink,3)
            oval(side*42,44,10,5,color,ink,2)
          }
        }
        oval(0,3,40,39,shade,ink,4)
        for(const side of [-1,1]) {
          oval(side*36,8,11,13,skin,ink,3)
          oval(side*37,10,4,6,'#bc643f')
        }
        path('M-36 -16 Q0 -55 34 -17 L31 19 Q31 48 0 49 Q-35 42 -34 12Z',grad(-17,57,'#b55b35',light,skin),ink,3)
        if(beard)path('M-36 0 Q-27 20 -18 15 L19 15 Q28 16 33 0 Q45 29 32 34 L35 42 L23 41 Q20 55 11 52 L0 61 L-11 55 L-18 56 L-26 45 L-35 43 L-33 33 Q-44 24 -36 0Z',grad(14,42,hair,shade),ink,3.5)
        path('M-14 23 Q0 12 16 22 Q13 42 0 41 Q-12 40 -14 23Z',ink)
        oval(0,36,7,3,'#fa7854')
        for(let side of [-1,1]){
          c.save();c.scale(side,1)
          oval(15,1,9,12,'#fff7d8')
          if(time%4.7>4.56) path([9,4,15,1,21,4],null,ink,4)
          else {
            oval(13,4,4.7,7,ink)
            oval(12,1,1.8,2,'white')
          }
          path('M5 -7 Q6 -20 26 -15 L32 -9 Q21 -10 10 -3Z',hair,ink,2)
          path([23,5,29,3],null,'#9e492e',1.6)
          if(look===4||look===5){
            oval(16,3,15,14,look===4?'#a4eeff36':'#47355de0',ink,3)
            path([8,0,15,-6],null,'#ffffffc2',2.5)
          }
          if(!beard)oval(24,16,6,3,'#db7153')
          if(look===0||look===4)path('M0 15 Q12 12 18 19 Q24 26 34 17 Q31 33 18 31 Q3 30 0 23Z',hair,ink,2)
          c.restore()
        }
        oval(-1,13,beard?14:8,beard?10:5,grad(6,15,look===0?'#ffb76a':light,'#dd6337'),ink,2.6)
        oval(-5,10,5,2.6,light)
        if(look!==0)headgear(c,look)
        else {
        // Creased brown felt hat with a brass carbide lamp and leather strap
        path('M-44 -20 L-37 -51 Q-36 -65 -14 -59 L4 -55 L24 -62 Q36 -64 38 -45 L43 -16Z',grad(-61,45,'#ebb357','#975122','#68331b'),ink,4)
        path('M-25 -53 Q2 -44 18 -54 Q10 -39 -25 -53','#7d401f')
        path('M-41 -35 Q0 -26 41 -36 L44 -21 L-45 -17Z','#652917',ink,2)
        path('M-42 -23 Q-55 -21 -68 -33 Q-70 -12 -50 -11 Q0 -22 56 -12 Q69 -16 65 -31 Q47 -19 34 -23 Q0 -31 -42 -23Z','#e69d43',ink,4)
        oval(-7,-34,14,14,'#85502c',ink,3)
        oval(-7,-34,10,10,grad(-43,20,'white','#ffef8e','#ffc234'),ink,2)
        glint(-10,-37,6)
        }
      },-.055+work*.019)
    })
    box(-75,22,150,12,2,'#8d4c26',ink,3)
    for(let side of [-1,1]){
      path([side*42,31,side*34,-7,side*22,-7,side*20,31],'#bd7232',ink,3)
      path([side*28,-3,side*56,-3],null,ink,7)
    }
    box(-24,-10,48,27,5,'#9a5323',ink,3)
    for(let i=-17;i<21;i+=5) path([i,-8,i-2,14],null,'#f2c173',2.9)
    for(const side of [-1,1]){
      oval(side*25,3,7,18,'#9b5329',ink,3)
      oval(side*26,3,3,7,'#ffd079',ink,2)
      const throwing=hand?.side===side
      const hx=throwing?hand.x:side*53,hy=throwing?hand.y:Math.cos(winding)*side*10
      if(throwing){
        const arm=[side*51,-21,side*69,-11+hy*.52,hx,hy]
        path(arm,null,ink,18)
        path(arm,null,skin,12)
      }else path([side*43,0,hx,hy],null,ink,6)
      oval(hx,hy,10,9,skin,ink,3)
      path([hx-4,hy,hx-4,hy+5,hx-4,hy+1,hx+1,hy+1,hx+1,hy+6],null,'#9a4729',1.5)
    }
  })
}
