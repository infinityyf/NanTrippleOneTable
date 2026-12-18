const frame = document.querySelector('iframe')
const q = new URLSearchParams(location.search)
if (!q.get('room')) {
  const room = sessionStorage.getItem('local-room') || crypto.randomUUID()
  sessionStorage.setItem('local-room', room)
  q.set('room', room)
}
let ws,
  port,
  delay = 200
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
  event.source.postMessage({ type: 'nan.connect', sdk: 1 }, location.origin, [channel.port2])
  port.onmessage = ({ data }) => {
    if (data.method === 'back') {
      sessionStorage.removeItem('local-room')
      location.assign('/')
    } else if (ws?.readyState === 1) ws.send(JSON.stringify(data))
    else port.postMessage({ type: 'reply', id: data.id, error: { code: 'NETWORK', message: '连接恢复中' } })
  }
  open()
})
function open() {
  ws = new WebSocket('ws://' + location.host + '/?' + q)
  ws.onmessage = (e) => port.postMessage(JSON.parse(e.data))
  ws.onopen = () => {
    delay = 200
    port.postMessage({ type: 'status', online: true })
  }
  ws.onclose = () => {
    port.postMessage({ type: 'status', online: false })
    setTimeout(open, delay)
    delay = Math.min(4000, delay * 2)
  }
}
