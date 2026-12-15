import {onLand,onPath,bridges,roads} from './terrain.js'
export {bridges,roads}
// World coordinates in metres. +z points toward the lower edge of the screen.
export const exits=[[-11,17,'南堤出口'],[17,-16,'北岸浮桥']]
export const landmarks=[[-12,5,'潮汐仓房'],[10,3,'风车营地'],[-4,-11,'青苔工坊'],[11,-11,'观测台']]
export const boxes=[[1,12.3],[-6,13],[7,14],[-12,5],[-18,4],[-14,10],[9,3],[16,4],[4,7],[-4,-10],[-8,-12],[0,-13],[10,-12],[16,-8],[-16,-15],[5,-4],[0,1],[14,12]]
export const walls=[]
function rect(x,z,w,d,h,type){walls.push({x,z,w,d,h,type})}
export const huts=[[-12,5,8,7],[-4,-11,12,8],[11,-11,8,6]]
for(const [x,z,w,d] of huts){
  rect(x,z-d/2,w,.36,2.9,'wall')
  rect(x-w/2,z,.36,d,2.7,'wall')
  rect(x+w/2,z,.36,d,2.7,'wall')
  for(const dir of [-1,1])rect(x+dir*(w+2.8)/4,z+d/2,(w-2.8)/2,.36,2.55,'wall')
}
for(const [x,z,w,d,h] of [[-3.6,12,2,1.3,1.3],[5.6,11,2,1.4,1.1],[-8,15,1.6,1.4,1.6],[-14,3,2,1.2,1.6],[11,7,2.3,1.4,1.5],[2,3,1.3,3,1.6],[-3,-2,4,1.6,1.6],[10,-3,4,1.4,1.1],[-14,-6,2,3,1.4],[12,-12,1.3,1.5,1.3],[-6,-13,2.5,1.4,1.4],[-3.2,19,2.1,1,1.1]])rect(x,z,w,d,h,'cargo')
for(const [x,z] of [[-5,17],[8.3,21.6],[9,17],[13,15],[-17,14],[-19,12],[-16,17],[-19,-3],[-16,-9],[-12,-16],[-19,-17],[15,9],[19,7],[18,12],[19,-3],[4,-16],[6,-13],[-5,5],[-3,7],[6,1],[8,-6],[0,-5],[-10,-3],[7,9],[18,0],[-20,7],[-8,0],[15,-5]])if(onLand(x,z))rect(x,z,1,1,3.7,'tree')
rect(12,1,2,2,3.8,'mill')
export const zones=[
  // x, z, title, terrain, foliage, roof, station, landmarks (local coordinates)
  [0,0,'青芦港','#a6af65','#567f43','#a95438','码头电台',[[-36,35,'盐船修造所',17,11],[35,33,'海关旧址',12,14],[-35,-32,'芦苇浴场',14,10],[32,-36,'引航员之家',18,12]]],
  [120,0,'农庄镇','#b9b766','#8b923e','#ad5436','水泵机房',[[-41,30,'果酱厂',17,16],[2,31,'河谷小学',20,12],[37,25,'蜂巢客栈',12,10],[-35,-13,'日光温室',13,21],[0,-10,'柚子集市',17,11],[38,-25,'收购站',14,13],[4,-42,'供水塔',12,10]]],
  [240,0,'赤铜货场','#b29b74','#6b7f55','#3e7380','集装箱中枢',[[-37,40,'行李厅',28,12],[9,29,'南车库',12,22],[40,37,'夜班室',12,9],[-30,-7,'货运总站',25,15],[35,-5,'龙门仓',18,25],[-4,-38,'封条库',22,15],[26,-39,'高架调度室',11,11]]],
  [0,-120,'白杉雪岭','#bdd2ce','#39726a','#536983','索道电机',[[-36,34,'雪鞋工坊',14,10],[1,36,'邮运分站',15,10],[34,23,'滑雪旅馆',18,18],[-25,-1,'伐木小屋',10,12],[16,-15,'医护站',13,13],[-43,-35,'伐木村',18,15],[-4,-41,'山顶天文台',16,11]]],
  [120,-120,'水文研究所','#7a9890','#315e63','#4e818c','冷却回路',[[-36,36,'检疫站',18,11],[1,26,'温室',17,18],[39,33,'隔离仓',14,14],[-39,-7,'信号实验室',14,24],[-8,-17,'样本中心',23,15],[29,-10,'深井平台',18,19],[19,-42,'档案主库',28,10]]],
  [240,-120,'北部禁区','#897684','#505672','#7e3b50','气象站电台',[[-36,28,'避风站',16,18],[8,33,'石英熔炉',19,11],[41,18,'瞭望塔',11,14],[-38,-12,'旧仓库',19,14],[-2,-4,'大气观象台',25,20],[34,-22,'旧厂房',15,21],[-4,-42,'北部船坞',23,13]]],
]
export const sector=(x,z)=>Math.max(0,Math.min(2,Math.floor((x+60)/120)))+(z< -60?3:0)
export const stations=[],guards=[]
export const randomize=seed=>()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
const random=randomize(64102)
function addHut(x,z,w,d,ix){
  huts.push([x,z,w,d])
  // Distinct doorway widths, shelving aisles, corner counters and a clear central route.
  const door=ix===2?5:3.4
  const service=ix===2||ix===4||w>17
  if(service){
    rect(x-w*.33,z-d/2,w*.34,.4,3,'wall')
    rect(x+w*.27,z-d/2,w*.46,.4,3,'wall')
  }else rect(x,z-d/2,w,.4,3,'wall')
  if(w>13&&d>10){
    rect(x-w*.26,z+d*.18,w*.29,.24,2.3,'partition')
    if(ix===4||ix===1)rect(x-w*.12,z+d*.29,.24,d*.24,2.3,'partition')
  }
  if(d>15)rect(x+2,z-1,.22,d*.32,2.5,'partition')
  for(const sign of [-1,1]){
    if(ix===1&&sign===1||ix===5&&sign===-1||ix===3&&d>=14){
      for(const t of [-1,1])rect(x+sign*w/2,z+t*(d+3)/4,.4,(d-3)/2,3,'wall')
    }else rect(x+sign*w/2,z,.4,d,3,'wall')
    rect(x+sign*(w+door)/4,z+d/2,(w-door)/2,.4,2.75,'wall')
    if(!(ix===1&&sign===1||ix===5&&sign===-1||ix===3&&d>=14))rect(x+sign*(w/2-1.2),z-1,1.2,d*.4,1.65,'shelf')
  }
  rect(x-1.8,z-d/2+1.7,3,1.25,1.15,'desk')
  if(w>=17)rect(x+3,z+1,1.8,3,1.3,'cargo')
  boxes.push([x-2,z],[x+2,z-d/2+1.5],[x+w/2-(ix===4?3.1:2.2),z+d/2-(ix===4?4.3:1.8)])
  if(d>=14)boxes.push([x-3,z+(ix===4?-2:3)])
  guards.push([x,z+1,ix>2?1:0],[x-4,z+d/2+2,ix%2])
}
for(const [ix,[X,Z,title,,,,station,sites]] of zones.entries()){
  for(const [x,z,label,w,d] of sites){
    landmarks.push([X+x,Z+z,label]);addHut(X+x,Z+z,w,d,ix)

  }

  const [lx,lz]=sites.at(-1)
  stations.push([X+lx,Z+lz-2,station])
  guards.push([X+lx,Z+lz+3,2])
  if(ix)exits.push([X+(ix%2?44:-46),Z+(ix===5?-46:48),['','橙花渡','列车站台','缆车终点','应急货梯','山路出口'][ix]])
  for(let i=0;i<34;i++){
    const x=X+Math.round(random()*106-53),z=Z+Math.round(random()*106-53)
    if(inUse(x,z,2))continue
    rect(x,z,3.5,1.8,1.65,ix===2||ix===4?'cargo':'rock')
    boxes.push([x,z+1.9])
    if(i%3===0)guards.push([x+1,z+2.6,ix>=3?1:0])
  }
  for(let i=0;i<260;i++){
    const x=X+random()*114-57,z=Z+random()*114-57
    if(onPath(x,z)||inUse(x,z,1.3)||Math.sin(x/7+z/17)+Math.cos(z/9-x/15)<-.58)continue
    rect(x,z,.85,.85,3.8,'tree')
  }
}
// Open-sided annexes tie the large compounds to smaller walkable structures.
export const annexes=[
  [-46.9,32,4.8,8,0],[-29,41.9,5,3.2,0],[26.7,32,5,10,0],
  [69,34,4,8,1],[127,40.6,10,6.8,1],[94,-17,5,11,1],[148,25,6,7,1],
  [216,31,8,6,2],[240,24,6,10,2],[264,-9,5,16,2],[203,3,11,5,2],[292,-5,7,15,2],
  [-46.1,-85,6,8,3],[44.5,-100,4,9,3],[-31,-160,6,6,3],
  [95,-85,5,6,4],[111,-90,5,11,4],[169,-86,6,9,4],[98,-140,6,11,4],[124,-126.7,6,6,4],
  [221,-125,9,11,5],[253,-121,6,14,5],[285,-141,7,11,5],[218,-147,6,8,5]
]
for(const [x,z,w,d,i] of annexes){
  rect(x,z-d/2,w,.28,2.1,'partition')
  rect(x-w/2,z,.28,d,2.1,'partition')
  rect(x+w/2,z-d*.24,.28,d*.52,2.1,'partition')
  boxes.push([x,z-.3])
  if(i===2||i===4)rect(x-1,z-d*.26,1.25,1,1.32,'cargo')
}
for(let j=walls.length-1;j>=0;j--){
  const b=walls[j]
  if(b.type==='tree'&&annexes.some(([x,z,w,d])=>Math.abs(x-b.x)<w/2+1&&Math.abs(z-b.z)<d/2+1))walls.splice(j,1)
}
// Place obstacles only where they do not seal a doorway, bridge or objective.
export const features=[]
function prop(type,x,z,w,d,h){
  if(!onLand(x,z)||[...huts,...annexes].some(([X,Z,W,D])=>Math.abs(X-x)<(w+W)/2+.6&&Math.abs(Z-z)<(d+D)/2+1.8)||
    [...stations,...exits,...boxes,...spawnSites].some(([a,b])=>Math.abs(a-x)<w/2+1.2&&Math.abs(b-z)<d/2+1.2))return
  for(let i=walls.length-1;i>=0;i--){
    const b=walls[i]
    if(b.type==='tree'&&Math.abs(b.x-x)<(w+2)/2&&Math.abs(b.z-z)<(d+2)/2)walls.splice(i,1)
  }
  rect(x,z,w,d,h,type);features.push([x,z,w,d,type])
}
const spawnSites=[[0,14],[-1.4,14],[1.4,14.5],[0,15.5]]
// Loading yards, broken fence lines, utility vehicles, abandoned camps.
for(const [x,z] of [[-9,0],[15,-1],[24,18],[-28,-19],[65,20],[109,9],[145,32],[172,-7],[202,10],[224,-22],[257,11],[-10,-88],[41,-101],[117,-79],[165,-108],[235,-103],[272,-63],[207,-118]])prop('truck',x,z,4.6,2.18,2)
for(const [x,z] of [[-19,7],[7,7],[10,12],[-3,10],[-25,-12],[25,-5],[27,24],[94,29],[132,22],[131,32],[169,-36],[115,-59],[146,-75],[260,25],[17,-88],[43,-128],[259,-110]]){
  prop('fence',x,z,4.7,.22,1.08);prop('fence',x+4.23,z-1.57,.24,3.3,1.08)
}
for(const [x,z] of [[-25,3],[-22,4],[-28,1],[191,27],[194,22],[200,25],[207,23],[213,22],[219,24],[244,1],[248,4],[252,1],[284,-21],[289,-25],[287,-15],[287,-10],[166,-119],[162,-115],[193,-127],[192,-131]])prop('container',x,z,5.8,2.45,2.57)
for(const [x,z] of [[-22,7],[43,1],[79,0],[110,-20],[149,11],[-14,-100],[32,-146],[134,-121],[98,-73],[214,-110],[262,-143],[231,-92]])prop('tower',x,z,2.2,2.2,5)
for(const [x,z] of [[-51,19],[-23,10],[25,34],[86,-28],[141,22],[247,3],[-7,-91],[-31,-155],[20,-116],[86,-103],[140,-141],[254,-147],[282,-123]])prop('tank',x,z,3.45,3.45,3.9)
for(const [x,z] of [[-30,-20],[9,-26],[91,9],[105,35],[157,-9],[-26,-142],[-26,-98],[16,-96],[49,-101],[79,-137],[165,-159],[222,-139],[239,-102],[272,-99]])prop('tent',x,z,4.6,3.5,2.3)
// Cut the outer silhouette into cliffs, alternating dense stone and passable hollows.
for(const [x,z,len,dx,dz] of [[-58,-103,17,1.52,-1.33],[-17,-137,16,1.67,1.31],[22,-170,19,1.34,1.45],[41,-140,12,-.9,1.67],[-52,-29,11,1.9,-.78],[189,-166,19,1.27,1.12],[250,-76,13,1.41,-1.52],[256,-113,12,1.26,-1.72],[278,-166,14,1.14,1.66]]){
  for(let j=0;j<len;j++)if(j%10!==6&&j%10!==7)prop('cliff',x+dx*j,z+dz*j,2.1,2.1,1.65+random()*2.75)
}
function inUse(x,z,r){
  return !onLand(x,z)||onPath(x,z)||(Math.abs(x)<22&&Math.abs(z)<21)||huts.some(([a,b,w,d])=>Math.abs(x-a)<w/2+r+1&&Math.abs(z-b)<d/2+r+3)||
    exits.some(([a,b])=>Math.hypot(x-a,z-b)<r+3)||walls.some(b=>Math.abs(x-b.x)<b.w/2+r&&Math.abs(z-b.z)<b.d/2+r)
}
const cells=new Map()
const key=(x,z)=>Math.floor(x/8)*1000+Math.floor(z/8)
for(const b of walls){
  for(let i=Math.floor((b.x-b.w/2-1)/8);i<=Math.floor((b.x+b.w/2+1)/8);i++)
    for(let j=Math.floor((b.z-b.d/2-1)/8);j<=Math.floor((b.z+b.d/2+1)/8);j++){
      const k=i*1000+j
      if(!cells.has(k))cells.set(k,[])
      cells.get(k).push(b)
    }
}
export const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
export const near=(p,a)=>Math.hypot(p.x-a[0],p.z-a[1])
export function blocked(x,z,r=.37){
  if((r>.1&&!onLand(x,z))||x< -60+r||x>300-r||z< -180+r||z>60-r)return true
  const bin=cells.get(key(x,z))
  return !!bin&&bin.some(b=>Math.abs(b.x-x)<b.w/2+r&&Math.abs(b.z-z)<b.d/2+r)
}
export function visible(a,b){
  const dx=b.x-a.x,dz=b.z-a.z,n=Math.ceil(Math.hypot(dx,dz)/.25)
  for(let i=1;i<n;i++)if(blocked(a.x+dx*i/n,a.z+dz*i/n,.02))return false
  return true
}
export function step(p,x,z,s){
  const m=s/Math.max(1,Math.hypot(x,z))
  if(!blocked(p.x+x*m,p.z))p.x+=x*m
  if(!blocked(p.x,p.z+z*m))p.z+=z*m
}
export const spawn=[[0,14],[-1.4,14],[1.4,14.5],[0,15.5]]
for(const a of [...guards,...boxes])if(blocked(a[0],a[1])){
  outer:for(let r=.75;r<=14;r+=.75)for(let j=0;j<16;j++){
    const x=a[0]+r*Math.cos(j*Math.PI/8),z=a[1]+r*Math.sin(j*Math.PI/8)
    if(!blocked(x,z,.48)){a[0]=x;a[1]=z;break outer}
  }
}
export const raidTime=1500000
export const speed=(run,dash)=>dash?11:run?6.6:4.4
export const reach=(p,b,r=2.25)=>distance(p,b)<r&&visible(p,b)
