// Mode-specific instructions take precedence over the standard team card.
export function goal(mode, team, role) {
  if (mode === 'hunt')
    return team === '鸭'
      ? '在时间耗尽前清除所有鹅，最后 60 秒加速。'
      : '躲过追捕。每完成一项任务，存活时减 4 秒，死亡后减 1 秒。'
  if (mode === 'dine')
    return team === '红队'
      ? '变形潜入蓝队。红队互不认识，请小心误伤。'
      : '蓝队生存到结束即胜。猎鹰负责击杀，秃鹫吞食遗体缩短时间。'
  if (mode === 'trick')
    return team === '村民'
      ? '集齐任务开会放逐真怪物，或生存至时间结束。你能反击鬼仆。'
      : '消灭或转化所有村民，保护真怪物。'
  if (mode === 'chicken') return '与同队成员合作生存，留在逐渐缩小的安全圈内。'
  if (mode === 'hoot')
    return team === '猎人' ? '侦察兵定位附近的猫头鹰，狙击手开镜击杀。' : '完成全队任务或躲藏至最后。'
  if (team === '鸭') return '前往破坏点解锁机关，清除对手达成人数均势，或让致命破坏超时。'
  if (team === '鹅') return '推进任务条或找出并驱逐威胁角色，成为幽灵后仍可完成任务。'
  if (role === 'magpie') return '在同一场会议中猜中三名玩家的职业。'
  return '完成个人职业目标即可获胜。'
}
export function hint(s, p) {
  if (p.dead) return p.team === '鸭' ? '可以继续解锁与发动破坏。' : '可以穿墙漫游，幽灵之间仍可交流。'
  const e = s.field?.alert
  if (e?.name === '喂古神') return '在食物点拿取一份，然后送到祭坛。'
  if (s.map === 8 && e?.name === '纵火') return '前往喷泉装水，再去着火点灭火。'
  if (e?.z) return '到井盖进入下水道，再到对应建筑下方清理感染。'
  if (s.map === 3) return '通讯室连接东区传送门，出发厅与装卸区有穿梭机。'
  if (s.map === 9) return '夜晚持续二十秒，白天收集腐化代币。鹅可通过任务净化。'
  if (s.map === 11) return '做任务获得票券，前往转盘抽奖。'
  if (s.map === 12) return '小心巨兽的放射热线。苍鹰可以在光束中充能。'
  return '点击任务栏或地图上的房间可自动行走，到达后选择右下角的操作。'
}
