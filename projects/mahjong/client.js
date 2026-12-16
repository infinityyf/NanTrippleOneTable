import { connect } from './sdk/client.js'
import host from '/config.js'
import { el, btn, section, tool, avatar, icon } from './ui.js'
import { table, side, porcelain } from './table.js'
import { choices, modeNames, modes, names, sorted, suit, wind, calls } from './tiles.js'
import { labels, guide } from './guide.js'
import { play, call, selectVoice, toggle, unlock, tileSound } from './sound.js'
const $ = (selector) => document.querySelector(selector)
const output = $('output'),
  aside = $('aside'),
  input = $('input')
let expired = false,
  view,
  selection = [],
  listen = false,
  panel = '',
  mode,
  limit = 1,
  online = true,
  busy = false,
  unknown = null,
  seq = null,
  timer,
  sound = false,
  voice = 'cn',
  fresh = 0
const bubbles = new Map()
const person = (i) => view.players.find((x) => x.seat === i)
const name = (i) => person(i)?.name || '牌桌'
const action = (type) => view.data.actions.find((a) => a.type === type)
const me = () => view.players.find((p) => p.id === view.me.id)?.seat ?? null
const can = () => !expired && online && view?.canAct && view.status === 'active' && me() !== null
const seatWind = (i) => {
  const q = view.data
  return wind[(q.seats.indexOf(i) - q.seats.indexOf(q.dealer) + q.seats.length) % q.seats.length]
}
function notice(text) {
  clearTimeout(timer)
  output.textContent = text
  if (text)
    timer = setTimeout(() => {
      output.textContent = ''
    }, 3500)
}
addEventListener('pointerdown', unlock, { once: true })
function select(k) {
  if (!can() || busy || unknown) return
  const { phase, hand, actions } = view.data
  if (phase === 'swap') {
    if (selection.includes(k)) selection = selection.filter((x) => x !== k)
    else if (selection.length < 3 && (!selection.length || suit(hand[selection[0]]) === suit(hand[k])))
      selection.push(k)
    else return notice('换出的三张牌须为同一门')
  } else {
    const a = actions.find((a) => a.tile === hand[k] && a.type === (listen ? 'listen' : 'discard'))
    if (!a) return notice('请选择可报听的牌')
    if (selection[0] === k) return send(a)
    selection = [k]
  }
  render()
}
select.nameOf = (t) => names[t]
const scene = table($('#board'), $('#felt'), $('#shadows'), $('#hits'), select, tileSound)
async function send(a, retry) {
  if (!can() || busy || !a || (unknown && !retry)) return
  busy = true
  const intent = retry || { a, w: view.window, id: crypto.randomUUID() }
  try {
    await sdk.act(intent.a, intent.w, intent.id)
    unknown = null
    if (a.type === 'chat') input.value = ''
    if (a.type === 'pass') call(names.length + calls.indexOf('过'))
  } catch (e) {
    if (e.code === 'ROOM_EXPIRED') {
      expired = true
      unknown = null
      notice('房间已到期')
      return
    }
    if (['NETWORK', 'TIMEOUT'].includes(e.code)) {
      unknown = intent
      try {
        await sdk.receipt(intent.id)
        unknown = null
      } catch {
        notice('正在确认上一次操作')
      }
    } else {
      unknown = null
      notice(e.code === 'STALE_WINDOW' ? '桌面已更新，请重新选择' : e.message)
    }
    await sdk.refresh().catch(() => {})
  } finally {
    busy = false
    selection = []
    listen = false
    render()
  }
}
async function recheck() {
  const intent = unknown
  if (!intent || expired) return
  try {
    await sdk.receipt(intent.id)
    unknown = null
    await sdk.refresh()
  } catch (e) {
    if (e.code === 'ROOM_EXPIRED') {
      expired = true
      unknown = null
      render()
      return
    }
    if (e.code === 'NO_RECEIPT' && intent.w === view.window && can()) return send(intent.a, intent)
    if (intent.w !== view.window) unknown = null
    notice('请确认最新牌局')
  }
  render()
}
function receive(v) {
  if (v.gameId !== 'mahjong' || (view?.matchId === v.matchId && v.window < view.window)) return
  if (!view || v.matchId !== view.matchId) {
    seq = null
    selection = []
    bubbles.clear()
    mode = modes(v.players.length)[0]
    notice('')
  }
  const q = v.data
  if (
    !v.canAct ||
    !view ||
    q.phase !== view.data.phase ||
    q.hand.join() !== view.data.hand.join() ||
    q.waiting
  ) {
    selection = []
    listen = false
  }
  const resume = seq === null
  const incoming = resume ? [] : q.events.filter((e) => e.id > seq)
  seq = q.events.at(-1)?.id ?? 0
  if (!document.hidden && online) {
    play(incoming, v.me.seat)
    for (const e of incoming)
      if (e.kind === '聊天') {
        bubbles.set(e.seat, e)
        if (panel !== 'chat') fresh++
        setTimeout(() => {
          if (bubbles.get(e.seat) === e) {
            bubbles.delete(e.seat)
            players()
          }
        }, 5700)
      }
  }
  view = v
  render(resume)
}
const sdk = connect({
  host,
  onView: receive,
  onStatus: (on) => {
    if (!on || !online) {
      seq = null
      bubbles.clear()
      selection = []
      listen = false
    }
    online = on
    if (view) render(!online || seq === null)
  },
})
sdk.connected.catch((e) => notice(e.message))
addEventListener('pagehide', () => sdk.close())
document.addEventListener('visibilitychange', () => {
  if (document.hidden) seq = null
})
function show(key) {
  panel = panel === key ? '' : key
  if (panel === 'chat') fresh = 0
  render()
  if (panel === 'chat' && innerWidth > 900) input.focus()
}
function players() {
  const q = view.data,
    wrap = $('#seats')
  wrap.replaceChildren()
  if (q.phase === 'choose') return
  for (const p of q.players) {
    const i = p.seat,
      u = person(i),
      j = side(view, i)
    const b = btn(
      '',
      () => show('seats'),
      'seat s' + j + (q.turn === i && q.phase === 'play' ? ' focus' : ''),
    )
    b.dataset.seat = i
    b.dataset.id = u.id
    b.title = u.name + ' · ' + u.id
    const meta = [
      q.dealer === i ? '庄' : seatWind(i),
      p.miss < 0 ? '' : '缺' + '万筒条'[p.miss],
      p.ready ? '听' : '',
      p.wins.length ? '胡×' + p.wins.length : '',
      p.float ? '飘' + p.float : '',
      p.flowers.map((t) => names[t]).join(''),
      p.initial.join(' '),
    ]
      .filter(Boolean)
      .join(' ')
    b.append(
      avatar(u),
      section(
        el('b', i + ' · ' + u.name + (me() === i ? ' · 我' : '')),
        section(el('small', meta), el('strong', (p.score > 0 ? '+' : '') + p.score)),
      ),
    )
    const e = bubbles.get(i)
    if (e) b.append(el('em', e.text || choices[e.voice], 'bubble'))
    wrap.append(b)
  }
}
function compass(q) {
  const dial = $('#dial')
  dial.replaceChildren()
  dial.hidden = q.phase === 'choose'
  if (dial.hidden) return
  dial.append(el('small', '余牌'), el('strong', q.left), el('small', '第 ' + q.round + ' 局'))
  for (const i of q.seats)
    dial.append(el('i', seatWind(i), 'w' + side(view, i) + (q.turn === i ? ' current' : '')))
}
function panelView() {
  const body = $('#panel')
  aside.hidden = !panel
  if (!panel) return
  body.replaceChildren(
    section(
      el('strong', { chat: '同桌聊天', seats: '在座玩家', guide: '本桌规则', voice: '语音设置' }[panel]),
      tool('close', '收起', () => show('')),
    ),
  )
  $('.composer').hidden = panel !== 'chat' || !can()
  if (panel === 'chat') {
    const hist = el('div', '', 'messages')
    for (const e of view.data.events.filter((e) => e.kind === '聊天'))
      hist.append(section(el('small', e.seat + ' 号 · ' + name(e.seat)), el('p', e.text || choices[e.voice])))
    if (!hist.childNodes.length) hist.append(el('p', '同桌玩家和观众都能看到消息'))
    body.append(hist)
    hist.scrollTop = hist.scrollHeight
    if (can()) {
      const quick = el('div', '', 'quick')
      choices.forEach((line, voice) => quick.append(btn('♪  ' + line, () => send({ type: 'quick', voice }))))
      body.append(quick)
    }
  }
  if (panel === 'seats') {
    for (const p of view.players) {
      const row = section(avatar(p), section(el('b', p.seat + ' 号 · ' + p.name), el('small', 'ID ' + p.id)))
      row.className = 'profile'
      body.append(row)
      const seat = view.data.players.find((x) => x.seat === p.seat)
      if (seat.shown.length)
        body.append(el('p', seat.initial.join(' · ') + '　' + seat.shown.map((t) => names[t]).join(' ')))
      if (seat.wins.length) body.append(el('p', '和牌　' + seat.wins.map((t) => names[t]).join(' ')))
    }
  }
  if (panel === 'guide') {
    const m = view.data.mode || mode
    body.append(
      el('h2', modeNames[m]),
      el('small', guide[m][0]),
      el('p', guide[m][1]),
      el('p', '点牌选中，再点一次打出。多人响应时按胡、碰杠、吃依次裁决。'),
      btn('查看席位与局内 ID', () => show('seats')),
    )
    for (const b of view.data.bills)
      body.append(el('p', b.from + ' → ' + b.to + '　' + b.why + '　' + b.points + ' 分'))
  }
  if (panel === 'voice') {
    body.append(
      btn(sound ? '关闭声音' : '开启声音', () => {
        sound = !sound
        toggle(sound)
        render()
      }),
    )
    for (const [code, label] of [
      ['cn', '普通话'],
      ['sc', '四川话'],
      ['bj', '北京话'],
    ])
      body.append(
        btn(
          label,
          () => {
            voice = code
            sound = true
            toggle(true)
            selectVoice(code)
            call(62)
            render()
          },
          voice === code && sound ? 'active' : '',
        ),
      )
    body.append(el('p', '选择语音可试听。报牌和快捷语跟随本机设置。手打文字静音。'))
  }
}
const post = () => {
  if (input.value.trim()) send({ type: 'chat', text: input.value.trim() })
}
$('.composer button').onclick = post
input.onkeydown = (e) => {
  if (e.key === 'Enter' && !e.isComposing) post()
}
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') show('')
})
function overlay(q) {
  const root = $('#overlay')
  root.replaceChildren()
  root.hidden = !['choose', 'done', 'between'].includes(q.phase) && view.status !== 'aborted'
  if (root.hidden) return
  if (q.phase === 'choose' && view.status === 'active') {
    const box = el('section', '', 'lobby'),
      list = el('div', '', 'variants')
    const title = section(
      el('small', '月 汀　/　友 人 卓'),
      el('h1', '月汀麻将'),
      el('p', view.players.map((p) => p.seat + ' · ' + p.name).join('　·　')),
    )
    for (const key of modes(view.players.length))
      list.append(
        btn(
          modeNames[key],
          () => {
            mode = key
            render()
          },
          key === mode ? 'active' : '',
        ),
      )
    const controls = section(
      ...[1, 4].map((n) =>
        btn(
          n === 1 ? '单局' : '四局',
          () => {
            limit = n
            render()
          },
          limit === n ? 'active' : '',
        ),
      ),
    )
    controls.className = 'switch'
    const detail = section(el('b', guide[mode][0]), el('p', guide[mode][1]))
    detail.className = 'detail'
    const ok =
      can() && action('start')
        ? btn('开局　›', () => send({ type: 'start', mode, limit }), 'gold')
        : el('span', '等待 ' + q.turn + ' 号 · ' + name(q.turn) + ' 选定玩法')
    const foot = section(controls, ok)
    foot.className = 'foot'
    box.append(title, list, detail, foot)
    root.append(box)
  } else {
    const box = el('section', '', 'summary')
    box.append(
      el('small', modeNames[q.mode] + '　/　第 ' + q.round + ' 局'),
      el('h1', view.status === 'aborted' ? '本桌已中止' : q.reason === '结算' ? '本局结算' : q.reason),
    )
    for (const p of [...q.players].sort((a, b) => b.score - a.score)) {
      const u = person(p.seat),
        gain = p.score - p.start
      const won = el('span', '', 'result-wins')
      if (p.wins.length) {
        won.title = '胡 ' + p.wins.map((t) => names[t]).join('、')
        won.append('胡')
        for (const t of p.wins) {
          const tile = el('canvas')
          tile.width = 72
          tile.height = 104
          tile.setAttribute('role', 'img')
          tile.ariaLabel = names[t]
          porcelain(tile.getContext('2d'), 36, 52, 66, t, 0, 0.228, 1)
          won.append(tile)
        }
      }
      const row = section(
        avatar(u),
        el('b', p.seat + ' · ' + u.name),
        won,
        el('strong', (gain > 0 ? '+' : '') + gain),
        el('small', '总分 ' + p.score),
      )
      row.className = 'result'
      box.append(row)
    }
    if (q.bonusTiles.length)
      box.append(
        el('small', (q.mode === 'gd' ? '马牌' : '鸟牌') + '　' + q.bonusTiles.map((t) => names[t]).join(' ')),
      )
    const ledger = el('div', '', 'bill')
    for (const b of q.bills)
      ledger.append(el('p', b.from + ' 号 → ' + b.to + ' 号　' + b.why + '　' + b.points + ' 分'))
    box.append(
      ledger,
      q.phase === 'between' && view.status === 'active'
        ? action('next') && can()
          ? btn('下一局', () => send({ type: 'next' }), 'gold')
          : el('span', '等待其余玩家')
        : btn('返回房间', () => sdk.back(), 'gold'),
    )
    root.append(box)
  }
}
// Only use already offered actions from this seat. In particular an
// ankan preview never comes from an opponent's concealed meld.
function actionButton(a, title, label) {
  const b = btn('', () => send(a), 'call')
  b.dataset.action = a.type
  b.ariaLabel = label
  b.title = label
  const titleNode = el('strong', title)
  b.append(titleNode)
  const tiles =
    a.type === 'chi'
      ? [a.start, a.start + 1, a.start + 2]
      : a.type === 'pong'
        ? [a.tile, a.tile, a.tile]
        : ['kong', 'add', 'hidden'].includes(a.type)
          ? Array(4).fill(a.tile)
          : a.type === 'hu'
            ? [a.tile]
            : []
  if (tiles.length) {
    const preview = el('canvas')
    preview.width = 64 * tiles.length + 6
    preview.height = 110
    preview.style.width = 1.55 * tiles.length + 'em'
    preview.setAttribute('aria-hidden', 'true')
    const g = preview.getContext('2d')
    tiles.forEach((t, i) => porcelain(g, 35 + i * 64, 55, 61, t))
    b.append(preview)
  }
  if (a.type === 'pass') b.prepend(icon('skip'))
  return b
}
let lastActions = ''
function controls(q) {
  const bar = $('#actions')
  bar.replaceChildren()
  let tip = ''
  if (expired) tip = '房间已到期'
  else if (!online) tip = '已断线，正在重连'
  else if (!me()) tip = '旁观中'
  else if (view.status === 'active' && !can()) tip = '只读 · 请在上方接管座位'
  else if (unknown) bar.append(btn('查询回执', recheck))
  else if (q.waiting) tip = '已确认 · 等待其他玩家'
  else if (q.phase === 'swap') {
    tip = '换三张 · 选同一门 ' + selection.length + '/3'
    if (selection.length === 3)
      bar.append(
        btn('换给下家', () => send({ type: 'swap', tiles: sorted(selection.map((k) => q.hand[k])) }), 'gold'),
      )
  } else if (q.phase === 'miss') {
    tip = '选择定缺'
    for (const a of q.actions) bar.append(btn('缺' + '万筒条'[a.tile], () => send(a)))
  } else if (q.phase !== 'choose') {
    if (q.offer)
      tip =
        (q.offer.kind === 'flip' ? '开杠' : q.offer.kind === 'rob' ? '补杠' : '待响应') +
        '　' +
        q.offer.tiles.map((t) => names[t]).join(' ')
    else if (['early', 'open'].includes(q.phase)) tip = '起手确认'
    else if (q.turn === me())
      tip = selection.length ? '再点一次打出 ' + names[q.hand[selection[0]]] : '请出牌'
    else if (q.turn) tip = q.turn + ' 号 · ' + name(q.turn) + ' 出牌'
    if (q.water) tip += ' · 过水'
    if (q.waits.length) tip += '　听 ' + q.waits.map((t) => names[t]).join(' ')
    if (action('listen'))
      bar.append(
        btn(listen ? '取消报听' : '报听', () => {
          listen = !listen
          selection = []
          render()
        }),
      )
    for (const a of q.actions) {
      if (['discard', 'next', 'listen'].includes(a.type)) continue
      let label = labels[a.type]
      if (a.type === 'chi') label += ' ' + [0, 1, 2].map((x) => names[a.start + x][0]).join('')
      if (['hidden', 'add', 'kong'].includes(a.type))
        label = (a.flip ? '开杠' : q.mode === 'cs' ? '补张' : label) + ' ' + names[a.tile]
      if (a.type === 'hu')
        label = (q.turn === me() && q.phase !== 'reply' ? '自摸' : '胡') + ' ' + names[a.tile]
      bar.append(actionButton(a, label.split(' ')[0], label))
    }
  }
  const state = Array.from(bar.children, (b) => b.ariaLabel || b.textContent).join('/')
  bar.dataset.count = bar.children.length
  if (state !== lastActions && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    Array.from(bar.children).forEach((b, i) =>
      b.animate(
        [
          { opacity: 0, translate: '0 14px', scale: '.89' },
          { opacity: 1, translate: '0 -3px', scale: '1.04', offset: 0.7 },
          { opacity: 1, translate: '0', scale: '1' },
        ],
        { duration: 260, delay: i * 32, easing: 'ease-out', fill: 'backwards' },
      ),
    )
  }
  lastActions = state
  $('#status').textContent = tip
  $('#status').className = q.actions.length && can() ? 'mine' : ''
}
function render(reset = false) {
  if (!view) return
  const q = view.data
  $('#tag').replaceChildren(icon('moon'), el('span', modeNames[q.mode] || '友人卓'))
  const chat = tool('chat', '同桌聊天', () => show('chat'))
  if (fresh) chat.append(el('i', fresh))
  $('#tools').replaceChildren(
    chat,
    tool(sound ? 'sound' : 'mute', '语音设置', () => show('voice')),
    tool('book', '规则与席位', () => show('guide')),
    tool('exit', '回房', () => sdk.back()),
  )
  players()
  compass(q)
  controls(q)
  overlay(q)
  panelView()
  scene(view, selection, reset)
}
