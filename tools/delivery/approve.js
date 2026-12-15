// Offline signing material belongs to a platform operator. No project code runs here.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { branch, channel, readChannel, repository, bundle, newer } from './channel.js'
import { hash } from '../../server/security.js'
import { packet, loadPacket } from '../../server/packages.js'
import { coverPolicy, inspectCover } from '../../sdk/cover.mjs'
import { fileKey, verifyPack } from '../../sdk/resource-pack.mjs'
import { gameId, version } from '../../server/schema.js'
import assert from 'node:assert/strict'
const [op, id, dir, prev, rev, expected, signer, run] = process.argv.slice(2)
const folder = process.env.NAN_APPROVAL_DIR || '.signing/delivery'
const pem = join(folder, 'private.pem')
if (op === 'keygen') {
  mkdirSync(folder, { recursive: true })
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  writeFileSync(pem, privateKey.export({ format: 'pem', type: 'pkcs8' }), { flag: 'wx', mode: 0o600 })
  writeFileSync(join(folder, 'public.pem'), publicKey.export({ format: 'pem', type: 'spki' }), { flag: 'wx' })
  process.exit()
}
const git = (args, input) =>
  execFileSync('git', args, { input, encoding: 'utf8', maxBuffer: 8000000 }).trimEnd()
const ref = 'refs/heads/' + branch
const origin = process.env.NAN_ORIGIN
assert(origin && new URL(origin).origin === origin && origin.startsWith('https://'), 'Set NAN_ORIGIN')
assert.equal(git(['remote', 'get-url', 'origin']).replace(/\.git$/, ''), 'https://github.com/' + repository)
const key = createPrivateKey(readFileSync(pem))
const pub = createPublicKey(key)
const stored = readFileSync(join(folder, 'public.pem'), 'utf8')
assert.equal(pub.export({ type: 'spki', format: 'pem' }).trim(), stored.trim())
const parent = git(['ls-remote', '--heads', 'origin', ref]).split(/\s/)[0]
const objects = new Map()
const add = (name, bytes) => objects.set(name, git(['hash-object', '-w', '--stdin'], bytes))
let data
if (op === 'init') {
  assert(!parent, 'Already initialized')
  data = {
    format: 'nan-delivery-v1',
    origin,
    generation: 1,
    games: JSON.parse(readFileSync(id)).map(({ id, version, digest }) => ({
      id,
      version,
      digest,
      policy: 'observe',
      generation: 1,
    })),
  }
} else {
  assert(
    ['approve', 'observe'].includes(op),
    'Use keygen | init <baseline.json> | observe <id> <version> <digest> | approve <id> <candidate> <previous|-> <revision> <sha256> <publisher.pem> <runId>',
  )
  assert.match(parent, /^[a-f0-9]{40}$/)
  git(['fetch', '--no-tags', 'origin', ref, 'main'])
  const old = readChannel(git(['show', parent + ':index.json']), pub, origin).data
  for (const line of git(['ls-tree', parent]).split('\n')) {
    const obj = /^100644 blob ([a-f0-9]{40})\t([a-f0-9]{64})$/.exec(line)
    if (obj) objects.set(obj[2], obj[1])
  }
  gameId.parse(id)
  const generation = old.generation + 1
  const games = old.games.filter((g) => g.id !== id)
  if (op === 'observe') {
    games.push({ id, version: dir, digest: prev, policy: 'observe', generation })
  } else {
    const previous = prev === '-' ? null : version.parse(prev)
    assert.match(rev, /^\d+$/)
    assert.equal(previous === null, Number(rev) === 0)
    const metadata = JSON.parse(readFileSync(join(dir, 'candidate.json')))
    const bytes = loadPacket(join(dir, 'release.json'))
    const signature = readFileSync(join(dir, 'release.sig'), 'utf8').trim()
    const pkg = packet.parse(JSON.parse(bytes))
    const commit = metadata.commit
    assert.match(commit, /^[a-f0-9]{40}$/)
    assert.match(run, /^\d+$/)
    assert.deepEqual(metadata, { id, version: pkg.manifest.version, commit, sha256: expected })
    assert.equal(pkg.manifest.id, id)
    assert.equal(hash(bytes), expected)
    assert(pkg.compatibility && (!previous || newer(pkg.manifest.version, previous)))
    assert(
      verify(null, bytes, readFileSync(signer), Buffer.from(signature, 'base64')),
      'Developer signature mismatch',
    )
    git(['merge-base', '--is-ancestor', commit, 'origin/main'])
    const path = 'projects/' + id
    git(['diff', '--quiet', commit, 'origin/main', '--', path])
    assert.deepEqual(JSON.parse(git(['show', commit + ':' + path + '/game.json'])), pkg.manifest)
    const res = await fetch('https://api.github.com/repos/' + repository + '/actions/runs/' + run, {
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    })
    assert(res.ok, 'Cannot verify build')
    const ci = await res.json()
    assert(
      ci.head_branch === 'main' &&
        ci.head_sha === commit &&
        ci.conclusion === 'success' &&
        ci.path === '.github/workflows/verify.yml' &&
        ['push', 'workflow_dispatch'].includes(ci.event),
      'Not a successful main build',
    )
    const artifacts = await fetch(ci.artifacts_url, { redirect: 'error', signal: AbortSignal.timeout(20000) })
    assert(
      artifacts.ok &&
        (await artifacts.json()).artifacts.some(
          (a) => !a.expired && a.name === 'candidate-' + id + '-' + commit + '-' + expected,
        ),
      'Missing candidate',
    )
    const cover = pkg.resources?.entries.find((e) => e.path === coverPolicy.path)
    assert(cover && cover.bytes <= coverPolicy.maxBytes, 'Missing or oversized lobby cover')
    const artwork = execFileSync('git', ['show', commit + ':' + path + '/resources/' + coverPolicy.path])
    assert.equal(hash(artwork), cover.sha256, 'Lobby cover differs from the reviewed Git revision')
    inspectCover(artwork)
    verifyPack(pkg.resources, join(dir, 'resources'))
    for (const e of pkg.resources?.entries ?? [])
      add(e.sha256, readFileSync(join(dir, 'resources', fileKey(e))))
    add(expected, bytes)
    const expires = Date.now() + 7 * 86400000
    const bundleId = bundle(pkg)
    const certificate = sign(
      null,
      Buffer.from(['nan-cert-v1', origin, bundleId, expires].join('|')),
      key,
    ).toString('base64')
    games.push({
      id,
      version: pkg.manifest.version,
      generation,
      policy: 'when-idle',
      revision: Number(rev),
      previous,
      sha256: expected,
      signature,
      commit,
      bundleId,
      expires,
      certificate,
    })
  }
  data = { ...old, generation, games }
}
const payload = JSON.stringify(channel.parse(data))
const signed = JSON.stringify({
  payload,
  signature: sign(null, Buffer.from(payload), key).toString('base64'),
})
readChannel(signed, pub, origin)
add('index.json', signed)
const tree = git(
  ['mktree'],
  [...objects]
    .sort()
    .map(([file, sha]) => '100644 blob ' + sha + '\t' + file + '\n')
    .join(''),
)
const commit = git([
  'commit-tree',
  tree,
  ...(parent ? ['-p', parent] : []),
  '-m',
  'Delivery ' + data.generation + ' ' + (op === 'init' ? 'baseline' : id),
])
git(['push', 'origin', commit + ':' + ref])
console.log(branch, data.generation, commit)
