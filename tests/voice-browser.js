// Local only. A real Chrome capture track, WebCodecs, WS relay and decoded PCM.
// node tests/voice-browser.js [4|12|both] [kbps] [talkers]
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdtempDisposableSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir, cpus } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { platform } from '../server/app.js'
import { seed, createRoom } from './voice-lab.js'
const sandbox = mkdtempDisposableSync(join(tmpdir(), 'nan-audio-'))
const dir = 'output/playwright'
mkdirSync(dir, { recursive: true })
const audio = join(sandbox.path, 'tone.wav')
const wav = Buffer.alloc(44 + 48000 * 2 * 8)
wav.write('RIFF')
wav.writeUInt32LE(wav.length - 8, 4)
wav.write('WAVEfmt ', 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(1, 22)
wav.writeUInt32LE(48000, 24)
wav.writeUInt32LE(96000, 28)
wav.writeUInt16LE(2, 32)
wav.writeUInt16LE(16, 34)
wav.write('data', 36)
wav.writeUInt32LE(wav.length - 44, 40)
for (let i = 0; i < (wav.length - 44) / 2; i++)
  wav.writeInt16LE(
    Math.round(
      6400 * Math.sin((i * 2 * Math.PI * 347) / 48000) + 1250 * Math.sin((i * 2 * Math.PI * 689) / 48000),
    ),
    44 + 2 * i,
  )
writeFileSync(audio, wav)
const [mode = '4', kbps = 1800, talkers = 2] = process.argv.slice(2)
console.log({ mode, kbps, talkers, cpu: cpus()[0].model })
const app = platform({
  path: join(sandbox.path, 'voice.db'),
  port: 14811,
  gamePort: 14812,
  voice: { kbps: +kbps, talkers: +talkers },
})
seed(app.db)
let committed, changed
app.db.db.function('voice_change', () => {
  changed = true
  return 0
})
app.db.db.exec('CREATE TEMP TRIGGER voice_probe AFTER UPDATE ON room_voice BEGIN SELECT voice_change(); END')
const transact = app.db.transaction
app.db.transaction = (fn) => {
  changed = false
  const result = transact(fn)
  if (changed) committed = Date.now()
  return result
}
await app.start()
const errors = []
let browser
// Instrument only our synthetic endpoints. Zero audio in the rule messages.
function probe({ match, controller }) {
  if (parent !== window) return
  sessionStorage.setItem(match, controller)
  window.stats = { tx: [], rx: [], pcm: [], frames: [], busy: 0, cut: [], dropped: 0 }
  const Real = window.WebSocket
  window.WebSocket = class extends Real {
    constructor(...args) {
      super(...args)
      const relay = this.url.includes('/voice?')
      if (relay) window.relay = this
      this.addEventListener('message', ({ data }) => {
        if (typeof data !== 'string') {
          const stamp = new DataView(data).getUint32(2)
          stats.rx.push([Date.now(), data.byteLength, (Date.now() - stamp) | 0])
          window.last = stamp
        } else {
          const msg = JSON.parse(data)
          if (msg.type === 'snapshot') stats.frames.push(Date.now())
          if (msg.type === 'busy') stats.busy++
          if (msg.type === 'cut') stats.cut.push(Date.now())
        }
      })
    }
    send(packet) {
      if (typeof packet === 'string') return super.send(packet)
      stats.tx.push([Date.now(), packet.byteLength])
      if (window.weak) {
        if (stats.tx.length % 10 === 0) {
          stats.dropped++
          return
        }
        const delay = stats.tx.length % 50 === 49 ? 450 : 80
        this.next = Math.max(this.next || 0, performance.now() + delay)
        return setTimeout(() => {
          if (this.readyState === 1) super.send(packet)
        }, this.next - performance.now())
      }
      super.send(packet)
    }
  }
  // Record only the time of the last non-silent render quantum, never the samples.
  const connect = GainNode.prototype.connect
  GainNode.prototype.connect = function (destination, ...args) {
    if (destination === this.context.destination) {
      const monitor = this.context.createScriptProcessor(256, 1, 1)
      monitor.onaudioprocess = (e) => {
        if (e.inputBuffer.getChannelData(0).some((v) => Math.abs(v) > 0.001)) window.energy = Date.now()
      }
      connect.call(this, monitor)
      monitor.connect(destination)
    }
    return connect.call(this, destination, ...args)
  }
  const start = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (t, ...rest) {
    const peak = this.buffer.getChannelData(0).reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    const lag = (t - this.context.currentTime) * 1000
    stats.pcm.push([Date.now(), peak, ((Date.now() - last) | 0) + lag])
    return start.call(this, t, ...rest)
  }
}
const button = (p, name) => p.getByRole('button', { name, exact: true })
async function client(room, i) {
  const u = room.users[i],
    match = room.match.matchId
  const page = await browser.newPage({
    viewport: i === 1 ? { width: 390, height: 844 } : { width: 1024, height: 700 },
    hasTouch: i === 1,
  })
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') console.log('console', e.text().slice(0, 120))
  })
  await page.context().addCookies([{ name: 'nan_session', value: u.cookie.split('=')[1], url: app.origin }])
  await page.addInitScript(probe, { match, controller: u.controller })
  await page.goto(app.origin + '/play/' + match)
  await button(page, '语音设置').click()
  await button(page, '加入收听').click()
  try {
    await button(page, '本地试麦').waitFor()
  } catch (e) {
    console.log(await page.locator('body').innerText(), errors)
    throw e
  }
  await button(page, '收起').click()
  return page
}
async function speak(page, kind = '持续发言') {
  await button(page, '语音设置').click()
  await button(page, kind).click()
  if (kind === '持续发言') {
    try {
      await page.waitForFunction(() => stats.tx.length > 2)
    } catch (e) {
      await button(page, '语音设置').click()
      console.log(await page.locator('body').innerText(), errors)
      throw e
    }
  }
}
const percent = (v, f = 0.95) =>
  v.length ? Math.round(v.sort((a, b) => a - b)[Math.floor((v.length - 1) * f)]) : null
