import { routing } from './voice.js'
import { admit } from './operations.js'
import { ensure, uid, hash, subject } from './security.js'
import { release } from './catalog.js'
import { closeRoom, checkPreviousRoom, IDLE_MS, recordActivity, requireLive } from './rooms.js'

function validateState(data) {
  const s = JSON.stringify(data)
  ensure(s && Buffer.byteLength(s) <= 512 * 1024, 'STATE_LIMIT', '局面数据过大', 413)
  return s
}

// Views are stored in the same transaction as state. A suspended release stays readable.
function projections(db, compute, game, m, seats) {
  if (m.views !== null) return JSON.parse(m.views)
  const { views } = compute(game, { op: 'project', state: JSON.parse(m.state), seats })
  db.run('UPDATE matches SET views=? WHERE id=?', JSON.stringify(views), m.id)
  return views
}

function canonical(data) {
  if (Array.isArray(data)) return data.map(canonical)
  if (data && typeof data === 'object')
    return Object.fromEntries(
      Object.keys(data)
        .sort()
        .map((k) => [k, canonical(data[k])]),
    )
  return data
}

export function startMatch({ db, room, now, compute, notify }) {
  ensure(room.game, 'NO_GAME', '请先选择游戏')
  const version = db.one('SELECT version FROM releases WHERE game=? AND active=1', room.game)?.version
  const game = release(db, room.game, version ?? room.version, true)
  const players = db.all(
    'SELECT uid,seat FROM members WHERE room=? AND seat IS NOT NULL ORDER BY seat',
    room.id,
  )
  const bots = db.all('SELECT seat FROM room_bots WHERE room=? ORDER BY seat', room.id).map((p) => p.seat)
  ensure(!bots.length || game.bot, 'NO_BOTS', '当前游戏版本不支持机器人')
  const seats = [...players.map((p) => p.seat), ...bots].sort((a, b) => a - b)
  ensure(
    seats.length >= game.minPlayers &&
      seats.length <= game.maxPlayers &&
      new Set(seats).size === seats.length,
    'PLAYER_COUNT',
    '请检查入座人数',
  )
  if (game.version !== room.version) {
    ensure(seats.every(seat => seat <= game.maxPlayers), 'BAD_SEAT', '新版本需要重新选座')
    // Only touch the room when its next match actually starts. Trigger 007
    // clears room_bots on version writes, so restore compatible seats atomically.
    db.run('UPDATE rooms SET version=? WHERE id=?', game.version, room.id)
    for (const seat of bots) db.run('INSERT INTO room_bots(room,seat) VALUES(?,?)', room.id, seat)
  }
  const id = uid()
  const hostSeat = players.find((p) => p.uid === room.host)?.seat ?? null
  const { state, views, voice } = compute(game, { op: 'setup', seats, hostSeat, ...(game.bot ? { bots } : {}) })
  db.run(
    'INSERT INTO matches(id,room,game,version,state,views,created) VALUES(?,?,?,?,?,?,?)',
    id,
    room.id,
    game.id,
    game.version,
    validateState(state),
    JSON.stringify(views),
    now,
  )
  if (game.voice) db.run('INSERT INTO room_voice VALUES(?,?,?)', room.id, id, routing(seats, voice))
  for (const p of players) {
    db.run('INSERT INTO participants(match,uid,seat) VALUES(?,?,?)', id, p.uid, p.seat)
    notify?.playing?.(p.uid)
  }
  for (const seat of bots) db.run('INSERT INTO match_bots(match,seat) VALUES(?,?)', id, seat)
  if (bots.length) wakeBots(db, id, now)
  return { matchId: id }
}
export function finish(db, m, reason, now, notify) {
  ensure(
    db.run('UPDATE matches SET ended=?,reason=? WHERE id=? AND ended IS NULL', now, reason, m.id).changes,
    'ENDED',
    '对局已经结束',
  )
  db.run('UPDATE rooms SET updated=max(updated+1,?),presence_due=0 WHERE id=?', now, m.room)
  if (!notify) return
  for (const { uid } of db.all('SELECT uid FROM participants WHERE match=?', m.id)) {
    notify.user(uid)
    notify.playing?.(uid)
  }
  const next = db.one('SELECT uid FROM members WHERE room=? ORDER BY joined,uid LIMIT 1', m.room)
  if (!next) closeRoom(db, m.room, now, notify)
  else db.run('UPDATE rooms SET host=? WHERE id=? AND NOT EXISTS (SELECT 1 FROM members WHERE room=? AND uid=rooms.host)',
    next.uid, m.room, m.room)
}

