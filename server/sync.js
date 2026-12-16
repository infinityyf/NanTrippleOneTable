import { writeFileSync } from 'node:fs'
import { verify } from 'node:crypto'
import { ensure } from './security.js'

export function publisherRequest(
  db,
  origin,
  { gameId, action, issuedAt, signature },
  now = Date.now(),
  automaticKey = null,
  logger = null,
) {
  const auto = action === 'notify'
  const key = auto
    ? { public_key: automaticKey }
    : db.one('SELECT public_key FROM publisher_keys WHERE game=?', gameId)
  const requests = auto ? 'automatic_requests' : 'delivery_requests'
  const message = JSON.stringify(['nan-sync-v1', origin, gameId, action, issuedAt])
  const verified =
    key?.public_key &&
    Math.abs(now - issuedAt) <= 120000 &&
    verify(null, Buffer.from(message), key.public_key, Buffer.from(signature, 'base64'))
  if (!verified) {
    logger?.warn('delivery', 'sync_bad_signature', {
      scope: 'game',
      gameId,
      op: action,
      code: 'BAD_SIGNATURE',
      status: 403,
      msg: '同步请求验签失败',
    })
  }
  ensure(verified, 'BAD_SIGNATURE', '请检查游戏签名、目标大厅及系统时间', 403)
  const result = db.transaction(() => {
    if (action === 'check' || auto) {
      const prior = db.one('SELECT * FROM ' + requests + ' WHERE game=?', gameId)
      ensure(!prior || issuedAt > prior.issued, 'REPLAY', '已处理此请求')
      ensure(
        !prior || auto || now - prior.requested >= 60000,
        'RATE_LIMIT',
        '每个游戏每分钟最多请求一次',
        429,
      )
      db.run('INSERT OR REPLACE INTO ' + requests + ' VALUES(?,?,?,1)', gameId, issuedAt, now)
    }
    const job = db.one('SELECT target,state,updated,detail FROM delivery_jobs WHERE game=?', gameId)
    const pending = !!db.one(
      'SELECT 1 FROM delivery_requests WHERE game=? AND pending=1 UNION ALL SELECT 1 FROM automatic_requests WHERE game=? AND pending=1',
      gameId,
      gameId,
    )
    return {
      gameId,
      pending,
      state: job?.state ?? 'unknown',
      target: job?.target ?? null,
      updated: job?.updated ?? null,
      detail: job?.detail ?? '',
    }
  })
  // A missed wake is harmless: the persistent queue also runs every minute.
  if (action !== 'status' && process.env.NAN_DELIVERY_WAKE) {
    try {
      writeFileSync(process.env.NAN_DELIVERY_WAKE, String(now))
    } catch {
      if (logger) {
        logger.error('delivery', 'delivery_wake_failed', {
          scope: 'ops',
          gameId,
          code: 'WAKE_FAILED',
          msg: '无法写入发布唤醒标记文件',
        })
      } else console.error('delivery wake unavailable')
    }
  }
  return result
}
