import { ensure, uid } from './security.js'
import { gameId } from './schema.js'
import { userInfo } from 'node:os'

export function operation(db, id, now = Date.now()) {
  const row = db.one('SELECT * FROM game_ops WHERE game=?', id)
  ensure(row, 'RELEASE_UNAVAILABLE', '游戏未安装', 404)
  if (row.mode === 'draining' && now >= row.deadline) row.mode = 'maintenance'
  return row
}

export function admit(db, id, { continuing = false, now = Date.now() } = {}) {
  const row = operation(db, id, now)
  if (row.mode === 'draining') ensure(continuing, 'GAME_DRAINING', '即将维护，已暂停新玩家和新对局')
  else {
    ensure(row.mode !== 'maintenance', 'GAME_MAINTENANCE', '游戏维护中，请稍后重新选择', 503)
    ensure(row.mode === 'online', 'GAME_OFFLINE', '游戏已下架', 410)
  }
  return row
}

export function catalogStatus(db, now = Date.now()) {
  const games = db.all(`SELECT o.game id,o.mode,o.revision,o.deadline,o.notice,r.manifest,c.cover
 FROM game_ops o JOIN releases r ON r.game=o.game AND r.active=1 JOIN release_checks c ON r.game=c.game AND r.version=c.version WHERE o.mode<>'offline' ORDER BY r.published,o.game`)
  return {
    games: games.map(({ manifest, ...item }) => ({
      ...item,
      mode: item.mode === 'draining' && now >= item.deadline ? 'maintenance' : item.mode,
      game: JSON.parse(manifest),
    })),
  }
}

export function plan(db, id) {
  const row = db.one('SELECT * FROM game_ops WHERE game=?', gameId.parse(id))
  ensure(row, 'RELEASE_UNAVAILABLE', '游戏未安装', 404)
  const current = db.one('SELECT version FROM releases WHERE game=? AND active=1', id)
  const count = (sql) => db.one(sql, id).n
  return {
    ...row,
    current: current?.version ?? null,
    rooms: count('SELECT count(*) n FROM rooms WHERE closed IS NULL AND game=?'),
    matches: count('SELECT count(*) n FROM matches WHERE ended IS NULL AND game=?'),
    members: count(
      'SELECT count(*) n FROM members m JOIN rooms r ON r.id=m.room WHERE r.closed IS NULL AND r.game=?',
    ),
    saves: count('SELECT count(*) n FROM saves WHERE game=?'),
    releases: db.all(
      `SELECT version,verified,exposed,paused,compatibility,json_extract(manifest,'$.bundleId') bundleId
    FROM releases JOIN engines USING(game,version) JOIN release_checks USING(game,version)
    WHERE game=? ORDER BY published DESC`,
      id,
    ),
  }
}

export function record(db, id, kind, details, request = null) {
  const { revision } = db.one('SELECT revision FROM game_ops WHERE game=?', id)
  db.run(
    'INSERT INTO deployment_events(game,revision,kind,created,actor,request,details) VALUES(?,?,?,?,?,?,?)',
    id,
    revision,
    kind,
    Date.now(),
    userInfo().username,
    request,
    JSON.stringify(details),
  )
}

function checked(db, id, version) {
  const r = db.one(
    `SELECT c.verified,c.exposed,e.paused,c.digest,r.digest actual FROM release_checks c
 JOIN releases r USING(game,version) JOIN engines e USING(game,version) WHERE c.game=? AND c.version=?`,
    id,
    version,
  )
  ensure(r?.verified && !r.paused && r.digest === r.actual, 'NOT_VERIFIED', '须先验证可用的目标版本')
  return r
}

// One durable job per game. A request key is also the retry token for this exact transition.
export function transition(db, id, action, options) {
  return db.transaction(() => change(db, id, action, options))
}

// Recheck bindings, revision and both transitions under one write lock.
// No player can join between the idle check and cutover, even across processes.
export function switchIdle(db, id, { version, revision, request, rollback = false }, committed) {
  return db.transaction(() => {
    ensure(!db.one('SELECT 1 FROM site_maintenance WHERE deadline>0'), 'BUSY', '平台升级中')
    const op = plan(db, id)
    ensure(
      op.revision === revision &&
        (op.mode === 'online' || (op.mode === 'offline' && !op.current && revision === 0)),
      'STALE_DEPLOYMENT',
      '发布状态已变化',
    )
    ensure(!op.rooms && !op.matches, 'ROOMS_PENDING', '等待房间和对局全部空闲')
    if (op.mode === 'online') {
      change(db, id, 'maintain', { version, revision, request: request + '-hold' })
      revision++
    }
    const result = change(db, id, rollback ? 'rollback' : 'promote', { version, revision, request })
    committed?.(result)
    return result
  })
}

