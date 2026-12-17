import { coverPolicy } from '../sdk/cover.mjs'
import { admit, record } from './operations.js'
import { fileKey } from '../sdk/resource-pack.mjs'
import { z } from 'zod'
import { files, manifest, obj } from './schema.js'
import { ensure, hash } from './security.js'

// nip.io and sslip.io interpret a bare 32-hex label as an IPv6 address.
// Keep the signed digest unchanged and namespace only the HTTPS hostname.
export function bundlePrefix(origin) {
  const url = new URL(origin)
  return url.protocol === 'https:' && /(?:^|\.)(?:nip|sslip)\.io$/.test(url.hostname) ? 'b-' : ''
}

function driverFor(db, name) {
  const engine = db.one('SELECT worker,contract FROM templates WHERE name=?', name)
  ensure(engine, 'DRIVER_MISSING', '此公共规则模板未安装', 503)
  return { ...engine, contract: JSON.parse(engine.contract) }
}
export function templates(db) {
  return db
    .all('SELECT name,contract FROM templates ORDER BY name')
    .map(({ name, contract }) => ({ id: name, ...JSON.parse(contract) }))
}
export function stageWeb(db, id, commit, digest, bytes) {
  ensure(
    /^[a-f0-9]{40}$/.test(commit) && hash(bytes) === digest,
    'BAD_DIGEST',
    '请核对 GitHub 提交和候选摘要',
  )
  const {
    commit: source,
    manifest: m,
    files: client,
  } = obj({ commit: z.string(), manifest, files: files.nullable() }).parse(JSON.parse(bytes))
  ensure(source === commit && m.id === id, 'WRONG_PROJECT', '候选来源不匹配')
  ensure(Boolean(m.entry) !== Boolean(client), 'INVALID', '只能提交一个入口')
  return db.transaction(() => {
    ensure(
      !db.one('SELECT 1 FROM publisher_keys WHERE game=?', id) &&
        !db.one('SELECT 1 FROM game_owners WHERE game=?', id) &&
        !db.one("SELECT 1 FROM deployment_events WHERE game=? AND kind='seed'", id),
      'NOT_OWNER',
      '已保留的游戏 ID',
      403,
    )
    const { worker, contract } = driverFor(db, m.driver)
    install(db, { manifest: m, worker, contract, files: client })
    record(db, id, 'web-review', { commit, digest, version: m.version })
    return m.version
  })
}
// Called only inside an operator transaction. Seeds are pinned and cannot override a later version.
export function install(
  db,
  { manifest: m, worker, contract, files, resources, compatibility },
  { seed = false, legacyHash } = {},
) {
  const { id, version } = m
  const prior = db.one('SELECT * FROM releases WHERE game=? AND version=?', id, version)
  const body = files ? JSON.stringify(files) : null
  const assets = resources ? JSON.stringify(resources) : ''
  const bundleId = body ? hash(JSON.stringify(m) + body + assets).slice(0, 32) : undefined
  const text = JSON.stringify({
    ...m,
    minPlayers: contract.min,
    bot: contract.bot,
    realtime: contract.realtime,
    voice: contract.voice,
    maxPlayers: contract.max,
    bundleId,
    resourceFormat: resources?.format,
  })
  const spec = JSON.stringify(contract)
  const digest = fingerprint(text, body, worker, spec, compatibility)
  if (prior?.digest === digest) return
  if (prior) {
    ensure(
      seed &&
        legacyHash &&
        !db.one('SELECT 1 FROM engines WHERE game=? AND version=?', id, version) &&
        prior.digest === hash(prior.manifest + '|' + legacyHash) &&
        !db.one('SELECT 1 FROM game_owners WHERE game=?', id),
      'IMMUTABLE',
      '已发布版本不可覆盖，请更换版本号',
    )
    db.run('UPDATE releases SET manifest=?,digest=? WHERE game=? AND version=?', text, digest, id, version)
  } else {
    const active =
      seed &&
      !db.one('SELECT 1 FROM releases WHERE game=?', id) &&
      !db.one('SELECT 1 FROM game_ops WHERE game=?', id)
    if (active) db.run('UPDATE releases SET active=0 WHERE game=?', id)
    db.run('INSERT INTO releases VALUES(?,?,?,?,?,?)', id, version, text, digest, Number(active), Date.now())
  }
  if (body) db.run('INSERT INTO bundles VALUES(?,?,?,?)', bundleId, id, version, body)
  db.run('INSERT INTO engines(game,version,worker,contract) VALUES(?,?,?,?)', id, version, worker, spec)
  if (resources) {
    db.run('INSERT INTO resource_packs VALUES(?,?)', bundleId, assets)
    const addObject = db.db.prepare('INSERT OR IGNORE INTO resource_objects VALUES(?,?,?)')
    for (const e of resources.entries) addObject.run(id, fileKey(e), e.bytes)
  }
  db.run(
    'INSERT OR IGNORE INTO game_ops(game,mode,revision) VALUES(?,?,?)',
    id,
    seed ? 'online' : 'offline',
    seed ? 1 : 0,
  )
  db.run(
    'INSERT OR REPLACE INTO release_checks(game,version,digest,compatibility,exposed) VALUES(?,?,?,?,?)',
    id,
    version,
    digest,
    compatibility ? JSON.stringify(compatibility) : null,
    seed ? Date.now() : null,
  )
  const cover = resources?.entries.find((e) => e.path === coverPolicy.path)
  if (cover) db.run('UPDATE release_checks SET cover=? WHERE game=? AND version=?', cover.sha256, id, version)
  record(db, id, seed ? 'seed' : 'stage', { version, digest })
  if (seed) db.run('INSERT INTO templates VALUES(?,?,?)', m.driver, worker, spec)
}
export function release(db, id, version, active = false) {
  const r = db.one('SELECT * FROM releases WHERE game=? AND version=?', id, version)
  if (active && r) admit(db, id)
  if (active && r && !r.active) ensure(false, 'RELEASE_CHANGED', '游戏已更新，请重新选择')
  ensure(r && (!active || r.active), 'RELEASE_UNAVAILABLE', '游戏版本不可用，请重新选择', 404)
  return JSON.parse(r.manifest)
}
export function fingerprint(text, body, worker, spec, compatibility) {
  const parts = [text, body, worker, spec]
  if (compatibility) parts.push(compatibility)
  return hash(JSON.stringify(parts))
}
