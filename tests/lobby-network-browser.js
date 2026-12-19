// Build first. Use Chrome and an ephemeral host with one synthetic game.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { platform } from '../server/app.js'
import { install } from '../server/catalog.js'

const app = platform({ port: 15965, gamePort: 15966, path: ':memory:' })
let browser
const errors = []
async function open(login) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(6000)
  page.on('pageerror', e => errors.push(e.message))
  const res = await page.request.post(app.origin + '/api/v1/register', {
    headers: { origin: app.origin }, data: { login, name: login, password: 'only-for-lab' },
  })
  assert.equal(res.status(), 200)
  await page.goto(app.origin)
  await page.locator('.user-summary .is-online').waitFor()
  await page.locator('.game').click()
  return page
}

try {
  app.db.transaction(() => install(app.db, {
    manifest: { id: 'lobby-lab', version: '1.0.0', driver: 'lab-v1', name: '开局测试', description: '测试', genre: '测试', sdk: 1 },
    contract: { min: 1, max: 1, action: {}, view: {} },
    files: {
      'index.html': '<script type="module" src="/client.js"></script>',
      'client.js': "import {connect} from '/sdk/client.js';import host from '/config.js';connect({host,onView:v=>window.view=v})",
    },
    worker: 'console.log(JSON.stringify({state:{},out:{},views:[{},{}]}))',
  }, { seed: true }))
  await app.start()
  browser = await chromium.launch({ channel: 'chrome' })
  const visitor = await browser.newPage()
  const release = Promise.withResolvers()
  let reads = 0
  visitor.on('request', r => { if (r.url().endsWith('/api/v1/state')) reads++ })
  await visitor.route('**/app.js', async route => { await release.promise; await route.continue() })
  const early = visitor.waitForResponse(r => r.url().endsWith('/api/v1/state'), { timeout: 5000 })
  const navigation = visitor.goto(app.origin)
  try { await early } finally { release.resolve() }
  await navigation
  await visitor.locator('.game').waitFor()
  assert.equal(reads, 1, 'the deferred app should reuse the preload')
  await visitor.close()
  console.log('Lobby state loaded before app.js and reused')

  const page = await open('fastroom')
  const hold = Promise.withResolvers()
  let configs = 0, claims = 0, submitted, replied
  page.on('request', r => {
    if (r.url() === app.origin + '/config.json') configs++
    if (r.url().endsWith('/matches/claim')) claims++
  })
  await page.route('**/api/v1/rooms/create', async route => {
    submitted = performance.now()
    await delay(90)
    const response = await route.fetch()
    await delay(90)
    replied = performance.now()
    await route.fulfill({ response })
  })
  await page.route('**/api/v1/state', async route => { await hold.promise; await route.continue() })
  try {
    await page.locator('dialog button.primary').click()
    await page.getByRole('heading', { name: /^房间 \d+/ }).waitFor()
    console.log('Room heading visible, 180 ms added round trip', {
      fromRequestMs: Math.round(performance.now() - submitted),
      afterReplyMs: Math.round(performance.now() - replied),
    })
    await page.locator('link[rel=preconnect]').waitFor({ state: 'attached' })
    const origin = await page.locator('link[rel=preconnect]').evaluate(el => new URL(el.href).origin)
    await page.getByPlaceholder('发消息').fill('局部更新')
    await page.getByRole('button', { name: '发送', exact: true }).click()
    await page.getByText('局部更新', { exact: true }).waitFor()
    await page.getByRole('button', { name: '转为旁观' }).click()
    await page.getByRole('button', { name: '1 号位', exact: true }).click()
    await page.getByRole('button', { name: '转为旁观' }).waitFor()
    await page.getByRole('button', { name: '开始游戏' }).click()
    await page.waitForURL('**/play/*')
    await page.locator('iframe').waitFor()
    const frame = page.frames()[1]
    await frame.waitForFunction(() => window.view?.canAct, null, { timeout: 6000 })
    assert.equal(new URL(frame.url()).origin, origin)
    assert.equal(configs, 0, 'room and game should use the shell configuration')
    assert.equal(claims, 0, 'opening player must not need a second claim request')
  } finally {
    hold.resolve()
    await page.close()
  }
  console.log('Created room and claimed seat with background reads blocked')

  const old = await open('oldroom')
  let created = 0
  await old.route('**/api/v1/rooms/create', async route => {
    created++
    const response = await route.fetch()
    const { roomId, code } = await response.json()
    await route.fulfill({ response, json: { roomId, code } })
  })
  await old.route('**/api/v1/state', route => route.abort())
  await old.locator('dialog button.primary').click()
  await old.getByText(/房间 \d+ 已创建/).waitFor()
  await old.getByText('重新同步').waitFor()
  assert.equal(await old.getByText('还没有加入房间').count(), 0)
  await old.unroute('**/api/v1/state')
  await old.getByText('重新同步').click()
  await old.getByRole('button', { name: '开始游戏' }).waitFor()
  assert.equal(created, 1)
  // Simulate a server which supports only the original start + claim sequence.
  await old.route('**/api/v1/rooms/start', async route => {
    const headers = { ...route.request().headers() }
    delete headers.prefer
    await route.continue({ headers })
  })
  const fallbackClaim = old.waitForRequest('**/api/v1/matches/claim')
  await old.addInitScript(() => {
    if (!location.pathname.startsWith('/play/')) return
    const observer = new MutationObserver(() => {
      const config = document.querySelector('meta[name="nan-config"]')
      if (!config) return
      config.remove()
      observer.disconnect()
    })
    observer.observe(document, { childList: true, subtree: true })
  })
  const fallbackConfig = old.waitForRequest('**/config.json')
  await old.getByRole('button', { name: '开始游戏' }).click()
  await Promise.all([fallbackClaim, fallbackConfig])
  await old.waitForURL('**/play/*')
  await old.locator('iframe').waitFor()
  await old.frames()[1].waitForFunction(() => window.view?.canAct, null, { timeout: 6000 })
  assert.deepEqual(errors, [])
  console.log('Legacy response recovered after read failure without creating twice')
  await old.close()

  const owner = await open('netowner')
  await owner.locator('dialog button.primary').click()
  await owner.getByRole('button', { name: '转为旁观' }).waitFor()
  const api = app.origin + '/api/v1/'
  const post = async (page, op, data) => {
    const res = await page.request.post(api + op, { headers: { origin: app.origin }, data })
    assert.equal(res.status(), 200)
    return res.json()
  }
  const { room } = await (await owner.request.get(api + 'state')).json()
  const { token } = await post(owner, 'rooms/invite', { roomId: room.id })
  const peer = await browser.newPage()
  peer.setDefaultTimeout(6000)
  peer.on('pageerror', e => errors.push(e.message))
  await post(peer, 'register', { login: 'netpeer', name: 'netpeer', password: 'only-for-lab' })
  await post(peer, 'invites/accept', { token })
  await peer.goto(app.origin + '/#room')
  await peer.locator('.user-summary .is-online').waitFor()
  await owner.getByText('netpeer', { exact: true }).first().waitFor()
  await delay(250)
  const fullReads = [0, 0]
  for (const [i, p] of [owner, peer].entries()) {
    p.on('request', req => { if (req.url() === api + 'state') fullReads[i]++ })
  }
  for (const [sender, receiver, text] of [[owner, peer, '第一条'], [peer, owner, '第二条']]) {
    await sender.getByPlaceholder('发消息').fill(text)
    await sender.getByRole('button', { name: '发送', exact: true }).click()
    await receiver.getByText(text, { exact: true }).waitFor()
    assert.equal(await sender.getByText(text, { exact: true }).count(), 1)
  }
  await owner.getByRole('button', { name: '转为旁观' }).click()
  await peer.getByRole('button', { name: '1 号位', exact: true }).click()
  await peer.getByRole('button', { name: '转为旁观' }).waitFor()
  await owner.getByText('1 号 · 已入座', { exact: true }).waitFor()
  await delay(150)
  assert.deepEqual(fullReads, [0, 0])
  assert.deepEqual(errors, [])
  console.log('2 chats and 2 seat changes, additional state requests per client:', fullReads)
} finally {
  await browser?.close()
  await app.close()
}
