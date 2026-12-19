import assert from 'node:assert/strict'
import { mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright'
import { fullHost } from './full-host.js'

const out = process.argv[2]
const temp = mkdtempDisposableSync(join(tmpdir(), 'nan-full-'))
const results = []
let app, browser

async function account(index) {
  let cookie
  async function call(op, body) {
    const response = await fetch(app.origin + '/api/v1/' + op, {
      headers: { origin: app.origin, cookie: cookie || '', 'content-type': 'application/json' },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15000),
    })
    const data = await response.json()
    assert.equal(response.status, 200, op + ' ' + (data.error?.code ?? response.status))
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0]
    return data
  }
  await call('register', { login: 'player' + index, name: '测试' + index, password: 'only-for-lab' })
  return { call, cookie: { name: 'nan_session', value: cookie.split('=')[1], url: app.origin } }
}

async function cleanup(owner) {
  let { room } = await owner.call('state')
  if (!room) return
  if (room.matchId) {
    await owner.call('matches/abort', { matchId: room.matchId })
    room = (await owner.call('state')).room
  }
  await owner.call('rooms/close', { roomId: room.id, revision: room.revision })
}

// Observe only the public SDK handshake and seat metadata. No game-specific
// selectors, direct writes to the host database or private game state.
function probe() {
  if (window === top) return
  window.addEventListener('message', event => {
    if (event.source !== parent || event.data?.type !== 'nan.connect') return
    event.ports[0]?.addEventListener('message', ({ data }) => {
      if (data.type !== 'view') return
      const { gameId, version, me, canAct, players } = data.view
      window.__nanCheck = { gameId, version, seat: me.seat, canAct, players: players.length }
    })
  })
}

async function scenario(game, seats, accounts, total) {
  const [host] = accounts
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message.slice(0, 120)))
  page.on('response', response => {
    if (response.status() >= 400) errors.push(response.status() + ' ' + new URL(response.url()).pathname)
  })
  try {
    await page.context().addCookies([host.cookie])
    await page.addInitScript(probe)
    await page.goto(app.origin)
    await page.locator('.user-summary .is-online').waitFor()
    assert.equal(await page.locator('.grid .game').count(), total)
    await page.locator('.grid .game').getByText(game.name, { exact: true }).click()
    const create = page.locator('dialog').getByRole('button', { name: '创建房间' })
    await create.waitFor()
    const begin = performance.now()
    await create.click()
    await page.getByRole('heading', { name: /^房间 \d+/ }).waitFor()
    const roomMs = Math.round(performance.now() - begin)
    const { room } = await host.call('state')
    assert.equal(room.game.id, game.id)
    const roomId = room.id
    const count = Math.min(12, seats + 1)
    const { token } = await host.call('rooms/invite', { roomId, uses: count - 1 })
    for (let i = 1; i < count; i++) {
      await accounts[i].call('invites/accept', { token })
      if (i < seats) {
        const { revision } = (await accounts[i].call('state')).room
        await accounts[i].call('rooms/seat', { roomId, revision, seat: i + 1 })
      }
    }
    // Wait for the last join (including any spectator) before submitting
    // the guarded revision displayed by the host.
    await page.getByText('好友房 · ' + count + ' / 12 人', { exact: true }).waitFor()
    await page.getByText(seats + ' 号 · 已入座', { exact: true }).waitFor()
    const start = page.getByRole('button', { name: '开始游戏', exact: true })
    const check = async () => {
      await page.locator('iframe').waitFor()
      const frame = page.frames().find(f => f.parentFrame() === page.mainFrame())
      await frame.waitForFunction(() => window.__nanCheck?.canAct)
      const view = await frame.evaluate(() => window.__nanCheck)
      assert.deepEqual(view, { gameId: game.id, version: game.version, seat: 1, canAct: true, players: seats })
      assert(new URL(frame.url()).hostname.startsWith(game.bundleId + '.'))
      await page.locator('.play .load').waitFor({ state: 'hidden' })
    }
    const launch = performance.now()
    await start.click()
    await page.waitForURL('**/play/*')
    await check()
    const startMs = Math.round(performance.now() - launch)
    const matchId = new URL(page.url()).pathname.split('/').at(-1)
    for (let i = 1; i < count; i++) {
      const view = await accounts[i].call('matches/view', { matchId, controller: null })
      assert.equal(view.me.seat, i < seats ? i + 1 : null)
      assert.equal(view.canAct, false)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    const refresh = performance.now()
    await page.reload()
    await check()
    const reloadMs = Math.round(performance.now() - refresh)
    assert.deepEqual(errors, [])
    return { roomMs, startMs, reloadMs, spectator: count > seats }
  } finally {
    await page.close()
    await cleanup(host)
  }
}

try {
  const host = await fullHost(out, join(temp.path, 'acceptance.sqlite'), 14322)
  app = host.app
  const { games } = host
  browser = await chromium.launch({ channel: 'chrome' })
  const accounts = []
  for (let i = 0; i < 12; i++) accounts.push(await account(i))
  for (const game of games) {
    for (const seats of new Set([game.minPlayers, game.maxPlayers])) {
      const result = { id: game.id, version: game.version, seats }
      try {
        Object.assign(result, await scenario(game, seats, accounts, games.length))
        console.log('PASS', game.id, seats, result.roomMs, result.startMs, result.reloadMs)
      } catch (error) {
        result.error = error.message.slice(0, 500)
        console.error('FAIL', game.id, seats, result.error)
      }
      results.push(result)
      writeFileSync(join(out, 'browser.json'), JSON.stringify(results, null, 2))
      accounts.push(accounts.shift())
    }
  }
  assert.deepEqual(results.filter(r => r.error).map(r => r.id), [])
  console.log('Browser acceptance passed:', games.length, 'games,', results.length, 'seat configurations')
} finally {
  await browser?.close()
  await app?.close()
  temp.remove()
}
