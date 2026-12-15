// Same SDK connection as a hosted game. Query parameters select seats for local testing only.
const frame = document.querySelector('iframe')
const params = new URLSearchParams(location.search)
if (!params.has('room')) {
  params.set('room', crypto.randomUUID())
  history.replaceState(null, '', '?' + params)
}
params.set('client', crypto.randomUUID())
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
  const feed = new EventSource('/events?' + params)
  feed.onmessage = (e) => port.postMessage({ type: 'view', view: JSON.parse(e.data) })
  feed.onopen = () => port.postMessage({ type: 'status', online: true })
  feed.onerror = () => port.postMessage({ type: 'status', online: false })
  port.onmessage = async ({ data }) => {
    const { method, id, body } = data
    if (method === 'back') {
      params.set('room', crypto.randomUUID())
      params.set('seat', '1')
      params.set('humans', '1')
      params.delete('client')
      location.search = params
      return
    }
    try {
      const r = await fetch('/cmd?' + params, { method: 'POST', body: JSON.stringify({ method, body }) })
      port.postMessage({ type: 'reply', id, ...(await r.json()) })
    } catch {
      port.postMessage({ type: 'reply', id, error: { code: 'NETWORK', message: '本机连接已断开' } })
    }
  }
})
