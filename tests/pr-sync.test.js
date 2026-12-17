import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { decide, pullScope, repo, scopes } from '../.github/publish-policy.mjs'
import { readCodex } from '../.github/codex-review.mjs'
import { syncClient, synchronize, targets } from '../.github/sync-main.mjs'
import { syncBuild } from '../.github/review-event.mjs'
import { authorForSync, verifiedAuthor } from '../.github/trusted-review.mjs'

const base = '1'.repeat(40),
  head = '2'.repeat(40),
  merge = '3'.repeat(40)
const updated = '4'.repeat(40),
  tree = '5'.repeat(40)
const codex = { type: 'Bot', login: 'chatgpt-codex-connector[bot]', id: 199175422 }
const receipt = {
  user: codex,
  id: 8,
  commit_id: head,
  state: 'COMMENTED',
  body: '<!-- codex-review-receipt:v1 -->',
}
const finding = (kind) => ({
  user: codex,
  pull_request_review_id: 8,
  original_commit_id: head,
  body:
    '**<sub><sub>![' +
    kind +
    ' Badge](https://img.shields.io/badge/' +
    kind +
    '-lightgrey?style=flat)</sub></sub>  Test**\n\n<!-- codex-code-review-finding:v1 -->',
})

test('P3 only for official, complete code findings tied to the exact review and head', async () => {
  const code = {
    commit_sha: head,
    status: 'completed',
    has_any_findings: true,
    has_unresolved_findings: true,
  }
  const check = (items, reviews = [receipt], security = { status: null }) => {
    const state = JSON.stringify({ code_review: code, security_review: security })
    const summary = {
      user: codex,
      body: '<!-- codex-pull-request-review-summary -->\n<!-- codex-review-state:v1 ' + state + ' -->',
    }
    const lookup = {
      'issues/84/comments?per_page=100': [summary],
      'pulls/84/reviews?per_page=100': reviews,
      'pulls/84/reviews/8/comments?per_page=100': items,
    }
    return readCodex(async (url) => lookup[url], { number: 84, head: { sha: head } })
  }
  const p3 = finding('P3')
  assert.equal(await check([p3, p3]), 'passed')
  for (const level of ['P0', 'P1', 'P2', 'P4', 'unknown'])
    assert.equal(await check([p3, finding(level)]), 'findings')
  assert.equal(await check([p3], [receipt], code), 'findings')
  for (const rows of [
    [],
    Array(100).fill(p3),
    [{ ...p3, user: { ...codex, id: 1 } }],
    [{ ...p3, original_commit_id: base }],
    [{ ...p3, pull_request_review_id: 9 }],
    [{ ...p3, in_reply_to_id: 6 }],
    [{ ...p3, body: 'fake ' + p3.body }],
    [{ ...p3, body: p3.body + '\n' + finding('P2').body }],
  ])
    assert.equal(await check(rows), 'findings')
  for (const reviews of [
    [],
    [{ ...receipt, commit_id: base }],
    [{ ...receipt, state: 'DISMISSED' }],
    [{ ...receipt, body: 'not a receipt' }],
    Array(100).fill(receipt),
  ])
    assert.equal(await check([p3], reviews), 'findings')
})

