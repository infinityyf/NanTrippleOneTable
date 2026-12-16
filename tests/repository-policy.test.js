import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { completeChecks, policyAllows } from '../.github/author-policy.mjs'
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
test('全仓库批准只适用于两个有当前写权限的本仓库账号和准确的构建', async () => {
  for (const id of [23354228, 38678895, 99]) {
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
  const jobs = ['changes', 'verify', 'game-starter', 'game (alpha)', 'gate'].map((name) => ({
    name,
    conclusion: 'success',
  }))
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
      jobs.filter((x) => !['verify', 'game-starter'].includes(x.name)),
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
