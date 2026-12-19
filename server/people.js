import { crc32, deflateSync } from 'node:zlib'
import { ensure, subject, uid } from './security.js'
import { currentRoom, IDLE_MS } from './rooms.js'

// Only fixed-size RGB pixels cross the upload boundary. Construct a new PNG
// with no user-controlled headers, metadata, animation, links or encoded payload.
function chunk(type, bytes) {
  const out = Buffer.alloc(12 + bytes.length)
  out.writeUInt32BE(bytes.length)
  out.write(type, 4)
  bytes.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4)
  return out
}
export function setPortrait(db, user, photo) {
  if (photo === undefined) return
  if (photo === null) return db.run('DELETE FROM portraits WHERE uid=?', user)
  const rgb = Buffer.from(photo, 'base64'),
    side = 88,
    width = 3 * side
  ensure(rgb.length === width * side && rgb.toString('base64') === photo, 'BAD_IMAGE', '头像格式有误')
  const header = Buffer.alloc(13)
  header.writeUInt32BE(side, 0)
  header.writeUInt32BE(side, 4)
  header[8] = 8
  header[9] = 2
  const data = Buffer.alloc((width + 1) * side)
  for (let i = 0; i < side; i++) rgb.copy(data, i * (width + 1) + 1, i * width, (i + 1) * width)
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(data, { level: 1 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
  db.run('INSERT OR REPLACE INTO portraits VALUES(?,?,?)', user, uid(), png)
}
export function lobbyPeople({ db, online, now }, state) {
  if (!state.me && !state.room) return state
  const people = [...(state.room?.members ?? []), ...(state.room?.requests ?? [])]
  if (state.me) people.push(state.me, ...state.friends)
  // Resolve once per account. A reserved seat in another room is not a current game.
  const profiles = new Map(
    db
      .all(
        `SELECT j.value uid,a.token,o.uid hidden,m.game,json_extract(g.manifest,'$.name') title
         FROM json_each(?) j
         LEFT JOIN portraits a ON a.uid=j.value
         LEFT JOIN offline_users o ON o.uid=j.value
         LEFT JOIN members s ON s.uid=j.value AND s.seat IS NOT NULL AND o.uid IS NULL
         LEFT JOIN rooms r ON r.id=s.room AND r.closed IS NULL AND r.last_activity>?
         LEFT JOIN matches m ON m.room=r.id AND m.ended IS NULL
         LEFT JOIN releases g ON g.game=m.game AND g.version=m.version`,
        JSON.stringify([...new Set(people.map((p) => p.id))]),
        now - IDLE_MS,
      )
      .map((p) => [p.uid, p]),
  )
  for (const p of people) {
    const profile = profiles.get(p.id)
    if (profile.token) p.portrait = profile.token
    if (p === state.me) p.presence = profile.hidden ? 'offline' : 'online'
    const share = p === state.me || p.status === 'accepted'
    if (share || 'seat' in p) {
      p.online = !p.away && !profile.hidden && online(p.id)
      if (share && p.online && profile.game) p.playing = { id: profile.game, name: profile.title }
    } else if (p.status) p.online = false
  }
  return state
}
// A socket can outlive its table. Don't ask a former spectator to fetch a
// roster they can no longer see. The HTTP handler still checks access itself.
export function canNotifyPeople(db, user, match) {
  return !!db.one(
    `SELECT 1 FROM matches m JOIN rooms r ON r.id=m.room JOIN members b ON b.room=r.id
     WHERE m.id=? AND b.uid=? AND r.closed IS NULL AND r.last_activity>?
       AND m.termination IS NULL AND (m.ended IS NULL OR
         (m.reason='finished' AND EXISTS (SELECT 1 FROM participants WHERE match=m.id AND uid=b.uid)))`,
    match, user, Date.now() - IDLE_MS,
  )
}

function table(c) {
  const { user, db, b } = c
  const room = currentRoom(c, user)
  const m = db.one('SELECT game,room,termination,ended FROM matches WHERE id=?', b.matchId)
  ensure(room && m && m.room === room.id && !m.termination, 'NO_MATCH', '对局已离开', 404)
  // A finished game remains available to actual participants until they leave this room.
  ensure(
    !m.ended || db.one('SELECT 1 FROM participants WHERE uid=? AND match=?', user, b.matchId),
    'NO_MATCH',
    '已结束旁观',
    404,
  )
  return m
}
export function matchPeople(c) {
  const { db, b, user, online } = c
  const m = table(c)
  const rows = db.all(
    `SELECT p.uid,p.seat,u.name,u.avatar,a.token,o.uid hidden,f.sender,f.accepted FROM participants p
 JOIN users u ON u.id=p.uid LEFT JOIN portraits a ON a.uid=p.uid
 LEFT JOIN offline_users o ON o.uid=p.uid
 LEFT JOIN friends f ON (f.sender=p.uid AND f.recipient=?) OR (f.recipient=p.uid AND f.sender=?)
 WHERE p.match=? ORDER BY p.seat`,
    user,
    user,
    b.matchId,
  )
  return {
    players: rows.map((p) => ({
      id: subject(m.game, p.uid),
      seat: p.seat,
      name: p.name,
      avatar: p.avatar,
      online: !p.hidden && online(p.uid),
      ...(p.token ? { portrait: p.token } : {}),
      status:
        p.uid === user
          ? 'self'
          : p.accepted
            ? 'accepted'
            : !p.sender
              ? 'none'
              : p.sender === user
                ? 'outgoing'
                : 'incoming',
    })),
  }
}
export function socialTarget(c) {
  const { db, b, user } = c
  if (b.matchId) {
    const m = table(c)
    const p = db.one('SELECT uid FROM participants WHERE match=? AND seat=?', b.matchId, b.seat)
    ensure(p && subject(m.game, p.uid) === b.playerId, 'NO_PLAYER', '该座位的玩家已变更', 404)
    return p.uid
  }
  if (b.roomId) {
    const room = currentRoom(c, user)
    ensure(
      room?.id === b.roomId && db.one('SELECT 1 FROM members WHERE room=? AND uid=?', b.roomId, b.userId),
      'NO_PLAYER',
      '对方已离开房间',
      404,
    )
  }
  return b.userId ?? db.one('SELECT id FROM users WHERE login=?', b.login)?.id
}
export function playPulse(c) {
  const { db, b, user, key, now } = c
  const m = table(c)
  ensure(
    !m.ended &&
      db.one(
        'SELECT 1 FROM participants WHERE match=? AND uid=? AND session=? AND controller=?',
        b.matchId,
        user,
        key,
        b.controller,
      ),
    'CONTROL_LOST',
    '当前设备没有控制权',
    403,
  )
  // Server clock only. Lost stop messages, sleep and abandoned tabs cannot add the gap.
  // A second tab shares this cursor and can never credit overlapping time twice.
  const prev = db.one('SELECT mark FROM play_time WHERE match=? AND uid=?', b.matchId, user)
  const delta = prev?.mark != null && b.event !== 'start' ? now - prev.mark : 0
  const ms = delta > 0 && delta <= 20000 ? delta : 0
  db.run(
    `INSERT INTO play_time VALUES(?,?,?,?) ON CONFLICT(match,uid)
 DO UPDATE SET elapsed=elapsed+excluded.elapsed,mark=excluded.mark`,
    b.matchId,
    user,
    ms,
    b.event === 'stop' ? null : now,
  )
  return { ok: true }
}
export function playSummary({ db, user }) {
  const games = db.all(
    `SELECT m.game, sum(t.elapsed) AS ms,count(*) AS sessions FROM play_time t
 JOIN matches m ON m.id=t.match WHERE t.uid=? AND t.elapsed>0 GROUP BY m.game ORDER BY ms DESC,m.game`,
    user,
  )
  return { ms: games.reduce((a, g) => a + g.ms, 0), games }
}
