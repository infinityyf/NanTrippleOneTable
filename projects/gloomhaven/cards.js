// Each row corresponds to one face in the source archive, in filename order.
// A half is an ordered sequence of abilities. Optional elemental upgrades are chosen
// before the first target. Presentation and rules share this catalogue.
export const conditions = {poison:'中毒',wound:'致伤',immobilize:'定身',disarm:'缴械',stun:'眩晕',muddle:'混乱',curse:'诅咒',invisible:'隐身',strengthen:'强化',bless:'祝福'}
export const elements = ['火','冰','风','土','光','暗']
const step=(type,n,opts={})=>({type,n,...opts})
const A=(n,range=0,opts={})=>step('attack',n,{range,...opts})
const M=(n,jump=false,extra={})=>step('move',n,{jump,...extra})
const H=(n,range=0,targets=1)=>step('heal',n,{range,targets})
const L=n=>step('loot',n)
const B=(key,n=1,area=false)=>step('bonus',n,{key,area})
const P=(key,n)=>step('persist',n,{key})
const S=(condition,range=1)=>step('condition',1,{condition,range})
const X=(text,steps,opts={})=>({text,steps:[steps].flat(),...opts})
const burn={lost:true}
const xp=(n=1)=>({xp:n})
const loss=(n=1)=>({...burn,xp:n})
const rune=(consume,upgrade,extra=0)=>({consume,upgrade,extra})
const move=n=>X('移动 '+n,M(n))
const loot=n=>X('拾取 '+n,L(n))
const summon=(name,hp,speed,atk,range,condition)=>X('召唤'+name+' · 生命 '+hp+' 行动 '+speed+(atk?' 攻击 '+atk:'')+(range?' 射程 '+range:'')+(condition?' 中毒':''),step('summon',hp,{name,speed,atk,range,condition}),loss(2))
const flank=X('攻击 3 · 目标邻接友军时攻击 +2，经验 +1',A(3,0,{flank:true}))
const augment=(text,key)=>X('增幅 · 近战'+text+'。攻击 1',[P(key,-1),A(1)],xp())
const tonic=X('治疗 5 · 射程 2',H(5,2),loss(2))
const spread={shape:'triangle',targets:3,perTarget:1}
const catalog={
 BR:[
 ['量力而行',77,X('攻击值等于本回合已移动格数',A('moved'),xp()),X('移动值等于本回合已造成伤害',M('dealt'))],
 ['以眼还眼',18,X('本轮反击 2 · 每次反击得 1 经验',B('counter',2)),X('治疗 2 · 射程 1',H(2,1),{element:3})],
 ['顺手牵羊',87,loot(1),move(4)],
 ['跃劈',54,X('攻击 3 · 相邻扇形两格',A(3,0,{shape:'arc',targets:2}),xp()),X('移动 3 · 跳跃',M(3,true),{element:2})],
 ['压倒性攻势',61,X('攻击 6',A(6),loss(2)),X('移动 3 · 推开相邻敌人 2 格',[M(3),step('push',2)])],
 ['挑衅怒吼',10,X('攻击 2 · 缴械',A(2,0,{condition:'disarm'})),X('本轮替相邻友军承受指向他们的攻击',B('taunt'))],
 ['盾击',15,X('攻击 4 · 眩晕',A(4,0,{condition:'stun'}),loss(2)),X('本轮护盾 1',B('shield'))],
 ['贯穿',35,X('攻击 3 · 直线两格。耗风攻击 +1、穿透 1',A(3,0,{shape:'line',targets:2}),{...xp(),...rune(2,{plus:1,pierce:1})}),X('移动 6',M(6),loss())],
 ['备用匕首',27,X('攻击 3 · 射程 3',A(3,3),xp()),X('攻击 2',A(2))],
 ['横扫',64,X('攻击 2 · 相邻扇形三格',A(2,0,{shape:'arc',targets:3})),X('移动 3 · 推开相邻所有敌人 1 格',[M(3),step('push',1,{all:true})])],
 ['践踏',72,X('攻击 3 · 穿透 2',A(3,0,{pierce:2})),X('移动 4 · 跳跃。攻击 2，目标为跨过的敌人',[M(4,true),A(2,0,{passed:true,targets:20})],loss(2))],
 ['末日之墙',20,X('本轮反击 2 · 护盾 2',[B('retaliate',2),B('shield',2)],loss(2)),X('本轮所有攻击 +1',B('power'))],
 ['守护之力',32,X('攻击 3 · 推动 2',A(3,0,{push:2})),X('接下来 6 次受到攻击伤害时获得护盾 1',P('armor',6),burn)]
 ],
 SW:[
 ['以太援助',91,X('治疗 3 · 射程 3',H(3,3)),summon('秘法盟友',2,2,3,2)],
 ['雷鸣气流',25,X('接下来 4 次攻击 +1。耗风改为 +2',P('sparks',4),{...burn,...rune(2,{double:true})}),X('移动 3 · 耗火获得本轮反击 2',M(3),rune(0,{after:'retaliate'}))],
 ['火球术',69,X('攻击 3 · 射程 3 · 目标 3。每名目标得 1 经验',A(3,3,{targets:3,perTarget:1}),{...burn,element:0}),move(3)],
 ['烈焰打击',36,X('攻击 3 · 射程 2。耗火附加致伤',A(3,2),rune(0,{condition:'wound'})),X('攻击 2 · 射程 2',A(2,2))],
 ['冰霜新星',21,X('攻击 2 · 所有相邻敌人，定身。耗冰攻击 +1',A(2,0,{targets:6,condition:'immobilize'}),rune(1,{plus:1})),X('治疗 4 · 射程 4',H(4,4),{...burn,element:4})],
 ['霜甲',20,X('攻击 2 · 射程 3。耗任意元素攻击 +1、经验 +1',A(2,3),rune(-1,{plus:1},1)),X('抵消接下来 2 次伤害，每次得 1 经验',P('frost',2),{...burn,element:1})],
 ['硬化尖刺',26,X('本轮自身及相邻友军反击 2。耗土再 +1',B('retaliate',2,true),{...loss(2),...rune(3,{plus:1})}),X('移动 3 · 耗冰获得本轮护盾 2',M(3),rune(1,{after:'shield'}))],
 ['穿刺爆发',70,X('攻击 3 · 射程 4。沿途敌人同时受击，每名目标得 1 经验',A(3,4,{ray:true,perTarget:1}),{...burn,element:3}),move(4)],
 ['法力箭',7,X('攻击 2 · 射程 3。耗任意元素攻击 +1、经验 +1',A(2,3),rune(-1,{plus:1},1)),X('治疗 3 · 射程 1',H(3,1))],
 ['以太复苏',80,X('回收所有可恢复的丢失牌。本牌不可回收',step('revive',1),{...burn,element:5}),X('移动 4 · 跳跃',M(4,true))],
 ['御风',83,loot(1),X('移动 8 · 跳跃',M(8,true),{...burn,element:2})]
 ],
 SC:[
 ['背刺',6,X('攻击 3 · 邻接友军及孤立两项各加攻击 2、经验 1',A(3,0,{flank:true,backstab:true}),burn),move(6)],
 ['侧翼突袭',4,flank,move(5)],
 ['快手',64,X('移动 2 · 攻击 2',[M(2),A(2)]),loot(1)],
 ['孤立',86,flank,X('下 4 次攻击未邻接其同伴的敌人时攻击 +2',P('isolate',4),burn)],
 ['趁虚而入',93,X('攻击 3 · 目标每邻接一友军 +1。耗暗改为每人 +2、经验 +1',A(3,0,{team:true}),rune(5,{double:true},1)),X('移动 3 · 令相邻敌人移动 1，仍与你相邻',[M(3),step('control',1,{range:1,adjacent:true})])],
 ['烟雾弹',12,X('隐身。下次隐身攻击翻倍并得 2 经验',[S('invisible',0),P('smoke',1)],{...burn,element:5}),X('拉近 2 · 射程 3',step('pull',2,{range:3}))],
 ['特制药剂',33,X('自身治疗 3',H(3)),X('移动 3 · 使相邻敌人中毒',[M(3),S('poison')])],
 ['疾弓',36,X('攻击 3 · 射程 4',A(3,4)),X('移动 2 · 拾取经过的每一格',M(2,false,{collect:true}))],
 ['盗贼诀窍',23,X('解除相邻陷阱',step('disarmTrap',1),xp(2)),X('攻击 3',A(3),xp())],
 ['飞刀',10,X('攻击 2 · 射程 3 · 目标 2',A(2,3,{targets:2}),xp()),X('拾取 2',L(2),burn)],
 ['诡计逆转',9,X('攻击 2 · 加上目标护盾值的两倍',A(2,0,{reverse:true}),loss(2)),X('本轮下次受到伤害改为 0',B('cancel'))],
 ['毒刃',60,X('攻击 3 · 中毒',A(3,0,{condition:'poison'}),xp()),move(5)]
 ],
 TI:[
 ['活力补剂',16,tonic,X('移动 6',M(6),loss())],
 ['增幅力场',61,X('攻击 3 · 射程 3',A(3,3)),X('自身与相邻友军本轮攻击 +1',B('power',1,true))],
 ['喷火器',47,X('攻击 3 · 近战三角区域 · 致伤',A(3,0,{shape:'flame',targets:3,condition:'wound'}),{...loss(2),element:0}),X('自身与相邻友军本轮护盾 1',B('shield',1,true))],
 ['无害装置',74,summon('诱饵',6,2,0,0),X('治疗 2 · 射程 3',H(2,3))],
 ['钩枪',72,X('攻击 2 · 射程 3 · 拉近 2',A(2,3,{push:-2})),X('拾取 2',L(2),loss())],
 ['墨汁炸弹',74,X('攻击 4 · 射程 3 · 三角区域。每名目标得 1 经验',A(4,3,spread),{...burn,element:5}),move(4)],
 ['射网器',19,X('攻击 3 · 射程 3 · 三角区域，定身。每名目标得 1 经验',A(3,3,{...spread,condition:'immobilize'}),burn),X('定身相邻敌人 · 移动 2',[S('immobilize'),M(2)])],
 ['强效药剂',46,X('接下来 4 次治疗行动 +2',P('potions',4),burn),move(3)],
 ['感应地雷',62,X('相邻空格布置伤害 6 陷阱，敌人触发得 2 经验',step('trap',6),burn),move(4)],
 ['振奋灵药',37,X('治疗 3 · 射程 3',H(3,3)),X('相邻一名友军回收所有弃牌',step('restore',30,{range:1}),loss(2))],
 ['治愈雾气',17,X('治疗 3 · 射程 3',H(3,3)),X('移动 2 · 治疗 1，所有相邻友军',[M(2),H(1,1,6)])],
 ['复苏震击',34,X('攻击 2 · 射程 3 · 目标 2',A(2,3,{targets:2})),tonic],
 ['眩晕射击',20,X('攻击 1 · 射程 3 · 眩晕',A(1,3,{condition:'stun'})),move(4)],
 ['毒箭',18,X('攻击 2 · 射程 3 · 中毒',A(2,3,{condition:'poison'}),{element:3}),X('攻击 5 · 射程 2',A(5,2),loss(2))],
 ['不稳定混合物',76,X('相邻空格放置伤害 2 的中毒陷阱',step('trap',2,{condition:'poison'})),X('射程 2 内友军回收一张弃牌。耗冰改为两张',step('restore',1,{range:2}),rune(1,{plus:1}))]
 ],
 CH:[
 ['山崩',75,X('攻击 4 · 扇形两格。耗土攻击 +1、经验 +1',A(4,0,{shape:'arc',targets:2}),{...loss(),...rune(3,{plus:1},1)}),X('相邻空格制造两个单格障碍物',[step('rock',1),step('rock',1)],{element:3})],
 ['备用弹药',77,X('接下来 4 次远程攻击行动增加一名目标，每次得 1 经验',P('ammo',4),burn),move(3)],
 ['陨坑',61,X('攻击 3 · 射程 3。耗土推动 2、经验 +1',A(3,3),rune(3,{push:2},1)),X('相邻所有单位受伤 1。跳跃移动 4，再伤 1。耗土改为再伤 2、经验 +1',[step('quake',1),M(4,true),step('quake',1,{boost:true})],{...loss(),...rune(3,{plus:1},1)})],
 ['碾压之握',35,X('攻击 3 · 定身',A(3,0,{condition:'immobilize'}),{element:3}),loot(1)],
 ['尘暴',82,X('攻击 1 · 射程 2 · 七格，混乱区域内敌我。耗土攻击 +1、经验 +1',A(1,2,{shape:'burst',targets:7,condition:'muddle'}),rune(3,{plus:1},1)),move(3)],
 ['飞石',38,X('攻击 2 · 射程 5。耗土附加定身、经验 +1',A(2,5),rune(3,{condition:'immobilize'},1)),X('治疗 2 · 射程 3',H(2,3))],
 ['强力风暴',53,X('攻击 3 · 射程 3 · 三角区域，缴械。每名目标得 1 经验',A(3,3,{...spread,condition:'disarm'}),{...burn,element:2}),X('本轮近战攻击 +2',B('melee',2))],
 ['重挥',57,X('攻击 3 · 推动 1。撞碎障碍物时额外伤害 2、经验 +1',A(3,0,{push:1,smash:true})),X('本轮远程攻击 +1',B('ranged'))],
 ['巨石',87,X('攻击 3 · 射程 3。目标相邻的所有单位受伤 1',A(3,3,{splash:true}),{element:3}),move(4)],
 ['自然之力',64,X('治疗 2 · 射程 3 · 目标 2',H(2,3,2)),X('接下来 6 次可耗风的远程攻击行动耗风增加射程 2',P('wind',6),burn)],
 ['对向打击',46,X('攻击 3 · 自身两侧相对的敌人',A(3,0,{targets:2,shape:'opposite'}),xp()),X('接下来 6 次受到近战攻击时反击 2',P('thorns',6),burn)],
 ['开凿隧道',41,X('摧毁一个相邻障碍物',step('break',1),xp()),X('移动 5 · 跳跃。定身所有跨过的敌人',M(5,true,{pin:true}),loss())],
 ['轰鸣推进',29,X('治疗 4 · 射程 2',H(4,2),{element:3}),X('移动 2 · 相邻所有单位受伤 1',[M(2),step('quake',1)],{element:3})],
 ['地动山摇',13,X('攻击 3 · 所有相邻敌人。耗土扩大至两格、经验 +1。相邻友军受伤 2',[A(3,0,{targets:18,wide:true}),step('quake',2,{allies:true})],{...loss(),...rune(3,{wide:2},1)}),X('所有友军受伤 1，本轮护盾 2',[step('quake',1,{allies:true,all:true}),B('shield',2,'all')],loss(2))]
 ],
 MT:[
 ['共感突击',11,X('攻击 4 · 射程 5 · 缴械',A(4,5,{condition:'disarm'}),{...loss(2),element:1}),X('移动 2 · 自身治疗 2',[M(2),H(2)])],
 ['恐怖之刃',27,X('攻击 2 · 推动 3',A(2,0,{push:3}),xp()),X('移动 4 · 攻击 2',[M(4),A(2)],loss(2))],
 ['反馈环路',79,augment('获得本轮护盾 1','feedback'),X('移动 4 · 跳跃。回到原位时混乱跨过的敌人',M(4,true,{loop:true}))],
 ['寒冰幻象',29,X('攻击 3 · 耗冰附加眩晕、经验 +1',A(3),rune(1,{condition:'stun'},1)),X('移动 4 · 眩晕相邻敌人',[M(4),S('stun')],loss())],
 ['啮咬之群',82,summon('鼠群',6,1,2,0,'poison'),move(4)],
 ['遁入夜幕',14,X('拾取 1',L(1),{element:5}),X('自身隐身',S('invisible',0))],
 ['寄生影响',71,augment('自身治疗 2','leech'),X('操控射程 4 内一名敌人移动 1',step('control',1,{range:4}))],
 ['扭曲之锋',8,X('攻击 3 · 目标每有一种负面状态，攻击 +2、经验 +1',A(3,0,{negative:2}),burn),X('攻击 1 · 射程 2 · 眩晕',A(1,2,{condition:'stun'}),{...xp(),element:1})],
 ['附身',51,X('相邻一名友军可攻击 6',step('grant',6,{range:1}),loss(2)),X('射程 3 内一名友军可移动 4',step('grant',4,{range:3,move:true}))],
 ['疾行',20,X('移动 3 · 攻击 1',[M(3),A(1)]),X('拾取 2',L(2),loss())],
 ['屈服之苦',48,X('攻击 2 · 目标每有一种负面状态，攻击 +1',A(2,0,{negative:1}),xp()),X('令射程 5 内一名敌人以原射程攻击另一敌人，攻击 2',step('controlAttack',2,{range:5}))],
 ['心灵弱点',75,augment('攻击 +2','mind'),X('攻击 1 · 致伤',A(1,0,{condition:'wound'}))],
 ['凋零之爪',77,augment('附加混乱和中毒','claw'),X('定身相邻敌人 · 移动 3',[S('immobilize'),M(3)])]
 ]
}
export const cards=Object.fromEntries(Object.entries(catalog).flatMap(([code,rows])=>
 rows.map(([name,init,top,bottom],i)=>[code+i,{id:code+i,name,init,halves:[top,bottom]}])))
export const basic=[X('基础攻击 2',A(2)),X('基础移动 2',M(2))]
export const halfText=h=>[h.text,h.element!=null?'注入'+elements[h.element]:'',h.xp?'经验 +'+h.xp:'',h.lost?'丢失':''].filter(Boolean).join(' · ')
export const handFor=code=>Object.keys(cards).filter(k=>k.startsWith(code))
