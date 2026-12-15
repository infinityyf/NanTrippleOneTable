// Stable order. Crew tokens are 142..147, keepsakes 130..141, contracts 48..59.
export const crews=[
  // name, coat, trim, token, common goods, behaviour, pursuit radius, movement, attack recovery
  ['河运帮','#295266','#f1a34b','船运铜牌',[18,19,20,21,9,10],'结伴追赶',7.4,1.06,1460],
  ['农垦队','#796332','#c6df65','谷仓木牌',[22,23,24,25,16,6],'照料同伴',7.8,.97,1510],
  ['货场工团','#525756','#ed814d','冲压工号牌',[26,27,28,29,11,7],'就地固守',8.4,.86,1270],
  ['巡山队','#557184','#dfeef4','巡山雪章',[30,31,32,33,96,7],'绕行快步',8.7,1.21,1410],
  ['水务署','#32665c','#83e2ca','水务胸卡',[34,35,36,37,6,10],'退避救护',8.9,1.01,1240],
  ['北岸卫队','#4c4050','#de7881','北岸肩章',[38,39,40,41,7,14],'协同增援',9.2,1.09,1160]
].map(([name,coat,trim,token,goods,habit,sight,pace,recovery],id)=>({id,name,coat,trim,token,goods,habit,sight,pace,recovery}))
export const moves={
  strike:['逼近',600],rush:['冲撞',1020],shout:['呼援',1190],fan:['扇形齐发',1150],
  double:['二连击',930],patch:['包扎',1630],guard:['防守',930],step:['侧移',770],aid:['救护',1370]
}
export const leaders=[
  // First behaviour, additional behaviour below half HP, signature reward, trade output
  ['船老大','风车营地',13,4,'rush','shout','船长罗盘',5],
  ['引航员','引航员之家',31,-28,'double','step','航标铜哨',42],
  ['麦婶','柚子集市',120,-2,'aid','rush','果园怀表',50],
  ['井叔','供水塔',124,-35,'shout','guard','水塔铜钥',43],
  ['调度长','货运总站',211,3,'fan','shout','铁路调度牌',4],
  ['机修班长','高架调度室',266,-31,'guard','double','机修徽章',44],
  ['老杉','伐木村',-42,-145,'rush','step','松木哨',51],
  ['观星人','山顶天文台',-4,-152,'step','fan','星图镜片',45],
  ['林主任','样本中心',112,-128,'patch','fan','研究员印戒',52],
  ['档案官','档案主库',139,-149,'double','aid','档案铜印',46],
  ['气象员','大气观象台',236,-110,'shout','double','风向仪表盘',53],
  ['北岸队长','北部船坞',236,-152,'fan','guard','船坞金章',47]
].map(([name,site,x,z,first,second,trophy,trade],id)=>{
  const crew=Math.floor(id/2)
  return {id,crew,name,site,x,z,first,second,trophy,trade,hp:205+crew*35+id%2*60}
})
export const troopHP=(kind,crew,count,boss=-1)=>boss>=0?
  Math.round(leaders[boss].hp*(1+.52*(count-1))):[48,78,145][kind]+crew*6+(count-1)*9
export function enemy(x,z,kind,crew,count,idx,boss=-1){
  const max=troopHP(kind,crew,count,boss)
  return {x,z,kind,crew,boss,hp:max,max,idx,a:0,alert:false,wind:0,cool:800,homeX:x,homeZ:z,
    move:'',phase:1,cycle:0,guard:0,boost:0,drift:0,burst:0,medic:0,rally:0,rush:0}
}
