const frame = document.querySelector('iframe')
let port,
  windowId = 0,
  events,
  offline = false
async function request(method, body, id) {
  try {
    const resp = await fetch('/step' + location.search, {
      method: 'POST',
      body: JSON.stringify({ method, body }),
    })
    if (!resp.ok) throw Error('请检查本地桌号、人数和座位')
    const { view, result } = await resp.json()
    if (view.window > windowId || (method === 'view' && view.window === windowId)) {
      windowId = view.window
      port.postMessage({ type: 'view', view })
    }
    if (id) port.postMessage({ type: 'reply', id, error: result?.error, result: result ?? view })
  } catch (e) {
    if (id) port.postMessage({ type: 'reply', id, error: { message: e.message } })
    else port.postMessage({ type: 'status', online: false })
  }
}
addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== frame.contentWindow || e.data?.type !== 'nan.ready') return
  const channel = new MessageChannel()
  port?.close()
  events?.close()
  port = channel.port1
  windowId = 0
  port.onmessage = ({ data: { id, method, body } }) => {
    if (method === 'back' && !confirm('本机试玩中离席会重开这桌，确定继续？')) {
      port.postMessage({ type: 'reply', id, result: {} })
      return
    }
    request(method, body, id)
  }
  e.source.postMessage({ type: 'nan.connect', sdk: 1 }, location.origin, [channel.port2])
  events = new EventSource('/events' + location.search)
  events.onmessage = (e) => {
    if (Number(e.data) > windowId) request('view')
  }
  events.onerror = () => {
    offline = true
    port.postMessage({ type: 'status', online: false })
  }
  events.onopen = () => {
    if (offline) port.postMessage({ type: 'status', online: true })
    offline = false
  }
})
