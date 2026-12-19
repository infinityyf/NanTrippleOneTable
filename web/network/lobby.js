import { call } from './http.js'
import { applyRoomChange } from './room.js'

const roomEdits = new Set(['rooms/seat', 'rooms/bot', 'rooms/chat'])

// A caller waits for one authoritative read. Notifications received during
// that read request a single background follow-up, never a chain of promises.
export function createLobbySync({ state, counts, catalog, failure, onRoom }, request = call) {
  let active, directory, room, writing, expires = 0
  function patch(update) {
    const next = applyRoomChange(room, update)
    if (!next) return false
    if (next !== room) {
      room = next
      onRoom(next)
      if (active) {
        if (active.changes.length < 64) active.changes.push(update)
        else active.overflow = true
      }
    }
    return true
  }
  function cancel() {
    const old = active
    active = undefined
    old?.cancel.abort?.()
  }
  function read() {
    const job = { cancel: {}, changes: [] }
    active = job
    const pending = request('state', undefined, { cancel: job.cancel })
    if (!directory || Date.now() >= expires) {
      expires = Date.now() + 30000
      directory = request('games/status').catch(() => null)
    }
    const current = directory
    job.done = pending.then(
      (value) => {
        if (active !== job) return
        if (job.counts) value = { ...value, gameCounts: job.counts }
        // An HTTP snapshot may already contain some or all live updates.
        // Reapply only for the same room. A move/logout always supersedes it.
        let next = value.room
        if (next && next.id === room?.id && job.changes.length) {
          for (const change of job.changes) {
            next = applyRoomChange(next, change)
            if (!next) break
          }
          if (!next || job.overflow) {
            job.repeat = true
            return
          }
          value = { ...value, room: next }
        }
        room = next
        state(value)
        // Catalog latency must not delay the room or discard a valid response
        // simply because another state request started.
        current.then((info) => {
          if (current !== directory) return
          if (info) catalog(info.games)
          else expires = 0
        })
        return value
      },
      () => {
        if (active === job) failure()
      },
    ).finally(() => {
      if (active !== job) return
      active = undefined
      if (job.repeat) read()
    })
    return job.done
  }
  function reload() {
    // The preceding read can have started before a write, or before the
    // browser froze. Its response must never overwrite the new snapshot.
    cancel()
    return read()
  }
  function refresh(event) {
    if (event?.type === 'room' && patch(event.update)) return
    if (event?.type === 'counts') {
      if (active) active.counts = event.gameCounts
      counts(event.gameCounts)
      return
    }
    if (event?.type === 'catalog') expires = 0
    if (event?.type === 'resume') return reload()
    if (writing) {
      writing.dirty = true
      return
    }
    if (!active) return read()
    active.repeat = true
    return active.done
  }
  async function mutate(op, body, onCreated) {
    const pending = writing = { dirty: false }
    const edit = roomEdits.has(op)
    let result
    try {
      result = await request(op, body, { representation: !!onCreated || edit })
    } finally {
      if (writing === pending) writing = null
    }
    if (onCreated) {
      if (onCreated(result)) room = result.room
      reload()
    } else if (edit && result.update && patch(result.update)) {
      if (pending.dirty) reload()
    } else await reload()
    return result
  }
  return { refresh, reload, mutate, get busy() { return !!active } }
}
