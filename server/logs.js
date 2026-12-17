import { createPublicKey, verify } from 'node:crypto'
import { ensure, hash } from './security.js'
import { gameId } from './schema.js'
import { GAME_CATEGORIES } from './logger.js'

export function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']'
  if (value && typeof value === 'object') {
    const keys = Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}'
  }
  return JSON.stringify(value)
}

export function logSignMessage(origin, { role, gameId: id = null, issuedAt, nonce, query = {} }) {
  return JSON.stringify(['nan-log-v1', origin, role, id ?? null, issuedAt, nonce, hash(canonicalJson(query))])
}

export function parseEd25519PublicKey(pem) {
  let key
  try {
    key = createPublicKey(pem)
  } catch {
    ensure(false, 'BAD_KEY', '请提供有效的 Ed25519 公钥 PEM', 400)
  }
  ensure(key.asymmetricKeyType === 'ed25519', 'BAD_KEY', '仅支持 Ed25519 公钥', 400)
  return key.export({ format: 'pem', type: 'spki' })
}

export function bindLogKey(db, id, pem, now = Date.now()) {
  const validId = gameId.parse(id)
  const spki = parseEd25519PublicKey(pem)
  db.run('INSERT OR REPLACE INTO log_keys(game,public_key,created) VALUES(?,?,?)', validId, spki, now)
  return { game: validId, created: now }
}

export function revokeLogKey(db, id) {
  const validId = gameId.parse(id)
  const changes = db.run('DELETE FROM log_keys WHERE game=?', validId).changes
  return { game: validId, removed: changes > 0 }
}

export function listLogKeys(db) {
  return db.all('SELECT game,created FROM log_keys ORDER BY game')
}

export function setLogOverride(db, id, level, minutes = 60, now = Date.now()) {
  const validId = gameId.parse(id)
  ensure(['info', 'warn'].includes(level), 'INVALID', '日志级别仅支持 info 或 warn', 400)
  ensure(Number.isSafeInteger(minutes) && minutes >= 1 && minutes <= 1440, 'INVALID', '时长范围 1 至 1440 分钟', 400)
  const expires = now + minutes * 60000
  db.run('INSERT OR REPLACE INTO log_overrides(game,level,expires,updated) VALUES(?,?,?,?)', validId, level, expires, now)
  return { game: validId, level, expires }
}

export function clearLogOverride(db, id) {
  const validId = gameId.parse(id)
  const changes = db.run('DELETE FROM log_overrides WHERE game=?', validId).changes
  return { game: validId, cleared: changes > 0 }
}

export function activeInfoGames(db, now = Date.now()) {
  return db
    .all("SELECT game FROM log_overrides WHERE level='info' AND expires>? ORDER BY game", now)
    .map((r) => r.game)
}

export function isInfoAllowed(db, id, siteClientLevel = 'warn', now = Date.now()) {
  if (siteClientLevel === 'info') return true
  if (!id) return false
  return !!db.one("SELECT 1 FROM log_overrides WHERE game=? AND level='info' AND expires>?", id, now)
}

function pruneNonces(seen, now) {
  for (const [key, until] of seen) if (until <= now) seen.delete(key)
  while (seen.size > 4096) seen.delete(seen.keys().next().value)
}

