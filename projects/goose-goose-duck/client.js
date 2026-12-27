import host from '/config.js'
import { goal, hint } from './ui.js'
import { connect } from './sdk/client.js'
import { asset, hasAsset } from './sdk/resources.js'
import { createGameLogger } from './sdk/log.js'
import {
  modes,
  roles,
  roleName,
  factions,
  eligible,
  defaults,
  colors,
  monsters,
  social,
  icon,
  tasks,
} from './catalog.js'
import { area, maps, nearest } from './maps.js'
import { paint, drawMap, prepare, resetCamera } from './scene.js'
const $ = (q) => document.querySelector(q),
  dialog = $('dialog'),
  page = $('#page'),
  world = $('#world'),
  chat = $('#messages')
const esc = (v) =>
  String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
let snap,
  v,
  me,
  can,
  config,
  modal = '',
  prev = '',
  online = true,
  lastChat = '',
  timer,
  pending = false,
  folded = false
const nickname = (id) => snap.players.find((p) => p.seat === id)?.name || id + '号'
const title = (id) => esc(nickname(id))
const sprite = (color) => asset('play/colors/' + color + '.png')
const mapPic = (i) => asset('detail/maps/' + i + (i >= 4 && i <= 9 ? '.png' : '.webp'))
const pic = (r, cls = 'role') => {
  const path = 'play/roles/' + r + '.png'
  const src = hasAsset(path)
    ? asset(path)
    : sprite({ 鸭: 'dark_red', 鹅: 'white', 中立: 'purple' }[factions[r]] || 'yellow')
  return `<img class="${cls}" src="${src}" alt="">`
}
function toast(msg) {
  clearTimeout(timer)
  $('#toast').textContent = msg
  timer = setTimeout(() => ($('#toast').textContent = ''), 3000)
}
// Keep the pressed button connected across live snapshots. A different
// action must get a new node so pointerup cannot activate a changed target.
function patchControls(parent, next) {
  const old = [...parent.childNodes]
  const fresh = [...next.childNodes]
  for (let i = 0; i < Math.max(old.length, fresh.length); i++) {
    const a = old[i], b = fresh[i]
    if (!a) parent.append(b)
    else if (!b) a.remove()
    else if (a.isEqualNode(b)) continue
    else if (a.nodeType !== 1 || a.nodeName !== b.nodeName || a.dataset.do !== b.dataset.do) {
      a.replaceWith(b)
    } else {
      for (const name of a.getAttributeNames()) {
        if (name !== 'aria-busy' && !b.hasAttribute(name)) a.removeAttribute(name)
      }
      for (const { name, value } of b.attributes) {
        if (a.getAttribute(name) !== value) a.setAttribute(name, value)
      }
      patchControls(a, b)
    }
  }
}
function html(el, body, live = '') {
  const context = live && [snap.matchId, me, v.phase, can, v.self?.dead, live].join(':')
  if (el.source === body && el.context === context) return
  if (context && el.context === context) {
    const template = document.createElement('template')
    template.innerHTML = body
    patchControls(el, template.content)
  } else el.innerHTML = body
  el.source = body
  el.context = context
}
function modalView(kind, title, body) {
  modal = kind
  $('dialog header b').textContent = title
  const live = kind === 'puzzle' ? 'puzzle:' + v.self.puzzle.opened
    : ['selectAction', 'sab'].includes(kind) ? kind : ''
  html($('dialog article'), body, live)
  if (!dialog.open) {
    stop()
    dialog.showModal()
    dialog.scrollTop = 0
  }
}
function close() {
  const was = modal
  modal = ''
  dialog.close()
  if (was === 'puzzle' && v.self?.puzzle) send({ type: 'cancel' })
}
$('#close').onclick = close
dialog.oncancel = (e) => {
  e.preventDefault()
  close()
}
function button(key, text, cls = '', disabled = false) {
  return `<button data-do="${esc(key)}" class="${cls}" ${disabled ? 'disabled' : ''}>${text}</button>`
}
const list = (values, selected, format) =>
  values.map((x) => `<option value="${x}" ${selected === x ? 'selected' : ''}>${format(x)}</option>`).join('')
const roleCard = (r) =>
  `<div class="roleCard">${pic(r)}<div><h2>${roleName(r)}</h2><p>${roles[r][1]}</p></div></div>`
const isHost = () => can && me === snap.hostSeat
const heading = () =>
  `<div class="row"><h2>${maps[v.map].name}</h2><span class="spacer"></span><strong>${modes[v.mode][0]}</strong></div>`
