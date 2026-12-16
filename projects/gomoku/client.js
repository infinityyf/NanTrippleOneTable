import { connect } from './sdk/client.js'
import host from '/config.js'
import { board, coord } from './board.js'
import { $, player, el, button, tool, unlock, chime } from './ui.js'

let view, pending, online = true, replay = null, choice = null, lastRead = 0
let noticeTimer, resultTimer, expired = false, syncing = false, requiredWindow = 0
const settings = { confirm: false, numbers: false, sounds: true }
const panel = $('#panel')
const talk = $('#talk')
const prompt = $('#prompt')
const paint = board(choose)
const sdk = connect({host, onView: update, onStatus})
const players = [player($('#black'), sdk, notify), player($('#white'), sdk, notify)]
const undo = tool('undo', '悔棋', () => propose('undo'))
const draw = tool('draw', '求和', () => propose('draw'))
const resign = tool('resign', '认输', () => confirmAction('确认认输？', '本局将立即结束，对方获胜。', {type:'resign'}))
const record = tool('record', '棋谱', () => review(view.data.moves.length))
const chat = tool('chat', '聊天', openChat)
tool('options', '设置', options)
$('nav').inert = true
$('#first').onclick = () => review(0)
$('#prev').onclick = () => review(replay - 1)
$('#next').onclick = () => review(replay + 1)
$('#live').onclick = () => review(null)
$('#replay input').oninput = e => review(+e.target.value)
for (const d of [panel,talk]) {
  d.querySelector('.close').onclick = () => d.close()
  d.addEventListener('click', e => {
    const r = d.getBoundingClientRect()
    if (e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) d.close()
  })
}
document.addEventListener('pointerdown', () => { if (settings.sounds) unlock() })
document.addEventListener('keydown', e => {
  if (settings.sounds) unlock()
  if (e.key === 'Escape' && !panel.open && !talk.open) {
    choice = null
    review(null)
  }
})
addEventListener('pagehide', () => sdk.close(), {once:true})
sdk.connected.catch(e => { $('#turn').textContent = e.message })
const canAct = () => view && view.status === 'active' && view.me.seat && view.canAct && online && !expired && !pending && !syncing && view.window >= requiredWindow
const canPlace = () => canAct() && !view.data.chooser && !view.data.offer && replay === null && view.me.seat === view.data.turn
const name = seat => view.players.find(p => p.seat === seat)?.name || '旁观者'
function notify(text) {
  clearTimeout(noticeTimer)
  $('#toast').textContent = text
  $('#toast').hidden = false
  noticeTimer = setTimeout(() => $('#toast').hidden = true, 3000)
}
function onStatus(up) {
  const restored = !online && up
  online = up
  if (!up) {
    choice = null
    if (panel.dataset.mode === 'confirm') panel.close()
  }
  if (restored) {
    syncing = true
    sdk.refresh().catch(() => notify('同步失败，请刷新页面'))
  }
  render()
}

