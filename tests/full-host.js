import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { platform } from '../server/app.js'
import { install } from '../server/catalog.js'
import { loadPacket, packet } from '../server/packages.js'
import { verifyRelease } from '../server/preflight.js'
import { hash } from '../server/security.js'
import { verifyPack } from '../sdk/resource-pack.mjs'
import { catalog } from './full-build.js'

// Use only the test artifacts from one complete local run. Never use NAN_DB,
// production credentials, a signing key or the three legacy sample packets.
export async function fullHost(out, path, port) {
  const { games, revision } = JSON.parse(readFileSync(join(out, 'catalog.json'), 'utf8'))
  assert.deepEqual({ ids: games.map(g => g.id), revision }, catalog(), 'Rebuild the full catalog before testing')
  const app = platform({ path, port, gamePort: port + 1, delivery: false, logs: { opsKey: null, gamePull: false } })
  const { db } = app
  try {
    const failures = []
    for (const { id, version, digest } of games) {
      try {
        const dir = join(out, id)
        const bytes = loadPacket(join(dir, 'release.json'))
        assert.equal(hash(bytes), digest)
        const data = packet.parse(JSON.parse(bytes))
        assert.equal(data.manifest.id, id)
        assert.equal(data.manifest.version, version)
        if (data.resources) verifyPack(data.resources, join(dir, 'resources'), join(db.resourceRoot, id))
        db.transaction(() => install(db, data, { seed: true }))
        await verifyRelease(db, id, version, { gameOrigin: app.gameOrigin })
      } catch (error) {
        console.error('Preflight', id, error.message)
        failures.push(id)
      }
    }
    assert.deepEqual(failures, [], 'Failed preflight: ' + failures.join(', '))
    assert.deepEqual(db.all('PRAGMA foreign_key_check'), [])
    assert.equal(db.one('PRAGMA integrity_check').integrity_check, 'ok')
    await app.start()
    const result = await fetch(app.origin + '/api/v1/state')
    assert.equal(result.status, 200)
    const state = await result.json()
    const keys = list => list.map(g => g.id + '@' + g.version).sort()
    assert.deepEqual(keys(state.games), keys(games), 'Lobby must expose every checked version')
    console.log('Verified', games.length, 'games on', app.origin)
    return { app, games: state.games }
  } catch (error) {
    await app.close()
    throw error
  }
}
