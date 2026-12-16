// Run after npm run build. Only temporary accounts in a private local app.
import { chromium } from 'playwright'
import { mkdtempDisposableSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { platform } from '../server/app.js'
import { seed, createRoom, until } from './voice-lab.js'

const dir = mkdtempDisposableSync(join(tmpdir(), 'social-browser-'))
const app = platform({ port: 15960, gamePort: 15961, path: join(dir.path, 'test.sqlite') })
const out = 'output/playwright'
mkdirSync(out, { recursive: true })
let browser,
  step = 'start'
try {
  seed(app.db)
  await app.start()
  const { users, match } = await createRoom(app, 2, 'player')
  const [a, b] = users
  browser = await chromium.launch({ channel: 'chrome' })
  const errors = [],
    pages = []
  let links = 0,
    stalled = 0,
    latestSnapshot = 0
  for (const u of users) {
    const p = await (
      await browser.newContext({
        viewport: u === a ? { width: 1240, height: 860 } : { width: 390, height: 844 },
      })
    ).newPage()
    p.setDefaultTimeout(7000)
    p.on('pageerror', (e) => {
      console.log('pageerror', e.message)
      errors.push(e.message)
    })
    await p.context().addCookies([{ name: 'nan_session', value: u.cookie.split('=')[1], url: app.origin }])
    await p.addInitScript(
      ([id, k]) => {
        if (window === top) sessionStorage.setItem(id, k)
      },
      [match.matchId, u.controller],
    )
    if (u === a)
      await p.routeWebSocket(/\/api\/v1\/live/, (socket) => {
        const index = ++links
        const server = socket.connectToServer()
        server.onMessage((m) => {
          if (index !== stalled) {
            if (JSON.parse(m).type === 'snapshot') latestSnapshot = index
            socket.send(m)
          }
        })
        socket.onMessage((m) => {
          if (index !== stalled) server.send(m)
        })
      })
    await p.goto(app.origin + '/play/' + match.matchId)
    await p.locator('iframe').waitFor()
    const frame = p.frames().find((f) => f !== p.mainFrame())
    await frame.waitForFunction(() => window.view?.canAct)
    if (u === a) {
      await p.evaluate(() => {
        window.events = []
        for (const name of ['visibilitychange', 'freeze', 'resume', 'focus', 'blur'])
          window.addEventListener(name, () => events.push([name, document.visibilityState, Date.now()]), true)
      })
    }
    pages.push(p)
  }
  const [x, y] = pages
  const btn = (p, name) => p.getByRole('button', { name, exact: true })
  step = 'friends'
  await btn(x, '同桌').click()
  await btn(x, '加好友').click()
  await x.getByText('已发送申请').waitFor()
  await y.locator('.table-people em').waitFor()
  await y.locator('.table-people').click()
  await y.bringToFront()
  await y.waitForFunction(
    () =>
      document.querySelector('dialog[open]') &&
      getComputedStyle(document.querySelector('iframe')).pointerEvents === 'none',
  )
  await y.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      ),
  )
  await y.screenshot({ path: out + '/phone-people.png' })
  await btn(y, '同意').hover()
  await btn(y, '同意').click({ delay: 80 })
  for (const p of pages) {
    await p.getByText('已是好友').waitFor()
    await btn(p, '关闭').click()
  }
  step = 'SDK'
  const frame = x.frames().find((f) => f !== x.mainFrame())
  assert.equal((await frame.evaluate(() => api.openPlayer(2))).ok, true)
  await x.getByText('玩家资料').waitFor()
  await btn(x, '关闭').click()
  step = 'foreground'
  await x.bringToFront()
  const cdp = await x.context().newCDPSession(x)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  // Playwright keeps the headless target foregrounded. Emulate the host
  // visibility signal independently, then verify native lifecycle in a separate Chrome process.
  await x.evaluate(() => {
    window.visibleForTest = (visible) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: !visible })
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: visible ? 'visible' : 'hidden',
      })
      document.dispatchEvent(new Event('visibilitychange'))
    }
  })
  const other = await x.context().newPage()
  await x.bringToFront()
  const freeze = async (ms) => {
    await x.evaluate(() => visibleForTest(false))
    await other.bringToFront()
    await cdp.send('Page.setWebLifecycleState', { state: 'frozen' })
    await delay(ms)
    await cdp.send('Page.setWebLifecycleState', { state: 'active' })
    await x.bringToFront()
    await x.evaluate(() => visibleForTest(true))
  }
  const ms = async () => (await a.call('account/time', {})).ms
  await delay(1200)
  const initial = links
  await freeze(13200)
  await delay(1000)
  assert.equal(links, initial)
  const events = await x.evaluate(() => window.events)
  console.log(events.filter((e) => e[0] !== 'focus' && e[0] !== 'blur'))
  assert(
    events.some((e) => e[1] === 'hidden'),
    'test environment never backgrounded the page',
  )
  const foreground = await ms()
  assert(foreground > 0 && foreground < 10000, 'unexpected foreground time ' + foreground)
  console.log('healthy freeze 13.2s, no reconnect, recorded ms', foreground)
  step = 'stalled'
  stalled = links
  await freeze(400)
  const at = Date.now()
  await until(() => links > stalled && latestSnapshot === links)
  await frame.waitForFunction(() => window.view?.canAct)
  const recovery = Date.now() - at
  assert(recovery < 3000)
  console.log('new socket after foreground ms', recovery)
  step = 'avatar'
  await btn(x, '返回房间').click()
  await x.getByText('房间成员').waitFor()
  await x.locator('.user').click()
  await x.getByText('个人资料').waitFor()
  const png = await x.locator('.portrait-line .avatar').screenshot()
  await x
    .locator('input[type=file]')
    .setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: png })
  await x.locator('.portrait-line canvas').waitFor()
  await btn(x, '保存资料').click()
  await x.getByText('资料已更新').waitFor()
  await x.locator('.portrait-line img').waitFor()
  await x.screenshot({ path: out + '/people-account.png' })
  await x.setViewportSize({ width: 390, height: 844 })
  assert(await x.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await x.screenshot({ path: out + '/phone-account.png', fullPage: true })
  await y.locator('.table-people').click()
  await y.locator('dialog img.avatar').waitFor()
  const otherFrame = y.frames().find((f) => f !== y.mainFrame())
  assert(await otherFrame.evaluate(async () => (await api.getAvatar(1)).png?.byteLength > 20))
  await btn(y, '关闭').click()
  await x.reload()
  await x.locator('.portrait-line img').waitFor()
  assert(await x.locator('.portrait-line img').evaluate((i) => i.complete && i.naturalWidth === 88))
  await x.getByRole('button', { name: 'sun', exact: true }).click()
  await btn(x, '保存资料').click()
  await x.getByText('资料已更新').waitFor()
  assert.equal((await a.call('state')).me.portrait, undefined)
  assert.deepEqual(errors, [])
  console.log('friend, SDK profile, cross-device avatar and time, restore preset: OK')
} catch (e) {
  console.error('failed step', step)
  for (const ctx of browser?.contexts() ?? [])
    for (const p of ctx.pages()) console.log((await p.locator('body').innerText()).slice(0, 320))
  throw e
} finally {
  await browser?.close()
  await app.close()
  dir.remove()
}
