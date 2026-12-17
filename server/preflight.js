import { routing } from './voice.js'
import { join } from 'node:path'
import { ensure, hash } from './security.js'
import { execute, stream } from './runtime.js'
import { bundlePrefix, fingerprint } from './catalog.js'
import { record } from './operations.js'
import { verifyPack, resourceView } from '../sdk/resource-pack.mjs'

// This runs only in the operator process. Never keep a write lock while accessing storage,
// probing a version host or executing a disposable rule process.
export async function verifyRelease(db, id, version, { gameOrigin, attest = false } = {}) {
  ensure(!db.db.isTransaction, 'LONG_TRANSACTION', '请在写事务外执行预检')
  if (!gameOrigin) {
    const live = db.one('SELECT origin FROM release_site WHERE singleton=1')?.origin
    gameOrigin = process.env.NAN_GAME_ORIGIN || live
    ensure(!live || gameOrigin === live, 'BAD_HOST', '维护命令的游戏入口与服务不匹配')
    if (process.env.NAN_ORIGIN?.startsWith('https://'))
      ensure(gameOrigin?.startsWith('https://'), 'BAD_HOST', '线上预检需要 HTTPS 游戏入口')
  }
  const r = db.one(
    `SELECT r.manifest,r.digest,e.worker,e.contract,e.paused,b.files,b.id bundle,p.manifest assets,c.compatibility
 FROM releases r JOIN engines e USING(game,version) JOIN release_checks c USING(game,version)
 LEFT JOIN bundles b USING(game,version) LEFT JOIN resource_packs p ON p.bundle=b.id
 WHERE r.game=? AND r.version=?`,
    id,
    version,
  )
  ensure(r && !r.paused, 'NOT_AVAILABLE', '目标不存在或规则已暂停')
  const g = JSON.parse(r.manifest)
  const { minPlayers, maxPlayers, bundleId, resourceFormat, bot, realtime, voice, ...m } = g
  const compatibility = JSON.parse(r.compatibility)
  ensure(
    fingerprint(r.manifest, r.files, r.worker, r.contract, compatibility) === r.digest,
    'DIGEST',
    '版本摘要不符',
  )
  if (r.bundle) {
    ensure(
      hash(JSON.stringify(m) + r.files + (r.assets ?? '')).slice(0, 32) === bundleId && bundleId === r.bundle,
      'DIGEST',
      '客户端或资源清单已变化',
    )
    const files = JSON.parse(r.files)
    ensure(files['index.html']?.trim() && files['client.js']?.trim(), 'BAD_CLIENT', '缺少可用入口')
    if (r.assets) {
      const pack = JSON.parse(r.assets)
      verifyPack(pack, join(db.resourceRoot, id))
      const media = resourceView(id, pack)
      media.html(files['index.html'])
      media.expand(files['game.css'] ?? '')
    }
    if (gameOrigin && new URL(gameOrigin).protocol === 'https:') {
      const probe = new URL('/.well-known/nan-bundle', gameOrigin)
      probe.hostname = bundlePrefix(gameOrigin) + bundleId + '.' + probe.hostname
      const remote = await fetch(probe, { redirect: 'error', signal: AbortSignal.timeout(10000) })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
      ensure(remote?.bundleId === bundleId, 'BAD_HOST', '请先配置并验证此版本的 HTTPS 入口')
    }
  } else ensure(g.entry && attest, 'EXTERNAL_REVIEW', '必须先人工核验外站来源、嵌入与版本路径，附 --reviewed')
  const contract = JSON.parse(r.contract)
  ensure(
    contract.min === minPlayers &&
      contract.max === maxPlayers &&
      contract.bot === bot &&
      contract.voice === voice &&
      contract.realtime === realtime,
    'BAD_CONTRACT',
    '规则人数不符',
  )
  for (const n of new Set([minPlayers, maxPlayers])) {
    const seats = Array.from({ length: n }, (_, i) => i + 1)
    const check = (result) => {
      if (voice && result.state !== undefined) routing(seats, result.voice, true)
      return result
    }
    const run = async (input) =>
      check(await execute(r.worker, input, { mode: process.env.NAN_RUNNER || 'local' }))
    const hostSeat = bot ? (seats.at(1) ?? null) : seats[0]
    const { state, views } = await run({ op: 'setup', seats, hostSeat, ...(bot ? { bots: [1] } : {}) })
    if (realtime) {
      const child = stream(r.worker, { mode: process.env.NAN_RUNNER || 'local' })
      try {
        check(await child.run({ op: 'frame', state, seats, hostSeat, inputs: [], now: Date.now() }))
      } finally {
        child.close()
      }
    }
    if (bot) {
      const { action } = await run({ op: 'bot', seats, seat: 1, view: views[1] })
      if (action) await run({ op: 'act', state, seats, hostSeat, seat: 1, action })
    }
    ensure(Buffer.byteLength(JSON.stringify(state)) <= 524288, 'STATE_LIMIT', '初始局面过大')
    const projection = await run({ op: 'project', seats, state })
    ensure(
      JSON.stringify(projection.views) === JSON.stringify(views),
      'BAD_PROJECTION',
      '恢复视图与开局视图不一致',
    )
  }
  db.transaction(() => {
    const changed = db.run(
      'UPDATE release_checks SET verified=? WHERE game=? AND version=? AND digest=?',
      Date.now(),
      id,
      version,
      r.digest,
    ).changes
    ensure(changed, 'STALE_DEPLOYMENT', '版本已变化')
    record(db, id, 'verify', { version, digest: r.digest, attest })
  })
  return { id, version, digest: r.digest, bundleId }
}
