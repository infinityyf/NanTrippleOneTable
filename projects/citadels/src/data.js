export const COLORS = ['yellow', 'blue', 'green', 'red', 'purple']

export const COLOR_META = {
  yellow: { name: '贵族', en: 'Noble', short: '贵', taxCharacter: 4, asset: 'play/districts/yellow.webp' },
  blue: { name: '宗教', en: 'Religious', short: '宗', taxCharacter: 5, asset: 'play/districts/blue.webp' },
  green: { name: '商业', en: 'Trade', short: '商', taxCharacter: 6, asset: 'play/districts/green.webp' },
  red: { name: '军事', en: 'Military', short: '军', taxCharacter: 8, asset: 'play/districts/red.webp' },
  purple: { name: '独特', en: 'Unique', short: '特', taxCharacter: null, asset: 'play/districts/purple.webp' },
}

export const CHARACTERS = [
  {
    rank: 1,
    key: 'assassin',
    name: '刺客',
    en: 'Assassin',
    roman: 'I',
    color: null,
    summary: '指定一名 2–8 号角色刺杀，该角色本轮跳过回合。',
    asset: 'play/characters/1.webp',
  },
  {
    rank: 2,
    key: 'thief',
    name: '盗贼',
    en: 'Thief',
    roman: 'II',
    color: null,
    summary: '指定一名 3–8 号未被刺杀的角色，在其回合开始时夺走全部金币。',
    asset: 'play/characters/2.webp',
  },
  {
    rank: 3,
    key: 'magician',
    name: '魔术师',
    en: 'Magician',
    roman: 'III',
    color: null,
    summary: '与任一玩家交换全部手牌，或弃置任意手牌并摸取等量新牌。',
    asset: 'play/characters/3.webp',
  },
  {
    rank: 4,
    key: 'king',
    name: '国王',
    en: 'King',
    roman: 'IV',
    color: 'yellow',
    summary: '获得皇冠（下轮先选角）；每座金色建筑提供 1 金税收。',
    asset: 'play/characters/4.webp',
  },
  {
    rank: 5,
    key: 'bishop',
    name: '主教',
    en: 'Bishop',
    roman: 'V',
    color: 'blue',
    summary: '存活时城市免疫军阀摧毁；每座蓝色建筑提供 1 金税收。',
    asset: 'play/characters/5.webp',
  },
  {
    rank: 6,
    key: 'merchant',
    name: '商人',
    en: 'Merchant',
    roman: 'VI',
    color: 'green',
    summary: '资源步骤后自动额外获得 1 金；每座绿色建筑提供 1 金税收。',
    asset: 'play/characters/6.webp',
  },
  {
    rank: 7,
    key: 'architect',
    name: '建筑师',
    en: 'Architect',
    roman: 'VII',
    color: null,
    summary: '资源步骤后自动额外摸 2 张牌；本回合最多可建造 3 座建筑。',
    asset: 'play/characters/7.webp',
  },
  {
    rank: 8,
    key: 'warlord',
    name: '军阀',
    en: 'Warlord',
    roman: 'VIII',
    color: 'red',
    summary: '支付造价 - 1 金摧毁 1 座地区；每座红色建筑提供 1 金税收。',
    asset: 'play/characters/8.webp',
  },
]

export const CHARACTER_MAP = Object.fromEntries(CHARACTERS.map((c) => [c.rank, c]))

/**
 * FFG 2016 Revised Edition Standard Deck (68 cards):
 * 54 Basic Districts (Yellow 12, Blue 11, Green 20, Red 11) + 14 Standard Unique Districts (no star).
 */