function lobby() {
  prepare(config.map)
  const c = config,
    n = v.roster.length,
    host = isHost(),
    opt = social(c.mode)
  const number = (label, k, min, max) =>
    `<label>${label}<input type="number" data-setting="${k}" min="${min}" max="${max}" value="${c[k]}" ${host ? '' : 'disabled'}></label>`
  html(
    page,
    `<div class="wrap"><div class="lobby">
  <div class="box poster"><img class="cover" alt="鹅鸭杀" src="${asset('boot/cover.webp')}">
   <div class="seats"><div class="row"><h2>本局成员　<strong>${n}</strong></h2><span class="spacer"></span>${button('colors', '更换颜色', 'tiny', !can)}</div>
    <div class="crew">${v.roster.map((q) => `<div class="person ${q.id === me ? 'me' : ''}"><img src="${sprite(q.color)}" alt=""><span>${title(q.id)}<br><small>${q.id} 号 ${q.id === snap.hostSeat ? '· 房主' : q.id === me ? '· 我' : ''}</small></span></div>`).join('')}</div>
   </div></div>
  <div class="box config"><div class="row"><h2>${host ? '对局设置' : '等待房主设置'}</h2><span class="spacer"></span>${button('rules', '玩法说明', 'tiny')}</div>
  <button class="mapChoice" data-do="${host ? 'maps' : 'atlas'}"><img src="${mapPic(c.map)}" alt=""><div><small>地图　${String(c.map).padStart(2, '0')} / 12</small><h2>${maps[c.map].name}</h2><em>${host ? '更换地图' : '查看地图'}　›</em></div></button>
  <div><select id="mode" aria-label="游戏模式" ${host ? '' : 'disabled'}>${list(Object.keys(modes), c.mode, (m) => modes[m][0] + (modes[m][2] ? '　· 6 人起' : ''))}</select>
  <p>${modes[c.mode][1]}${c.map === 12 ? ' 巨兽都市为预览重建版。' : ''}</p></div>
  <div class="settings">${number('击杀冷却（秒）', 'kill', 5, 60)}${opt || c.mode === 'trick' ? number('讨论（秒）', 'talk', 5, 120) + number('投票（秒）', 'vote', 5, 120) : ''}
  ${opt ? number('鸭子', 'ducks', 1, 4) + number('中立', 'neutrals', 0, 5) : ''}${number('个人任务', 'tasks', 2, 8)}</div>
  ${c.mode === 'trick' ? `<select id="monster" aria-label="怪物">${list(monsters, c.monster, roleName)}</select>` : ''}
  ${opt ? button('pool', `职业池 · ${eligible(c.map, c.mode).length - c.ban.length} 个可用　›`, '', !host) : ''}
  ${button('start', host ? '开始游戏　›' : snap.hostSeat ? '等待房主开局' : '房主需要先入座', 'start', !host || pending)}
  </div></div></div>`,
  )
}
function chooseMap() {
  modalView(
    'maps',
    '选择地图',
    `<p>血腥港口专属腐化模式。伊格尔顿泉包含地面与下水道两层。鸭城商场按预览与机关说明重建。</p><div class="grid">${Object.values(
      maps,
    )
      .slice(0, 12)
      .map((m) =>
        button(
          'map:' + m.id,
          `<img loading="lazy" src="${mapPic(m.id)}">${m.id} · ${m.name}`,
          config.map === m.id ? 'selected' : '',
        ),
      )
      .join('')}</div>`,
  )
}
function atlas(i) {
  const m = maps[i]
  modalView(
    'atlas',
    m.name,
    `<div class="pills">${Object.values(maps)
      .map((a) => button('atlas:' + a.id, a.id === 13 ? '下水道' : a.id, a === m ? 'selected' : ''))
      .join('')}</div><img class="sheet" alt="${m.name}" src="${mapPic(i)}">
 <h3>场景平面图</h3><canvas class="sheet" width="1200" height="900" id="plan"></canvas><h3>设施与地点</h3><p>${Object.entries(
   m.tools,
 )
   .map(([k, arr]) => k + ' · ' + arr.map((i) => m.nodes[i].title).join('、'))
   .join('　')}</p>
 <h3>破坏解锁点</h3><p>${
   Object.entries(m.unlock)
     .map(([k, n]) => k + ' · ' + m.nodes[n].title)
     .join('　') || '请前往地面解锁，在下水道修复。'
 }</p>${i === 12 ? '<p>资料仅含宣传预览，本局使用重建的滨海街区布局。</p>' : ''}`,
  )
  const z = i === 13 ? 1 : 0
  drawMap($('#plan'), { map: z ? 10 : i, self: { z }, field: { blocked: [], pins: [], jobs: [] } }, true)
}
function roleList(pool = false) {
  const ids = pool ? eligible(config.map, config.mode) : Object.keys(roles)
  const body = `${pool ? '<p>点击切换禁用状态。成对职业需要两个阵营名额，轮抽需预留候选。</p>' + button('clearBan', '恢复默认') : ''}
 ${['鹅', '鸭', '中立', '怪物', '模式专属']
   .map((f) => {
     const group = ids.filter((r) => (factions[r] || '模式专属') === f)
     return group.length
       ? `<h3>${f} · ${group.length}</h3><div class="grid">${group.map((r) => button((pool ? 'ban:' : 'role:') + r, pic(r) + roleName(r), pool && config.ban.includes(r) ? 'banned' : '')).join('')}</div>`
       : ''
   })
   .join('')}`
  modalView(pool ? 'pool' : 'roles', pool ? '职业池 · ' + maps[config.map].name : '职业图鉴', body)
}
function rules() {
  modalView(
    'rules',
    '玩法图鉴',
    `<div class="pills">${button('atlas', '地图与机关') + button('roles', '职业图鉴') + button('gallery', '中文画册')}</div>
 <h3>自由行动</h3><p>用方向键或左下摇杆移动。点击任务或打开右上角地图点选房间自动行走。靠近目标使用右下按钮，E 交互，R 报警，空格击倒，Tab 看地图，Ctrl 发动破坏，Shift 使用技能。用交流发送近距离文字，语音由房间提供。</p>
 <h3>阵营与任务</h3><p>鹅完成所有任务或清除鸭与敌对猎手。幽灵可以穿墙继续任务，只能与幽灵交流。鸭先在对应地点解锁破坏，再远程发动。鸭的人数达到非鸭人数且猎鹰已出局，或致命破坏超时即胜。中立请查看自己的职业目标。</p>
 <h3>同时满足胜利条件时</h3><p>先判定中立职业的即时胜利，再依次判定鹅阵营、鸭阵营和最后三人的特殊胜利。进入残局时，存活的恋人先于猎鹰、鹈鹕或生存主义者的倒计时获胜。</p>
 <h3>报警与紧急会议</h3><p>前往初始会议点摇铃。致命和半致命事件会禁铃，但发现遗体仍能报警。讨论后进行一次秘密投票，最高票出局，平票通常无人出局。猎鹰、鹈鹕、寄生虫只能跳过。会议结束会清除遗体并重置击杀冷却。</p>
 <h3>机关</h3><p>喂古神要先拿取食物，沙地火灾要从喷泉取水。泉镇需从井盖下去清理感染。殖民地跨区请到通讯室或出发厅乘坐交通工具。点击地图与机关查看每项设施的位置。</p>
 ${Object.values(modes)
   .map(([title, d]) => `<h3>${title}</h3><p>${d}</p>`)
   .join('')}`,
  )
}
function gallery() {
  modalView(
    'gallery',
    '中文画册 · 规则资料示意',
    `<p>附件宣传图与画面中文重绘，实际操作请以本局面板为准。</p>${[4, 5, 6, 7, 8, 9, 10, 11, 132, 133].map((i) => `<img class="sheet" loading="lazy" alt="游戏图鉴" src="${asset('detail/art/' + i + (i === 4 ? '.jpg' : i === 132 ? '.png' : '.webp'))}">`).join('')}`,
  )
}
function draft() {
  html(
    page,
    `<div class="wrap">${heading()}<div class="row"><h1>${v.options.length ? '轮到你了' : '秘密轮抽'}</h1><span class="spacer"></span><em class="big">${v.seconds} 秒</em></div>
 <p>${v.selected ? '你的身份为 ' + roleName(v.selected) : '选择过程匿名，超时自动选取。成对职业会给下一位预留搭档。'}</p>
 <div class="grid">${v.options.map((r) => button('pick:' + r, pic(r) + '<b>' + roleName(r) + '</b><small>' + roles[r][1] + '</small>', '', !can)).join('')}</div>
 <div class="box"><h3>已被选走</h3><p>${v.taken.map(roleName).join('　') || '尚未选择'}</p><h3>共享池</h3><p>${v.pool.map(roleName).join('　')}</p></div></div>`,
  )
}
function meeting() {
  const p = v.self,
    voting = v.phase === 'vote',
    result = v.phase === 'result',
    valid = can && p && !p.dead
  if (v.phase === 'end') {
    html(
      page,
      `<div class="wrap">${heading()}<div class="row"><h1>${v.reason}</h1><span class="spacer"></span>${button('back', '回到房间', 'primary')}</div>
     <strong>获胜席位　${v.winners.map((id) => id + ' 号').join('、')}</strong>
     <div class="voters">${v.roster.map((q) => `<div class="box ${q.id === me ? 'me' : ''}"><img src="${sprite(q.color)}" alt=""><div><b>${q.id} · ${title(q.id)}</b><br><strong>${roleName(q.role)}</strong> · ${q.team} ${v.winners.includes(q.id) ? '<em>胜</em>' : ''}${q.bounty ? '　赏金 ' + q.bounty : ''}</div></div>`).join('')}</div></div>`,
    )
    return
  }
  const head = result ? '投票结果' : voting ? '匿名投票' : '会议讨论'
  const sub =
    (v.reporter ? v.reporter + ' 号 · ' : '') + v.report + (v.victim ? '　' + v.victim + ' 号遇害' : '')
  const percent = Math.min(100, (100 * v.seconds) / Math.max(1, v.duration))
  const banner = (q, i) => {
    const x = [101, 494, 889, 1286][i % 4],
      y = [230, 410, 590, 771][Math.floor(i / 4)]
    const bg = `background-image:url('${asset('original/shot10.jpg')}');background-size:${192000 / 359}% ${108000 / 113}%;background-position:${(100 * x) / (1920 - 359)}% ${(100 * y) / (1080 - 113)}%`
    const may = valid && voting && !q.dead
    const status = result
      ? (v.count[q.id] || 0) + ' 票'
      : q.dead
        ? '出局'
        : q.voted
          ? '已投票'
          : p?.suspects.includes(q.id)
            ? '占卜线索'
            : ''
    return `<div class="ballot ${q.dead ? 'dead' : ''} ${q.id === me ? 'own' : ''} ${p?.ballot === q.id ? 'chosen' : ''}">
       <div class="strip" style="${bg}"></div>
       <b>${q.id}　${title(q.id)}${q.id === v.reporter ? '　⚑' : ''}</b>
       <span>${status}</span>
       ${may && !p.skip && p.ballot === null ? button('vote:' + q.id, '投给 ' + title(q.id), 'cast') : ''}
       ${may && p.guess && q.id !== me ? button('guess:' + q.id, '猜身份', 'guess') : ''}</div>`
  }
  html(
    page,
    `<section class="assembly" style="--room:url('${asset('play/scenes/' + v.map + '.png')}')">
 <div class="timer"><h1>${head}</h1><div class="clock"><i style="width:${percent}%"></i><b>${v.seconds} 秒</b></div></div>
 <section class="banners">${v.roster.map(banner).join('')}</section>
 <div class="meetingFoot">${!result && valid ? button('vote:0', p.ballot === null ? '跳过' : p.ballot ? '已投 ' + p.ballot + ' 号' : '已跳过', 'skip', !voting || p.ballot !== null) : ''}
 <div><strong>${result ? v.result + '　跳过 ' + (v.count[0] || 0) + ' 票' : sub}</strong>
   ${p?.muted ? '　本次会议你被禁言' : v.news || ''} ${p?.exams?.join('　') || ''}</div>
 ${valid && !result && ['lucid_dreamer', 'raven'].includes(p.role) ? button('away', '灵魂离席') : ''}</div>
 </section>`,
    'meeting',
  )
}

