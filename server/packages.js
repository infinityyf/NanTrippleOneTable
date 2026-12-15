import { createPublicKey, verify } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { z } from 'zod'
import { manifest, gameId, files } from './schema.js'
import { ensure } from './security.js'
import { install } from './catalog.js'
import { coverPolicy, inspectCover } from '../sdk/cover.mjs'
import { join } from 'node:path'
import { logical, maxBytes, maxCount, validatePack, resourceView, verifyPack } from '../sdk/resource-pack.mjs'
export const resources = z.strictObject({
  format: z.literal(1),
  entries: z
    .array(
      z.strictObject({
        path: z.string().max(144).regex(logical),
        bytes: z.int().positive().max(maxBytes),
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
      }),
    )
    .min(1)
    .max(maxCount),
})
const schema = z.record(z.string(), z.unknown())
const count = z.int().min(1).max(12)
export const packet = z
  .strictObject({
    format: z.literal(1),
    manifest: manifest.omit({ entry: true }),
    files,
    resources: resources.optional(),
    compatibility: z
      .strictObject({
        saveSchema: z.int().positive(),
        reads: z.array(z.int().positive()).min(1).max(32),
        notes: z.string().max(500).optional(),
      })
      .optional(),
    worker: z.string().min(1).max(1048576),
    contract: z.strictObject({
      min: count,
      max: count,
      bot: z.literal(1).optional(),
      voice: z.literal(1).optional(),
      realtime: z.literal(1).optional(),
      action: schema,
      view: schema,
    }),
  })
  .refine(
    (x) =>
      x.contract.min <= x.contract.max &&
      (!x.compatibility || x.compatibility.reads.includes(x.compatibility.saveSchema)),
  )
export function bind(db, id, key) {
  gameId.parse(id)
  const publicKey = createPublicKey(key)
  ensure(publicKey.asymmetricKeyType === 'ed25519', 'BAD_KEY', '需要 Ed25519 公钥')
  ensure(
    !db.one('SELECT 1 FROM game_owners WHERE game=?', id) &&
      !db.one("SELECT 1 FROM deployment_events WHERE game=? AND kind='web-review'", id),
    'NOT_OWNER',
    '此 ID 已归属网页工程',
  )
  const pem = publicKey.export({ type: 'spki', format: 'pem' })
  ensure(
    !db.one('SELECT 1 FROM publisher_keys WHERE game=? OR public_key=?', id, pem),
    'KEY_BOUND',
    '游戏或公钥已绑定',
  )
  db.run('INSERT INTO publisher_keys VALUES(?,?)', id, pem)
}
export function loadPacket(path) {
  ensure(statSync(path).size <= 2 * 1024 * 1024, 'PACKAGE_LIMIT', '发布包不能超过 2 MiB')
  return readFileSync(path)
}
// The operator chooses the target independently of the untrusted package.
export function installSigned(db, id, bytes, signature, source, automatic = false) {
  ensure(!db.db.isTransaction, 'LONG_TRANSACTION', '资源校验必须在事务外执行')
  const lookup = automatic
    ? 'SELECT public_key FROM automatic_keys WHERE game=?'
    : 'SELECT public_key FROM publisher_keys WHERE game=?'
  const trust = db.one(lookup, gameId.parse(id))
  ensure(
    trust &&
      bytes.length <= 2 * 1024 * 1024 &&
      verify(null, bytes, trust.public_key, Buffer.from(signature, 'base64')),
    'BAD_SIGNATURE',
    '签名与目标工程不匹配',
    403,
  )
  const data = packet.parse(JSON.parse(bytes))
  ensure(data.manifest.id === id, 'WRONG_PROJECT', '目标游戏不匹配', 403)
  if (data.resources) {
    ensure(source && db.resourceRoot, 'RESOURCES_REQUIRED', '缺少资源目录或独立持久存储')
    validatePack(data.resources)
    const media = resourceView(id, data.resources)
    media.html(data.files['index.html'])
    media.expand(data.files['game.css'] ?? '')
    const cover = data.resources.entries.find((e) => e.path === coverPolicy.path)
    if (cover) ensure(cover.bytes <= coverPolicy.maxBytes, 'INVALID_COVER', '封面超过 512 KiB')
    const root = join(db.resourceRoot, id)
    verifyPack(data.resources, source, root)
    if (cover) {
      try {
        inspectCover(readFileSync(join(root, cover.sha256 + '.webp')))
      } catch (err) {
        ensure(false, 'INVALID_COVER', err.message)
      }
    }
  }
  return db.transaction(() => {
    ensure(db.one(lookup, id)?.public_key === trust.public_key, 'KEY_CHANGED', '发布身份已变更')
    install(db, data)
    return data.manifest.version
  })
}
