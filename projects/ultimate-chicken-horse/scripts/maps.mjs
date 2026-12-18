import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { maps } from '../world.js'

const browser = await chromium.launch({ channel: 'chrome' })
const base = 'http://127.0.0.1:' + (process.env.PORT || 29237)
const errors = []
mkdirSync('output/playwright', { recursive: true })
try {
  const page = await browser.newPage({ viewport: { width: 864, height: 486 } })
  page.setDefaultTimeout(4000)
  page.on('pageerror', (e) => errors.push(String(e)))
  const f = (sel) => page.frameLocator('iframe').locator(sel)
  const transfers = () =>
    page.frames()[1].evaluate(() =>
      performance
        .getEntriesByType('resource')
        .filter((e) => e.name.includes('/assets/'))
        .map((e) => e.transferSize),
    )
  for (const [i, map] of maps.entries()) {
    await page.goto(base + '/?n=1&room=' + crypto.randomUUID())
    await f('#go').waitFor()
    if (i === 0) {
      await page.waitForTimeout(300)
      console.log('cold', await transfers())
      await page.reload()
      await f('#go').waitFor()
      await page.waitForTimeout(300)
      console.log('warm', await transfers())
    }
    await f('#map').click()
    await f('[data-map="' + i + '"]').click()
    await f('#map span').getByText(map.name).waitFor()
    await f('#go').click()
    await f('.card').filter({ hasText: '长木板' }).first().click()
    await f('#place').waitFor()
    await page.waitForTimeout(300)
    await page.screenshot({ path: 'output/playwright/map-' + i + '.jpg' })
    await f('#place').click()
    await f('#digit').waitFor()
    console.log(map.name, 'OK')
  }
  const id = crypto.randomUUID()
  const join = async (seat) => {
    const client = await browser.newPage()
    client.setDefaultTimeout(4500)
    client.on('pageerror', (e) => errors.push(String(e)))
    await client.goto(base + '/?n=4&human=4&room=' + id + '&seat=' + seat)
    const frame = client.frameLocator('iframe')
    await frame.locator('#lobby').waitFor()
    return frame
  }
  const players = await Promise.all([1, 2, 3, 4].map(join))
  const old = players[0]
  players[0] = await join(1)
  await old.locator('#go:disabled').waitFor()
  await players[0].locator('#go').click()
  await Promise.all(players.map((p, i) => p.locator('[data-slot="' + i + '"]').click()))
  await Promise.all(players.map((p) => p.locator('#skip').click()))
  await Promise.all(players.map((p) => p.locator('#digit').waitFor()))
  await old.locator('#digit').waitFor()
  console.log('4 seats, control handoff and synchronized countdown OK')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
