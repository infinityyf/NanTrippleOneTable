// node tests/reconnect-browser.js after npm run build
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { platform } from '../server/app.js'
import { install } from '../server/catalog.js'
import { createRoom } from './voice-lab.js'

const game = { id: 'link-lab', version: '1.0.0' }
const app = platform({ port: 15688, gamePort: 15689, path: ':memory:' })
let browser
try {
  app.db.transaction(() =>
    install(
      app.db,
      {
        manifest: { ...game, driver: 'link-v1', description: 'test', name: 'test', genre: 'test', sdk: 1 },
        contract: { min: 2, max: 2, action: {}, view: {} },
        files: {
          'index.html': '<script type="module" src="/client.js"></script>',
          'client.js': `import {connect} from '/sdk/client.js';import host from '/config.js'
        window.states = []
        window.api = connect({host, onView:v=>window.view=v, onStatus:up=>states.push(up)})`,
        },
        worker: `const { op, seats, state = { n:0 } } = nanInput
      if(op === 'act') state.n++
      console.log(JSON.stringify({state, out:{}, views:[null,...seats].map(()=>state)}))`,
      },
      { seed: true },
    ),
  )
  await app.start()
  const {
    users: [actor, , observer],
    match,
    start,
  } = await createRoom(app, 2, 'link', 1, game)
  browser = await chromium.launch({ channel: 'chrome' })
  const errors = []
  async function open(user, path) {
    const page = await browser.newPage()
    page.setDefaultTimeout(6000)
    page.on('pageerror', (e) => errors.push(e.message))
    await page
      .context()
      .addCookies([{ name: 'nan_session', value: user.cookie.split('=')[1], url: app.origin }])
    await page.addInitScript(
      ([id, controller]) => {
        if (window !== top) return
        if (controller) sessionStorage.setItem(id, controller)
        window.links = []
        window.lag = 0
        window.hold = false
        // Simulate delayed delivery only on the host's live channel.
        window.WebSocket = class extends WebSocket {
          constructor(url, protocols) {
            super(url, protocols)
            if (!url.includes('/api/v1/live')) return
            links.push(this)
            if (hold) this.addEventListener('open', () => this.close())
          }
          set onmessage(handler) {
            super.onmessage = (e) => {
              if (lag && JSON.parse(e.data).type === 'pong') setTimeout(() => handler(e), lag)
              else handler(e)
            }
          }
        }
      },
      [match.matchId, user.controller],
    )
    await page.goto(app.origin + path)
    return page
  }
  const lobby = await open(observer, '/')
  await lobby.locator('.user-summary .is-online').waitFor()
  const play = await open(actor, '/play/' + match.matchId)
  await play.locator('iframe').waitFor()
  const frame = play.frames()[1]
  await frame.waitForFunction(() => window.view?.canAct && states.at(-1))
  await delay(1500)
  for (const page of [lobby, play])
    await page.evaluate(() => {
      window.lag = 4100
      document.dispatchEvent(new Event('resume'))
    })
  await delay(4600)
  for (const page of [lobby, play]) assert.equal(await page.evaluate(() => links.length), 1)
  const home = lobby.locator('main > :first-child')
  const top = (await home.boundingBox()).y
  await lobby.context().setOffline(true)
  await lobby.getByText('网络离线').waitFor()
  assert.equal((await home.boundingBox()).y, top)
  assert.equal(await lobby.locator('main .alert').count(), 0)
  await lobby.context().setOffline(false)
  await lobby.locator('.user-summary .is-online').waitFor()
  await delay(500)
  await lobby.route('**/api/v1/state', route => route.abort())
  await lobby.evaluate(() => document.dispatchEvent(new Event('resume')))
  await lobby.getByText('同步重试中').waitFor()
  await lobby.unroute('**/api/v1/state')
  await lobby.locator('.user-summary .is-online').waitFor({ timeout: 8000 })
  assert.equal((await home.boundingBox()).y, top)
  console.log('Lobby offline, HTTP retry and recovery without layout shift')
  await frame.evaluate(() => {
    states.length = 0
  })
  await play.evaluate(() => {
    window.hold = true
    links[0].close()
  })
  await start({})
  await frame.waitForFunction(() => view.data.n === 1)
  assert.equal(await frame.evaluate(() => states.includes(false)), false)
  console.log('Delayed pongs in lobby and match, turn-based HTTP fallback passed')
  await play.setViewportSize({ width: 390, height: 844 })
  const board = await play.locator('iframe').boundingBox()
  await play.route('**/api/v1/matches/view', (route) => route.abort())
  await frame.waitForFunction(() => states.at(-1) === false)
  assert.equal(await play.getByText('Failed to fetch').count(), 0)
  await play.locator('.match-title .network-hint').waitFor()
  assert.deepEqual(await play.locator('iframe').boundingBox(), board)
  await play.unroute('**/api/v1/matches/view')
  await frame.waitForFunction(() => states.at(-1) === true)
  await frame.evaluate(() => api.act({}, view.window))
  await frame.waitForFunction(() => view.data.n === 2)
  assert.deepEqual(errors, [])
  console.log('Offline when both transports fail, resumed with current seat and exactly one action')
} finally {
  await browser?.close()
  await app.close()
}
