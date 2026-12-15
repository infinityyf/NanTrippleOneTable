import { chromium } from 'playwright'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { resourceView } from '../sdk/resource-pack.mjs'
// Read-only acceptance outside the game frame. No account or control credentials.
const origin = new URL(process.argv[2] || 'http://127.0.0.1:16712').origin
const local = origin.startsWith('http://127.0.0.1:')
assert.ok(local || origin.startsWith('https://'))
const out = 'output/porcelain/' + (local ? 'local' : 'online')
mkdirSync('output/porcelain', { recursive: true })
const pack = JSON.parse(readFileSync('dist/release.json'))
const browser = await chromium.launch({ channel: process.env.BROWSER || 'chrome' })
try {
  const p = await browser.newPage({ viewport: { width: 1360, height: 820 } })
  const fetchOne = async (url) => {
    const r = await p.request.get(url, { timeout: 120000, maxRetries: 2 })
    assert.equal(r.status(), 200, url)
    return r
  }
  const get = async (url) => {
    for (let n = 0; ; n++) {
      try {
        return await fetchOne(url)
      } catch (e) {
        if (n === 2) throw e
        console.log('retry', new URL(url).pathname, e.name)
      }
    }
  }
  const { gameOrigin } = await (await get(origin + '/config.json')).json()
  const row = (await (await get(origin + '/api/v1/games/status')).json()).games.find(
    (g) => g.id === 'mahjong',
  )
  assert.equal(row?.mode, 'online')
  const g = row.game
  assert.equal(g.version, pack.manifest.version)
  assert.equal(g.id, pack.manifest.id)
  assert.equal(g.bot, 1)
  const entries = pack.resources.entries
  assert.equal(row.cover, entries.find((e) => e.path === 'boot/cover.webp').sha256)
  console.log(g.id, g.version, row.mode, g.bundleId, row.cover)
  const contract = await (await get(origin + '/contracts/mahjong/' + g.version + '.json')).json()
  assert.deepEqual(contract, pack.contract)
  const front = new URL(gameOrigin)
  front.hostname = g.bundleId + (front.hostname === 'localhost' ? '.game-mahjong' : '') + '.' + front.hostname
  const media = resourceView(g.id, pack.resources, gameOrigin)
  const files = {
    ...pack.files,
    'game.css': media.expand(pack.files['game.css']),
    'index.html': media.html(pack.files['index.html']),
    'config.js': media.module + 'export default ' + JSON.stringify(origin),
  }
  for (const [name, content] of Object.entries(files)) {
    const response = await get(front.origin + '/' + name)
    assert.match(response.headers()['content-security-policy'], /connect-src 'none'/)
    assert.ok((await response.text()) === content, 'bundle mismatch ' + name)
  }
  await p.goto(origin, { waitUntil: 'domcontentloaded', timeout: 90000 })
  await p.getByPlaceholder('搜索游戏').fill(g.name)
  const card = p.locator('button.game').filter({ hasText: g.name })
  await card.scrollIntoViewIfNeeded()
  assert.ok(await card.isEnabled())
  for (const [width, height, kind] of [
    [1360, 820, 'lobby'],
    [390, 844, 'mobile'],
  ]) {
    await p.setViewportSize({ width, height })
    const img = card.locator('img.art')
    await img.evaluate((i) => i.decode())
    assert.ok((await img.getAttribute('src')).includes(row.cover))
    await card.screenshot({ path: out + '-' + kind + '.png' })
  }
  const sha = (data) => createHash('sha256').update(data).digest('hex')
  assert.equal(
    sha(await (await get(origin + '/game-covers/mahjong/' + row.cover + '.webp')).body()),
    row.cover,
  )
  console.log('catalog, cover, contract, bundle and CSP verified')
  let offset = 0,
    completed = 0
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (offset < entries.length) {
        const e = entries[offset++]
        const response = await get(media.urls[e.path])
        assert.match(response.headers()['cache-control'], /immutable/)
        const bytes = await response.body()
        assert.equal(bytes.length, e.bytes)
        assert.equal(sha(bytes), e.sha256)
        if (++completed % 25 === 0) console.log(completed)
      }
    }),
  )
  assert.equal(completed, entries.length)
  console.log('immutable + SHA-256', entries.length)
} finally {
  await browser.close()
}
