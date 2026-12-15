export async function call(op, body) {
  const res = await fetch('/api/v1/' + op, {
    ...(body === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(8000),
  })
  const value = await res.json()
  if (!res.ok) throw Object.assign(new Error(value.error.message), value.error)
  return value
}
// A fresh transport negotiates optional capabilities. A v1 server still
// receives the old watch/input messages and never sees application pings.
export function subscribe(refresh, connection, matchId) {
  const url =
    location.origin.replace(/^http/, 'ws') +
    '/api/v1/live' +
    (matchId ? '?match=' + encodeURIComponent(matchId) : '')
  let ws,
    retry,
    gone = false,
    backoff = 400,
    seq = 0
  let opened = 0,
    ping = 0,
    lastProbe = 0,
    rtt = 0,
    lastPoll = Date.now(),
    lastReceive = 0,
    push = false,
    greeted = false
  const send = (data) => {
    if (gone || ws?.readyState !== WebSocket.OPEN || ws.bufferedAmount > 65536) return false
    ws.send(JSON.stringify(data))
    return true
  }
  const pull = () => {
    lastPoll = Date.now()
    refresh()
  }
  function drop(socket) {
    if (gone || socket !== ws) return
    ws = null
    socket?.close()
    push = false
    ping = 0
    connection(false)
    if (navigator.onLine) {
      if (Date.now() - lastPoll >= 1500) pull()
      retry = setTimeout(start, Math.min(8000, Math.round(backoff * (0.8 + Math.random() * 0.4))))
      backoff = Math.min(8000, backoff * 2)
    }
  }
  function start() {
    clearTimeout(retry)
    if (gone || ws || !navigator.onLine) return
    const socket = (ws = new WebSocket(url, 'nan.live.v2'))
    opened = lastReceive = Date.now()
    greeted = false
    socket.onopen = () => {
      if (socket !== ws || gone) return
      lastReceive = Date.now()
      connection(true)
    }
    socket.onmessage = (e) => {
      if (socket !== ws || gone) return
      const message = JSON.parse(e.data)
      greeted = true
      lastReceive = Date.now()
      if (lastReceive - opened >= 4000) backoff = 400
      if (message.type === 'pong') {
        if (ping && seq === message.seq) {
          const sample = Math.max(1, lastReceive - ping)
          rtt = rtt ? rtt * 0.75 + sample * 0.25 : sample
          ping = 0
        }
        return
      }
      if (message.type === 'sync' && message.push === 1) push = true
      refresh(message)
    }
    socket.onclose = () => drop(socket)
  }
  const resume = (event) => {
    if (gone || document.hidden) return
    if (event.type === 'pageshow' && !event.persisted) return
    if (!ws) start()
    else if (push && Date.now() - lastReceive > 12000) {
      drop(ws)
      start()
    }
    pull()
  }
  const offline = () => {
    clearTimeout(retry)
    if (ws) drop(ws)
  }
  const timer = setInterval(() => {
    const now = Date.now()
    const grace = matchId && rtt ? Math.min(6000, Math.max(1800, 4 * rtt + 600)) : 6000
    if (
      ws &&
      ((!greeted && now - opened > 8000) || (ping && now - ping > grace && now - lastReceive > grace))
    )
      return drop(ws)
    if (document.hidden || !navigator.onLine) return
    if (
      push &&
      (!ping || now - ping > 6000) &&
      (!rtt || now - lastReceive > (matchId ? 1500 : 4000) || now - lastProbe > 15000) &&
      send({ type: 'ping', seq: ++seq })
    )
      ping = lastProbe = now
    if (now - lastPoll >= (ws?.readyState === WebSocket.OPEN ? 30000 : matchId ? 2000 : 5000)) pull()
  }, 1000)
  start()
  window.addEventListener('pageshow', resume)
  window.addEventListener('online', resume)
  window.addEventListener('offline', offline)
  document.addEventListener('visibilitychange', resume)
  const close = () => {
    gone = true
    clearInterval(timer)
    clearTimeout(retry)
    ws?.close()
    window.removeEventListener('pageshow', resume)
    window.removeEventListener('online', resume)
    window.removeEventListener('offline', offline)
    document.removeEventListener('visibilitychange', resume)
  }
  close.send = send
  close.timeout = () => Math.min(2500, Math.max(800, Math.ceil(rtt * 3 + 250)))
  return close
}
