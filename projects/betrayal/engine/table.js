// Explicit tabletop operations for chapters with exceptions still requiring a human ruling.
import { name, stats } from '../catalog/public.js'
import { adjust, convert, finish, log, roll, check, traits, take, arrive, ask } from './core.js'
import { bring, room } from './map.js'
const units = [
  '标记',
  '木乃伊',
  '幽灵',
  '女巫',
  '蜘蛛',
  '狼人',
  '外星人',
  '藤蔓',
  '女妖',
  '提琴手',
  '僵尸',
  '幽影',
  '镜像',
  '梦魇',
  '祭品',
  '巨龙',
  '幻影',
  '吵闹鬼',
  '火焰',
  '颜料',
  '幽灵新娘',
  '僵尸',
  '深渊',
  '触手',
  '蝙蝠',
  '娃娃',
  '老鼠',
  '黏液',
  '恶魔',
  '怪物',
  '吸血鬼',
  '降落伞',
  '传送器',
  '古神',
  '钥匙',
  '猫',
  '划艇',
  '死神',
  '火蝠',
  '刺客',
  '被困者',
  '足迹',
  '雕像',
  '血清',
  '年龄',
  '计时',
  '受害者',
  '蛇躯',
  '杰克',
  '灵魂',
  '线索',
]
export function table(s, p, add) {
  const h = s.h
  if (!h.manual || s.bots.includes(p.seat)) return
  const cmd = (label, fn) => add(label, fn, '桌面', { rank: -99 })
  const t = room(s, p.at),
    token = units[h.n]
  for (const k of traits) {
    cmd(stats[k] + '检定', () => check(s, p, k))
    for (const m of [-1, 1]) cmd(stats[k] + (m === 1 ? ' +1' : ' −1'), () => adjust(s, p, k, m))
  }
  for (let i = 1; i <= 8; i++) cmd('掷 ' + i + ' 枚骰子', () => roll(s, i, '剧本掷骰'))
  for (const label of [token, '时间', '任务', '伤害']) {
    for (const m of [1, -1])
      if ((h.counters[label] || 0) + m >= 0)
        cmd(label + (m === 1 ? ' +1' : ' −1'), () => {
          h.counters[label] = (h.counters[label] || 0) + m
          log(s, label + ' · ' + h.counters[label])
        })
  }
  if (h.units.length < 40)
    for (const k of [token, '怪物', '物品', '目标'])
      cmd('在本房间放置' + k, () => {
        h.units.push({ at: t.id, label: k + ' ' + ++h.sequence, stun: false })
        log(s, '在' + name(t.id) + '放置' + k)
      })
  const choose = (title, kind, ids, labels = []) => ask(s, p, 'table', title, { kind, ids, labels })
  const editable = h.units.map((_, i) => i).filter((i) => !h.units[i].kind)
  if (editable.length)
    cmd('移动、翻面或移除标记', () =>
      choose(
        '选择标记',
        'unit',
        editable,
        editable.map((i) => h.units[i].label + ' · ' + name(h.units[i].at)),
      ),
    )
  cmd('按剧本移动', () =>
    choose(
      '选择房间',
      'move',
      s.board.filter((t) => !t.gone).map((t) => t.id),
    ),
  )
  if (s.decks.room.length)
    cmd('查找缺少的房间', () => choose('按剧本补设房间', 'bring', [...s.decks.room].sort()))
  for (const key of ['item', 'omen'])
    cmd('按剧本抽取' + (key === 'item' ? '物品' : '预兆'), () => take(s, p, key))
  if (!p.bad && [5, 6, 27, 30].includes(h.n)) cmd('按规则转化', () => convert(s, p))
  cmd('标记秘密位置', () =>
    choose(
      '只有自己可见',
      'secret',
      s.board.map((t) => t.id),
    ),
  )
  if (!s.proposal) cmd('提议结算', () => ask(s, p, 'results', '勾选获胜座位，再发起全桌确认', { w: [] }))
}
export function tableDecision(s, p, b, add) {
  const h = s.h
  const opt = (label, fn) =>
    add(
      label,
      () => {
        s.queue.shift()
        fn()
      },
      '选择',
    )
  const cancel = () => opt('取消', () => {})
  if (b.type === 'table') {
    b.ids.forEach((id, i) =>
      opt(b.labels[i] || name(id), () => {
        if (b.kind === 'move') arrive(s, p, room(s, id))
        if (b.kind === 'secret') p.hint = '秘密标记 · ' + name(id)
        if (b.kind === 'bring') {
          if (bring(s, id)) log(s, '放置了' + name(id))
          else log(s, '暂时没有合法位置')
        }
        if (b.kind === 'unit') ask(s, p, 'unit', '选择操作 · ' + h.units[id].label, { i: id })
      }),
    )
    cancel()
  } else if (b.type === 'unit') {
    const u = h.units[b.i]
    opt('移除', () => h.units.splice(b.i, 1))
    opt('翻面', () => {
      u.stun = !u.stun
    })
    for (const t of s.board)
      if (!t.gone)
        opt('移到' + name(t.id), () => {
          u.at = t.id
        })
    cancel()
  } else if (b.type === 'results') {
    for (const seat of s.order)
      opt((b.w.includes(seat) ? '✓ ' : '○ ') + seat + ' 号', () => {
        b.w = b.w.includes(seat) ? b.w.filter((i) => i !== seat) : [...b.w, seat]
        s.queue.unshift(b)
      })
    opt('确认并发起投票', () => {
      s.proposal = { w: b.w, by: p.seat, ok: [p.seat] }
      log(s, '提出剧本结局，等待其他真人确认')
      if (s.order.every((i) => i === p.seat || s.bots.includes(i))) finish(s, b.w, '同桌按剧本确认了结局')
    })
    cancel()
  }
}
export function vote(s, p, add) {
  const x = s.proposal
  if (!x || s.bots.includes(p.seat) || x.ok.includes(p.seat)) return
  add(
    '同意结局',
    () => {
      x.ok.push(p.seat)
      if (s.order.every((i) => s.bots.includes(i) || x.ok.includes(i))) finish(s, x.w, '全体真人确认了结局')
    },
    '结局',
  )
  add(
    '继续游戏',
    () => {
      s.proposal = null
      log(s, '已撤回结算')
    },
    '结局',
  )
}
