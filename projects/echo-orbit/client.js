import { connect } from './sdk/client.js'
import host from '/config.js'
import { maps, roles, roleNotes, dist, roomOf, weather, roleTeam } from './maps.js'
import { missionTitle, inReach, taskLabel, groupNames, effects } from './missions.js'
import { draw, portrait, chart } from './paint.js'
import { $, el, btn, add, icon, iconBtn, badge, dialog, instructions, puzzle, soundFx } from './ui.js'

const root = $('#app'),
  world = $('#world'),
  modal = $('#modal'),
  tools = $('#tools')
const clock = (ms) =>
  String(Math.floor(ms / 60000)).padStart(2, '0') + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0')
const seconds = (n) => Math.ceil(n / 1000)
const sound = soundFx()
let online = true,
  session,
  v,
  id,
  me,
  self,
  m,
  names = {},
  scene,
  modalType = '',
  taskId,
  actors = [],
  topAction,
  lastStatus = '',
  notice = '',
  timer,
  actionKey = '',
  chatKey = '',
  voteKey = '',
  picker = 0,
  loading = false
const can = () => online && session?.canAct && session.status === 'active' && session.game.realtime === 1
const act = (type, more = {}) => send({ type, ...more })
function status() {
  const message = !online
    ? '连接中断，正在等待重连…'
    : session?.status === 'aborted'
      ? '对局已中止'
      : session?.game.realtime !== 1
        ? '当前大厅未启用实时输入'
        : notice ||
          (session?.status === 'active' && !id
            ? '旁观中 · 仅显示公开情报'
            : session?.status === 'active' && !can()
              ? '只读 · 请在大厅接管席位'
              : '')
  if (lastStatus !== message) {
    $('#status').hidden = !message
    $('#status').textContent = message
    lastStatus = message
  }
}
function flash(text) {
  notice = text
  status()
  clearTimeout(timer)
  timer = setTimeout(() => {
    notice = ''
    status()
  }, 2500)
}
async function send(action) {
  if (!can()) return
  const key = crypto.randomUUID(),
    start = action.type === 'launch'
  if (start && loading) return
  if (start) loading = true
  try {
    if (start) await sdk.act(action, session.window, key)
    else await sdk.input(action, key)
  } catch (e) {
    if (e.code === 'NETWORK' || e.code === 'TIMEOUT') {
      try {
        await sdk.receipt(key)
      } catch {
        if (action.type !== 'move') flash('未确认操作，请检查当前局面')
      }
    } else if (action.type !== 'move') flash(e.message)
    try {
      accept(await sdk.refresh())
    } catch {}
  } finally {
    if (start) loading = false
  }
}
function close() {
  modal.hidden = true
  modal.replaceChildren()
  modalType = ''
  taskId = null
}
function help() {
  stop()
  modalType = 'help'
  instructions(close)
}
const leave = () => sdk.back().catch((e) => flash(e.message))
const audio = iconBtn('sound', '游戏音效开关', () =>
  audio.replaceChildren(icon(sound.toggle() ? 'sound' : 'mute')),
)
let channel = { status: 'off' }
const radio = iconBtn('radio', '语音', async () => {
  stop()
  try {
    if ((await sdk.openVoice()).ok) return
  } catch {}
  flash('语音暂不可用，会议中可用文字')
})
const radioText = el('span')
radio.classList.add('radio')
radio.append(radioText)
radio.hidden = true
function updateRadio() {
  const finished = session?.status !== 'active'
  radio.hidden = !id || session?.game.voice !== 1 || (!finished && !can())
  const locked = !finished && (me?.ghost || me?.transit)
  const label = !finished && me?.transit ? '隔音' : locked ? '只听'
    : channel.status === 'retry' ? '重连' : channel.status === 'unavailable' ? '文字'
    : channel.status !== 'ready' ? '语音' : !channel.canSpeak ? '只听'
    : channel.transmitting ? '发言' : v?.phase === 'meeting' || v?.phase === 'result' ? '会议'
    : finished || v?.phase === 'pick' ? '全员' : '附近'
  if (radioText.textContent !== label) {
    radioText.textContent = label
    radio.title = '语音 · ' + label
    radio.setAttribute('aria-label', radio.title)
  }
  radio.classList.toggle('live', !!channel.transmitting && !locked)
  radio.classList.toggle('hearing', !!channel.receiving)
}
add(tools, radio, audio, iconBtn('help', '航行手册', help), iconBtn('leave', '返回房间', leave))
document.addEventListener('click', (e) => {
  if (e.target.closest('button')) sound.play([690])
})
function pilotLabel(p, extra = '') {
  const name = el('span', 'playerName', p.name + (p.seat === id ? ' · 我' : ''))
  return add(el('span', 'pilot ' + extra), badge(p.seat), name)
}
function initPick() {
  const canPick = id === v.leader && can()
  const page = el('section', 'pick')
  const logo = add(el('div', 'brand'), icon('planet'), el('b', '', 'ECHO ORBIT'))
  const hero = add(
    el('div', 'hero'),
    logo,
    add(el('h1'), el('span', '', '失联'), el('span', '', '轨道')),
    el('p', '', '信号中断。谁还值得信任？'),
  )
  const crew = add(el('div', 'crew'), icon('crew'), el('b', '', session.players.length + ' 人已登舰'))
  for (const p of session.players) {
    const b = badge(p.seat)
    b.title = p.name
    crew.append(b)
  }
  const pickerRow = el('div', 'pickRow'),
    cards = el('div', 'cards')
  const detail = el('span', 'detail')
  const go = btn(canPick ? '开始航行' : '等待 ' + names[v.leader] + ' 选图', 'primary start', () =>
    act('launch', { map: picker, visual: showProof }),
  )
  let showProof = true
  const proof = btn('可见任务 · 开', 'toggleProof', () => {
    showProof = !showProof
    proof.textContent = '可见任务 · ' + (showProof ? '开' : '关')
    proof.setAttribute('aria-pressed', String(showProof))
  })
  proof.setAttribute('aria-pressed', 'true')
  if (canPick) add(go, icon('arrow'))
  go.disabled = !canPick
  function select(i) {
    picker = i
    for (const [j, b] of [...cards.children].entries()) {
      b.classList.toggle('chosen', j === i)
      b.setAttribute('aria-pressed', String(j === i))
    }
    detail.textContent = maps[i].rule
  }
  for (const [i, map] of maps.entries()) {
    const c = el('canvas')
    c.width = 310
    c.height = 168
    chart(c, i, null, null, 'card')
    const b = btn('', 'card', () => select(i))
    b.setAttribute('aria-label', map.name)
    add(b, c, el('b', '', map.name), el('small', '', '0' + (i + 1)), add(el('i'), icon('check')))
    add(cards, b)
  }
  const label = add(el('div', 'pickLabel'), icon('map'), el('b', '', '选择航线'), detail)
  if (canPick) add(label, proof)
  add(pickerRow, add(el('div', 'routes'), label, cards), go)
  add(page, crew, hero, pickerRow)
  root.replaceChildren(page)
  select(picker)
}
function portraitOf(seat) {
  const c = el('canvas', 'portrait')
  portrait(c, seat)
  return c
}
function intro() {
  if (!me) {
    watch()
    return
  }
  const box = el('div', 'center reveal ' + (me.role === 'rift' ? 'bad' : ''))
  add(
    box,
    el('b', 'label', m.name + '   /   第 ' + v.round + ' 轮'),
    portraitOf(id),
    el('div', 'eyebrow', me.ghost ? '失联回声' : roleTeam(me.role)),
    el('h1', '', roles[me.role]),
    el('p', '', me.ghost ? '继续检修，帮助你的同伴。' : roleNotes[me.role]),
    me.allies.length
      ? el('strong', '', '同伴  ' + me.allies.map((i) => i + ' 号 ' + names[i]).join('、'))
      : null,
    el('span', 'count'),
  )
  root.replaceChildren(box)
}
function watch() {
  const plan = el('canvas', 'largeMap')
  plan.width = 1120
  plan.height = 670
  chart(plan, v.map, v, null, 'full')
  root.replaceChildren(add(el('div', 'center watching'), el('h2', '', m.name), plan, el('p', 'watchText')))
}
function mapPanel() {
  if (modalType === 'map') {
    close()
    return
  }
  stop()
  modalType = 'map'
  const box = dialog(m.name, close)
  box.classList.add('mapPanel')
  const plan = el('canvas', 'largeMap')
  plan.width = 1120
  plan.height = 670
  chart(plan, v.map, v, self, 'full')
  add(box, plan, el('p', '', '点图去舱室中央，点任务直达设备。黄框有任务，虚线两端可开桥。' + m.rule))
  const quick = el('div', 'destinations')
  for (const room of m.rooms) {
    const tile = btn(room.label, '', () => {
      routeTo(room.id)
      close()
    })
    tile.disabled = !can()
    tile.dataset.job = String(me.jobs.some((j) => !j.done && j.id === room.id))
    quick.append(tile)
  }
  box.append(quick)
  plan.onclick = (e) => {
    const area = plan.getBoundingClientRect()
    const room = chart(
      plan,
      v.map,
      v,
      self,
      'full',
    )(((e.clientX - area.x) * plan.width) / area.width, ((e.clientY - area.y) * plan.height) / area.height)
    if (room && can()) {
      act('route', { to: room.id })
      close()
    }
  }
}
function routeTo(to, goal = 'center') {
  stop()
  act('route', { to, goal })
}
function hud() {
  if (!me) {
    watch()
    return
  }
  const hud = el('div', 'hud'),
    jobList = el('div', 'jobs')
  const name = add(el('div', 'ident'), badge(id), el('b', 'role'), el('span', 'time'))
  const meter = el('progress')
  meter.max = v.total
  const jobs = add(
    el('aside', 'mission'),
    name,
    add(el('div', 'gauge'), el('small', 'progressText'), meter),
    jobList,
  )
  for (const i of me.jobs.keys()) {
    const button = btn('', 'job', () => {
      const j = me.jobs[i]
      if (j.until > v.elapsed) {
        routeTo(j.id, 'station')
        flash('设备运转中，可先完成其他任务')
      } else if (inReach(m, self, j.id) && !me.ready) openJob(j)
      else routeTo(j.id, 'station')
    })
    add(button, el('b', 'category'), el('span'), el('small'))
    jobList.append(button)
  }
  const map = btn('', 'mini', mapPanel),
    canvas = el('canvas')
  canvas.width = 346
  canvas.height = 210
  add(map, canvas, add(el('span'), icon('map'), document.createTextNode('地图 M')))
  const stick = add(el('div', 'stick'), el('div', 'thumb'))
  stick.addEventListener('pointerdown', (e) => {
    if (!can()) return
    stick.setPointerCapture(e.pointerId)
    stickMove(e)
  })
  function stickMove(e) {
    const b = stick.getBoundingClientRect(),
      r = b.width * 0.34
    const x = e.clientX - b.x - b.width / 2,
      y = e.clientY - b.y - b.height / 2,
      d = Math.max(r, Math.hypot(x, y))
    joy = [x / d, y / d]
    stick.firstChild.style.transform = 'translate(' + joy[0] * r + 'px,' + joy[1] * r + 'px)'
    drive()
  }
  stick.onpointermove = (e) => {
    if (stick.hasPointerCapture(e.pointerId)) stickMove(e)
  }
  stick.onlostpointercapture = () => {
    joy = [0, 0]
    stick.firstChild.style.transform = ''
    drive()
  }
  const alert = el('div', 'alert')
  add(
    hud,
    el('div', 'feed'),
    jobs,
    map,
    el('b', 'place'),
    alert,
    el('div', 'info'),
    stick,
    el('div', 'actions'),
    el('div', 'inTunnel'),
  )
  root.replaceChildren(hud)
}
const near = (n) => self && dist(self, m.rooms[n]) <= 105
function openJob(j) {
  if (!can()) return
  stop()
  if (me.to >= 0) act('move', { x: 0, y: 0 })
  taskId = j.id
  modalType = 'task'
  puzzle(
    v.map,
    j,
    (answer) => {
      act('task', { id: j.id, answer: [...answer] })
      close()
    },
    close,
    v.visual,
  )
}
function actionRow() {
  const transit = $('.inTunnel')
  transit.hidden = !me.transit
  if (me.transit) {
    transit.textContent =
      '暗道穿行  ›  ' + m.rooms[me.exit].label + '   ' + (me.transit / 1000).toFixed(1) + 's'
    topAction = null
    return
  }
  const options = [],
    r = roomOf(m, self),
    center = r >= 0 && near(r),
    bad = me.role === 'rift'
  const option = (label, fn, cls = '', delay = 0) => options.push({ label, fn, cls, delay: seconds(delay) })
  if (!me.ghost) {
    if (v.lost.some((p) => dist(p, self) < 118)) option('报告信标', () => act('report'), 'warn')
    if (v.jam && center && v.repairs.includes(r)) option('紧急抢修', () => act('repair'), 'warn')
    if (bad) {
      const p = v.visible
        .filter((a) => a.id !== id && !me.allies.includes(a.id) && dist(a, self) <= 98)
        .sort((a, b) => dist(self, a) - dist(self, b))[0]
      if (p) option('脉冲 · ' + p.id + ' 号', () => act('disable', { target: p.id }), 'warn', me.cd)
    }
  }
  const job = me.jobs.find((j) => j.id === r && !j.done)
  if (job && me.to === -1 && inReach(m, self, r))
    option(
      (bad ? '模拟检修' : '检修终端') + ' · ' + taskLabel(v.map, job),
      () => openJob(job),
      'primary',
      Math.max(me.ready, job.until - v.elapsed),
    )
  if (!me.ghost && center) {
    if (!v.bridge && m.bridge.includes(r)) option('展开浮桥', () => act('bridge'))
    if (r === m.device[0] && [0, 2, 4].includes(v.map))
      option(m.device[1], () => act('device'), '', v.deviceCD)
  }
  if (!me.ghost) {
    const hatch = m.rooms[r]?.hatch
    if (hatch) {
      if (dist(self, hatch) <= 84)
        option('暗道 → ' + m.rooms[hatch.to].label, () => act('tunnel'), 'secret', me.hatchCD)
      else if (me.to === -1) option('走向暗道', () => routeTo(r, 'hatch'), 'secret', me.hatchCD)
    }
    if (center && !r && me.call && !v.jam) option('召集会议', () => act('call'))
    if (center && m.gates.includes(r) && (bad || me.role === 'tech'))
      option('跃迁', () => act('jump'), '', me.jump)
    if (center && v.map === 3 && [1, 7].includes(r)) option('乘车', () => act('ride'), '', me.jump)
    if (me.role === 'scan' || (v.map === 1 && center && !r))
      option(
        '扫描',
        () => {
          act('scan')
          mapPanel()
        },
        '',
        me.scan,
      )
    if (bad && !v.jam) option('制造故障', () => act('jam'), 'warn', v.jamCD)
  }
  if (me.to !== -1) option('停止寻路', () => act('move', { x: 0, y: 0 }))
  if (!options.length) option('查看地图', mapPanel)
  const key = JSON.stringify(options) + can() + r + job?.id
  if (key === actionKey) return
  actionKey = key
  topAction = options.find((o) => !o.delay)?.fn
  $('.actions').replaceChildren(
    ...options.map((o) => {
      const b = btn(o.label + (o.delay ? ' ' + o.delay + 's' : ''), 'op ' + o.cls, o.fn)
      b.disabled = !can() || !!o.delay
      return b
    }),
  )
}
function updateHud() {
  const r = roomOf(m, self),
    fog = v.clearAir ? -1 : weather(v.map, v.elapsed)
  $('.role').textContent = me.ghost ? '失联回声' : roles[me.role]
  $('.time').textContent = clock(v.left)
  $('.progressText').textContent = '全队 ' + v.teamJobs + ' / ' + v.total
  $('progress').value = v.teamJobs
  for (const [i, b] of [...$('.jobs').children].entries()) {
    const j = me.jobs[i]
    const timing = j.until > v.elapsed
    b.querySelector('.category').textContent = j.done
      ? '✓'
      : j.group === 'long'
        ? j.step + 1 + '/2'
        : j.group === 'visual' && !v.visual
          ? '短程'
          : groupNames[j.group]
    b.querySelector('span').textContent = m.rooms[j.id].label
    b.querySelector('small').textContent = timing ? seconds(j.until - v.elapsed) + 's' : taskLabel(v.map, j)
    b.title = missionTitle(v.map, j, v.visual) + (j.next >= 0 ? ' → ' + m.rooms[j.next].label : '')
    b.disabled = j.done || !can()
    b.classList.toggle('done', j.done)
    b.classList.toggle(
      'focus',
      !j.done && ((me.to === j.id && me.goal === 'station') || inReach(m, self, j.id)),
    )
  }
  $('.place').textContent = r === -1 ? m.name + ' · 通道' : m.name + ' · ' + m.rooms[r].label
  $('.alert').hidden = !v.jam
  const alarm = $('.alert')
  if (alarm.dataset.repairs !== v.repairs.join()) {
    alarm.dataset.repairs = v.repairs.join()
    alarm.replaceChildren(el('b'), ...v.repairs.map((i) => btn(m.rooms[i].label, '', () => routeTo(i))))
  }
  if (v.jam) alarm.firstChild.textContent = '抢修 ' + seconds(v.jam) + 's'
  const feed = $('.feed')
  const ids = v.visible.filter((p) => p.fx === 'certified').map((p) => p.id)
  feed.textContent = me.recordTime
    ? '门禁记录\n' +
      me.records
        .map(
          (e) =>
            e.id + ' 号 → ' + m.rooms[e.room].label + ' · ' + Math.floor((v.elapsed - e.at) / 1000) + 's 前',
        )
        .join('\n')
    : ids.length
      ? '✦ ' + ids.join('、') + ' 号 · ' + effects[v.map] + '认证'
      : v.clearAir
        ? '空气净化 ' + seconds(v.clearAir) + 's'
        : v.bridge
          ? '浮桥展开 ' + seconds(v.bridge) + 's'
          : ''
  feed.hidden = !feed.textContent
  $('.info').textContent = me.ghost
    ? '回声状态 · 仍可检修'
    : me.clue
      ? '你目击了 ' + me.clue + ' 号的脉冲'
      : fog === -2
        ? '离子风暴'
        : fog > 0
          ? '孢子雾 · ' + m.rooms[fog].label
          : me.to >= 0
            ? '正在前往 ' +
              m.rooms[me.to].label +
              (me.goal === 'station' ? ' · 终端' : me.goal === 'hatch' ? ' · 暗道' : ' · 中央')
            : me.role === 'rift'
              ? '脉冲 ' +
                (me.cd ? seconds(me.cd) + 's' : '就绪') +
                (me.allies.length ? ' · 同伴 ' + me.allies[0] + ' 号' : '')
              : '点击任务自动寻路'
  actionRow()
  chart($('.mini canvas'), v.map, v, self)
  if (modalType === 'map') chart($('.largeMap'), v.map, v, self, 'full')
  if (
    modalType === 'task' &&
    (!inReach(m, self, taskId) || !me.jobs.some((j) => j.id === taskId && !j.done) || !can())
  )
    close()
}
function council() {
  const g = v.meeting,
    box = el('section', 'council'),
    left = el('div', 'voters'),
    right = el('div', 'chat')
  add(
    left,
    el('h2', '', g.found ? '发现失联信标' : '紧急会议'),
    el(
      'p',
      '',
      g.caller +
        ' 号' +
        (g.found
          ? ' 在' + (m.rooms[g.room]?.label || '通道') + '报告了 ' + g.found + ' 号'
          : ' 在中央台召集了全员'),
    ),
    el('b', 'voteStatus'),
    el('div', 'choices'),
  )
  const list = el('div', 'messages')
  const input = el('input')
  input.maxLength = 96
  input.placeholder = !me ? '旁观中' : me.ghost ? '失联后仅可收听和阅读' : '说说你看到了什么…'
  const send = () => {
    const text = input.value.trim()
    if (text) {
      act('say', { text })
      input.value = ''
    }
  }
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) send()
  }
  const quick = btn('', 'quick', () => act('say', { text: '我目击了 ' + me.clue + ' 号释放脉冲。' }))
  if (me?.clue) quick.textContent = '报告目击 · ' + me.clue + ' 号'
  quick.hidden = !me?.clue
  add(
    right,
    el('h3', '', '会议频道'),
    list,
    quick,
    add(el('div', 'compose'), input, btn('发送', 'primary', send)),
  )
  root.replaceChildren(add(box, left, right))
}
function updateCouncil() {
  const g = v.meeting,
    paused = !can() || !me || me.ghost
  const key = [!!g.discussion, me?.voted, paused].join()
  $('.voteStatus').textContent = g.discussion
    ? '讨论 ' + seconds(g.discussion) + ' 秒后可投票'
    : (me?.voted >= 0 ? '已投票' : '匿名投票') + ' · 剩余 ' + seconds(v.remaining) + ' 秒'
  if (voteKey !== key) {
    voteKey = key
    const buttons = [...session.players, { seat: 0 }].map((p) => {
      const dead = g.dead.includes(p.seat)
      const b = btn('', 'choice', () => act('vote', { target: p.seat }))
      add(
        b,
        p.seat ? pilotLabel(p) : el('b', '', '跳过本轮'),
        dead ? el('small', '', '失联') : me?.voted === p.seat ? icon('check') : null,
      )
      b.disabled = paused || dead || g.discussion > 0 || me.voted >= 0
      b.classList.toggle('dead', dead)
      return b
    })
    $('.choices').replaceChildren(...buttons)
    for (const el of document.querySelectorAll('.chat button,.chat input')) el.disabled = paused
  }
  const chat = JSON.stringify(g.chat)
  if (chat !== chatKey) {
    chatKey = chat
    const list = $('.messages')
    const bottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40
    list.replaceChildren(
      ...g.chat.map((msg) =>
        add(
          el('div', 'message'),
          pilotLabel(session.players.find((p) => p.seat === msg.id)),
          el('p', '', msg.text),
        ),
      ),
    )
    if (bottom) list.scrollTop = list.scrollHeight
  }
}
function result() {
  const g = v.meeting
  const box = el('section', 'center outcome')
  if (g.removed) add(box, portraitOf(g.removed))
  add(
    box,
    el('h2', '', g.removed ? names[g.removed] + ' 已离舱' : '无人离舱'),
    el('p', '', g.tally.flatMap((n, i) => (n ? [(i ? i + ' 号' : '跳过') + ' × ' + n] : [])).join('   ·   ')),
    el('div', 'count'),
  )
  root.replaceChildren(box)
}
function end() {
  const box = el('section', 'center end')
  const win = me && roleTeam(me.role) === v.winner
  add(
    box,
    el('b', 'label', m.name + '   /   ' + (me ? (win ? '航行成功' : '航行失败') : '结算')),
    el('h1', '', v.winner + '获胜'),
    el('p', '', v.why),
  )
  const roster = el('div', 'roster')
  for (const a of v.reveal) {
    const row = add(
      el('div', a.role === 'rift' ? 'enemy' : ''),
      pilotLabel(session.players.find((p) => p.seat === a.id)),
      el('b', '', roles[a.role]),
    )
    roster.append(row)
  }
  add(box, roster, btn('返回房间', 'primary', leave))
  root.replaceChildren(box)
}
const keys = new Set()
let joy = [0, 0],
  lastMove = '',
  prev = 0