function change(
  db,
  id,
  action,
  { version = null, revision, seconds = 0, notice = '', reviewed = false, request = uid(), now = Date.now() },
) {
  ensure(
    Number.isSafeInteger(revision) &&
      revision >= 0 &&
      typeof request === 'string' &&
      /^[\w.-]{1,100}$/.test(request),
    'INVALID',
    '需要发布修订号和有效操作标识',
  )
  const input = { action, version, revision, seconds, notice, reviewed }
  const prior = db.one('SELECT details FROM deployment_events WHERE game=? AND request=?', id, request)
  if (prior) {
    const d = JSON.parse(prior.details)
    ensure(JSON.stringify(input) === JSON.stringify(d.input), 'ID_REUSED', '重复的发布标识')
    return d.result
  }
  const op = db.one('SELECT * FROM game_ops WHERE game=?', id)
  ensure(!['promote', 'rollback'].includes(action) || version, 'INVALID', '需要目标版本号')
  ensure(op && op.revision === revision, 'STALE_DEPLOYMENT', '发布状态已变化，请重新读取 plan')
  const current = db.one('SELECT version FROM releases WHERE game=? AND active=1', id)?.version ?? null
  ensure(action !== 'offline' || version === null, 'INVALID', '下架版本应指定 -')
  if (
    version &&
    action !== 'offline' &&
    version !== current &&
    db.one('SELECT 1 FROM saves WHERE game=?', id)
  ) {
    const rows = db.all(
      'SELECT version,compatibility FROM release_checks WHERE game=? AND (version=? OR exposed IS NOT NULL)',
      id,
      version,
    )
    const target = JSON.parse(rows.find((r) => r.version === version)?.compatibility ?? 'null')
    const compatible =
      target &&
      rows.every((r) => r.compatibility && target.reads.includes(JSON.parse(r.compatibility).saveSchema))
    ensure(compatible || reviewed, 'SAVE_REVIEW', '存档版本需先验证兼容或完成可逆迁移，确认后附 --reviewed')
  }
  if (action === 'maintain') {
    ensure(
      op.mode === 'online' &&
        Number.isSafeInteger(seconds) &&
        seconds >= 0 &&
        seconds <= 86400 &&
        notice.length <= 120,
      'INVALID_TRANSITION',
      '当前不能开始维护，倒计时范围 0 到 86400 秒',
    )
    if (version) checked(db, id, version)
    db.run(
      `UPDATE game_ops SET mode=?,deadline=?,notice=?,revision=revision+1,target=?,job=?,cleaned=0 WHERE game=?`,
      seconds ? 'draining' : 'maintenance',
      now + seconds * 1000,
      notice,
      version,
      request,
      id,
    )
  } else {
    ensure(['promote', 'rollback', 'offline'].includes(action), 'INVALID', '无效发布操作')
    ensure(
      op.mode === 'maintenance' || (op.mode === 'offline' && action !== 'offline'),
      'NEED_MAINTENANCE',
      '请先维护，并等待旧房释放',
    )
    ensure(
      !db.one('SELECT 1 FROM rooms WHERE game=? AND closed IS NULL', id) &&
        !db.one('SELECT 1 FROM matches WHERE game=? AND ended IS NULL', id),
      'ROOMS_PENDING',
      '仍有房间或旧局等待释放',
    )
    if (action !== 'offline') {
      const r = checked(db, id, version)
      if (action === 'rollback') ensure(r.exposed !== null, 'NOT_RELEASED', '只能回退到曾经发布的版本')
      else ensure(!op.target || op.target === version, 'TARGET_CHANGED', '与已批准的目标版本不符')
    }
    db.run('UPDATE releases SET active=0 WHERE game=? AND active=1', id)
    if (action !== 'offline') {
      db.run('UPDATE releases SET active=1 WHERE game=? AND version=?', id, version)
      db.run(
        'UPDATE release_checks SET exposed=coalesce(exposed,?) WHERE game=? AND version=?',
        now,
        id,
        version,
      )
    }
    db.run(
      "UPDATE game_ops SET mode=?,revision=revision+1,notice='',deadline=NULL,job=NULL,target=NULL WHERE game=?",
      action === 'offline' ? 'offline' : 'online',
      id,
    )
  }
  const result = { game: id, request, revision: revision + 1, action, version }
  record(db, id, action, { input, result, previous: current, job: op.job, cleaned: op.cleaned }, request)
  return result
}

