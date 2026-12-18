// Reproduce event frames with the actual personal view, scene and radar code.
// The local image resolver serves only the game resource pack. No live rooms.
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import assert from 'node:assert/strict'
import driver from '../rules.js'
import { launch, place } from '../setup.js'
import { trigger, tickMap } from '../events.js'
import { project } from '../view.js'
import { maps } from '../maps.js'
import { along, tracks } from '../hazards.js'

const bundle = await build({
  entryPoints: ['scene.js'],
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'iife',
  globalName: 'scene',
  plugins: [
    {
      name: 'local-assets',
      setup(b) {
        b.onResolve({ filter: /sdk\/resources\.js$/ }, () => ({ path: 'images', namespace: 'local' }))
        b.onLoad({ filter: /.*/, namespace: 'local' }, () => ({
          contents: "export const asset=key=>'https://scene.invalid/'+key",
        }))
      },
    },
  ],
})
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const dir = 'output/mechanisms'
mkdirSync(dir, { recursive: true })
const cases = [
  [1, '气闸'],
  [2, '气闸'],
  [3, '穿梭机故障'],
  [4, '锁门'],
  [4, '吊灯'],
  [5, '锁门'],
  [6, '滚石'],
  [6, '南桥坍塌'],
  [7, '锁门'],
  [8, '锁门'],
  [8, '蝗虫群'],
  [9, '牺牲铃'],
  [10, '校车'],
  [10, '随机锁门'],
  [11, '失控列车'],
  [12, '地陷'],
  [12, '巨兽预警'],
]
try {
  const page = await browser.newPage({ viewport: { width: 1060, height: 384 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('requestfailed', (r) => errors.push(r.url()))
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url()),
      base = resolve('resources')
    const path = resolve(base, url.pathname.slice(1))
    assert.equal(url.hostname, 'scene.invalid')
    assert.ok(path.startsWith(base + sep) && path.endsWith('.png'))
    await route.fulfill({ path, contentType: 'image/png' })
  })
  await page.setContent(
    '<body style="margin:0;background:#0b1521;display:flex;gap:8px"><canvas id="world" width="540" height="384"></canvas><canvas id="radar" width="512" height="384"></canvas></body>',
  )
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await page.evaluate(() => {
    window.pending = []
    const native = window.Image
    window.Image = class extends native {
      constructor() {
        super()
        window.pending.push(this)
      }
    }
  })
  const gallery = []
  for (const [map, name] of cases) {
    const s = driver.setup({ seats: [1, 2, 3, 4, 5, 6] })
    Object.assign(s, { map, mode: map === 9 ? 'corruption' : 'plus', last: 0 })
    s.ps.forEach((p, i) => Object.assign(p, i ? { role: 'goose', team: '鹅' } : { role: 'duck', team: '鸭' }))
    launch(s)
    const m = maps[map],
      actor = s.ps[1],
      line = tracks[name]
    let node = m.hazards[name] ?? 12
    if (name === '巨兽预警') {
      tickMap(s, 8000)
      node = s.warning.i
    } else {
      trigger(s, name, node, s.ps[0])
      node = s.event.node
      if (line) s.t += line.seconds * 640
    }
    const center = line ? along(line, line.length / 2) : m.nodes[node]
    place(actor, { x: center.x, y: center.y, z: 0 })
    const v = project(s, actor.id)
    await page.evaluate(async (v) => {
      const paint = () => {
        scene.resetCamera()
        scene.paint(document.querySelector('#world'), v, 1250, String, null)
        scene.drawMap(document.querySelector('#radar'), v, true)
      }
      for (let pass = 0; pass < 4; pass++) {
        paint()
        if (!pending.length) break
        await Promise.all(pending.splice(0).map((i) => i.decode()))
      }
      paint()
    }, v)
    const file = map + '-' + name + '.png'
    await page.screenshot({ path: dir + '/' + file })
    gallery.push(
      '<article><h2>' + m.name + ' · ' + name + '</h2><img loading="lazy" src="' + file + '"></article>',
    )
  }
  assert.deepEqual(errors, [])
  writeFileSync(
    dir + '/index.html',
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>机关判定与预警</title><style>body{margin:30px auto;padding:0 18px;max-width:1060px;background:#0d1422;color:#ebf2ff;font:16px/1.6 system-ui}p{color:#abc1d7}h2{font-size:18px;color:#fbd78d}article{margin:36px 0}img{width:100%;display:block;border-radius:6px}</style><h1>地图机关与预警</h1><p>左侧为场景，右侧为同一时刻的地图。使用测试局面把观察席放在机关附近，便于核对位置。伤害与免疫由规则测试另行验证。</p>' +
      gallery.join(''),
  )
  console.log('已核对场景和路线图渲染', gallery.length)
} finally {
  await browser.close()
}