function routeMap() {
  modalView(
    'route',
    '点击房间自动行走',
    `<canvas id="route" width="1200" height="900"></canvas><p>青色是你，黄色是任务，金色锁标记封闭的门。红色区域提示危险，移动机关经过后可通行。跨层请前往井盖。</p>${button('atlas', '查看中文地图')}`,
  )
  drawMap($('#route'), v, true)
  $('#route').onclick = (e) => {
    const r = e.currentTarget.getBoundingClientRect(),
      scale = Math.min(r.width / 1200, r.height / 900)
    const q = nearest(v, {
      z: v.self.z,
      x: 600 + (e.clientX - r.x - r.width / 2) / scale,
      y: 450 + (e.clientY - r.y - r.height / 2) / scale,
    })
    close()
    send({ type: 'walk', i: q.i })
  }
}
function guessDialog(id) {
  const opts = v.mode === 'trick' ? monsters : eligible(v.map, v.mode)
  modalView(
    'guess',
    '猜测 ' + id + ' 号的身份',
    `<p>请确认目标与职业，猜错可能导致自己立即出局。</p><select id="guessRole">${list(opts, '', roleName)}</select>${button('fire:' + id, '确认猜测', 'danger')}`,
  )
}
function puzzle(a) {
  if (a.kind === 7) {
    const hint = a.step ? '污水已排空，打开左阀注入清水' : '打开右阀排出污水'
    modalView(
      'puzzle',
      '庭院换水',
      '<div class="waterBox"><p>' +
        hint +
        '</p><div class="tank ' +
        (a.step ? 'empty' : '') +
        '"></div><div class="valves">' +
        button('tap:1', '<i></i>注水', 'fresh') +
        button('tap:2', '<i></i>排水', 'waste') +
        '</div></div>',
    )
    return
  }
  const instruction = [
    '依次按下显示的编号',
    '依次连接亮起的线路',
    { 灭火: '点击所有着火点，扑灭火焰', 合闸: '接通所有断开的开关', 消除感染: '清除所有感染点' }[a.key] ||
      '清除所有污渍',
    '按货单顺序分拣',
    '输入面板密码',
    '找出四对相同符号',
    '从左上沿亮格走到右下',
  ][a.kind]
  const code = [2, 5, 6].includes(a.kind)
    ? ''
    : a.sequence.map((k, i) => (i < a.step ? '<strong>✓</strong>' : k)).join('　')
  modalView(
    'puzzle',
    a.type === 'unlock' ? '解锁 · ' + a.key : a.type === 'job' ? tasks[a.kind] : a.key || '设备操作',
    `<center>${instruction}<div class="code">${code}</div></center><div class="pad">${Array.from(
      { length: a.kind === 5 ? 8 : 9 },
      (_, i) => {
        const n = i + 1,
          done = a.solved.includes(n) || (a.kind === 6 && a.sequence.slice(0, a.step).includes(n))
        const symbol =
          a.kind === 5
            ? '◆●▲★'[a.tiles[i] - 1]
            : a.kind === 2
              ? a.sequence.includes(n) && !done
                ? { 灭火: '🔥', 合闸: '⏻', 消除感染: '🦠' }[a.key] || '✹'
                : ''
              : a.kind === 6
                ? a.sequence.includes(n)
                  ? '●'
                  : ''
                : n
        return button(
          'tap:' + n,
          symbol,
          done ? 'done' : a.first === n || (a.kind === 1 && n === a.sequence[a.step]) ? 'primary' : '',
          !can || done,
        )
      },
    ).join('')}</div>`,
  )
}
// These rectangles select the in-game button artwork from the four original
// 1920×1080 plates supplied with the rulebook. All captions are live UI.
const clips = {
  trap: [9, 29, 858, 191],
  attack: [7, 282, 858, 191],
  drag: [9, 280, 858, 191],
  report: [9, 1699, 609, 192],
  use: [9, 1699, 859, 191],
  gear: [9, 1499, 38, 91],
  info: [9, 1326, 44, 86],
  mic: [10, 1731, 590, 99],
  phones: [10, 1730, 426, 99],
  chat: [10, 1731, 894, 107],
  chart: [10, 1708, 193, 142],
}
function glyph(id) {
  const [s, x, y, w] = clips[id]
  return `<i aria-hidden="true" class="glyph g-${id}" style="background-image:url('${asset('original/shot' + s + '.jpg')}');background-size:${192000 / w}% ${108000 / w}%;background-position:${(100 * x) / (1920 - w)}% ${(100 * y) / (1080 - w)}%"></i>`
}
function controls(play) {
  const self = v.self
  const voice = me && self
  const toggle = (key, img, label, off) =>
    `<button class="tiny ${off ? 'off' : ''}" aria-label="${label}" title="${label}" data-do="${key}">${glyph(img)}<kbd>${key === 'mic' ? 'M' : 'P'}</kbd></button>`
  html(
    $('#switches'),
    (voice
      ? toggle('mic', 'mic', '麦克风', self?.micOff) + toggle('phones', 'phones', '接收语音', self?.deaf)
      : '') +
      (play
        ? ''
        : button('atlas', glyph('chart'), 'tiny atlasKey') +
          (self ? button('identity', glyph('info'), 'tiny personKey') : '')) +
      (self ? button('text', glyph('chat') + '<kbd>Y</kbd>', 'tiny chatKey') : '') +
      button('settings', glyph('gear'), 'tiny gear'),
  )
}
function pauseMenu() {
  modalView(
    'settings',
    '游戏设置',
    `<div class="row options">${button('rules', '玩法图鉴')}${button('atlas', '地图与机关')}${button('toggleStick', showStick ? '隐藏摇杆' : '显示摇杆')}${snap.game.voice ? button('hostVoice', '房间语音设备') : ''}${button('back', '返回房间')}</div>
 <h3>键盘操作</h3><p>方向键或 W A S D 移动，Tab 查看地图。E 使用，R 报警，空格击倒，Ctrl 破坏，Shift 职业技能。Y 交流，Esc 关闭面板或打开设置。</p><p>${snap.game.voice ? 'M 允许或停止发送语音，P 静音或恢复接收。麦克风授权由房间管理。' : '本机试玩使用文字交流，语音需要平台房间。'}</p>`,
  )
}
const isSab = (a) => a.group === 'sab' || a.key.startsWith('locust')
const isReport = (a) => a.key.startsWith('report')
const actionSet = (list) => ({
  report: list.filter(isReport),
  attack: list.filter((a) => a.group === 'attack' || a.key === 'drag' || a.key === 'drop'),
  sab: list.filter(isSab),
  skill: list.filter((a) => a.group === 'skill' && !isSab(a)),
  use: list.filter(
    (a) =>
      !isReport(a) &&
      !isSab(a) &&
      a.group !== 'attack' &&
      a.group !== 'skill' &&
      !['drag', 'drop'].includes(a.key),
  ),
})
const active = (list) =>
  list.find((a) => !a.wait && a.key.startsWith('fix')) ||
  list.find((a) => !a.wait && a.key === 'ladder') ||
  list.find((a) => !a.wait) ||
  list[0]
