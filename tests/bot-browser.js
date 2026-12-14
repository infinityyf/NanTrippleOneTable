// One explicitly supplied, locally trusted candidate per disposable instance.
// Usage: node tests/bot-browser.js <assigned id> <path to release.json>
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { platform } from '../server/app.js'
import { loadPacket, packet } from '../server/packages.js'
import { install } from '../server/catalog.js'
import { verifyPack } from '../sdk/resource-pack.mjs'
import { verifyRelease } from '../server/preflight.js'

const [id, path] = process.argv.slice(2)
const candidate = packet.parse(JSON.parse(loadPacket(path)))
assert.equal(candidate.manifest.id, id)
const { min, max, bot } = candidate.contract
assert.equal(bot, 1)
const sandbox = mkdtempDisposableSync(join(tmpdir(), 'nan-bot-ui-'))
const app = platform({
  path: join(sandbox.path, 'isolated.db'),
  port: 14751,
  gamePort: 14752,
  delivery: false,
})
const { db } = app
const output = 'output/playwright'
mkdirSync(output, { recursive: true })
let browser
try {
  if (candidate.resources)
    verifyPack(candidate.resources, join(dirname(path), 'resources'), join(db.resourceRoot, id))
  db.transaction(() => install(db, candidate, { seed: true }))
  await verifyRelease(db, id, candidate.manifest.version)
  await app.start()
  const discovery = await (await fetch(app.origin + '/.well-known/nan-platform.json')).json()
  assert.equal(discovery.bots.format, 1)
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1280, height: 880 } })
  page.setDefaultTimeout(7000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  await page.goto(app.origin)
  await page.getByText(candidate.manifest.name, { exact: true }).click()
  await click('还没有账号？立即注册')
  for (const [name, value] of Object.entries({
    login: 'test_user',
    name: '测试席',
    password: 'local-test-only',
  }))
    await page.locator('[name=' + name + ']').fill(value)
  await click('注册并登录')
  await page.locator('dialog').getByRole('button', { name: '创建房间' }).click()
  await button(max + ' 号位添加 AI').waitFor()
  assert.equal(await page.getByRole('button', { name: /准备/ }).count(), 0)
  const add = async (s) => {
    await click(s + ' 号位添加 AI')
    await button('移除 ' + s + ' 号位 AI').waitFor()
  }
  await add(max)
  await click('移除 ' + max + ' 号位 AI')
  await button(max + ' 号位添加 AI').waitFor()
  await add(max)
  for (let i = 2; i < min; i++) await add(i)
  for (const [width, height] of [
    [1280, 880],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    await page.screenshot({ path: join(output, id + '-room-' + width + '.png'), fullPage: true })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  const visibleRoster = async () => {
    await page.locator('iframe').waitFor()
    await page.locator('.play .load').waitFor({ state: 'hidden' })
    await page
      .frameLocator('iframe')
      .getByText(/机器人/)
      .filter({ visible: true })
      .first()
      .waitFor()
  }
  await click('开始游戏')
  await visibleRoster()
  assert.equal(db.one('SELECT count(*) n FROM participants WHERE controller IS NOT NULL').n, 1)
  await delay(250)
  await page.screenshot({ path: join(output, id + '-mixed.png') })
  await click('返回房间')
  await click('中止本局')
  await click('确认')
  await click('转为旁观')
  await add(1)
  await click('开始游戏')
  await visibleRoster()
  const get = () => db.one('SELECT id,window,ended FROM matches ORDER BY created DESC LIMIT 1')
  for (let i = 0; i < 130 && get().window < 3 && !get().ended; i++) await delay(100)
  const m = get()
  assert.ok(m.window >= 3 || m.ended, 'No public bot progress')
  assert.equal(db.one('SELECT count(*) n FROM match_bots WHERE failures>0').n, 0)
  await page.reload()
  await visibleRoster()
  await delay(320)
  await page.screenshot({ path: join(output, id + '-match.png') })
  await click('返回房间')
  if (!get().ended) {
    await click('中止本局')
    await click('确认')
  }
  await button('移除 1 号位 AI').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    id,
    candidate.manifest.version,
    'min/max preflight, room, SDK, bot moves, reload, return OK',
    m.window,
  )
} finally {
  await browser?.close()
  await app.close()
  sandbox.remove()
}
