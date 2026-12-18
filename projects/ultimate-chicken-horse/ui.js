import { items, maps, modes, animals } from './world.js'
import { skinURL, mapURL, itemURL } from './render.js'
export const $ = (id) => document.getElementById(id)
export const icons = {
  signal: 'M4 20v-2m5 2v-6m5 6V9m5 11V4',
  sound: 'M11 4 5 9H2v6h3l6 5z M15 8q4 4 0 8M18 5q7 7 0 14',
  silent: 'M11 4 5 9H2v6h3l6 5z M16 9l6 6m0-6-6 6',
  exit: 'M14 5V3H4v18h10v-2M10 12h12m-5-5 5 5-5 5',
  settings: 'M3 6h5m4 0h9M3 12h11m4 0h3M3 18h3m4 0h11M8 4v4m8 2v4m-8 2v4',
  all: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  left: 'M19 5 7 12l12 7z',
  right: 'M5 5l12 7-12 7z',
  up: 'M5 17l7-12 7 12z',
  down: 'M5 7l7 12 7-12z',
  turnLeft: 'M9 3 3 9l6 6M3 9h11a7 7 0 0 1 0 14',
  turnRight: 'm15 3 6 6-6 6m6-6H10a7 7 0 0 0 0 14',
  jump: 'M9 17v-6H4l8-8 8 8h-5v6zM9 21h6',
  dash: 'm4 6 6 6-6 6m9-12 6 6-6 6',
  crouch: 'M4 19h16M6 8l6 6 6-6',
  note: 'M9 17V5l11-2v12M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0m11-2a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  wide: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
  follow: 'M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M12 2v5m0 10v5M2 12h5m10 0h5',
  check: 'm4 12 5 5L20 6',
}
export const icon = (name) =>
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + icons[name] + '"/></svg>'
export const photo = (src, alt = '') => '<img src="' + src + '" alt="' + alt + '">'
export const escape = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
export const mini = (id, text) => '<button class="mini" id="' + id + '">' + text + '</button>'
let timeout
export function toast(t) {
  $('notice').textContent = t
  $('notice').hidden = false
  clearTimeout(timeout)
  timeout = setTimeout(() => ($('notice').hidden = true), 2200)
}
export const dialog = $('dialog')
export function popup(title, content) {
  dialog.innerHTML = '<button class="close" aria-label="关闭">✕</button><h2>' + title + '</h2>' + content
  dialog.querySelector('.close').onclick = () => dialog.close()
  dialog.showModal()
}
export function help(touch) {
  popup(
    '派对怎么玩？',
    '<p><b>① 抢一件道具</b><br>抢到就归你。两人局每轮开两盒，创意背包允许重选。</p>' +
      (touch
        ? '<p><b>② 铺路，或者挖坑</b><br>点赛场或拖动物件预览。用四个箭头逐格微调，弯箭头旋转，位置合适再点放置。红色区域禁止建造。</p>' +
          '<p><b>③ 跑到红旗</b><br>左手按住方向，左右滑动换向，松开停下。点冲刺切换快跑，再点恢复走路。右手轻点小跳、长按大跳，贴墙再跳可蹬墙。按住方向上滑或下滑可调整滑墙速度。按住下蹲钻过低处，音符键可以跳舞。竖屏可切换全景和跟随。</p>'
        : '<p><b>② 铺路，或者挖坑</b><br>移动鼠标预览，单击放置。Q / E 旋转，红色区域禁止建造。炸弹能拆掉已放下的物件。</p>' +
          '<p><b>③ 跑到红旗</b><br>A / D 或方向键移动，Shift 冲刺，空格短按小跳、长按大跳。贴墙再跳可蹬墙，上下键调整滑墙速度，下键蹲伏，R 跳舞。</p>') +
      '<p><b>④ 别让所有人都通过</b><br>经典派对全过或全灭没有常规分。通关 +1，第一 +0.2，三人以上独享 +0.6，带金币过关 +0.6，陷阱击杀 +0.2。多人达标会加赛 60 秒。</p><p>点击信号图标或按 I 查看本局延迟。绘制从按键或触屏算到角色首次移动，确认视图包含联网与服务器处理时间。数据只留在当前页面。</p>',
  )
}
export function lobby(s, p, v, config, can, host) {
  const skin = p?.skin ?? 0,
    page = Math.floor(skin / 8) * 8
  $('lineup').innerHTML = s.players
    .map(
      (q, i) =>
        '<div class="actor ' +
        (p === q ? 'mine' : '') +
        '">' +
        photo(skinURL(q.skin)) +
        '<small>' +
        (p === q
          ? '你 · ' + animals[q.skin]
          : q.bot
            ? '电脑 · ' + animals[q.skin]
            : escape(v.players[i].name)) +
        '</small></div>',
    )
    .join('')
  $('animal').textContent = p ? animals[skin] : '旁观'
  const group = [0, 2, 4, 6].map((i) => (page + i + (skin % 2)) % 30)
  $('animals').innerHTML =
    group
      .map(
        (i) =>
          '<button title="' +
          animals[i] +
          '" data-skin="' +
          i +
          '" class="' +
          (i === skin ? 'selected' : '') +
          '">' +
          photo(skinURL(i), animals[i]) +
          '</button>',
      )
      .join('') +
    '<button id="more" title="全部角色" aria-label="全部角色">' +
    icon('all') +
    '</button>'
  const map = p?.vote >= 0 ? p.vote : config.map
  $('votes').textContent =
    (s.players.filter((q) => q.vote === map).length || '0') + ' 票  ·  ' + (map + 1) + ' / ' + maps.length
  $('map').querySelector('img').src = mapURL(map)
  $('map').querySelector('span').textContent = maps[map].name
  for (const el of $('setup').querySelectorAll('button')) el.disabled = !can
  $('go').disabled = !host
  $('go').textContent = !can ? '旁观中' : host ? '开始派对' : '等待房主开始'
  $('rules').innerHTML =
    '<span>' +
    modes[config.mode] +
    '</span><small>' +
    config.target +
    ' 分 · ' +
    config.rounds +
    ' 回合</small><i>' +
    icon('settings') +
    '</i>'
}
export function chooser(type, current) {
  const isMap = type === 'map'
  popup(
    isMap ? '关卡投票' : '选择角色',
    '<div class="choices">' +
      (isMap ? maps : animals)
        .map(
          (v, i) =>
            '<button data-' +
            type +
            '="' +
            i +
            '" class="choice ' +
            (isMap ? 'map ' : '') +
            (i === current ? 'selected' : '') +
            '" title="' +
            (isMap ? v.name : v) +
            '">' +
            (isMap ? photo(mapURL(i)) + '<span>' + v.name + '</span>' : photo(skinURL(i), v)) +
            '</button>',
        )
        .join('') +
      '</div>',
  )
}
export function settings(config, p, host) {
  const select = (key, title, list, v = config[key]) =>
    '<label>' +
    title +
    '<select name="' +
    key +
    '">' +
    list
      .map((x) => {
        const [value, name] = Array.isArray(x) ? x : [x, x]
        return '<option value="' + value + '" ' + (value === v ? 'selected' : '') + '>' + name + '</option>'
      })
      .join('') +
    '</select></label>'
  const values = Array.from({ length: 10 }, (_, i) => [(i + 1) * 10, (i + 1) * 10 + '%'])
  popup(
    '派对规则',
    (host
      ? select(
          'mode',
          '模式',
          modes.map((m, i) => [i, m]),
        ) +
        select('target', '获胜分数', [3, 5, 7, 10, 15, 20]) +
        select('rounds', '回合上限', [1, 3, 5, 8, 12]) +
        select('seconds', '跑图秒数', [15, 30, 45, 60, 90, 120, 300]) +
        select('gravity', '重力', [
          [0.7, '低'],
          [1, '标准'],
          [1.3, '高'],
        ]) +
        select('jumps', '跳跃次数', [
          [0, '单跳'],
          [1, '二段跳'],
          [2, '三段跳'],
        ])
      : '<p>房主设置本局规则，你可以调整自己的分数倍率。</p>') +
      select('hand', '我的分数倍率', values, p.hand) +
      '<button class="primary" id="save">确认</button>',
  )
}
export function draftCards(s, p, can, swap = false) {
  return (
    '<div class="cards">' +
    s.box
      .map((k, i) => {
        const owner = s.mode !== 3 && s.players.find((q) => q.pick === i)
        const disabled = owner || !can || (!swap && p.pick >= 0)
        return (
          '<button data-slot="' +
          i +
          '" title="' +
          items[k].hint +
          '" class="card ' +
          (p?.pick === i ? 'chosen' : owner ? 'taken' : '') +
          '" ' +
          (disabled ? 'disabled' : '') +
          '>' +
          photo(itemURL(k)) +
          '<small>' +
          items[k].name +
          '</small>' +
          (owner ? '<b>' + (owner === p ? '已抢到' : animals[owner.skin] + '抢到') + '</b>' : '') +
          '</button>'
        )
      })
      .join('') +
    '</div>'
  )
}
export function overlay(s, p, can, names) {
  const title = s.mode === 3 ? '创意背包' : '派对礼盒' + (s.players.length === 2 ? ' · ' + s.pass + '/2' : '')
  if (s.phase === 'draft')
    return (
      '<section class="paper sheet"><h2>' +
      title +
      '</h2><p>' +
      (!can
        ? '正在选道具'
        : p.pick >= 0
          ? '等其他玩家选好…'
          : s.mode === 3
            ? '任选一件道具'
            : '抢一件道具，先到先得！') +
      '</p>' +
      draftCards(s, p, can) +
      '<div id="info">' +
      (p?.pick >= 0 ? items[s.box[p.pick]].hint : '选平台搭路，或用陷阱拦住对手') +
      '</div></section>'
    )
  if (s.phase === 'count')
    return (
      '<div class="countdown">' + (s.sudden ? '突然死亡 · 无限复活' : '准备起跑') + '<b id="digit"></b></div>'
    )
  if (s.phase === 'score' || s.phase === 'end') {
    const end = s.phase === 'end',
      summary = end
        ? s.winners.map((i) => escape(names.get(i))).join(' · ')
        : s.after === 'sudden'
          ? '多人达标或并列，进入 60 秒突然死亡'
          : s.after === 'end'
            ? '胜负已定'
            : '目标 ' + s.target + ' 分 · 第 ' + s.round + ' / ' + s.rounds + ' 回合'
    return (
      '<section class="paper sheet"><h2>' +
      s.label +
      '</h2><p>' +
      summary +
      '</p>' +
      [...s.players]
        .sort((a, b) => b.score - a.score)
        .map(
          (q) =>
            '<div class="result">' +
            photo(skinURL(q.skin)) +
            '<div>' +
            escape(names.get(q.seat)) +
            ' <small>' +
            (q.earn.map(([k, n]) => k + ' +' + Number(((n * q.hand) / 500).toFixed(2))).join('　') ||
              '本轮无得分') +
            '</small><progress max="' +
            s.target +
            '" value="' +
            q.score / 100 +
            '"></progress></div><strong>' +
            q.score / 100 +
            '</strong></div>',
        )
        .join('') +
      (end
        ? '<button class="primary" id="return">返回房间</button>'
        : can
          ? '<button class="primary" id="ready" ' +
            (p.ready ? 'disabled' : '') +
            '>' +
            (p.ready
              ? '等待其他玩家'
              : s.after === 'end'
                ? '查看冠军'
                : s.after === 'sudden'
                  ? '进入加时'
                  : '下一回合') +
            '</button>'
          : '') +
      '</section>'
    )
  }
  return ''
}
