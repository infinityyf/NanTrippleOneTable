import {crews,leaders} from './crews.js'
// Item IDs are permanent save keys. Quantities are individual instances, never arbitrary objects.
export const items=[
  ['随身手枪','武器',0,1,'基础装备。未配备其他武器的栏位会自动补上，不能出售。'],
  ['轻型冲锋枪','武器',95,2,'地堡配发的轻型连发武器，满装 20 发。'],
  ['猎用霰弹枪','武器',190,3,'旧猎场的常见装备，满装 6 发。每次发出 3 枚弹丸。'],
  ['精确步枪','武器',285,3,'单发伤害高，射击间隔长，满装 5 发。'],
  ['防护背心','防护',90,2,'穿戴后生命上限增加 35 点。'],
  ['远行背包','背具',130,1,'背包扩为 16 格，负重上限提升至 26 kg。'],
  ['急救包','补给',22,1,'按 Q 恢复 38 点生命。'],
  ['备用弹药盒','补给',24,1,'按 E 补充 30 发通用弹药。'],
  ['运动凝胶','补给',18,1,'按 3 恢复 45 点体力。'],
  ['漆木工具盒','杂物',28,2,'修船匠用来收纳小工具的旧木盒。'],
  ['信号灯泡','零件',48,1,'从港口信号灯上拆下的旧灯泡。'],
  ['黄铜齿轮','零件',36,2,'机修厂库存的传动齿轮。'],
  ['古董座钟','珍品',148,2,'木壳已经褪色，指针仍能走动。'],
  ['水位传感器','珍品',212,3,'旧泵站备用的水位测量装置。'],
  ['潮汐手记','档案',68,1,'记载着远岸的风向与潮位。'],
  ['旧金腕表','珍品',360,2,'表背刻有北部钟表行的印记。'],
  ['贝壳纽扣','杂物',12,1,'用真贝壳打磨的小纽扣。'],
  null,
  ...['帆布卷','海螺壳','防潮油','织网梭','蜂蜡块','柚花精油','黄冰糖','果树种子','陶瓷轴承','货运提单','铜线束','铆钉盒','冷杉枝','冰晶标本','羊绒布','暖手炉','培养瓶','滤水膜','玻璃滤芯','水样试管','稳压器','矿砂样本','风速计','数据硬盘'].map((name,i)=>[name,i%4===3?'珍品':'材料',26+Math.floor(i/4)*6+i%4*15,1+i%2,crews[Math.floor(i/4)].name+'的当地物资。可交付对应委托或出售。'])
]
export const skins=['绿头鸭','白鸭','麻鸭','灰鸭']
export const colors=['#44c2a2','#f0dfba','#f98c51','#81b8eb']
export const powers=[
  {max:9,delay:290,hit:23,spread:[0],tint:'#7efadd'},
  {max:20,delay:130,hit:15,spread:[0],tint:'#ffbb51'},
  {max:6,delay:550,hit:24,spread:[-.22,0,.22],tint:'#fb8d99'},
  {max:5,delay:700,hit:72,spread:[0],tint:'#8ed3ff'},
]
export const slot='marsh-kit'
export const emptyKit=skin=>({skin,badge:0,helmet:0,visor:0,headset:0,second:0,tool:0,vest:false,pack:false,bag:[]})
export const fresh=()=>({schemaVersion:2,camp:0,survey:[],jobs:[],coins:135,xp:0,runs:0,wins:0,kit:{...emptyKit(0),tool:1,bag:[6,7,8]},store:[2,4,5,6,6,7,10,11,14,126,127,128],reserved:'',settled:''})
export const weight=bag=>bag.reduce((w,i)=>w+items[i][3],0)
export const room=k=>k.pack?16:10
export const limit=k=>k.pack?26:15
export const fits=(k,id)=>k.bag.length<room(k)&&weight(k.bag)+items[id][3]<=limit(k)
export const gear=k=>[k.tool,k.second,k.helmet,k.visor,k.headset,k.badge,k.vest?4:0,k.pack?5:0].filter(Boolean)
export const validId=id=>Number.isInteger(id)&&id>0&&id<items.length&&!!items[id]
export const validKit=k=>k&&Number.isInteger(k.skin)&&k.skin>=0&&k.skin<4&&Number.isInteger(k.tool)&&k.tool>=0&&(k.tool<=3||k.tool>=42&&k.tool<=47)&&Number.isInteger(k.badge)&&(k.badge===0||k.badge>=48&&k.badge<=53)&&
  [0,126,129].includes(k.helmet)&&[0,127].includes(k.visor)&&[0,128].includes(k.headset)&&Number.isInteger(k.second)&&(k.second>=0&&k.second<=3||k.second>=42&&k.second<=47)&&typeof k.pack==='boolean'&&typeof k.vest==='boolean'&&Array.isArray(k.bag)&&k.bag.length<=room(k)&&k.bag.every(validId)&&weight(k.bag)<=limit(k)
