import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { setTimeout as sleep } from 'node:timers/promises'
import { mkdirSync, writeFileSync } from 'node:fs'
process.env.PORT = '29242'
const { server, ws, rooms } = await import('../preview.js')
const browser = await chromium.launch({
  channel: 'chrome',
  args: [
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ],
})
const delay = Number(process.env.TEST_DELAY || 0)
const variable = process.env.TEST_JITTER === '1'
const touchRun = process.env.TOUCH_RUN === '1'
let skips = 0
const id = crypto.randomUUID(),
  url = 'http://127.0.0.1:29242/?room=' + id + '&n=2&human=2&seat='
let outage = false,
  disconnectMessages = 0
const errors = [],
  r = () => rooms.get(id),
  state = () => r()?.step?.state
mkdirSync('output/playwright', { recursive: true })
async function waitFor(f, ms = 6500) {
  const end = Date.now() + ms
  while (!f()) {
    if (Date.now() > end) throw Error('timeout ' + String(f) + ' phase ' + state()?.phase)
    await sleep(10)
  }
}
async function visit(seat, touch = false) {
  const page = await browser.newPage({
    viewport: touch
      ? seat === 1
        ? { width: 390, height: 755 }
        : { width: 844, height: 390 }
      : { width: 1280, height: 720 },
    isMobile: touch,
    hasTouch: touch,
  })
  page.setDefaultTimeout(5000)
  await page.addInitScript(() => {
    // Sample the actual rendered local sprite. Counting animation callbacks
    // alone misses a frozen actor when the prediction clock is exhausted.
    const proto = CanvasRenderingContext2D.prototype
    const original = proto.setTransform,
      drawImage = proto.drawImage,
      fillText = proto.fillText
    let sprite
    window.samples = []
    window.remote = []
    window.inputs = []
    window.addEventListener(
      'pointerdown',
      (e) => {
        const key = e.target.closest('[data-key]')?.dataset.key
        if (key === '2' || key === '4')
          window.inputs.push([performance.now(), key === '4' ? 'Space' : 'KeyD'])
      },
      true,
    )
    window.addEventListener(
      'keydown',
      (e) => {
        if (!e.repeat) window.inputs.push([performance.now(), e.code])
      },
      true,
    )
    proto.drawImage = function (img, ...args) {
      if (this.canvas.id === 'stage' && args.length === 4 && args[0] < 0 && args[3] === 1.85) {
        const m = this.getTransform()
        sprite = [performance.now(), (m.e * 36) / this.canvas.width, (m.f * 36) / this.canvas.width]
      }
      return drawImage.call(this, img, ...args)
    }
    proto.fillText = function (label, ...args) {
      if (this.canvas.id === 'stage' && label === '1P' && sprite)
        window.remote.push([performance.timeOrigin + sprite[0], sprite[1], sprite[2]])
      if (this.canvas.id === 'stage' && label === '我' && sprite) window.samples.push(sprite)
      return fillText.call(this, label, ...args)
    }
    window.paints = []
    CanvasRenderingContext2D.prototype.setTransform = function (...args) {
      if (this.canvas.id === 'stage') window.paints.push(performance.now())
      return original.apply(this, args)
    }
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    if (
      seat === 2 &&
      outage &&
      m.text().includes('WebSocket connection') &&
      m.text().includes('ERR_INTERNET_DISCONNECTED')
    )
      disconnectMessages++
    else errors.push(m.text())
  })
  if (delay || variable) {
    await page.routeWebSocket('**/*', (socket) => {
      const remote = socket.connectToServer()
      // Keep TCP ordering on both legs. Model a congested host coalescing views,
      // without ever dropping SDK receipts, control notifications or user commands.
      function route(send, down) {
        let deadline = 0,
          n = 0,
          frames = 0
        return (m) => {
          if (
            variable &&
            down &&
            state()?.phase === 'run' &&
            JSON.parse(String(m)).type === 'view' &&
            ++frames % 17 === 0
          ) {
            skips++
            return
          }
          const now = performance.now()
          const skew = variable ? [0, 21, -12, 42, 6, -17, 4, 11][n++ % 8] : 0
          deadline = Math.max(deadline + 0.5, now + delay + skew)
          setTimeout(() => send(m), Math.max(0, deadline - now))
        }
      }
      socket.onMessage(route((m) => remote.send(m), false))
      remote.onMessage(route((m) => socket.send(m), true))
    })
  }
  await page.goto(url + seat)
  const ui = page.frameLocator('iframe'),
    f = (sel) => ui.locator(sel)
  await f('#loading').waitFor({ state: 'hidden' })
  return { page, f }
}
const shot = async (page, name) =>
  page.screenshot({ path: 'output/playwright/' + name + '.jpg', quality: 92 })
