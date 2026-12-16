// Only the protected environment receives these two independent signing seeds.
// No game import, script, checkout, cache, shell interpolation or arbitrary archive path.
import { createPrivateKey, createPublicKey, sign, hkdfSync } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdtempSync, rmSync, readdirSync, openSync, closeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { repo, api, git, str, scope, approval } from '../../.github/publish-policy.mjs'
import { packet, loadPacket } from '../../server/packages.js'
import { fileKey, verifyPack } from '../../sdk/resource-pack.mjs'
import { coverPolicy, inspectCover } from '../../sdk/cover.mjs'
import { hash } from '../../server/security.js'
import { automaticBranch, automaticChannel, bundle, newer, readChannel } from './channel.js'
const origin = 'https://table.2b81adad.nip.io'
const { GH_TOKEN, RUN_ID, INSPECT, NAN_CHANNEL_SEED, NAN_GAME_SEED } = process.env
delete process.env.NAN_CHANNEL_SEED
delete process.env.NAN_GAME_SEED
const key = (seed) =>
  createPrivateKey({
    format: 'der',
    type: 'pkcs8',
    key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(seed)]),
  })
const sig = (k, b) => sign(null, Buffer.from(b), k).toString('base64')
const sha = (x) => /^[a-f0-9]{40}$/.test(x)
const read = (s, path) => git('cat-file', 'blob', s + ':' + path)
async function run(dir) {
  assert.equal(process.env.GITHUB_REPOSITORY, repo)
  assert.equal(process.env.GITHUB_REF, 'refs/heads/main')
  assert.match(RUN_ID, /^[1-9][0-9]+$/)
  const run = Number(RUN_ID),
    path = 'actions/runs/' + run
  const ci = await api(path)
  assert(
    ci.head_branch === 'main' &&
      ci.repository.full_name === repo &&
      ci.head_repository.full_name === repo &&
      ci.conclusion === 'success' &&
      ci.path === '.github/workflows/verify.yml' &&
      ['push', 'workflow_dispatch'].includes(ci.event),
  )
  const artifacts = (await api(path + '/artifacts?per_page=100')).artifacts.filter((a) =>
    a.name.startsWith('candidate-'),
  )
  if (!artifacts.length) return 'No game candidate'
  assert.equal(artifacts.length, 1)
  const [a] = artifacts,
    commit = ci.head_sha
  const [, id, source, expected] =
    /^candidate-([a-z][a-z0-9-]{1,39})-([a-f0-9]{40})-([a-f0-9]{64})$/.exec(a.name) ?? []
  assert(
    !a.expired &&
      sha(commit) &&
      source === commit &&
      a.size_in_bytes < 270 * 1024 * 1024 &&
      /^sha256:[0-9a-f]{64}$/.test(a.digest),
  )
  const jobs = (await api(path + '/jobs?per_page=100')).jobs
  for (const name of ['gate', 'game (' + id + ')'])
    assert(jobs.some((j) => j.name === name && j.conclusion === 'success'))
  const root = 'projects/' + id + '/'
  const merged = str('log', '-1', '--first-parent', '--format=%H', commit, '--', root)
  assert(sha(merged))
  const base = merged + '^1',
    s = scope(base, merged)
  assert(s?.id === id)
  const next = s.read(merged, 'game.json')
  if (next.version === s.before?.version) return 'No version bump'
  const prs = (await api('commits/' + merged + '/pulls')).filter(
    (p) => p.merge_commit_sha === merged && p.base.ref === 'main' && p.merged_at,
  )
  assert.equal(prs.length, 1, 'A single merged game PR is required')
  const pr = await api('pulls/' + prs[0].number)
  assert(pr.merged && pr.merge_commit_sha === merged && pr.base.repo.full_name === repo)
  assert(!pr.labels.some((l) => l.name === 'no-publish'), 'Release held by maintainer')
  const head = pr.head.sha
  assert(sha(head))
  git('fetch', '--no-tags', 'https://github.com/' + repo + '.git', 'refs/pull/' + Number(pr.number) + '/head')
  assert.equal(str('rev-parse', 'FETCH_HEAD'), head)
  assert.equal(
    str('rev-parse', head + ':' + root.slice(0, -1)),
    str('rev-parse', merged + ':' + root.slice(0, -1)),
    'Unreviewed merge result',
  )
  const pulls = (await api('actions/workflows/verify.yml/runs?event=pull_request&head_sha=' + head))
    .workflow_runs
  assert(
    pulls.some((r) => r.conclusion === 'success' && r.head_sha === head),
    'Missing PR checks',
  )
  // The Actions download API redirects to temporary storage. gh strips credentials on cross-host redirects.
  const archive = join(dir, 'candidate.zip')
  const fd = openSync(archive, 'wx')
  try {
    execFileSync('gh', ['api', 'repos/' + repo + '/actions/artifacts/' + Number(a.id) + '/zip'], {
      stdio: ['ignore', fd, 'inherit'],
    })
  } finally {
    closeSync(fd)
  }
  execFileSync('python3', ['-I', 'tools/delivery/unpack.py', archive, a.digest.slice(7), dir])
  const bytes = loadPacket(join(dir, 'release.json')),
    data = packet.parse(JSON.parse(bytes))
  const version = data.manifest.version
  assert.equal(hash(bytes), expected)
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'candidate.json'))), {
    id,
    version,
    commit,
    sha256: expected,
  })
  assert.deepEqual(data.manifest, next)
  assert(data.compatibility && data.resources)
  const cover = data.resources.entries.find((e) => e.path === coverPolicy.path)
  assert(cover && cover.bytes <= coverPolicy.maxBytes)
  const artwork = read(commit, root + 'resources/' + coverPolicy.path)
  assert.equal(hash(artwork), cover.sha256)
  inspectCover(artwork)
  verifyPack(data.resources, join(dir, 'resources'))
  assert.equal(readdirSync(join(dir, 'resources')).length, new Set(data.resources.entries.map(fileKey)).size)
  const site = async (p) => {
    const r = await fetch(origin + p, { redirect: 'error', signal: AbortSignal.timeout(20000) })
    assert(r.ok, 'Site status unavailable')
    return r.json()
  }
  const current = (await site('/api/v1/games/status')).games.find((g) => g.id === id)
  const previous = current?.game.version ?? null,
    revision = current?.revision ?? 0
  if (previous === version) {
    if (INSPECT === 'true') {
      const signer = key(Buffer.from(NAN_CHANNEL_SEED, 'base64'))
      assert.equal(Buffer.from(NAN_GAME_SEED, 'base64').length, 32)
      assert.notEqual(NAN_GAME_SEED, NAN_CHANNEL_SEED)
      git('fetch', '--no-tags', 'origin', 'refs/heads/' + automaticBranch)
      readChannel(read('FETCH_HEAD', 'index.json'), createPublicKey(signer), origin, true)
      console.log('Trusted environment and artifact verified, no publication')
    }
    assert.equal(bundle(data), current.game.bundleId)
    return 'Already online'
  }
  assert(
    previous ? current.mode === 'online' && newer(version, previous) && s.before : !s.before,
    'Check assignment and release revision',
  )
  const old = previous ? await site('/contracts/' + id + '/' + previous + '.json') : {}
  const elevated = ['voice', 'realtime', 'bot'].some((k) => data.contract[k] && !old[k])
  const decision = await approval(pr, s, elevated, { digest: expected, prior: old, contract: data.contract })
  const trusted = decision?.trustedAuthor ? decision : null
  const reviewer = trusted?.reviewer ?? decision
  assert(reviewer, 'Missing eligible independent head review, restricted change or hold')
  if (reviewer === 41898282 && !trusted) {
    assert(previous && s.before.version === previous)
    assert.deepEqual(data.contract, old)
  }
  const live = (await api('branches/main')).commit.sha
  assert(sha(live))
  git('fetch', '--no-tags', 'origin', 'main')
  assert.equal(str('rev-parse', 'origin/main'), live)
  git('merge-base', '--is-ancestor', commit, live)
  git('diff', '--quiet', commit, live, '--', root)
  git(
    'diff',
    '--quiet',
    process.env.GITHUB_SHA,
    live,
    '--',
    '.github',
    'tools/delivery',
    'server',
    'sdk',
    'package.json',
    'package-lock.json',
  )
  if (INSPECT === 'true') return 'Verified #' + pr.number + ' for ' + id + ' without writing'
  assert(NAN_GAME_SEED && NAN_CHANNEL_SEED && NAN_GAME_SEED !== NAN_CHANNEL_SEED)
  const signer = key(Buffer.from(NAN_CHANNEL_SEED, 'base64'))
  const gameKey = key(
    hkdfSync(
      'sha256',
      Buffer.from(NAN_GAME_SEED, 'base64'),
      Buffer.from(repo),
      Buffer.from('nan-game-v1:' + id),
      32,
    ),
  )
  const publisher = createPublicKey(gameKey).export({ format: 'der', type: 'spki' }).toString('base64')
  const bundleId = bundle(data),
    expires = Date.now() + 7 * 86400000
  const certificate = sig(signer, ['nan-cert-v1', origin, bundleId, expires].join('|'))
  const info = {
    id,
    previous,
    revision,
    commit,
    version,
    sha256: expected,
    signature: sig(gameKey, bytes),
    publisher,
    bundleId,
    expires,
    certificate,
    policy: 'scheduled',
    pr: pr.number,
    reviewer,
    ...(trusted ? { trustedAuthor: trusted.trustedAuthor, proofRun: trusted.proofRun } : {}),
    head,
    run,
  }
  const auth = 'AUTHORIZATION: basic ' + Buffer.from('x-access-token:' + GH_TOKEN).toString('base64')
  const send = (args, input) =>
    execFileSync('git', args, {
      input,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
        GIT_CONFIG_VALUE_0: auth,
        GIT_AUTHOR_EMAIL: '41898282+github-actions[bot]@users.noreply.github.com',
        GIT_AUTHOR_NAME: 'github-actions[bot]',
        GIT_COMMITTER_NAME: 'github-actions[bot]',
        GIT_COMMITTER_EMAIL: '41898282+github-actions[bot]@users.noreply.github.com',
      },
    }).trim()
  const ref = 'refs/heads/' + automaticBranch
  const blobs = new Map()
  const put = (name, b) => blobs.set(name, send(['hash-object', '-w', '--stdin'], b))
  put(expected, bytes)
  for (const e of data.resources.entries) put(e.sha256, readFileSync(join(dir, 'resources', fileKey(e))))
  for (let attempt = 0; attempt < 3; attempt++) {
    git('fetch', '--no-tags', 'origin', ref)
    const parent = str('rev-parse', 'FETCH_HEAD')
    const old = readChannel(read(parent, 'index.json'), createPublicKey(signer), origin, true).data
    const existing = old.games.find((g) => g.id === id)
    if (existing?.version === version) assert.equal(existing.sha256, expected)
    else if (existing) assert(newer(version, existing.version), 'Cannot supersede a newer candidate')
    const generation = old.generation + 1
    const payload = JSON.stringify(
      automaticChannel.parse({
        ...old,
        generation,
        games: [...old.games.filter((g) => g.id !== id), { ...info, generation }],
      }),
    )
    const index = JSON.stringify({ payload, signature: sig(signer, payload) })
    readChannel(index, createPublicKey(signer), origin, true)
    const objects = new Map()
    for (const line of str('ls-tree', parent).split('\n')) {
      const m = /^100644 blob ([a-f0-9]{40})\t([a-f0-9]{64})$/.exec(line)
      if (m) objects.set(m[2], m[1])
    }
    put('index.json', index)
    for (const [k, v] of blobs) objects.set(k, v)
    const tree = send(
      ['mktree'],
      [...objects]
        .sort()
        .map(([name, sha]) => '100644 blob ' + sha + '\t' + name + '\n')
        .join(''),
    )
    const next = send([
      'commit-tree',
      tree,
      '-p',
      parent,
      '-m',
      'Approved #' + pr.number + ' ' + id + ' ' + version,
    ])
    try {
      send(['push', 'origin', next + ':' + ref])
      break
    } catch {
      if (attempt === 2) throw Error('Cannot advance automatic channel')
    }
  }
  const action = 'notify',
    issuedAt = Date.now()
  const signature = sig(signer, JSON.stringify(['nan-sync-v1', origin, id, action, issuedAt]))
  const result = await fetch(origin + '/api/v1/games/sync', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ gameId: id, action, issuedAt, signature }),
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
  assert(result.ok, 'Signed, immediate notification failed. Check scheduled reconciliation.')
  return 'Approved and queued ' + id + ' ' + version + ' #' + pr.number + '; confirm online via games/status'
}
const dir = mkdtempSync(join(tmpdir(), 'nan-publish-'))
try {
  console.log(await run(dir))
} finally {
  rmSync(dir, { recursive: true, force: true })
}
