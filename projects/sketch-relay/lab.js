// Local preview host bridge. Mirrors the platform MessageChannel SDK v1 protocol.
const frame = document.querySelector('iframe')
const sizeSel = document.getElementById('sizeSel')
const seatSel = document.getElementById('seatSel')
const openTabBtn = document.getElementById('openTab')
const resetBtn = document.getElementById('resetBtn')
const roomTag = document.getElementById('roomTag')

const params = new URLSearchParams(location.search)
if (!params.has('room')) {
  params.set('room', crypto.randomUUID().slice(0, 8))
  history.replaceState(null, '', '?' + params)
}
const size = Math.min(12, Math.max(2, Number(params.get('size') || 4) || 4))
const seat = Math.min(size, Math.max(0, Number(params.get('seat') ?? 1) || 0))
params.set('size', String(size))
params.set('seat', String(seat))
history.replaceState(null, '', '?' + params)

for (let n = 2; n <= 12; n++) {
  const opt = document.createElement('option')
  opt.value = String(n)
  opt.textContent = `${n} 人局`
  if (n === size) opt.selected = true
  sizeSel.appendChild(opt)
}
for (let s = 1; s <= size; s++) {
  const opt = document.createElement('option')
  opt.value = String(s)
  opt.textContent = `${s} 号位` + (s === 1 ? '（房主）' : '')
  if (s === seat) opt.selected = true
  seatSel.appendChild(opt)
}
const specOpt = document.createElement('option')
specOpt.value = '0'
specOpt.textContent = '旁观者'
if (seat === 0) specOpt.selected = true
seatSel.appendChild(specOpt)

roomTag.textContent = `房间 ${params.get('room')}`

sizeSel.addEventListener('change', () => {
  const next = new URLSearchParams()
  next.set('room', crypto.randomUUID().slice(0, 8))
  next.set('size', sizeSel.value)
  next.set('seat', '1')
  location.search = next.toString()
})
seatSel.addEventListener('change', () => {
  params.set('seat', seatSel.value)
  location.search = params.toString()
})
openTabBtn.addEventListener('click', () => {
  const nextSeat = seat >= size ? 1 : seat + 1
  const next = new URLSearchParams(params)
  next.set('seat', String(nextSeat))
  window.open('?' + next.toString(), '_blank')
})
resetBtn.addEventListener('click', () => {
  const next = new URLSearchParams()
  next.set('room', crypto.randomUUID().slice(0, 8))
  next.set('size', String(size))
  next.set('seat', '1')
  location.search = next.toString()
})

const apiParams = new URLSearchParams(params)
apiParams.set('client', crypto.randomUUID())

let port
window.addEventListener('message', (event) => {
  if (
    event.origin !== location.origin ||
    event.source !== frame.contentWindow ||
    event.data?.type !== 'nan.ready' ||
    port
  )
    return
  const channel = new MessageChannel()
  port = channel.port1
  frame.contentWindow.postMessage({ type: 'nan.connect', sdk: 1 }, location.origin, [channel.port2])
  const feed = new EventSource('/events?' + apiParams)
  feed.onmessage = (e) => port.postMessage({ type: 'view', view: JSON.parse(e.data) })
  feed.onopen = () => port.postMessage({ type: 'status', online: true })
  feed.onerror = () => port.postMessage({ type: 'status', online: false })
  port.onmessage = async ({ data }) => {
    const { method, id, body } = data
    if (method === 'back') {
      resetBtn.click()
      return
    }
    try {
      const r = await fetch('/cmd?' + apiParams, { method: 'POST', body: JSON.stringify({ method, body }) })
      port.postMessage({ type: 'reply', id, ...(await r.json()) })
    } catch {
      port.postMessage({ type: 'reply', id, error: { code: 'NETWORK', message: '本机连接已断开' } })
    }
  }
})
