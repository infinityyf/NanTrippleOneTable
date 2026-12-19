import { WebSocketServer } from 'ws'
import { canNotifyPeople } from './people.js'
import { realtime } from './realtime.js'
import { principal, sessionKey } from './security.js'

export function createConnections({ db, transact, limit, logger, logic, audio, origin, url, allowEventLog, onRoomChange }) {
  let closing = false
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 2048,
    // Compress large projections independently, never share a dictionary across messages.
    perMessageDeflate: {
      serverNoContextTakeover: true,
      clientNoContextTakeover: true,
      threshold: 1024,
      concurrencyLimit: 4,
      zlibDeflateOptions: { level: 1 },
    },
  })
  const clients = new Map()
  const online = (u) => !!clients.get(u)?.size
  const batch = () => {
    let checkCounts = false
    const people = new Set()
    const lobby = new Set()
    const users = new Set()
    const changed = new Set()
    const released = new Set()
    return {
      people:(id)=>people.add(id),
      voice: (id) => changed.add(id),
      release: (id) => released.add(id),
      user: (id) => users.add(id),
      room(id, { counts = true } = {}) {
        if (counts) checkCounts = true
        for (const p of db.all('SELECT uid FROM members WHERE room=?', id)) users.add(p.uid)
      },
      // A match transition changes friends' lobby displays, not their game views.
      playing(u) {
        if (!online(u) || db.one('SELECT 1 FROM offline_users WHERE uid=?', u)) return
        for (const f of db.all('SELECT sender,recipient FROM friends WHERE accepted=1 AND (sender=? OR recipient=?)', u, u))
          lobby.add(f.sender === u ? f.recipient : f.sender)
      },
      related(u, connection = false) {
        users.add(u)
        if (connection && db.one('SELECT 1 FROM offline_users WHERE uid=?', u)) return
        // The first live message must remain the capability handshake.
        if (!connection) people.add(u)
        for (const p of db.all('SELECT uid FROM members WHERE room=(SELECT room FROM members WHERE uid=?)', u)) {
          users.add(p.uid)
          if (p.uid !== u) people.add(p.uid)
        }
        for (const f of db.all('SELECT sender,recipient FROM friends WHERE sender=? OR recipient=?', u, u))
          users.add(f.sender === u ? f.recipient : f.sender)
      },
      flush(roomUpdate) {
        if (checkCounts) onRoomChange()
        for (const match of released) {
          live.release(match)
          changed.add(match)
        }
        for (const match of changed) audio.sync(match)
        for (const id of lobby) {
          if (users.has(id)) continue
          for (const s of clients.get(id) ?? [])
            if (!s.match && s.readyState === 1 && principal(db, s.key)) live.sync(s)
        }
        // Reuse only data for one match within this synchronous notification.
        // live.sync still checks each session, seat and controller independently.
        const projections = new Map()
        for (const id of users)
          for (const s of clients.get(id) ?? []) {
            if (!principal(db, s.key)) s.close(4001, 'signed out')
            else if (s.readyState === 1) {
              if (s.bufferedAmount > 262144) {
                s.terminate()
                continue
              }
              if (people.has(id) && s.match && s.protocol === 'nan.live.v2' && canNotifyPeople(db, id, s.match))
                s.send(JSON.stringify({ type: 'people' }))
              if (s.push && !projections.has(s.match)) projections.set(s.match, {})
              live.sync(s, roomUpdate, projections.get(s.match))
            }
          }
      },
    }
  }
  const live = realtime({ db, transact, batch, limit, logger, logic })

  function upgrade(req, socket, head) {
    if (closing) return socket.destroy()
    const key = sessionKey(req.headers.cookie)
    const user = principal(db, key)
    const voiceMatch = /^\/api\/v1\/voice\?match=([0-9a-f-]{36})$/.exec(req.url)
    if (voiceMatch && user && req.headers.origin === origin && req.headers.host === url.host)
      return audio.upgrade(req, socket, head, user, key, voiceMatch[1])
    const watch = /^\/api\/v1\/live\?match=([0-9a-f-]{36})$/.exec(req.url)
    if (
      (!watch && req.url !== '/api/v1/live') ||
      req.headers.origin !== origin ||
      req.headers.host !== url.host ||
      !user ||
      clients.get(user)?.size >= 10
    ) {
      const code = !user ? 'UNAUTHORIZED' : clients.get(user)?.size >= 10 ? 'WS_LIMIT' : 'BAD_UPGRADE'
      if (allowEventLog('ws_reject:' + code, 1)) {
        logger.warn('ws', 'ws_upgrade_rejected', {
          scope: 'ops',
          code,
          userId: user || undefined,
          meta: { path: req.url?.split('?')[0] },
        })
      }
      return socket.destroy()
    }
    sockets.handleUpgrade(req, socket, head, (ws) => {
      // v2 remains first so hosts without room updates keep the original sync path.
      ws.roomUpdates = !watch && ws.protocol === 'nan.live.v2' &&
        req.headers['sec-websocket-protocol']?.split(',').some(value => value.trim() === 'nan.room.v1')
      ws.game = watch ? db.one('SELECT game FROM matches WHERE id=?', watch[1])?.game : null
      ws.key = key
      ws.alive = true
      const first = !online(user)
      if (first) clients.set(user, new Set())
      clients.get(user).add(ws)
      if (first) db.run('UPDATE members SET seen=0 WHERE uid=?', user)
      ws.on('error', () => ws.terminate())
      live.connect(ws, user, watch?.[1])
      ws.on('pong', () => {
        ws.alive = true
      })
      ws.on('close', () => {
        clients.get(user)?.delete(ws)
        if (!online(user)) {
          clients.delete(user)
          if (!closing) {
            db.run('UPDATE members SET seen=? WHERE uid=?', Date.now(), user)
            const n = batch()
            n.related(user, true)
            n.flush()
          }
        }
      })
      // Opening an additional tab does not change presence on existing tabs.
      if (!first) return live.sync(ws)
      const n = batch()
      n.related(user, true)
      n.flush()
    })
  }

  function broadcast(payload, gameId) {
    for (const ws of sockets.clients) {
      if (ws.readyState !== 1) continue
      if (gameId ? ws.game && ws.game !== gameId : ws.match || ws.protocol !== 'nan.live.v2') continue
      if (ws.bufferedAmount > 262144) {
        logger.warn('ws', 'ws_backpressure_drop', { scope: 'ops', gameId, userId: ws.user })
        ws.terminate()
      } else ws.send(payload)
    }
  }

  function heartbeat() {
    for (const socket of sockets.clients) {
      if (!socket.alive || !principal(db, socket.key)) socket.terminate()
      else {
        socket.alive = false
        socket.ping()
      }
    }
  }

  function disconnectAll() {
    closing = true
    for (const socket of sockets.clients) socket.terminate()
  }
  return { online, batch, upgrade, broadcast, heartbeat, disconnectAll, close: live.close }
}
