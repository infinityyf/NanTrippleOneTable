// Older mobile browsers have fetch but lack AbortSignal.any and timeout.
// Race the body read too, since an interrupted response can stall after the headers.
export async function fetchData(url, read, { timeout = 6000, cancel, ...init } = {}) {
  const transport = typeof AbortController === 'function' ? new AbortController() : null
  if (transport) init.signal = transport.signal
  let timer
  const stopped = new Promise((_, reject) => {
    const stop = (reason) => {
      reject(new Error(reason))
      transport?.abort()
    }
    if (cancel) cancel.abort = () => stop('请求已取消')
    timer = setTimeout(() => stop('请求超时，请重试'), timeout)
  })
  try {
    return await Promise.race([fetch(url, init).then(read), stopped])
  } finally {
    clearTimeout(timer)
    if (cancel) cancel.abort = null
  }
}

async function readJSON(res) {
  const value = await res.json()
  if (!res.ok) throw Object.assign(new Error(value.error.message), value.error)
  return value
}

export async function call(op, body, options = {}) {
  return fetchData('/api/v1/' + op, readJSON, {
    ...(body === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    keepalive: options.keepalive ?? false,
    timeout: 8000,
    cancel: options.cancel,
  })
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
  const pull = (resume = false) => {
    lastPoll = Date.now()
    refresh(resume ? { type: 'resume' } : undefined)
  }
  let probeTimer,
    lastResume = -Infinity
  function drop(socket, immediate = false) {
    if (gone || socket !== ws) return
    clearTimeout(probeTimer)
    ws = null
    socket?.close()
    push = false
    ping = 0
    connection(false)
    if (navigator.onLine) {
      if (immediate && !document.hidden) {
        backoff = 400
        start()
        return
      }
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
    ping = lastProbe = 0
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
          clearTimeout(probeTimer)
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
    const now = Date.now()
    if (!navigator.onLine || (now - lastResume < 350 && event.type !== 'online')) return
    if (event.type === 'focus' && ws?.readyState === WebSocket.OPEN && now - lastReceive < 1200) return
    lastResume = now
    backoff = 400
    if (!ws) start()
    else if (ws.readyState === WebSocket.OPEN && push) {
      const socket = ws
      clearTimeout(probeTimer)
      if (send({ type: 'ping', seq: ++seq })) {
        ping = lastProbe = now
        // Only a matching pong proves the connection survived a freeze.
        // Buffered snapshots may predate the wake-up.
        probeTimer = setTimeout(
          () => drop(socket, true),
          Math.max(750, Math.min(2200, (rtt || 180) * 3 + 200)),
        )
      } else drop(socket, true)
    } else if (ws.readyState > WebSocket.OPEN || (!greeted && now - opened > 2000)) drop(ws, true)
    pull(true)
  }
  const offline = () => {
    clearTimeout(retry)
    if (ws) drop(ws)
  }
  const timer = setInterval(() => {
    if (document.hidden || !navigator.onLine) return
    const now = Date.now()
    const grace = rtt ? Math.min(5500, Math.max(1500, 4 * rtt + 500)) : 3500
    if (
      ws &&
      ((!greeted && now - opened > 8000) || (ping && now - ping > grace && now - lastReceive > grace))
    )
      return drop(ws, !!ping)
    if (
      push &&
      (!ping || now - ping > 6000) &&
      (!rtt || now - lastReceive > (matchId ? 1500 : 2500) || now - lastProbe > 15000) &&
      send({ type: 'ping', seq: ++seq })
    )
      ping = lastProbe = now
    if (now - lastPoll >= (ws?.readyState === WebSocket.OPEN ? 30000 : matchId ? 2000 : 5000)) pull()
  }, 1000)
  start()
  window.addEventListener('focus', resume)
  window.addEventListener('pageshow', resume)
  window.addEventListener('online', resume)
  window.addEventListener('offline', offline)
  const visibility = (event) => {
    if (document.hidden) {
      clearTimeout(probeTimer)
      ping = 0
      lastResume = -Infinity
    } else resume(event)
  }
  document.addEventListener('visibilitychange', visibility)
  document.addEventListener('resume', resume)
  const close = () => {
    gone = true
    clearInterval(timer)
    clearTimeout(probeTimer)
    window.removeEventListener('focus', resume)
    clearTimeout(retry)
    ws?.close()
    window.removeEventListener('pageshow', resume)
    window.removeEventListener('online', resume)
    window.removeEventListener('offline', offline)
    document.removeEventListener('visibilitychange', visibility)
    document.removeEventListener('resume', resume)
  }
  close.send = send
  close.timeout = () => Math.min(2500, Math.max(800, Math.ceil(rtt * 3 + 250)))
  return close
}