const canStrike = (p) =>
  !p.dead &&
  (p.team === '鸭' ||
    ['猎人', '怪物'].includes(p.team) ||
    ['falcon', 'pelican', 'vigilante', 'sheriff', 'hawk', 'crow', 'avenger', 'raven'].includes(p.role))
function slot(group, data, img, cap, fallback, extra = '', cool = 0) {
  const item = active(data),
    cd = item?.wait || cool
  const name = item?.label || fallback
  const buttonKey = group === 'sab' ? 'sab' : item ? 'use:' + item.key : 'idle'
  const special =
    group === 'attack' && v.self.role === 'pelican'
      ? 'ui_pelican_swallow'
      : item?.key === 'scope'
        ? 'ui_sniper_scope'
        : ''
  const art = special
    ? '<img class="role" src="' + asset('play/icons/' + special + '.png') + '" alt="">'
    : img === 'skill'
      ? pic(v.self.role)
      : glyph(img)
  return `<div class="slot ${group} ${extra}">
 <button aria-label="${esc(name)}" title="${esc(name)}" data-do="${buttonKey}" class="round" ${!can || !item || (cd && group !== 'sab') ? 'disabled' : ''}>${art}${cd ? '<b>' + cd + '</b>' : ''}<kbd>${cap}</kbd></button>
 ${item ? '<small>' + esc(name) + '</small>' : ''}
 ${data.length > 1 && group !== 'sab' ? button('choices:' + group, '+' + (data.length - 1), 'more') : ''}</div>`
}
function actionMenu(group) {
  const data = actionSet(v.field.actions)[group]
  modalView(
    'selectAction',
    '选择操作',
    `<div class="grid">${data.map((a) => button('use:' + a.key, esc(a.label) + (a.wait ? ' ' + a.wait + '秒' : ''), a.group, !can || a.wait > 0)).join('') || '当前没有可用目标'}</div>`,
  )
}
let showStick = matchMedia('(pointer:coarse)').matches
function field() {
  const f = v.field,
    p = v.self,
    m = area(v, p.z),
    e = f.alert
  const showProgress = v.total && v.mode !== 'hunt'
  world.classList.toggle('touch', showStick)
  html(
    $('#hud'),
    button(
      'identity',
      pic(p.role) + '<span>' + roleName(p.role) + (p.dead ? ' · 幽灵' : '') + '</span>' + glyph('info'),
      'rank ' + (p.team === '鸭' ? 'red' : p.team === '鹅' ? 'blue' : ''),
    ) +
      '<progress value="' +
      (showProgress ? v.progress : 0) +
      '" max="' +
      (showProgress ? v.total : 1) +
      '"></progress>' +
      button(
        'foldTasks',
        '<span>' +
          (p.team === '鸭' && social(v.mode) ? '伪装与破坏' : '任务清单') +
          '</span><b>' +
          (folded ? '▼' : '▲') +
          '</b>',
        'fold',
      ),
  )
  html(
    $('#objective'),
    folded
      ? ''
      : f.jobs
          .map((j) =>
            button(
              'go:' + j.i + ':' + j.z,
              esc(area(v, j.z).nodes[j.i].title + ' · ' + j.label),
              j.type,
              !can,
            ),
          )
          .join(''),
  )
  const tags = [
    f.warning ? '射线预警 · ' + m.nodes[f.warning.i].title + ' ' + f.warning.seconds + ' 秒' : '',
    v.seconds ? v.seconds + ' 秒' : '',
    f.night ? '黑夜' : '',
    f.storm ? '沙尘暴' : '',
    v.finale ? '残局 ' + v.finale + ' 秒' : '',
    p.info.join(' · '),
    p.note || v.news,
  ]
  html(
    $('#center'),
    tags
      .filter((x) => x && !x.includes('身份已发放'))
      .map((x) => '<div class="info">' + esc(x) + '</div><br>')
      .join('') +
      (e
        ? '<div class="alarm">' +
          e.name +
          ' · ' +
          (e.name === '地陷' ? '三处坑口' : (e.z ? '下水道 · ' : '') + area(v, e.z).nodes[e.i].title) +
          (e.remaining ? ' ' + e.remaining + ' 秒' : '') +
          (e.left > 1 ? ' ×' + e.left : '') +
          '</div>'
        : ''),
  )
  html(
    $('#tools'),
    '<button id="mini" data-do="route" aria-label="地图"><canvas width="330" height="330"></canvas><kbd>Tab</kbd></button><b>' +
      m.nodes[f.room].title +
      '</b>' +
      (p.walking ? button('stop', '停止寻路') : ''),
  )
  const { attack, skill, sab, report, use } = actionSet(f.actions)
  if (modal === 'sab')
    modalView(
      'sab',
      '选择破坏',
      '<div class="grid">' +
        (sab
          .map((a) =>
            button(
              'use:' + a.key,
              (icon[a.label]
                ? '<img width="45" src="' + asset('play/icons/' + icon[a.label] + '.png') + '">'
                : '') +
                esc(a.label) +
                (a.wait ? ' ' + a.wait + '秒' : ''),
              a.group,
              !can || a.wait > 0,
            ),
          )
          .join('') || '当前没有可用破坏') +
        '</div>',
    )
  if (modal === 'selectAction') actionMenu(dialog.dataset.group)
  const extra = p.away
    ? button('away', '回到会议', 'primary') +
      (p.guess
        ? f.units
            .filter((q) => !q.me && q.id && !q.ghost && Math.hypot(q.x - p.x, q.y - p.y) < 65)
            .map((q) => button('guess:' + q.id, '猜 ' + q.id + '号', 'danger'))
            .join('')
        : '')
    : ''
  html(
    $('#actions'),
    extra +
      '<div class="cluster left">' +
      ((p.team === '鸭' && social(v.mode)) || sab.length ? slot('sab', sab, 'trap', '左 Ctrl', '破坏') : '') +
      (attack.length || canStrike(p)
        ? slot(
            'attack',
            attack,
            ['drag', 'drop'].includes(active(attack)?.key) ? 'drag' : 'attack',
            '空格',
            '击倒',
            '',
            attack.length ? 0 : p.cd,
          )
        : '') +
      (skill.length ? slot('skill', skill, 'skill', 'Shift', '技能') : '') +
      '</div><div class="cluster right">' +
      (p.dead ? '' : slot('report', report, 'report', 'R', '报警')) +
      slot('use', use, active(use)?.key === 'drag' ? 'drag' : 'use', 'E', '使用') +
      '</div>',
    'actions',
  )

  if (p.puzzle) puzzle(p.puzzle)
  else if (modal === 'puzzle') {
    modal = ''
    dialog.close()
  }
}

