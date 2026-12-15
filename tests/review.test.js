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
