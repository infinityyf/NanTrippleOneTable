// Local Chrome, isolated platform + synthetic game, no Feishu requests.
import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { platform } from '../server/app.js'
import { seed, createRoom } from './voice-lab.js'
import { openFeedback } from '../server/feedback-store.js'
import { cleanImage } from '../deploy/feedback/service.mjs'

// Synthetic 320 × 240 orange HEIC, created with pillow-heif.
const heic = Buffer.from(
  'AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAVZtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAABegABAAAAAAAAAHMAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAAA5waXRtAAAAAAABAAAA1mlwcnAAAAC3aXBjbwAAAHhodmNDAQNwAAAAkAAAAAAAPPAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAPLoCQGEAAQArQgEBA3AAAAMAkAAAAwAAAwA8oAoIDxZbqSSmubgIaDAgAAADAyAAAAMAIWIAAQAHRAHBcrBiQAAAABNjb2xybmNseAABAA0ABoAAAAAUaXNwZQAAAAAAAAFAAAAA8AAAABBwaXhpAAAAAAMICAgAAAAXaXBtYQAAAAAAAAABAAEEgQIDBAAAAHttZGF0AAAAbygBrwTyGlUSgEEyacv/w+////55F3ZfxC2JPRxgzsYM5OKdCKEOqUAAAAMAAAeUAGVS9UoAAAMAAAMAAAMAAAMAABpwAAADAAADAAADAAADAAADAABfQAAAAwAAAwAAAwAAAwAAAwAAAwAAAwADHg==',
  'base64',
)
const ffmpeg = process.env.NAN_FEEDBACK_FFMPEG
function sample(format) {
  return execFileSync(
    ffmpeg,
    [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=320x240:rate=16:duration=3',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+empty_moov+frag_keyframe',
      '-f',
      format,
      'pipe:1',
    ],
    { windowsHide: true },
  )
}

await mkdir('output/playwright', { recursive: true })
const dir = await mkdtemp('output/playwright/inbox-')
const path = dir + '/queue.sqlite'
const app = platform({ path: ':memory:', feedback: { path, motion: true }, port: 15965, gamePort: 15966 })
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
    page.on('console', (m) => {
      if (m.type() === 'error') console.error(m.text())
    })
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
      await page.getByText('每条反馈最多附两个附件').waitFor()
      await input.setInputFiles([shot, shot])
      const remove = page.getByRole('button', { name: '移除图片 2' })
      await remove.waitFor()
      await remove.click()
      await page.getByText(/仅静态图/).waitFor()
      if (view === 'lobby') {
        await input.setInputFiles({ name: 'cover.heic', mimeType: 'image/heic', buffer: heic })
        await remove.waitFor({ timeout: 25000 })
        assert.equal(
          await page
            .locator('.feedback-photos img')
            .last()
            .evaluate((img) => img.naturalWidth),
          320,
        )
        await remove.click()
        // Generate a real PNG above the old 8 MiB limit and paste it into the form.
        const inputSize = await page.locator('textarea').evaluate(async (el) => {
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = 1800
          const ctx = canvas.getContext('2d')
          const pixels = ctx.createImageData(1800, 1800)
          for (let i = 0; i < pixels.data.length; i += 65536)
            crypto.getRandomValues(pixels.data.subarray(i, i + 65536))
          ctx.putImageData(pixels, 0, 0)
          const blob = await new Promise((resolve) => canvas.toBlob(resolve))
          const clipboardData = new DataTransfer()
          clipboardData.items.add(new File([blob], 'large.png', { type: blob.type }))
          el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }))
          return blob.size
        })
        assert(inputSize > 8 * 1024 ** 2)
        await remove.waitFor()
        console.log('large PNG bytes', inputSize)
      } else if (ffmpeg) {
        const video = sample('mp4')
        const cover = await page.screenshot({ type: 'jpeg' })
        const embedded = (bytes) => ({
          name: 'motion.jpg',
          mimeType: 'image/jpeg',
          buffer: Buffer.concat([cover, bytes]),
        })
        await input.setInputFiles(embedded(video.subarray(0, 100)))
        await page.getByText(/动态部分无法解码/).waitFor()
        await remove.click()
        await input.setInputFiles({ name: 'live.mov', mimeType: 'video/quicktime', buffer: sample('mov') })
        await page.getByAltText('实况预览').waitFor()
        await remove.click()
        await input.setInputFiles(embedded(video))
        await page.getByAltText('实况预览').waitFor()
      }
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
  assert.equal(job.pictures.length, 2)
  assert(job.pictures.every((p) => p.jpeg.length <= 262144))
  console.log('compressed PNG bytes', job.pictures[1].jpeg.length)
  assert.equal(job.payload.page, '大厅')
  assert.equal(job.payload.category, 'performance')
  const game = db.next()
  assert.equal(game.payload.matchId, match.matchId)
  if (ffmpeg) {
    assert.deepEqual(game.payload.motionMs, [0, 3000])
    const sheet = game.pictures[1].jpeg
    const video = cleanImage(sheet, 3000)
    assert(sheet.length <= 262144 && video.length <= 262144)
    const decoded = execFileSync(ffmpeg, ['-loglevel', 'error', '-i', 'pipe:0', '-f', 'framemd5', 'pipe:1'], {
      input: video,
      windowsHide: true,
      encoding: 'utf8',
    })
    const frames = decoded.split('\n').filter((s) => s.startsWith('0,'))
    assert.equal(frames.length, 16)
    assert(new Set(frames.map((s) => s.split(',').at(-1))).size > 8)
    console.log('motion sheet and MP4 bytes', sheet.length, video.length)
  }
  assert.equal(db.next().payload.matchId, match.matchId)
  db.close()
  assert.deepEqual(errors, [])
  console.log(
    'feedback: desktop, drag, mobile, landscape, observer, HEIC, paste, PNG, text and persistent outbox passed',
  )
} finally {
  await browser.close()
  await app.close()
  if (dir.startsWith('output/playwright/inbox-')) await rm(dir, { recursive: true, force: true })
}
