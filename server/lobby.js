import { setPortrait, lobbyPeople, matchPeople, socialTarget, playPulse, playSummary } from './people.js'
import { admit, catalogStatus } from './operations.js'
import { seatChanges } from './seating.js'
import { randomInt } from 'node:crypto'
import { ensure, uid, secret, hash } from './security.js'
import { release } from './catalog.js'
import { startMatch, matchCall, finish, botProfile } from './matches.js'
import { IDLE_MS, cancelRequests, checkPreviousRoom, closeRoom, currentRoom, expiredRoom, recordActivity, requireLive } from './rooms.js'
export { sweep } from './rooms.js'

const profile = 'id,login,name,avatar'
const ok = { ok: true }
const active = (db, r) => db.one('SELECT id FROM matches WHERE room=? AND ended IS NULL', r)?.id ?? null
const touch = (db, r, now) =>
  db.run('UPDATE rooms SET updated=max(updated+1,?),presence_due=0 WHERE id=?', now, r)
const hostOnly = (r, u) => ensure(r.host === u, 'HOST_ONLY', '此操作仅限房主', 403)
function members(db, r) {
  return db.all(
    'SELECT users.id,login,name,avatar,seat,ready FROM members JOIN users ON users.id=uid WHERE room=? ORDER BY joined,uid',
    r,
  )
}
// An explicit source guards against a stale invitation or another tab moving the user again.
function checkSource(room, fromRoomId) {
  ensure((room?.id ?? null) === (fromRoomId ?? null), 'STALE_ROOM', '当前房间已变化，请重新选择')
}

// Active participants keep their match seat even when another room owns their
// current membership. Count the union once, including when the table is full.
function checkDestination(db, id, user) {
  const count = db.one(
    `SELECT count(*) n FROM (
      SELECT uid FROM members WHERE room=?
      UNION SELECT p.uid FROM matches m JOIN participants p ON p.match=m.id
      WHERE m.room=? AND m.ended IS NULL
    ) WHERE uid<>?`, id, id, user,
  ).n
  ensure(count < 12, 'ROOM_FULL', '房间已满')
}

function awayPlayers(db, match) {
  if (!match) return []
  return db.all(
    `SELECT u.id,u.login,u.name,u.avatar,p.seat FROM participants p
     JOIN users u ON u.id=p.uid JOIN matches m ON m.id=p.match
     WHERE p.match=? AND NOT EXISTS (SELECT 1 FROM members WHERE uid=p.uid AND room=m.room)
     ORDER BY p.seat`, match,
  ).map((p) => ({ ...p, ready: true, online: false, away: true }))
}

// Source and destination share one transaction. Revoke the device grant (also
// stops the play clock), but never abort a game to move a single account.
function depart({ db, now, notify, online }, room, user) {
  const { id } = room
  const match = active(db, id)
  if (match) {
    const left = db.run('UPDATE participants SET controller=NULL,session=NULL WHERE match=? AND uid=?', match, user)
    if (left.changes) notify.playing?.(user)
    notify.voice?.(match)
  }
  notify.room(id)
  touch(db, id, now)
  recordActivity(db, id, now)
  cancelRequests(db, user, notify)
  db.run('DELETE FROM members WHERE uid=? AND room=?', user, id)
  for (const { target } of db.all(
    'SELECT target FROM invites WHERE room=? AND sender=? AND remaining>0 AND target IS NOT NULL', id, user,
  )) notify.user(target)
  db.run('UPDATE invites SET remaining=0 WHERE room=? AND sender=?', id, user)
  const rest = members(db, id)
  if (!rest.length && !match) closeRoom(db, id, now, notify)
  else if (user === room.host) {
    // A spectator must not inherit control over an absent player's game.
    const candidates = match ? rest.filter((p) => p.seat) : rest
    const next = candidates.find((p) => online(p.id)) ?? candidates[0]
    if (next) db.run('UPDATE rooms SET host=? WHERE id=?', next.id, id)
  }
}

