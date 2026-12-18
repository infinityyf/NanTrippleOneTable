// Exercise the actual iframe, independent touch contacts and the masks received by the host.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { LEFT, RIGHT, UP, DOWN, DANCE, RUN, JUMP } from '../physics.js'
process.env.PORT = '29248'
const { server, ws, rooms } = await import('../preview.js')
const browser = await chromium.launch({ channel: process.env.BROWSER || 'chrome' })
const id = crypto.randomUUID(),
  errors = []
const page = await browser.newPage({
  viewport: { width: 390, height: 755 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2,
})
const client = await page.context().newCDPSession(page)
const el = (s) => page.frameLocator('iframe').locator(s)
const key = (n) => '[data-key="' + n + '"]'
const state = () => rooms.get(id).step.state
const actor = () => state().players[0]
page.setDefaultTimeout(5500)
page.on('pageerror', (e) => errors.push(e.message))
mkdirSync('output/playwright', { recursive: true })
async function until(fn) {
  const end = Date.now() + 3500
  while (!fn()) {
    if (Date.now() > end) throw Error('timeout ' + fn + ' in ' + state().phase + ' with keys ' + actor().keys)
    await sleep(8)
  }
}
async function snap(name) {
  await page.screenshot({ path: 'output/playwright/phone-' + name + '.jpg', quality: 95 })
}
async function fit(width, height, selectors) {
  await page.setViewportSize({ width, height })
  await page.frames()[1].waitForFunction((w) => innerWidth === w, width)
  const boxes = []
  for (const selector of selectors) {
    const b = await el(selector).boundingBox()
    assert.ok(
      b && b.x >= -1 && b.y >= -1 && b.x + b.width <= width + 1 && b.y + b.height <= height + 1,
      selector + ' outside ' + width + ' ' + JSON.stringify(b),
    )
    for (const [name, other] of boxes) {
      const overlap = (k, d) => Math.min(b[k] + b[d], other[k] + other[d]) - Math.max(b[k], other[k])
      assert.ok(
        overlap('x', 'width') < 1 || overlap('y', 'height') < 1,
        selector + ' overlaps ' + name + ' at ' + width,
      )
    }
    boxes.push([selector, b])
  }
}
async function point(sel, id = 1, x = 0.5, y = 0.5) {
  const b = await el(sel).boundingBox()
  return { id, x: b.x + b.width * x, y: b.y + b.height * y }
}
const fingers = (type, ...touchPoints) =>
  client.send('Input.dispatchTouchEvent', { type: 'touch' + type, touchPoints })
const mask = (n) => until(() => actor().keys === n)
try {
  await page.goto('http://127.0.0.1:29248/?n=1&room=' + id)
  await el('#go').waitFor()
  const sizes = [
    [320, 503],
    [568, 246],
    [667, 310],
    [844, 326],
    [915, 412],
    [768, 900],
    [390, 755],
  ]
  for (const size of sizes) await fit(...size, ['#go', '#rules', '#map', '#animals'])
  await el('#rules').tap()
  await el('[name=mode]').selectOption('3')
  await el('[name=rounds]').selectOption('1')
  await el('#save').tap()
  await el('#go').tap()
  const wood = el('.card').filter({ hasText: '长木板' }).first()
  await wood.waitFor()
  await sleep(270)
  await snap('draft')
  const scrollY = () => el('.cards').evaluate((e) => e.scrollTop)
  const origin = await point('.cards', 1, 0.5, 0.75)
  await fingers('Start', origin)
  for (let i = 1; i <= 7; i++) await fingers('Move', { ...origin, y: origin.y - i * 23 })
  await fingers('End')
  assert.ok((await scrollY()) > 0, 'creative inventory should scroll')
  await wood.tap()
  await el('#place').waitFor()
  for (const size of sizes) {
    await fit(...size, [
      '#arena',
      '#step-left',
      '#step-up',
      '#step-down',
      '#step-right',
      '#flip',
      '#rotate',
      '#swap',
      '#skip',
      '#place',
    ])
    if (size[0] === 844) await snap('build-wide')
  }
  const bad = await point('#stage', 1, 5 / 36, 12 / 20)
  const target = await point('#stage', 1, 12.5 / 36, 12.5 / 20)
  await fingers('Start', bad)
  assert.ok(await el('#place').isDisabled())
  await fingers('Move', target)
  await fingers('End')
  assert.ok(await el('#place').isEnabled())
  await el('#rotate').tap()
  await el('#flip').tap()
  await el('#step-right').tap()
  await el('#step-up').tap()
  assert.equal(state().blocks.length, 0)
  await snap('build')
  await el('#place').tap()
  await el('#digit').waitFor()
  const { x, y, r } = state().blocks[0]
  assert.deepEqual([x, y, r], [11, 11, 0])
  assert.equal(await el('#touch').isVisible(), true)
  const left = await point(key(LEFT)),
    right = await point(key(RIGHT))
  await fingers('Start', left)
  await el('#digit').waitFor({ state: 'detached' })
  await mask(LEFT)
  await fingers('Move', right)
  await mask(RIGHT)
  await fingers('Move', { ...left, y: left.y - 39 })
  await mask(LEFT | UP)
  await fingers('Move', { ...left, y: left.y + 35 })
  await mask(LEFT | DOWN)
  await fingers('Move', left)
  await mask(LEFT)
  await fingers('Start', left, await point('#sprint', 2))
  await mask(LEFT | RUN)
  await fingers('End')
  await mask(0)
  assert.equal(await el('#sprint').getAttribute('aria-pressed'), 'true')
  await fingers('Start', right)
  await mask(RIGHT | RUN)
  const jump = await point(key(JUMP), 2)
  await fingers('Start', right, jump)
  await mask(RIGHT | RUN | JUMP)
  assert.ok(actor().vy < 0)
  await snap('two-thumbs')
  await fingers('Move', right, { ...jump, x: jump.x - 110 })
  await mask(RIGHT | RUN)
  await fingers('Cancel')
  await mask(0)
  await el('#sprint').tap()
  assert.equal(await el('#sprint').getAttribute('aria-pressed'), 'false')
  await until(() => actor().ground)
  for (const n of [DOWN, DANCE]) {
    await fingers('Start', await point(key(n)))
    await mask(n)
    await fingers('End')
    await mask(0)
  }
  await el('#camera').tap()
  assert.equal((await el('#stage').boundingBox()).width, 390)
  await el('#camera').tap()
  assert.ok((await el('#stage').boundingBox()).width > 560)
  await fingers('Start', left)
  await mask(LEFT)
  await page.setViewportSize({ width: 844, height: 326 })
  await mask(0)
  await fingers('End')
  assert.equal(await el('.held').count(), 0)
  for (const size of sizes) {
    await fit(...size, [key(LEFT), key(RIGHT), key(DOWN), key(JUMP), key(DANCE), '#sprint', 'nav', '#clock'])
    if (size[0] === 844) await snap('landscape')
  }
  await snap('portrait')
  await sleep(350)
  const seq = actor().seq
  await sleep(450)
  assert.equal(actor().seq, seq, 'idle pad should send no input')
  await fingers('Start', await point(key(RIGHT)))
  await until(() => actor().x > 8.5)
  await fingers('End')
  await el('#ready').waitFor()
  assert.ok(await el('#touch').isHidden())
  await el('#ready').tap()
  await el('#return').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'PASS touch',
    sizes.length,
    'sizes, inventory, placement, countdown, steering, sprint+jump, cancel, rotation, camera, idle, result',
  )
} finally {
  await browser.close()
  ws.close()
  server.close()
}
