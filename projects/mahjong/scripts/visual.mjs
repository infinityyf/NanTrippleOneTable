import { timeline } from './timeline.mjs'
// Isolated renderer fixtures. The match-level tests run separately in host.mjs.
import { chromium } from 'playwright'
import { build } from 'esbuild'
import { mkdirSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { resourceView } from '../sdk/resource-pack.mjs'
import { names, range } from '../tiles.js'
import { setup, project } from '../rules.js'
import { reduce } from '../actions.js'
import { nineWan, riverSequence } from './win-case.mjs'
const fallback = process.argv.includes('--canvas')
const out = 'output/motion/' + (fallback ? 'fallback/' : '')
mkdirSync(out, { recursive: true })
const root = 'http://127.0.0.1:19938'
const pkg = JSON.parse(readFileSync('dist/release.json', 'utf8'))
const media = resourceView(pkg.manifest.id, pkg.resources)
const testSource = (
  await build({
    stdin: {
      contents:
        "import {faces} from './art.js';import {porcelain,table} from './table.js';window.proof={faces,porcelain,table}",
      resolveDir: process.cwd(),
    },
    write: false,
    bundle: true,
  })
).outputFiles[0].text
const browser = await chromium.launch({
  channel: process.env.BROWSER || 'chrome',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } })
  if (fallback)
    await page.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type === 'webgl2' ? null : get.call(this, type, ...args)
      }
    })
  const errors = []
  page.on('pageerror', (e) => {
    console.log(e.message)
    errors.push(e.message)
  })
  const files = {
    ...pkg.files,
    'index.html': media.html(pkg.files['index.html']),
    'game.css': media.expand(pkg.files['game.css']),
    'config.js': media.module + 'export default ' + JSON.stringify(root),
    '': `<html><style>*{margin:0;border:none}iframe{width:100vw;height:100vh;display:block}</style><script>
 addEventListener('message',e=>{
  if(e.data?.type!=='nan.ready'||window.ready)return
  const c=new MessageChannel();window.sendView=view=>c.port1.postMessage({type:'view',view})
  window.lastAction=null
  c.port1.onmessage=event=>{window.lastAction=event.data.body.action;c.port1.postMessage({type:"reply",id:event.data.id,result:{}})}
  e.source.postMessage({type:'nan.connect',sdk:1},location.origin,[c.port2])
  window.ready=true
 })
 </script><iframe src="/index.html"></iframe></html>`,
  }
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url()),
      path = url.pathname.slice(1)
    if (url.origin !== root) return route.abort()
    if (path.startsWith('assets/') && /^[a-f0-9]{64}.webp$/.test(path.split('/').at(-1)))
      return route.fulfill({ path: 'dist/resources/' + path.split('/').at(-1) })
    if (!Object.hasOwn(files, path)) return route.abort()
    return route.fulfill({
      body: files[path],
      contentType: path.endsWith('.js')
        ? 'text/javascript'
        : path.endsWith('.css')
          ? 'text/css'
          : 'text/html',
    })
  })
  await page.goto(root)
  await page.waitForFunction(() => window.ready, null, { timeout: 8000 })
  const frame = page.frames().find((f) => f.url().endsWith('index.html'))
  if (process.argv.includes('--timeline')) {
    await timeline(page, frame, out, pkg.manifest)
    assert.deepEqual(errors, [])
  } else {
    await frame.addScriptTag({ content: testSource })
    const margins = await frame.evaluate(() => {
      const layers = window.proof.faces()
      return layers.map((c) => {
        const { width: w, height: h } = c
        const a = c.getContext('2d').getImageData(0, 0, w, h).data
        let x0 = w,
          y0 = h,
          x1 = 0,
          y1 = 0,
          count = 0
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            if (a[4 * (x + w * y) + 3] < 5) continue
            x0 = Math.min(x, x0)
            y0 = Math.min(y, y0)
            x1 = Math.max(x, x1)
            y1 = Math.max(y, y1)
            count++
          }
        // Independently recover the number of pips and shafts from pixels.
        // An outer circle and all its enclosed petals count as a single mark.
        const seen = new Uint8Array(w * h),
          boxes = []
        for (let start = 0; start < w * h; start++) {
          if (seen[start] || a[4 * start + 3] < 140) continue
          const stack = [start]
          let l = w,
            r = 0,
            b = 0,
            t = h
          while (stack.length) {
            const i = stack.pop()
            if (seen[i] || a[4 * i + 3] < 140) continue
            seen[i] = 1
            const x = i % w,
              y = Math.floor(i / w)
            l = Math.min(l, x)
            r = Math.max(r, x)
            t = Math.min(t, y)
            b = Math.max(b, y)
            stack.push(i - w, i + w, i - 1, i + 1, i - w - 1, i + w + 1, i - w + 1, i + w - 1)
          }
          if ((r - l) * (b - t) > 35) boxes.push({ l, r, t, b })
        }
        const marks = boxes.filter(
          (p) => !boxes.some((q) => p !== q && q.l <= p.l && q.t <= p.t && q.r >= p.r && q.b >= p.b),
        ).length
        return { marks, edges: [x0 / w, y0 / h, (w - 1 - x1) / w, (h - 1 - y1) / h], count }
      })
    })
    console.log('layers', margins.length, 'minimum whitespace', Math.min(...margins.flatMap((m) => m.edges)))
    assert.equal(margins.length, 42)
    const pipCount = margins.slice(9, 18).map((m) => m.marks)
    const reedCount = margins.slice(19, 27).map((m) => m.marks)
    console.log('circles', pipCount.join(), 'bamboos', reedCount.join())
    const players = range(4).map((n) => ({
      id: 'local-' + n,
      name: ['青岚', '明月', '清和', '秋水'][n],
      seat: n + 1,
      avatar: [0, 4, 3, 2][n],
    }))
    const me = players[0]
    const data = project(setup({ seats: [1, 2, 3, 4] }), 1)
    const v = {
      gameId: 'mahjong',
      matchId: 'visual',
      game: pkg.manifest,
      players,
      me,
      data,
      status: 'active',
      canAct: true,
      window: 2,
    }
    const hand = [1, 8, 9, 11, 13, 15, 18, 20, 24, 26, 31, 33, 33]
    Object.assign(data, {
      hand,
      mode: 'classic',
      dealer: 4,
      left: 78,
      round: 1,
      turn: 4,
      phase: 'reply',
      offer: { kind: 'discard', tiles: [33], from: 4 },
      actions: [{ type: 'pong', tile: 33 }, { type: 'pass' }],
      events: [{ id: 1, seat: 4, tile: 33, kind: '出牌' }],
    })
    for (const p of data.players) {
      p.count = 13
      p.river = [[14], [25], [29], [0, 33]][p.seat - 1]
    }
    const snap = async (name, w, h) => {
      await page.setViewportSize({ width: w, height: h })
      await page.evaluate((v) => window.sendView(v), v)
      await page.waitForTimeout(630)
      await page.screenshot({ path: out + name + '.png' })
      const overlaps = await frame.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll('#actions button'))
        const status = document.querySelector('#status').getBoundingClientRect()
        const rects = buttons
          .concat(Array.from(document.querySelectorAll('button.hit')))
          .map((el) => el.getBoundingClientRect())
        const collides = (a, b) =>
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3 &&
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3
        return rects.filter(
          (r, i) =>
            r.left < 0 ||
            r.top < 0 ||
            r.bottom > innerHeight ||
            r.right > innerWidth ||
            (i < buttons.length && (collides(r, status) || rects.slice(i + 1).some((b) => collides(b, r)))),
        ).length
      })
      assert.equal(overlaps, 0, name + ' overlapping or clipped touch targets')
    }
    await snap('response', 1660, 850)
    const renderer = await frame.locator('#board').getAttribute('data-renderer')
    assert.equal(renderer, fallback ? 'Canvas2D' : 'WebGL2')
    console.log(renderer)
    await frame.getByRole('button', { name: '碰', exact: true }).click({ timeout: 3000 })
    await page.waitForFunction(() => window.lastAction !== null, null, { timeout: 1800 })
    assert.deepEqual(await page.evaluate(() => window.lastAction), { type: 'pong', tile: 33 })
    await snap('compact', 844, 390)
    await snap('tall', 390, 844)
    await snap('ipad', 768, 1024)
    await snap('square', 900, 900)
    await snap('ultra', 1920, 680)
    data.actions = [
      { type: 'chi', start: 19, tile: 21 },
      { type: 'chi', start: 20, tile: 21 },
      { type: 'chi', start: 21, tile: 21 },
      { type: 'pong', tile: 21 },
      { type: 'pass' },
    ]
    data.offer.tiles = [21]
    data.players[3].river[1] = 21
    data.events[0].tile = 21
    await snap('choices', 1280, 720)
    await snap('multi', 390, 750)
    await snap('multiWide', 844, 390)
    data.phase = 'play'
    data.offer = null
    data.turn = 1
    data.drawn = 31
    data.hand = [0, 3, 4, 5, 6, 10, 12, 14, 16, 17, 19, 23, 25, 31]
    data.actions = [
      { type: 'hu', tile: 31 },
      { type: 'hidden', tile: 17 },
      ...data.hand.map((tile) => ({ type: 'discard', tile })),
    ]
    await snap('win', 1440, 810)
    await frame.locator('.hit').nth(2).click()
    await page.waitForTimeout(500)
    await page.screenshot({ path: out + 'lift.png' })
    assert.equal(await frame.locator('.hit[aria-pressed=true]').count(), 1)
    data.hand = [...range(13), 20, 31, 32, 33]
    data.mode = 'tw'
    data.drawn = 33
    data.actions = data.hand.map((tile) => ({ type: 'discard', tile }))
    await snap('seventeen', 1024, 720)
    await snap('narrow', 360, 760)
    const state = nineWan()
    v.matchId = 'nine-wan'
    v.data = project(structuredClone(state), 1)
    await snap('nine-offer', 1360, 720)
    assert.equal(await frame.locator('.win-seal').count(), 0)
    await frame.getByRole('button', { name: '胡 九万', exact: true }).click({ timeout: 3000 })
    await page.waitForFunction(() => window.lastAction?.type === 'hu', null, { timeout: 1800 })
    const action = await page.evaluate(() => window.lastAction)
    assert.deepEqual(action, { type: 'hu', tile: 8 })
    reduce(state, { seat: 1, action })
    v.window++
    v.data = project(state, 1)
    await snap('nine-claimed', 1360, 720)
    await frame.locator('#board[data-motion="idle"]').waitFor()
    assert.equal(await frame.locator('.win-seal').getAttribute('aria-label'), '已胡 九万')
    assert.equal(await frame.locator('.hit').count(), 4)
    await snap('nine-portrait', 390, 844)
    v.me = { seat: null, id: 'observer' }
    v.canAct = false
    v.data = project(state, null)
    await snap('nine-spectator', 1024, 768)
    assert.equal(await frame.locator('.hit,.win-seal').count(), 0)
    const { third, done } = riverSequence()
    v.matchId = 'river-wins'
    v.me = me
    v.canAct = true
    v.data = project(third, 1)
    await snap('river-wins', 844, 390)
    v.window++
    v.canAct = false
    v.data = project(done, 1)
    v.status = 'finished'
    await snap('river-summary', 390, 844)
    assert.deepEqual(
      await frame.locator('.result-wins canvas').evaluateAll((a) => a.map((x) => x.ariaLabel)),
      ['九万', '九万', '六万'],
    )
    await page.setViewportSize({ width: 1458, height: 934 })
    await frame.evaluate(() => {
      const canvas = document.querySelector('#board')
      const g = window.proof

      document.querySelector('main').hidden = true
      // Render all faces with the production WebGL pipeline, in one contact sheet.
      const old = canvas
      const c = document.createElement('canvas')
      old.replaceWith(c)
      const shadow = document.querySelector('#shadows')
      const div = document.createElement('div')
      const gallery = g.table(c, document.querySelector('#felt'), shadow, div, { nameOf: () => '' })
      window.captureRow = (hand) => {
        gallery(
          {
            me: { seat: 1 },
            data: {
              events: [],
              hand,
              drawn: null,
              players: [{ seat: 1, melds: [], wins: [], count: hand.length, river: [] }],
              seats: [1],
              left: 0,
              actions: [],
            },
          },
          [],
        )
      }
      c.id = 'gallery'
    })
    const { writeFileSync } = await import('node:fs')
    const png = await frame.evaluate(() => {
      const canvas = document.querySelector('#gallery')
      const sheet = document.createElement('canvas')
      const columns = 9,
        w = 100,
        h = 157
      sheet.width = w * columns + 60
      sheet.height = h * 5 + 28
      const g = sheet.getContext('2d')
      g.fillStyle = '#072e2c'
      g.fillRect(0, 0, sheet.width, sheet.height)
      for (let row = 0; row < 5; row++) {
        const count = [9, 9, 9, 7, 8][row]
        const hand = Array.from({ length: count }, (_, i) => (row === 4 ? 34 : row * 9) + i)
        window.captureRow(hand)
        const width = (innerWidth * 0.92) / (14 * 1.025 + 0.36)
        const size = width * 1.025 * count + 4
        for (const el of [document.querySelector('#shadows'), canvas])
          g.drawImage(
            el,
            (innerWidth - size) / 2,
            innerHeight * 0.894 - 76,
            size,
            156,
            (sheet.width - size) / 2,
            14 + h * row,
            size,
            156,
          )
      }
      return sheet.toDataURL()
    })
    writeFileSync(out + 'tiles.png', Buffer.from(png.split(',')[1], 'base64'))
    assert.deepEqual(errors, [])
    assert.deepEqual(pipCount, [1, 2, 3, 4, 5, 6, 7, 8, 9])
    assert.deepEqual(reedCount, [2, 3, 4, 5, 6, 7, 8, 9])
    for (const [t, m] of margins.entries()) {
      assert.ok(m.count > 650, names[t])
      assert.ok(Math.min(...m.edges) >= 0.075, names[t] + ' ' + m.edges)
    }
    console.log('PASS')
  }
} finally {
  await browser.close()
}
