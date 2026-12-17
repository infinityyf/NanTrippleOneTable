import {
  player,
  shape,
  types,
  goods,
  costs,
  labels,
  blank,
  enough,
  sum,
  rates,
  cards,
  terrain,
  stock,
} from './board.js'
import { glyph, img, resource, cardFace, nameOf, icon, piece, btn, sums } from './ui.js'

const explanations = {
  settlement: '建在交点上，值 1 分。相邻地块掷中时，每块产出 1 张资源卡。',
  city: '由村庄升级而成，值 2 分。相邻地块掷中时，每块产出 2 张资源卡。',
  road: '沿地块边缘修建，可连接新的建造位置。连续道路达到 5 段可争夺最长道路。',
  robber: '封锁所在的地块。掷出 7 点或打出骑士时移动它，并从相邻对手手中随机抽取 1 张资源卡。',
}
const mapKeys = ['settlement', 'city', 'road', 'robber']
const keyLabel = (k) => (k === 'robber' ? '强盗' : labels[k])
const keyImage = (s, seat, k) => (k === 'robber' ? 'token_robber' : piece(s, seat, k))
export function keyStrip(v) {
  const s = v.data,
    id = v.me.seat ?? s.players[0].seat
  return btn(
    'legend',
    mapKeys.map((k) => '<span>' + img(keyImage(s, id, k)) + keyLabel(k) + '</span>').join(''),
    'mapKeys',
    true,
    '查看地图图例',
  )
}
function explain(name, title, desc) {
  return '<div class="explanation">' + img(name) + '<div><b>' + title + '</b>' + note(desc) + '</div></div>'
}
function legend(v) {
  const s = v.data,
    seat = v.me.seat ?? s.players[0].seat
  return (
    note('房屋和道路的颜色对应各位玩家。点版图上的标记可查看详情。') +
    mapKeys.map((k) => explain(keyImage(s, seat, k), keyLabel(k), explanations[k])).join('') +
    explain('port_2to1_grain', '资源港', '在任一金色连线端点建村后，用 2 张港口指定的资源换 1 张其他资源。') +
    explain('port_3to1_generic', '通用港', '在任一金色连线端点建村后，用任意 3 张相同的资源换 1 张其他资源。')
  )
}
const text = [
  '移动强盗并随机抽取相邻对手的 1 张资源卡。不触发弃牌。已打出的骑士计入最大军队。',
  '免费修建最多两段合法道路。修完第一段后可放弃第二段。',
  '指定一种资源，其他玩家必须交出手中全部该类资源。',
  '从银行任选两张资源卡，可以相同，当回合可用。',
]
const detail = (title, body) =>
  '<div class="shade"><section class="dialog" role="dialog" aria-modal="true" aria-label="' +
  title +
  '"><header><h2>' +
  title +
  '</h2>' +
  btn('close', glyph('close'), 'tool', true, '关闭') +
  '</header>' +
  body +
  '</section></div>'
const note = (t) => '<p class="hint">' + t + '</p>'
const primary = (cmd, t, ok = true) => btn(cmd, t, 'gold wide', ok)
const group = (title, content) => '<h3>' + title + '</h3>' + content

