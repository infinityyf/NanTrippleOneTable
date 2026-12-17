import {premium,floorValue} from './maps.js'
import {catalog,walk} from './atlas.js'
// Original coastal-city board. All prices, printing, event copy and names are
// project data. The display and the authoritative worker share this module.
export const pad=n=>String(n).padStart(2,'0')
export const money=n=>'¥'+n.toLocaleString('zh-CN')
export function nameOf(v,s){
  if(s===0)return '银行'
  const person=v.players.find(p=>p.seat===s)
  if(!person)return '旁观者'
  const duplicate=person.name==='银行'||v.players.some(p=>p.name===person.name&&p.seat!==s)
  return person.name+(duplicate?'（'+s+'席）':'')
}
export const colorOf=(v,s)=>'c'+v.players.findIndex(p=>p.seat===s)
export const districts=[
  ['榕城','#da8774',100,50],['西堤','#65bfe1',140,70],
  ['云台','#f1b435',180,90],['文昌','#b487d6',220,110],
  ['青浦','#43b894',260,130],['海湾','#ed7579',300,150],
  ['星洲','#598be1',340,170],['市铁','#51696a',200,0],['公用事业','#8c9780',150,0]
]
const lot=(name,g,extra=0)=>({name,kind:'lot',g,price:districts[g][2]+extra})
const station=name=>({...lot(name,7),kind:'rail'})
const news={name:'城市快报',kind:'news'}
const fund={name:'社区基金',kind:'fund'}
const utility=(name,icon)=>({name,kind:'utility',icon,g:8,price:150})
const fee=(name,amount)=>({name,amount,kind:'tax'})
export const board=[
  lot('榕巷',0),lot('茶亭街',0,20),news,lot('柳堤',1),utility('电力局','power'),
  {name:'市政厅',kind:'start'},lot('望江街',1,20),station('江北站'),lot('云山路',2),lot('朝阳里',2,20),
  {name:'监狱',kind:'jail',caption:'探监'},lot('松园',2,40),fund,lot('书院路',3),lot('长乐巷',3,20),
  fee('市政税',100),lot('学府街',3,40),{name:'停车场',kind:'parking',caption:'免费'},
  station('西城站'),lot('荷塘',4),lot('清溪路',4,20),news,lot('金帆街',5),lot('滨海路',5,20),
  lot('日光湾',5,40),utility('自来水厂','water'),fee('物业税',80),{name:'前往监狱',kind:'arrest',caption:'直接入狱'},
  lot('星洲大道',6),fund,station('东岸站'),lot('环岛路',6,20),news,lot('明珠路',6,40)
]
export const START=board.findIndex(x=>x.kind==='start')
export const JAIL=board.findIndex(x=>x.kind==='jail')
export const settings={initial:1500,salary:200,houses:32,hotels:12,openBid:10,bail:50,throwRent:100}
export const throwItems={tomato:'西红柿',grenade:'手雷',poop:'便便'}
export function canThrow(s,seat){
  const bill=s.paidRent
  return !!bill&&s.phase==='end'&&s.turn===seat&&bill.from===seat&&bill.to!==seat&&
    bill.amount>=settings.throwRent&&canOperate(s,seat)&&canOperate(s,bill.to)
}
export const groups=districts.map((_,g)=>board.flatMap((b,i)=>b.g===g?[i]:[]))
export const railRents=[30,75,165]
function price(b){
  b.loan=b.price/2
  b.interest=Math.ceil(b.loan/10)
  b.redeem=b.loan+b.interest
  b.build=districts[b.g][3]
  if(b.kind==='lot')b.rents=[.10,.32,.78,1.65,2.55,3.65].map(x=>Math.round(b.price*x))
  return b
}
for(const b of board)if(b.price)price(b)
const destination=name=>board.findIndex(b=>b.name===name)
export const decks={news:'城市快报',fund:'社区基金'}
const trip=(title,name)=>({deck:'news',title,text:'前往'+name+'，途经市政厅领薪',to:destination(name)})
const salary=deck=>({deck,title:'市政厅签到',text:'回到市政厅，领取 '+money(settings.salary),to:START})
const pass=deck=>({deck,title:'出狱卡',text:'保留此卡，可使用或交易',pass:true})
const detention=deck=>({deck,title:'入狱通知',text:'直接入狱，不领薪资',jail:true})
const express=()=>({deck:'news',title:'市铁快线',text:'前往前方首站，若需付租则付双倍',nearest:'rail'})
const repairs=(deck,title,house,hotel)=>({deck,title,house,hotel,text:'每栋房屋付 '+money(house)+'，每座酒店付 '+money(hotel)})
const event=(effect,title,text)=>({deck:'news',effect,title,text})
const grant=(title,text,cash)=>({deck:'fund',title,text,cash})
export const roads=['北','东','南','西']
export const duration=3
// Card references and the local three-turn adaptation are listed in CARDS.md.
// Identical physical cards still have distinct IDs, including the two passes.
export const cards=[
  trip('滨海盛典','明珠路'),salary('news'),trip('海风音乐会','日光湾'),trip('踏青日','松园'),
  express(),express(),
  {deck:'news',title:'水电巡检',text:'前往前方首家水电单位，若需付租则另掷两骰，付点数的 10 倍',nearest:'utility'},
  pass('news'),{deck:'news',title:'道路改道',text:'后退三格，按落点结算',steps:-3},detention('news'),
  trip('始发站集合','江北站'),pass('news'),detention('news'),
  ...roads.map((name,road)=>({...event('seal',name+'区违规查封',name+'区全路段停租 '+duration+' 回合，含车站和水电'),road})),
  event('worker','机器工人','选一块自己的普通地，免费加盖一层'),
  event('remove','拆除卡','选对手的一处建筑，拆掉一层'),
  event('monster','怪兽卡','选对手的一处建筑，拆至空地，产权不变'),
  event('angel','天使卡','选择一条路段，所有符合条件的普通地免费加盖一层'),
  event('boom','涨价卡','选择一条路段，租金翻倍 '+duration+' 回合。遇查封则互相抵消'),
  event('slow','乌龟卡','选一名对手，接下来三次正常移动各走一格'),
  event('take','抢夺卡','选一名持卡的对手，拿走一张出狱卡'),
  grant('港湾分红','领取银行红利',50),repairs('fund','楼宇检修',25,100),
  grant('沿江超速','缴纳罚款',-15),
  {deck:'fund',title:'商会新会长',text:'向其余每位在局玩家支付 ¥50',each:-50},
  grant('建设债券到期','领取到期款',150),
  grant('银行补账','收到差额补款',200),grant('社区门诊','支付诊金',-50),
  grant('股票成交','领取卖股款',50),grant('假期储蓄','领取到期储蓄金',100),
  grant('年度退税','收到退税款',20),
  {deck:'fund',title:'生日派对',text:'其余每位在局玩家向你支付 ¥10',each:10},
  grant('保单到期','领取保险金',100),grant('住院账单','支付住院费',-100),
  grant('新学期开学','缴纳学费',-50),grant('街区顾问','领取咨询费',25),
  repairs('fund','街道翻修',40,115),grant('风采大赛亚军','领取奖金',10),
  grant('家族遗赠','继承现金',100),
  {deck:'fund',effect:'tax',title:'查税卡',text:'选择一名对手，收取其现金的 20%，向下取整'},
  grant('教育附加税','缴纳教育税',-150)
]
export const grid=[]
for(let i=1;i<=11;i++)grid.push([i,1])
for(let i=2;i<=8;i++)grid.push([11,i])
for(let i=10;i>=1;i--)grid.push([i,8])
for(let i=7;i>1;i--)grid.push([1,i])
// city.js projects row 8 to the top of the landscape overview. Corners belong to the horizontal edges.
export const roadOf=grid.map(([x,y])=>y===8?0:y===1?2:x===11?1:3)
export const roadLots=roads.map((_,side)=>board.flatMap((b,i)=>b.price&&roadOf[i]===side?[i]:[]))
export const maps=catalog({board,districts,groups,START,JAIL,cards,roadOf,roadLots,initial:settings.initial,salary:settings.salary,
  positions:grid.map(([x,z])=>[x-6,4.5-z])},(...args)=>price(lot(...args)))
