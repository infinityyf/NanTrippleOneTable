// Real browser, SDK and isolated host. Delay both TCP directions, including WebSocket.
// node tests/latency-browser.js [round trip ms] [turn|clock] [rounds]
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempDisposableSync } from 'node:fs'
import { createServer, connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { platform } from '../server/app.js'
import { install } from '../server/catalog.js'
import { createRoom } from './voice-lab.js'

const [rtt = '250', mode = 'turn', rounds = '10'] = process.argv.slice(2)
const clock = mode === 'clock'
const game = { id: 'latency-lab', version: '1.0.0' }
const tmp = mkdtempDisposableSync(join(tmpdir(), 'nan-link-'))
const port = 15463,
  front = 15462
const app = platform({
  port,
  gamePort: 15464,
  origin: 'http://127.0.0.1:' + front,
  path: join(tmp.path, 'db'),
})
const clients = new Set()
const streams = new Set(),
  stalled = new Set()
let lag = 0,
  bytes = 0,
  requests = 0
const proxy = createServer((client) => {
  clients.add(client)
  const host = connect(port, '127.0.0.1')
  for (const [from, to] of [
    [client, host],
    [host, client],
  ]) {
    from.setNoDelay(true)
    from.on('error', () => from.destroy())
    from.on('close', () => {
      streams.delete(client)
      stalled.delete(client)
      clients.delete(client)
      to.destroy()
    })
    from.on('data', (part) => {
      if (from === client && part.toString('ascii', 0, 32).startsWith('GET /api/v1/live?'))
        streams.add(client)
      if (stalled.has(client)) return
      if (from === host) bytes += part.length
      setTimeout(() => {
        if (!to.destroyed) to.write(part)
      }, lag)
    })
  }
})
function rule({ op, seats, state = { n: 0 }, inputs = [], action }) {
  const out = {}
  if (op === 'act' && action.start) out.running = true
  else if (op === 'act') state.n++
  if (op === 'frame') state.n += inputs.length
  return {
    out,
    state,
    views: [null, ...seats].map((seat) => ({
      n: state.n,
      seat,
      board: Array.from({ length: 80 }, (_, i) => [i, i % 7, i % 9, i % 3]),
    })),
  }
}
const candidate = {
  manifest: { ...game, driver: 'latency-v1', description: 'test', name: 'test', genre: 'test', sdk: 1 },
  contract: { min: 2, max: 4, action: {}, view: {}, ...(clock ? { realtime: 1 } : {}) },
  files: {
    'index.html': '<script type="module" src="/client.js"></script>',
    'client.js': `import {connect} from '/sdk/client.js';import host from '/config.js'
 window.seen={}
 window.api=connect({host,onView:v=>{window.v=v;seen[v.data.n]??=Date.now()},onStatus:b=>window.online=b})`,
  },
  worker:
    rule.toString() +
    ';if(nanInput.op==="stream")globalThis.nanFrame=rule;else console.log(JSON.stringify(rule(nanInput)))',
}
let browser
try {
  app.db.transaction(() => install(app.db, candidate, { seed: true }))
  await app.start()
  proxy.listen(front, '127.0.0.1')
  await once(proxy, 'listening')
  const room = await createRoom(app, 4, 'bench', 1, game)
  browser = await chromium.launch({ channel: 'chrome' })
  const errors = []
  const pages = await Promise.all(
    room.users.map(async (u, i) => {
      const page = await browser.newPage()
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('request', (r) => {
        if (r.url().endsWith('/matches/view')) requests++
      })
      await page
        .context()
        .addCookies([{ name: 'nan_session', value: u.cookie.split('=')[1], url: app.origin }])
      await page.addInitScript(
        ([match, key]) => {
          if (window === top && key) sessionStorage.setItem(match, key)
        },
        [room.match.matchId, u.controller],
      )
      await page.goto(app.origin + '/play/' + room.match.matchId)
      await page.locator('iframe').waitFor()
      const frame = page.frames().find((f) => f !== page.mainFrame())
      await frame.waitForFunction(() => window.v && window.online)
      assert.equal(await frame.evaluate(() => v.data.seat), i === 4 ? null : i + 1)
      return frame
    }),
  )
  if (clock) await room.start()
  await delay(550)
  lag = Number(rtt) / 2
  bytes = requests = 0
  const samples = [],
    acks = []
  const begin = Date.now()
  for (let n = 1; n <= Number(rounds); n++) {
    const actor = pages[n % 4]
    const [sent, received] = await actor.evaluate(async (clock) => {
      const start = Date.now()
      if (clock) await api.input({ action: 'step' })
      else await api.act({ action: 'step' }, v.window)
      return [start, Date.now()]
    }, clock)
    acks.push(received - sent)
    const ends = await Promise.all(
      pages.map(async (f) => {
        await f.waitForFunction((n) => !!seen[n], n, { timeout: 5000 })
        return f.evaluate((n) => seen[n], n)
      }),
    )
    samples.push(Math.max(...ends) - sent)
  }
  const report = (arr) => {
    arr.sort((a, b) => a - b)
    const mid = Math.floor(arr.length / 2)
    return {
      median: arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2,
      p95: arr[Math.ceil(arr.length * 0.95) - 1],
    }
  }
  console.log({
    mode,
    rtt,
    rounds,
    allScreens: report(samples),
    acks: report(acks),
    requests,
    bytes,
    kbps: Math.round((8 * bytes) / (Date.now() - begin)),
  })
  // Exercise disconnection and catch-up while a peer acts.
  // Keep the outage separate from the steady-state timings.
  const before = Number(rounds)
  const viewer = pages[0]
  const loaded = viewer.page().url()
  await viewer.page().context().setOffline(true)
  await viewer.waitForFunction(() => !online, null, { timeout: 5000 })
  await pages[1].evaluate(async (clock) => {
    if (clock) await api.input({ action: 'step' })
    else await api.act({ action: 'step' }, v.window)
  }, clock)
  const resumed = Date.now()
  await viewer.page().context().setOffline(false)
  await viewer.waitForFunction((n) => online && v.data.n === n, before + 1, { timeout: 8000 })
  assert.equal(viewer.page().url(), loaded)
  assert.equal(await viewer.evaluate(() => v.canAct), true)
  console.log({ resumeMs: Date.now() - resumed })
  // Verify the recovered controller can submit again, including a simultaneous
  // four-seat input round on a busy real-time link.
  const actors = clock ? pages.slice(0, 4) : [viewer]
  await Promise.all(
    actors.map((f) =>
      f.evaluate(async (clock) => {
        if (clock) await api.input({ action: 'again' })
        else await api.act({ action: 'again' }, v.window)
      }, clock),
    ),
  )
  await Promise.all(
    pages.map((f) => f.waitForFunction((n) => v.data.n === n, before + 1 + actors.length, { timeout: 5000 })),
  )
  console.log('all seats and spectator converged after reconnect')
  if (process.argv.includes('--stall')) {
    // A black hole produces no TCP close and no browser offline event.
    // Only connections open at the fault are stalled, so reconnect can succeed.
    await delay(Number(rtt) + 300)
    for (const socket of streams) stalled.add(socket)
    assert.ok(stalled.size >= pages.length)
    const fault = Date.now()
    while ([...streams].filter((s) => !stalled.has(s)).length < pages.length) {
      assert.ok(Date.now() - fault < 17000, 'half-open sockets did not reconnect')
      await delay(100)
    }
    await delay(Number(rtt) * 2 + 500)
    const expected = before + 2 + actors.length
    await viewer.evaluate(async (clock) => {
      if (clock) await api.input({ action: 'after-stall' })
      else await api.act({ action: 'after-stall' }, v.window)
    }, clock)
    await Promise.all(
      pages.map((f) => f.waitForFunction((n) => online && v.data.n === n, expected, { timeout: 4500 })),
    )
    console.log('half-open recovery including new action, ms', Date.now() - fault)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  proxy.close()
  for (const client of clients) client.destroy()
  await app.close()
  tmp.remove()
}