async function sample(label, ms = 3500) {
  const start = Date.now(),
    cpu = process.cpuUsage()
  await delay(ms)
  const used = process.cpuUsage(cpu),
    end = Date.now(),
    secs = (end - start) / 1000
  let up = 0,
    down = 0,
    encoded = 0,
    rx = 0,
    tx = 0,
    dropped = 0,
    busy = 0,
    heard = 0
  const lag = [],
    frames = [],
    play = []
  for (const { pages } of rooms)
    for (const p of pages) {
      const s = await p.evaluate(
        ([a, b]) =>
          Object.fromEntries(
            Object.entries(stats).map(([k, v]) => [
              k,
              Array.isArray(v) ? v.filter((e) => (e[0] ?? e) >= a && (e[0] ?? e) < b) : v,
            ]),
          ),
        [start, end],
      )
      for (const [, bytes] of s.tx) {
        up += bytes
        encoded += bytes - 8
        tx++
      }
      for (const [, bytes, age] of s.rx) {
        down += bytes
        rx++
        lag.push(age)
      }
      for (let i = 1; i < s.frames.length; i++) frames.push(s.frames[i] - s.frames[i - 1])
      if (s.pcm.some((e) => e[1] > 0.001)) heard++
      play.push(...s.pcm.map((e) => e[2]))
      dropped += s.dropped
      busy += s.busy
    }
  console.log(
    JSON.stringify({
      label,
      secs,
      tx,
      rx,
      heard,
      busy,
      dropped,
      opusKbps: tx ? +((encoded * 8) / tx / 20).toFixed(1) : 0,
      upKbps: Math.round((up * 8) / secs / 1000),
      downKbps: Math.round((down * 8) / secs / 1000),
      cpuPct: +((used.user + used.system) / 10000 / secs).toFixed(1),
      rssMiB: Math.round(process.memoryUsage.rss() / 1048576),
      networkP95: percent(lag),
      playP50: percent(play, 0.5),
      playP95: percent(play),
      frameP95: percent(frames),
    }),
  )
  return { tx, rx, heard }
}
const rooms = []
try {
  browser = await chromium.launch({
    channel: 'chrome',
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--use-file-for-fake-audio-capture=' + audio,
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
  })
  for (const n of mode === 'both' ? [4, 12] : [+mode]) {
    const room = await createRoom(app, n, 'lab' + n + '_')
    await room.start()
    room.live = await room.users[0].ws('live')
    room.pages = await Promise.all(room.users.map((u, i) => client(room, i)))
    rooms.push(room)
  }
  const r = rooms[0],
    [a, b, c] = r.pages
  const frame = b.frames()[1]
  assert.equal(await frame.evaluate(() => document.featurePolicy.allowsFeature('microphone')), false)
  await frame.evaluate(() => window.api.openVoice())
  await button(b, '本地试麦').click()
  await b.waitForFunction(() => document.querySelector('meter')?.value > 0)
  await b.screenshot({ path: dir + '/voice-mobile.png' })
  assert.equal((await sample('trial', 1200)).tx, 0)
  await button(b, '静音').click()
  await button(b, '启用按住说话').click()
  await button(b, '按住说话').focus()
  await b.keyboard.down('Space')
  await a.waitForFunction(() => stats.pcm.some((e) => e[1] > 0.001))
  await b.keyboard.up('Space')
  await delay(350)
  assert.equal((await sample('released', 1200)).tx, 0)
  await button(b, '静音').click()
  await Promise.all(rooms.flatMap(({ pages }) => pages.slice(0, 2).map((p) => speak(p))))
  await delay(800)
  const two = await sample('two per room', 5000)
  assert.equal(
    two.heard,
    rooms.reduce((sum, r) => sum + r.pages.length, 0),
  )
  for (const room of rooms) await button(room.pages[1], '静音').click()
  await a.evaluate(() => (window.weak = true))
  await sample('weak', 3500)
  await a.evaluate(() => (window.weak = false))
  await delay(1100)
  const mark = Date.now()
  await r.input(r.live, { mute: 1 })
  await c.waitForFunction((t) => stats.cut.at(-1) >= t, mark)
  await delay(400)
  const cut = await c.evaluate(
    ({ t, commit }) => ({
      commit: commit - t,
      lastRx: stats.rx.at(-1)[0] - t,
      cut: stats.cut.at(-1) - t,
      scheduled: stats.pcm.at(-1)[0] - t,
      renderTail: window.energy - commit,
    }),
    { t: mark, commit: committed },
  )
  assert.ok(Math.abs(cut.renderTail) < 150)
  console.log('elimination vs input ms', cut)
  assert.equal((await a.evaluate(() => stats.tx.at(-1)[0])) < Date.now() - 260, true)
  await a.evaluate(() => window.relay.close())
  await a.waitForFunction(() => document.querySelector('.voice-toggle')?.innerText.includes('只听'))
  await r.input(r.live, { meeting: true, mute: 0 })
  await delay(400)
  for (const room of rooms)
    for (const p of room.pages) {
      if (await button(p, '静音').count()) await button(p, '静音').click()
    }
  await Promise.all(rooms.flatMap(({ pages }) => pages.map((p) => speak(p))))
  await delay(750)
  await sample('all', 4500)
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await app.close()
  sandbox.remove()
}
