import { ensure } from './security.js'

export const IDLE_MS = 60 * 60 * 1000
export const SWEEP_MS = 15000
const batchSize = 32
const expiredMessage = '房间已连续 60 分钟无人操作，已自动释放'

export function requireLive(room, now) {
  ensure(room.last_activity > now - IDLE_MS, 'ROOM_EXPIRED', expiredMessage, 410)
}

// Only call inside the transaction that commits the user's change. Do not change revision.
export function recordActivity(db, id, now) {
  db.run('UPDATE rooms SET last_activity=? WHERE id=? AND last_activity<? AND closed IS NULL', now, id, now)
}

export function cancelRequests(db, user, notify) {
  for (const { room } of db.all('DELETE FROM requests WHERE uid=? RETURNING room', user)) {
    const target = db.one('SELECT host FROM rooms WHERE id=?', room)
    if (target) notify.user(target.host)
  }
}

export function closeRoom(db, id, now, notify) {
  notify.room(id)
  for (const { uid } of db.all('SELECT uid FROM members WHERE room=?', id)) cancelRequests(db, uid, notify)
  for (const { uid } of db.all('SELECT uid FROM requests WHERE room=?', id)) notify.user(uid)
  for (const row of db.all('SELECT DISTINCT target FROM invites WHERE room=? AND target IS NOT NULL', id))
    notify.user(row.target)
  db.run('DELETE FROM members WHERE room=?', id)
  db.run('DELETE FROM invites WHERE room=?', id)
  db.run('DELETE FROM requests WHERE room=?', id)
  db.run('DELETE FROM chat WHERE room=?', id)
  db.run(
    'UPDATE participants SET controller=NULL,session=NULL WHERE match IN (SELECT id FROM matches WHERE room=?) AND controller IS NOT NULL',
    id,
  )
  db.run("UPDATE rooms SET closed=?,code='closed:'||id,presence_due=NULL WHERE id=?", now, id)
}

// Selection, recheck, teardown and the one-per-user notice share BEGIN IMMEDIATE.
// Existing end/close triggers stop bot tickets, clocks and room bots.
function expireRoom(db, id, now, notify) {
  const match = db.one(
    "UPDATE matches SET ended=?,reason='aborted',termination='ROOM_EXPIRED' WHERE room=? AND ended IS NULL RETURNING id",
    now,
    id,
  )
  if (match) {
    notify.release?.(match.id)
    for (const { uid } of db.all('SELECT uid FROM participants WHERE match=?', match.id)) {
      notify.user(uid)
      notify.playing?.(uid)
    }
  }
  db.run('INSERT OR REPLACE INTO room_expirations(uid,room) SELECT uid,room FROM members WHERE room=?', id)
  closeRoom(db, id, now, notify)
}

// A request can arrive between the exact deadline and the next background batch.
// HTTP may free its own stale membership immediately. Socket reads never write.
export function currentRoom({ db, now, notify, op }, user) {
  const room = db.one('SELECT rooms.* FROM rooms JOIN members ON room=rooms.id WHERE uid=? AND closed IS NULL', user)
  if (!room || room.last_activity > now - IDLE_MS) return room
  // Reject late mutations before doing work which their failed transaction would roll back.
  if (!notify || op.startsWith('matches/') || op.startsWith('saves/')) requireLive(room, now)
  expireRoom(db, room.id, now, notify)
  return null
}

export function expiredRoom(db, user) {
  return db.one('SELECT room FROM room_expirations WHERE uid=?', user)?.room
}

export function checkPreviousRoom(db, user, id) {
  if (id) ensure(expiredRoom(db, user) !== id, 'ROOM_EXPIRED', expiredMessage, 410)
}

// Recheck only rooms whose membership, connectivity or match changed, and only
// schedule a follow-up when somebody online can take over or keep the room.
function checkPresence({ db, online, notify, now }, { id, host }) {
  const list = db.all('SELECT uid,seen FROM members WHERE room=? ORDER BY joined,uid', id)
  const next = list.find((p) => online(p.uid))
  let due = Infinity
  let changed = false
  if (next) {
    const playing = db.one('SELECT 1 FROM matches WHERE room=? AND ended IS NULL', id)
    for (const p of list) {
      if (online(p.uid)) continue
      if (p.uid === host) {
        if (now < p.seen + 90000) due = Math.min(due, p.seen + 90000)
        else {
          db.run('UPDATE rooms SET host=? WHERE id=?', next.uid, id)
          changed = true
        }
      }
      if (playing) continue
      if (now < p.seen + 600000) due = Math.min(due, p.seen + 600000)
      else {
        cancelRequests(db, p.uid, notify)
        db.run('DELETE FROM members WHERE uid=?', p.uid)
        db.run('DELETE FROM invites WHERE room=? AND sender=?', id, p.uid)
        changed = true
      }
    }
  }
  if (changed) {
    db.run('UPDATE rooms SET updated=max(updated+1,?) WHERE id=?', now, id)
    notify.room(id)
  }
  db.run('UPDATE rooms SET presence_due=? WHERE id=?', Number.isFinite(due) ? due : null, id)
}

export const dueRooms =
  'SELECT id FROM rooms WHERE closed IS NULL AND last_activity<=? ORDER BY last_activity LIMIT ?'
export const duePresence =
  'SELECT id,host FROM rooms WHERE closed IS NULL AND presence_due<=? ORDER BY presence_due LIMIT ?'

export function sweep(c) {
  const { db, now, notify } = c
  const idle = db.all(dueRooms, now - IDLE_MS, batchSize)
  for (const { id } of idle) expireRoom(db, id, now, notify)
  if (idle.length === batchSize) return true
  const pending = db.all(duePresence, now, batchSize)
  for (const room of pending) checkPresence(c, room)
  const counts = [
    db.run('DELETE FROM sessions WHERE rowid IN (SELECT rowid FROM sessions WHERE expires<=? LIMIT 128)', now),
    db.run('DELETE FROM invites WHERE rowid IN (SELECT rowid FROM invites WHERE expires<=? LIMIT 128)', now),
    db.run('DELETE FROM invites WHERE rowid IN (SELECT rowid FROM invites WHERE remaining=0 LIMIT 128)'),
    db.run('DELETE FROM requests WHERE rowid IN (SELECT rowid FROM requests WHERE expires<=? LIMIT 128)', now),
  ]
  return pending.length === batchSize || counts.some((r) => r.changes === 128)
}