test('PR #82 regression: 45 platform changes, not 215 files and five games', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'nan-scope-'))
  const previous = process.env.GIT_OBJECT_DIRECTORY
  process.env.GIT_OBJECT_DIRECTORY = dir
  t.after(() => {
    if (previous === undefined) delete process.env.GIT_OBJECT_DIRECTORY
    else process.env.GIT_OBJECT_DIRECTORY = previous
    rmSync(dir, { recursive: true, force: true })
  })
  const git = (command, input) => execFileSync('git', [command], { input, encoding: 'utf8' }).trim()
  const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { input: 'ok', encoding: 'utf8' }).trim()
  const treeOf = (files) =>
    git(
      'mktree',
      files
        .map(([key, id]) => (id ? '040000 tree ' + id : '100644 blob ' + blob) + '\t' + key + '\n')
        .join(''),
    )
  const files = (n) => Array.from({ length: n }, (_, i) => ['file' + i])
  const projects = treeOf([3, 3, 145, 17, 1].map((n, i) => ['game-' + i, treeOf(files(n))]))
  const main = treeOf([['projects', projects], ['.imgbotconfig']])
  const prHead = treeOf(files(45)),
    common = treeOf([])
  const wrong = scopes(main, prHead)
  assert.equal(wrong.fileCount, 215)
  assert.equal(wrong.games.length, 5)
  const api = async (path) => {
    assert.equal(path, 'compare/' + main + '...' + prHead + '?per_page=1')
    return { base_commit: { sha: main }, merge_base_commit: { sha: common }, behind_by: 2 }
  }
  const { change, behind } = await pullScope(main, prHead, api, (...args) => {
    if (args[0] === 'fetch') assert.equal(args.at(-1), common)
    return common
  })
  assert(behind && change.platform)
  assert.equal(change.fileCount, 45)
  assert.deepEqual(change.games, [])
  await assert.rejects(
    pullScope(main, prHead, api, () => main),
    /Merge base changed/,
  )
})

