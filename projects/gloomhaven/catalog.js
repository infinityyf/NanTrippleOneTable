import initiatives from './data/initiative.json' with {type:'json'}
import {conditions,elements} from './cards.js'
import classes from './data/classes.json' with {type:'json'}
import items from './data/items.json' with {type:'json'}
import scenarios from './data/scenarios.json' with {type:'json'}
export {classes,scenarios}
export const roles=['近战 · 护卫','治疗 · 机关','远程 · 元素','突袭 · 拾取','地形 · 群攻','控制 · 增幅']
export const shop=[
 ['疾行靴','移动时，移动值 +2。'],['飞翼鞋','移动时，获得跳跃。'],['兽皮甲','接下来两次攻击伤害各获护盾 1。牌库加入两张 −1。'],
 ['皮甲','被攻击时让攻击者获得劣势。'],['隐形斗篷','自己回合获得隐身。'],['鹰眼护目镜','本次攻击行动具有优势。'],['铁盔','被攻击时将标准暴击视为 +0。'],
 ['熨斗盾','受到攻击伤害时本次护盾 +1。'],['穿透弓','本次远程攻击行动无视护盾。'],['战锤','本次近战攻击行动附加眩晕。'],['毒匕首','单次近战攻击附加中毒。'],
 ['小型治疗药水','自己回合治疗自身 3。'],['小型耐力药水','回收至多两张弃牌。'],['小型力量药水','本次攻击行动攻击 +1。']
].map(([name,desc],i)=>({name,desc,...items[i]}))
export const slots={Legs:'足部',Body:'躯干',Head:'头部','One Hand':'单手','Two Hands':'双手','Small Item':'小物品'}
export const goals=[
 ['好战者','每轮开始时，地图上都有怪物。',2],['不屈','生命从未低于上限的一半，向上取整。'],['势不可挡','击杀怪物时至少溢出 4 点伤害。'],['处决者','用一次攻击击杀满血怪物。'],
 ['探索者','自己回合开门揭示房间。'],['迅速恢复','剧本结束时生命全满。'],['囤积者','至少拾取 5 枚钱币。'],['猎手','击杀至少一名精英。'],
 ['一贫如洗','未拾取钱币或宝箱。',2],['慵懒','剧本中获得不超过 7 点经验。',2],['苦行者','剧本结束时生命不超过 2。'],['排险者','自己或召唤物回合触发或解除陷阱。'],
 ['首杀','率先击杀怪物。'],['和平主义者','击杀至多 3 名怪物。'],['掠夺者','拾取宝箱。'],['行家','装备使用次数至少为自身等级加 2。'],
 ['保护者','其他角色均未力竭。'],['纯粹主义者','未使用物品。',2],['杀戮者','击杀至少 5 名怪物。'],['匆忙','只进行短休。'],
 ['掉队者','只进行长休。'],['精简','结束时手牌与弃牌合计至少 5 张。'],['劳模','剧本中至少获得 13 点经验。'],['狂热者','结束时手牌与弃牌合计至多 3 张。']
].map(([name,text,marks=1])=>({name,text,marks}))
export const quests=[
 '完成三处墓穴剧本，解锁并完成第 52 关后续。','拥有躯干、头部、足部各两件，手部三件，小物品四件。','拥有 200 金币。','击杀八名森林小妖，解锁并完成第 59 关后续。','见证队友力竭十五次。','击杀二十名强盗或邪教徒。','击杀十五名腐灵族。','击杀二十种不同怪物。','完成十五个不同剧本。','战斗目标累计获得十五枚勾。','找到碎颅斧，用它击杀七名骷髅、行尸或怨灵。','完成三处匕首森林剧本，解锁并完成第 55 关后续。','完成六个支线剧本。','各击杀一名火、冰、风、土、暗、光恶魔。','击杀二十名精英。','向大橡树圣所捐赠 120 金币。','完成四处城内剧本，解锁并完成第 57 关后续。','自身力竭十二次。','完成四个首领剧本。','完成两处沼泽剧本，解锁并完成第 61 关后续。','购买四次强化。','在幽港城、匕首森林、沼泽、守望山脉、铜颈山脉和迷雾海各完成一个剧本。','见证另外两名角色达成个人任务。','各击杀三名软泥怪、伏击者和喷吐亚龙。'
]
// [initiative, move modifier, attack modifier, other instructions]. Null means absent.
export const ai={
 ...initiatives,
 archer:[[16,1,-1],[31,0,0],[32,0,1,{delta:-1}],[44,-1,1],[56,null,-1,{targets:2}],[68,null,1,{delta:1}],[14,-1,-1,{trap:3,shuffle:true}],[29,0,-1,{delta:1,condition:'immobilize',shuffle:true}]],
 guard:[[15,null,null,{shield:1,retaliate:2,shuffle:true}],[30,1,-1],[35,-1,0,{range:2}],[50,0,0],[50,0,0],[70,-1,1],[55,-1,0,{strengthen:true}],[15,null,0,{shield:1,condition:'poison',shuffle:true}]],
 bones:[[64,-1,1],[20,-2,0,{heal:2,shuffle:true}],[25,1,-1],[45,0,0],[45,0,0],[81,null,2],[74,0,0,{single:true}],[12,null,null,{shield:1,heal:2,shuffle:true}]],
 boss:[[11,null,null,{special:2}],[14,null,null,{special:2}],[17,null,null,{special:2,shuffle:true}],[85,null,null,{special:1,shuffle:true}],[79,null,null,{special:1}],[73,null,null,{special:1}],[36,0,0],[52,-1,-1,{range:3,targets:2}]]
}
export const groupNames={...Object.fromEntries(Object.keys(initiatives).map((k,i)=>[k,'远古炮台 小妖 洞穴熊 邪教徒 深恐者 大地恶魔 烈焰恶魔 寒霜恶魔 巨型蝮蛇 寄生者 猎犬 萨满 行尸 怨灵 伏击者 暗夜恶魔 软泥怪 撕裂亚龙 冰风魔人 熔岩魔人 喷吐亚龙 岩石魔像 旭日恶魔 哨兵 疾风恶魔'.split(' ')[i]])),archer:'弓箭手',guard:'卫兵',bones:'骷髅',boss:'首领'}
export function aiText([i,m,a,e={}]) {
 const signed=n=>n>=0?'+'+n:n
 return [e.review&&'特殊效果待核对',e.woundSelf&&'自身受伤 '+e.woundSelf,e.aura?.map(c=>conditions[c]).join('、'),e.summon&&'召唤',e.generate!=null&&'注入'+elements[e.generate],e.loot&&'拾取 '+e.loot,e.push&&'推拉 '+e.push,e.pierce&&'穿透 '+e.pierce,e.special&&'特殊行动 '+e.special,e.shield&&'护盾 '+e.shield,m!=null&&'移动 '+signed(m),a!=null&&'攻击 '+signed(a),e.delta&&'射程 '+signed(e.delta),e.range&&'射程 '+e.range,e.targets&&'目标 '+e.targets,e.single&&'集中攻击一人',e.heal&&'自身治疗 '+e.heal,e.strengthen&&'强化自身',e.trap&&'放置伤害 3 陷阱',e.retaliate&&'反击 '+e.retaliate,conditions[e.condition],e.shuffle&&'轮末重洗'].filter(Boolean).join(' · ')
}