// Only accept a new intention after the previous command is accounted for.
// The host also pushes the view independently of the command reply.
async function submit(action) {
  if (!canAct()) return false
  const id = crypto.randomUUID()
  const start = view.window
  pending = action
  choice = null
  render()
  let receipt
  try {
    receipt = await sdk.act(action, start, id)
  } catch (err) {
    if (['NETWORK','TIMEOUT'].includes(err.code)) {
      try { receipt = await sdk.receipt(id) } catch {}
    }
    if (!receipt) {
      if (['ROOM_EXPIRED','MATCH_RELEASED','GAME_OFFLINE'].includes(err.code)) expired = true
      const message = err.code === 'STALE_WINDOW' ? '局面已更新，请重新确认' :
        ['NETWORK','TIMEOUT'].includes(err.code) ? '结果待确认，请核对最新棋局' : err.message
      if (talk.open) $('#chat-note').textContent = message
      else notify(message)
    }
  } finally {
    requiredWindow = Math.max(requiredWindow, receipt?.window ?? start)
    if (!expired && (!receipt || view.window < requiredWindow)) {
      try { await sdk.refresh() } catch { notify('等待重新同步') }
    }
    pending = null
    render()
  }
  return !!receipt
}
function choose(i) {
  if (!canPlace() || view.data.board[i]) return
  if (settings.confirm) {
    choice = i
    render()
  } else place(i)
}
function place(i) {
  if (!canPlace() || i === null || view.data.board[i]) return
  submit({ type: 'place', x: i % 15, y: Math.floor(i / 15) })
}
function update(next) {
  const same = next.matchId === view?.matchId
  if (same && next.window < view.window) return
  syncing = false
  const previous = same ? view.data : null
  const d = next.data
  const animate = previous && d.moves.length === previous.moves.length + 1
  const changed = !same || previous?.moves.length !== d.moves.length || !!previous?.offer !== !!d.offer || next.me.seat !== view.me.seat || next.canAct !== view.canAct
  const ended = next.status !== 'active' && (!same || next.status !== view.status)
  if (!same) {
    lastRead = d.chat.at(-1)?.id ?? 0
    replay = null
    expired = false
    requiredWindow = 0
    clearTimeout(resultTimer)
    panel.close()
    talk.close()
    $('#messages').removeAttribute('data-id')
  }
  if (changed) {
    choice = null
    if (panel.dataset.mode === 'confirm') panel.close()
  }
  if (previous?.offer && !d.offer && !ended) {
    if (d.moves.length < previous.moves.length) notify('已退回到请求方落子前')
    else if (d.locked && !previous.locked) notify('选边完成，黑棋先行')
    else notify('请求已结束，继续对弈')
  }
  if (d.offer && !previous?.offer) {
    replay = null
    panel.close()
    talk.close()
  }
  if (replay !== null) replay = Math.min(replay, d.moves.length)
  view = next
  if (ended) {
    replay = null
    panel.close()
    talk.close()
    clearTimeout(resultTimer)
    resultTimer = setTimeout(() => {
      if (view.matchId !== next.matchId || view.status === 'active') return
      if (replay === null && !panel.open && !talk.open) result()
    }, animate ? 1320 : 260)
  }
  if (settings.sounds && animate) chime(false)
  if (settings.sounds && previous && ended && next.status === 'finished') chime(true)
  render(!!animate)
}
function review(n) {
  if (!view) return
  choice = null
  replay = n === null ? null : Math.max(0, Math.min(view.data.moves.length, n))
  render()
}
function caption() {
  const { winner } = view.data
  if (view.status === 'aborted') return '本局已中止'
  if (winner === 0) return '和棋'
  if (winner === view.me.seat) return '你赢了'
  return (winner === view.data.seats[0] ? '黑棋' : '白棋') + '获胜'
}
function render(animate = false) {
  if (!view) return
  const d = view.data
  const active = view.status === 'active'
  const reviewing = replay !== null
  const moves = reviewing ? d.moves.slice(0, replay) : d.moves
  const n = moves.length
  const me = view.me.seat
  const other = d.turn !== me
  const black = d.turn === d.seats[0]
  const mine = d.seats.indexOf(me)
  const remaining = d.requests[mine]
  const disabled = !canAct() || !!d.chooser || !!d.offer || !remaining
  $('main').classList.add('ready')
  $('nav').inert = false
  players.forEach((paintPlayer, i) => paintPlayer(view, d.seats[i],
    active && !reviewing && !d.offer && !d.chooser ? d.turn : null, i ? Math.floor(n / 2) : Math.ceil(n / 2)))
  $('#count').textContent = reviewing ? n + ' / ' + d.moves.length + ' 手' : '第 ' + (n + Number(active)) + ' 手'
  $('#last').textContent = n ? '末手 ' + coord(moves.at(-1)) : '黑先白后'
  $('#turn').textContent = reviewing ? '棋谱回放' : !active ? caption() : expired ? '本局已关闭' :
    !online ? '断线重连中…' : syncing || view.window < requiredWindow ? '正在同步…' : !me ? '旁观 · ' + (black ? '黑' : '白') + '方回合' : !view.canAct ? '仅观看 · 请接管座位' :
    pending ? '正在确认…' : d.chooser ? '请选择先后手' : d.offer ? '协商中' : other ? (view.players.find(p => p.seat === d.turn)?.bot ? '大师思考中' : '对方思考中') : '轮到你落子'
  paint({ moves, play: !!canPlace(), line: n === d.moves.length ? d.line : [], white: !black,
    preview: choice ?? (pending?.type === 'place' && view.data.board[pending.y * 15 + pending.x] === 0
      ? pending.y * 15 + pending.x : null), number: reviewing || settings.numbers,
    animate: animate && !reviewing })
  $('nav').hidden = reviewing
  $('#replay').hidden = !reviewing
  $('#replay input').max = d.moves.length
  $('#replay input').value = n
  $('#first').disabled = $('#prev').disabled = n === 0
  $('#next').disabled = n === d.moves.length
  undo.disabled = disabled || n <= mine
  draw.disabled = disabled
  resign.disabled = !canAct()
  undo.hidden = draw.hidden = resign.hidden = !active || !me
  record.disabled = !n || !!d.offer
  chat.classList.toggle('unread', !talk.open && lastRead < (d.chat.at(-1)?.id ?? 0))
  if (talk.open) renderChat()
  banner()
}