// Run in bounded, synchronous batches. Re-evaluate bindings inside the transaction.
export function advance(db, now = Date.now(), size = 32, only = null) {
  const site = db.one('SELECT * FROM site_maintenance')
  if (site && site.expires <= now) siteMaintenance(db, 'expire', site.commit_sha, now)
  const pending = db.all(
    `SELECT game FROM game_ops o WHERE (mode='draining' AND deadline<=?) OR
 (mode='maintenance' AND EXISTS(SELECT 1 FROM rooms WHERE game=o.game AND closed IS NULL))`,
    now,
  )
  for (const { game: id } of pending.filter((p) => !only || p.game === only)) {
    const scheduled = db.one('SELECT * FROM maintenance_plans WHERE game=?', id)
    if (scheduled) {
      try {
        db.transaction(() => finishGamePlan(db, scheduled, now))
      } catch (e) {
        db.transaction(() => cancelGamePlan(db, id, e.code || 'SCHEDULE_FAILED'))
      }
      continue
    }
    db.transaction(() => {
      const op = db.one('SELECT * FROM game_ops WHERE game=?', id)
      if (op.mode === 'draining' && now >= op.deadline) {
        db.run("UPDATE game_ops SET mode='maintenance',revision=revision+1 WHERE game=?", id)
        record(db, id, 'deadline', { job: op.job })
      } else if (op.mode !== 'maintenance') return
      releaseRooms(db, id, now, size)
    })
  }
}
function releaseRooms(db, id, now, size) {
  const op = db.one('SELECT job FROM game_ops WHERE game=?', id)
  const rooms = db.all('SELECT id FROM rooms WHERE closed IS NULL AND game=? ORDER BY id LIMIT ?', id, size)
  for (const { id: room } of rooms) {
    const m = db.one('SELECT id,game FROM matches WHERE room=? AND ended IS NULL', room)
    if (m) {
      ensure(m.game === id, 'BAD_BINDING', '房间游戏与对局不一致')
      db.run(
        "UPDATE matches SET ended=?,reason='aborted',termination='GAME_MAINTENANCE' WHERE id=? AND ended IS NULL",
        now,
        m.id,
      )
      db.run('UPDATE participants SET controller=NULL,session=NULL WHERE match=?', m.id)
    }
    db.run(
      'UPDATE rooms SET game=NULL,version=NULL,presence_due=0,updated=max(updated+1,?) WHERE id=? AND game=?',
      now,
      room,
      id,
    )
    db.run('UPDATE members SET ready=0,seat=NULL WHERE room=?', room)
    db.run('DELETE FROM invites WHERE room=?', room)
    db.run('DELETE FROM requests WHERE room=?', room)
  }
  if (rooms.length) {
    db.run('UPDATE game_ops SET cleaned=cleaned+? WHERE game=?', rooms.length, id)
    record(db, id, 'released', { job: op.job, rooms: rooms.length })
  }
}

