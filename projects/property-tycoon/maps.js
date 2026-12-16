// Coordinates describe bends in the main walking route. Junctions add directed
// edges. All route choices are recomputed by the worker from the current turn.
export const cityInfo={
  id:'city',name:'海湾新城',color:'#148bcb',tag:'经典经营',symbol:'城',
  intro:'从市政厅出发，穿过七个彩色街区。买地、竞拍，回到自己的街区加盖酒店。',
  guide:'双骰环游，经过市政厅领薪。集齐同色可让空地租金翻倍，车站随持有数量涨租。'
}
export const themes=[
  {
    id:'farm',name:'风麦田庄',color:'#509334',tag:'四季收成',symbol:'麦',
    intro:'走田埂抄近道，或绕行麦场。囤好麦穗，等丰收季再卖。',
    guide:'春夏秋冬每轮换季，每篮麦穗依次值 ¥18、¥28、¥48、¥12。开局两篮，购地得一篮，领薪得两篮，落在麦场再得三篮，最多存八篮。回合结束前可按时价全部卖出，未售麦穗不计资产。',
    bends:[[0,3],[4,3],[4,1],[5,1],[5,-1],[4,-1],[4,-3],[-4,-3],[-4,-1],[-5,-1],[-5,1],[-4,1],[-4,3]],
    features:{3:'田埂',9:'麦场',18:'田埂',25:'麦场'},fork:'田埂',exits:[4, 20],cost:0,
    names:'麦香巷 田埂里 青禾路 杏子林 花田街 水磨坊 豌豆坡 向阳田 蜂蜜园 丰年路 南瓜地 风车岭 牧歌里 谷仓街 苹果园 牛铃湾 雨燕村 松果坡 谷穗原 桂花村',
    stops:'稻田站 山泉站 牧场站'
  },
  {
    id:'tech',name:'量子环城',color:'#634ada',tag:'相位跃迁',symbol:'光',
    intro:'三道传送门每轮换向。看好出口，抢先买下本轮通电的街区。',
    guide:'经过光门可花 ¥25 跳到出口再走剩余步数，奇数轮顺接、偶数轮逆接。供电区每轮按北、东、南、西轮换，区内普通地租金增加 50%，与涨价卡相乘。落在充电舱获得 ¥65。',
    bends:[[0,4],[4,4],[4,2],[6,2],[6,-2],[4,-2],[4,-4],[-4,-4],[-4,-2],[-6,-2],[-6,2],[-4,2],[-4,4]],
    features:{4:'光门',12:'充电舱',16:'光门',26:'充电舱',30:'光门',36:'充电舱'},fork:'光门',exits:[5, 18, 32],cost:25,
    names:'蓝晶里 云芯街 零点路 流光坊 磁悬谷 纳米园 光纤巷 芯片港 极光塔 电弧街 跃迁楼 智造厂 星图路 脉冲塔 量子井 光速港 数据岛 核心街 晨星港 穹顶路 星云湾 回声台 光谱城 浮空港',
    stops:'脉冲站 光轨站 星门站'
  },
  {
    id:'snow',name:'霜松雪谷',color:'#277ab7',tag:'冰道列车',symbol:'雪',
    intro:'踩上冰面会滑向下一个街口。雪谷专列可以把你带到对面山脚。',
    guide:'落冰后惯性前滑两格，照常领薪并结算终点。经过雪列站可花 ¥30 换乘半圈，保留剩余步数。温泉会馆补贴 ¥80。',
    bends:[[0,4],[3,4],[3,3],[5,3],[5,-3],[3,-3],[3,-4],[-3,-4],[-3,-3],[-5,-3],[-5,3],[-3,3],[-3,4]],
    features:{3:'冰面',6:'雪列站',13:'冰面',18:'温泉',21:'冰面',24:'雪列站',30:'冰面',34:'冰面'},fork:'雪列站',exits:[7, 25],cost:30,
    names:'雪橇街 白桦林 暖炉巷 霜花里 银松街 雪兔坡 雾凇湾 冬青路 冰灯市 观星台 云杉道 雪岭村 晴雪峰 冰瀑巷 雪线街 蓝湖畔 北极光 霜月台 雪原里 冬日村',
    stops:'白熊站 雪山站 北境站'
  },
  {
    id:'island',name:'珊瑚群岛',color:'#008f83',tag:'合建灯塔',symbol:'塔',
    intro:'搭渡船去邻岛，收集珊瑚石。全桌合建一座灯塔，封顶立即比资产。',
    guide:'每人开局一石，购地得一石，领薪得两石，落在礁滩得三石，最多八石。回合结束前可用三石和 ¥40 建一层，每回合一次，每层计入个人资产 ¥140。灯塔达到人数 × 2 + 2 层立即比总资产。破产者的楼层留在灯塔，未用石料不计分。',
    bends:[[0,2],[2,2],[2,4],[5,4],[5,-4],[2,-4],[2,-2],[-2,-2],[-2,-4],[-5,-4],[-5,4],[-2,4],[-2,2]],
    features:{3:'渡口',8:'礁滩',15:'渡口',20:'礁滩',25:'渡口',30:'礁滩',37:'渡口',41:'礁滩'},fork:'渡口',exits:[5, 17, 27, 39],cost:20,
    names:'椰子滩 海盐村 细沙湾 珍珠巷 海星岛 银帆港 玻璃海 浅水湾 海豚湾 青螺礁 白浪桥 鲸尾滩 月牙岛 棕榈路 蔚蓝街 深潜港 观潮台 晴海湾 夕照崖 金砂岛 星沙屿 潮汐滩 南星岛 贝壳港',
    stops:'海风站 碧波站 日落站'
  },
  {
    id:'dunes',name:'琥珀沙海',color:'#bf6027',tag:'风暴漂移',symbol:'沙',
    intro:'风向每轮反转。看准沙旋的落点，穿越绿洲，提防越走越高的租金。',
    guide:'奇数轮顺风、偶数轮逆风。落在沙旋会随风前进或后退三格，顺风过市政厅领薪。落在绿洲得 ¥90。普通地租金每四轮上涨 20%，最多涨至两倍，涨价卡另计。',
    bends:[[0,3],[5,3],[5,0],[4,0],[4,-3],[-4,-3],[-4,-1],[-6,-1],[-6,2],[-3,2],[-3,3]],
    features:{2:'沙旋',7:'绿洲',10:'沙旋',16:'沙旋',21:'绿洲',24:'沙旋',30:'沙旋'},
    names:'驼铃巷 瓦罐街 胡杨林 陶土坊 黄玉市 水井里 风沙渡 织毯坊 香料街 金砂路 绸缎市 砂岩城 仙掌园 彩陶街 琥珀滩 月牙泉 落日堡 星斑丘 沙丘街',
    stops:'驼队站 旅人站 暮光站'
  },
  {
    id:'lantern',name:'花灯山城',color:'#bc3974',tag:'昼夜索道',symbol:'灯',
    intro:'白天搭索道过山，入夜沿街亮灯，夜市迎来双倍客流。',
    guide:'每两轮切换昼夜。白天索道 ¥15，夜间停运。夜晚所有东区和西区的普通地双租，落在灯市再领 ¥100。白天灯市只收 ¥30 摊位费。',
    bends:[[0,4],[4,4],[4,1],[6,1],[6,-3],[2,-3],[2,-4],[-4,-4],[-4,-2],[-5,-2],[-5,2],[-3,2],[-3,4]],
    features:{4:'索道',8:'灯市',14:'索道',18:'灯市',23:'索道',28:'灯市',33:'索道',36:'灯市'},fork:'索道',exits:[6, 17, 25, 37],cost:15,
    names:'榆树街 桂雨巷 长阶路 山岚里 玉兰坡 雨花台 星桥街 望山路 纸伞巷 木樨园 浮灯渡 茶楼街 绣坊里 听雨轩 云梯巷 花溪路 枇杷山 飞檐街 暮云顶 竹海街 红墙巷 望月楼',
    stops:'山脚站 花桥站 云端站'
  },
  {
    id:'park',name:'彩糖乐园',color:'#da4365',tag:'极速抢地',symbol:'糖',
    intro:'小环线、高租金，停在空地抢先买下。首位玩家破产就揭晓赢家。',
    guide:'开局 ¥1,000，经过市政厅领 ¥120。普通地租金翻倍。停在待售地且现金足够时自动购买，钱不够仍可拍卖。糖果铺送 ¥60，巡游格发起下一块空地的竞拍。首位玩家破产即结算，剩余玩家按总资产排名。快局最多 12 轮，限期模式可选更长轮数。',
    initial:1000,salary:120,
    bends:[[0,3],[3,3],[3,2],[4,2],[4,-2],[3,-2],[3,-3],[-3,-3],[-3,-2],[-4,-2],[-4,2],[-3,2],[-3,3]],
    features:{4:'巡游',10:'糖果铺',17:'巡游',23:'糖果铺'},
    names:'饼干屋 棉花巷 糖豆街 转转杯 曲奇屋 甜筒街 云朵梯 汽水巷 奶油街 彩虹桥 飞椅园 星糖街 果冻里 奶茶湾',
    stops:'气球站 木马站 飞车站'
  },
  {
    id:'metro',name:'金轨都会',color:'#3458b9',tag:'车票竞拍',symbol:'轨',
    intro:'长线投资，快车抢地。用定程票精确停在自己的地块，或直达拍卖会。',
    guide:'开局 ¥2,000 并持一张定程票。经过市政厅补一张，落在票亭也得一张，最多两张。正常掷骰前可用票直接走 1 至 6 格，无双骰奖励，乌龟和在押时不可用。拍卖会将前方首块待售地产公开竞价。',
    initial:2000,
    bends:[[0,4],[7,4],[7,-4],[-7,-4],[-7,4]],
    features:{3:'票亭',9:'拍卖会',14:'票亭',20:'拍卖会',26:'票亭',31:'拍卖会',37:'票亭',41:'拍卖会'},
    names:'铜钟街 货运路 晨报街 文印里 博览路 新桥巷 彩窗街 金表行 中央街 北广场 广播塔 艺术区 科技园 凤鸣路 翠园街 长廊里 大剧院 繁星街 白金路 商会巷 天际线 云端城 金融港 珠光街 长安里',
    stops:'中央站 远洋站 西环站'
  }
]