function banner() {
  const { offer, chooser, locked, seats, asked } = view.data
  const seat = view.me.seat
  const picking = !locked && !offer && canAct() && !asked.includes(seat)
  const key = [view.status, !!canAct(), seat, picking, offer?.seat, offer?.kind, choice, replay !== null].join()
  if (prompt.dataset.key === key) return
  prompt.dataset.key = key
  prompt.replaceChildren()
  prompt.hidden = replay !== null || (!picking && !offer && choice === null && view.status === 'active')
  if (prompt.hidden) return
  if (view.status !== 'active') {
    prompt.append(button('查看结算', result), button('返回房间', back, 'primary'))
  } else if (choice !== null) {
    const i = choice
    prompt.append(button('取消', () => { choice = null; render() }), button('落子 ' + coord(i), () => place(i), 'primary'))
  } else if (picking && chooser === seat) {
    const pick = (label, color) => button(label, () => submit({ type:'color', color }))
    prompt.append(pick('执黑先手', 'black'), pick('执白后手', 'white'), pick('随机', 'random'))
  } else if (picking) {
    const black = seats[0] === seat
    prompt.append(el('b', black ? '你执黑先手' : '你执白后手'),
      button(black ? '申请执白' : '申请执黑', () => submit({ type:'offer', kind:'switch' })),
      button('随机选边', () => submit({ type:'offer', kind:'shuffle' })))
  } else if (offer) {
    const own = offer.seat === view.me.seat
    const what = { draw:'求和', undo:'悔棋 ' + offer.count + ' 手', switch:'交换黑白', shuffle:'随机选边' }[offer.kind]
    prompt.append(el('b', (own ? '已请求' : view.me.seat ? '对方请求' : '请求') + what))
    if (!canAct()) return
    if (own) prompt.append(button('撤销', () => submit({ type:'cancel' })))
    else prompt.append(button('拒绝', () => submit({ type:'answer', accept:false })),
      button('同意', () => submit({ type:'answer', accept:true }), 'primary'))
  }
}
function modal(mode, title, ...children) {
  panel.dataset.mode = mode
  $('#title').textContent = title
  $('#content').replaceChildren(...children)
  panel.showModal()
}
function confirmAction(title, text, action) {
  const row = el('footer')
  row.append(button('取消', () => panel.close()), button('确认', () => {
    panel.close()
    submit(action)
  }, 'primary'))
  modal('confirm', title, el('p', text), row)
}
function propose(kind) {
  const me = view.me.seat
  const n = view.data.requests[view.data.seats.indexOf(me)]
  const back = view.data.turn === me ? 2 : 1
  const detail = kind === 'undo' ? '同意后撤回最近 ' + back + ' 手，由你重新落子。' : '同意后本局以和棋结束。'
  confirmAction(kind === 'undo' ? '请求悔棋？' : '向对手求和？',
    detail + '本局还可发起 ' + n + ' 次请求。', { type: 'offer', kind })
}
function back() { sdk.back().catch(() => notify('请使用顶部的返回房间')) }
function result() {
  const d = view.data
  const reason = {five:'五子连珠', agreed:'双方同意和棋', full:'棋盘已满', resign:'对手认输'}[d.reason] || '未计分'
  const desc = d.reason === 'resign' ? name(d.seats.find(s => s !== d.winner)) + ' 认输' : reason
  const scores = el('section', '', 'scores')
  d.seats.forEach((seat, i) => {
    const row = el('div')
    row.append(el('span', (i ? '白棋　' : '黑棋　') + name(seat)),
      el('b', view.results.find(r => r.seat === seat)?.score?.toString() ?? '—'))
    scores.append(row)
  })
  const buttons = el('footer')
  const replayButton = button('复盘', () => { panel.close(); review(d.moves.length) })
  replayButton.disabled = !d.moves.length
  buttons.append(replayButton, button('回房再玩', back, 'primary'))
  modal('result', caption(), el('p', desc + '　·　共 ' + d.moves.length + ' 手'), scores, buttons,
    el('small', '回到原房后，由房主开始下一局。'))
}
function options() {
  const fields = el('div', '', 'fields')
  for (const [key, title] of [['confirm','落子前确认'], ['numbers','显示手数'], ['sounds','棋子与结算音效']]) {
    const label = el('label', title)
    const toggle = el('input')
    toggle.type = 'checkbox'
    toggle.checked = settings[key]
    toggle.onchange = () => {
      settings[key] = toggle.checked
      if (key === 'sounds' && toggle.checked) unlock()
      choice = null
      render()
    }
    label.append(toggle)
    fields.append(label)
  }
  modal('options', '设置与棋规', fields,
    el('p', '黑先白后，轮流在交叉点落子。横、竖或斜向连成五子及以上即胜。无禁手，不限每手时间。胜方得 1 分，负方或和棋得 0 分。'),
    el('p', '人机局先选黑白。双人局首手前，每人可提议一次换色或随机选边，对方同意后生效。首手落下即锁定颜色。'),
    el('p', '悔棋与求和每人共可请求 3 次。悔棋退回到自己上次落子前。AI 同意悔棋、拒绝求和。'),
    el('p', '拖动瞄准，移出棋盘取消。也可用方向键和回车。点击真人头像查看资料及好友选项。顶部换房可暂离，原局进行中可返回。'),
    button('返回房间', back))
}
function openChat() {
  talk.showModal()
  $('#chat-note').textContent = ''
  chat.classList.remove('unread')
  renderChat()
  if (canAct()) $('.send input').focus()
}
function renderChat() {
  const messages = $('#messages')
  const list = view.data.chat
  const id = list.at(-1)?.id ?? 0
  if (messages.dataset.id !== String(id)) {
    const bottom = messages.scrollHeight - messages.clientHeight - messages.scrollTop < 20
    messages.dataset.id = id
    messages.replaceChildren()
    list.forEach(m => {
      const item = el('div', '', m.seat === view.me.seat ? 'sent' : '')
      item.append(el('small', name(m.seat)), el('span', m.text))
      messages.append(item)
    })
    if (!id) messages.append(el('p','暂无消息'))
    if (bottom || list.at(-1)?.seat === view.me.seat) messages.scrollTop = messages.scrollHeight
  }
  lastRead = id
  $('.send input').disabled = !view.canAct || !online || view.status !== 'active'
  $('.send button').disabled = !canAct()
  $('.send input').placeholder = !view.me.seat ? '旁观时仅可阅读' : view.status !== 'active' ? '请回房继续聊天'
    : !view.canAct ? '请先接管座位' : '说点什么…'
}
$('.send button').onclick = sendChat
$('.send input').onkeydown = e => {
  if (e.key === 'Enter' && !e.isComposing) sendChat()
}
async function sendChat() {
  const field = $('.send input')
  const text = field.value.trim()
  if (!text || !canAct()) return
  $('#chat-note').textContent = ''
  if (await submit({type:'chat', text}) && field.value.trim() === text) field.value = ''
  field.focus()
}
