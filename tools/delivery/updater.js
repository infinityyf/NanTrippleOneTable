import { createPublicKey, verify } from 'node:crypto'
import { readFileSync, writeFileSync, mkdtempSync, existsSync, rmSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileKey, validatePack } from '../../sdk/resource-pack.mjs'
import { plan, switchIdle, scheduleGame, siteMaintenance, cancelGamePlan } from '../../server/operations.js'
import { installSigned, packet, bind } from '../../server/packages.js'
import { verifyRelease } from '../../server/preflight.js'
import { ensure, hash } from '../../server/security.js'
import { bundle, newer } from './channel.js'
import { actionsBot, trustedAuthor, capabilities, requiresOwner } from './trust.js'

const minute = 60000
function accept(db, { data, digest }, auto = false) {
  const table = auto ? 'automatic_channel' : 'delivery_channel'
  db.transaction(() => {
    const old = db.one('SELECT * FROM ' + table)
    ensure(
      !old ||
        old.generation < data.generation ||
        (old.generation === data.generation && old.digest === digest),
      'OLD_INDEX',
      '版本清单倒退或同代替换',
    )
    db.run('INSERT OR REPLACE INTO ' + table + ' VALUES(1,?,?,?)', data.generation, digest, Date.now())
  })
}
function current(db, id) {
  return db.one('SELECT version,digest FROM releases WHERE game=? AND active=1', id)
}
let activeLogger = null
function job(db, g, state, detail = '', delay = null) {
  const now = Date.now()
  db.run(
    'INSERT OR REPLACE INTO delivery_jobs VALUES(?,?,?,?,?,?,?)',
    g.id,
    g.generation,
    g.version,
    state,
    now,
    delay === null ? null : now + delay,
    detail,
  )
  if (activeLogger) {
    const level = ['manual', 'rolled-back'].includes(state)
      ? 'error'
      : ['retry', 'waiting', 'certificate'].includes(state)
        ? 'warn'
        : 'info'
    activeLogger.write(level, 'delivery', 'delivery_' + state.replaceAll('-', '_'), {
      scope: 'game',
      gameId: g.id,
      version: g.version,
      code: detail || undefined,
      msg: `发布状态变更: ${state}`,
      meta: { state, generation: g.generation, detail: detail || undefined },
    })
  } else {
    console.log('delivery', g.id, g.version, state, detail)
  }
}
export function due(db, now = Date.now()) {
  const ids = new Set(
    db
      .all(
        'SELECT game FROM delivery_requests WHERE pending=1 UNION SELECT game FROM automatic_requests WHERE pending=1',
      )
      .map((x) => x.game),
  )
  for (const { game, state } of db.all('SELECT game,state FROM delivery_jobs WHERE retry<=?', now)) {
    if (state === 'waiting') {
      const p = plan(db, game)
      if (p.rooms || p.matches) continue
    }
    ids.add(game)
  }
  return ids
}
async function stage(db, g, download) {
  const id = g.id
  const auto = g.policy === 'scheduled'
  const assigned = db.one('SELECT public_key FROM publisher_keys WHERE game=?', id)
  const pinned = db.one('SELECT public_key FROM automatic_keys WHERE game=?', id)
  let key = assigned?.public_key
  if (auto) {
    const pub = createPublicKey({ key: Buffer.from(g.publisher, 'base64'), type: 'spki', format: 'der' })
    ensure(pub.asymmetricKeyType === 'ed25519', 'BAD_KEY', '自动发布公钥类型错误')
    key = pub.export({ format: 'pem', type: 'spki' })
    ensure(!pinned || pinned.public_key === key, 'KEY_CHANGED', '自动发布身份已变更')
    ensure(g.previous ? assigned : !assigned || pinned, 'NOT_OWNER', '只允许新项目或已授权项目')
  }
  ensure(key, 'NOT_BOUND', '请先绑定项目')
  const bytes = await download(g.sha256, 2097152)
  ensure(
    hash(bytes) === g.sha256 && verify(null, bytes, key, Buffer.from(g.signature, 'base64')),
    'BAD_SIGNATURE',
    '游戏签名错误',
  )
  const data = packet.parse(JSON.parse(bytes))
  ensure(
    data.manifest.id === id &&
      data.manifest.version === g.version &&
      data.compatibility &&
      bundle(data) === g.bundleId,
    'BAD_CANDIDATE',
    '候选与授权不符',
  )
  if (auto && (g.trustedAuthor !== undefined || g.proofRun !== undefined)) {
    ensure(
      g.reviewer === actionsBot && trustedAuthor(g.trustedAuthor) && g.proofRun,
      'UNTRUSTED',
      '自动发布授权不匹配',
    )
    const old =
      g.previous && db.one('SELECT contract FROM engines WHERE game=? AND version=?', id, g.previous)
    ensure(!g.previous || old, 'NO_BASE', '缺少原版契约')
    ensure(
      !requiresOwner(
        capabilities(data.contract),
        capabilities(old ? JSON.parse(old.contract) : {}),
        g.trustedAuthor,
      ),
      'BOT_SCOPE',
      '自动审核超出该作者获授权的游戏能力',
    )
  } else if (auto && g.reviewer === actionsBot) {
    const old = db.one(
      'SELECT e.worker,e.contract,b.files FROM engines e JOIN bundles b USING(game,version) WHERE e.game=? AND e.version=?',
      id,
      g.previous,
    )
    ensure(
      old && old.worker === data.worker && old.contract === JSON.stringify(data.contract),
      'BOT_SCOPE',
      '自动审核不能改变规则',
    )
    const stable = (files) => Object.entries(files).filter(([path]) => path !== 'game.css')
    ensure(
      JSON.stringify(stable(JSON.parse(old.files))) === JSON.stringify(stable(data.files)),
      'BOT_SCOPE',
      '自动审核不能改变脚本',
    )
  }
  const dir = mkdtempSync(join(tmpdir(), 'nan-release-'))
  try {
    if (data.resources) {
      validatePack(data.resources)
      for (const e of data.resources.entries) {
        const name = fileKey(e),
          from = join(db.resourceRoot, id, name),
          to = join(dir, name)
        if (existsSync(to)) continue
        if (existsSync(from) && hash(readFileSync(from)) === e.sha256) copyFileSync(from, to)
        else {
          const media = await download(e.sha256, e.bytes)
          ensure(media.length === e.bytes && hash(media) === e.sha256, 'BAD_RESOURCE', '资源损坏')
          writeFileSync(to, media, { flag: 'wx' })
        }
      }
    }
    if (auto)
      db.transaction(() => {
        if (!assigned) bind(db, id, key)
        if (!pinned) db.run('INSERT INTO automatic_keys VALUES(?,?)', id, key)
      })
    installSigned(db, id, bytes, g.signature, dir, auto)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
async function finish(db, g, io, result) {
  const p = plan(db, g.id)
  ensure(
    p.mode === 'online' && p.current === g.version && p.revision === result.revision,
    'STALE_DEPLOYMENT',
    '已被其他操作替换',
  )
  if (await io.healthy(g.id, g.version, g.bundleId)) return job(db, g, 'online')
  // Never clear a room or bypass the save compatibility gate during recovery.
  if (g.previous) {
    try {
      const old = await io.verify(db, g.id, g.previous)
      switchIdle(
        db,
        g.id,
        {
          version: g.previous,
          revision: result.revision,
          request: 'auto-' + g.generation + '-back',
          rollback: true,
        },
        () => job(db, g, 'rolled-back', 'POST_CHECK'),
      )
      if (!(await io.healthy(g.id, g.previous, old.bundleId))) job(db, g, 'manual', 'ROLLBACK_HEALTH')
      return
    } catch (e) {
      return job(db, g, 'manual', e.code || 'ROLLBACK_BLOCKED')
    }
  }
  job(db, g, 'manual', 'FIRST_HEALTH')
}
async function one(db, g, io) {
  const id = g.id,
    active = current(db, id)
  const last = db.one('SELECT * FROM delivery_jobs WHERE game=?', id)
  const draining = db.one('SELECT * FROM maintenance_plans WHERE game=?', id)
  if (draining) {
    if (draining.generation === g.generation && draining.version === g.version) return
    db.transaction(() => cancelGamePlan(db, id, 'SUPERSEDED'))
    return job(db, g, 'manual', 'REAPPROVAL_REQUIRED')
  }
  if (last?.generation === g.generation && last.detail === 'CANCELED') return
  if (g.policy === 'observe') {
    const match = active?.version === g.version && active.digest === g.digest
    return job(db, g, match ? 'current' : 'manual', match ? '' : 'BASELINE_DRIFT')
  }
  const request = 'auto-' + g.generation
  const prior = db.one('SELECT details FROM deployment_events WHERE game=? AND request=?', id, request)
  if (prior) {
    if (last?.generation === g.generation && ['rolled-back', 'manual'].includes(last.state)) return
    const { result } = JSON.parse(prior.details)
    if (result.version !== g.version || active?.version !== g.version)
      return job(db, g, 'manual', 'SUPERSEDED')
    if (last?.state === 'online' && last.generation === g.generation) return job(db, g, 'online')
    return finish(db, g, io, result)
  }
  if (g.expires <= Date.now()) return job(db, g, 'manual', 'EXPIRED')
  const op = db.one('SELECT * FROM game_ops WHERE game=?', id)
  ensure(
    (active?.version ?? null) === g.previous &&
      (op?.revision ?? 0) === g.revision &&
      (g.previous
        ? op?.mode === 'online' && newer(g.version, g.previous)
        : g.revision === 0 && (!op || op.mode === 'offline')),
    'STALE_DEPLOYMENT',
    '需重新审批',
  )
  job(db, g, 'staging', '', 5 * minute)
  await stage(db, g, io.download)
  const p = plan(db, id)
  const busy = p.rooms || p.matches
  const canDrain = io.poll === true && g.policy === 'scheduled' && g.previous
  if (busy && g.policy !== 'scheduled') return job(db, g, 'waiting', 'ROOMS_PENDING', minute)
  try {
    await io.verify(db, id, g.version)
  } catch (e) {
    if (e.code !== 'BAD_HOST' || !io.certificate) throw e
    await io.certificate(g)
    return job(db, g, 'certificate', 'BAD_HOST', minute)
  }
  ensure(!g.previous || (await io.healthy(id, g.previous)), 'PRE_CHECK', '现网健康检查失败')
  ensure(g.expires > Date.now(), 'EXPIRED', '授权过期')
  if (busy && !canDrain) return job(db, g, 'waiting', 'ROOMS_PENDING', minute)
  const still = busy && plan(db, id)
  if (still && (still.rooms || still.matches) && canDrain) {
    scheduleGame(db, g)
    return job(db, g, 'draining', 'NOTICE_600S', 10 * minute)
  }
  const result = switchIdle(db, id, { version: g.version, revision: g.revision, request }, () =>
    job(db, g, 'checking', '', minute),
  )
  return finish(db, g, io, result)
}
export async function synchronize(db, snapshot, io, only = null) {
  const prevLogger = activeLogger
  activeLogger = io.logger ?? null
  try {
    return await runSynchronize(db, snapshot, io, only)
  } finally {
    activeLogger = prevLogger
  }
}
async function runSynchronize(db, snapshot, io, only = null) {
  accept(db, snapshot)
  const site = db.one('SELECT * FROM site_maintenance')
  if (site && !site.deadline && io.poll && site.expires > Date.now())
    siteMaintenance(db, 'poll', site.commit_sha)
  if (site) return { generation: snapshot.data.generation, checked: 0, failures: 0 }
  const targetsById = new Map(snapshot.data.games.map((g) => [g.id, g]))
  if (io.automatic) {
    accept(db, io.automatic, true)
    for (const g of io.automatic.data.games) {
      const other = targetsById.get(g.id)
      if (
        !other ||
        // An observation has no deployment authority. It can trail several releases.
        other.policy === 'observe' ||
        (other.policy === 'when-idle' &&
          (g.revision > other.revision || (g.revision === other.revision && g.expires > other.expires)))
      )
        targetsById.set(g.id, g)
    }
  }
  const requested = ['delivery_requests', 'automatic_requests'].flatMap((table) =>
    db.all('SELECT game,issued FROM ' + table + ' WHERE pending=1').map((r) => ({ ...r, table })),
  )
  const targets = [...targetsById.values()].filter((g) => !only || only.has(g.id))
  let failures = 0
  for (const g of targets) {
    try {
      await one(db, g, {
        verify: verifyRelease,
        ...io,
        download: g.policy === 'scheduled' ? io.downloadAutomatic : io.download,
      })
    } catch (e) {
      const code = String(e.code || 'INVALID')
        .replace(/[^A-Z0-9_]/g, '')
        .slice(0, 50)
      if (code === 'ROOMS_PENDING') job(db, g, 'waiting', code, minute)
      else if (code !== 'OLD_TARGET')
        job(
          db,
          g,
          ['PRE_CHECK', 'NETWORK'].includes(code) ? 'retry' : 'manual',
          code,
          ['PRE_CHECK', 'NETWORK'].includes(code) ? 15 * minute : null,
        )
      if (activeLogger) {
        activeLogger.error('delivery', 'delivery_failed', {
          scope: 'game',
          gameId: g.id,
          version: g.version,
          code,
          msg: e.message || '发布同步失败',
        })
      } else console.error('delivery failed', g.id, code)
    }
    if (
      ['manual', 'retry', 'rolled-back'].includes(
        db.one('SELECT state FROM delivery_jobs WHERE game=?', g.id)?.state,
      )
    )
      failures++
  }
  for (const { game, issued, table } of requested) {
    if (only && !only.has(game)) continue
    if (!targets.some((g) => g.id === game))
      job(
        db,
        { id: game, version: current(db, game)?.version ?? '0.0.0', generation: snapshot.data.generation },
        'manual',
        'NO_APPROVAL',
      )
    db.run('UPDATE ' + table + ' SET pending=0 WHERE game=? AND issued=?', game, issued)
  }
  return { generation: snapshot.data.generation, checked: targets.length, failures }
}
