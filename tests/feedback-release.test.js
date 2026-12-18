import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign, randomUUID } from 'node:crypto'
import { jobs } from '../deploy/feedback/repair.mjs'
import { fingerprint } from '../deploy/feedback/repair-page.mjs'
import { executeJob } from '../deploy/feedback/repair-desk.mjs'
import { tracker, platformDeployment, matchesGame } from '../deploy/feedback/repair-release.mjs'
import { allowedPath, openPull } from '../deploy/feedback/repair-pr.mjs'

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const head = '1'.repeat(40),
  merged = '2'.repeat(40),
  bundleId = 'a'.repeat(32)
const repo = { full_name: 'infinityyf/NanTrippleOneTable' }
function envelope(override = {}) {
  const payload = JSON.stringify({
    format: 'nan-automatic-v1',
    origin: 'https://table.2b81adad.nip.io',
    games: [{ id: 'sample', version: '1.0.1', policy: 'scheduled', head, pr: 14, bundleId, ...override }],
  })
  return { payload, signature: sign(null, Buffer.from(payload), privateKey).toString('base64') }
}
function live(override = {}) {
  return {
    games: [
      { mode: 'online', id: 'sample', game: { id: 'sample', version: '1.0.1', bundleId }, ...override },
    ],
  }
}
function fixture(t) {
  let time = 1700000000000
  const key = randomUUID(),
    thread = randomUUID()
  const row = {
    info: { game: 'sample', version: '1.0.0', number: 'FB-123456789ABC', text: 'private player message' },
    attachments: [],
    record: 'rec1',
    status: '待处理',
  }
  const bot = {
    owner: async () => true,
    report: async () => row,
    screenshots: async () => [],
    update: async (id, fields) => {
      row.status = fields.状态
    },
    progress: async (k, id, text, r) => {
      row.progress = text
      row.pr = r.pr
      row.target = r.target
    },
  }
  const q = jobs(':memory:', bot, () => time)
  t.after(() => q.close())
  q.enqueue(key, row.record, fingerprint(row), null, row.info, true)
  const pr = {
    number: 14,
    base: { repo, ref: 'main' },
    head: { repo, ref: 'codex/repair-' + q.get(key).attempt, sha: head },
    merged: false,
    state: 'open',
  }
  const manifest = { id: 'sample', version: '1.0.1' }
  const run = tracker(
    publicKey,
    async (url) => {
      if (url.endsWith('/pulls/14')) return Response.json(pr)
      if (url.endsWith('/compare/' + head + '...' + pr.head.sha + '?per_page=1'))
        return Response.json({ status: 'ahead', merge_base_commit: { sha: head } })
      if (url.endsWith('/' + merged + '/projects/sample/game.json')) return Response.json(manifest)
      if (url.endsWith('/index.json'))
        return Response.json(envelope({ head: pr.head.sha, version: manifest.version }))
      if (url.endsWith('/games/status')) return Response.json(live({ game: { ...manifest, bundleId } }))
      throw Error('unexpected URL')
    },
    () => time,
  )
  return {
    q,
    row,
    key,
    pr,
    thread,
    manifest,
    run,
    bot,
    tick: () => {
      time += 130000
    },
  }
}
test('fresh conversation, consent check, PR, verified merge, signed online version, exactly one completed delivery', async (t) => {
  const { q, row, key, pr, thread, run, tick } = fixture(t)
  await q.sync()
  assert.equal(await q.take(), null)
  const job = await q.take(true)
  const receipt = { head, pr: 14, target: '1.0.1' }
  assert(!q.finish(job.attempt, true, null, true, thread, receipt))
  const call = async (m) => ({
    accepted:
      m.op === 'authorize'
        ? await q.authorize(m.attempt, m.thread)
        : q.pulse(m.attempt, m.phase, m.changed, m.thread),
  })
  const result = await executeJob(
    job,
    {},
    call,
    async (j, c, s, report) => {
      report({ phase: 1, thread })
      report({ phase: 2, changed: true })
      report({ phase: 3 })
      return true
    },
    () => ({}),
    async (j, c, authorize) => {
      assert(await authorize())
      return receipt
    },
  )
  assert(result.ok)
  assert(q.finish(result.attempt, result.ok, result.reason, result.changed, result.thread, result.receipt))
  await q.sync()
  await q.sync()
  assert.equal(row.status, '待审核')
  assert.equal(row.pr, 14)
  assert.equal(row.target, '1.0.1')
  assert.equal(q.board('done', 1).rows[0].thread, thread)
  await q.reconcile(run)
  assert.equal(q.get(key).release, 'review')
  pr.merged = true
  pr.merge_commit_sha = merged
  tick()
  await q.reconcile(run)
  await q.sync()
  await q.sync()
  assert.equal(row.status, '已合并')
  assert.equal(q.board('published', 1).rows.length, 0)
  await q.reconcile(run)
  await q.sync()
  await q.sync()
  assert.equal(row.status, '已发布')
  assert.match(row.progress, /已发布 · 1.0.1/)
  assert.equal(q.get(key).version, '1.0.0')
  assert.equal(q.board('published', 1).rows[0].pr, 14)
  assert.equal(q.board('done', 1).rows.length, 0)
  await q.reconcile(() => {
    throw Error('must stop polling')
  })
  assert.equal(await q.take(true), null)
})
test('follow-up PR changes use the immutable merged game version and final signed head', async (t) => {
  const { q, row, key, pr, manifest, thread, run, tick } = fixture(t)
  await q.sync()
  const job = await q.take(true)
  assert(await q.authorize(job.attempt, thread))
  assert(q.finish(job.attempt, true, null, true, thread, { pr: 14, target: '1.0.1', head }))
  pr.merged = true
  pr.merge_commit_sha = merged
  pr.head.sha = '3'.repeat(40)
  manifest.id = 'another'
  await assert.rejects(q.reconcile(run), /release evidence/)
  assert.equal(q.get(key).release, 'review')
  tick()
  manifest.id = 'sample'
  manifest.version = '1.0.2'
  await q.reconcile(run)
  await q.sync()
  await q.sync()
  assert.equal(q.get(key).finalHead, pr.head.sha)
  assert.equal(row.target, '1.0.2')
  await q.reconcile(run)
  await q.sync()
  await q.sync()
  assert.equal(row.status, '已发布')
  assert.match(row.progress, /已发布 · 1.0.2/)
  assert.equal(q.get(key).version, '1.0.0')
})
test('revoked or changed feedback blocks a public PR. Retrying keeps old conversation and rejects its receipt', async (t) => {
  const { q, row, key, pr, thread, run, bot } = fixture(t)
  await q.sync()
  const job = await q.take(true)
  const owner = bot.owner
  bot.owner = async () => {
    throw Error('revoked')
  }
  await assert.rejects(q.authorize(job.attempt, thread), /revoked/)
  bot.owner = owner
  row.info.version = '2.0.0'
  assert(!(await q.authorize(job.attempt, thread)))
  row.info.version = '1.0.0'
  assert(await q.authorize(job.attempt, thread))
  assert(!q.finish(job.attempt, true, null, true, thread, { pr: 14, target: 'bad', head }))
  assert(q.finish(job.attempt, true, null, true, thread, { pr: 14, target: '1.0.1', head }))
  pr.state = 'closed'
  await q.reconcile(run)
  await q.sync()
  assert.equal(row.status, '修复失败')
  assert(q.enqueue(key, row.record, fingerprint(row), job.attempt, row.info, true))
  await q.sync()
  const next = await q.take(true)
  assert(!q.pulse(next.attempt, 1, false, thread))
  assert(q.pulse(next.attempt, 1, false, randomUUID()))
  assert(!q.finish(job.attempt, true))
  assert.equal(q.history(key).length, 2)
  assert.equal(q.get(key).pr, null)
})
test('matching version alone is insufficient, maintenance, wrong PR, modified signature and different bundle fail closed', () => {
  const job = { game: 'sample', pr: 14, target: '1.0.1', finalHead: head }
  assert(matchesGame(job, envelope(), live(), publicKey))
  for (const override of [
    { pr: 15 },
    { head: merged },
    { bundleId: 'b'.repeat(32) },
    { version: '1.0.2' },
    { id: 'another' },
  ])
    assert(!matchesGame(job, envelope(override), live(), publicKey))
  assert(!matchesGame(job, envelope(), live({ mode: 'maintenance' }), publicKey))
  assert.throws(() => matchesGame(job, { ...envelope(), payload: '{}' }, live(), publicKey))
})
test('platform release requires the actual confirmed deployment and build ancestry, never preview or waiting', async () => {
  const job = { merged, submitted: 1000 }
  const run = {
    id: 20,
    display_title: 'platform 17 preview',
    conclusion: 'success',
    event: 'workflow_dispatch',
    head_branch: 'main',
    created_at: new Date(4000).toISOString(),
    path: '.github/workflows/deploy-platform.yml',
  }
  const build = {
    path: '.github/workflows/verify.yml',
    head_branch: 'main',
    conclusion: 'success',
    head_repository: repo,
    head_sha: merged,
  }
  const step = { name: 'Platform deployment confirmed', conclusion: 'skipped' }
  const get = async (url) => {
    if (url.includes('/workflows/')) return { workflow_runs: [run] }
    if (url.endsWith('/17')) return build
    if (url.endsWith('/jobs')) return { jobs: [{ name: 'deploy', conclusion: 'success', steps: [step] }] }
    return { status: 'diverged' }
  }
  assert.equal(await platformDeployment(job, get), null)
  run.display_title = 'platform 17 safe'
  assert.equal(await platformDeployment(job, get), null)
  step.conclusion = 'success'
  assert.equal(await platformDeployment(job, get), merged)
  build.head_sha = head
  assert.equal(await platformDeployment(job, get), null)
})
test('automatic PR refuses cross-project files and does not post player text or duplicate a lost response', async () => {
  const info = { game: 'sample', text: 'private information' }
  const prefix = 'projects/sample/'
  for (const p of [
    'server/start.js',
    'projects/else/game.json',
    '.github/workflows/x.yml',
    prefix + '.env.json',
    prefix + 'sdk/api.js',
    prefix + '../escaped.js',
    prefix + 'output/report.md',
    prefix + 'AGENTS.md',
    prefix + 'private.pem',
  ])
    assert(!allowedPath(p, info))
  assert(allowedPath(prefix + 'src/logic.ts', info))
  assert(!allowedPath(prefix + 'game.json', { game: '平台' }))
  assert(!allowedPath('deploy/feedback/repair.mjs', { game: '平台' }))
  const c = { head, target: '1.0.1', branch: 'codex/repair-' + randomUUID(), title: 'test' }
  const rows = []
  const api = async (path, body) => {
    if (!body) return rows
    assert.equal(body.draft, false)
    assert(!JSON.stringify(body).includes(info.text))
    rows.push({ number: 12, head: { sha: head, ref: c.branch, repo }, base: { ref: 'main', repo } })
    throw Error('lost response')
  }
  await assert.rejects(openPull(info, c, api), /lost response/)
  assert.equal((await openPull(info, c, api)).pr, 12)
  assert.equal(rows.length, 1)
  rows[0].head.sha = merged
  await assert.rejects(openPull(info, c, api), /github/)
})
test('no PR when local verification fails or when the session event is absent', async () => {
  for (const success of [false, true]) {
    let count = 0
    const outcome = await executeJob(
      { delivery: true, attempt: randomUUID() },
      {},
      async () => {},
      async () => success,
      () => ({}),
      async () => count++,
    )
    assert(!outcome.ok)
    assert.equal(count, 0)
  }
})
