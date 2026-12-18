import source from './roles.json' with { type: 'json' }
export const roles = {
  ...source,
  turduckens_monster: ['科学怪鸭', '蓄力后转化村民，免疫会议放逐。'],
  thrall: ['鬼仆', '追击村民，小心村民反击。'],
  chicken: ['鸡', '与同队玩家共同作战，靠近受伤队友可以治疗。'],
  camo: ['迷彩鸭', '短暂隐蔽自己，与队友一起成为最后的小队。'],
  owl: ['猫头鹰', '躲避猎人，完成所有任务或坚持到倒计时结束。'],
  spotter: ['侦察兵', '探测附近的猫头鹰，向狙击手发送红绿信号。'],
}
export const roleName = (r) => roles[r]?.[0]?.split(' / ')[0] || ''
export const modes = {
  classic: ['经典', '精简职业池，完成任务或通过会议找出鸭子。'],
  plus: ['经典＋', '按地图搭配职业，鹅、鸭与中立各自争取胜利。'],
  draft: ['秘密轮抽', '暗序限时三选一。观察公共池中的职业变化。', 6],
  corruption: ['腐化', '血腥港口专属。白天清除腐化，黑夜中辨别恶魔。', 6],
  hunt: ['猎鹅', '一只鸭限时追杀。完成任务缩短时间，最后一分钟鸭子加速。'],
  dine: ['霸王餐', '红队盲变形鸭对抗蓝队猎鹰与秃鹫。蓝队拖到时间结束即胜。'],
  trick: ['不给糖就捣蛋', '村民完成任务召开会议，放逐真怪物或坚持到时间结束。', 6],
  chicken: ['大吉大利吃鸡', '迷彩鸭和鸡组队混战，避开不断缩小的危险区。'],
  hoot: ['猫头鹰捉迷藏', '侦察兵与狙击手合作，追击躲藏做任务的猫头鹰。'],
}
export const social = (m) => ['classic', 'plus', 'draft', 'corruption'].includes(m)
export const colors =
  'red light_blue yellow purple green orange white deep_fuchsia blue light_green brown light_pink dark_blue black heart_gold wheat pale_taupe dark_gray dark_red light_gray'.split(
    ' ',
  )
export const monsters = ['vampire', 'mummy', 'wereduck', 'dr_turducken']
const restrictions = {
  politician: [1, 5],
  locksmith: [1, 5],
  snitch: [1, 5],
  adventurer: [4, 6, 8, 10],
  engineer: [1, 2, 3, 4, 5, 7],
  street_urchin: [8],
  tracker: [8],
  fortune_teller: [11, 12],
  identity_thief: [6, 7, 11, 12],
  ninja: [6, 8],
  undertaker: [6, 7, 8, 9, 10, 11],
  warlock: [8],
  cupid: [10],
  drone: [10],
  mime: [3, 4, 6, 10, 11, 12],
  looter: [12],
  hawk: [12],
}
const except = {
  mimic: [7],
  birdwatcher: [3],
  cannibal: [6],
  morphling: [6, 7],
  sniper: [3, 6, 8],
  lost_duckling: [2],
  vulture: [12],
  pigeon: [9],
  assassin: [9],
}
const basic =
  'goose sheriff detective canadian medium vigilante celebrity goose engineer duck assassin cannibal spy mimic dodo_bird vulture pigeon'.split(
    ' ',
  )
export const factions = Object.fromEntries(
  Object.keys(source).map((r, i) => [
    r,
    i < 30 || (i >= 70 && i < 74)
      ? '鹅'
      : i < 60 || (i >= 74 && i < 77)
        ? '鸭'
        : i < 70 || i === 77
          ? '中立'
          : '怪物',
  ]),
)
export function eligible(map, mode) {
  return Object.keys(source).filter(
    (r, i) =>
      i < 78 &&
      (i < 70 || mode === 'corruption') &&
      (!restrictions[r] || restrictions[r].includes(map)) &&
      !except[r]?.includes(map) &&
      (mode !== 'classic' || basic.includes(r)),
  )
}
export const danger = ['反应堆', '供氧', '引擎', '纵火', '投毒', '喂古神', '清理垃圾', '抓兔子']
export const semi = ['穿梭机故障', '牺牲铃']
export const fatal = [
  '气闸',
  '吊灯',
  '西桥坍塌',
  '中桥坍塌',
  '南桥坍塌',
  '滚石',
  '校车',
  '失控列车',
  '地陷',
  '蝗虫群',
]
export const secrets = ['千里眼', '心灵感应']
export const icon = {
  关灯: 'sab_lights_off',
  黑暗: 'sab_lights_off',
  纵火: 'sab_fire',
  投毒: 'sab_poison_water',
  喂古神: 'sab_feed_deity',
  锁门: 'sab_lock_doors',
  浓雾: 'sab_smog_fog',
  滚石: 'sab_rolling_boulder',
  牺牲铃: 'sab_sacrifice_bell',
  心灵感应: 'sab_telepathy',
  千里眼: 'sab_clairvoyance',
  管道: 'mech_vent',
  电话: 'mech_eagleton_phones',
  净身舱: 'mech_eagleton_pod',
  躲藏: 'mech_hiding_spot',
  丢尸井: 'mech_corpse_chute',
  火把: 'mech_torch',
  食物: 'mech_food_pickup',
  窥孔: 'mech_peephole',
  传送: 'mech_portal',
  悬崖: 'sab_falling_bridge',
}
export const tasks = ['校准仪表', '连接线路', '清除污渍', '整理货物', '校验密码', '寻找配对']
export const defaults = (n) => ({
  map: 4,
  mode: 'plus',
  kill: 20,
  vote: 30,
  talk: 20,
  ducks: n >= 10 ? 3 : n >= 7 ? 2 : 1,
  neutrals: n >= 6 ? 1 : 0,
  ban: [],
  monster: 'vampire',
  tasks: 5,
})