function addMember(c, r, u, source) {
  const { db, now, notify, online } = c
  if (source?.id === r.id) return false
  checkDestination(db, r.id, u)
  const match = active(db, r.id)
  const seat = match && db.one('SELECT seat FROM participants WHERE match=? AND uid=?', match, u)?.seat
  if (source) depart(c, source, u)
  else cancelRequests(db, u, notify)
  if (seat) notify.playing?.(u)
  db.run('INSERT INTO members(uid,room,joined,seen,seat,ready) VALUES(?,?,?,?,?,?)',
    u, r.id, now, online(u) ? 0 : now, seat ?? null, Number(!!seat))
  if (r.host && (!match || seat) && !db.one('SELECT 1 FROM members WHERE room=? AND uid=?', r.id, r.host))
    db.run('UPDATE rooms SET host=? WHERE id=?', u, r.id)
  db.run('DELETE FROM room_expirations WHERE uid=?', u)
  db.run('UPDATE invites SET remaining=0 WHERE target=? AND room=?', u, r.id)
  touch(db, r.id, now)
  recordActivity(db, r.id, now)
  notify.room(r.id)
  return true
}
// Count human seats in the current room only, independent of social visibility.
export function gameCounts(db, now) {
  return db.all(
    `SELECT r.game id,count(*) rooms,
       sum((SELECT count(*) FROM members s WHERE s.room=r.id AND s.seat IS NOT NULL)) players
     FROM rooms r WHERE r.closed IS NULL AND r.last_activity>? AND r.game IS NOT NULL
     GROUP BY r.game ORDER BY r.game`,
    now - IDLE_MS,
  )
}

// The initial document and state must use the same order and the exact active release.
export function onlineGames(db, limit = -1) {
  return db.all(
    `SELECT r.manifest, c.cover FROM releases r JOIN game_ops o ON r.game=o.game
     LEFT JOIN release_checks c ON r.game=c.game AND r.version=c.version AND c.exposed IS NOT NULL
     WHERE r.active=1 AND o.mode='online' ORDER BY r.published,r.game LIMIT ?`,
    limit,
  ).map(({ manifest, cover }) => cover ? { ...JSON.parse(manifest), cover } : JSON.parse(manifest))
}
function getState({ db, user, room, now }) {
  const games = onlineGames(db)
  const state = { me: null, games, gameCounts: gameCounts(db, now), room: null, friends: [], invitations: [], history: [] }
  if (!user) return state
  state.me = db.one('SELECT ' + profile + ' FROM users WHERE id=?', user)
  state.resumable = db.all(
    `SELECT m.id matchId,r.code,p.seat,json_extract(g.manifest,'$.name') name
     FROM participants p JOIN matches m ON m.id=p.match JOIN rooms r ON r.id=m.room
     JOIN releases g ON g.game=m.game AND g.version=m.version
     WHERE p.uid=? AND m.ended IS NULL AND r.closed IS NULL AND r.last_activity>? AND r.id<>?
     ORDER BY r.updated DESC,m.id`, user, now - IDLE_MS, room?.id ?? '',
  )
  const pending = db.one('SELECT room roomId,expires FROM requests WHERE uid=? AND expires>? ORDER BY expires DESC LIMIT 1', user, now)
  if (pending) state.pendingRoom = pending
  state.friends = db
    .all(
      `SELECT u.id,u.login,u.name,u.avatar,f.accepted,f.sender FROM friends f JOIN users u
     ON u.id=CASE WHEN f.sender=? THEN f.recipient ELSE f.sender END WHERE f.sender=? OR f.recipient=?`,
      user,
      user,
      user,
    )
    .map(({ accepted, sender, ...p }) => ({
      ...p,
      status: accepted ? 'accepted' : sender === user ? 'outgoing' : 'incoming',
    }))
  state.invitations = db.all(
    `SELECT i.id,i.room roomId,r.code,u.name sender,i.expires FROM invites i
    JOIN rooms r ON i.room=r.id JOIN users u ON u.id=i.sender WHERE i.target=? AND i.remaining>0 AND i.expires>?`,
    user,
    now,
  )
  state.history = db.all(
    `SELECT m.id,game,version,seat,score,reason,ended,(SELECT elapsed FROM play_time WHERE match=m.id AND uid=p.uid) AS playedMs FROM matches m JOIN participants p
     ON p.match=m.id WHERE uid=? AND ended IS NOT NULL ORDER BY ended DESC LIMIT 30`,
    user,
  )
  if (!room) {
    const id = expiredRoom(db, user)
    if (id) state.expiredRoomId = id
    return state
  }
  state.room = roomView(db, room, user, now)
  return state
}

function roomBots(db, id) {
  return db.all('SELECT seat FROM room_bots WHERE room=? ORDER BY seat', id)
    .map(({ seat }) => ({ ...botProfile(seat), ready: true }))
}

