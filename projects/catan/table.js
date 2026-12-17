import { shape, costs, labels, goods, sum, enough, stock, sites, victims, player, rates } from './board.js'
import { glyph, img, nameOf, piece, resource, icon, btn, die } from './ui.js'
import { mapView } from './map.js'
import { panels, proposals, keyStrip } from './panels.js'

const phases = {
  map: '选择开局',
  village: '放置村庄',
  link: '铺设道路',
  roll: '掷骰生产',
  action: '交易与建造',
  discard: '等待弃牌',
  robber: '移动强盗',
  steal: '选择对手',
  free: '道路建设',
  done: '对局结算',
}
function roster(v) {
  const s = v.data
  return (
    '<aside><section class="panel players"><h3>岛上玩家<small>目标 10 分</small></h3>' +
    s.players
      .map((p) => {
        const id = p.seat,
          active = id === s.turn,
          me = id === v.me.seat
        const mark = id === s.main ? 1 : id === s.second ? 2 : 0
        return btn(
          'player:' + id,
          '<span class="seal">' +
            img(piece(s, id), '', 'house') +
            '</span><span class="stats"><b>' +
            (v.players.find((person) => person.seat === id)?.bot ? '<i class="botLabel">AI</i> ' : '') +
            nameOf(v, id) +
            (me ? ' <i>我</i>' : '') +
            '</b><small>' +
            img('res_back', '资源卡') +
            p.count +
            img('dev_back', '发展卡') +
            p.backs +
            '<span class="' +
            (s.longest === id ? 'won' : '') +
            '">' +
            glyph('road') +
            p.length +
            '</span><span class="' +
            (s.army === id ? 'won' : '') +
            '">' +
            glyph('army') +
            p.army +
            '</span></small></span>' +
            (mark && s.second ? img('token_paired_p' + mark, mark === 1 ? '主' : '副', 'marker') : '') +
            '<span class="vp">' +
            glyph('point') +
            (me ? s.mine.points : p.points) +
            '</span>',
          'row' + (active ? ' active' : ''),
        )
      })
      .join('') +
    '</section><section class="panel supply"><h3>银行<small>发展卡 ' +
    s.deck +
    '</small></h3><div>' +
    s.bank
      .map((n, i) => btn('res:' + i, icon(i) + '<b>' + n + '</b>', '', true, goods[i] + '库存'))
      .join('') +
    '</div></section><section class="panel legendPanel"><h3>地图图例<small>点击看说明</small></h3>' +
    keyStrip(v) +
    '</section></aside>'
  )
}
function hand(s) {
  const m = s.mine
  if (!m) return '<footer class="watch">旁观中 · 仅显示公开信息</footer>'
  const n = m.dev.length + m.fresh.length
  return (
    '<footer>' +
    m.hand
      .map((count, i) =>
        btn(
          'res:' + i,
          resource(i) + '<b>' + goods[i] + '</b><em>' + count + '</em>',
          'handCard' + (!count ? ' zero' : ''),
        ),
      )
      .join('') +
    btn(
      'hand',
      img('dev_back') + '<b>发展卡</b><em>' + n + '</em>',
      'handCard devCard' + (m.dev.some((c) => c < 4) && !s.played ? ' ready' : ''),
    ) +
    '</footer>'
  )
}
function buildMenu(v, enabled) {
  const s = v.data,
    m = s.mine,
    seat = v.me.seat
  const left = stock(s, seat)
  const options = Object.keys(costs)
    .map((k) => {
      const dev = k === 'dev',
        count = dev ? s.deck : left[k]
      const avail = enabled && count > 0 && enough(m.hand, costs[k]) && (dev || sites(s, seat, k).length)
      const symbol = dev ? 'dev_back' : piece(s, seat, k)
      return btn(
        'build:' + k,
        img(symbol) +
          '<span>' +
          labels[k] +
          '<small> ' +
          count +
          '</small></span><span class="price">' +
          costs[k].map((n, i) => (n ? icon(i) + (n > 1 ? '×' + n : '') : '')).join('') +
          '</span>',
        'builder',
        avail,
      )
    })
    .join('')
  return '<div class="buildGrid">' + options + '</div>'
}
function locationSummary(s, kind, at) {
  const { points, edges } = shape(s)
  const vertex = kind === 'settlement' || kind === 'city'
  const ids = vertex ? points[at].tiles : kind === 'road' ? edges[at].tiles : [at]
  const text = ids.map((i) =>
    s.numbers[i] ? goods[s.land[i]] + ' ' + s.numbers[i] + (s.robber === i ? '（封锁）' : '') : '沙漠',
  )
  if (vertex) {
    const port = s.ports.find((p) => edges[p.edge].ends.includes(at))
    if (port) text.push(port.kind === 5 ? '通用港 3∶1' : goods[port.kind] + '港 2∶1')
    const pips = sum(ids.map((i) => (s.numbers[i] ? 6 - Math.abs(7 - s.numbers[i]) : 0)))
    text.push('共 ' + pips + ' 个概率点')
  }
  return text.join(' · ')
}
function status(v, ui) {
  const {
      data: s,
      me: { seat },
    } = v,
    m = s.mine
  const me = seat && seat === s.turn,
    can = v.canAct && me
  const fixed = s.players.length <= 4
  const forced = { village: 'settlement', link: 'road', free: 'road', robber: 'robber' }[s.phase]
  const placing = forced || ui.build
  const big = (cmd, t, ok = true) => btn(cmd, t, 'gold wide', ok)
  const help = (t) => '<p class="hint">' + t + '</p>'
  const heading = (t) => '<h2>' + t + '</h2>'
  if (v.status !== 'active' || s.winner)
    return (
      heading(s.winner ? nameOf(v, s.winner) + ' 获胜' : '对局已结束') +
      help(s.winner ? '取得 ' + player(s, s.winner).points + ' 胜利点' : '本局已中止') +
      (s.winner ? help('点击玩家查看本局发展卡与得分。') : '') +
      big('back', '返回房间')
    )
  if (s.phase === 'map') {
    const host = v.canAct && seat > 0 && seat === v.hostSeat
    const chooser =
      host && fixed
        ? '<label class="starter">先手（年长者）<select aria-label="先手玩家">' +
          s.players
            .map(
              (p) =>
                '<option value="' +
                p.seat +
                '"' +
                (p.seat === (ui.first ?? seat) ? ' selected' : '') +
                '>' +
                nameOf(v, p.seat) +
                '</option>',
            )
            .join('') +
          '</select></label>'
        : ''
    return (
      img('cover', '卡坦岛', 'cover', 'boot') +
      help(s.players.length + ' 人 · ' + (fixed ? '标准版图' : '配对回合') + ' · 10 分获胜') +
      (host
        ? chooser +
          big('start:fixed', '新手开局') +
          help(fixed ? '按图摆好村庄和道路，直接开始。' : '固定布局，自动掷骰定先手。') +
          btn('start:random', '随机开局', 'wide') +
          help('随机地形与港口，掷骰定先手，轮流选址。')
        : heading(v.hostSeat ? '等待房主选择开局' : '请房主入座后开局'))
    )
  }
  if (s.phase === 'discard')
    return (
      heading('掷出 7 点') +
      (m?.discard
        ? big('discard', '选择弃掉 ' + m.discard + ' 张牌', v.canAct)
        : help('等待其他玩家完成弃牌'))
    )
  const title = heading(
    (me ? '你的' : nameOf(v, s.turn) + '的') + (s.second && s.turn === s.second ? '副回合' : '回合'),
  )
  if (!can)
    return (
      title +
      help(phases[s.phase]) +
      (s.phase === 'action' && s.main === s.turn && v.canAct
        ? btn('trade', glyph('trade') + ' 向对方报价', 'wide', sum(m.hand) > 0)
        : '')
    )
  if (placing) {
    const pick = ui.at >= 0
    const name =
      placing === 'robber' ? '移动强盗' : placing === 'city' ? '升级城市' : '建造' + labels[placing]
    const hint =
      {
        village: (s.remaining > s.players.length ? '首轮' : '次轮') + ' · 选择高亮的交点',
        link: '选择刚放置的村庄旁的一条边',
        free: '免费修路 · 还可修 ' + s.free + ' 段',
        robber: '请选择另一块地形',
      }[s.phase] || '在地图上选择高亮位置'
    return (
      heading(name) +
      help(pick ? locationSummary(s, placing, ui.at) : hint) +
      big('place', pick ? '确认' + name : '请在版图上选择', pick) +
      (!forced
        ? btn('cancel', '取消建造', 'wide')
        : s.phase === 'free' && s.mayStop
          ? btn('finishRoads', '放弃第二段免费道路', 'wide')
          : '')
    )
  }
  if (s.phase === 'steal')
    return (
      heading('选择抽牌对象') +
      victims(s)
        .map((id) => big('steal:' + id, nameOf(v, id) + ' · ' + player(s, id).count + ' 张'))
        .join('')
    )
  if (s.phase === 'roll')
    return (
      title +
      big('roll', die(3) + die(5) + ' 掷骰子') +
      help('掷两枚骰子，所有玩家同时生产。') +
      (!s.played && m.dev.some((c) => c < 4) ? btn('hand', '掷骰前打牌', 'wide') : '')
    )
  const possible = rates(s, seat).some((n, i) => n <= m.hand[i] && s.bank.some((v, k) => v && k !== i))
  return (
    title +
    (s.second && s.turn === s.second ? help('副回合可与银行交易、建造或出牌。') : '') +
    '<div class="trades">' +
    btn('bank', '海上贸易', '', possible) +
    btn('trade', '玩家交易', '', s.turn === s.main && sum(m.hand) > 0) +
    '</div>' +
    buildMenu(v, true) +
    big('end', '结束回合')
  )
}
export function table(v, ui) {
  const s = v.data,
    m = s.mine,
    active = v.status === 'active'
  const controls =
    btn('sound', glyph(ui.mute ? 'mute' : 'sound'), 'tool', true, ui.mute ? '打开音效' : '关闭音效') +
    btn('log', glyph('log') + '<span>日志</span>', 'tool', true, '日志') +
    btn('guide:0', glyph('guide') + '<span>指南</span>', 'tool', true, '指南') +
    btn('back', glyph('exit') + '<span>回房</span>', 'tool', true, '回房')
  const role = !m
    ? '旁观中'
    : !active
      ? '已结束'
      : !v.canAct
        ? '只读'
        : s.turn === v.me.seat
          ? '轮到你'
          : s.phase === 'map'
            ? '准备开局'
            : nameOf(v, s.turn) + ' 行动'
  const dice = s.roll.map(die).join('')
  const mobile = btn('roster', glyph('people') + ' ' + s.players.length, 'tool mobile')
  return (
    '<nav><h1>卡坦岛</h1><div class="round">' +
    (s.round ? '第 ' + s.round + ' 回合' : '开局准备') +
    '</div><span class="current">' +
    role +
    '</span><div class="navTools">' +
    mobile +
    controls +
    '</div></nav>' +
    '<section class="desk">' +
    roster(v) +
    mapView(s, ui, v.canAct && active && s.turn === v.me.seat) +
    '<article><div class="smallLegend">' +
    keyStrip(v) +
    '</div><section class="panel actions">' +
    (dice ? '<div class="roll">' + dice + '<b>' + sum(s.roll) + ' 点</b></div>' : '') +
    status(v, ui) +
    (active && v.canAct && s.phase === 'action' ? proposals(v) : '') +
    (active && !v.canAct && m ? '<p>当前设备只有查看权限</p>' : '') +
    '</section>' +
    (s.history.length
      ? '<section class="panel feed">' +
        btn('log', '最近动态　›', 'feedTitle') +
        s.history
          .slice(0, 4)
          .map((t) => '<p>' + t + '</p>')
          .join('') +
        (m?.notice ? '<p class="private">仅自己可见 · ' + m.notice + '</p>' : '') +
        '</section>'
      : '') +
    '</article>' +
    hand(s) +
    '</section>' +
    (ui.modal === 'roster'
      ? '<div class="shade"><section class="dialog mobileRoster"><header><h2>玩家与库存</h2>' +
        btn('close', glyph('close'), 'tool') +
        '</header>' +
        roster(v) +
        '</section></div>'
      : panels(v, ui))
  )
}
