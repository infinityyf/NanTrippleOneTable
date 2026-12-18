import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign, verify } from 'node:crypto'
import { readChannel } from '../tools/delivery/channel.js'
import { rebind } from '../tools/delivery/rebind.js'

const old = 'https://table.2b81adad.nip.io'
const next = 'https://nantable.top'
for (const auto of [false, true])
  test('域名迁移只重签原站已通过的清单和等期票据 ' + auto, () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    const sig = (text) => sign(null, Buffer.from(text), privateKey).toString('base64')
    const bundleId = 'd'.repeat(32)
    const ticket = (origin) => ['nan-cert-v1', origin, bundleId, 123].join('|')
    const entry = {
      id: 'test-domain',
      generation: 5,
      version: '1.0.1',
      previous: null,
      revision: 0,
      commit: 'a'.repeat(40),
      bundleId,
      sha256: 'b'.repeat(64),
      signature: sig('original package'),
      expires: 123,
      certificate: sig(ticket(old)),
      policy: 'when-idle',
      ...(auto
        ? {
            policy: 'scheduled',
            publisher: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
            pr: 10,
            run: 11,
            reviewer: 12,
            head: 'c'.repeat(40),
          }
        : {}),
    }
    const index = (game, origin = old) => {
      const games = auto
        ? [game]
        : [game, { id: 'other', generation: 1, version: '1.0.0', policy: 'observe', digest: 'e'.repeat(64) }]
      const payload = JSON.stringify({
        format: auto ? 'nan-automatic-v1' : 'nan-delivery-v1',
        origin,
        generation: 7,
        games,
      })
      return JSON.stringify({ payload, signature: sig(payload) })
    }
    const before = readChannel(index(entry), publicKey, old, auto).data
    const result = rebind(index(entry), privateKey, auto)
    const after = readChannel(result, publicKey, next, auto).data
    assert.equal(after.generation, 8)
    assert(
      verify(null, Buffer.from(ticket(next)), publicKey, Buffer.from(after.games[0].certificate, 'base64')),
    )
    assert.deepEqual(after.games, [
      { ...before.games[0], certificate: sig(ticket(next)) },
      ...before.games.slice(1),
    ])
    for (const bad of [
      result,
      index({ ...entry, certificate: sig('invalid') }),
      index(entry, 'https://elsewhere.invalid'),
      index(entry).replace('1.0.1', '1.0.2'),
    ])
      assert.throws(() => rebind(bad, privateKey, auto))
  })