try {
  const [a, b, c] = await Promise.all([visit(1, touchRun), visit(2, true), visit(0)])
  const primary = async (selector) => (touchRun ? a.f(selector).tap() : a.f(selector).click())
  for (const x of [a, b, c]) await x.f('#lobby').waitFor()
  assert.equal(await a.f('#go').isEnabled(), true)
  assert.equal(await b.f('#go').isEnabled(), false)
  assert.equal(await c.f('#go').isEnabled(), false)
  await b.f('#more').tap()
  await b.f('[data-skin="29"]').tap()
  await waitFor(() => state().players[1].skin === 29)
  await primary('#rules')
  await a.f('[name=rounds]').selectOption('1')
  await a.f('[name=seconds]').selectOption('15')
  await primary('#save')
  await primary('#go')
  await a.f('.card').first().waitFor()
  assert.equal(await c.f('.card').first().isDisabled(), true)
  const pickWood = (x) => x.f('.card').filter({ hasText: '长木板' }).first()
  await pickWood(b).waitFor()
  await sleep(320)
  const [left, right] = await Promise.all([pickWood(a).boundingBox(), pickWood(b).boundingBox()])
  await Promise.all([
    touchRun
      ? a.page.touchscreen.tap(left.x + left.width / 2, left.y + left.height / 2)
      : a.page.mouse.click(left.x + left.width / 2, left.y + left.height / 2),
    b.page.touchscreen.tap(right.x + right.width / 2, right.y + right.height / 2),
  ])
  await waitFor(() => state().players.some((p) => p.pick !== -1))
  const loser = state().players.findIndex((p) => p.pick < 0)
  assert.ok(loser >= 0, 'only one player can reserve a given slot')
  const second = [a, b][loser]
  await second.f('.card.taken').waitFor()
  const remainingWood = second.f('.card:not([disabled])').filter({ hasText: '长木板' }).first()
  if (second === b || touchRun) await remainingWood.tap()
  else await remainingWood.click()
  await a.f('#place').waitFor()
  await primary('#place')
  await waitFor(() => state().blocks.length === 1)
  await shot(b.page, 'touch-build')
  // Aim at the same grid cell even when the phone reserves a toolbar row.
  const board = await b.f('#stage').boundingBox()
  await b.f('#stage').tap({ position: { x: (19.5 * board.width) / 36, y: (12.5 * board.height) / 20 } })
  await b.f('#place').tap()
  await waitFor(() => state().pass === 2)
  console.log(
    'double box',
    state().blocks.map((b) => [b.x, b.y]),
  )
  await primary('[data-slot="0"]')
  await b.f('[data-slot="1"]').tap()
  await primary('#skip')
  await b.f('#skip').tap()
  await waitFor(() => state().phase === 'count')
  await c.page.close()
  await b.page.reload()
  await b.f('#digit').waitFor()
  await waitFor(() => state().phase === 'run')
  assert.equal(await a.f('#touch').isVisible(), touchRun)
  assert.equal(await b.f('#touch').isVisible(), true)

  await b.f('#stage').tap()
  await b.page.keyboard.down('ArrowLeft')
  await waitFor(() => state().players[1].keys === 1)
  outage = true
  await b.page.context().setOffline(true)
  // The local WebSocket may survive Chromium's request emulation. Cut the server side too.
  r().owners.get(2)?.terminate()
  await sleep(520)
  assert.equal(state().players[1].keys, 0)
  await b.page.context().setOffline(false)
  await waitFor(() => r().owners.has(2))
  outage = false
  await b.page.reload()
  await b.f('[data-key="2"]').waitFor()
  console.log('rejoined', state().phase, state().players[1].x)
  const client = await b.page.context().newCDPSession(b.page)
  const finger = (type, pts) => client.send('Input.dispatchTouchEvent', { type, touchPoints: pts })
  const box = await b.f('[data-key="2"]').boundingBox()
  await finger('touchStart', [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }])
  await waitFor(() => state().players[1].keys === 2)
  await waitFor(() => state().players[1].x > 8.55)
  await finger('touchEnd', [])
  await waitFor(() => state().players[1].out)
  await shot(b.page, 'touch-race')
  await a.page.bringToFront()
  const main = a.page.frames()[1],
    watcher = b.page.frames()[1]
  const pad = await a.page.context().newCDPSession(a.page)
  const parked = []
  let leap
  async function contact(...keys) {
    const touchPoints = await Promise.all(
      keys.map(async (key, i) => {
        const b = await a.f('[data-key="' + key + '"]').boundingBox()
        return { id: i === 0 ? 1 : parked.length + 2, x: b.x + b.width / 2, y: b.y + b.height / 2 }
      }),
    )
    if (keys.length === 2) leap = touchPoints
    await pad.send('Input.dispatchTouchEvent', {
      type: keys.length ? 'touchStart' : 'touchEnd',
      touchPoints: keys.length ? [...touchPoints, ...parked] : [],
    })
  }
  await primary('#stage')
  if (touchRun) await contact(16)
  else await a.page.keyboard.down('s')
  await waitFor(() => state().players[0].keys === 16)
  if (touchRun) await contact()
  else await a.page.keyboard.up('s')
  await waitFor(() => state().players[0].keys === 0)
  await sleep(410)
  const idleSeq = state().players[0].seq
  await sleep(400)
  assert.equal(state().players[0].seq, idleSeq, 'idle client must stop sending release packets')
  await watcher.evaluate(() => {
    window.remote = []
  })
  await main.evaluate(() => {
    window.paints = []
    window.gaps = []
    window.inputs = []
    window.samples = []
    let last = performance.now()
    function frame(t) {
      if (t > last) window.gaps.push(t - last)
      last = t
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  })
  await primary('#stage')
  const player = () => state().players[0]
  if (touchRun) await contact(2)
  else await a.page.keyboard.down('d')
  for (const x of [7.35, 13.75, 20.5]) {
    // Press where the player sees the runner, not where the server was
    // one uplink ago. Wait for the previous landing to avoid a double jump.
    await main.waitForFunction(
      (x) => {
        const sample = window.samples.at(-1)
        return sample && sample[1] >= x && sample[2] > (x < 10 ? 11.9 : 10.93)
      },
      x,
      { timeout: 3000 },
    )
    if (touchRun) await contact(2, 4)
    else await a.page.keyboard.down('Space')
    await waitFor(() => player().vy < 0)
    await sleep(490)
    if (touchRun) {
      // CDP ends all contacts together. Slide off jump, keeping the left
      // thumb on the direction pad for the entire continuous run.
      parked.push({ ...leap[1], y: leap[1].y - 120 })
      await pad.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [leap[0], ...parked] })
    } else await a.page.keyboard.up('Space')
    console.log('jump', x, player().x.toFixed(2), player().y.toFixed(2))
  }
  await waitFor(() => state().phase === 'score')
  if (touchRun) await contact()
  else await a.page.keyboard.up('d')
  assert.ok(player().finish > 0)
  const motion = await main.evaluate(() => {
    const samples = window.samples
    const run = samples.filter((q) => q[1] > 6 && q[1] < 28.8)
    const dx = run.slice(1).map((q, i) => q[1] - run[i][1])
    const response = window.inputs.map(([at, key]) => {
      const prev = samples.findLast((q) => q[0] <= at)
      if (!prev) return null
      // Jump threshold exceeds the maximum sprite bob while running.
      const next = samples.find(
        (q) => q[0] > at && (key === 'Space' ? q[2] < prev[2] - 0.11 : q[1] > prev[1] + 0.002),
      )
      return next ? +(next[0] - at).toFixed(1) : null
    })
    return {
      samples: run.length,
      back: dx.filter((x) => x < -0.01).length,
      stops: dx.filter((x) => Math.abs(x) < 0.001).length,
      response,
    }
  })
  const firstInput = await main.evaluate(() => performance.timeOrigin + window.inputs[0][0])
  const remoteMs = await watcher.evaluate((start) => {
    const first = window.remote.find((q) => q[0] > start && q[1] > 5.002)
    return first ? +(first[0] - start).toFixed(1) : null
  }, firstInput)
  assert.ok(remoteMs > 0)
  const gaps = await main.evaluate(() => window.gaps.sort((a, b) => a - b))
  const paint = await main.evaluate(() =>
    window.paints
      .slice(1)
      .map((t, i) => t - window.paints[i])
      .sort((a, b) => a - b),
  )
  assert.ok(paint.length > 90)
  await sleep(500)
  await primary('#signal')
  const timing = await a.f('#timing').innerText()
  assert.match(timing, /按键确认视图\s+[\d.]+/)
  assert.match(timing, /起步与起跳绘制\s+[\d.]+/)
  await shot(a.page, 'timing')
  if (touchRun) await primary('#signal')
  else await a.page.keyboard.press('i')
  await a.f('#timing').waitFor({ state: 'hidden' })
  await shot(a.page, 'score')
  await primary('#ready')
  await b.f('#ready').tap()
  await waitFor(() => state().phase === 'end')
  await a.f('#return').waitFor()
  await shot(a.page, 'champion')
  const report = {
    touchRun,
    delay,
    variable,
    motion,
    remoteMs,
    timing,
    skips,
    disconnectMessages,
    winner: state().winners,
    scores: r().step.out.scores,
    draws: paint.length,
    drawP95: paint[Math.floor(paint.length * 0.95)],
    drawMax: paint.at(-1),
    drawOver50: paint.filter((d) => d > 50).length,
    frames: gaps.length,
    frameP95: gaps[Math.floor(gaps.length * 0.95)],
    worst: gaps.at(-1),
    over50: gaps.filter((n) => n > 50).length,
    errors,
  }
  console.log(JSON.stringify(report))
  if (variable) assert.ok(skips > 0)
  assert.ok(motion.samples > 75)
  assert.equal(motion.back, 0)
  assert.ok(motion.stops <= Math.ceil(motion.samples * 0.01))
  assert.deepEqual(report.winner, [1])
  assert.deepEqual(report.scores, [120, 0])
  assert.deepEqual(errors, [])
  writeFileSync(
    'output/playwright/multiplayer-' +
      delay +
      (variable ? '-jitter' : '') +
      (touchRun ? '-touch' : '') +
      '.json',
    JSON.stringify(report, null, 2),
  )
} catch (e) {
  console.error(
    errors,
    state()?.phase,
    state()?.players.map((p) => [p.x, p.y, p.seq, p.keys, p.out, p.pick]),
    state()?.blocks,
  )
  throw e
} finally {
  await browser.close()
  ws.close()
  server.close()
}