// A signed game release can drain only its own rooms, only from the six-hour
// reconciliation pass and only after stage, certificate and health checks.
export function scheduleGame(db, g, now = Date.now()) {
  return db.transaction(() => {
    const p = plan(db, g.id)
    ensure(
      g.policy === 'scheduled' &&
        g.previous === p.current &&
        p.mode === 'online' &&
        p.revision === g.revision &&
        g.expires > now + 12 * 60000 &&
        !db.one('SELECT 1 FROM site_maintenance'),
      'STALE_DEPLOYMENT',
      '不能安排自动维护',
    )
    const request = 'auto-' + g.generation
    const version = g.version
    change(db, g.id, 'maintain', {
      version,
      revision: p.revision,
      seconds: 600,
      now,
      request: request + '-drain',
      notice: '游戏更新，截止时未完成对局将中止，玩家返回好友房。',
    })
    db.run(
      'INSERT INTO maintenance_plans VALUES(?,?,?,?,?,?,?,?)',
      g.id,
      request,
      version,
      p.current,
      p.revision + 1,
      g.expires,
      g.generation,
      g.bundleId,
    )
  })
}
function reopen(db, id, job, reason) {
  const changed = db.run(
    "UPDATE game_ops SET mode='online',revision=revision+1,notice='',deadline=NULL,job=NULL,target=NULL WHERE game=? AND job=? AND mode IN ('draining','maintenance')",
    id,
    job,
  )
  if (changed.changes) record(db, id, 'maintenance-canceled', { job, reason })
}
export function cancelGamePlan(db, id, reason) {
  const target = db.one('SELECT * FROM maintenance_plans WHERE game=?', id)
  if (!target) return
  reopen(db, id, target.request + '-drain', reason)
  db.run('DELETE FROM maintenance_plans WHERE game=?', id)
  db.run(
    "UPDATE delivery_jobs SET state='manual',detail=?,retry=NULL,updated=? WHERE game=?",
    reason,
    Date.now(),
    id,
  )
}
function finishGamePlan(db, p, now) {
  const row = plan(db, p.game)
  ensure(
    row.job === p.request + '-drain' &&
      row.target === p.version &&
      row.revision === p.revision &&
      row.current === p.previous &&
      p.expires > now,
    'STALE_DEPLOYMENT',
    '维护批准已变更或过期',
  )
  checked(db, p.game, p.version)
  ensure(
    db.one(
      "SELECT 1 FROM release_checks c JOIN releases r USING(game,version) WHERE c.game=? AND c.version=? AND json_extract(r.manifest,'$.bundleId')=?",
      p.game,
      p.version,
      p.bundle,
    ),
    'BAD_CANDIDATE',
    '版本不匹配',
  )
  // The caller releases the rooms and promotes within the same transaction.
  ensure(
    row.mode === 'draining' && row.deadline <= now && row.deadline + 120000 >= now,
    'DEADLINE',
    '维护通知期未结束',
  )
  db.run("UPDATE game_ops SET mode='maintenance',revision=revision+1 WHERE game=?", p.game)
  record(db, p.game, 'deadline', { job: row.job })
  releaseRooms(db, p.game, now, -1)
  change(db, p.game, 'promote', { version: p.version, revision: p.revision + 1, request: p.request, now })
  db.run('DELETE FROM maintenance_plans WHERE game=?', p.game)
  db.run(
    "UPDATE delivery_jobs SET state='checking',detail='',retry=?,updated=? WHERE game=?",
    now,
    now,
    p.game,
  )
}

// A site-wide window is never inferred from game approvals or repository
// changes. A separate local operator command pins an exact reviewed build.
export function siteMaintenance(db, action, sha, now = Date.now()) {
  ensure(/^[a-f0-9]{40}$/.test(sha), 'INVALID', '需要平台提交号')
  return db.transaction(() => {
    const row = db.one('SELECT * FROM site_maintenance')
    if (action === 'schedule') {
      ensure(!row && !db.one('SELECT 1 FROM maintenance_plans'), 'BUSY', '已有维护任务')
      db.run('INSERT INTO site_maintenance VALUES(1,?,0,?,?)', sha, now + 7 * 3600000, now)
      return { commit: sha, waitingForPoll: true }
    }
    ensure(row?.commit_sha === sha, 'STALE_DEPLOYMENT', '维护提交不匹配')
    const job = 'site-' + sha + '-' + row.requested
    if (action === 'poll') {
      if (row.deadline || now >= row.expires) return
      ensure(
        !db.one("SELECT 1 FROM game_ops WHERE mode IN ('maintenance','draining')"),
        'BUSY',
        '已有维护任务',
      )
      const deadline = now + 600000
      for (const { game, revision } of db.all("SELECT game,revision FROM game_ops WHERE mode='online'"))
        change(db, game, 'maintain', {
          revision,
          seconds: 600,
          notice: '平台升级，全站对局将在截止时间中止。',
          request: job,
          now,
        })
      db.run('UPDATE site_maintenance SET deadline=?,expires=?', deadline, deadline + 15 * 60000)
      return { deadline }
    }
    ensure(['cancel', 'finish', 'expire'].includes(action), 'INVALID', '未知平台操作')
    ensure(action !== 'expire' || now >= row.expires, 'INVALID', '维护未过期')
    if (action === 'finish')
      ensure(
        row.deadline > 0 &&
          now >= row.deadline &&
          !db.one("SELECT 1 FROM game_ops WHERE job=? AND mode='draining'", job) &&
          !db.one('SELECT 1 FROM matches WHERE ended IS NULL'),
        'BUSY',
        '等待全站维护完成',
      )
    for (const { game } of db.all('SELECT game FROM game_ops WHERE job=?', job)) reopen(db, game, job, action)
    db.run('DELETE FROM site_maintenance')
    return { commit: sha, action }
  })
}
