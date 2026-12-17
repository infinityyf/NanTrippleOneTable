import placements from './data/placements.json' with {type:'json'}
// Odd rows offset right in the artwork. Axial coordinates make all six rotations integral.
export const directions=[[1,0],[0,1],[-1,1],[-1,0],[0,-1],[1,-1]]
const shapes={
 a:['','0123','01234'],b:['0123','012','0123','012'],c:['12','012','0123','012'],
 d:['123','0123','01234','0123','123'],e:['1234','01234','1234','01234','1234'],
 f:['012','01','012','01','012','01','012','01','012'],g:['01234567','0123456','01234567'],
 h:['123456','0123456','34','234','34','234','34'],i:['012345','01234','012345','01234','012345'],
 j:['6','567','567','456','01234567','0123456','01234'],
 k:['2345','12345','123456','012456','012567','0156'],
 l:['01234','0123','01234','0123','01234','0123','01234'],
 m:['1234','01234','012345','01234','012345','01234','1234'],
 n:['01234567','0123456','01234567','0123456','01234567','0123456','01234567']
}
const rotate=(x,y,n)=>{
 let q=x-Math.floor(y/2),r=y
 for(let i=0;i<(n+6)%6;i++) [q,r]=[-r,q+r]
 return [q,r]
}
export const key=(q,r)=>q+','+r
export const distance=(a,b)=>Math.max(Math.abs(a.q-b.q),Math.abs(a.r-b.r),Math.abs(a.q+a.r-b.q-b.r))
export const xy=c=>[c.q+c.r/2,c.r*Math.sqrt(3)/2]
export function layout(id,count) {
 const cells={}, origin=[], spawns=[], doors=[], source=placements[id], ids={}, rooms=[]
 const put=(q,r,room,t='.',extra={})=>{
  const k=key(q,r),old=cells[k]
  if(old&&(t==='.'||old.t==='s'))return
  const cell={q,r,k,t,room,...extra}
  if(t==='g'){cell.t='.';cell.coins=1}
  cells[k]=cell
 }
 source.forEach(([tile,n,join,terrain,monsters],index)=>{
  const repeated=tile in ids,room=ids[tile]??=index
  rooms[index]=room
  let base=[0,0]
  if(join){
   const [parent,x,y,a,b,type,size,dir]=join,p=rooms[parent]
   const at=rotate(x,y,source[p][1]).map((v,i)=>v+origin[p][i])
   base=rotate(a,b,n).map((v,i)=>at[i]-v)
   doors.push({at,p,room,type,size,dir})
  }
  origin.push(repeated?origin[room]:base)
  if(repeated&&!terrain.length&&!monsters.length)return
  base=origin[room]
  const loc=(x,y)=>rotate(x,y,n).map((v,i)=>v+base[i])
  const mask=tile.startsWith('j')&&tile.endsWith('b')?['01234','012345','0123456','456','567','567','6']:shapes[tile[0]]
  mask.forEach((row,y)=>{for(const x of row)put(...loc(+x,y),room)})
  for(const [x,y,t,obj] of terrain)put(...loc(x,y),room,t,{obj})
  for(const [x,y,kind,levels] of monsters){
   const pos=loc(x,y)
   put(...pos,room)
   if(+levels[count-2])spawns.push({room,k:key(...pos),kind,elite:levels[count-2]==='2'})
  }
 })
 for(const {at,p,room,type,size,dir} of doors){
  if(id===90&&type==='altar'){
   put(...at,p,'o',{obj:type})
   continue
  }
  const passage=type==='corridor'
  if(passage&&size===2){
   const [dx,dy]=directions[dir==='horizontal'?0:dir==='diagonal-left'?2:1]
   if(!cells[key(at[0]+dx,at[1]+dy)])put(at[0]+dx,at[1]+dy,p,'.',{to:room,obj:type})
  }
  put(...at,p,passage?'.':'d',{to:room,obj:type,locked:id===2&&room>1})
 }
 const passages=doors.filter(d=>d.type==='corridor').map(d=>[d.p,d.room])
 const connects=(a,b)=>passages.some(p=>p.includes(a)&&p.includes(b))
 for(const c of Object.values(cells)){
  c.tile=source[c.room][0];c.rotation=source[c.room][1]
 }
 const board={cells,spawns,passages}
 // Store just the edges. Closed doors are walls until a character enters them.
 for(const c of Object.values(cells)) c.edges=directions.map(([x,y])=>cells[key(c.q+x,c.r+y)])
  .filter(n=>n&&(n.room===c.room||connects(c.room,n.room)||n.to===c.room||c.to===n.room)).map(n=>n.k)
 return board
}
export const at=(s,k)=>s.units.find(u=>u.pos===k&&!u.dead)
export const near=(s,k)=>s.cells[k].edges.map(p=>s.cells[p]).filter(c=>c.open)
export function steps(s,k,max=99){
 const d={[k]:0},q=[k]
 for(const p of q)if(d[p]<max)for(const c of near(s,p)){
  if(c.t==='d'||c.k in d)continue
  d[c.k]=d[p]+1;q.push(c.k)
 }
 return d
}
// Wall segments are the missing edges of the open polyhex. Test vertex pairs
// just inside the two hexes so a ray grazing a wall never slips through a closed corner.
function vertices(c){
 const [x,y]=xy(c)
 return directions.map((_,i)=>[x+Math.cos((i+.5)*Math.PI/3)/Math.sqrt(3),y+Math.sin((i+.5)*Math.PI/3)/Math.sqrt(3)])
}
const side=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
export function sight(s,start,end){
 const a=s.cells[start],b=s.cells[end]
 if(!a?.open||!b?.open||a.t==='d'||b.t==='d')return false
 if(s.id===90&&(a.room===0)!==(b.room===0))return false
 if(start===end||a.edges.includes(end))return true
 const walls=[]
 const span=distance(a,b)
 for(const c of Object.values(s.cells)){
  if(!c.open||c.t==='d'||distance(a,c)>span+1||distance(b,c)>span+1)continue
  const v=vertices(c)
  directions.forEach(([x,y],i)=>{
   const k=key(c.q+x,c.r+y)
   if(!c.edges.includes(k)||!s.cells[k].open||s.cells[k].t==='d')walls.push([v[(i+5)%6],v[i]])
  })
 }
 const points=c=>vertices(c).map(v=>v.map((z,i)=>z*.9999+xy(c)[i]*.0001))
 return points(a).some(p=>points(b).some(q=>walls.every(([u,v])=>side(p,q,u)*side(p,q,v)>1e-12||side(u,v,p)*side(u,v,q)>1e-12)))
}
export const hazard=c=>c.t==='t'||c.t==='h'
export function paths(s,u,limit,{jump=false,doors=false,focus=false,forced=false}={}){
 const first={k:u.pos,cost:0,risk:0,path:[]},best={[u.pos]:first},queue=[first]
 const airborne=u.flying||jump
 const cmp=(a,b)=>focus?a.risk-b.risk||a.cost-b.cost:a.cost-b.cost||a.risk-b.risk
 while(queue.length){
  queue.sort(cmp)
  const p=queue.shift()
  if(best[p.k]!==p||p.cost>=limit||s.cells[p.k].t==='d')continue
  let neighbours=near(s,p.k)
  // Only character movement can cross the rift. Range, line of sight and focus stay local.
  if(s.id===90&&u.code&&doors&&!forced&&neighbours.some(c=>c.obj==='altar')){
   const far=Object.values(s.cells).find(c=>c.obj==='altar'&&(c.room===0)!==(s.cells[p.k].room===0))
   if(far)neighbours=neighbours.concat(near(s,far.k))
  }
  for(const c of neighbours){
   if(c.t==='d'&&(!doors||c.locked))continue
   const other=at(s,c.k)
   if(!airborne&&(c.t==='o'||(other&&other.enemy!==u.enemy)))continue
   const portal=s.id===90&&(c.room===0)!==(s.cells[p.k].room===0)
   if(portal&&(other||c.t==='o'))continue
   const cost=p.cost+(c.t==='f'&&!airborne&&!forced?2:1)
   const v={k:c.k,cost,risk:p.risk+Number(!airborne&&hazard(c)),path:p.path.concat(c.k)}
   if(cost<=limit&&(!best[c.k]||cmp(v,best[c.k])<0)){best[c.k]=v;queue.push(v)}
  }
 }
 return Object.values(best).filter(v=>v.k===u.pos||(!at(s,v.k)&&(u.flying||s.cells[v.k].t!=='o')))
}
export function focusMove(s,u,move,range,targets=1,jump=false){
 const victims=s.units.filter(v=>v.enemy!==u.enemy&&!v.dead&&!v.status.invisible)
 const reachable=paths(s,u,999,{focus:true,jump})
 const from=steps(s,u.pos),opts=[]
 for(const v of victims){
  const ds=steps(s,v.pos,Math.max(1,range))
  for(const p of reachable)if(ds[p.k]!==undefined&&sight(s,p.k,v.pos)){
   opts.push({v,p,close:range&&ds[p.k]===1?1:0})
  }
 }
 opts.sort((a,b)=>a.p.risk-b.p.risk||a.p.cost-b.p.cost||from[a.v.pos]-from[b.v.pos]||a.v.init-b.v.init)
 const first=opts[0]
 if(!first)return {path:[],targets:[]}
 let dest=first.p
 const hits=k=>opts.filter(o=>o.p.k===k).sort((a,b)=>Number(b.v===first.v)-Number(a.v===first.v)||a.close-b.close||a.v.init-b.v.init)
 const quality=k=>Math.min(targets,hits(k).length)
 const inRange=opts.filter(o=>o.v===first.v&&o.p.cost<=move&&o.p.risk===dest.risk)
 if(inRange.length)dest=inRange.sort((a,b)=>a.close-b.close||quality(b.p.k)-quality(a.p.k)||a.p.cost-b.p.cost)[0].p
 else dest=reachable.filter(p=>p.cost<=move&&first.p.path.includes(p.k)).sort((a,b)=>b.cost-a.cost)[0]||reachable[0]
 return {path:dest.path,targets:hits(dest.k).slice(0,targets).map(o=>o.v)}
}
