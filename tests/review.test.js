import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classify } from '../.github/review.mjs'
const file = (path, body = '', old = '', mode = '100644') => ({
  path,
  mode,
  previousMode: '100644',
  read: (prev) => Buffer.from(prev ? old : body),
})
const game = { version: '1.0.0', id: 'test-game' }
const meta = ['game.json', 'package.json', 'package-lock.json'].map((p) => {
  const text = JSON.stringify(
    p === 'package-lock.json' ? { version: '1.0.0', packages: { '': { version: '1.0.0' } } } : game,
  )
  return file(p, text.replaceAll('1.0.0', '1.0.1'), text)
})
const auto = (files, known = true) => classify(files, game, known) === 'auto'
test('仅授权单项目的说明和受限样式或媒体可自动审核', () => {
  assert(auto([file('README.md', '说明')]))
  assert(!auto([file('README.md')], false))
  assert(auto([...meta, file('game.css', 'body {color:red}')]))
  assert(auto([...meta, file('resources/play/illustration.webp', 'RIFF....WEBP')]))
  assert(!auto([...meta, file('resources/boot/cover.webp', 'RIFF....WEBP')]))
  for (const f of [
    file('rules.js'),
    file('game.css', '@import "https://example.org"'),
    file('game.css', 'a{background:url(x)}'),
    file('README.md', '', '', '120000'),
    file('resources/play/new.webp', 'invalid'),
    file('AGENTS.md'),
    file('scripts/test.js'),
  ])
    assert(!auto([...meta, f]))
  assert(!auto([file('game.css')]))
  assert(
    !auto([
      ...meta.slice(0, 2),
      file(
        'package-lock.json',
        '{"version":"1.0.1","packages":{"":{"version":"1.0.1"}},"dep":1}',
        '{"version":"1.0.0","packages":{"":{"version":"1.0.0"}}}',
      ),
      file('game.css'),
    ]),
  )
})

import { decide, risk } from '../.github/publish-policy.mjs'
test('新游戏要求一位当前成员批准最新提交，不接受自己、过期票、普通用户或机器人', () => {
  const pr = {
    user: { id: 9 },
    base: { ref: 'main', repo: { owner: { id: 1 } } },
    head: { sha: 'new' },
    labels: [],
  }
  const review = (id, commit_id = 'new', state = 'APPROVED') => ({
    user: { id, type: 'User' },
    state,
    commit_id,
  })
  const perms = new Map([
    [1, 'admin'],
    [2, 'write'],
    [3, 'read'],
    [9, 'write'],
  ])
  assert.equal(decide(pr, [review(2)], perms, false), 2)
  assert.equal(decide(pr, [review(2)], perms, true), null)
  assert.equal(decide(pr, [review(1)], perms, true), 1)
  for (const rs of [
    [review(9)],
    [review(3)],
    [review(2, 'old')],
    [review(2), review(2, 'new', 'DISMISSED')],
    [review(2), review(1, 'new', 'CHANGES_REQUESTED')],
  ])
    assert.equal(decide(pr, rs, perms, false), null)
})
test('模板依赖可做成员评审，替换锁文件或安装脚本须所有者把关', () => {
  const blank = () => ({ name: 'demo', version: '1.0.0', dependencies: { x: '1.0.0' } })
  const data = { changes: [{ path: 'game.json' }], before: null, read: blank }
  assert.equal(risk(data, blank), false)
  assert.equal(
    risk({ ...data, read: () => ({ ...blank(), scripts: { postinstall: 'unknown' } }) }, blank),
    true,
  )
  assert.equal(risk({ ...data, read: () => ({ ...blank(), dependencies: { x: '2.0.0' } }) }, blank), true)
})

import { eligible, proofOf, standardRelease, trustedBuild } from '../.github/trusted-review.mjs'
import { trustedAuthor } from '../tools/delivery/trust.js'
test('可信开发者必须持有当前写权限，PR、分支、触发人和构建均须匹配', async () => {
  const repo = 'demo/project',
    author = { id: 38678895, type: 'User', login: 'developer' }
  const pr = {
    user: author,
    number: 48,
    changed_files: 1,
    head: { sha: 'head', repo: { full_name: repo }, ref: 'feature' },
    base: { ref: 'main', repo: { full_name: repo, owner: { id: 23354228 } } },
    labels: [],
  }
  const run = {
    id: 12,
    actor: author,
    event: 'pull_request',
    head_branch: 'feature',
    head_sha: 'head',
    repository: pr.base.repo,
    head_repository: pr.head.repo,
    path: '.github/workflows/verify.yml',
    conclusion: 'success',
    pull_requests: [{ number: 48 }],
  }
  const permission = { user: author, permission: 'write' }
  const pass = (p = {}, r = {}, a = {}) =>
    eligible({ ...pr, ...p }, { ...run, ...r }, repo, { ...permission, ...a })
  assert(pass())
  assert(pass({}, { actor: { id: 23354228, type: 'User' } }))
  assert(!trustedAuthor('38678895'))
  for (const p of [
    { user: { ...author, id: 123 } },
    { draft: true },
    { head: { ...pr.head, repo: { full_name: 'fork/x' } } },
    { labels: [{ name: 'manual-review' }] },
  ])
    assert(!pass(p))
  for (const r of [
    { head_sha: 'old' },
    { head_branch: 'wrong' },
    { actor: { id: 7, type: 'User' } },
    { event: 'push' },
    { conclusion: 'failure' },
    { pull_requests: [] },
  ])
    assert(!pass({}, r))
  assert(!pass({}, {}, { permission: 'read' }))
  assert(!pass({}, {}, { user: { id: 7 } }))
  const digest = 'c'.repeat(64),
    artifacts = [{ name: 'game-proof-alpha-' + digest + '-010' }]
  const prior = { realtime: 1 }
  assert.equal(proofOf(artifacts, 'alpha', prior).digest, digest)
  assert(!proofOf(artifacts, 'beta', prior))
  assert(!proofOf(artifacts, 'alpha', {}))
  assert(!proofOf([...artifacts, ...artifacts], 'alpha', prior))
  const s = {
    id: 'alpha',
    changes: [{}],
    before: { version: '1.0.0' },
    read: () => ({ id: 'alpha', version: '1.0.1' }),
  }
  assert(standardRelease(s))
  assert(!standardRelease({ ...s, before: { version: '1.0.1' } }))
  const api = async (path) =>
    path.includes('permission')
      ? permission
      : path.includes('/jobs')
        ? { jobs: ['gate', 'game (alpha)'].map((name) => ({ name, conclusion: 'success' })) }
        : { artifacts, total_count: 1 }
  assert.equal((await trustedBuild({ pr, s, run, api, repo, prior })).digest, digest)
  assert(!(await trustedBuild({ pr: { ...pr, changed_files: 2 }, s, run, api, repo, prior })))
})