const user = { type: 'User', id: 38678895, login: 'author' }
const repository = { full_name: repo, owner: { id: 23354228 } }
const pr = {
  number: 82,
  state: 'open',
  draft: false,
  labels: [],
  user,
  mergeable: true,
  merge_commit_sha: merge,
  head: { ref: 'work', sha: head, repo: repository },
  base: { ref: 'main', sha: base, repo: repository },
}
const run = {
  repository,
  head_repository: repository,
  head_sha: head,
  head_branch: 'work',
  event: 'pull_request',
  path: '.github/workflows/verify.yml',
  conclusion: 'success',
  actor: user,
  pull_requests: [{ number: 82 }],
}
const pair = (a, b) => ({ parents: [{ sha: a }, { sha: b }], tree: { sha: tree } })
function simulation(changes = {}, state = {}) {
  const values = {
    ['compare/' + base + '...' + head + '?per_page=1']: { ahead_by: 1, behind_by: 4 },
    'collaborators/author/permission': { user, permission: 'write' },
    ['git/commits/' + merge]: pair(base, head),
    ['git/commits/' + updated]: pair(head, base),
    'pulls/82/reviews?per_page=100': [],
    ['actions/workflows/verify.yml/runs?event=pull_request&head_sha=' + head]: { workflow_runs: [run] },
    'git/ref/heads/main': { object: { sha: base } },
    ...changes,
  }
  return async (path, method, body) => {
    if (path === 'pulls/82/update-branch') {
      assert.equal(method, 'PUT')
      assert.deepEqual(body, { expected_head_sha: head })
      assert(!state.written)
      state.written = true
      return {}
    }
    if (path === 'pulls/82' && state.written) return { ...pr, head: { ...pr.head, sha: updated } }
    if (path === 'pulls/82' && !values[path]) return pr
    assert(Object.hasOwn(values, path), path)
    return values[path]
  }
}
const syncBot = { type: 'Bot', id: 370150436, login: 'nan-table-pr-sync[bot]' }
test('Only the selected branch update can use the installation token', async () => {
  const env = {
    SYNC_TOKEN: 'installation',
    GH_TOKEN: 'read-only',
    SYNC_APP: 'nan-table-pr-sync',
    SYNC_INSTALLATION: '193938195',
  }
  const mock = simulation()
  const writes = []
  const client = syncClient(82, env, (path, method, body, token) => {
    if (method === 'PUT') writes.push([path, token])
    else assert.equal(token, undefined)
    return mock(path, method, body)
  })
  assert.equal(await synchronize(82, base, client, async () => {}), 'sync-82-' + updated)
  assert.deepEqual(writes, [['pulls/82/update-branch', env.SYNC_TOKEN]])
  const body = { expected_head_sha: head }
  for (const path of ['pulls/82/merge', 'pulls/83/update-branch', 'pulls/82/reviews'])
    assert.throws(() => client(path, 'PUT', body), /Unexpected sync/)
  assert.throws(() => client('pulls/82/update-branch', 'POST', body), /Unexpected sync/)
  assert.throws(() => client('pulls/82/update-branch', 'PUT', {}), /Unexpected sync/)
  for (const patch of [
    { SYNC_TOKEN: '' },
    { SYNC_TOKEN: env.GH_TOKEN },
    { SYNC_APP: 'other' },
    { SYNC_INSTALLATION: '1' },
  ])
    assert.throws(() => syncClient(82, { ...env, ...patch }), /Invalid nan-pr-sync/)
})
test('Sync only clean, active, same-repository PRs and attest the exact GitHub merge tree', async () => {
  const skip = async () => {}
  const blocked = [
    { draft: true },
    { state: 'closed' },
    { labels: [{ name: 'manual-review' }] },
    { head: { ...pr.head, ref: 'main' } },
    { head: { ...pr.head, repo: { full_name: 'fork/other' } } },
  ]
  assert.deepEqual(
    await targets(async () => [pr, ...blocked.map((b, i) => ({ ...pr, ...b, number: i + 1 }))]),
    [82],
  )
  assert.equal(await synchronize(82, base, simulation(), skip), 'sync-82-' + updated)
  const stale = simulation({
    'pulls/82': { ...pr, base: { ...pr.base, sha: tree } },
    ['git/commits/' + merge]: pair(tree, head),
  })
  let recomputed = false
  assert.equal(
    await synchronize(82, base, stale, skip, () => {
      recomputed = true
      return tree
    }),
    'sync-82-' + updated,
  )
  assert(recomputed)
  for (const c of [...blocked, { mergeable: false }, { mergeable: null }]) {
    const state = {}
    await synchronize(82, base, simulation({ 'pulls/82': { ...pr, ...c } }, state), skip)
    assert(!state.written)
  }
  for (const patch of [
    { 'git/ref/heads/main': { object: { sha: head } } },
    { 'pulls/82/reviews?per_page=100': [{ state: 'CHANGES_REQUESTED', user }] },
    { ['git/commits/' + merge]: pair(head, base) },
    { ['compare/' + base + '...' + head + '?per_page=1']: { behind_by: 0 } },
    { 'collaborators/author/permission': { user, permission: 'read' } },
  ]) {
    const state = {}
    await synchronize(82, base, simulation(patch, state), skip)
    assert(!state.written)
  }
  for (const commit of [pair(base, head), { ...pair(head, base), tree: { sha: base } }]) {
    const result = await synchronize(82, base, simulation({ ['git/commits/' + updated]: commit }), skip)
    assert(!result.startsWith('sync-'))
  }
})
test('Both sync bots require protected main evidence for this exact PR and head', async () => {
  const bot = { id: 41898282, type: 'Bot', login: 'github-actions[bot]' }
  const name = 'sync-82-' + updated
  const check = (change = {}, currentBase = base, ancestor = null, actor = syncBot) =>
    (ancestor ? authorForSync : verifiedAuthor)(
      { ...pr, base: { ...pr.base, sha: currentBase }, head: { ...pr.head, sha: updated } },
      { ...run, head_sha: updated, actor },
      repo,
      simulation({
        ['actions/artifacts?name=' + name]: {
          total_count: 1,
          artifacts: [{ name, workflow_run: { id: 88 } }],
        },
        'actions/runs/88': {
          repository,
          head_repository: repository,
          path: '.github/workflows/sync-main.yml',
          head_branch: 'main',
          head_sha: base,
          event: 'workflow_run',
          conclusion: 'success',
          ...change,
        },
      }),
      ancestor,
    )
  assert(await check())
  assert(await check({}, base, null, bot), 'legacy sync can still prove its origin')
  for (const actor of [
    { ...syncBot, id: bot.id },
    { ...syncBot, login: bot.login },
    { ...syncBot, type: 'User' },
    { ...syncBot, id: 123 },
  ])
    assert(!(await check({}, base, null, actor)))
  const empty = simulation({ ['actions/artifacts?name=' + name]: { total_count: 0, artifacts: [] } })
  assert(
    !(await verifiedAuthor(
      { ...pr, head: { ...pr.head, sha: updated } },
      { ...run, head_sha: updated, actor: syncBot },
      repo,
      empty,
    )),
  )
  const vote = { user: syncBot, state: 'APPROVED', commit_id: head }
  assert.equal(decide(pr, [vote], new Map(), false, true), null, 'sync cannot approve')
  const newerMain = '6'.repeat(40)
  assert(!(await check({}, newerMain)), 'old receipt cannot approve a stale branch')
  assert(await check({}, newerMain, base), 'next sync can verify the previous main parent')
  assert(!(await check({}, newerMain, head)), 'unrelated parent cannot carry a receipt')
  for (const change of [
    { head_branch: 'feature' },
    { head_sha: head },
    { path: 'different.yml' },
    { event: 'pull_request' },
    { conclusion: 'failure' },
    { head_repository: { full_name: 'fork/other' } },
  ])
    assert(!(await check(change)))
})

