import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { availableParallelism, loadavg } from 'node:os'
import { bundlePrefix } from '../../server/catalog.js'
import { openStore } from '../../server/db.js'
import { createLogger } from '../../server/logger.js'
import { ensure } from '../../server/security.js'
import { readChannel, branch, automaticBranch, repository } from './channel.js'
import { synchronize, due } from './updater.js'
const { NAN_DB, NAN_ORIGIN, NAN_GAME_ORIGIN, NAN_APPROVAL_KEY, NAN_CERT_QUEUE } = process.env
const mode = process.argv[2]
ensure(
  NAN_DB &&
    NAN_ORIGIN?.startsWith('https://') &&
    NAN_GAME_ORIGIN?.startsWith('https://') &&
    NAN_APPROVAL_KEY &&
    ['poll', 'queue'].includes(mode),
  'INVALID',
  'Missing delivery settings',
)
const logger = createLogger({
  source: 'delivery',
  dbPath: NAN_DB,
  stdout: process.env.NAN_LOG_STDOUT !== '0',
})
async function get(url, limit = 1048576) {
  try {
    const res = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: { 'user-agent': 'nan-table-updater', 'cache-control': 'no-cache' },
    })
    if (!res.ok) throw Error('HTTP ' + res.status)
    let n = 0
    const out = []
    for await (const chunk of res.body) {
      n += chunk.length
      if (n > limit) throw Error('Oversized body')
      out.push(chunk)
    }
    return Buffer.concat(out)
  } catch (e) {
    logger.error('delivery', 'upstream_fetch_failed', {
      scope: 'ops',
      code: 'NETWORK',
      msg: new URL(url).hostname + ': ' + e.message,
      meta: { host: new URL(url).hostname },
    })
    throw Object.assign(Error('Download failed'), { code: 'NETWORK' })
  }
}
// Only the delivery worker samples load, never an active match or socket.
function overloaded() {
  return loadavg()[0] > availableParallelism() * 1.25 || process.availableMemory() < 128 * 1024 * 1024
}
async function healthy(id, version, bundleId) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const status = JSON.parse(await get(NAN_ORIGIN + '/api/v1/games/status'))
      ensure(
        status.games.some((g) => g.id === id && g.game.version === version && g.mode === 'online'),
        'BAD_STATUS',
        'Unexpected version',
      )
      const contract = JSON.parse(await get(NAN_ORIGIN + '/contracts/' + id + '/' + version + '.json'))
      if (!contract.view || !contract.action) throw Error('Contract')
      if (bundleId) {
        const url = new URL(NAN_GAME_ORIGIN)
        url.hostname = bundlePrefix(NAN_GAME_ORIGIN) + bundleId + '.' + url.hostname
        for (const file of ['/index.html', '/client.js'])
          if (!(await get(url.origin + file)).length) throw Error('Empty client')
      }
      return true
    } catch {
      if (attempt < 2) await new Promise((r) => setTimeout(r, 2000))
    }
  }
  return false
}
function certificate(g) {
  const token = Buffer.from(g.certificate, 'base64').toString('base64url')
  const path = join(NAN_CERT_QUEUE, [g.bundleId, g.expires, token].join('.'))
  if (!existsSync(path)) writeFileSync(path, '', { flag: 'wx' })
}
async function upstream(name, key, auto = false) {
  const head = JSON.parse(await get('https://api.github.com/repos/' + repository + '/git/ref/heads/' + name))
    .object.sha
  ensure(/^[a-f0-9]{40}$/.test(head), 'BAD_HEAD', 'Expected commit')
  const root = 'https://raw.githubusercontent.com/' + repository + '/' + head + '/'
  const snapshot = readChannel(await get(root + 'index.json'), readFileSync(key), NAN_ORIGIN, auto)
  return { head, snapshot, download: (sha, n) => get(root + sha, n) }
}
const db = openStore(NAN_DB)
try {
  const only = mode === 'queue' ? due(db) : null
  if (!only || only.size) {
    const manual = await upstream(branch, NAN_APPROVAL_KEY)
    const auto = process.env.NAN_AUTOMATIC_KEY
      ? await upstream(automaticBranch, process.env.NAN_AUTOMATIC_KEY, true)
      : null
    const result = await synchronize(
      db,
      manual.snapshot,
      {
        healthy,
        overloaded,
        certificate: NAN_CERT_QUEUE ? certificate : null,
        download: manual.download,
        automatic: auto?.snapshot,
        downloadAutomatic: auto?.download,
        poll: mode === 'poll',
        logger,
      },
      only,
    )
    logger.info('delivery', 'delivery_run_complete', {
      scope: 'ops',
      msg: `发布检查完成 (${mode})`,
      meta: { mode, manualHead: manual.head, autoHead: auto?.head ?? '', ...result },
    })
    if (result.failures) process.exitCode = 1
  }
} finally {
  logger.close()
  db.db.close()
}