function roomView(db, room, user, now) {
  const { id, code, host, game, version, updated } = room
  const matchId = active(db, id)
  return {
    id,
    code,
    host,
    revision: updated,
    matchId,
    game: game ? release(db, game, version) : null,
    bots: roomBots(db, id),
    members: [
      ...members(db, id).map((p) => ({ ...p, ready: !!p.ready })),
      ...awayPlayers(db, matchId),
    ],
    requests:
      host !== user
        ? []
        : db.all(
            'SELECT ' + profile + ' FROM users JOIN requests ON uid=id WHERE room=? AND expires>?',
            id,
            now,
          ),
    invites: db.all(
      'SELECT id,target,expires,remaining FROM invites WHERE room=? AND remaining>0 AND expires>? AND (sender=? OR ?=1)',
      id,
      now,
      user,
      Number(host === user),
    ),
    messages: db
      .all('SELECT id,uid,text,created FROM chat WHERE room=? ORDER BY id DESC LIMIT 60', id)
      .reverse(),
  }
}

function invitations(c) {
  const { db, user, op, b, now, notify } = c
  const invite = b.token
    ? db.one('SELECT * FROM invites WHERE digest=?', hash(b.token))
    : db.one('SELECT * FROM invites WHERE id=?', b.inviteId)
  ensure(invite, 'INVITE_INVALID', '邀请无效或已撤销', 404)
  const r = db.one('SELECT * FROM rooms WHERE id=? AND closed IS NULL', invite.room)
  ensure(r, 'ROOM_GONE', '房间已解散', 404)
  requireLive(r, now)
  if (op === 'invites/revoke') {
    ensure([invite.sender, r.host, invite.target].includes(user), 'FORBIDDEN', '无法撤销该邀请', 403)
    db.run('UPDATE invites SET remaining=0 WHERE id=?', invite.id)
    if (invite.remaining && invite.expires > now && c.room?.id === r.id) recordActivity(db, r.id, now)
    notify.room(r.id)
    if (invite.target) notify.user(invite.target)
    return ok
  }
  if (r.game) admit(db, r.game, { now })
  ensure(invite.target === user || (!invite.target && !!b.token), 'FORBIDDEN', '该邀请不属于当前账号', 403)
  if (op === 'invites/accept' && c.room?.id === r.id) return ok
  ensure(invite.remaining && invite.expires > now, 'INVITE_INVALID', '邀请已过期、撤销或用尽', 410)
  if (op === 'invites/preview')
    return {
      roomId: r.id,
      code: r.code,
      sender: db.one('SELECT name FROM users WHERE id=?', invite.sender).name,
      count: members(db, r.id).length + awayPlayers(db, active(db, r.id)).length,
      game: r.game ? release(db, r.game, r.version).name : null,
      expires: invite.expires,
    }
  checkSource(c.room, b.fromRoomId)
  if (addMember(c, r, user, c.room) && !invite.target)
    db.run('UPDATE invites SET remaining=remaining-1 WHERE id=?', invite.id)
  return ok
}
function social(c) {
  const {db,user,op,b,notify}=c
  const target = socialTarget(c)
  ensure(target && target !== user, 'NO_PLAYER', '未找到该玩家', 404)
  if (op === 'friends/request') {
    const inserted = db.run('INSERT OR IGNORE INTO friends(sender,recipient) VALUES(?,?)', user, target)
    ensure(inserted.changes, 'FRIEND_EXISTS', '已是好友或有待处理申请')
  } else if (op === 'friends/accept') {
    ensure(
      db.run('UPDATE friends SET accepted=1 WHERE sender=? AND recipient=?', target, user).changes,
      'NO_REQUEST',
      '申请不存在',
      404,
    )
  } else if(b.matchId) {
    ensure(db.run('DELETE FROM friends WHERE sender=? AND recipient=? AND accepted=0',target,user).changes,'NO_REQUEST','申请已处理',404)
  } else
    db.run(
      'DELETE FROM friends WHERE (sender=? AND recipient=?) OR (sender=? AND recipient=?)',
      user,
      target,
      target,
      user,
    )
  notify.people?.(user)
  notify.people?.(target)
  notify.user(user)
  notify.user(target)
  return ok
}

