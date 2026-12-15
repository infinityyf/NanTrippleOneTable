export const names = [
  ...['万', '筒', '条'].flatMap((x) => Array.from('一二三四五六七八九', (n) => n + x)),
  '东风',
  '南风',
  '西风',
  '北风',
  '红中',
  '发财',
  '白板',
  ...'春夏秋冬梅兰竹菊',
]
export const suit = (t) => Math.floor(t / 9),
  rank = (t) => (t % 9) + 1
export const num = (a, t) => a.filter((v) => v === t).length
export const unique = (a) => [...new Set(a)]
export const range = (n) => Array.from({ length: n }, (_, i) => i)
export const sorted = (a) => [...a].sort((x, y) => x - y)
export function remove(a, t) {
  const i = a.indexOf(t)
  if (i < 0) throw Error('牌不在手中')
  a.splice(i, 1)
}
export const kinds = (m) =>
  m === 'duo'
    ? range(9).map((x) => x + 18)
    : m === 'red'
      ? [...range(27), 31]
      : ['battle', 'river', 'sx', 'cs'].includes(m)
        ? range(27)
        : range(34)
export const wildcard = (m) => (m === 'hz' ? 33 : m === 'red' ? 31 : -1)
export const sichuan = (m) => m === 'battle' || m === 'river'
export const forming = (t) => t < 27 && [2, 5, 8].includes(rank(t))
export const terminal = (t) => t < 27 && [1, 9].includes(rank(t))
export const wind = '东南西北'
export const choices = [
  '很高兴和大家同桌！',
  '稍等一下，我想想。',
  '这手牌有点意思。',
  '好牌，打得漂亮！',
  '轮到你出牌啦。',
  '再来一局吧！',
]
export const modeNames = {
  classic: '经典四人',
  gd: '广东推倒胡',
  battle: '四川血战',
  tw: '十六张花牌',
  duo: '二人清一色',
  cs: '长沙二五八',
  river: '四川血流',
  red: '红中赖子',
  sx: '山西无风',
  hz: '杭州财神',
}
export const modes = (n) =>
  n === 2 ? ['duo'] : n === 3 ? ['sx'] : Object.keys(modeNames).filter((m) => m !== 'duo')

export const calls = [
  '摸牌',
  '吃',
  '碰',
  '明杠',
  '暗杠',
  '补杠',
  '听牌',
  '胡',
  '自摸',
  '抢杠胡',
  '流局',
  '一炮多响',
  '换三张',
  '定缺',
  '杠上开花',
  '飘财',
  '起手胡',
  '补花',
  '开杠',
  '过',
]
