import { connect } from './sdk/client.js'
import host from '/config.js'
import { motion } from './motion.js'
import { maps, roles, roleNotes, roomOf, weather, roleTeam } from './maps.js'
import { missionTitle, inReach, taskLabel, groupNames, effects } from './missions.js'
import { controls } from './actions.js'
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
  mapFocus = -1,
  lastStatus = '',
  notice = '',
  timer,
  chatKey = '',
  voteKey = '',
  picker = 0,
  loading = false
const poses = motion()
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
    else {
      const sent = performance.now()
      await sdk.input(action, key)
      if (action.type === 'move' && can()) poses.latency(performance.now() - sent)
    }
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
function mapPanel(focus = -1) {
  if (modalType === 'map') {
    close()
    return
  }
  stop()
  modalType = 'map'
  mapFocus = Number.isInteger(focus) ? focus : -1
  const box = dialog(m.name, close)
  box.classList.add('mapPanel')
  const plan = el('canvas', 'largeMap')
  plan.width = 1120
  plan.height = 670
  chart(plan, v.map, v, self, 'full', mapFocus)
  const note =
    mapFocus >= 0
      ? '已标出' + m.rooms[mapFocus].label + '，关闭地图后手动前往。'
      : '蓝点是你，黄框为任务。靠近紫色格栅可查看暗道出口。'
  add(box, plan, el('p', '', note + m.rule))
  const list = el('div', 'destinations')
  for (const room of m.rooms) {
    const tile = el('span', '', room.label)
    tile.dataset.job = String(me.jobs.some((j) => !j.done && j.id === room.id))
    if (room.id === mapFocus) tile.classList.add('selected')
    list.append(tile)
  }
  box.append(list)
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
      if (roomOf(m, self) !== j.id || !inReach(m, self, j.id)) mapPanel(j.id)
      else if (j.until > v.elapsed || me.ready)
        flash('等待设备就绪 · ' + seconds(Math.max(j.until - v.elapsed, me.ready)) + 's')
      else openJob(j)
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
      length = Math.hypot(x, y),
      d = Math.max(r, length)
    joy = length < 6 ? [0, 0] : [x / d, y / d]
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
function openJob(j) {
  if (!can()) return
  stop()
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
function perform(option) {
  if (!option.enabled || !can() || modalType || me.transit) return
  if (option.type === 'task') return openJob(option.job)
  if (option.type === 'disable') return act('disable', { target: option.target })
  act(option.type)
  if (option.type === 'scan') mapPanel()
}
const captions = {
  repair: '抢修', report: '报告', call: '会议', jam: '故障', scan: '扫描',
}
function actionRow() {
  const transit = $('.inTunnel')
  transit.hidden = !me.transit
  if (me.transit)
    transit.textContent =
      '暗道穿行  ›  ' + m.rooms[me.exit].label + '   ' + (me.transit / 1000).toFixed(1) + 's'
  const row = $('.actions')
  const options = controls(v, id)
  // Buttons stay mounted for the entire round, including when the player can no longer use them.
  const previous = new Map([...row.children].map((b) => [b.dataset.action, b]))
  for (const o of options) {
    let b = previous.get(o.type)
    if (!b) {
      const device = { 0: 'device', 2: 'heat', 4: 'leaf' }[v.map]
      const symbol = o.type === 'device' ? device : o.type
      const caption = o.type === 'device' ? o.label.slice(-2) : captions[o.type] || o.label.slice(0, 2)
      b = add(btn('', 'op'), icon(symbol), el('b', '', caption), el('small'), el('kbd'))
      b.dataset.action = o.type
      b.style.gridArea = o.type
      row.append(b)
    }
    previous.delete(o.type)
    const disabled = !can() || !o.enabled
    const signature = [o.label, o.hint, o.kind, o.key, o.target, o.job?.id, o.job?.step, disabled].join('/')
    if (b.dataset.state !== signature) {
      b.dataset.state = signature
      b.className = 'op ' + o.kind
      const badge = b.querySelector('small')
      const target = o.enabled && (o.type === 'disable' || o.type === 'report')
      badge.textContent = target ? o.hint : o.hint.match(/^(?:冷却|等待) (\d+s)$/)?.[1] || ''
      badge.hidden = !badge.textContent
      b.title = o.label + ' · ' + o.hint
      b.setAttribute('aria-label', o.label + ' ' + o.hint)
      b.querySelector('kbd').hidden = !o.key
      b.querySelector('kbd').textContent = o.key || ''
      b.dataset.key = o.key || ''
      if (o.key) b.setAttribute('aria-keyshortcuts', o.key)
      else b.removeAttribute('aria-keyshortcuts')
      b.disabled = disabled
      b.onclick = () => perform(o)
    }
  }
  for (const b of previous.values()) b.remove()
  const route = options.find((o) => o.enabled && o.type === 'tunnel')
  if (route) $('.info').textContent = route.label + ' ' + route.hint
}
function say(node, text) {
  if (node.textContent !== text) node.textContent = text
}
let miniKey = ''
function updateHud() {
  const r = roomOf(m, self),
    fog = v.clearAir ? -1 : weather(v.map, v.elapsed)
  say($('.role'), me.ghost ? '失联回声' : roles[me.role])
  say($('.time'), clock(v.left))
  say($('.progressText'), '全队 ' + v.teamJobs + ' / ' + v.total)
  const meter = $('progress')
  if (meter.value !== v.teamJobs) meter.value = v.teamJobs
  for (const [i, b] of [...$('.jobs').children].entries()) {
    const j = me.jobs[i]
    const timing = j.until > v.elapsed
    say(b.querySelector('.category'), j.done
      ? '✓'
      : j.group === 'long'
        ? j.step + 1 + '/2'
        : j.group === 'visual' && !v.visual
          ? '短程'
          : groupNames[j.group])
    say(b.querySelector('span'), m.rooms[j.id].label)
    say(b.querySelector('small'), timing ? seconds(j.until - v.elapsed) + 's' : taskLabel(v.map, j))
    const title = missionTitle(v.map, j, v.visual) + (j.next >= 0 ? ' → ' + m.rooms[j.next].label : '')
    if (b.title !== title) b.title = title
    if (b.disabled !== (j.done || !can())) b.disabled = j.done || !can()
    b.classList.toggle('done', j.done)
    b.classList.toggle('focus', !j.done && r === j.id && inReach(m, self, j.id))
  }
  say($('.place'), r === -1 ? m.name + ' · 通道' : m.name + ' · ' + m.rooms[r].label)
  $('.alert').hidden = !v.jam
  const alarm = $('.alert')
  if (alarm.dataset.repairs !== v.repairs.join()) {
    alarm.dataset.repairs = v.repairs.join()
    alarm.replaceChildren(el('b'), ...v.repairs.map((i) => btn(m.rooms[i].label, '', () => mapPanel(i))))
  }
  if (v.jam) alarm.firstChild.textContent = '抢修 ' + seconds(v.jam) + 's'
  const feed = $('.feed')
  const ids = v.visible.filter((p) => p.fx === 'certified').map((p) => p.id)
  say(feed, me.recordTime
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
        : ''
  )
  feed.hidden = !feed.textContent
  say($('.info'), me.ghost
    ? '回声状态 · 仍可检修'
    : me.clue
      ? '你看到 ' + me.clue + ' 号出刀了'
      : fog === -2
        ? '离子风暴'
        : fog > 0
          ? '孢子雾 · ' + m.rooms[fog].label
          : me.role === 'rift'
            ? (me.cd ? '击杀冷却 ' + seconds(me.cd) + 's' : '靠近目标点刀键') +
              (me.allies.length ? ' · 同伴 ' + me.allies[0] + ' 号' : '')
            : '点任务看位置 · 靠近后交互'
  )
  actionRow()
  const key = [Math.round(self.x / 5), Math.round(self.y / 5), v.repairs.join(','),
    ...me.jobs.map(j => j.done ? -1 : j.id)].join('/')
  if (miniKey !== key) {
    chart($('.mini canvas'), v.map, v, self)
    miniKey = key
  }
  if (modalType === 'map') chart($('.largeMap'), v.map, v, self, 'full', mapFocus)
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
    el('h2', '', g.found ? '发现尸体' : '紧急会议'),
    el(
      'p',
      '',
      g.caller +
        ' 号' +
        (g.found
          ? ' 在' + (m.rooms[g.room]?.label || '通道') + '发现了 ' + g.found + ' 号的尸体'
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
  const quick = btn('', 'quick', () => act('say', { text: '我看到 ' + me.clue + ' 号出刀了。' }))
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
  poses.input(x, y, now)
  if ((!val && !lastMove) || (val && lastMove && now - prev < (val === lastMove ? 122 : 35))) return
  lastMove = val
  prev = now
  act('move', { x, y })
}
function stop() {
  poses.input(0, 0, performance.now())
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
  if (e.target.tagName === 'INPUT' || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return
  if (v?.phase !== 'run' || !me || me.transit || !can() || e.repeat) return
  const key = e.key.toLowerCase()
  if (key === 'm' && (!modalType || modalType === 'map')) {
    mapPanel()
    return
  }
  if (modalType) return
  if (key === 'e' || key === 'r' || key === 'q') {
    $('.op[data-key="' + key.toUpperCase() + '"]:enabled')?.click()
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
    poses.reset()
  }
  const key = [next.matchId, id, v.map, v.round, v.phase, !!me, v.phase === 'pick' && can()].join('/')
  if (key !== scene) {
    stop()
    close()
    scene = key
    miniKey = ''
    poses.reset()
    voteKey = chatKey = ''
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
  if (v.phase === 'run' && self) {
    if (me.transit || last?.me?.transit || me.ghost !== last?.me?.ghost || !can()) poses.reset()
    poses.snapshot(v.visible, v.elapsed, performance.now())
    updateHud()
  }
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
      poses.reset()
    }
    if (session) accept(session)
  },
})
sdk.connected.catch((e) => {
  $('.loading').textContent = e.message
})
function animate(t) {
  requestAnimationFrame(animate)
  if (v?.phase !== 'run' || !self || document.hidden) return
  drive()
  const seat = can() && !me.transit ? id : null
  const actors = poses.render(m, v.visible, seat, performance.now())
  draw(world, v, id, names, t, actors)
}
requestAnimationFrame(animate)
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) sdk.close()
})
