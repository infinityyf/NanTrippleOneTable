import { icon } from './icons.js'
import { show, interact } from './board.js'
import { piece, ready } from './art.js'
import { advance, checked, legal, color, glyph, sides } from './position.js'
import { choose } from './bot.js'
import { replay, undoCount } from './match.js'
import * as sound from './sound.js'

const $ = (s) => document.querySelector(s)
const el = (tag, text, cls) => {
  const a = document.createElement(tag)
  if (text) a.textContent = text
  if (cls) a.className = cls
  return a
}
function button(text, fn, cls) {
  const a = el('button', text, cls)
  a.type = 'button'
  a.onclick = fn
  return a
}
const level = ['入门', '进阶', '高手']
const instructions = [
  '白方先行。点选棋子再点落点，或直接拖动。绿点可以走，红角可以吃。',
  '车走直线，象走斜线，后兼具两者。马走日，可以跳子。王每次走一格，不能走入被攻击的格。',
  '兵向前一步，首步可进两格，斜前吃子。紧接对手兵跃过两格时可吃过路兵。到达底线可升为后、车、象或马。',
  '王车均未动、彼此之间无子且王不在将军中，不经过或停在受攻击格时，可把王朝车移两格完成易位。',
  '将死对方获胜。无子可动但未被将军、子力不足、三次重复局面或连续五十回合未动兵且未吃子自动和棋。',
]