export function trace(bends){
  const positions=[]
  bends.forEach(([x,z],i)=>{
    const [u,v]=bends[(i+1)%bends.length]
    if(x!==u&&z!==v)throw Error('非直角转弯')
    const n=Math.abs(u-x)+Math.abs(v-z)
    for(let k=0;k<n;k++)positions.push([x+Math.sign(u-x)*k,z+Math.sign(v-z)*k])
  })
  return positions
}

export const night=s=>s.map==='lantern'&&(s.round-1)%4>=2
export const harvest=s=>[18,28,48,12][(s.round-1)%4]
export const floors=s=>s.players.reduce((v,p)=>v+(p.floors??0),0)
export const goal=s=>s.players.length*2+2
export const floorValue=140
export const supply=s=>({farm:'篮麦穗',island:'块石料',metro:'张定程票'})[s.map]
export function mayUse(s,p){
  if(!p||p.seat!==s.turn||p.out||p.jail!==null||!p.cargo)return false
  if(s.map==='metro')return s.phase==='roll'&&!p.slow
  if(s.phase!=='end')return false
  return s.map==='farm'||(s.map==='island'&&p.cargo>=3&&p.cash>=40&&p.builtOn!==s.turns)
}
export function premium(s,r){
  switch(s.map){
    case 'park':return 2
    case 'tech':return r===(s.round-1)%4?1.5:1
    case 'dunes':return 1+Math.min(5,Math.floor((s.round-1)/4))*.2
    case 'lantern':return night(s)&&r%2===1?2:1
    default:return 1
  }
}
export function forecast(s){
  switch(s.map){
    case 'farm':return '春夏秋冬'[(s.round-1)%4]+'季 · ¥'+harvest(s)+'/篮'
    case 'tech':return '北东南西'[(s.round-1)%4]+'区通电 ×1.5 · '+(s.round%2?'顺接':'逆接')
    case 'snow':return '冰面 +2 · 列车 ¥30'
    case 'island':return '灯塔 '+floors(s)+' / '+goal(s)+' 层'
    case 'dunes':return (s.round%2?'顺风 +3':'逆风 −3')+' · 地租 ×'+premium(s).toFixed(1)
    case 'lantern':return night(s)?'夜市 · 东西双租':'白昼 · 索道开放'
    case 'park':return '双租 · 首次破产结算'
    case 'metro':return '定程票 · 自选 1–6 格'
    default:return ''
  }
}
export function crossing(map,s,at){
  const {gates,exits,cost,fork}=map
  if(!fork||night(s))return null
  const i=gates.indexOf(at)
  if(i<0)return null
  const delta=s.map==='tech'?(s.round%2?1:-1):s.map==='lantern'?2:1
  const to=exits[(i+delta+gates.length)%gates.length]
  return {name:fork,cost,to}
}
export function drift(s,b){
  if(b.name==='冰面')return 2
  if(b.name==='沙旋')return s.round%2?3:-3
  return 0
}
export function stopInfo(s,b){
  switch(b.name){
    case '温泉':return {cash:80}
    case '充电舱':return {cash:65}
    case '糖果铺':return {cash:60}
    case '灯市':return {cash:night(s)?100:-30}
    case '绿洲':return {cash:90}
    case '麦场':case '礁滩':return {cargo:3}
    case '票亭':return {cargo:1}
    case '巡游':case '拍卖会':return {auction:true}
    default:return {}
  }
}

export const wealthRace=s=>!s.limit&&['farm','tech','snow','dunes','lantern','metro'].includes(s.map)
export function winRule(s){
  const early=s.map==='island'?'灯塔封顶比资产':s.map==='park'?'首人破产比资产':''
  if(s.limit)return (early?early+' · ':'')+s.limit+' 轮比资产'
  if(s.map==='park')return '12 轮快局 · 首人破产比资产'
  return early||(wealthRace(s)?'轮末有人达 ¥5,000，资产最高者胜':'经典破产制')
}