export function dispatch(c) {
  const { db, op, user, b, now, notify, key } = c
  if (op === 'games/status') return catalogStatus(db, now)
  if (op === 'logout') {
    if (b.all) db.run('DELETE FROM sessions WHERE uid=?', user)
    else db.run('DELETE FROM sessions WHERE digest=?', key)
    notify.user(user)
    return ok
  }
  if (op==='account/time')return playSummary(c)
  if (op==='matches/people')return matchPeople(c)
  if (op==='matches/time')return playPulse(c)
  if (op === 'profile' || op === 'account/presence') {
    if (op === 'profile') {
      setPortrait(db, user, b.photo)
      db.run('UPDATE users SET name=?,avatar=? WHERE id=?', b.name, b.avatar, user)
    } else {
      const sql = b.presence === 'offline'
        ? 'INSERT OR IGNORE INTO offline_users(uid) VALUES(?)'
        : 'DELETE FROM offline_users WHERE uid=?'
      if (!db.run(sql, user).changes) return ok
    }
    notify.related(user)
    return ok
  }
  if (op.startsWith('friends/')) return social(c)
  const room = user ? currentRoom(c, user) : null
  c.room = room
  if (op === 'state') return lobbyPeople(c, getState(c))
  if (op.startsWith('invites/')) return invitations(c)
  if (op.startsWith('matches/') || op.startsWith('saves/')) return matchCall(c)
  if (op === 'rooms/create') {
    ensure(!db.one('SELECT 1 FROM site_maintenance WHERE deadline>0'),'GAME_MAINTENANCE','平台已安排升级，暂时不能创建房间')
    checkSource(room, b.fromRoomId)
    const id = uid()
    let code
    do {
      code = String(randomInt(100000, 1000000))
    } while (db.one('SELECT 1 FROM rooms WHERE code=?', code))
    const game = b.game && release(db, b.game.id, b.game.version, true)
    db.run(
      'INSERT INTO rooms(id,code,host,game,version,created,updated,last_activity) VALUES(?,?,?,?,?,?,?,?)',
      id,
      code,
      user,
      game?.id ?? null,
      game?.version ?? null,
      now,
      now,
      now,
    )
    addMember(c, { id }, user, room)
    if (game) db.run('UPDATE members SET seat=1,ready=1 WHERE uid=?', user)
    if (!c.representation) return { roomId: id, code }
    // Use the same projection as GET state after the seat and revision have been committed to this transaction.
    const created = roomView(db, currentRoom(c, user), user, now)
    lobbyPeople(c, { room: created })
    return { roomId: id, code, room: created }
  }
  if (op === 'rooms/resume') {
    checkSource(room, b.fromRoomId)
    const r = db.one(
      'SELECT r.* FROM rooms r JOIN matches m ON m.room=r.id JOIN participants p ON p.match=m.id ' +
        'WHERE m.id=? AND p.uid=? AND m.ended IS NULL AND r.closed IS NULL',
      b.matchId, user,
    )
    ensure(r && r.id !== room?.id, 'NO_MATCH', '原局已结束或席位不可用', 404)
    requireLive(r, now)
    admit(db, r.game, { continuing: true, now })
    addMember(c, r, user, room)
    // Bind the new controller to the tab making this explicit request. Other tabs
    // observing the move can only perform an ifFree claim after commit.
    return matchCall({ ...c, room: r, op: 'matches/claim' })
  }
  if (op === 'rooms/cancel') {
    const removed = db.run('DELETE FROM requests WHERE room=? AND uid=? AND expires=?', b.roomId, user, b.expires)
    if (removed.changes) notify.user(db.one('SELECT host FROM rooms WHERE id=?', b.roomId).host)
    notify.user(user)
    return ok
  }
  if (op === 'rooms/apply') {
    checkSource(room, b.fromRoomId)
    let r
    if (b.friendId) {
      ensure(db.one(
        'SELECT 1 FROM friends WHERE accepted=1 AND ((sender=? AND recipient=?) OR (sender=? AND recipient=?))',
        user, b.friendId, b.friendId, user,
      ), 'NOT_FRIEND', '只能申请加入好友的房间', 403)
      r = db.one('SELECT r.* FROM rooms r JOIN members m ON r.id=m.room WHERE m.uid=? AND r.closed IS NULL', b.friendId)
      ensure(r, 'ROOM_GONE', '好友目前不在房间里', 404)
    } else {
      r = db.one('SELECT * FROM rooms WHERE code=? AND closed IS NULL', b.code)
      ensure(r, 'ROOM_GONE', '找不到房间', 404)
    }
    ensure(r.id !== room?.id, 'ALREADY_IN_ROOM', '你已经在这个房间了')
    requireLive(r, now)
    if (r.game) admit(db, r.game, { now })
    checkDestination(db, r.id, user)
    cancelRequests(db, user, notify)
    db.run('INSERT INTO requests VALUES(?,?,?)', r.id, user, now + 300000)
    notify.user(r.host)
    notify.user(user)
    return ok
  }
  if (!room) checkPreviousRoom(db, user, b.roomId)
  ensure(room && room.id === b.roomId, 'NO_ROOM', '你不在此房间', 403)
  const id = room.id
  if (b.revision !== undefined) ensure(b.revision === room.updated, 'STALE_ROOM', '房间已更新，请重新确认')
  if (
    room.game &&
    ['rooms/seat', 'rooms/bot', 'rooms/ready', 'rooms/review', 'rooms/invite', 'rooms/start'].includes(op)
  )
    admit(db, room.game, { now })
  if (op === 'rooms/review') {
    hostOnly(room, user)
    ensure(
      db.run('DELETE FROM requests WHERE room=? AND uid=? AND expires>?', id, b.userId, now).changes,
      'NO_REQUEST',
      '申请已失效',
      404,
    )
    if (b.allow) addMember(c, room, b.userId, currentRoom(c, b.userId))
    else recordActivity(db, id, now)
    notify.user(b.userId)
    notify.user(user)
    return ok
  }
  if (op === 'rooms/invite') {
    const target = b.target ?? null
    if (target) {
      ensure(
        db.one(
          'SELECT 1 FROM friends WHERE accepted=1 AND ((sender=? AND recipient=?) OR (sender=? AND recipient=?))',
          user,
          target,
          target,
          user,
        ),
        'NOT_FRIEND',
        '只能邀请好友',
        403,
      )
      ensure(!db.one('SELECT 1 FROM members WHERE uid=? AND room=?', target, id), 'ALREADY_IN_ROOM', '好友已在此房')
      db.run('UPDATE invites SET remaining=0 WHERE target=? AND room=?', target, id)
      notify.user(target)
    }
    const token = target ? null : secret(),
      inviteId = uid(),
      expires = now + 30 * 60000
    db.run(
      'INSERT INTO invites VALUES(?,?,?,?,?,?,?)',
      inviteId,
      token ? hash(token) : null,
      id,
      user,
      target,
      expires,
      target ? 1 : (b.uses ?? 1),
    )
    recordActivity(db, id, now)
    notify.room(id)
    return { id: inviteId, token, expires }
  }
  if (op === 'rooms/chat') {
    ensure(!db.one('SELECT 1 FROM room_voice v JOIN matches m ON m.id=v.match WHERE v.room=? AND m.ended IS NULL', id),
      'GAME_CHAT_ONLY','本局请使用游戏内发言',403)
    recordActivity(db, id, now)
    const inserted = db.run('INSERT INTO chat(room,uid,text,created) VALUES(?,?,?,?)', id, user, b.text, now)
    db.run(
      'DELETE FROM chat WHERE room=? AND id NOT IN (SELECT id FROM chat WHERE room=? ORDER BY id DESC LIMIT 60)',
      id,
      id,
    )
    notify.room(id, { counts: false })
    if (!c.representation) return ok
    // Chat IDs span all rooms. Use the actual predecessor, never id - 1.
    const previous = db.one('SELECT max(id) AS id FROM chat WHERE room=? AND id<?', id, inserted.lastInsertRowid).id
    const message = { id: inserted.lastInsertRowid, uid: user, text: b.text, created: now }
    return { ok: true, update: { kind: 'chat', roomId: id, previous, message } }
  }
  notify.room(id)
  const all = members(db, id)
  const me = all.find((p) => p.id === user)
  if (op === 'rooms/transfer') {
    hostOnly(room, user)
    ensure(
      all.some((p) => p.id === b.userId),
      'NO_PLAYER',
      '成员不存在',
      404,
    )
    if (room.host === b.userId) return ok
    db.run('UPDATE rooms SET host=? WHERE id=?', b.userId, id)
    recordActivity(db, id, now)
    touch(db, id, now)
    return ok
  }
  const playing = active(db, id)
  if (op === 'rooms/select') {
    hostOnly(room, user)
    ensure(!playing || b.abortMatchId, 'PLAYING', '请先确认中止本局')
    ensure((b.abortMatchId ?? null) === playing, 'STALE_ROOM', '对局已变化，请重新确认')
    const g = release(db, b.game.id, b.game.version, true)
    const same = room.game === g.id && room.version === g.version
    ensure(!playing || !same, 'PLAYING', '当前已选择这款游戏')
    if (same && !db.one('SELECT 1 FROM room_bots WHERE room=?', id)) return ok
    // One transaction: a rejected destination can never cost the room its live match.
    if (playing) {
      finish(db, { id: playing, room: id }, 'aborted', now, notify)
      notify.voice?.(playing)
    } else touch(db, id, now)
    recordActivity(db, id, now)
    if (room.game && db.one('SELECT mode FROM game_ops WHERE game=?', room.game)?.mode !== 'online') {
      db.run('DELETE FROM invites WHERE room=?', id)
      db.run('DELETE FROM requests WHERE room=?', id)
    }
    // Migration 007 clears the previous game's bots on this update.
    db.run('UPDATE rooms SET game=?,version=? WHERE id=?', g.id, g.version, id)
    if (!room.game) db.run('UPDATE members SET seat=1,ready=1 WHERE uid=?', user)
    for (const { id: uid, to } of seatChanges(all, g.maxPlayers))
      db.run('UPDATE members SET seat=?,ready=? WHERE uid=?', to, Number(to !== null), uid)
    return ok
  }
  if (op === 'rooms/leave') {
    depart(c, room, user)
    return ok
  }
  ensure(!playing, 'PLAYING', '对局进行中')
  if (op === 'rooms/ready') {
    ensure(me.seat, 'NO_SEAT', '请先入座')
    return ok
  }
  if (op === 'rooms/seat' && me.seat === b.seat) return ok
  touch(db, id, now)
  recordActivity(db, id, now)
  switch (op) {
    case 'rooms/close':
      hostOnly(room, user)
      closeRoom(db, id, now, notify)
      break
    case 'rooms/bot':
    case 'rooms/seat': {
      const game = room.game && release(db, room.game, room.version)
      ensure(game && (b.seat === null || b.seat <= game.maxPlayers), 'BAD_SEAT', '座位不存在')
      const bot = b.seat && db.one('SELECT 1 FROM room_bots WHERE room=? AND seat=?', id, b.seat)
      if (op === 'rooms/bot') {
        ensure(game.bot, 'NO_BOTS', '当前游戏版本不支持机器人')
        if (b.add) {
          ensure(!bot && !all.some((p) => p.seat === b.seat), 'OCCUPIED', '座位已被占用')
          db.run('INSERT INTO room_bots(room,seat) VALUES(?,?)', id, b.seat)
        } else {
          ensure(bot, 'NO_BOT', '该座位没有机器人')
          db.run('DELETE FROM room_bots WHERE room=? AND seat=?', id, b.seat)
        }
        break
      }
      ensure(
        !bot && (!b.seat || !all.some((p) => p.id !== user && p.seat === b.seat)),
        'OCCUPIED',
        '座位已被占用',
      )
      db.run('UPDATE members SET seat=?,ready=? WHERE uid=?', b.seat, Number(b.seat !== null), user)
      break
    }
    case 'rooms/start': {
      hostOnly(room, user)
      // A newly started match invalidates a move requested in the waiting room.
      for (const p of all) if (p.seat) cancelRequests(db, p.id, notify)
      const started = startMatch(c)
      if (c.claimIfFree && me.seat) {
        // The session initiating this start may only claim its own newly created seat.
        const grant = matchCall({ ...c, op: 'matches/claim', b: { ...started, ifFree: true } })
        if (grant.controller) return { ...started, controller: grant.controller }
      }
      return started
    }
    default:
      throw Error('unknown operation')
  }
  if (c.representation && (op === 'rooms/bot' || op === 'rooms/seat')) {
    const revision = db.one('SELECT updated FROM rooms WHERE id=?', id).updated
    const change = op === 'rooms/bot'
      ? { kind: 'bots', bots: roomBots(db, id) }
      : { kind: 'seat', uid: user, seat: b.seat }
    return { ok: true, update: { ...change, roomId: id, previous: room.updated, revision } }
  }
  return ok
}
