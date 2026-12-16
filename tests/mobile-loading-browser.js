// Run after npm run build with a local Chrome installation.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { platform } from '../server/app.js'
import { seed, createRoom } from './voice-lab.js'

const app = platform({ path: ':memory:', port: 15831, gamePort: 15832 })
const browser = await chromium.launch({ channel: 'chrome' })
const errors = []
async function phone(mode) {
  const page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push([mode, e.message]))
  await page.addInitScript((mode) => {
    if (window !== top) return
    if (mode === 'any' || mode === 'timeout') Object.defineProperty(AbortSignal, mode, { value: undefined })
    if (mode === 'legacy' || mode === 'storage') {
      window.AbortController = window.AbortSignal = undefined
      String.prototype.replaceAll = Object.hasOwn = undefined
      window.matchMedia = undefined
    }
    if (mode === 'storage') {
      Object.defineProperty(window, 'sessionStorage', {
        get() { throw new DOMException('Denied', 'SecurityError') },
      })
    }
    if (mode === 'quota') Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError') }
  }, mode)
  return page
}

try {
  seed(app.db)
  await app.start()
  for (const mode of ['normal', 'any', 'timeout', 'legacy', 'storage', 'quota']) {
    const page = await phone(mode)
    const requests = []
    page.on('request', (request) => requests.push(new URL(request.url()).pathname))
    await page.goto(app.origin)
    await page.locator('.grid .game').getByText('隔离测试', { exact: true }).waitFor()
    assert(requests.includes('/api/v1/state') && requests.includes('/api/v1/games/status'))
    await page.getByRole('button', { name: '登录 / 注册' }).click()
    await page.locator('dialog[open]').waitFor()
    await page.close()
    console.log('lobby ready', mode)
  }

  const retry = await phone('any')
  await retry.route('**/api/v1/state', (route) => route.abort(), { times: 1 })
  await retry.goto(app.origin)
  await retry.getByRole('button', { name: /重试/ }).click()
  await retry.locator('.grid .game').waitFor()
  await retry.close()

  // A tab without storage must not take over an existing controller on launch.
  const { users: [host], match } = await createRoom(app, 2, 'mobile')
  const page = await phone('storage')
  await page.context().addCookies([{ name: 'nan_session', value: host.cookie.split('=')[1], url: app.origin }])
  const claims = []
  page.on('request', (r) => { if (r.url().endsWith('/matches/claim')) claims.push(r.url()) })
  await page.goto(app.origin)
  await page.getByRole('button', { name: '继续游戏' }).click()
  await page.waitForURL(app.origin + '/play/' + match.matchId)
  const claim = page.getByRole('button', { name: '接管座位' })
  await claim.waitFor()
  assert.equal(claims.length, 0)
  assert((await host.call('matches/view', { ...match, controller: host.controller })).canAct)
  await claim.click()
  await claim.waitFor({ state: 'hidden' })
  assert.equal(claims.length, 1)
  assert.equal((await host.call('matches/view', { ...match, controller: host.controller })).canAct, false)
  assert.equal(await page.evaluate(() => localStorage.length), 0)
  await page.close()
  assert.deepEqual(errors, [])
  console.log('retry and tab-local seat control passed')
} finally {
  await browser.close()
  await app.close()
}