export function botProfile(seat) {
  return { seat, name: '机器人 ' + seat, avatar: (seat + 3) % 8 }
}

// Re-read on every transaction replay, including after a transfer with no
// change to the game window. Only seat numbers enter the isolated worker.
function seating(db, id, host) {
  const rows = db.all('SELECT seat,uid FROM roster WHERE match=? ORDER BY seat', id)
  return { seats: rows.map((p) => p.seat), hostSeat: rows.find((p) => p.uid === host)?.seat ?? null }
}

// Every public change invalidates pending decisions. Private changes only wake their author.
function wakeBots(db, match, now, seat = null) {
  db.run(
    'UPDATE match_bots SET ticket=hex(randomblob(16)),due=?,failures=0 WHERE match=? AND (? IS NULL OR seat=?)',
    now + 450,
    match,
    seat,
    seat,
  )
}

function applyAction({ db, compute, notify, now }, game, m, { seats, hostSeat }, actor, action) {
  const before = projections(db, compute, game, m, seats)
  const step = compute(game, {
    op: 'act',
    state: JSON.parse(m.state),
    seats,
    seat: actor,
    hostSeat,
    action,
  })
  return commit({ db, notify, now }, game, m, seats, step, actor, before)
}

// The server owns the clock. Every replay of the runtime transaction
// rechecks the release, active match, seat grants and pending receipts.
export function applyFrame(c, match, commands) {
  const { db, compute, now } = c
  const m = db.one(
    'SELECT m.id,m.room,m.game,m.version,m.window,m.state,r.last_activity,r.host FROM matches m JOIN match_clocks f ON m.id=f.match JOIN rooms r ON r.id=m.room WHERE m.id=? AND m.ended IS NULL AND r.closed IS NULL',
    match,
  )
  ensure(m, 'ENDED', '对局已经结束')
  // Simulation time is fixed across replays. Admission must use the actual commit clock.
  const checkedAt = Date.now()
  requireLive(m, checkedAt)
  admit(db, m.game, { continuing: true, now: checkedAt })
  const game = release(db, m.game, m.version)
  ensure(game.realtime === 1, 'INVALID', '当前版本未启用实时模式')
  const { seats, hostSeat } = seating(db, m.id, m.host)
  const inputs = commands.map(({ seat, action, received }) => ({ seat, action, received }))
  // Keep SQLite's validated JSON intact across transaction retries. Only the
  // isolated worker needs the decoded world, never the admission / fanout path.
  const step = compute(game, { op: 'frame', seats, hostSeat, state: null, inputs, now }, m.id, m.state)
  const { ack } = commit(c, game, m, seats, step)
  if (commands.length) recordActivity(db, m.room, checkedAt)
  for (const cmd of commands) {
    cmd.ack = { commandId: cmd.commandId, ...ack }
    db.run(
      'INSERT INTO receipts VALUES(?,?,?,?,?)',
      m.id,
      cmd.user,
      cmd.commandId,
      cmd.fingerprint,
      JSON.stringify(cmd.ack),
    )
  }
}

function commit({ db, notify, now }, game, m, seats, { state, views, out, voice }, actor, before) {
  const frame = actor === undefined
  if (out.running) {
    ensure(game.realtime === 1 && !out.private && !out.scores && !frame, 'BAD_RESULTS', '无效时钟切换', 502)
    ensure(
      db.one('SELECT count(*) n FROM match_clocks').n < 12,
      'RULE_BUSY',
      '实时对局容量已满，请稍后再试',
      429,
    )
    db.run('INSERT INTO match_clocks VALUES(?)', m.id)
    db.run('UPDATE match_bots SET ticket=NULL,due=NULL WHERE match=?', m.id)
  }
  const serialized = validateState(state)
  if (out.private) {
    for (const [index, seat] of [null, ...seats].entries()) {
      if (seat !== actor)
        ensure(
          JSON.stringify(canonical(before[index])) === JSON.stringify(canonical(views[index])),
          'PRIVATE_LEAK',
          '私密操作改变了他人视图',
          500,
        )
    }
  }
  if (game.voice) {
    const policy = routing(seats, voice)
    const prior = db.one('SELECT policy FROM room_voice WHERE match=?', m.id)
    if (prior?.policy !== policy) {
      ensure(!out.private, 'PRIVATE_LEAK', '私密动作不能改变语音路由', 500)
      db.run('UPDATE room_voice SET policy=? WHERE match=?', policy, m.id)
      notify.voice?.(m.id)
    }
  }
  const next = m.window + (out.private ? 0 : 1)
  const ack = { window: next, finished: !!out.scores }
  db.run(
    'UPDATE matches SET state=?,views=?,window=? WHERE id=?',
    serialized,
    JSON.stringify(views),
    next,
    m.id,
  )
  if (out.scores) {
    const list = db.all('SELECT uid,seat FROM roster WHERE match=? ORDER BY seat', m.id)
    ensure(
      !out.private &&
        Array.isArray(out.scores) &&
        out.scores.length === list.length &&
        out.scores.every(Number.isSafeInteger),
      'BAD_RESULTS',
      '结算格式错误',
      500,
    )
    list.forEach((row, i) =>
      row.uid
        ? db.run('UPDATE participants SET score=? WHERE match=? AND uid=?', out.scores[i], m.id, row.uid)
        : db.run('UPDATE match_bots SET score=? WHERE match=? AND seat=?', out.scores[i], m.id, row.seat),
    )
    finish(db, m, 'finished', now, notify)
    if (game.voice) notify.voice?.(m.id)
  }
  if (!frame && !out.running && !ack.finished && game.bot) wakeBots(db, m.id, now, out.private ? actor : null)
  if (!out.private && (!frame || ack.finished)) notify.room(m.room)
  return { ack, private: out.private }
}