test('Resuming waits for approved CI and rejects replayed, changed or non-PR builds', async () => {
  const selector = '82:' + head
  const ok = {
    ...run,
    id: 11,
    status: 'completed',
    actor: { id: 41898282, type: 'Bot', login: 'github-actions[bot]' },
  }
  const simulate =
    (builds, current = pr) =>
    async (path, method) => {
      assert.equal(method, undefined)
      if (path === 'pulls/82') return current
      assert.equal(path, 'actions/workflows/verify.yml/runs?event=pull_request&head_sha=' + head)
      return { workflow_runs: [builds.shift()] }
    }
  const waiting = { ...ok, conclusion: 'action_required' }
  const skip = async () => {}
  assert.equal(await syncBuild(selector, base, simulate([waiting, ok]), skip, 2), ok)
  const appBuild = { ...ok, actor: syncBot }
  assert.equal(await syncBuild(selector, base, simulate([appBuild])), appBuild)
  await assert.rejects(syncBuild(selector, base, simulate([waiting])), /Missing successful/)
  await assert.rejects(syncBuild('82:main', base, simulate([ok])), /Invalid/)
  assert.equal(await syncBuild(selector, head, simulate([ok])), undefined)
  assert.equal(await syncBuild(selector, base, simulate([ok], { ...pr, draft: true })), undefined)
  assert.equal(await syncBuild(selector, base, simulate([{ ...ok, conclusion: 'failure' }])), undefined)
  for (const patch of [
    { head_sha: updated },
    { actor: user },
    { event: 'push' },
    { head_branch: 'other' },
    { path: 'other.yml' },
    { head_repository: { full_name: 'fork/other' } },
    { pull_requests: [{ number: 83 }] },
  ])
    await assert.rejects(syncBuild(selector, base, simulate([{ ...ok, ...patch }])), /Missing successful/)
})

test('单个 PR 完成 CI 仅检查自身，未落后或没有新增改动时无需分配写任务', async () => {
  for (const [behind_by, ahead_by] of [
    [0, 2],
    [2, 0],
    [1, 3],
  ]) {
    const seen = []
    const request = async (path) => {
      seen.push(path)
      return path === 'pulls/82' ? pr : { behind_by, ahead_by }
    }
    assert.deepEqual(await targets(request, base, '82'), behind_by && ahead_by ? [82] : [])
    assert.deepEqual(seen, ['pulls/82', 'compare/' + base + '...' + head + '?per_page=1'])
  }
  await assert.rejects(
    targets(async () => {}, base, '82/other'),
    /Invalid PR/,
  )
  const other = { ...pr, number: 85, head: { ...pr.head, sha: updated } }
  assert.deepEqual(
    await targets(async (path) => {
      if (path.startsWith('pulls?')) return [pr, other]
      if (path.includes(updated)) throw Error('head removed')
      return { behind_by: 2, ahead_by: 1 }
    }, base),
    [82, 85],
  )
})
