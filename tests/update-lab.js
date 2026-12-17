import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempDisposableSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { platform } from '../server/app.js'
import { openStore } from '../server/db.js'
import { packet } from '../server/packages.js'
import { plan } from '../server/operations.js'
import { verifyRelease } from '../server/preflight.js'
import { hash } from '../server/security.js'
import { bundle, readChannel } from '../tools/delivery/channel.js'
import { due, synchronize } from '../tools/delivery/updater.js'

const key = () => generateKeyPairSync('ed25519')
const signature = (pair, bytes) => sign(null, Buffer.from(bytes), pair.privateKey).toString('base64')
export const game = { id: 'trial-a', version: '1.0.0' }
export const other = { id: 'trial-b', version: '1.0.0' }

function rule({ op, state = { n: 0 }, seats, inputs = [], action }) {
  const out = {}
  if (op === 'bot') return { action: null }
  if (op === 'act' && action.start) out.running = true
  for (const move of op === 'act' ? [action] : inputs.map((x) => x.action)) {
    state.n++
    if (move.end) out.scores = seats.map(() => state.n)
  }
  return {
    out,
    state,
    voice: { channel: 'floor', rows: seats.map((s) => seats.map((t) => (s === t ? 0 : 75))) },
    views: [null, ...seats].map((seat) => ({ seat, rule: 'VERSION', n: state.n, board: Array(400).fill(1) })),
  }
}

export async function lab(port, extras = {}) {
  for (const name of ['NAN_DELIVERY_WAKE', 'NAN_AUTOMATIC_KEY']) assert(!process.env[name])
  mkdirSync('output', { recursive: true })
  const temp = mkdtempDisposableSync(resolve('output', 'local-release-'))
  const path = join(temp.path, 'trial.sqlite')
  const trial = { overloaded: () => false }
  const options = {
    port,
    gamePort: port + 1,
    path,
    delivery: true,
    releaseLink: extras.releaseLink,
    voice: { kbps: 2000, talkers: 2, rooms: 4 },
    runtime: extras.runtime,
  }
  const app = platform(options)
  await app.start()
  const db = openStore(path)
  const ops = key(),
    publishers = new Map([
      [game.id, key()],
      [other.id, key()],
    ])
  let seq = 0
  const channel = (games, automatic) => {
    const payload = JSON.stringify({
      format: automatic ? 'nan-automatic-v1' : 'nan-delivery-v1',
      generation: ++seq,
      games,
      origin: app.origin,
    })
    return readChannel(
      JSON.stringify({ payload, signature: signature(ops, payload) }),
      ops.publicKey,
      app.origin,
      automatic,
    )
  }
  const manual = channel([], false)
  function prepare(n, id = game.id, compatibility = { saveSchema: 1, reads: [1] }) {
    const previous = db.one('SELECT version FROM releases WHERE game=? AND active=1', id)?.version ?? null
    const revision = previous ? plan(db, id).revision : 0
    const pair = publishers.get(id)
    const version = n + '.0.0'
    const data = packet.parse({
      format: 1,
      manifest: { id, version, driver: id, name: id, genre: '实验', description: '本地隔离验证', sdk: 1 },
      contract: { min: 2, max: 3, bot: 1, voice: 1, realtime: 1, action: {}, view: {} },
      files: {
        'index.html': '<script type="module" src="/client.js"></script>',
        'client.js':
          "import {connect} from '/sdk/client.js';import host from '/config.js';window.release='" +
          version +
          "';window.api=connect({host,onView:v=>window.v=v,onStatus:b=>window.connected=b})",
      },
      worker:
        rule.toString().replace('VERSION', version) +
        ';if(nanInput.op==="stream")globalThis.nanFrame=rule;else console.log(JSON.stringify(rule(nanInput)))',
      compatibility,
    })
    const bytes = Buffer.from(JSON.stringify(data))
    const target = {
      id,
      previous,
      version,
      revision,
      generation: ++seq,
      policy: 'scheduled',
      head: 'f'.repeat(40),
      commit: 'a'.repeat(40),
      pr: 1,
      run: 2,
      reviewer: 3,
      bundleId: bundle(data),
      sha256: hash(bytes),
      signature: signature(pair, bytes),
      certificate: signature(ops, bytes),
      expires: Date.now() + 3600000,
      publisher: pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    }
    const automatic = channel([target], true)
    return async (mode = 'poll', hooks = {}) => {
      if (mode === 'developer') {
        const issuedAt = Date.now()
        const res = await fetch(app.origin + '/api/v1/games/sync', {
          method: 'POST',
          headers: { origin: app.origin, 'content-type': 'application/json' },
          body: JSON.stringify({
            gameId: id,
            issuedAt,
            action: 'check',
            signature: signature(pair, JSON.stringify(['nan-sync-v1', app.origin, id, 'check', issuedAt])),
          }),
        })
        assert.equal(res.status, 200)
        assert.equal((await res.json()).pending, true)
      }
      const result = await synchronize(
        db,
        manual,
        {
          automatic,
          poll: mode === 'poll',
          overloaded: () => trial.overloaded(),
          verify: (db, i, v) => verifyRelease(db, i, v, { gameOrigin: app.gameOrigin }),
          downloadAutomatic: async (digest) => {
            assert.equal(digest, hash(bytes))
            return bytes
          },
          healthy: async (i, v, b) => {
            const { games } = await (await fetch(app.origin + '/api/v1/games/status')).json()
            return games.some(
              (g) =>
                g.id === i &&
                g.mode === 'online' &&
                g.game.version === v &&
                (b === undefined || g.game.bundleId === b),
            )
          },
          ...hooks,
        },
        mode === 'poll' ? null : due(db, Date.now() + (mode === 'retry' ? 61000 : 0)),
      )
      assert.equal(result.checked, 1)
      return result.failures
    }
  }
  const close = async () => {
    db.db.close()
    await app.close()
    temp.remove()
  }
  try {
    assert.equal(await prepare(1)(), 0)
    return { app, options, trial, prepare, db, close, temp }
  } catch (e) {
    await close()
    throw e
  }
}
