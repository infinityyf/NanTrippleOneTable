import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { buildResources } from '../sdk/resource-pack.mjs'
import { inspectCover, coverPolicy } from '../sdk/cover.mjs'

const kit = '.agents/skills/nan-tabletop-integration/'
const art = readFileSync('web/covers/gem-ateliers.webp')
test('cover policy is shared by discovery, SDK and independent starter', () => {
  assert.deepEqual(readFileSync(kit + 'assets/starter/sdk/cover.mjs'), readFileSync('sdk/cover.mjs'))
  const policy = JSON.parse(readFileSync('docs/discovery.json')).resources.cover
  for (const [key, value] of Object.entries(coverPolicy)) assert.equal(policy[key], value)
  assert.equal(policy.source, 'resources/boot/cover.webp')
  const css = readFileSync('web/app.css', 'utf8')
  for (const ratio of [policy.crop.ratio, policy.crop.narrowRatio]) assert(css.includes('aspect-ratio: ' + ratio))
  assert(css.includes('@media (max-width: ' + policy.crop.narrowMaxWidth + 'px)'))
  assert.deepEqual(inspectCover(art), { width: 960, height: 458 })
  assert.throws(() => inspectCover(Buffer.alloc(coverPolicy.maxBytes + 1)), /512 KiB/)
  assert.throws(() => inspectCover(art.subarray(0, -2)), /WebP/)
  const animation = Buffer.from(art)
  animation[20] |= 2
  assert.throws(() => inspectCover(animation), /静态/)
  const mismatch = Buffer.from(art)
  mismatch[24] ^= 1
  assert.throws(() => inspectCover(mismatch), /WebP/)
  const vp8 = art.indexOf('VP8 ', 30)
  assert.ok(vp8 > 30)
  for (const width of [600, 660, 1200, 2561]) {
    const resized = Buffer.from(art)
    resized.writeUIntLE(width - 1, 24, 3)
    resized.writeUInt16LE(width, vp8 + 14)
    assert.throws(() => inspectCover(resized), /宽/)
  }
})

test('release checker preserves old packages and compares submitted art with the built object', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'nan-cover-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const manifest = { id: 'test-cover', name: 'Cover', description: 'fixture', genre: 'test', sdk: 1, version: '1.0.0', driver: 'demo' }
  const packet = {
    manifest, format: 1, worker: 'void 0', compatibility: { saveSchema: 1, reads: [1] },
    files: { 'index.html': '<html></html>', 'client.js': 'void 0' },
    contract: { min: 1, max: 2, action: { type: 'string' }, view: { type: 'object' } },
  }
  const source = join(dir, 'resources')
  const image = join(source, coverPolicy.path)
  mkdirSync(join(source, 'boot'), { recursive: true })
  mkdirSync(join(dir, 'dist'))
  writeFileSync(join(dir, 'game.json'), JSON.stringify(manifest))
  function verify(strict = true) {
    writeFileSync(join(dir, 'dist/release.json'), JSON.stringify(packet))
    return spawnSync(process.execPath, [
      kit + 'scripts/check.mjs', dir, manifest.id, 'release', '--require-compatibility',
      ...(strict ? ['--require-cover'] : []),
    ], { encoding: 'utf8' })
  }
  assert.equal(verify(false).status, 0)
  assert.match(verify().stderr, /封面须提交/)
  writeFileSync(image, art)
  assert.match(verify().stderr, /封面须提交/)
  packet.resources = buildResources(source, join(dir, 'dist/resources'))
  const ok = verify()
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /cover 960 458/)
  const tampered = Buffer.from(art)
  tampered[tampered.length - 1] ^= 1
  writeFileSync(image, tampered)
  assert.match(verify().stderr, /原图与发布包封面不一致/)
})
