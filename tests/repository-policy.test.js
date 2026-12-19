import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { approvedBuild, latestBuild } from '../.github/review-event.mjs'
import { codexSignal } from '../.github/codex-review.mjs'
import { completeChecks, policyAllows, evaluate } from '../.github/author-policy.mjs'
import { repo, reviewable } from '../.github/publish-policy.mjs'
import { verifiedAuthor } from '../.github/trusted-review.mjs'

const owner = { id: 23354228, type: 'User', login: 'owner' }
const repository = { full_name: repo, owner }
const branch = {
  number: 5,
  state: 'open',
  draft: false,
  labels: [],
  changed_files: 1,
  base: { ref: 'main', repo: repository },
  head: { ref: 'work', sha: 'a'.repeat(40), repo: repository },
}
const platform = { platform: true, fileCount: 1, games: [] }
const risky = {
  platform: false,
  fileCount: 1,
  games: [{ id: 'alpha', signedIds: ['alpha'], before: { id: 'alpha' }, changes: [{ path: '.npmrc' }] }],
}
const vote = { user: owner, state: 'APPROVED', commit_id: branch.head.sha }
test('全仓库批准要求名单内作者有当前写权限，且本仓库分支和构建准确匹配', async () => {
  for (const id of [23354228, 38678895, 24535621, 99]) {
    const user = { id, type: 'User', login: 'infinityyf' }
    const pr = { ...branch, user }
    const run = {
      id: 9,
      event: 'pull_request',
      path: '.github/workflows/verify.yml',
      conclusion: 'success',
      head_sha: pr.head.sha,
      head_branch: pr.head.ref,
      head_repository: repository,
      repository,
      actor: user,
      pull_requests: [{ number: 5 }],
    }
    const check = (p = {}, r = {}, perm = {}) =>
      verifiedAuthor({ ...pr, ...p }, { ...run, ...r }, repo, async () => ({
        user,
        permission: 'write',
        ...perm,
      }))
    const trusted = await check()
    assert.equal(trusted, id !== 99)
    for (const change of [platform, risky]) {
      assert.equal(policyAllows({ pr, change, trusted, reviews: [] }), id !== 99)
      for (const invalid of [{ state: 'closed' }, { draft: true }, { labels: [{ name: 'manual-review' }] }])
        assert(!policyAllows({ pr: { ...pr, ...invalid }, change, trusted, reviews: [] }))
      for (const state of ['CHANGES_REQUESTED', 'DISMISSED'])
        assert(!policyAllows({ pr, change, trusted, reviews: [{ ...vote, state }] }))
      assert.equal(policyAllows({ pr, change, trusted: false, reviews: [vote] }), id !== owner.id)
      assert(!policyAllows({ pr, change, trusted: false, reviews: [{ ...vote, commit_id: 'old' }] }))
    }
    assert.equal(reviewable(platform, pr, trusted), trusted)
    assert(!(await check({ head: { ...pr.head, repo: { full_name: 'x/fork' } } })))
    assert(!(await check({}, { actor: { id: 42, type: 'User' } })))
    assert(!(await check({}, { head_sha: 'stale' })))
    assert(!(await check({}, {}, { permission: 'read' })))
    assert(!(await check({}, {}, { user: { id: 77 } })))
  }
})
test('完整性检查同时要求平台与所有游戏任务，缺项、失败、任务名重复均阻塞', () => {
  const jobs = ['changes', 'verify', 'verify-shard-2', 'game-starter', 'game (alpha)', 'gate'].map(
    (name) => ({
      name,
      conclusion: 'success',
    }),
  )
  const mixed = { ...risky, platform: true }
  assert(completeChecks(mixed, jobs))
  for (const job of jobs) {
    assert(
      !completeChecks(
        mixed,
        jobs.filter((x) => x !== job),
      ),
    )
    assert(!completeChecks(mixed, [...jobs, job]))
    assert(
      !completeChecks(
        mixed,
        jobs.map((x) => (x === job ? { ...x, conclusion: 'skipped' } : x)),
      ),
    )
  }
  assert(
    completeChecks(
      platform,
      jobs.filter((x) => !x.name.includes('(')),
    ),
  )
  assert(
    completeChecks(
      risky,
      jobs.filter((x) => !['verify', 'verify-shard-2', 'game-starter'].includes(x.name)),
    ),
  )
})

