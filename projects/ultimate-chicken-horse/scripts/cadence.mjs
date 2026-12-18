// Isolate a slow animation clock from network delivery, without using a live account.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { setTimeout as sleep } from 'node:timers/promises'
process.env.PORT = '29247'
const { server, ws } = await import('../preview.js')
const browser = await chromium.launch({ channel: process.env.BROWSER || 'chrome' })
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 2552, height: 1210 } })
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(9000)
  await page.routeWebSocket('**/*', (socket) => {
    const host = socket.connectToServer()
    socket.onMessage((m) => setTimeout(() => host.send(m), 85))
    host.onMessage((m) => setTimeout(() => socket.send(m), 85))
  })
  await page.addInitScript(() => {
    if (window === window.parent) return
    const frame = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (cb) =>
      window.slowFrames ? setTimeout(() => cb(performance.now()), 420) : frame(cb)
    const proto = CanvasRenderingContext2D.prototype
    const draw = proto.drawImage,
      label = proto.fillText
    let pose
    window.motion = []
    window.keys = []
    window.addEventListener(
      'keydown',
      (e) => {
        if (!e.repeat) window.keys.push([e.timeStamp, e.code])
      },
      true,
    )
    proto.drawImage = function (pic, ...args) {
      if (this.canvas.id === 'stage' && args.length === 4 && args[0] < 0 && args[3] === 1.85) {
        const m = this.getTransform()
        pose = [performance.now(), (m.e * 36) / this.canvas.width, (m.f * 36) / this.canvas.width]
      }
      return draw.call(this, pic, ...args)
    }
    proto.fillText = function (text, ...args) {
      if (this.canvas.id === 'stage' && text === '我' && pose) window.motion.push(pose)
      return label.call(this, text, ...args)
    }
  })
  await page.goto('http://127.0.0.1:29247/?n=3&human=1&room=' + crypto.randomUUID())
  const ui = page.frameLocator('iframe'),
    el = (sel) => ui.locator(sel)
  await el('#go').click()
  await el('.card').first().click()
  await el('#skip').click()
  await el('#tools').getByText(/跳跃/).waitFor()
  await el('#digit').waitFor({ state: 'detached' })
  await el('#stage').click()
  await page.keyboard.press('i')
  const game = page.frames()[1]
  for (const slow of [false, true]) {
    await game.evaluate((s) => {
      window.slowFrames = s
      window.keys = []
      window.motion = []
    }, slow)
    await sleep(600)
    for (const [key, delay] of [
      ['Space', 0],
      ['Space', 115],
      ['d', 120],
      ['a', 120],
      ['Space', 5],
      ['Space', 180],
      ['Space', 0],
      ['Space', 130],
    ]) {
      await page.keyboard.press(key, { delay })
      await sleep(925)
    }
    const times = await game.evaluate(() =>
      window.keys.map(([at, key]) => {
        const start = window.motion.findLast((p) => p[0] < at)
        const end = window.motion.find(
          (p) =>
            p[0] >= at &&
            p[0] < at + 850 &&
            start &&
            (key === 'Space'
              ? p[2] < start[2] - 0.002
              : (p[1] - start[1]) * (key === 'KeyA' ? -1 : 1) > 0.002),
        )
        return end ? +(end[0] - at).toFixed(1) : null
      }),
    )
    console.log({ slow, times, stats: await el('#timing').innerText() })
    assert.equal(times.length, 8)
    assert.ok(
      times.every((ms) => ms != null && ms < 100),
      'slow or missing local sprite response',
    )
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  ws.close()
  server.close()
}