// Called only by the server scheduler, never through a client-supplied identity.
// createRuntime re-enters here after each isolated computation, including before commit.
export function playBot(c, { match, seat, ticket }) {
  const { db, now, compute } = c
  const m = db.one(
    'SELECT m.*,r.last_activity,r.host FROM matches m JOIN match_bots b ON b.match=m.id JOIN rooms r ON r.id=m.room WHERE m.id=? AND b.seat=? AND b.ticket=? AND m.ended IS NULL AND r.closed IS NULL',
    match,
    seat,
    ticket,
  )
  if (!m) return
  requireLive(m, now)
  admit(db, m.game, { continuing: true, now })
  const game = release(db, m.game, m.version)
  ensure(game.bot === 1, 'NO_BOTS', '当前版本不支持机器人')
  const context = seating(db, match, m.host)
  const { seats } = context
  const view = projections(db, compute, game, m, seats)[seats.indexOf(seat) + 1]
  const { action } = compute(game, { op: 'bot', seats, seat, view })
  if (action === null) {
    db.run('UPDATE match_bots SET due=NULL,ticket=NULL,failures=0 WHERE match=? AND seat=?', match, seat)
    return
  }
  applyAction(c, game, m, context, seat, action)
}

export function matchCall({ db, op, b, user, key, now, room, notify, compute, projection }) {
  // A single synchronous clock broadcast can reuse the committed row and
  // decoded projections. Session, membership, seat and controller stay per recipient.
  const cache =
    op === 'matches/view' && (!projection?.match || projection.match.id === b.matchId)
      ? (projection ?? {})
      : {}
  // Do not load private world state for movement admission or fanout. An
  // uncached legacy view still needs state to rebuild its projections.
  const query =
    op === 'matches/input'
      ? 'SELECT id,room,game,version,ended,termination FROM matches WHERE id=?'
      : op === 'matches/view'
        ? 'SELECT id,room,game,version,window,ended,reason,termination,views,CASE WHEN views IS NULL THEN state END AS state FROM matches WHERE id=?'
        : 'SELECT * FROM matches WHERE id=?'
  const m = (cache.match ??= db.one(query, b.matchId))
  if (!room && m) checkPreviousRoom(db, user, m.room)
  ensure(m && room?.id === m.room, 'NO_MATCH', '当前房间没有该对局', 404)
  const game = (cache.game ??= release(db, m.game, m.version))
  const p = db.one('SELECT * FROM participants WHERE uid=? AND match=?', user, m.id)
  if (op !== 'matches/receipt') {
    ensure(!m.termination, 'MATCH_RELEASED', '旧对局已因维护结束，请返回好友房', 410)
    admit(db, m.game, { continuing: !!p && !m.ended, now })
  }
  const controls = !!(p && p.session === key && p.controller && b.controller === p.controller)
  if (op === 'matches/view') {
    // Spectators joining mid-match never inherit a former player's seat.
    const asActor = (a) => ({
      ...(a.bot ? { bot: true } : {}),
      id: subject(game.id, a.id),
      name: a.name,
      avatar: a.avatar,
      seat: a.seat ?? null,
    })
    const me = asActor({ ...db.one('SELECT id,name,avatar FROM users WHERE id=?', user), seat: p?.seat })
    const rows = (cache.rows ??= db
      .all(
        'SELECT users.id,name,avatar,seat,score FROM roster LEFT JOIN users ON users.id=uid WHERE match=? ORDER BY seat',
        m.id,
      )
      .map((a) => (a.id ? a : { ...a, ...botProfile(a.seat), id: 'bot:' + m.id + ':' + a.seat, bot: true })))
    return {
      matchId: m.id,
      roomId: m.room,
      gameId: m.game,
      version: m.version,
      game,
      window: m.window,
      me,
      players: (cache.players ??= rows.map(asActor)),
      hostSeat: rows.find((a) => !a.bot && a.id === room.host)?.seat ?? null,
      status: m.reason ?? 'active',
      canAct: controls && !m.ended,
      data: (cache.views ??= projections(
        db,
        compute,
        game,
        m,
        rows.map((a) => a.seat),
      ))[1 + rows.findIndex((a) => a.seat === me.seat)],
      results: m.ended ? rows.map(({ seat, score }) => ({ seat, score })) : [],
    }
  }
  if (op === 'matches/abort') {
    ensure(room.host === user, 'HOST_ONLY', '仅房主可中止对局', 403)
    finish(db, m, 'aborted', now, notify)
    if (game.voice) notify.voice?.(m.id)
    recordActivity(db, m.room, now)
    notify.room(m.room)
    return { ok: true }
  }
  if (op === 'matches/claim') {
    ensure(!m.ended, 'ENDED', '对局已结束')
    // Automatic entry must never displace another tab, even in the same session.
    if (b.ifFree && (!p || p.controller)) return { controller: null }
    const controller = p ? uid() : null
    if (p) {
      if (!b.ifFree) recordActivity(db, m.room, now)
      db.run(
        'UPDATE participants SET controller=?,session=? WHERE match=? AND uid=?',
        controller,
        key,
        m.id,
        user,
      )
    }
    notify.user(user)
    if (game.voice) notify.voice?.(m.id)
    return { controller }
  }
  ensure(p, 'SPECTATOR', '观众没有此权限', 403)
  if (op === 'matches/receipt' || op === 'matches/act' || op === 'matches/input') {
    const prior = db.one(
      'SELECT * FROM receipts WHERE match=? AND uid=? AND command=?',
      m.id,
      user,
      b.commandId,
    )
    if (op === 'matches/receipt') {
      ensure(prior, 'NO_RECEIPT', '未找到此操作', 404)
      return JSON.parse(prior.ack)
    }
    ensure(controls, 'CONTROL_LOST', '此席位已由其他页面接管', 403)
    const live = op === 'matches/input'
    const fingerprint = hash(JSON.stringify([live ? 'input' : b.window, canonical(b.action)]))
    if (prior) {
      ensure(prior.fingerprint === fingerprint, 'ID_REUSED', '同一命令编号对应不同内容')
      return JSON.parse(prior.ack)
    }
    ensure(!m.ended, 'ENDED', '对局已结束')
    const clock = db.one('SELECT 1 FROM match_clocks WHERE match=?', m.id)
    if (live) {
      ensure(clock && game.realtime === 1, 'NO_CLOCK', '对局未启动实时模式')
      return { user, seat: p.seat, commandId: b.commandId, fingerprint, action: b.action }
    }
    ensure(!clock, 'CLOCK_ACTIVE', '对局已启用实时输入')
    ensure(m.window === b.window, 'STALE_WINDOW', '局面已更新，请重新选择')
    const step = applyAction({ db, compute, notify, now }, game, m, seating(db, m.id, room.host), p.seat, b.action)
    recordActivity(db, m.room, now)
    const ack = { commandId: b.commandId, ...step.ack }
    db.run(
      'INSERT INTO receipts VALUES(?,?,?,?,?)',
      m.id,
      user,
      b.commandId,
      fingerprint,
      JSON.stringify(ack),
    )
    if (step.private) notify.user(user)
    return ack
  }
  if (op === 'saves/list')
    return {
      slots: db.all(
        'SELECT slot,revision,updated FROM saves WHERE uid=? AND game=? ORDER BY updated DESC',
        user,
        m.game,
      ),
    }
  const saved = db.one(
    'SELECT revision,data,updated FROM saves WHERE uid=? AND game=? AND slot=?',
    user,
    m.game,
    b.slot,
  )
  if (op === 'saves/read')
    return {
      revision: saved?.revision ?? 0,
      data: saved ? JSON.parse(saved.data) : null,
      updated: saved?.updated ?? null,
    }
  ensure(controls && !m.ended, 'CONTROL_LOST', '仅对局当前控制者可存档', 403)
  ensure((saved?.revision ?? 0) === b.revision, 'SAVE_CHANGED', '存档已更改，请重新读取')
  if (op === 'saves/delete') {
    db.run('DELETE FROM saves WHERE uid=? AND game=? AND slot=?', user, m.game, b.slot)
    if (saved) recordActivity(db, m.room, now)
    return { ok: true }
  }
  const json = JSON.stringify(b.data)
  ensure(json && Buffer.byteLength(json) <= 16384, 'SAVE_LIMIT', '存档最多 16 KiB', 413)
  if (saved?.data !== json) recordActivity(db, m.room, now)
  if (!saved)
    ensure(
      db.one('SELECT count(*) n FROM saves WHERE uid=? AND game=?', user, m.game).n < 16,
      'SAVE_LIMIT',
      '每款游戏最多 16 个存档',
      413,
    )
  const { revision } = db.one(
    'INSERT INTO save_counters VALUES(?,?,1) ON CONFLICT(uid,game) DO UPDATE SET revision=revision+1 RETURNING revision',
    user,
    m.game,
  )
  db.run(
    'INSERT INTO saves VALUES(?,?,?,?,?,?) ON CONFLICT(uid,game,slot) DO UPDATE SET revision=excluded.revision,data=excluded.data,updated=excluded.updated',
    user,
    m.game,
    b.slot,
    revision,
    json,
    now,
  )
  return { revision, data: b.data, updated: now }
}

