import {landscape} from './terrain.js'
import {leaders} from './crews.js'
export const zones=[
  // x, z, title, terrain, foliage, roof, station, landmarks (local coordinates)
  [0,0,'青芦港','#a6af65','#567f43','#a95438','码头电台',[[-36,35,'盐船修造所',17,11],[35,33,'海关旧址',12,14],[-35,-32,'芦苇浴场',14,10],[32,-36,'引航员之家',18,12]]],
  [120,0,'农庄镇','#b9b766','#8b923e','#ad5436','水泵机房',[[-41,30,'果酱厂',17,16],[2,31,'河谷小学',20,12],[37,25,'蜂巢客栈',12,10],[-35,-13,'日光温室',13,21],[0,-10,'柚子集市',17,11],[38,-25,'收购站',14,13],[4,-42,'供水塔',12,10]]],
  [240,0,'赤铜货场','#b29b74','#6b7f55','#3e7380','集装箱中枢',[[-37,40,'行李厅',28,12],[9,29,'南车库',12,22],[40,37,'夜班室',12,9],[-30,-7,'货运总站',25,15],[35,-5,'龙门仓',18,25],[-4,-38,'封条库',22,15],[26,-39,'高架调度室',11,11]]],
  [0,-120,'白杉雪岭','#bdd2ce','#39726a','#536983','索道电机',[[-36,34,'雪鞋工坊',14,10],[1,36,'邮运分站',15,10],[34,23,'滑雪旅馆',18,18],[-25,-1,'伐木小屋',10,12],[16,-15,'医护站',13,13],[-43,-35,'伐木村',18,15],[-4,-41,'山顶天文台',16,11]]],
  [120,-120,'水文研究所','#7a9890','#315e63','#4e818c','冷却回路',[[-36,36,'检疫站',18,11],[1,26,'温室',17,18],[39,33,'隔离仓',14,14],[-39,-7,'信号实验室',14,24],[-8,-17,'样本中心',23,15],[29,-10,'深井平台',18,19],[19,-42,'档案主库',28,10]]],
  [240,-120,'北部禁区','#897684','#505672','#7e3b50','气象站电台',[[-36,28,'避风站',16,18],[8,33,'石英熔炉',19,11],[41,18,'瞭望塔',11,14],[-38,-12,'旧仓库',19,14],[-2,-4,'大气观象台',25,20],[34,-22,'旧厂房',15,21],[-4,-42,'北部船坞',23,13]]],
]
export const randomize=seed=>()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
export const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
export const near=(p,a)=>Math.hypot(p.x-a[0],p.z-a[1])
export const raidTime=1500000
export const speed=(run,dash)=>dash?11:run?6.6:4.4
// Spawn and extraction are on different banks or opposite sides of each map.
// Routes use the same world coordinates as the server, charts and terrain.
const crossings=[
  {start:[-15,48,'南堤渡口'],hint:'从南堤向东北过桥，沿港区东行，也可走北岸绕开风车营地。',
    exits:[[112,-164,'北堤公路'],[269,-146,'东山隧道'],[280,-25,'东港码头'],[222,43,'滨海车站']]},
  {start:[271,-147,'东北果园'],hint:'向西穿过灌渠，北线走田埂，南线绕过集市去渡口。',
    exits:[[-39,-148,'西北粮站'],[-44,-61,'西村小径'],[-35,38,'老渡口'],[22,46,'南渠闸口']]},
  {start:[-39,-56,'西侧货道'],hint:'沿货道向东过河，走北侧铁路或穿过南部装卸区。',
    exits:[[206,-159,'北线道口'],[280,-119,'东货场门'],[288,9,'东线站台'],[221,41,'南线货梯']]},
  {start:[263,32,'东坡林场'],hint:'向西北穿过山谷，北线通向缆车，西坡可下山撤离。',
    exits:[[29,-162,'北坡缆车'],[-43,-97,'林区公路'],[-34,-32,'西坡雪道'],[12,45,'山脚车站']]},
  {start:[66,-160,'上游观测站'],hint:'向南寻找过河桥，西侧可绕行，东岸接近隔离区。',
    exits:[[-39,42,'西岸公路'],[50,46,'南堤闸口'],[169,42,'应急通道'],[265,38,'下游栈桥']]},
  {start:[-22,37,'西南采石场'],hint:'向东北进入山口，西侧过桥可走北线，东侧沿旧矿轨撤出。',
    exits:[[102,-164,'北山哨卡'],[208,-168,'矿车站台'],[288,-132,'山口隧道'],[283,-63,'东侧公路']]}
]
// The last building in each central cluster holds the team radio.
// Satellite compounds extend far beyond this cluster, with distinct terrain per raid.
const outposts=[
 '海图库 灯塔 旧鱼市 码头食堂 轮渡站 冷冻库 锚链厂 西堤哨所 渔具铺 捕捞站 上水道 旧海关仓 储冰池 集散码头 潮位站 驳船厂',
 '粮站 风干房 仓前诊所 棉纺厂 拖拉机库 果农协会 种子站 榨油坊 果树苗圃 农机站 宿舍楼 玻璃花房 村口杂货店 日晒场 北村小学 蒸馏房',
 '保税库 换轨棚 二号维修库 集散厅 宿舍 拆车场 调车楼 润滑油库 称重站 车务段 机车间 桥头岗亭 小货场 装配台 铁路旅社 旧工会',
 '索道金库 雪松营房 游客小屋 水电分站 林区诊所 北坡库房 矿工宿舍 山脚酒馆 旧邮局 检修岗 热水站 滑雪学校 山顶餐厅 伐木场 避雪棚 防火站',
 '低温库 净水厂 水塔实验室 水样馆 接待处 抽水站 清洁间 河床监测站 压力室 晒场 冷凝塔 东侧诊所 办公楼 员工宿舍 电池间 下游泵站',
 '地下档库 岗哨食堂 钢缆车间 临时宿舍 变电所 煤场 旧车站 天线阵地 北山诊所 探空站 通信室 山口仓库 供暖站 维修车间 锅炉房 边界岗亭'
]
const layoutCache=new Map()
export function region(id=0){
  if(!Number.isInteger(id)||!zones[id])throw Error('未知目的地')
  if(!layoutCache.has(id))layoutCache.set(id,buildMap(id))
  return layoutCache.get(id)
}
function buildMap(id){
  const land=landscape(id),{onLand,onPath,bridges}=land
  const random=randomize(64102+id*8731)
  const [X,Z,title,,,,station,sites]=zones[id]
  const {start,exits:routes,hint}=crossings[id]
  const [sx,sz]=start
  const spawn=[[sx,sz],[sx-1.4,sz],[sx+1.4,sz+.5],[sx,sz+1.5]]
  const exits=routes.map(a=>a.slice())
  const huts=[],annexes=[],landmarks=[],walls=[],guards=[],features=[]
  const boxes=[[sx+1,sz-1.7],[sx-6,sz-2],[sx+7,sz]]
  function rect(x,z,w,d,h,type){walls.push({x,z,w,d,h,type})}
  if(!id){
    landmarks.push([-12,5,'潮汐仓房'],[10,3,'风车营地'],[-4,-11,'青苔工坊'],[11,-11,'观测台'])
    boxes.push(...[[-12,5],[-18,4],[-14,10],[9,3],[16,4],[4,7],[-4,-10],[-8,-12],[0,-13],[10,-12],[16,-8],[-16,-15],[5,-4],[0,1],[14,12]])
    huts.push([-12,5,8,7],[-4,-11,12,8],[11,-11,8,6])
    for(const [x,z,w,d] of huts){
      rect(x,z-d/2,w,.36,2.9,'wall')
      rect(x-w/2,z,.36,d,2.7,'wall')
      rect(x+w/2,z,.36,d,2.7,'wall')
      for(const dir of [-1,1])rect(x+dir*(w+2.8)/4,z+d/2,(w-2.8)/2,.36,2.55,'wall')
    }
    for(const [x,z,w,d,h] of [[-3.6,12,2,1.3,1.3],[5.6,11,2,1.4,1.1],[-8,15,1.6,1.4,1.6],[-14,3,2,1.2,1.6],[11,7,2.3,1.4,1.5],[2,3,1.3,3,1.6],[-3,-2,4,1.6,1.6],[10,-3,4,1.4,1.1],[-14,-6,2,3,1.4],[12,-12,1.3,1.5,1.3],[-6,-13,2.5,1.4,1.4],[-3.2,19,2.1,1,1.1]])rect(x,z,w,d,h,'cargo')
    for(const [x,z] of [[-5,17],[8.3,21.6],[9,17],[13,15],[-17,14],[-19,12],[-16,17],[-19,-3],[-16,-9],[-12,-16],[-19,-17],[15,9],[19,7],[18,12],[19,-3],[4,-16],[6,-13],[-5,5],[-3,7],[6,1],[8,-6],[0,-5],[-10,-3],[7,9],[18,0],[-20,7],[-8,0],[15,-5]])if(onLand(x,z))rect(x,z,1,1,3.7,'tree')
    rect(12,1,2,2,3.8,'mill')
    guards.push([0,5,0],[8,6,1],[-9,11,0],[-11,4,1],[-18,1,0],[6,-3,0],[-4,-5,1],[-4,-12,2],[13,-9,1],[8,-11,2],[15,4,0],[16,-17,0],[-15,-13,1],[-10,-1,0],[1,-17,1],[18,14,0])
  }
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
      if(ix===4||ix===1)rect(x-w*.12,z+d*.225,.24,d*.195,2.3,'partition')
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
  const touch=(x,z,w,d,X,Z,W,D,gap)=>Math.abs(X-x)<(w+W)*.5+gap&&Math.abs(Z-z)<(d+D)*.5+gap
  function fits(x,z,w,d,gap=4){
    if(x-w/2< -56||x+w/2>296||z-d/2< -176||z+d/2>56)return false
    if([...huts,...annexes].some(([u,v,a,b])=>touch(x,z,w,d,u,v,a,b,gap)))return false
    if(spawn.some(([u,v])=>touch(x,z,w,d,u,v,0,0,20)))return false
    if([...exits,...bridges].some(([u,v])=>touch(x,z,w,d,u,v,0,0,6)))return false
    for(let a=-w*.5-1;a<=w*.5+1;a+=2)for(let b=-d*.5-1;b<=d*.5+2;b+=2)
      if(!onLand(x+a,z+b)||onPath(x+a,z+b))return false
    return true
  }
  const areaBosses=leaders.filter(b=>b.crew===id).map(b=>({...b}))
  for(const [x,z,label,w,d] of sites){
    const a=X+x,b=Z+z
    landmarks.push([a,b,label])
    addHut(a,b,w,d,id)
  }
  const [lx,lz]=sites.at(-1)
  const radio=[X+lx,Z+lz-2,station]
  guards.push([X+lx,Z+lz+3,2])
  for(const [i,label] of outposts[id].split(' ').entries()){
    const w=10+2*Math.floor(random()*(id===2?9:6)),d=8+2*Math.floor(random()*6)
    for(let k=0;k<4000;k++){
      const x=Math.round(random()*327-44),z=Math.round(random()*208-164)
      if(!fits(x,z,w,d,13)||(!id&&Math.abs(x)<27&&Math.abs(z)<26))continue
      if(!i&&(Math.hypot(x-sx,z-sz)<167||Math.hypot(x-X,z-Z)<63||exits.some(([a,b])=>Math.hypot(x-a,z-b)<35)))continue
      landmarks.push([x,z,label]);addHut(x,z,w,d,id)
      break
    }
  }
  // Crossing routes and the quieter outer loops are independent on every map.
  land.connect([...huts.map(([x,z,,d])=>[x,z+d/2+1.8]),...exits,spawn[0]])
  for(const [a,b,w,d] of huts){
    if(id===0&&Math.abs(a)<24&&Math.abs(b)<24)continue
    const dir=random()<.5?1:-1
    const aw=4+Math.floor(random()*4),ad=4+Math.floor(random()*6)
    const x=a+dir*((w+aw)/2+3),z=b+Math.round((random()-.5)*d)
    if(!fits(x,z,aw,ad,2))continue
    annexes.push([x,z,aw,ad,id])
  }
  for(const [x,z,w,d,i] of annexes){
    rect(x,z-d/2,w,.28,2.1,'partition')
    rect(x-w/2,z,.28,d,2.1,'partition')
    rect(x+w/2,z-d*.24,.28,d*.52,2.1,'partition')
    boxes.push([x,z-.3])
    if(i===2||i===4)rect(x-1,z-d*.26,1.25,1,1.32,'cargo')
  }
  const depot=landmarks.find(p=>p[2]===outposts[id].split(' ')[0])
  const danger=[...areaBosses.map(b=>[b.x,b.z,b.site,b.id===0?9.5:15]),[...depot,18]]
  const protectedSites=[...spawn,...boxes,...exits,...danger,radio,...bridges]
  function clear(x,z,w,d,gap){
    if(!onLand(x,z)||onPath(x,z)||(!id&&Math.abs(x)<22&&Math.abs(z)<21))return false
    if(protectedSites.some(([a,b])=>touch(x,z,w,d,a,b,0,0,2.7)))return false
    return ![...huts,...annexes].some(([a,b,c,e])=>touch(x,z,w,d,a,b,c,e,gap))
  }
  const props=['truck','tank','container','tower','tent','fence']
  const sizes=[[4.6,2.18,2],[3.45,3.45,3.9],[5.8,2.45,2.57],[2.2,2.2,5],[4.6,3.5,2.3],[4.7,.22,1.08]]
  function prop(k,x,z){
    const [w,d,h]=sizes[k]
    if(id===5&&x>260&&z> -36&&z<9)return // Leave the narrow headland clear.
    for(const s of [-1,1])for(const t of [-1,1])if(!onLand(x+s*(w/2+1.6),z+t*(d/2+1.6)))return
    if(!clear(x,z,w,d,1.54)||walls.some(b=>touch(x,z,w,d,b.x,b.z,b.w,b.d,.7)))return
    features.push([x,z,w,d,props[k]]);rect(x,z,w,d,h,props[k])
    if(features.length%2)boxes.push([x,z+d/2+1])
  }
  if(!id){
    for(const [x,z] of [[-9,0],[15,-1],[24,18]]){rect(x,z,4.6,2.18,2,'truck');features.push([x,z,4.6,2.18,'truck'])}
    for(const [x,z] of [[-19,7],[7,7],[10,12],[-3,10]])rect(x,z,4.7,.22,1.08,'fence')
  }
  const patterns=[[0,2,2,3,5],[1,4,5,5,0],[2,2,0,2,1],[3,4,4,0,5],[1,1,3,0,5],[0,3,4,2,3]]
  for(let j=0;j<80;j++){
    const x=random()*330-47,z=random()*214-168,k=patterns[id][j%5]
    for(let i=0;i<(k===2?5:k===5?3:k===1?2:1);i++)prop(k,x+(k===5?5*i:0),z+(k===5?0:4.3*i))
  }
  for(let j=0;j<20;j++){
    const x=random()*350-57,z=random()*220-169,angle=random()*6.28
    for(let i=0;i<(id===3||id===5?16:7);i++){
      const a=x+Math.cos(angle)*1.7*i,b=z+Math.sin(angle)*1.7*i+Math.sin(i*.52)
      if(i%8!==5&&clear(a,b,2,2,2)){rect(a,b,2.1,2.1,1.65+random()*2.75,'cliff');features.push([a,b,2.1,2.1,'cliff'])}
    }
  }
  for(let j=0;j<2150;j++){
    const x=random()*354-57,z=random()*234-177
    if(Math.sin(x*.113)+Math.cos(z*.12-x*.067)<(id===2?.45:-.52)||!clear(x,z,1,1,2.15))continue
    if(walls.some(b=>touch(x,z,1,1,b.x,b.z,b.w,b.d,1)))continue
    rect(x,z,.87,.87,3.7,'tree')
  }
  // Hand-placed landmarks at assembly points, then smaller variations near remote compounds.
  function detail(type,x,z,w,d,h){
    if(!onLand(x,z)||protectedSites.some(([a,b])=>touch(x,z,w,d,a,b,0,0,1.35))||
      walls.some(b=>touch(x,z,w,d,b.x,b.z,b.w,b.d,.49)))return
    rect(x,z,w,d,h,type)
    if(type!=='tree')features.push([x,z,w,d,type])
  }
  {
    const landmarksByTrail=[
      [[-6,-5,'local'],[7,-5,'tent'],[-10,4,'truck'],[10,4,'tree']],
      [[-6,-4.6,'local'],[6.1,-4.28,'truck'],[-9,4.6,'tent'],[9.2,4.28,'tree']],
      [[-6.8,-5.3,'local'],[8.6,-5,'tower'],[-5,5,'fence'],[9.4,5.5,'container']],
      [[-6,-4.6,'local'],[7.24,-5.6,'tent'],[-9.4,3.72,'truck'],[11.2,6.7,'tree']],
      [[-6.2,-6.6,'tank'],[5.7,-4.7,'local'],[-8.9,3.3,'fence'],[9.4,5.5,'tower']],
      [[-5.5,-5.5,'truck'],[8.26,-6.2,'local'],[-8.9,3.3,'container'],[10.7,5.2,'tower']]
    ]
    for(const [a,b,t] of landmarksByTrail[id]){
      const size=t==='local'?[3.78,1.73,2.48]:t==='tree'?[1,1,3.6]:sizes[props.indexOf(t)]
      detail(t,sx+a,sz+b,...size)
    }
    for(const [a,b] of [[-11,-5],[-8,-7.17],[-3.5,-6.2],[4,-9],[5.6,-8.6],[10,-5],[11.45,-3],[12,1],[4,7.67],[-6,6.6],[-9,.6]])
      detail('tree',sx+a,sz+b,1,1,3.6)
    detail('truck',sx-2.8,sz+5.55,4.6,2.18,2)
    detail('fence',sx+5.6,sz+3.33,4.7,.22,1.08)
  }
  for(const [a,b,w,d] of huts)if(near({x:a,z:b},spawn[0])>23){
    detail('local',a+w*.44,b+d/2+4.15,3.78,1.73,2.48)
    if(w>=16)detail('local',a-w*.32,b-d/2-3.1,3.78,1.73,2.48)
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
  function blocked(x,z,r=.37){
    if((r>.1&&!onLand(x,z))||x< -60+r||x>300-r||z< -180+r||z>60-r)return true
    const bin=cells.get(key(x,z))
    return !!bin&&bin.some(b=>Math.abs(b.x-x)<b.w/2+r&&Math.abs(b.z-z)<b.d/2+r)
  }
  function surface(x,z){
    const b=cells.get(key(x,z))?.find(b=>Math.abs(b.x-x)<b.w/2+.03&&Math.abs(b.z-z)<b.d/2+.03)
    if(!b)return 'stone'
    if(['truck','tank','tower','container'].includes(b.type)||id===2&&b.type==='crate')return 'metal'
    if(b.type==='wall'||b.type==='rock'||b.type==='mill')return 'stone'
    return 'wood'
  }
  function visible(a,b){
    const dx=b.x-a.x,dz=b.z-a.z,n=Math.ceil(Math.hypot(dx,dz)/.25)
    for(let i=1;i<n;i++)if(blocked(a.x+dx*i/n,a.z+dz*i/n,.02))return false
    return true
  }
  function step(p,x,z,s){
    const m=s/Math.max(1,Math.hypot(x,z))
    if(!blocked(p.x+x*m,p.z))p.x+=x*m
    if(!blocked(p.x,p.z+z*m))p.z+=z*m
  }
  function locate(a,r=1.05,min=0){
    for(let d=min;d<=26;d+=.5)for(let k=0;k<24;k++){
      const x=a[0]+d*Math.cos(k*Math.PI/12),z=a[1]+d*Math.sin(k*Math.PI/12)
      if(!blocked(x,z,r)&&onLand(x,z)&&[0,1,2,3].every(i=>onLand(x+(i<2?i*2-1:0),z+(i>=2?i*2-5:0))))return [x,z,...a.slice(2)]
    }
    throw Error('找不到空地 '+a)
  }
  for(const a of [...guards,...boxes,...exits,radio])if(blocked(a[0],a[1],.58))a.splice(0,a.length,...locate(a))
  for(const b of areaBosses){
    const [x,z]=locate([b.x,b.z],.96);b.x=x;b.z=z
    danger[b.id%2][0]=x;danger[b.id%2][1]=z
  }
  // Faction patrols at outer compounds and a competing crew near the depot.
  for(const [i,[x,z]] of landmarks.entries())if(i>6&&i%2===0){
    const p=locate([x+6,z+10])
    guards.push([...p,i%4===0?1:0,(id+1+i%5)%6])
  }
  for(const [i,[x,z]] of danger.entries()){
    for(const sign of [-1,1]){
      guards.push(locate([x+sign*5.5,z-2,i===2?2:1]))
      boxes.push(locate([x+sign*2,z+1.6]))
    }
  }
  const sealed=boxes.length
  boxes.push(locate([depot[0],depot[1]-1.5]))
  const reach=(a,b,r=2.25)=>distance(a,b)<r&&visible(a,b)
  const risk=(x,z)=>danger.findIndex(a=>Math.hypot(x-a[0],z-a[1])<=a[3])
  return {...land,title,start,hint,exits,landmarks,huts,annexes,features,guards,boxes,walls,radio,spawn,danger,sealed,bosses:areaBosses,
    blocked,surface,visible,reach,step,risk}
}