export function proposals(v) {
  const {
    me: { seat },
    data: s,
  } = v
  const visible = s.offers.filter(
    (o) => o.from === seat || ((!o.to || o.to === seat) && !o.declined.includes(seat)),
  )
  return visible
    .map((o) => {
      const own = o.from === seat
      return (
        '<div class="bid"><b>' +
        (own ? '我的报价' : nameOf(v, o.from) + ' 的报价') +
        '</b><div class="terms">' +
        sums(o.give) +
        '<em>换</em>' +
        sums(o.take) +
        '</div>' +
        (own
          ? btn('reject:' + o.id, '撤回', 'plain', v.canAct)
          : btn('accept:' + o.id, '接受', 'gold', v.canAct && !!s.mine && enough(s.mine.hand, o.take)) +
            btn('reject:' + o.id, '拒绝', 'plain', v.canAct)) +
        '</div>'
      )
    })
    .join('')
}
function counter(ui, field, limits, total = Infinity, exclude = blank()) {
  const list = ui[field]
  return (
    '<div class="counter">' +
    goods
      .map(
        (name, i) =>
          '<div>' +
          resource(i) +
          '<b>' +
          name +
          '</b><small>可选 ' +
          limits[i] +
          '</small><span>' +
          btn('delta:' + field + ':' + i + ':-1', '−', '', list[i] > 0, '减少' + name) +
          '<strong>' +
          list[i] +
          '</strong>' +
          btn(
            'delta:' + field + ':' + i + ':1',
            '＋',
            '',
            !exclude[i] && list[i] < limits[i] && sum(list) < total,
            '增加' + name,
          ) +
          '</span></div>',
      )
      .join('') +
    '</div>'
  )
}
function hand(v) {
  const s = v.data,
    m = s.mine
  const play = v.canAct && s.turn === v.me.seat && !s.played && ['action', 'roll'].includes(s.phase)
  const list = m.dev.concat(m.fresh)
  return (
    note('每回合最多打出 1 张，掷骰前也能使用。胜利点卡自动保密，自己回合达 10 分时亮出。') +
    (m.notice ? note('私人记录 · ' + m.notice) : '') +
    (list.length
      ? '<div class="deck">' +
        list
          .map((c, i) => {
            const fresh = i >= m.dev.length
            const reason =
              c >= 4
                ? '已计入个人分数'
                : fresh
                  ? '下回合可用'
                  : s.played
                    ? '本回合已出牌'
                    : play
                      ? '打出' + cards[c]
                      : '等待出牌时机'
            return (
              '<section>' +
              cardFace(c) +
              btn('card:' + c, reason, 'wide', play && !fresh && c < 4) +
              '</section>'
            )
          })
          .join('') +
        '</div>'
      : note('还没有发展卡。购买需要羊毛、小麦、矿石各 1 张。'))
  )
}
function bank(v, ui) {
  const s = v.data,
    prices = rates(s, v.me.seat)
  const row = (field, options) =>
    '<div class="choice">' +
    goods
      .map((g, i) => {
        const giving = field === 'giveId',
          ok = giving ? s.mine.hand[i] >= prices[i] : i !== ui.giveId && s.bank[i] > 0
        return btn(
          'select:' + field + ':' + i,
          resource(i) + g + '<small>' + options(i) + '</small>',
          ui[field] === i ? 'picked' : '',
          ok,
        )
      })
      .join('') +
    '</div>'
  return (
    note('已采用你拥有的最佳汇率。每次可换取一种不同的资源。') +
    group(
      '付出',
      row('giveId', (i) => '持有 ' + s.mine.hand[i] + ' · ' + prices[i] + '∶1'),
    ) +
    group(
      '换入',
      row('takeId', (i) => '余 ' + s.bank[i]),
    ) +
    primary(
      'exchange',
      ui.giveId >= 0 && ui.takeId >= 0
        ? '用 ' + prices[ui.giveId] + ' 张' + goods[ui.giveId] + '换 1 张' + goods[ui.takeId]
        : '选择两种资源',
      ui.giveId >= 0 && ui.takeId >= 0 && ui.giveId !== ui.takeId,
    )
  )
}
function domestic(v, ui) {
  const {
    data: s,
    me: { seat },
  } = v
  const me = s.turn === seat
  const recipients = me ? [0, ...s.players.map((p) => p.seat).filter((i) => i !== seat)] : [s.turn]
  return (
    proposals(v) +
    '<div class="tabs">' +
    recipients
      .map((i) => btn('select:to:' + i, i ? nameOf(v, i) : '所有玩家', i === ui.to ? 'picked' : ''))
      .join('') +
    '</div>' +
    group('我付出', counter(ui, 'give', s.mine.hand, Infinity, ui.take)) +
    group('我想要', counter(ui, 'take', blank(s.players.length > 4 ? 24 : 19), Infinity, ui.give)) +
    note('报价对全桌公开，双方不能交换同类资源。对方接受后立即成交。') +
    primary('quote', '发出报价', sum(ui.give) > 0 && sum(ui.take) > 0)
  )
}
export function panels(v, ui) {
  const {
      data: s,
      me: { seat },
    } = v,
    m = s.mine
  const can = v.canAct && seat === s.turn
  switch (ui.modal) {
    case 'bank':
      return detail('海上贸易', bank(v, ui))
    case 'trade':
      return detail('玩家交易', domestic(v, ui))
    case 'hand':
      return detail('我的发展卡', hand(v))
    case 'discard':
    case 'plenty': {
      const drop = ui.modal === 'discard',
        goal = drop ? m.discard : Math.min(2, sum(s.bank))
      return detail(
        drop ? '掷出 7 点 · 弃牌' : '丰收之年',
        note(drop ? '超过 7 张资源牌，必须弃掉一半，向下取整。' : '从银行任选两张，可选择相同的资源。') +
          counter(ui, 'take', drop ? m.hand : s.bank, goal) +
          primary(
            'submit:' + ui.modal,
            (drop ? '确认弃牌' : '领取资源') + '　' + sum(ui.take) + ' / ' + goal,
            goal > 0 && sum(ui.take) === goal,
          ),
      )
    }
    case 'confirm':
      return detail(
        '购买发展卡',
        note('从牌堆暗抽一张，剩余 ' + s.deck + ' 张。本回合不能打出刚买的牌，胜利点卡可以立即获胜。') +
          '<div class="terms">' +
          sums(costs.dev) +
          '</div>' +
          primary('buy', '确认购买', can),
      )
    case 'draw':
      return detail(
        '获得发展卡',
        '<div class="solo draw">' +
          cardFace(ui.id) +
          '</div>' +
          note(
            ui.id >= 4
              ? '仅你可见。已计入个人分数，满足获胜条件时自动亮出。'
              : '仅你可见。从你的下一个回合起可使用。',
          ) +
          primary('close', '收入手牌'),
      )
    case 'card': {
      const k = ui.id
      const choice =
        k === 2
          ? '<div class="choice">' +
            goods
              .map((g, i) => btn('select:resource:' + i, resource(i) + g, ui.resource === i ? 'picked' : ''))
              .join('') +
            '</div>'
          : ''
      return detail(
        cards[k],
        '<div class="solo">' +
          cardFace(k) +
          '</div>' +
          note(text[k]) +
          choice +
          primary('play:' + k, k === 3 ? '选择资源' : '确认打出', can && (k !== 2 || ui.resource >= 0)),
      )
    }
    case 'legend':
      return detail('地图图例', legend(v))
    case 'building':
    case 'road': {
      const i = ui.id,
        road = ui.modal === 'road'
      const kind = road ? 'road' : s.cities[i] ? 'city' : 'settlement'
      const id = road ? s.roads[i] : s.houses[i]
      const owner = id === -1 ? '闲置村庄' : nameOf(v, id) + '的' + labels[kind]
      const extra = id === -1 ? '五人新手局保留的村庄，只占位置，不生产资源。' : explanations[kind]
      const { points, edges } = shape(s)
      const nearby = (road ? edges[i] : points[i]).tiles.map((t) =>
        s.numbers[t]
          ? goods[s.land[t]] + ' ' + s.numbers[t] + ' 点' + (s.robber === t ? '（封锁）' : '')
          : '沙漠',
      )
      const dock = !road && s.ports.find((p) => edges[p.edge].ends.includes(i))
      return detail(
        labels[kind],
        explain(piece(s, id, kind), owner, extra) +
          note('相邻地块　' + nearby.join(' · ')) +
          (dock
            ? btn('port:' + dock.edge, '查看' + (dock.kind === 5 ? '通用' : goods[dock.kind]) + '港', 'wide')
            : ''),
      )
    }
    case 'robber': {
      const i = s.robber
      return detail(
        '强盗',
        explain('token_robber', '当前位置 · ' + terrain[s.land[i]], explanations.robber) +
          note(
            s.numbers[i] ? '即使掷出 ' + s.numbers[i] + ' 点，这块地也暂停生产。' : '沙漠本身不生产资源。',
          ),
      )
    }
    case 'tile': {
      const i = ui.id,
        n = s.numbers[i],
        r = s.land[i]
      return detail(
        terrain[r],
        note(
          (n
            ? '掷出 ' +
              n +
              ' 点时，相邻的每座村庄获得 1 张' +
              goods[r] +
              '，每座城市获得 2 张。产出概率为 ' +
              (6 - Math.abs(7 - n)) +
              ' / 36。'
            : '沙漠没有资源产出。') + (s.robber === i ? '强盗在这里，当前不生产。' : ''),
        ),
      )
    }
    case 'port': {
      const p = s.ports.find((a) => a.edge === ui.id)
      const owners = shape(s)
        .edges[p.edge].ends.map((i) => s.houses[i])
        .filter((id) => id > 0)
      return detail(
        p.kind === 5 ? '通用港' : goods[p.kind] + '港',
        '<div class="solo">' +
          img('port_' + (p.kind === 5 ? '3to1_generic' : '2to1_' + types[p.kind])) +
          '</div>' +
          note(
            '在任一金色连线端点拥有村庄或城市，即可用' +
              (p.kind === 5 ? ' 3 张相同的资源卡' : ' 2 张' + goods[p.kind]) +
              '换取 1 张其他资源卡。',
          ) +
          note('当前使用者 · ' + (owners.length ? owners.map((id) => nameOf(v, id)).join('、') : '暂无')),
      )
    }
    case 'player': {
      const p = player(s, ui.id),
        left = stock(s, p.seat)
      return detail(
        '玩家详情',
        '<h3>' +
          img(piece(s, p.seat), '', 'house') +
          nameOf(v, p.seat) +
          '　' +
          p.points +
          ' 公开胜利点</h3>' +
          note('余下棋子　道路 ' + left.road + '　村庄 ' + left.settlement + '　城市 ' + left.city) +
          note('资源卡 ' + p.count + ' 张　发展卡 ' + p.backs + ' 张') +
          note('最长道路 ' + p.length + ' 段　已用骑士 ' + p.army + ' 张') +
          '<div class="deck">' +
          (p.revealed?.map(cardFace).join('') ?? '') +
          (s.longest === p.seat ? img('award_longest_road', '', 'face', 'detail') : '') +
          (s.army === p.seat ? img('award_largest_army', '', 'face', 'detail') : '') +
          '</div>',
      )
    }
    case 'log':
      return detail('航海日志', '<ol>' + s.history.map((line) => '<li>' + line + '</li>').join('') + '</ol>')
    case 'guide':
      return detail('游戏指南', guide(ui.id))
    case 'res':
      return detail(
        goods[ui.id],
        '<div class="solo">' +
          resource(ui.id) +
          '</div>' +
          note('产地 · ' + terrain[ui.id] + '　银行余 ' + s.bank[ui.id] + ' 张') +
          note(
            '用途 · ' +
              Object.keys(costs)
                .filter((k) => costs[k][ui.id])
                .map((k) => labels[k] + ' × ' + costs[k][ui.id])
                .join('　'),
          ) +
          (m ? note('拥有 ' + m.hand[ui.id] + ' 张，海上贸易汇率 ' + rates(s, seat)[ui.id] + '∶1') : ''),
      )
    default:
      return ''
  }
}
function guide(id) {
  const tabs = ['流程', '造价', '发展卡', '荣誉', '版图']
  const bar =
    '<div class="tabs">' +
    tabs.map((t, i) => btn('guide:' + i, t, id === i ? 'picked' : '')).join('') +
    '</div>'
  if (id === 1)
    return (
      bar +
      '<div class="costCard">' +
      img('card_building_costs', '建造费用', '', 'detail') +
      '</div>' +
      note('每人最多放置 15 条道路、5 座村庄和 4 座城市。升级城市时收回原村庄。')
    )
  if (id === 2)
    return (
      bar +
      '<div class="deck">' +
      cards
        .map(
          (c, i) =>
            '<section>' + cardFace(i) + note(text[i] || '隐藏的 1 胜利点，获胜时自动亮出。') + '</section>',
        )
        .join('') +
      '</div>'
    )
  if (id === 3)
    return (
      bar +
      '<div class="awards">' +
      ['award_longest_road', 'award_largest_army'].map((k) => img(k, '', 'face', 'detail')).join('') +
      '</div>' +
      note(
        '计算连续道路时不能重复使用同一条边。对手的建筑会截断道路，分支不能简单相加。并列时原持有人若仍达标且并列第一则保留，否则等下一位单独领先者。',
      )
    )
  if (id === 4)
    return (
      bar +
      note('标准新手局按下图摆位。三人局移除红色。星标村庄获得周围起始资源。') +
      '<div class="atlas">' +
      img('opening', '标准新手局', '', 'detail') +
      img('island', '地块坐标与港口', '', 'detail') +
      '</div>'
    )
  return (
    bar +
    [
      [
        '目标',
        '在自己的回合率先达到 10 胜利点，立即获胜。村庄 1 分、城市 2 分。荣誉各 2 分，隐藏建筑各 1 分。结束后点玩家可查看发展卡。',
      ],
      [
        '开局',
        '房主选择开局，基础新手局指定年长者先手。随机版图以双骰定先手，平手重掷。顺时针每人放一村一路，再从末位倒序放第二组。第二座村庄周围各产地发 1 张资源。',
      ],
      [
        '生产与强盗',
        '掷骰前后均可打发展卡，每回合至多一张，刚买的须等下回合，胜利点除外。掷出 7 不生产，超过 7 张资源者弃一半，向下取整。随后移动强盗，从相邻对手随机抽 1 张。',
      ],
      [
        '交易与建造',
        '可交替交易、建造和购牌。玩家交易必须有主回合玩家参与。银行通常 4 换 1，通用港 3 换 1，专港对应资源 2 换 1。村庄间至少隔两条边，开局后还要接自己的道路。',
      ],
      [
        '五至六人',
        '主回合结束后，顺时针第三位玩家进行副回合，可建造、购牌、打发展卡或与银行交易，无需掷骰，不能与玩家交易。之后两枚标记一起顺移。',
      ],
    ]
      .map(([k, t]) => group(k, note(t)))
      .join('')
  )
}
