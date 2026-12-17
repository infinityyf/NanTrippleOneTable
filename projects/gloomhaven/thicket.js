import {key,directions,distance} from './board.js'
import {randomInt} from 'node:crypto'
// Scenario 55. Local tile coordinates are read from the six specified room cards.
// Positions 1..12 are replaced by the matching encounter number at setup.
const rooms=[
 ['小径','f1b','A','B','012 01 012 01 012 01 012 01 012','19','-11','04 03 24 13 06 16 14 22 12 00 15 20','02h 26h'],
 ['营地','m1b','B','A','1234 01234 012345 01234 012345 01234 1234','-13','50','34 33 32 24 13 22 01 31 15 46 54 45','11f 12f 23h 44f 35f'],
 ['林间空地','l3a','B','B','01234 0123 01234 0123 01234 0123 01234','-13','43','26 16 24 20 10 22 44 35 36 42 31 30',''],
 ['大路','g1a','AB','A','01234567 0123456 01234567','70','31','31 42 32 51 41 40 12 22 30 10 01 00','20f 21f'],
 ['木屋','i2b','A','A','012345 01234 012345 01234 012345','02','52','21 01 00 42 41 22 12 13 14 40 30 50','10o 20o 32o 33o 24o'],
 ['十字路口','h2b','B','B','123456 0123456 34 234 34 234 34','70','00','35 46 42 41 31 01 10 11 30 34 25 36','32o']
]
const encounters=[
 ['疥癣','vs222 vc011 cb112 vc011 vc111 vc111 vc122 vc012 vc012 g g gold10'],
 ['野性','cb122 g g ho112 ho111 fi011 fi222 stun stun cb001 fi111 cure'],
 ['鳞甲','toxic toxic toxic rd112 rd011 gv122 h rd111 h gv122 rd112 g'],
 ['割喉','bg222 g ba122 ba111 stunP ho112 bg011 ho012 stunP ba001 stunP gold5'],
 ['部族','ig112 ig122 ia112 . is222 . ia011 wound is001 wound g g'],
 ['感染','gv222 gv012 gv022 gv111 gv111 gv112 oo012 gv002 . oo222 oo111 g']
]
const kinds={vs:'vermling-shaman',vc:'vermling-scout',cb:'cave-bear',ho:'hound',fi:'forest-imp',rd:'rending-drake',gv:'giant-viper',bg:'bandit-guard',ba:'bandit-archer',ig:'inox-guard',is:'inox-shaman',ia:'inox-archer',oo:'ooze'}
const pick=a=>a[randomInt(a.length)]
const coord=p=>[Number(p.slice(0,-1)),Number(p.at(-1))]
function turn(p,n){
 const [x,y]=coord(p);let q=x-Math.floor(y/2),r=y
 for(let i=0;i<n;i++) [q,r]=[-r,q+r]
 return [q,r]
}
export function thicket(count){
 for(let attempt=0;attempt<300;attempt++){
  const cells={},spawns=[],dungeon=[],used=[],dealt=[]
  let previous,entry
  for(let room=0;room<3;room++){
   const valid=rooms.filter(r=>!used.includes(r)&&(!previous||r[2].includes(previous)))
   if(!valid.length)break
   const spec=pick(valid),enc=pick(encounters.filter(a=>!dealt.includes(a)))
   const [name,tile,,out,mask,start,finish,indices,terrain]=spec
   const entrance=name==='大路'&&previous==='B'?'71':start
   const open=mask.split(' ').flatMap((row,y)=>[...row].map(x=>x+y))
   const options=[]
   for(let n=0;n<6;n++){
    const [aq,ar]=turn(entrance,n)
    const place=p=>{
     const [x,y]=turn(p,n),q=x-aq+(entry?.q||0),r=y-ar+(entry?.r||0)
     return {q,r,k:key(q,r),room,tile,rotation:n,t:'.'}
    }
    const floor=open.filter(p=>p!==entrance&&p!==finish).map(place)
    const exit=place(finish)
    if([...floor,exit].some(c=>cells[c.k]))continue
    if(!floor.some(c=>distance(c,place(entrance))===1)||!floor.some(c=>distance(c,exit)===1))continue
    options.push({place,floor,exit})
   }
   if(!options.length)break
   const {floor,exit,place}=pick(options)
   used.push(spec);dealt.push(enc)
   dungeon.push({name,encounter:enc[0],penalty:rooms.indexOf(spec)})
   previous=out
   for(const c of floor)cells[c.k]=c
   if(terrain)for(const p of terrain.split(' ')){
    const c=cells[place(p.slice(0,2)).k]
    if(c)c.t=p[2]
   }
   for(const [i,p] of indices.split(' ').entries()){
    const c=cells[place(p).k],a=i===11&&room===2?'target':enc[1].split(' ')[i]
    if(!c||c.room!==room)continue
    if(kinds[a.slice(0,2)]){
     const type=a[count]
     if(+type)spawns.push({k:c.k,room,kind:kinds[a.slice(0,2)],elite:type==='2'})
    }else if(a==='g')c.coins=1
    else if(a==='h')c.t='h'
    else if(['target','gold5','gold10','cure'].includes(a)){c.t='c';c.obj=a}
    else if(a!=='.'){
     c.t='t'
     c.trap={n:0,condition:['toxic','wound'].includes(a)?'wound':a==='stun'?'immobilize':'poison',extra:a==='wound'?'disarm':a==='toxic'?'poison':'stun'}
    }
   }
   if(room===0){
    const starts=floor.filter(c=>distance(c,place(entrance))<=2&&c.t==='.'&&!c.coins&&!spawns.some(m=>m.k===c.k))
    if(starts.length<count)break
    for(const c of starts)c.t='s'
   }
   if(room<2){entry=exit;cells[exit.k]={...exit,t:'d',to:room+1,obj:'wooden'}}
  }
  if(dungeon.length!==3||!Object.values(cells).some(c=>c.obj==='target'))continue
  for(const c of Object.values(cells))c.edges=directions.map(([q,r])=>cells[key(c.q+q,c.r+r)]).filter(w=>w&&(c.room===w.room||w.to===c.room||c.to===w.room)).map(w=>w.k)
  const visit=new Set([Object.values(cells).find(c=>c.t==='s').k])
  for(const k of visit)for(const e of cells[k].edges)if(cells[e].t!=='o')visit.add(e)
  if(!Object.values(cells).every(c=>visit.has(c.k)||c.t==='o'))continue
  return {cells,spawns,dungeon,passages:[]}
 }
 throw new Error('随机地城未能连通')
}