function update(s) {
  const changed =
    s.matchId !== snap?.matchId ||
    me !== s.me.seat ||
    s.data.self?.z !== v?.self?.z ||
    s.data.phase !== v?.phase ||
    !!s.data.self?.away !== !!v?.self?.away
  const reset = s.matchId !== snap?.matchId || (s.data.phase === 'lobby' && v?.phase !== 'lobby')
  snap = s
  v = s.data
  me = s.me.seat
  can = online && s.canAct && s.status === 'active' && !!me
  seen = performance.now()
  if (changed || !can) {
    driving = false
    stop()
    resetCamera()
  }
  if (reset) config = defaults(v.roster.length)
  if (changed || (!can && modal === 'puzzle') || (v.self?.dead && ['guess', 'sab'].includes(modal))) {
    modal = ''
    dialog.close()
    stop()
    folded = false
    lastChat = ''
    chat.hidden = true
  }
  if (s.status === 'aborted') {
    page.hidden = false
    world.hidden = true
    html(page, '<h1>对局已中止</h1>')
    return
  }
  const play = !!v.field
  const meet = ['talk', 'vote', 'result'].includes(v.phase) && !play
  $('#app').className = play ? 'play' : meet ? 'meet' : ''
  if (play || meet) controls(play)
  world.hidden = !play
  page.hidden = play
  $('#title').textContent = online
    ? (v.phase === 'lobby' ? '鹅鸭杀' : maps[v.map].name) + (me ? '' : ' · 旁观')
    : '连接中断'
  $('#voice').hidden = !me || !s.game.voice
  $('#chat').hidden = !v.self
  if (!v.self) {
    chat.hidden = true
    html($('#messages article'), '')
  } else {
    const body = v.self.chat
      .map((q) => `<div><strong>${q.id ? title(q.id) : '匿名'}</strong>　${esc(q.text)}</div>`)
      .join('')
    if (body !== lastChat) {
      html($('#messages article'), body)
      lastChat = body
      $('#messages article').scrollTop = $('#messages article').scrollHeight
      $('#chat').classList.toggle('new', !!body && chat.hidden)
    }
    $('#send').disabled = $('#messages input').disabled = !can || v.self.muted
    $('#messages div b').textContent = v.self.muted
      ? '当前禁言'
      : v.self.dead
        ? '幽灵频道'
        : play
          ? '近距离交流'
          : '会议讨论'
  }
  if (play) field()
  else if (v.phase === 'lobby') lobby()
  else if (v.phase === 'draft') draft()
  else if (!me && v.phase === 'roam')
    html(
      page,
      `<div class="wrap">${heading()}<h1>第 ${v.round} 轮 · 自由行动</h1><p>旁观期间隐藏身份、实时位置与对局交流。会议开始后可见公开票况。</p><img class="sheet" src="${mapPic(v.map)}"></div>`,
    )
  else meeting()
  if (v.news === '大祭司猜测失误' && prev !== v.news) beep(170)
  prev = v.news
}
let voiceLinked = false
const sdk = connect({
  host,
  onView: update,
  onStatus: (ok) => {
    online = ok
    if (!ok) stop()
    if (snap) update(snap)
  },
  onVoice: (s) => {
    voiceLinked = s.status === 'ready' || s.transmitting
    $('#voice').textContent = s.transmitting ? '发言中' : s.status === 'ready' ? '已连接' : '语音'
    $('#voice').classList.toggle('on', s.transmitting)
  },
})
createGameLogger({ sdk, captureGlobal: true })
sdk.connected.catch((e) => toast(e.message))
let audio
function beep(hz = 510) {
  if (!audio || audio.state !== 'running') return
  const oscillator = audio.createOscillator(),
    gain = audio.createGain()
  oscillator.frequency.value = hz
  oscillator.connect(gain)
  gain.connect(audio.destination)
  gain.gain.setValueAtTime(0.035, audio.currentTime)
  gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.2)
  oscillator.start()
  oscillator.stop(audio.currentTime + 0.22)
}
async function send(action, button) {
  if (!can || !snap) return
  if (!snap.game.realtime) return toast('当前宿主不支持实时输入')
  const id = crypto.randomUUID(),
    lobbyPhase = v.phase === 'lobby',
    win = snap.window
  if (lobbyPhase) {
    if (pending) return
    pending = true
    lobby()
  }
  if (button) {
    button.inputId = id
    button.setAttribute('aria-busy', 'true')
  }
  try {
    await (lobbyPhase ? sdk.act(action, win, id) : sdk.input(action, id))
  } catch (e) {
    if (action.type === 'move') return
    if (['NETWORK', 'TIMEOUT'].includes(e.code)) {
      try {
        await sdk.receipt(id)
      } catch {
        toast('回执未知，正在同步局面')
      }
    } else if (action.type !== 'move') toast(e.message)
    await sdk.refresh().catch(() => {})
  } finally {
    if (button?.inputId === id) {
      button.removeAttribute('aria-busy')
      delete button.inputId
    }
    if (lobbyPhase) {
      pending = false
      await sdk.refresh().catch(() => {})
      if (v.phase === 'lobby') lobby()
    }
  }
}
function settings() {
  for (const input of document.querySelectorAll('[data-setting]')) {
    config[input.dataset.setting] = Math.max(+input.min, Math.min(+input.max, Math.round(+input.value)))
  }
}
page.onchange = (e) => {
  if (!isHost()) return
  settings()
  if (e.target.id === 'mode') {
    config.mode = e.target.value
    config.ban = []
    if (config.mode === 'corruption') config.map = 9
    else if (config.map === 9 || (config.map === 3 && config.mode === 'hoot')) config.map = 4
  }
  if (e.target.id === 'monster') config.monster = e.target.value
  lobby()
}
function handle(key, source) {
  const [k, a, b] = key.split(':'),
    n = Number(a)
  switch (k) {
    case 'settings':
      pauseMenu()
      break
    case 'toggleStick':
      showStick = !showStick
      if (v.field) field()
      pauseMenu()
      break
    case 'text':
      $('#chat').click()
      break
    case 'hostVoice':
      close()
      $('#voice').click()
      break
    case 'mic':
    case 'phones':
      if (!snap.game.voice) toast('已切换声音偏好，实际通话需要平台房间')
      if (snap.game.voice && k === 'mic' && !voiceLinked && !v.self.micOff) {
        $('#voice').click()
        break
      }
      send({ type: 'sound', channel: k, off: k === 'mic' ? !v.self.micOff : !v.self.deaf })
      break
    case 'choices':
      dialog.dataset.group = a
      actionMenu(a)
      break
    case 'back':
      sdk.back().catch((e) => toast(e.message))
      break
    case 'rules':
      rules()
      break
    case 'gallery':
      gallery()
      break
    case 'identity':
      modalView(
        'identity',
        '我的身份',
        '<strong>' +
          goal(v.mode, v.self.team, v.self.role) +
          '</strong>' +
          roleCard(v.self.role) +
          '<p>' +
          hint(v, v.self) +
          '</p>' +
          `<p>${v.self.info.join('　')}</p><p>${v.self.allies.length ? '同阵营标记　' + v.self.allies.join('、') + '号' : ''}</p>` +
          button('rules', '玩法说明'),
      )
      break
    case 'roles':
      roleList()
      break
    case 'role':
      modalView(
        'role',
        roleName(a),
        roleCard(a) + `<p>${roles[a][2] || '限对应娱乐模式'}</p>` + button('roles', '返回图鉴'),
      )
      break
    case 'pool':
      roleList(true)
      break
    case 'ban':
      config.ban = config.ban.includes(a) ? config.ban.filter((r) => r !== a) : [...config.ban, a]
      roleList(true)
      lobby()
      break
    case 'clearBan':
      config.ban = []
      roleList(true)
      lobby()
      break
    case 'colors':
      modalView(
        'colors',
        '选择颜色',
        `<div class="grid">${colors
          .map((col, i) =>
            button(
              'color:' + col,
              `<img src="${sprite(col)}" alt="${i + 1}">`,
              '',
              v.roster.some((q) => q.color === col),
            ),
          )
          .join('')}</div>`,
      )
      break
    case 'color':
      close()
      send({ type: 'color', color: a })
      break
    case 'maps':
      chooseMap()
      break
    case 'map':
      config.map = n
      config.ban = []
      if (n === 9) config.mode = 'corruption'
      else if (config.mode === 'corruption' || (config.mode === 'hoot' && n === 3)) config.mode = 'plus'
      close()
      lobby()
      break
    case 'atlas':
      atlas(n || (v.phase === 'lobby' ? config.map : v.self?.z ? 13 : v.map))
      break
    case 'start':
      settings()
      send({ type: 'start', config: { ...config } })
      break
    case 'pick':
      send({ type: 'pick', role: a })
      break
    case 'vote':
      send({ type: 'vote', id: n }, source)
      break
    case 'away':
      send({ type: 'away' })
      break
    case 'guess':
      guessDialog(n)
      break
    case 'fire': {
      const role = $('#guessRole').value
      close()
      send({ type: 'guess', id: n, role })
      break
    }
    case 'stop':
      send({ type: 'cancel' })
      break
    case 'route':
      routeMap()
      break
    case 'use':
      if (modal === 'sab' || modal === 'selectAction') close()
      send({ type: 'use', key: a }, source)
      break
    case 'tap':
      send({ type: 'tap', n }, source)
      break
    case 'foldTasks':
      folded = !folded
      field()
      break
    case 'go':
      if (+b !== v.self.z) {
        toast('先从井盖切换楼层')
        send({ type: 'walk', i: 0 })
      } else send({ type: 'walk', i: n })
      break
    case 'sab':
      modal = 'sab'
      field()
      break
  }
}
document.addEventListener('click', (e) => {
  const source = e.target.closest('[data-do]')
  const key = source?.dataset.do
  if (key) {
    if (!audio && window.AudioContext) audio = new AudioContext()
    beep()
    handle(key, source)
  }
})
$('#guide').onclick = rules
$('#back').onclick = () => handle('back')
$('#voice').onclick = async () => {
  try {
    if (!(await sdk.openVoice()).ok) throw Error()
  } catch {
    toast('当前无法使用语音，请用文字交流')
  }
}
$('#fold').onclick = () => (chat.hidden = true)
$('#chat').onclick = () => {
  chat.hidden = !chat.hidden
  $('#chat').classList.remove('new')
  if (!chat.hidden) {
    stop()
    $('#messages input').focus()
  }
}
$('#send').onclick = () => {
  const el = $('#messages input'),
    text = el.value.trim()
  if (text) {
    send({ type: 'say', text })
    el.value = ''
  }
}
$('#messages input').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.isComposing) $('#send').click()
}
const stick = $('#stick'),
  keys = new Set()