export function mount(api) {
  const local = !!api.start,
    dialog = $('dialog'),
    content = $('#content'),
    record = $('.record')
  const input = $('#speak input'),
    send = $('#speak button'),
    list = $('#moves')
  let view,
    s,
    flip = false,
    selected = null,
    hint = null,
    review = null,
    options = [],
    busy = null,
    promotion = null,
    connected = true,
    noticeTimer,
    dialogType,
    chatCache = ''
  let lastList = '',
    lastStep = null
  document.querySelectorAll('[data-icon]').forEach((a) => icon(a, a.dataset.icon))
  const notify = (msg, delay = 1700) => {
    clearTimeout(noticeTimer)
    $('output').textContent = msg
    noticeTimer = setTimeout(() => {
      $('output').textContent = ''
    }, delay)
  }
  const close = () => {
    if (content.contains(record)) $('aside').insertBefore(record, $('.actions'))
    dialog.close()
    dialogType = null
    if (promotion) {
      promotion = null
      draw()
    }
  }
  const modal = (title, type, children) => {
    close()
    dialogType = type
    $('#headline').textContent = title
    content.replaceChildren(...children)
    dialog.showModal()
  }
  dialog.oncancel = (e) => {
    e.preventDefault()
    close()
  }
  $('#close').onclick = close
  $('#sound').onclick = () => {
    const on = sound.toggle(),
      b = $('#sound')
    b.title = on ? '关闭音效' : '开启音效'
    icon(b, on ? 'volume' : 'mute')
  }
  const full = $('#full')
  full.hidden = !document.fullscreenEnabled
  full.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      notify('当前窗口无法全屏')
    }
  }
  document.onfullscreenchange = () => {
    full.title = document.fullscreenElement ? '退出全屏' : '全屏'
    icon(full, document.fullscreenElement ? 'exit' : 'full')
  }
  $('#help').onclick = () =>
    modal('玩法说明', 'help', [
      ...instructions.map((p) => el('p', p)),
      el('p', '悔棋须对方同意。退回到申请方上次走棋前，对方已应手则共退两手。电脑自动同意。'),
      el(
        'p',
        '点棋谱中的着法可回看局面。使用最右侧箭头回到实战。' +
          (local ? ' 本地聊天仅本机可见。' : ' 对局聊天双方与观众可见。'),
      ),
    ])
  const index = () => s.seats.indexOf(view.me.seat)
  const active = () =>
    view && connected && view.canAct && view.status === 'active' && !s.result && index() >= 0
  const canMove = () => active() && !s.offer && !busy && review === null && s.turn === index()
  const clear = () => {
    hint = null
    selected = null
  }
  function draw(animate = 0) {
    if (!view) return
    const pos = review === null ? promotion ?? busy?.preview ?? s : replay(s.history, review)
    show({ matchId: view.matchId, pos, flip, options, selected, hint, animate, canMove: canMove() })
  }
  const name = (i) => view.players.find((p) => p.seat === s.seats[i])?.name || sides[i]
  function players() {
    if (!view) return
    const opts = api.options?.()
    $('#mode').textContent =
      review !== null
        ? '棋谱回看'
        : s.result
          ? '对局结束'
          : !connected
            ? '连接中断'
            : view.status === 'aborted'
              ? '已中止'
              : !local
                ? index() < 0
                  ? '旁观对局'
                  : '好友对弈'
                : opts.mode
                  ? '双人对弈'
                  : '人机对弈'
    for (let i = 0; i < 2; i++) {
      const row = $('#player' + i),
        badge = row.querySelector('canvas')
      const hot = view.status === 'active' && !s.offer && s.turn === i && !s.result && review === null
      row.classList.toggle('active', hot)
      row.querySelector('b').textContent = name(i)
      const bot = view.players.find((p) => p.seat === s.seats[i])?.bot
      row.querySelector('small').textContent =
        sides[i] + (bot && local ? ' · ' + level[opts.depth - 1] : !local && index() === i ? ' · 我' : '')
      row.querySelector('.turn').textContent = s.result
        ? s.result.winner === -1
          ? '和棋'
          : s.result.winner === i
            ? '胜'
            : '负'
        : hot
          ? s.check
            ? '被将军'
            : bot
              ? '思考中'
              : '行棋中'
          : ''
      const g = badge.getContext('2d')
      g.clearRect(0, 0, 144, 144)
      piece(g, i ? 'k' : 'K', 72, 73, 1.4)
    }
  }
  function history() {
    const n = s.history.length,
      step = review ?? n
    $('#round').textContent = '第 ' + Math.max(1, Math.ceil((n + (s.result ? 0 : 1)) / 2)) + ' 回合'
    $('#step').textContent = step + ' / ' + n
    // A reconnect can skip both a takeback and the replacement moves.
    const stamp = view.matchId + '-' + s.history.map((m) => m.text).join(' ')
    if (stamp !== lastList || step !== lastStep) {
      list.replaceChildren()
      if (!n) {
        const blank = el('div', null, 'empty')
        blank.innerHTML =
          '<svg viewBox="0 0 100 48" aria-hidden="true"><path d="M14 39l-6-23 24 14 18-24 18 24 23-14-6 23zM16 44h68M42 29l8-11 8 11-8 6zM7 10l4-4 4 4-4 4zM85 10l4-4 4 4-4 4z"/></svg>'
        blank.append(el('span', sides[0] + '先行'))
        list.append(blank)
      }
      for (let j = 0; j < n; j += 2) {
        const line = el('div', null, 'row')
        line.append(el('span', String(j / 2 + 1)))
        for (let k = j; k < Math.min(n, j + 2); k++) {
          const b = button(s.history[k].text, () => go(k + 1, true), step === k + 1 ? 'focus' : '')
          line.append(b)
        }
        list.append(line)
      }
      const item = list.querySelector('.focus')
      list.scrollTop =
        step === n ? list.scrollHeight : item ? item.offsetTop - list.offsetTop - list.clientHeight / 2 : 0
      lastList = stamp
      lastStep = step
    }
    for (const a of $('.review').querySelectorAll('button')) {
      const code = a.dataset.icon
      a.disabled = code === 'prev' || code === 'first' ? step === 0 : step === n
      a.onclick = () => go({ prev: step - 1, next: step + 1, first: 0, last: n }[code], false)
    }
  }
  function go(k, dismiss) {
    review = k === s.history.length ? null : k
    clear()
    if (dismiss && dialogType === 'history') close()
    if (review !== null && dismiss) notify('回看第 ' + k + ' 步')
    render()
  }
  $('#history').onclick = () => {
    modal('对局棋谱', 'history', [record])
    lastList = ''
    history()
    content.append(
      button(
        review === null ? '查看棋盘' : '回到实战',
        () => {
          close()
          go(s.history.length, false)
        },
        'primary',
      ),
    )
  }
  function chat() {
    const box = $('#messages'),
      stamp = JSON.stringify(s.messages)
    if (stamp !== chatCache) {
      const stick =
        box.scrollHeight - box.scrollTop - box.clientHeight < 24 || s.messages.at(-1)?.seat === view.me.seat
      const y = box.scrollTop
      box.replaceChildren()
      for (const m of s.messages) {
        const i = s.seats.indexOf(m.seat),
          line = el('div')
        line.append(el('b', name(i) + '　', i ? 'second' : ''), document.createTextNode(m.text))
        box.append(line)
      }
      box.scrollTop = stick ? box.scrollHeight : y
      chatCache = stamp
    }
    $('#scope').textContent = local ? '仅本机' : '本局公开'
    input.placeholder = !connected
      ? '等待重连'
      : index() < 0
        ? '旁观只读'
        : view.status !== 'active'
          ? '本局已结束'
          : !view.canAct
            ? '等待接管'
            : '说点什么…'
    input.disabled = !active()
    send.disabled = !active() || busy || !input.value.trim()
  }
  function renderUndo() {
    const offer = view.status === 'active' && s.offer
    $('.tools').hidden = !!offer
    $('#undoOffer').hidden = !offer
    const count = api.options?.().mode ? 1 : undoCount(s, view.me.seat)
    $('#undo').disabled = !active() || busy || offer || review !== null || s.history.length < count
    if (!offer) return
    const own = view.me.seat === offer.seat
    const side = sides[s.seats.indexOf(offer.seat)]
    $('#undoOffer b').textContent = own ? '等待对方同意' : side + '申请悔棋'
    $('#undoOffer small').textContent = '退 ' + offer.count + ' 手 · ' + side + '重走'
    $('#cancelUndo').hidden = !own || !active()
    $('#declineUndo').hidden = $('#acceptUndo').hidden = own || !active()
    for (const b of $('#undoOffer').querySelectorAll('button')) b.disabled = !!busy || !active()
  }
  function render(animate = 0) {
    if (!view) return
    players()
    history()
    chat()
    renderUndo()
    $('#hint').disabled = !canMove()
    $('#resign').disabled = !active() || busy || review !== null
    draw(animate)
  }
  function report() {
    const r = s.result
    modal(r.winner === -1 ? '和棋' : sides[r.winner] + '胜', 'result', [
      el('p', r.why + ' · 共 ' + s.history.length + ' 步'),
      button(
        local ? '再来一局' : '返回房间',
        () => {
          close()
          if (local) api.start(api.options())
          else api.back()
        },
        'primary',
      ),
    ])
  }
  function update(next) {
    const fresh = view?.matchId !== next.matchId
    if (!fresh && next.window < view.window) return
    // A replayed line can reach the same squares with different legal moves.
    const moved =
      fresh ||
      s.history.length !== next.data.history.length ||
      s.turn !== next.data.turn ||
      s.ep !== next.data.ep ||
      s.castle !== next.data.castle ||
      s.board.join('') !== next.data.board.join('')
    const end = next.data.result && !s?.result
    const offerChanged = !fresh && (s.offer?.seat !== next.data.offer?.seat || s.offer?.count !== next.data.offer?.count)
    const rewound = !fresh && next.data.history.length < s.history.length
    if (
      fresh ||
      moved ||
      offerChanged ||
      view.me.seat !== next.me.seat ||
      view.canAct !== next.canAct ||
      next.status !== view.status
    ) {
      clear()
      if (fresh || offerChanged || ['promote', 'resign', 'undo'].includes(dialogType)) close()
    }
    const switched = !fresh && !local && view.me.seat !== next.me.seat
    // A snapshot can arrive before the command reply, or skip over our move.
    // A chat-only update must not roll back a move that is still in flight.
    if (fresh || switched || !next.canAct || next.status !== 'active' || ((moved || offerChanged) && busy?.move))
      busy = null
    view = next
    s = next.data
    if (rewound || offerChanged) {
      review = null
      if (rewound) notify('已悔棋，' + sides[s.turn] + '重走')
      else if (!s.offer && !moved && view.status === 'active') notify('悔棋申请已结束，继续对弈')
    }
    if (switched) {
      flip = index() === 1
      input.value = ''
      review = null
    }
    if (fresh) {
      review = null
      flip = index() === 1
      input.value = ''
      chatCache = ''
      lastList = ''
      notify('')
    }
    if (moved) {
      options = s.result ? [] : legal(s)
      if (review !== null && review >= s.history.length) review = null
      if (!fresh && !rewound && s.history.length) {
        sound.click(s.history.at(-1).taken !== '.', s.check)
        if (s.check && !s.result && review === null) notify('将军', 900)
      }
    }
    render(!fresh && moved && review === null ? 235 : 0)
    if (end && !fresh) report()
  }
  async function submit(action, dragged = false) {
    if (!active() || busy) return
    if (action.type !== 'say') clear()
    const command = { move: action.type === 'move', window: view.window }
    if (command.move) {
      // Only the canvas sees this provisional position. Keep history, turns,
      // result, sounds and all future decisions on the authoritative view.
      const pos = advance(s, action)
      command.preview = { ...pos, check: checked(pos), history: [...s.history, action] }
    }
    busy = command
    render(command.move && !dragged ? 125 : 0)
    try {
      await api.act(action, view)
      if (busy !== command) return
      if (action.type !== 'say' && api.refresh && view.window === command.window) {
        // Receipt arrived first. Fetch the current decision without resending it.
        const latest = await api.refresh()
        if (busy === command && latest.matchId === view.matchId) update(latest)
      }
      if (action.type === 'say' && input.value.trim() === action.text) input.value = ''
    } catch (error) {
      if (busy === command) notify(error.code === 'STALE_WINDOW' ? '局面已更新，请重新操作' : error.message)
    } finally {
      if (busy === command) {
        busy = null
        render()
      }
    }
  }
  $('#speak').onsubmit = (e) => {
    e.preventDefault()
    const text = input.value.trim()
    if (text) submit({ type: 'say', text })
  }
  input.oninput = () => {
    if (view) chat()
  }
  $('#undo').onclick = () => {
    const request = { type: 'offer', kind: 'undo' }
    const shared = api.options?.().mode
    if (local && !shared) return submit(request)
    const side = shared ? 1 - s.turn : index()
    const count = undoCount(s, s.seats[side])
    modal('申请悔棋？', 'undo', [
      el('p', sides[1 - side] + '同意后，退回最近 ' + count + ' 手，由' + sides[side] + '重新走棋。'),
      button('申请悔棋', () => {
        close()
        submit(request)
      }, 'primary'),
    ])
  }
  $('#cancelUndo').onclick = () => submit({ type: 'cancel' })
  $('#declineUndo').onclick = () => submit({ type: 'answer', accept: false })
  $('#acceptUndo').onclick = () => submit({ type: 'answer', accept: true })
  $('#hint').onclick = () => {
    if (canMove()) {
      selected = null
      hint = choose(s, 3)
      draw()
    }
  }
  $('#flip').onclick = () => {
    flip = !flip
    draw()
  }
  $('#resign').onclick = () => {
    if (!active()) return
    modal('确认认输？', 'resign', [
      el('p', '认输后本局结束，' + sides[1 - index()] + '获胜。'),
      button(
        '确认认输',
        () => {
          close()
          submit({ type: 'resign' })
        },
        'primary',
      ),
    ])
  }
  const startButton = $('#new')
  if (!local) {
    startButton.textContent = '返回房间'
    icon(startButton, 'back')
    startButton.onclick = () => api.back().catch((e) => notify(e.message))
  } else {
    startButton.onclick = () => {
      const opts = api.options(),
        box = el('div', null, 'choices')
      function choices(label, list, field, base = 0) {
        const group = el('div'),
          row = el('div', null, 'options')
        group.append(el('label', label), row)
        box.append(group)
        list.forEach((name, i) => {
          row.append(
            button(
              name,
              () => {
                opts[field] = base + i
                for (const b of row.children) b.className = ''
                row.children[i].className = 'chosen'
                side.hidden = difficulty.hidden = !!opts.mode
              },
              opts[field] === i + base ? 'chosen' : '',
            ),
          )
        })
        return group
      }
      choices('对局模式', ['人机对弈', '同屏双人'], 'mode')
      const side = choices('我的阵营', sides, 'side')
      const difficulty = choices('电脑难度', level, 'depth', 1)
      side.hidden = difficulty.hidden = !!opts.mode
      if (s.history.length || s.messages.length) box.append(el('p', '开始后将清空本局的棋谱和聊天。'))
      box.append(
        button(
          '开始对局',
          () => {
            close()
            api.start(opts)
          },
          'primary',
        ),
      )
      modal('新对局', 'new', [box])
    }
  }
  function tap(cell, dragged = false) {
    if (review !== null) {
      go(s.history.length, false)
      return
    }
    if (!canMove()) return
    hint = null
    if (cell == null || selected === cell) {
      selected = null
      draw()
      return
    }
    if (color(s.board[cell]) === s.turn) {
      selected = cell
      draw()
      return
    }
    const moves = options.filter((m) => m.from === selected && m.to === cell)
    if (!moves.length) {
      clear()
      draw()
      return
    }
    if (moves.length > 1) {
      const row = el('div', null, 'options')
      for (const m of moves)
        row.append(
          button(glyph[m.promote], () => {
            close()
            submit({ type: 'move', ...m }, dragged)
          }),
        )
      modal('兵的升变', 'promote', [row])
      if (dragged) {
        // Keep the pawn on the last rank until the player picks a piece.
        const move = { from: selected, to: cell }
        promotion = { ...advance(s, move), history: [...s.history, move] }
        clear()
        draw()
      }
      return
    }
    submit({ type: 'move', ...moves[0] }, dragged)
  }
  interact(tap, sound.prime)
  ready.then(players)
  return {
    update,
    notify,
    online(flag) {
      connected = flag
      if (!flag) {
        if (dialogType === 'undo') close()
        if (dialogType === 'promote') close()
        if (busy) busy.preview = null
        clear()
        notify('连接中断，等待重连')
      }
      render()
    },
  }
}
