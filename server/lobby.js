import { setPortrait,profilePhotos,matchPeople,socialTarget,playPulse,playSummary } from './people.js'
import { admit, catalogStatus } from './operations.js'
import { seatChanges } from './seating.js'
import { randomInt } from 'node:crypto'
import { ensure, uid, secret, hash } from './security.js'
import { release } from './catalog.js'
import { startMatch, matchCall, finish, botProfile } from './matches.js'
import { checkPreviousRoom, closeRoom, currentRoom, expiredRoom, recordActivity, requireLive } from './rooms.js'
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
function addMember(c, r, u) {
  const { db, now, notify, online } = c
  const existing = currentRoom(c, u)
  if (existing?.id === r.id) return false
  ensure(!existing, 'ALREADY_IN_ROOM', '请先离开原房间')
  ensure(db.one('SELECT count(*) n FROM members WHERE room=?', r.id).n < 12, 'ROOM_FULL', '房间已满')
  db.run('INSERT INTO members(uid,room,joined,seen) VALUES(?,?,?,?)', u, r.id, now, online(u) ? 0 : now)
  db.run('DELETE FROM room_expirations WHERE uid=?', u)
  db.run('DELETE FROM requests WHERE uid=?', u)
  db.run('UPDATE invites SET remaining=0 WHERE target=? AND room=?', u, r.id)
  touch(db, r.id, now)
  recordActivity(db, r.id, now)
  notify.room(r.id)
  return true
}
function getState({ db, user, room, now, online }) {
  const games = db
    .all(
      "SELECT manifest FROM releases r JOIN game_ops o ON r.game=o.game WHERE active=1 AND mode='online' ORDER BY published,r.game",
    )
    .map((r) => JSON.parse(r.manifest))
  const state = { me: null, games, room: null, friends: [], invitations: [], history: [] }
  if (!user) return state
  state.me = db.one('SELECT ' + profile + ' FROM users WHERE id=?', user)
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
      online: !!accepted && online(p.id),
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
  const { id, code, host, game, version, updated } = room
  state.room = {
    id,
    code,
    host,
    revision: updated,
    matchId: active(db, id),
    game: game ? release(db, game, version) : null,
    bots: db
      .all('SELECT seat FROM room_bots WHERE room=? ORDER BY seat', id)
      .map(({ seat }) => ({ ...botProfile(seat), ready: true })),
    members: members(db, id).map((p) => ({ ...p, online: online(p.id), ready: !!p.ready })),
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
  return state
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
      count: members(db, r.id).length,
      game: r.game ? release(db, r.game, r.version).name : null,
      expires: invite.expires,
    }
  if (addMember(c, r, user) && !invite.target)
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
  const { db, op, user, b, now, notify, key, online } = c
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
  if (op === 'profile') {
    setPortrait(db,user,b.photo)
    notify.people?.(user)
    const table=db.one('SELECT room FROM members WHERE uid=?',user)
    if(table)for(const m of db.all('SELECT uid FROM members WHERE room=?',table.room))notify.people?.(m.uid)
    db.run('UPDATE users SET name=?,avatar=? WHERE id=?', b.name, b.avatar, user)
    notify.related(user)
    return ok
  }
  if (op.startsWith('friends/')) return social(c)
  const room = user ? currentRoom(c, user) : null
  c.room = room
  if (op === 'state') return profilePhotos(db,getState(c))
  if (op.startsWith('invites/')) return invitations(c)
  if (op.startsWith('matches/') || op.startsWith('saves/')) return matchCall(c)
  if (op === 'rooms/create') {
    ensure(!db.one('SELECT 1 FROM site_maintenance WHERE deadline>0'),'GAME_MAINTENANCE','平台已安排升级，暂时不能创建房间')
    ensure(!room, 'ALREADY_IN_ROOM', '你已在房间中')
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
    addMember(c, { id }, user)
    if (game) db.run('UPDATE members SET seat=1,ready=1 WHERE uid=?', user)
    return { roomId: id, code }
  }
  if (op === 'rooms/apply') {
    ensure(!room, 'ALREADY_IN_ROOM', '请先离开原房间')
    const r = db.one('SELECT id,host,game,last_activity FROM rooms WHERE code=? AND closed IS NULL', b.code)
    ensure(r, 'ROOM_GONE', '找不到房间', 404)
    requireLive(r, now)
    if (r.game) admit(db, r.game, { now })
    db.run('INSERT OR REPLACE INTO requests VALUES(?,?,?)', r.id, user, now + 300000)
    notify.user(r.host)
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
    if (b.allow) addMember(c, room, b.userId)
    else recordActivity(db, id, now)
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
    db.run('INSERT INTO chat(room,uid,text,created) VALUES(?,?,?,?)', id, user, b.text, now)
    db.run(
      'DELETE FROM chat WHERE room=? AND id NOT IN (SELECT id FROM chat WHERE room=? ORDER BY id DESC LIMIT 60)',
      id,
      id,
    )
    notify.room(id)
    return ok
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
      finish(db, { id: playing, room: id }, 'aborted', now)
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
  ensure(!playing || (op === 'rooms/leave' && me.seat === null), 'PLAYING', '对局进行中')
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
    case 'rooms/leave': {
      db.run('DELETE FROM members WHERE uid=?', user)
      db.run('UPDATE invites SET remaining=0 WHERE room=? AND sender=?', id, user)
      const rest = all.filter((p) => p.id !== user)
      if (!rest.length) {
        if (playing) finish(db, { id: playing, room: id }, 'aborted', now)
        closeRoom(db, id, now, notify)
      } else if (user === room.host)
        db.run('UPDATE rooms SET host=? WHERE id=?', (rest.find((p) => online(p.id)) ?? rest[0]).id, id)
      break
    }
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
    case 'rooms/start':
      hostOnly(room, user)
      return startMatch(c)
    default:
      throw Error('unknown operation')
  }
  return ok
}
