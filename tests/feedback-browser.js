// Local Chrome, isolated platform + synthetic game, no Feishu requests.
import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { platform } from '../server/app.js'
import { seed, createRoom } from './voice-lab.js'
import { openFeedback } from '../server/feedback-store.js'

await mkdir('output/playwright', { recursive: true })
const dir = await mkdtemp('output/playwright/inbox-')
const path = dir + '/queue.sqlite'
const app = platform({ path: ':memory:', feedback: { path }, port: 15965, gamePort: 15966 })
const browser = await chromium.launch({ channel: 'chrome' })
const errors = []
try {
  seed(app.db)
  await app.start()
  const { users, match } = await createRoom(app, 2, 'report', 1)
  for (const [index, view] of ['lobby', 'game', 'observer'].entries()) {
    const mobile = index !== 0
    const page = await browser.newPage({
      isMobile: mobile,
      hasTouch: mobile,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 820 },
    })
    page.setDefaultTimeout(7000)
    page.on('pageerror', (e) => errors.push(e.message))
    await page
      .context()
      .addCookies([{ name: 'nan_session', value: users[index].cookie.split('=')[1], url: app.origin }])
    await page.goto(app.origin + (mobile ? '/play/' + match.matchId : ''))
    if (mobile) await page.locator('iframe').waitFor()
    const button = page.getByRole('button', { name: '意见反馈' })
    await button.waitFor()
    if (!mobile) {
      const rect = await button.boundingBox()
      await page.mouse.move(rect.x + 10, rect.y + 18)
      await page.mouse.down()
      await page.mouse.move(20, 400, { steps: 8 })
      await page.mouse.up()
      await page.locator('.feedback-tab.left').waitFor()
      assert.equal(await page.locator('dialog').count(), 0)
    }
    const screenshot = await page.screenshot({ type: 'png' })
    const before = page.frames().at(-1)
    await button.click()
    await page.getByRole('button', { name: '卡顿掉线' }).click()
    await page.locator('textarea').fill('反馈测试，第一行\n第二行')
    const input = page.locator('.feedback-form input[type=file]')
    const shot = { name: 'test.png', mimeType: 'image/png', buffer: screenshot }
    if (view !== 'observer') {
      await input.setInputFiles([shot, shot, shot])
      await page.getByText('每条反馈最多附两张图片').waitFor()
      await input.setInputFiles([shot, shot])
      const remove = page.getByRole('button', { name: '移除图片 2' })
      await remove.waitFor()
      await remove.click()
    }
    assert(await page.locator('dialog').evaluate((d) => d.scrollWidth <= d.clientWidth))
    await page.screenshot({ path: 'output/playwright/feedback-' + view + '.png' })
    if (view === 'game') {
      await page.setViewportSize({ width: 844, height: 390 })
      await page.screenshot({ path: 'output/playwright/feedback-landscape.png' })
    }
    const response = page.waitForResponse((r) => r.url().includes('/api/v1/feedback'))
    await page.getByRole('button', { name: '提交反馈' }).click()
    const result = await response
    assert.equal(result.status(), 200, await result.text())
    await page.getByText(/^FB-/).waitFor()
    await page.locator('.feedback-receipt button').click()
    assert.equal(page.frames().at(-1), before)
    await page.close()
  }
  const db = openFeedback(path)
  assert.equal(db.stats().pending, 3)
  const job = db.next()
  assert(job.pictures.length === 1)
  assert.equal(job.payload.page, '大厅')
  assert.equal(job.payload.category, 'performance')
  assert.equal(db.next().payload.matchId, match.matchId)
  assert.equal(db.next().payload.matchId, match.matchId)
  db.close()
  assert.deepEqual(errors, [])
  console.log('feedback: desktop, drag, mobile, landscape, observer, JPEG, text and persistent outbox passed')
} finally {
  await browser.close()
  await app.close()
  if (dir.startsWith('output/playwright/inbox-')) await rm(dir, { recursive: true, force: true })
}