export const mapOf=s=>maps[s.map??'city']
export const maxTiles=Math.max(...Object.values(maps).map(m=>m.board.length))
export function roadEvent(s,i){
  const {roadOf}=mapOf(s)
  const event=s.streets[roadOf[i]]
  return event&&event.until>=s.turns?event:null
}
export const roadLabel=(s,event)=>(event.kind==='seal'?'停租':'双租')+' · '+Math.min(duration,event.until-s.turns+1)+' 回合'
export const living=s=>s.players.filter(p=>!p.out)
export const player=(s,seat)=>s.players.find(p=>p.seat===seat)
export const limits=[20,40,60]
export const activeSeat=s=>s.chooser??s.winner??s.auction?.next??s.trade?.other??s.debt?.debtor??s.inherit?.seat??s.claim?.owner??s.turn
// Jail attempt zero is already in custody. Visiting the same tile is unrestricted.
export function canOperate(s,seat){
  const p=player(s,seat)
  return !!p&&!p.out&&p.jail===null
}
const managementWindow=(s,seat)=>['roll','end','purchase'].includes(s.phase)||s.phase==='debt'&&s.debt.debtor===seat
// Debt can make a different seat the active decision maker without passing the turn.
export const canOffer=(s,seat)=>s.turn===seat&&managementWindow(s,seat)&&canOperate(s,seat)&&
  s.players.some(p=>p.seat!==seat&&canOperate(s,p.seat))