function drive() {
  if (!can() || v.phase !== 'run' || !me || me.transit || !modal.hidden) return
  const x =
    joy[0] || Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'))
  const y =
    joy[1] || Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'))
  const val = x || y ? x.toFixed(2) + ',' + y.toFixed(2) : ''
  const now = performance.now()
  if ((!val && !lastMove) || (val && now - prev < (val === lastMove ? 122 : 48))) return
  lastMove = val
  prev = now
  act('move', { x, y })
}
function stop() {
  keys.clear()
  joy = [0, 0]
  if (lastMove && can() && v.phase === 'run') act('move', { x: 0, y: 0 })
  lastMove = ''
}
window.addEventListener('blur', stop)
document.addEventListener('visibilitychange', stop)
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    close()
    return
  }
  if (e.target.tagName === 'INPUT' || v?.phase !== 'run' || !me || me.transit || !can() || e.repeat) return
  const key = e.key.toLowerCase()
  if (key === 'm' && (!modalType || modalType === 'map')) {
    mapPanel()
    return
  }
  if (modalType) return
  if (key === 'e') {
    topAction?.()
    return
  }
  if (['a', 'd', 's', 'w', 'arrowright', 'arrowleft', 'arrowup', 'arrowdown'].includes(key)) {
    e.preventDefault()
    keys.add(key)
    drive()
  }
})
window.addEventListener('keyup', (e) => {
  keys.delete(e.key.toLowerCase())
  drive()
})
function accept(next) {
  if (!next?.data || (session?.matchId === next.matchId && next.window < session.window)) return
  const last = v,
    old = session
  session = next
  v = next.data
  id = next.me.seat
  m = maps[v.map]
  me = v.me
  self = v.visible.find((a) => a.id === id)
  names = Object.fromEntries(next.players.map((p) => [p.seat, p.name]))
  if (old?.canAct && !can()) {
    stop()
    close()
    actors = []
  }
  const key = [next.matchId, id, v.phase, !!me, v.phase === 'pick' && can()].join('/')
  if (key !== scene) {
    stop()
    close()
    scene = key
    actors = []
    topAction = null
    actionKey = voteKey = chatKey = ''
    document.body.dataset.phase = v.phase
    world.hidden = v.phase !== 'run' || !me
    ;({ pick: initPick, intro, run: hud, meeting: council, result, end })[v.phase]()
    sound.play(
      v.phase === 'meeting' ? [820, 460, 820] : v.phase === 'end' ? [392, 494, 587, 784] : [392, 587],
    )
  }
  if (last?.me && me && me.jobs[1].step > last.me.jobs[1].step)
    flash('设备已启动，12 秒后去' + m.rooms[me.jobs[1].id].label + '完成第二步')
  if (me?.transit && !last?.me?.transit) {
    stop()
    close()
    sound.play([450, 290, 150])
  }
  if (last && v.teamJobs > last.teamJobs) sound.play([550, 830])
  if (last && !last.jam && v.jam) sound.play([220, 165, 220])
  if (last?.me && !last.me.ghost && me?.ghost) {
    close()
    sound.play([420, 310, 120])
  }
  if (v.phase === 'run' && self) updateHud()
  if (v.phase === 'meeting') updateCouncil()
  if ($('.count')) $('.count').textContent = seconds(v.remaining)
  if ($('.watchText'))
    $('.watchText').textContent =
      '第 ' +
      v.round +
      ' 轮 · 任务 ' +
      v.teamJobs +
      ' / ' +
      v.total +
      ' · ' +
      clock(v.left) +
      (v.jam ? ' · 故障 ' + seconds(v.jam) + 's' : '')
  updateRadio()
  status()
}
const sdk = connect({
  host,
  onView: accept,
  onVoice(state) {
    channel = state
    sound.duck(state.transmitting || state.receiving)
    updateRadio()
  },
  onStatus: (ok) => {
    online = ok
    if (!ok) {
      stop()
      close()
      actors = []
    }
    if (session) accept(session)
  },
})
sdk.connected.catch((e) => {
  $('.loading').textContent = e.message
})
let lastPaint = 0
function animate(t) {
  requestAnimationFrame(animate)
  if (v?.phase !== 'run' || !self || document.hidden) return
  drive()
  const factor = Math.min(1, (t - lastPaint) / 62)
  lastPaint = t
  actors = v.visible.map((p) => {
    const old = actors.find((a) => a.id === p.id)
    if (!old || dist(old, p) > 110) return { ...p }
    return { ...p, x: old.x + (p.x - old.x) * factor, y: old.y + (p.y - old.y) * factor }
  })
  draw(world, v, id, names, t, actors)
}
requestAnimationFrame(animate)
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) sdk.close()
})
