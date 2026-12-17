import { promote, stubRule } from './promote-fixture.js'
// Count actual requests at the HTTP origin. Browser response events include memory cache hits.
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { channel } from 'node:diagnostics_channel'
import { tmpdir } from 'node:os'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { once } from 'node:events'
import { generateKeyPairSync, sign } from 'node:crypto'
import assert from 'node:assert/strict'
import { platform } from '../server/app.js'
import { bind, installSigned } from '../server/packages.js'
import { release } from '../server/catalog.js'
import { buildResources, fileKey } from '../sdk/resource-pack.mjs'
const home = 'http://127.0.0.1:14688'
const tmp = mkdtempSync(join(tmpdir(), 'nan-resource-browser-'))
const input = join(tmp, 'input'),
  files = join(tmp, 'files')
const app = platform({ path: join(tmp, 'test.db'), origin: home, port: 14686, gamePort: 14687 })
const db = app.db,
  id = 'cache-probe'
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
bind(db, id, publicKey.export({ type: 'spki', format: 'pem' }))
for (const part of ['boot', 'play']) mkdirSync(join(input, part), { recursive: true })
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)
writeFileSync(join(input, 'boot', 'one.png'), png)
async function install(version) {
  writeFileSync(join(input, 'play', 'two.png'), Buffer.concat([png, Buffer.from(version)]))
  const resources = buildResources(input, files)
  const bytes = Buffer.from(
    JSON.stringify({
      format: 1,
      manifest: { id, version, name: 'test', description: 'test', genre: 'test', driver: 'check-v1', sdk: 1 },
      worker: stubRule,
      contract: { min: 1, max: 2, action: {}, view: {} },
      resources,
      files: {
        'index.html':
          '<!doctype html><html><head></head><body><script type="module" src="client.js"></script><img id="initial" src="nan-asset:boot/one.png"><button id="load">Show</button></body></html>',
        'client.js':
          "import {asset} from '/sdk/resources.js';document.querySelector('#load').onclick=()=>{const i=new Image();i.id='detail';i.src=asset('play/two.png');document.body.append(i)}",
      },
    }),
  )
  installSigned(db, id, bytes, sign(null, bytes, privateKey).toString('base64'), files)
  await promote(db, id, version)
  return {
    src: 'http://' + release(db, id, version).bundleId + '.game-' + id + '.localhost:14687/index.html',
    changed: fileKey(resources.entries[1]),
  }
}
const v1 = await install('1.0.0'),
  v2 = await install('1.1.0')
const req = []
const scripts = []
const track = ({ request }) => {
  if (request.url === '/client.js') scripts.push(request.headers.host)
  if (request.url.startsWith('/assets/')) req.push(request.url.split('/').at(-1))
}
const log = channel('http.server.request.start')
const shell = createServer((r, res) => {
  const version = r.url === '/v2' ? v2 : v1
  res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
  res.end('<iframe sandbox="allow-scripts allow-same-origin" src="' + version.src + '"></iframe>')
})
const launch = () =>
  chromium.launchPersistentContext(join(tmp, 'browser'), { channel: 'chrome', headless: true })
let browser = await launch()
try {
  await app.start()
  shell.listen(14688, '127.0.0.1')
  await once(shell, 'listening')
  log.subscribe(track)
  let p = await browser.newPage()
  p.setDefaultTimeout(5000)
  let f = p.frameLocator('iframe')
  async function go(s) {
    req.length = 0
    await p.goto(home + s)
    await f.locator('#initial').evaluate((img) => img.decode())
    const startup = req.slice()
    await f.locator('#load').click()
    await f.locator('#detail').evaluate((img) => img.decode())
    const more = req.slice(startup.length)
    console.log(s, 'origin transfers: startup', startup.length, 'click', more.length)
    return { startup, more }
  }
  const a = await go('/v1')
  assert.equal(a.startup.length, 1)
  assert.deepEqual(a.more, [v1.changed])
  assert.deepEqual(await go('/v1'), { startup: [], more: [] })
  await browser.close()
  browser = await launch()
  p = await browser.newPage()
  p.setDefaultTimeout(5000)
  f = p.frameLocator('iframe')
  console.log('Chrome restarted with the same profile')
  assert.deepEqual(await go('/v1'), { startup: [], more: [] })
  assert.deepEqual(await go('/v2'), { startup: [], more: [v2.changed] })
  assert.deepEqual(await go('/v1'), { startup: [], more: [] })
  assert.deepEqual(scripts, [new URL(v1.src).host, new URL(v2.src).host])
} finally {
  log.unsubscribe(track)
  await browser.close()
  shell.close()
  await app.close()
}
