import host from '/config.js'
import { connect } from './sdk/client.js'
import { blank, items } from './board.js'
import { table } from './table.js'
import { frame } from './map.js'

const root = document.querySelector('main'),
  out = document.querySelector('output')
let view,
  pending = false,
  online = true,
  unknown = null,
  timer,
  drag,
  ignoreClick = false,
  audio
const zoomDefault = { zoom: 1, x: 0, y: 0 }
const ui = { ...zoomDefault, mute: false }
function clear() {
  Object.assign(ui, {
    first: undefined,
    modal: '',
    id: 0,
    build: '',
    at: -1,
    resource: -1,
    giveId: -1,
    takeId: -1,
    give: blank(),
    take: blank(),
    to: view?.me.seat === view?.data.turn ? 0 : view?.data.turn,
  })
}
function message(t) {
  clearTimeout(timer)
  out.textContent = t
  if (online) timer = setTimeout(() => (out.textContent = ''), 4200)
}
function sound(roll = false) {
  if (ui.mute || !audio) return
  try {
    for (let i = 0; i < (roll ? 6 : 2); i++) {
      const o = audio.createOscillator(),
        g = audio.createGain(),
        t = audio.currentTime + i * 0.052
      o.type = 'triangle'
      o.frequency.setValueAtTime(roll ? 220 + ((i * 127) % 360) : 480 + 220 * i, t)
      g.gain.setValueAtTime(0.08, t)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.085)
      o.connect(g).connect(audio.destination)
      o.start(t)
      o.stop(t + 0.09)
    }
  } catch {}
}
function paint() {
  if (!view) return
  const panel = root.querySelector('.dialog'),
    scroll = panel?.scrollTop ?? 0
  const oldTitle = panel?.getAttribute('aria-label')
  root.innerHTML = table(view, ui)
  const next = root.querySelector('.dialog')
  if (next && oldTitle === next.getAttribute('aria-label')) next.scrollTop = scroll
  root.classList.toggle('large', ui.zoom > 1)
  if (unknown && view.canAct) {
    const retry = document.createElement('button')
    retry.textContent = '结果未确认 · 查询回执或重试'
    retry.className = 'retry'
    retry.dataset.cmd = 'retry'
    root.append(retry)
  }
}
function accept(v) {
  if (view && v.matchId === view.matchId && v.window < view.window) return
  const changed =
    !view ||
    v.matchId !== view.matchId ||
    view.me.seat !== v.me.seat ||
    v.canAct !== view.canAct ||
    (v.data.phase === 'map' && v.hostSeat !== view.hostSeat) ||
    v.status !== view.status
  const updated = changed || view.window !== v.window || view.data.mine?.discard !== v.data.mine?.discard
  const before = view
  if (!updated && JSON.stringify(view) === JSON.stringify(v)) return
  view = v
  if (changed) {
    Object.assign(ui, zoomDefault)
    unknown = null
    drag = null
    message('')
  }
  if (unknown && unknown.window !== v.window) unknown = null
  if (updated) {
    const keep =
      !changed &&
      (['guide', 'log', 'roster', 'res', 'player', 'tile', 'port', 'building', 'road', 'legend'].includes(
        ui.modal,
      ) ||
        ((ui.modal === 'trade' ||
          (ui.build && before.data.mine?.hand.every((n, i) => v.data.mine?.hand[i] === n))) &&
          v.data.turn === before.data.turn &&
          v.data.phase === 'action' &&
          !pending))
    if (!keep) clear()
    if (v.data.mine?.discard && v.canAct && !changed && before.data.phase !== 'discard') ui.modal = 'discard'
    if (!changed && v.data.event !== before.data.event) {
      const rolled = v.data.roll.length && !before.data.roll.length
      sound(rolled)
      if (rolled) {
        const payout = v.data.payouts.find((p) => p.seat === v.me.seat)
        if (payout) message('本次收获　' + items(payout.cards))
      }
      if (!v.data.winner && v.data.mine?.fresh.length > before.data.mine?.fresh.length) {
        ui.modal = 'draw'
        ui.id = v.data.mine.fresh.at(-1)
      } else if (v.data.mine?.notice && v.data.mine.notice !== before.data.mine?.notice)
        message(v.data.mine.notice)
    }
  }
  paint()
}
const sdk = connect({
  host,
  onView: accept,
  onStatus(ok) {
    online = ok
    message(ok ? '已重新连接' : '连接中断，等待恢复…')
    if (ok)
      sdk
        .refresh()
        .then(accept)
        .catch(() => {})
  },
})
sdk.connected.catch((e) => message(e.message))
async function send(action, retry = false) {
  if (!online) return message('连接中断，等待恢复…')
  if (!view.canAct || view.status !== 'active' || pending) return
  if (unknown && !retry) return message('请先查询上一条指令的结果')
  const req = retry
    ? unknown
    : { action, id: crypto.randomUUID(), window: view.window, seat: view.me.seat, match: view.matchId }
  const valid = () =>
    view.canAct && view.matchId === req.match && view.me.seat === req.seat && view.window === req.window
  if (!req || !valid()) return
  pending = true
  if (action?.type === 'roll') root.classList.add('throwing')
  root.classList.add('busy')
  try {
    let result
    if (retry) {
      try {
        result = await sdk.receipt(req.id)
      } catch (e) {
        if (e.code !== 'NO_RECEIPT') throw e
      }
    }
    if (!result && valid()) result = await sdk.act(req.action, req.window, req.id)
    unknown = null
    if (result && valid()) clear()
  } catch (e) {
    if (['NETWORK', 'TIMEOUT', 'NO_RECEIPT'].includes(e.code)) {
      try {
        await sdk.receipt(req.id)
        unknown = null
      } catch {
        if (valid()) {
          unknown = req
          message('正在确认指令结果，请勿重复操作。')
        }
      }
    } else {
      unknown = null
      message(e.message)
    }
  } finally {
    try {
      const v = await sdk.refresh()
      if (v?.data) accept(v)
    } catch {}
    pending = false
    root.classList.remove('busy', 'throwing')
    paint()
  }
}
function command(cmd) {
  const [key, arg, b, c] = cmd.split(':'),
    i = Number(arg),
    s = view.data
  switch (key) {
    case 'retry':
      return send(null, true)
    case 'back':
      return sdk.back().catch((e) => message(e.message))
    case 'start':
      if (view.me.seat !== view.hostSeat || !view.hostSeat) return
      return send({
        type: 'start',
        mode: arg,
        ...(arg === 'fixed' && s.players.length <= 4 ? { first: ui.first ?? view.me.seat } : {}),
      })
    case 'finishRoads':
    case 'end':
    case 'buy':
    case 'roll':
      return send({ type: key })
    case 'loc':
      ui.at = ui.at === i ? -1 : i
      break
    case 'place': {
      if (ui.at < 0) return
      if (s.phase === 'robber') return send({ type: 'robber', at: ui.at })
      const kind = { village: 'settlement', link: 'road', free: 'road' }[s.phase] || ui.build
      return send({ type: 'build', kind, at: ui.at })
    }
    case 'steal':
      return send({ type: 'steal', from: i })
    case 'build':
      clear()
      if (arg === 'dev') ui.modal = 'confirm'
      else ui.build = arg
      break
    case 'quote':
      return send({ type: 'offer', give: ui.give, take: ui.take, to: ui.to })
    case 'accept':
    case 'reject':
      return send({ type: 'answer', id: i, accept: key === 'accept' })
    case 'exchange':
      return send({ type: 'bank', give: ui.giveId, take: ui.takeId })
    case 'play':
      if (i === 3) {
        ui.modal = 'plenty'
        ui.take = blank()
        break
      }
      return send(i === 2 ? { type: 'monopoly', resource: ui.resource } : { type: i ? 'roads' : 'knight' })
    case 'submit':
      return send({ type: arg, cards: ui.take })
    case 'delta':
      ui[arg][Number(b)] += Number(c)
      break
    case 'select':
      ui[arg] = Number(b)
      if (arg === 'giveId' && ui.takeId === ui.giveId) ui.takeId = -1
      break
    case 'sound':
      ui.mute = !ui.mute
      sound()
      break
    case 'zoom':
      if (!i) Object.assign(ui, zoomDefault)
      else ui.zoom = Math.min(2.4, Math.max(1, ui.zoom + i * 0.48))
      break
    case 'cancel':
    case 'close':
      clear()
      break
    default:
      clear()
      ui.modal = key
      ui.id = i || 0
  }
  paint()
}
root.addEventListener('change', (e) => {
  if (e.target.matches('.starter select')) ui.first = Number(e.target.value)
})
root.addEventListener('click', (e) => {
  if (ignoreClick || pending) return
  if (!audio && window.AudioContext)
    try {
      audio = new AudioContext()
    } catch {}
  if (e.target.classList.contains('shade')) return command('close')
  const el = e.target.closest('[data-cmd]')
  if (el && !el.disabled) command(el.dataset.cmd)
})
document.addEventListener('keydown', (e) => {
  if (!view || pending) return
  if (e.key === 'Escape') command('close')
  const g = e.target.closest('g[data-cmd]')
  if (g && ['Enter', ' '].includes(e.key)) {
    e.preventDefault()
    command(g.dataset.cmd)
  }
})
root.addEventListener('pointerdown', (e) => {
  ignoreClick = false
  const svg = e.target.closest('.map')
  if (!svg || ui.zoom <= 1) return
  drag = { svg, x: e.clientX, y: e.clientY, ox: ui.x, oy: ui.y, scale: svg.getScreenCTM().a }
})
root.addEventListener('pointermove', (e) => {
  if (!drag || !e.buttons) return
  const { svg, x, y, ox, oy, scale } = drag
  if (Math.hypot(e.clientX - x, e.clientY - y) < 6 && !ignoreClick) return
  ignoreClick = true
  svg.setPointerCapture(e.pointerId)
  ui.x = ox - (e.clientX - x) / scale
  ui.y = oy - (e.clientY - y) / scale
  svg.setAttribute('viewBox', frame(svg.dataset.size.split(',').map(Number), ui))
})
for (const k of ['pointerup', 'pointercancel'])
  window.addEventListener(k, () => {
    drag = null
  })
