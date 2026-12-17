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

export async function readJSON(res) {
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
    probe,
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
  let lastResume = -Infinity
  function ping(now, resume = false) {
    if (!send({ type: 'ping', seq: ++seq })) return false
    probe = { seq, sent: now, resume, retry: 0 }
    lastProbe = now
    return true
  }
  function drop(socket, immediate = false) {
    if (gone || socket !== ws) return
    const established = greeted
    ws = null
    socket?.close()
    push = false
    probe = null
    connection(false)
    if (navigator.onLine) {
      if ((established && matchId) || Date.now() - lastPoll >= 1500) pull()
      if (immediate && !document.hidden) {
        backoff = 400
        start()
        return
      }
      retry = setTimeout(start, Math.min(8000, Math.round(backoff * (0.8 + Math.random() * 0.4))))
      backoff = Math.min(8000, backoff * 2)
    }
  }
  function start() {
    clearTimeout(retry)
    if (gone || ws || !navigator.onLine) return
    const socket = (ws = new WebSocket(url, 'nan.live.v2'))
    opened = lastReceive = Date.now()
    probe = null
    lastProbe = 0
    greeted = false
    socket.onmessage = (e) => {
      if (socket !== ws || gone) return
      const message = JSON.parse(e.data)
      if (!greeted) {
        greeted = true
        connection(true)
      }
      lastReceive = Date.now()
      if (lastReceive - opened >= 4000) backoff = 400
      if (message.type === 'pong') {
        // A delayed reply to the first ping still proves this socket is alive.
        if (probe && (message.seq === probe.seq || (probe.retry && message.seq === seq))) {
          const sent = message.seq === probe.seq ? probe.sent : probe.retry
          const sample = Math.max(1, lastReceive - sent)
          rtt = rtt ? rtt * 0.75 + sample * 0.25 : sample
          probe = null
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
      if (!probe?.resume && !ping(now, true)) drop(ws, true)
    } else if (ws.readyState > WebSocket.OPEN || (!greeted && now - opened > 8000)) drop(ws, true)
    pull(true)
  }
  const offline = () => {
    clearTimeout(retry)
    if (ws) drop(ws)
    else connection(false)
  }
  const timer = setInterval(() => {
    if (document.hidden || !navigator.onLine) return
    const now = Date.now()
    if (ws && !greeted && now - opened > 8000) return drop(ws)
    const grace = Math.min(5000, Math.max(2500, 4 * rtt + 500))
    if (probe && now - (probe.retry || probe.sent) >= grace) {
      // After a freeze, buffered snapshots may predate the wake-up. Only
      // a matching pong can confirm that the resumed socket still works.
      if (!probe.resume && lastReceive > probe.sent) probe = null
      else if (probe.retry || !send({ type: 'ping', seq: ++seq })) return drop(ws, true)
      else {
        probe.retry = now
        // Catch up while the second ping is in flight, before replacing
        // the socket. This only refreshes state, never replays actions.
        if (now - lastPoll >= 1500) pull()
      }
    }
    if (push && !probe && (!rtt || now - lastReceive > (matchId ? 1500 : 2500) || now - lastProbe > 15000))
      ping(now)
    if (now - lastPoll >= (ws && greeted ? 30000 : matchId ? 2000 : 5000)) pull()
  }, 1000)
  start()
  window.addEventListener('focus', resume)
  window.addEventListener('pageshow', resume)
  window.addEventListener('online', resume)
  window.addEventListener('offline', offline)
  const visibility = (event) => {
    if (document.hidden) {
      probe = null
      lastResume = -Infinity
    } else resume(event)
  }
  document.addEventListener('visibilitychange', visibility)
  document.addEventListener('resume', resume)
  const close = () => {
    gone = true
    clearInterval(timer)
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