test('同一人复审可解除其旧反对票，其他人的反对、撤票或后续再次反对仍会阻塞', () => {
  const pr = { ...branch, user: { id: 99 } }
  const earlier = { ...vote, commit_id: 'old', state: 'CHANGES_REQUESTED' }
  const comment = { ...vote, state: 'COMMENTED' }
  const dismissed = { ...vote, state: 'DISMISSED' }
  const check = (reviews, trusted = false) => policyAllows({ pr, change: platform, trusted, reviews })
  for (const trusted of [true, false]) {
    assert(check([earlier, vote, comment], trusted))
    assert(check([dismissed, vote], trusted))
    assert(!check([earlier, comment], trusted))
    assert(!check([{ ...earlier, user: { id: 77 } }, vote], trusted))
    assert(!check([earlier, vote, dismissed], trusted))
    assert(!check([earlier, vote, { ...vote, state: 'CHANGES_REQUESTED' }], trusted))
    assert(!check(Array(100).fill(vote), trusted))
  }
})

test('撤销所有者批准和要求修改触发重审，其他成员的票无法取代所有者', () => {
  const signal = readFileSync(new URL('../.github/workflows/member-signal.yml', import.meta.url), 'utf8')
  assert.match(signal, /types: \[submitted, dismissed\]/)
  assert.match(signal, /github.event.action == 'dismissed'/)
  assert.match(signal, /github.event.review.state == 'changes_requested'/)
  const pr = { ...branch, user: { id: 99 } }
  const member = { ...vote, user: { ...owner, id: 7 } }
  const check = (reviews) => policyAllows({ pr, change: platform, trusted: false, reviews })
  assert(check([vote, member]))
  assert(!check([{ ...vote, state: 'DISMISSED' }, member]))
  assert(!check([vote, member, { ...vote, state: 'CHANGES_REQUESTED' }]))
  assert(!check([member]))
})

const base = 'b'.repeat(40)
const head = branch.head.sha
const pr = { ...branch, user: owner, base: { ...branch.base, sha: base } }
const env = { GITHUB_REF: 'refs/heads/main', GITHUB_SHA: base, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: '392' }
const build = {
  event: 'pull_request',
  path: '.github/workflows/verify.yml',
  id: 427,
  actor: owner,
  repository,
  head_repository: repository,
  head_branch: pr.head.ref,
  head_sha: head,
  conclusion: 'success',
  pull_requests: [{ number: pr.number }],
}
const signal = { event: 'issue_comment', number: pr.number }
const bot = { id: 199175422, type: 'Bot', login: 'chatgpt-codex-connector[bot]' }
const summary = (patch = {}) => {
  const data = {
    code_review: {
      commit_sha: head,
      status: 'completed',
      has_any_findings: false,
      has_unresolved_findings: false,
      ...patch,
    },
    security_review: { status: null },
  }
  return {
    user: bot,
    body:
      '<!-- codex-pull-request-review-summary -->\n<!-- codex-review-state:v1 ' +
      JSON.stringify(data) +
      ' -->',
  }
}
const jobs = ['changes', 'verify', 'verify-shard-2', 'game-starter', 'gate'].map((name) => ({
  name,
  conclusion: 'success',
}))

function fixture({ runs = [build], comments = [summary()], current = pr, checks = jobs, reviews = [] } = {}) {
  const states = []
  let scopes = 0,
    reads = 0,
    pulls = 0
  const request = async (path, method, data) => {
    if (method) {
      assert.equal(method, 'POST')
      assert.equal(path, 'statuses/' + head)
      assert.equal(data.context, 'nan-review')
      states.push(data.state)
      return
    }
    if (path === 'pulls/5') return pulls++ ? current : pr
    if (path === 'actions/runs/427') return build
    if (path === 'actions/workflows/verify.yml/runs?event=pull_request&head_sha=' + head)
      return { workflow_runs: runs }
    if (path === 'issues/5/comments?per_page=100') return [comments[Math.min(reads++, comments.length - 1)]]
    if (path === 'actions/runs/427/jobs?per_page=100') return { jobs: checks }
    if (path === 'pulls/5/reviews?per_page=100') return reviews
    if (path === 'collaborators/owner/permission') return { user: owner, permission: 'write' }
    throw Error('Unexpected request: ' + path)
  }
  const scope = async () => {
    scopes++
    return { change: platform, behind: false }
  }
  return {
    run: (event) => evaluate(event, request, env, scope),
    request,
    states,
    counts: () => [reads, scopes],
  }
}