export const passName=i=>'出狱卡 '+(cards.findIndex(c=>c.pass)===i?'Ⅰ':'Ⅱ')
export const titles=(s,seat)=>s.lands.flatMap((l,i)=>l.owner===seat?[i]:[])
export function utilityRate(s,i){
  const {board,groups}=mapOf(s)
  const owner=s.lands[i].owner
  if(s.specialRent===i)return 10
  return owner&&groups[board[i].g].every(j=>s.lands[j].owner===owner)?10:4
}
export function rent(s,i,points=0){
  const {board,groups}=mapOf(s)
  const l=s.lands[i],b=board[i]
  if(l.mortgaged||!canOperate(s,l.owner))return 0
  const group=groups[b.g]
  const n=group.filter(j=>s.lands[j].owner===l.owner).length
  const event=roadEvent(s,i)
  if(event?.kind==='seal')return 0
  const base=b.kind==='rail'?railRents[n-1]*(s.specialRent===i?2:1)
    :b.kind==='utility'?utilityRate(s,i)*points
    :l.level?b.rents[l.level]:b.rents[0]*(n===group.length?2:1)
  return Math.round(base*(b.kind==='lot'?premium(s,mapOf(s).roadOf[i]):1)*(event?.kind==='boom'?2:1))
}
export function stock(s){
  let {houses,hotels}=settings
  for(const l of s.lands){if(l.level===5)hotels--;else houses-=l.level}
  return {houses,hotels}
}
// A normal build spends a single landing. Only the named event effects may bypass that requirement.
export function buildingBlock(s,i,inventory=stock(s)){
  const {board}=mapOf(s)
  const l=s.lands[i]
  if(board[i].kind!=='lot'||!l.owner)return '仅可在自有普通地块建房'
  if(!canOperate(s,l.owner))return '业主在押，暂停建设'
  if(l.mortgaged)return '先赎回这块地再建设'
  if(l.level===5)return '已是酒店'
  if(l.level===4?!inventory.hotels:!inventory.houses)return l.level===4?'银行暂无酒店':'银行暂无房屋'
  return ''
}
export function buildReason(s,seat,i,inventory){
  const {board}=mapOf(s)
  const p=player(s,seat)
  if(!p||s.lands[i].owner!==seat)return '仅限业主建设'
  const blocked=buildingBlock(s,i,inventory)
  if(blocked)return blocked
  if(s.turn!==seat||s.phase!=='end'||s.buildAt!==i||p.at!==i||s.debt)return '下次自己停在这里，可加盖一层。无需集齐同色地块。'
  return p.cash<board[i].build?'建设还差 '+money(board[i].build-p.cash):''
}
export function controls(s,seat,i){
  const {board}=mapOf(s)
  const b=board[i],l=s.lands[i],p=player(s,seat)
  if(!p||p.out||l.owner!==seat||!managementWindow(s,seat))return {}
  const inventory=stock(s)
  return {
    build:!buildReason(s,seat,i,inventory),
    sell:l.level>0&&(l.level!==5||inventory.houses>=4),
    clearLot:l.level===5&&inventory.houses<4,
    mortgage:!l.mortgaged&&!l.level,
    redeem:!s.debt&&l.mortgaged&&p.cash>=b.redeem,
    trade:!l.level&&canOffer(s,seat)
  }
}
export const canBid=(s,seat)=>{
  const a=s.auction,p=player(s,seat)
  return !!(a&&p&&!p.out&&p.cash>=Math.max(settings.openBid,a.price+1)&&a.leader!==seat&&!a.passed.includes(seat))
}
export const transferable=(s,i)=>canOperate(s,s.lands[i].owner)&&!s.inherit?.lots.includes(i)&&!s.lands[i].level
export function assets(s,seat){
  const {board}=mapOf(s)
  const p=player(s,seat)
  if(p.out)return 0
  return p.cash+(p.floors??0)*floorValue+titles(s,seat).reduce((sum,i)=>{
    const b=board[i],l=s.lands[i]
    return sum+(l.mortgaged?b.loan:b.price)+l.level*b.build
  },0)
}
export const ranking=s=>living(s).map(p=>({seat:p.seat,total:assets(s,p.seat)})).sort((a,b)=>b.total-a.total)
export function liquid(s,seat){
  const {board}=mapOf(s)
  return player(s,seat).cash+titles(s,seat).reduce((n,i)=>{
    const l=s.lands[i],b=board[i]
    return n+(l.mortgaged?0:b.loan)+l.level*b.build/2
  },0)
}
export const path=(at,steps,s={})=>walk(mapOf(s),at,steps)
export function describeCard(c){
  return c.text+(c.cash?' '+(c.cash>0?'+':'−')+money(Math.abs(c.cash)):'')
}