export function readKit(v){
  if(v===null)return fresh()
  if(!Number.isInteger(v?.camp)||v.camp<0||v.camp>3||!Array.isArray(v?.survey)||v.survey.length>6||!v.survey.every(i=>Number.isInteger(i)&&i>=0&&i<6)||!Array.isArray(v?.jobs)||v.jobs.length>contracts.length||!v.jobs.every(i=>Number.isInteger(i)&&i>=0&&i<contracts.length)||v?.schemaVersion!==2||!validKit(v.kit)||!Array.isArray(v.store)||v.store.length>capacity(v)||!v.store.every(validId)||
    !['xp','coins','runs','wins'].every(f=>Number.isSafeInteger(v[f])&&v[f]>=0&&v[f]<=1e9)||
    !['reserved','settled'].every(f=>typeof v[f]==='string'&&v[f].length<160))throw Error('存档版本或数据异常，已停止写入')
  return structuredClone(v)
}
export function equip(v,idx,secondary=false){
  const id=v.store[idx], k=v.kit
  if(!validId(id))return
  if(id>=126&&id<=129){
    const key=['helmet','visor','headset','helmet'][id-126]
    if(k[key])v.store.push(k[key])
    k[key]=id
  }else if(secondary&&powers[id]){if(k.second)v.store.push(k.second);k.second=id}
  else if(id>=48&&id<=53){if(k.badge)v.store.push(k.badge);k.badge=id}
  else if(id<=3||id>=42&&id<=47){if(k.tool)v.store.push(k.tool);k.tool=id}
  else if(id===4&&!k.vest)k.vest=true
  else if(id===5&&!k.pack)k.pack=true
  else if(fits(k,id))k.bag.push(id)
  else throw Error('背包格数或负重已满')
  v.store.splice(idx,1)
}
export function stash(v,index){
  const k=v.kit
  if(v.store.length>=capacity(v))throw Error('仓库已满，请先出售物品')
  if(typeof index==='number'){if(k.bag[index])v.store.push(...k.bag.splice(index,1));return}
  if(index==='pack'&&(k.bag.length>10||weight(k.bag)>15))throw Error('请先清理背包')
  if(['second','helmet','visor','headset'].includes(index)&&k[index]){v.store.push(k[index]);k[index]=0}
  if(index==='badge'&&k.badge){v.store.push(k.badge);k.badge=0}
  if(index==='tool'&&k.tool){v.store.push(k.tool);k.tool=0}
  if(index==='pack'&&k.pack){v.store.push(5);k.pack=false}
  if(index==='vest'&&k.vest){v.store.push(4);k.vest=false}
}
export function reserve(v,id){
  const n=readKit(v)
  n.kit=emptyKit(v.kit.skin)
  n.reserved=id
  return n
}
export function settle(v,id,p,online=[]){
  if(v.settled===id)return v
  if(v.reserved!==id||!['out','lost'].includes(p.mode))throw Error('未找到本局预留，停止结算')
  const n=readKit(v)
  n.runs++;n.xp+=p.kills*15
  if(p.mode==='out'){
    n.survey=[...new Set([...n.survey,...online])];n.wins++;n.xp+=50+p.kit.bag.length*5
    n.kit=structuredClone(p.kit)
    n.coins+=deliveryPay(Math.min(p.found||0,p.kit.bag.length))
  }
  n.settled=id;n.reserved=''
  return readKit(n)
}
export const ranks=['普通','优良','稀有','史诗','珍藏','顶级']
export const hues=['#a3b7b0','#77ce8c','#74b9f6','#cda0ff','#ffbd59','#ff7d71']
const extras=[
  ['双发卡宾枪','每次同时发出 2 枚弹丸。',13,184,24,[-.06,.06],'#74d6ff'],
  ['速射冲锋枪','连发速度快，单发伤害较低。',24,93,14,[0],'#ff765a'],
  ['宽口霰弹枪','每次发出 5 枚弹丸，散布范围较大。',7,516,19,[-.32,-.16,0,.16,.32],'#b3ffcc'],
  ['重型步枪','单发伤害最高，射击间隔较长。',6,596,92,[0],'#dba4ff'],
  ['双发步枪','每次同时发出 2 枚弹丸，弹道集中。',16,167,20,[-.03,.03],'#f7ee73'],
  ['连发霰弹枪','每次发出 4 枚弹丸，射击间隔较短。',12,327,24,[-.22,-.07,.07,.22],'#ffaac5']
]
for(const [i,[name,info,max,delay,hit,spread,tint]] of extras.entries()){
  items.push([name,'武器',240+i*66,2+i%3,info+'满装 '+max+' 发。'])
  powers[42+i]={max,delay,hit,spread,tint}
}
for(const [i,name] of ['防撞护膝','轻便跑鞋','急救手册','登山靴','快装腕带','防护衬垫'].entries()){
  items.push([name,'配饰',95+i*54,1,['生命上限 +15','冲刺时每秒少消耗 10 点体力。','急救包额外恢复 20 点生命。','闪避冷却从 1.1 秒缩短至 0.69 秒。','装填速度提高 55%。','生命上限 +30'][i]])
}
const finds=[
  '亚麻线团 轮渡船票 码头工牌 货签绑绳 胶卷 黄铜口哨 渔网浮标 港区海图 木制舵轮 八音盒 贝雕短笛 海关旧印',
  '薄荷叶 野莓干 瓶装蜂蜜 陶土罐 医用纱布 陈年茶砖 柚木板 黄铜水壶 植物图谱 琉璃花瓶 蜂王浆 古董茶具',
  '橡胶垫 货物绑带 石墨块 防油纸 金属搭扣 齿轮组 铁氧体芯 电子手表 胶片相机 纯银车票 镀金仪表 纯金怀表',
  '松果 冻蓝莓 粗棉线 皮革卷 岩盐块 铜铃铛 滑雪镜 雪绒花 白玉杯 水晶鹿摆件 观鸟镜 银怀表',
  '染色试剂 软木瓶塞 实验滤纸 采样记录板 导光片 苔藓样本 电路主板 水样采集器 显微镜 密封汞瓶 蓝琥珀 水质分析仪',
  '煤灰样本 玄武岩 黑曜石砂 扎线带 云母片 蓄电池 继电器 旧指南针 紫晶簇 铜制星仪 气压计 加密硬盘'
]
for(const [i,row] of finds.entries())for(const [j,name] of row.split(' ').entries()){
  items.push([name,['杂物','材料','零件','珍品'][Math.floor(j/3)],Math.round((12+i*2)*1.24**j*(j===11?1.46:1)),1+j%3,j<3?'当地物资。可交付对应委托或出售。':j<8?'当地物资。留意商店的加价收购清单。':'当地藏品。撤出后可在仓库出售。'])
}
items.push(['旧钢盔','防护',105,2,'生命上限 +12。'],['防尘镜','防护',54,1,'跑步时体力消耗降低 15%。'],['监听耳机','防护',85,1,'附近动静的提示范围从 6 米扩大到 10 米。'],['复合头盔','防护',262,2,'生命上限 +24。'])
for(const b of leaders)items.push([b.trophy,'首领信物',145+35*b.crew+b.id%2*50,1,b.name+' · '+b.site+'。撤出后上交，永久解锁对应换购。'])
for(const c of crews)items.push([c.token,'势力凭证',36+8*c.id,1,c.name+'成员携带。用于地堡换购。'])
export const pace=k=>1-.22*Math.max(0,(weight(k.bag)/limit(k)-.5)*2)
export function rarity(i){
  if(i>=142)return 2
  if(i>=130)return 4+i%2
  if(i>=126)return [1,1,2,3][i-126]
  if(i>=54)return [0,0,0,1,1,1,2,2,3,3,4,5][(i-54)%12]
  if(i>=42)return 2+Math.floor((i-42)%6/2)
  if(i>=18)return Math.min(4,Math.floor((i-18)/8)+(i-18)%4%3)
  return [0,1,2,3,1,2,1,1,0,0,1,1,3,4,2,4,0,0][i]
}
export function rollFind(zone,random){
  const r=random()
  if(r<.018+zone*.004)return 42+Math.floor(random()*(zone+1))
  if(r>=.078&&r<.114)return 126+Math.floor(random()*4)
  if(r<.078)return 48+Math.floor(random()*6)
  const j=Math.min(11,Math.floor((-Math.log(Math.max(.00001,random()))*2.4)+random()*3+zone*.29))
  return 54+zone*12+j
}
export const market=[6,7,8,126,127,128,129,1,2,3,4,5,48,49,50,51,52,53,42,43]
export const recipes=[
  [6,54,70],[7,10,11],[4,9,11],[5,9,14],[48,16,18],[42,10,12],[43,22,11],[44,26,10],[45,30,12],[46,34,13],[47,38,15]
]
export const capacity=v=>48+16*v.camp
// Shop quotes include the buy/sell spread. Supplies have the smallest spread.
export const price=(v,id)=>Math.round(items[id][2]*((items[id][1]==='补给'?1.36:1.74)-v.camp*.07))
export const upgrades=[690,2080,4860]
export const deliveryPay=count=>Math.min(30,Math.max(0,count)*6)
export const resale=ids=>ids.reduce((sum,i)=>sum+items[i][2],0)
export const atRisk=k=>resale([...gear(k),...k.bag])
export const craftFee=i=>{
  const [id,a,b]=recipes[i]
  return Math.max(0,items[id][2]-resale([a,b])+Math.ceil(items[id][2]*.075))
}
// A keepsake unlocks a permanent contract. Repeat visits still need a local token
// and a cash payment. The total cost is above resale, below buying new.
export const exchangeFee=b=>Math.max(0,Math.ceil(items[b.trade][2]*1.09)-items[142+b.crew][2])
export const canCraft=(v,i)=>i<=4+v.camp*2
// Rotating local buy orders. Only non-purchasable finds qualify.
export const orders=v=>Array.from({length:3},(_,j)=>{
  const turn=Math.floor(v.wins/2)
  return 54+((turn+2*j)%6)*12+(turn*5+j*2)%7
})
export const bid=(v,i)=>orders(v).includes(i)?Math.ceil(items[i][2]*1.85):items[i][2]
export const contracts=Array.from({length:6},(_,i)=>[null,18+4*i,19+4*i,20+4*i,21+4*i,54+12*i,55+12*i,56+12*i].map((item,j)=>({key:i*8+j,zone:i,item,reward:80+i*40+j*20}))).flat()
for(const b of leaders)contracts.push({key:48+b.id,zone:b.crew,item:130+b.id,reward:Math.round(items[130+b.id][2]*1.35)})
export function transact(v,op,id){
  const n=readKit(v)
  const earn=(x)=>{n.coins+=x;n.xp+=15}
  const spend=x=>{if(n.coins<x)throw Error('现金不足');n.coins-=x}
  const use=i=>{const idx=n.store.indexOf(i);if(idx<0)throw Error('仓库缺少'+items[i][0]);n.store.splice(idx,1)}
  switch(op){
    case 'buy':if(!market.includes(id))throw Error('商品已下架');spend(price(n,id));n.store.push(id);break
    case 'sell':if(!n.store[id])throw Error('物品已变化');n.coins+=bid(n,n.store[id]);n.store.splice(id,1);break
    case 'craft':{
      const [output,a,b]=recipes[id]
      if(!canCraft(n,id))throw Error('请先升级工坊')
      spend(craftFee(id));use(a);use(b);n.store.push(output);n.xp+=12;break
    }
    case 'expand':if(n.camp>=3)throw Error('营地已满级');spend(upgrades[n.camp]);n.camp++;break
    case 'trade':{
      const b=leaders[id]
      if(!b||!n.jobs.includes(48+id))throw Error('请先交付首领信物')
      use(142+b.crew);spend(exchangeFee(b));n.store.push(b.trade);break
    }
    case 'job':{
      const c=contracts[id]
      if(!c||n.jobs.includes(id))throw Error('委托已完成')
      if(c.item)use(c.item)
      else if(!n.survey.includes(c.zone))throw Error('请先接通电台并安全撤离')
      earn(c.reward);n.jobs.push(id);break
    }
    default:throw Error('无效交易')
  }
  if(n.store.length>capacity(n))throw Error('请先整理仓库')
  return n
}