// A persisted ticket is consumed once. Never hold SQLite locks during a worker call.
// Bound both process fan-out and polling. A broken strategy backs off independently.
export function scheduleBots(db, transact, batch, logger) {
  const busy = new Map()
  // A game has four rule slots. Keep at least two available for interactive requests.
  const perGame = new Map()
  const run = async (job) => {
    let notify
    try {
      await transact((compute) => {
        notify = batch()
        playBot({ db, compute, notify, now: Date.now() }, job)
      })
      notify.flush()
    } catch (e) {
      if (e.code === 'ROOM_EXPIRED') return
      const delay = Math.min(30000, 500 * 2 ** Math.min(6, job.failures))
      const result = db.run(
        'UPDATE match_bots SET failures=failures+1,due=? WHERE match=? AND seat=? AND ticket=?',
        Date.now() + delay,
        job.match,
        job.seat,
        job.ticket,
      )
      if (result.changes && !job.failures) {
        if (logger) {
          logger.warn('bot', 'bot_paused', {
            scope: 'game',
            gameId: job.game,
            version: job.version,
            matchId: job.match,
            op: 'bot',
            code: e.code ?? 'RULE_UNAVAILABLE',
            msg: '机器人执行失败，进入退避重试',
            meta: { seat: job.seat },
          })
        } else console.warn('bot paused', job.game, e.code ?? 'RULE_UNAVAILABLE')
      }
    }
  }
  const tick = () => {
    if (busy.size >= 8) return
    const due = db.all(
      'SELECT b.match,b.seat,b.ticket,b.failures,m.game,m.version FROM match_bots b JOIN matches m ON b.match=m.id JOIN rooms r ON r.id=m.room WHERE b.due<=? AND r.last_activity>? ORDER BY b.due LIMIT 128',
      Date.now(),
      Date.now() - IDLE_MS,
    )
    for (const job of due) {
      const active = perGame.get(job.game) ?? 0
      if (busy.has(job.match) || active >= 2) continue
      perGame.set(job.game, active + 1)
      busy.set(
        job.match,
        run(job)
          .catch((err) => {
            if (logger) {
              logger.warn('bot', 'bot_retry_error', {
                scope: 'game',
                gameId: job.game,
                version: job.version,
                matchId: job.match,
                code: err?.code ?? 'BOT_RETRY',
                msg: '机器人重试状态写回失败',
              })
            } else console.warn('bot retry could not be saved', job.game)
          })
          .finally(() => {
            busy.delete(job.match)
            const left = perGame.get(job.game) - 1
            if (left) perGame.set(job.game, left)
            else perGame.delete(job.game)
          }),
      )
      if (busy.size >= 8) break
    }
  }
  const timer = setInterval(tick, 60).unref()
  return async () => {
    clearInterval(timer)
    await Promise.allSettled(busy.values())
  }
}
