import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { verifyGameManifest } from '../tools/delivery/manifest.js'

const starter = (file) =>
  JSON.parse(readFileSync('.agents/skills/nan-tabletop-integration/assets/starter/' + file, 'utf8'))
const declared = starter('game.json')
const preview = starter('preview.json')
const release = { ...declared, theme: preview.theme }

test('签发器校验官方模板从 preview.json 写入的主题，兼容直接声明和无主题清单', () => {
  assert(!Object.hasOwn(declared, 'theme'))
  assert(preview.theme)
  verifyGameManifest(release, declared, () => preview)
  verifyGameManifest({ ...declared, theme: 'cards' }, declared, () => ({ theme: 'cards', port: 1234 }))
  verifyGameManifest(release, release, () => assert.fail('unexpected preview read'))
  verifyGameManifest(declared, declared, () => assert.fail('unexpected preview read'))
})

test('拒绝未声明的主题、显式主题冲突、预览不符和其他清单差异', () => {
  const actual = { ...declared, theme: 'cards' }
  assert.throws(() => verifyGameManifest(actual, declared, () => ({})))
  assert.throws(() => verifyGameManifest(actual, declared, () => ({ theme: 'stones' })))
  assert.throws(() => verifyGameManifest(actual, { ...declared, theme: 'stones' }, () => actual))
  assert.throws(() => verifyGameManifest(declared, actual, () => actual))
  for (const patch of [{ id: 'another-game' }, { version: '99.0.0' }, { driver: 'other' }, { extra: 1 }])
    assert.throws(() => verifyGameManifest({ ...actual, ...patch }, declared, () => actual))
})