test('官方摘要事件只提供 PR 号，拒绝普通议题、伪造身份、无关内容和错误操作', () => {
  const issue = { pull_request: {}, number: 5, state: 'open' }
  const event = { action: 'edited', issue, comment: summary() }
  assert.equal(codexSignal(event), 5)
  assert.equal(codexSignal({ ...event, action: 'created' }), 5)
  for (const patch of [
    { action: 'deleted' },
    { issue: { ...issue, state: 'closed' } },
    { issue: { ...issue, pull_request: null } },
    { issue: { ...issue, number: '../5' } },
    { comment: { ...summary(), body: 'approved' } },
    ...[{ id: 42 }, { type: 'User' }, { login: 'other' }].map((u) => ({
      comment: { ...summary(), user: { ...bot, ...u } },
    })),
  ])
    assert.equal(codexSignal({ ...event, ...patch }), undefined)
})

test('CI 先完成只读一次摘要，不检出 PR 或等待，回执到达后重新核对构建和批准', async () => {
  for (const update of [{ status: 'running' }, { commit_sha: base }]) {
    const pending = fixture({ comments: [summary(update)] })
    assert.equal(await pending.run(build), false)
    assert.deepEqual(pending.states, ['pending'])
    assert.deepEqual(pending.counts(), [1, 0])
  }
  const ready = fixture()
  const result = await ready.run(signal)
  assert.deepEqual(result, { build: '5:' + head + ':427', member: false })
  assert.deepEqual(ready.counts(), [2, 1])
  assert.deepEqual(ready.states, ['pending', 'success'])
  assert.deepEqual(await approvedBuild({ ...env, POLICY_BUILD: result.build }, ready.request), {
    pr,
    run: build,
  })
})

test('摘要先到时不覆盖在途或失败的新 CI，也不借用旧构建，CI 完成后可继续', async () => {
  for (const conclusion of [null, 'failure', 'cancelled', 'action_required']) {
    const early = fixture({ runs: [{ ...build, id: 428, conclusion }, build] })
    assert.equal(await early.run(signal), false)
    assert.deepEqual(early.states, [])
    assert.deepEqual(early.counts(), [0, 0])
  }
  assert.equal((await fixture().run(build)).build, '5:' + head + ':427')
  for (const patch of [
    { event: 'push' },
    { path: 'elsewhere' },
    { head_branch: 'other' },
    { head_sha: base },
    { head_repository: { full_name: 'other/repo' } },
    { pull_requests: [{ number: 9 }] },
  ]) {
    const f = fixture({ runs: [{ ...build, ...patch }] })
    assert.equal(await f.run(signal), false)
    assert.deepEqual(f.states, [])
  }
  const lookup = (pulls) => async (path) =>
    path.startsWith('commits/') ? pulls : { workflow_runs: [{ ...build, pull_requests: [] }] }
  assert.equal((await latestBuild(pr, lookup([pr]))).id, 427)
  assert.equal(await latestBuild(pr, lookup([pr, { ...pr, number: 6 }])), undefined)
})

test('重复事件仍重新验证，不接受回执中的批准、缺失分组、复审变化、撤票或推送竞争', async () => {
  const found = summary({ has_any_findings: true, has_unresolved_findings: true })
  for (const opts of [
    { comments: [found] },
    { comments: [summary(), found] },
    { checks: jobs.filter((j) => j.name !== 'verify-shard-2') },
    { current: { ...pr, head: { ...pr.head, sha: base } } },
    { reviews: [{ ...vote, state: 'DISMISSED' }] },
  ]) {
    const f = fixture(opts)
    assert.equal(await f.run({ ...signal, approved: true, body: summary().body }), false)
    assert.deepEqual(f.states, ['pending', 'failure'])
  }
  const dismissed = fixture({ runs: [] })
  assert.equal(
    await dismissed.run({
      ...build,
      event: 'pull_request_review',
      path: '.github/workflows/member-signal.yml',
    }),
    false,
  )
  assert.deepEqual(dismissed.states, ['pending', 'failure'])
  const args = { ...env, POLICY_BUILD: '5:' + head + ':427' }
  for (const [live, ci] of [
    [{ ...pr, state: 'closed' }, build],
    [{ ...pr, labels: [{ name: 'manual-review' }] }, build],
    [{ ...pr, head: { ...pr.head, sha: base } }, build],
    [pr, { ...build, conclusion: 'failure' }],
    [pr, { ...build, id: 428 }],
    [pr, { ...build, pull_requests: [{ number: 6 }] }],
  ])
    assert.equal(
      await approvedBuild(args, async (path) => (path.startsWith('pulls/') ? live : ci)),
      undefined,
    )
  await assert.rejects(approvedBuild({ ...args, POLICY_BUILD: '5:main:427' }), /Invalid policy/)
})