let padX = 0,
  padY = 0,
  driving = false,
  intent = null,
  seen = 0,
  last = 0
function drive(force = false) {
  if (!v?.field || !can || dialog.open || document.hidden) return
  const x =
    padX || Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'))
  const y =
    padY || Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'))
  const now = performance.now()
  const changed = intent && Math.hypot(intent.x - x, intent.y - y) > 0.4
  if (((x || y) && (force || now - last > 95 || (changed && now - last >= 45))) || (driving && !x && !y)) {
    intent = x || y ? { x, y, since: !intent || changed ? now : intent.since } : null
    send({ type: 'move', x, y })
    last = now
    driving = !!(x || y)
  }
}
function stop() {
  keys.clear()
  padX = padY = 0
  $('#stick i').style.transform = ''
  intent = null
  if (driving && can && online && v?.field) send({ type: 'move', x: 0, y: 0 })
  driving = false
}
function stickMove(e) {
  if (!stick.hasPointerCapture(e.pointerId)) return
  const r = stick.getBoundingClientRect(),
    x = e.clientX - r.left - r.width / 2,
    y = e.clientY - r.top - r.height / 2
  const d = Math.max(1, Math.hypot(x, y))
  padX = d < 6 ? 0 : x / d
  padY = d < 6 ? 0 : y / d
  $('#stick i').style.transform = `translate(${padX * 31}px,${padY * 31}px)`
  drive(!driving)
}
stick.onpointerdown = (e) => {
  stick.setPointerCapture(e.pointerId)
  stickMove(e)
}
stick.onpointermove = stickMove
stick.onlostpointercapture = stop
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return
  const k = e.key.toLowerCase()
  if (modal === 'route' && k === 'tab') {
    e.preventDefault()
    if (!e.repeat) close()
    return
  }
  if (dialog.open || !v?.self || (!v.field && !['talk', 'vote', 'result'].includes(v.phase))) return
  if (!e.repeat && ['m', 'p', 'y', 'escape'].includes(k)) {
    e.preventDefault()
    return handle({ m: 'mic', p: 'phones', y: 'text', escape: 'settings' }[k])
  }
  if (!v.field || !can) return
  if (['w', 's', 'a', 'd', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k)) {
    e.preventDefault()
    if (!e.repeat) {
      keys.add(k)
      drive(true)
    }
  }
  const actionKey = { e: 'use', r: 'report', ' ': 'attack', control: 'sab', shift: 'skill' }[k]
  if (actionKey || k === 'tab') e.preventDefault()
  if (e.repeat) return
  if (k === 'tab') return routeMap()
  if (actionKey) $('#actions .slot.' + actionKey + ' .round:enabled')?.click()
})
addEventListener('keyup', (e) => {
  if (keys.delete(e.key.toLowerCase())) drive(true)
})
addEventListener('blur', stop)
document.addEventListener('visibilitychange', stop)
addEventListener('pagehide', () => {
  stop()
  sdk.close()
})
let mapTime = 0
function render(now) {
  requestAnimationFrame(render)
  if (!v?.field || world.hidden) return
  drive()
  paint($('#scene'), v, now, nickname, intent && can && online ? { ...intent, seen } : null)
  if (now - mapTime > 90) {
    mapTime = now
    drawMap($('#mini canvas'), v)
    if (modal === 'route') drawMap($('#route'), v, true)
  }
}
requestAnimationFrame(render)
