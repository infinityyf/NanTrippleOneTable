// Run after npm run build. No network outside this local test server is needed.
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { platform } from '../server/app.js'
import { bind, installSigned } from '../server/packages.js'
import { buildResources } from '../sdk/resource-pack.mjs'
import { promote, stubRule } from './promote-fixture.js'

const tmp = mkdtempDisposableSync(join(tmpdir(), 'nan-cover-'))
const app = platform({ path: join(tmp.path, 'test.db'), port: 15681, gamePort: 15682 })
const { db } = app
const input = join(tmp.path, 'input')
const files = join(tmp.path, 'files')
const browser = await chromium.launch({ channel: 'chrome' })
try {
  mkdirSync(join(input, 'boot'), { recursive: true })
  copyFileSync('web/covers/gem-ateliers.webp', join(input, 'boot/cover.webp'))
  const resources = buildResources(input, files)
  const total = 14
  for (let i = 0; i < total; i++) {
    const id = 'probe-' + i
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    bind(db, id, publicKey.export({ type: 'spki', format: 'pem' }))
    const bytes = Buffer.from(JSON.stringify({
      format: 1,
      manifest: { id, name: id, version: '1.0.0', sdk: 1, driver: 'probe', genre: 'test', description: 'test' },
      files: { 'index.html': '<html></html>', 'client.js': 'void 0' },
      resources, worker: stubRule, contract: { min: 1, max: 2, action: {}, view: {} },
    }))
    installSigned(db, id, bytes, sign(null, bytes, privateKey).toString('base64'), files)
    await promote(db, id, '1.0.0')
  }
  await app.start()
  for (const [width, height, columns] of [[1366, 820, 3], [390, 844, 1]]) {
    const page = await browser.newPage({ viewport: { width, height } })
    page.setDefaultTimeout(8000)
    const covers = []
    page.on('request', (r) => { if (r.url().includes('covers/')) covers.push(r.url()) })
    let resume
    const hold = new Promise((resolve) => { resume = resolve })
    await page.route('**/api/v1/games/status', async (route) => {
      await hold
      await route.continue()
    })
    try {
      await page.goto(app.origin, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction((n) =>
        [...document.querySelectorAll('.game')].slice(0, n).filter((el) => el.querySelector('img')?.naturalWidth).length === n,
      columns)
      assert.equal(await page.locator('.game').count(), total)
      await page.waitForTimeout(300)
      assert.equal(new Set(covers).size, covers.length)
      assert(covers.length <= columns * 2, 'too many offscreen requests')
      assert(covers.every((url) => url.includes('/game-covers/')))
      console.log(width, 'initial requests with catalog held', covers.length)
    } finally {
      resume()
    }
    await page.waitForLoadState('networkidle')
    assert.equal(new Set(covers).size, covers.length)
    const last = page.locator('.game').last()
    await last.scrollIntoViewIfNeeded()
    await last.locator('img').evaluate((img) => img.decode())
    const search = page.getByPlaceholder('搜索游戏')
    await search.fill('probe-10')
    assert.equal(await page.locator('.game').count(), 1)
    const url = await page.locator('.game img').evaluate(async (img) => {
      await img.decode()
      return img.src
    })
    assert(url.includes('/game-covers/probe-10/'))
    await page.close()

    const warm = await browser.newPage({ viewport: { width, height } })
    await warm.goto(app.origin)
    await warm.locator('.game img').first().evaluate((img) => img.decode())
    await warm.reload()
    await warm.locator('.game img').first().evaluate((img) => img.decode())
    const cached = await warm.evaluate(() =>
      performance.getEntriesByType('resource').filter((r) => r.name.includes('covers/')).map((r) => r.transferSize))
    assert(cached.length && cached.every((bytes) => bytes === 0), 'reloaded covers must use browser cache')
    await warm.close()
  }
} finally {
  await browser.close()
  await app.close()
  tmp.remove()
}
