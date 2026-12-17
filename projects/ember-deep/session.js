// Keep the same command ID from submission through any receipt query.
// Never replay a command over a newly acquired seat or a different action window.
export function session(connect, host, draw, notify) {
  let view = null, online = true, closed = false, pending = null
  let revision = 0, awaiting = null, retry
  const editable = () => !closed && online && !awaiting && view?.status === 'active' &&
    view.canAct === true && Number.isInteger(view.me.seat) && view.me.seat > 0 &&
    view.players.some(p => p.id === view.me.id && p.seat === view.me.seat)
  const show = () => {
    if (!closed) draw(view, {
      online, writable: editable() && !pending,
      syncing: !!awaiting,
      pending: !!pending?.unknown && !pending.checking,
    })
  }
  function onView(next) {
    if (closed || !online) return
    if (view && view.matchId === next.matchId && next.window < view.window) return
    if (awaiting && (view.matchId !== next.matchId || view.me.id !== next.me.id ||
        view.me.seat !== next.me.seat || next.window >= awaiting.window || next.status !== 'active')) {
      clearTimeout(retry)
      awaiting = null
    }
    if (!view || view.matchId !== next.matchId || view.me.id !== next.me.id ||
        view.me.seat !== next.me.seat || view.window !== next.window ||
        next.status !== 'active' || !next.canAct) pending = null
    view = next
    revision++
    show()
  }
  const api = connect({
    host, onView,
    onStatus(value) {
      if (closed) return
      const reconnect = !online && value
      online = value
      if (!online && view) view = {...view, canAct:false}
      revision++
      show()
      if (reconnect) refresh()
    },
  })
  api.connected.catch(err => { if (!closed) notify(err.message) })

  async function refresh() {
    if (closed || !online) return
    const start = revision
    try {
      const next = await api.refresh()
      if (start === revision && next?.matchId) onView(next)
    } catch (err) {
      if (!closed && start === revision) notify(err.message)
    }
  }
  function committed(receipt) {
    if (view && (receipt.finished || receipt.window > view.window)) {
      // A delayed old snapshot is still read-only until we see the committed window.
      awaiting = receipt
      view = {...view, canAct:false}
      revision++
      retry = setTimeout(refresh, 1500)
    }
    pending = null
    show()
  }
  async function confirm() {
    if (!pending?.unknown || !online || pending.checking || closed) return
    const command = pending
    command.checking = true
    show()
    try {
      const receipt = await api.receipt(command.id)
      if (pending === command) committed(receipt)
    } catch (err) {
      if (pending === command) notify(err.code === 'NO_RECEIPT' ?
        '尚未查到回执，请稍后再次查询。' : err.message)
    } finally {
      command.checking = false
      await refresh()
      show()
    }
  }
  async function send(action) {
    if (!editable() || pending) return
    const command = { id:crypto.randomUUID(), window:view.window }
    pending = command
    show()
    try {
      const receipt = await api.act(action, command.window, command.id)
      if (pending !== command) return
      committed(receipt)
    } catch (err) {
      if (pending !== command) return
      if (['TIMEOUT','NETWORK'].includes(err.code)) {
        command.unknown = true
        return confirm()
      }
      if (['CONTROL_LOST','STALE_WINDOW','ROOM_EXPIRED','MATCH_RELEASED'].includes(err.code))
        view = {...view, canAct:false}
      pending = null
      show()
      notify(err.message)
    }
    await refresh()
  }
  return {
    send, refresh, confirm,
    back: () => api.back().catch(e => { if (!closed) notify(e.message) }),
    close() {
      closed = true
      clearTimeout(retry)
      view = pending = awaiting = null
      revision++
      api.close()
    },
  }
}