export const DISTRICT_TEMPLATES = [
  // Yellow - Noble (12)
  { key: 'manor', name: '庄园', en: 'Manor', color: 'yellow', cost: 3, count: 5, text: '' },
  { key: 'castle', name: '城堡', en: 'Castle', color: 'yellow', cost: 4, count: 4, text: '' },
  { key: 'palace', name: '宫殿', en: 'Palace', color: 'yellow', cost: 5, count: 3, text: '' },

  // Blue - Religious (11)
  { key: 'temple', name: '神庙', en: 'Temple', color: 'blue', cost: 1, count: 3, text: '' },
  { key: 'church', name: '教堂', en: 'Church', color: 'blue', cost: 2, count: 3, text: '' },
  { key: 'monastery', name: '修道院', en: 'Monastery', color: 'blue', cost: 3, count: 3, text: '' },
  { key: 'cathedral', name: '大教堂', en: 'Cathedral', color: 'blue', cost: 5, count: 2, text: '' },

  // Green - Trade (20)
  { key: 'tavern', name: '酒馆', en: 'Tavern', color: 'green', cost: 1, count: 5, text: '' },
  { key: 'market', name: '市场', en: 'Market', color: 'green', cost: 2, count: 4, text: '' },
  { key: 'trading_post', name: '商站', en: 'Trading Post', color: 'green', cost: 2, count: 3, text: '' },
  { key: 'docks', name: '码头', en: 'Docks', color: 'green', cost: 3, count: 3, text: '' },
  { key: 'harbor', name: '海港', en: 'Harbor', color: 'green', cost: 4, count: 3, text: '' },
  { key: 'town_hall', name: '市政厅', en: 'Town Hall', color: 'green', cost: 5, count: 2, text: '' },

  // Red - Military (11)
  { key: 'watchtower', name: '瞭望塔', en: 'Watchtower', color: 'red', cost: 1, count: 3, text: '' },
  { key: 'prison', name: '监狱', en: 'Prison', color: 'red', cost: 2, count: 3, text: '' },
  { key: 'battlefield', name: '战场', en: 'Battlefield', color: 'red', cost: 3, count: 3, text: '' },
  { key: 'fortress', name: '要塞', en: 'Fortress', color: 'red', cost: 5, count: 2, text: '' },

  // Purple - 14 Standard Unique Districts (FFG 2016 non-star set)
  {
    key: 'haunted_quarter',
    name: '鬼城',
    en: 'Haunted Quarter',
    color: 'purple',
    cost: 2,
    count: 1,
    text: '终局计分时可视为任意 1 种颜色（最后一轮建成时此效果不生效）。',
  },
  {
    key: 'keep',
    name: '堡垒',
    en: 'Keep',
    color: 'purple',
    cost: 3,
    count: 1,
    text: '军阀无法摧毁此建筑。',
  },
  {
    key: 'statue',
    name: '雕像',
    en: 'Statue',
    color: 'purple',
    cost: 3,
    count: 1,
    text: '游戏结束时，若你持有皇冠，额外获得 +5 分。',
  },
  {
    key: 'laboratory',
    name: '实验室',
    en: 'Laboratory',
    color: 'purple',
    cost: 5,
    count: 1,
    text: '每回合限一次：弃置 1 张手牌至牌库底，获得 2 枚金币。',
  },
  {
    key: 'smithy',
    name: '铁匠铺',
    en: 'Smithy',
    color: 'purple',
    cost: 5,
    count: 1,
    text: '每回合限一次：支付 2 枚金币，从牌库摸 3 张地区牌。',
  },
  {
    key: 'quarry',
    name: '采石场',
    en: 'Quarry',
    color: 'purple',
    cost: 5,
    count: 1,
    text: '你可以在自己城市中建造与已有建筑同名的地区。',
  },
  {
    key: 'imperial_treasury',
    name: '皇家宝库',
    en: 'Imperial Treasury',
    color: 'purple',
    cost: 5,
    count: 1,
    text: '游戏结束时，你每持有 1 枚剩余金币额外获得 +1 分。',
  },
  {
    key: 'map_room',
    name: '地图室',
    en: 'Map Room',
    color: 'purple',
    cost: 5,
    count: 1,
    text: '游戏结束时，你每持有 1 张剩余手牌额外获得 +1 分。',
  },
  {
    key: 'wishing_well',
    name: '许愿井',
    en: 'Wishing Well',
    color: 'purple',
    cost: 5,
    count: 1,
    text: '游戏结束时，你城市中每有 1 座其他紫色建筑额外获得 +1 分。',
  },
  {
    key: 'factory',
    name: '工厂',
    en: 'Factory',
    color: 'purple',
    cost: 6,
    count: 1,
    text: '建造其他紫色独特建筑时，建造费用减少 1 枚金币。',
  },
  {
    key: 'library',
    name: '图书馆',
    en: 'Library',
    color: 'purple',
    cost: 6,
    count: 1,
    text: '资源步骤选择摸牌时，保留摸到的全部地区牌。',
  },
  {
    key: 'school_of_magic',
    name: '魔法学校',
    en: 'School of Magic',
    color: 'purple',
    cost: 6,
    count: 1,
    text: '角色按颜色收税时，此建筑可视为任意 1 种颜色（终局计分仍为紫色）。',
  },
  {
    key: 'dragon_gate',
    name: '龙门',
    en: 'Dragon Gate',
    color: 'purple',
    cost: 6,
    count: 1,
    text: '游戏结束时额外获得 +2 分（总计价值 8 分）。',
  },
  {
    key: 'thieves_den',
    name: '盗贼窝点',
    en: "Thieves' Den",
    color: 'purple',
    cost: 6,
    count: 1,
    text: '建造此建筑时，可用手牌抵扣部分或全部造价（每弃 1 张其他手牌抵扣 1 金币）。',
  },
]

export const TEMPLATE_BY_KEY = Object.fromEntries(DISTRICT_TEMPLATES.map((t) => [t.key, t]))

export function createDeckCards() {
  const cards = []
  let id = 1
  for (const tpl of DISTRICT_TEMPLATES) {
    for (let i = 0; i < tpl.count; i++) {
      cards.push({ id: id++, key: tpl.key })
    }
  }
  return cards
}

export const ALL_CARDS = createDeckCards()
export const CARD_BY_ID = Object.fromEntries(
  ALL_CARDS.map((c) => {
    const tpl = TEMPLATE_BY_KEY[c.key]
    return [c.id, { id: c.id, key: c.key, name: tpl.name, en: tpl.en, color: tpl.color, cost: tpl.cost, text: tpl.text }]
  }),
)

export function cardInfo(cardId) {
  return CARD_BY_ID[cardId]
}

export function targetDistrictsFor(playerCount) {
  return playerCount <= 3 ? 8 : 7
}

export function faceupDiscardCountFor(playerCount) {
  if (playerCount === 4) return 2
  if (playerCount === 5) return 1
  return 0
}
