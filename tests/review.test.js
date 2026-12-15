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