export function querySignedLogs(
  db,
  logger,
  origin,
  input,
  now = Date.now(),
  { opsKey = null, gamePull = false, seenNonces = new Map(), onAuthenticated } = {},
) {
  const { role, gameId: id, issuedAt, nonce, signature, query = {} } = input
  if (role === 'ops') {
    ensure(opsKey, 'LOGS_DISABLED', '本站未配置运维日志密钥', 503)
  } else {
    ensure(gamePull, 'LOGS_DISABLED', '本站未开启游戏日志拉取', 503)
    ensure(id, 'INVALID', '游戏日志查询须指定 gameId', 400)
  }

  ensure(Math.abs(now - issuedAt) <= 120000, 'BAD_SIGNATURE', '请检查签名、目标大厅及系统时间', 403)

  const candidates = []
  if (role === 'ops') {
    candidates.push(opsKey)
  } else {
    const dedicated = db.one('SELECT public_key FROM log_keys WHERE game=?', id)?.public_key
    const publisher = db.one('SELECT public_key FROM publisher_keys WHERE game=?', id)?.public_key
    if (dedicated) candidates.push(dedicated)
    if (publisher && publisher !== dedicated) candidates.push(publisher)
  }

  const message = Buffer.from(logSignMessage(origin, { role, gameId: id, issuedAt, nonce, query }))
  const sigBytes = Buffer.from(signature, 'base64')
  const verified = candidates.some((key) => {
    try {
      return verify(null, message, key, sigBytes)
    } catch {
      return false
    }
  })
  ensure(verified, 'BAD_SIGNATURE', '请检查日志签名、目标大厅及系统时间', 403)
  onAuthenticated?.()

  pruneNonces(seenNonces, now)
  const nonceKey = role + ':' + (id ?? '') + ':' + nonce
  ensure(!seenNonces.has(nonceKey), 'REPLAY', '重复的日志查询请求', 409)
  seenNonces.set(nonceKey, now + 240000)

  const queryOptions =
    role === 'ops'
      ? { ...query, ...(id ? { gameId: id } : {}) }
      : {
          ...query,
          gameId: id,
          allowedCategories: GAME_CATEGORIES,
          requireGameScope: true,
          stripOpsFields: true,
        }

  const result = logger.query(queryOptions)
  return { ...result, serverTime: now }
}

const INVITE_FRAGMENT = /#invite\/[A-Za-z0-9_-]+/g
function redactInviteTokens(text) {
  return typeof text === 'string' ? text.replace(INVITE_FRAGMENT, '#invite/[REDACTED]') : text
}
function safeRoute(route) {
  if (typeof route !== 'string') return undefined
  const stripped = route.split(/[?#]/)[0].trim().slice(0, 120)
  return stripped || undefined
}

export function ingestClientLog(
  db,
  logger,
  user,
  input,
  now = Date.now(),
  { clientLevel = 'warn', reqId } = {},
) {
  let game = null
  let version = null
  let roomId = null
  let matchId = null

  if (input.source === 'game') {
    ensure(input.matchId, 'INVALID', '游戏日志须附带对局编号', 400)
    const match = db.one(
      `SELECT m.id,m.game,m.version,m.room FROM matches m
       WHERE m.id=? AND (
         EXISTS(SELECT 1 FROM participants p WHERE p.match=m.id AND p.uid=?)
         OR EXISTS(SELECT 1 FROM members b WHERE b.room=m.room AND b.uid=?)
       )`,
      input.matchId,
      user,
      user,
    )
    ensure(match, 'FORBIDDEN', '无权上报此对局日志', 403)
    matchId = match.id
    game = match.game
    version = match.version
    roomId = match.room
  } else if (input.matchId) {
    const match = db.one(
      `SELECT m.id,m.game,m.version,m.room FROM matches m
       WHERE m.id=? AND (
         EXISTS(SELECT 1 FROM participants p WHERE p.match=m.id AND p.uid=?)
         OR EXISTS(SELECT 1 FROM members b WHERE b.room=m.room AND b.uid=?)
       )`,
      input.matchId,
      user,
      user,
    )
    if (match) {
      matchId = match.id
      game = match.game
      version = match.version
      roomId = match.room
    }
  }

  const allowInfo = isInfoAllowed(db, game, clientLevel, now)
  const route = safeRoute(input.route)
  let accepted = 0
  let dropped = 0
  for (const item of input.entries) {
    if (item.level === 'info' && !allowInfo) {
      dropped++
      continue
    }
    accepted++
    logger.write(item.level, 'client', 'client_' + item.kind, {
      scope: input.source === 'game' ? 'game' : 'ops',
      gameId: game ?? undefined,
      version: version ?? undefined,
      matchId: matchId ?? undefined,
      roomId: roomId ?? undefined,
      userId: user,
      reqId,
      code: item.code,
      msg: redactInviteTokens(item.message),
      meta: {
        clientSource: input.source,
        ...(route ? { route } : {}),
        ...(item.event ? { clientEvent: item.event } : {}),
        ...(item.stack ? { stack: redactInviteTokens(item.stack) } : {}),
        ...(item.detail ? { detail: item.detail } : {}),
      },
    })
  }
  return { ok: true, accepted, dropped }
}
