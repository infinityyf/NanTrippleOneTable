// Run from the game root after building. This preview owns a separate loopback port and no real seats.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { maps } from '../maps.js'
import { interactions } from './interactions.mjs'

const port = Number(process.env.GGD_TEST_PORT || 19648)
const origin = 'http://127.0.0.1:' + port
const errors = []
mkdirSync('output/playwright', { recursive: true })
const server = spawn(process.execPath, ['preview.js'], {
  env: { ...process.env, PORT: String(port) },
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'inherit'],
})
let browser
try {
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => {
      throw Error('联调服务启动失败，请检查构建产物和测试端口')
    }),
  ])
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  await interactions(browser, origin)
  if (!process.argv.includes('--maps-only') && !process.argv.includes('--layers-only')) await meeting()
  await atlas()
  assert.deepEqual(errors, [])
  console.log(
    process.argv.includes('--layers-only')
      ? '双层往返、射线预警与指令回执通过'
      : process.argv.includes('--maps-only')
        ? '十二图、庄园机关、双层往返与指令回执通过'
        : '四席投票结算、刷新恢复、十二图、庄园机关、双层往返、画册与指令回执通过',
  )
} finally {
  server.kill()
  await browser?.close()
}

async function client(seat = 1) {
  const page = await browser.newPage({ viewport: { width: 1230, height: 850 } })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
  })
  page.setDefaultTimeout(18000)
  await page.goto(origin)
  const f = page.frameLocator('iframe')
  await page.locator('#seat option[value="' + seat + '"]').waitFor({ state: 'attached' })
  if (seat !== 1) await page.locator('#seat').selectOption(String(seat))
  const button = (key) => f.locator('[data-do="' + key + '"]')
  const shot = async (name) => {
    await wait(200)
    await page.screenshot({ path: 'output/playwright/' + name + '.png' })
  }
  return { page, f, button, shot }
}

async function reset(page, f, n) {
  const old = await page.locator('#seat').getAttribute('data-match')
  await page.locator('#n').selectOption(String(n))
  await page.locator('#bots').selectOption('0')
  await page.locator('button').click()
  await page.waitForFunction((previous) => document.querySelector('#seat').dataset.match !== previous, old)
  await f.locator('#mode').waitFor()
  await f.locator('.person').nth(n).waitFor({ state: 'detached' })
  await f
    .locator('.person')
    .nth(n - 1)
    .waitFor()
  assert.equal(await f.locator('.person').count(), n)
}

async function meeting() {
  const { page: p, f, button, shot } = await client()
  await reset(p, f, 4)
  await f.locator('#mode').selectOption('classic')
  for (const [name, value] of [
    ['talk', '5'],
    ['vote', '25'],
  ]) {
    const field = f.locator('[data-setting="' + name + '"]')
    await field.fill(value)
    await field.press('Tab')
  }
  await button('pool').click()
  for (const r of ['mimic', 'vigilante', 'celebrity', 'sheriff', 'assassin', 'cannibal', 'spy'])
    await button('ban:' + r).click()
  await f.locator('#close').click()
  await button('start').click()
  await f.locator('#world').waitFor()
  const others = await Promise.all([2, 3, 4].map(client))
  const frames = [f, ...others.map((o) => o.f)]
  await wait(350)
  const roles = await Promise.all(frames.map((frame) => frame.locator('#hud').innerText()))
  const duck = roles.findIndex((x) => x.includes('普通鸭')) + 1
  assert.ok(duck)
  await p.keyboard.down('ArrowLeft')
  await wait(380)
  await p.keyboard.up('ArrowLeft')
  await button('text').click()
  await f.locator('#messages input').fill('位置确认')
  await f.locator('#send').click()
  await f.locator('#messages article').getByText('位置确认', { exact: false }).waitFor()
  await f.locator('#fold').click()
  await p.reload()
  await f.locator('#world').waitFor()
  assert.equal((await f.locator('#hud').innerText()).split(' ·')[0], roles[0].split(' ·')[0])
  await f.locator('#mini').click()
  const r = await f.locator('#route').boundingBox()
  const scale = Math.min(r.width / 1200, r.height / 900)
  const bell = maps[4].nodes[0]
  await p.mouse.click(r.x + r.width / 2 + (bell.x - 600) * scale, r.y + r.height / 2 + (bell.y - 450) * scale)
  await button('use:bell').click()
  await f.getByText('会议讨论', { exact: true }).first().waitFor()
  await shot('meeting')
  await button('vote:' + duck).waitFor()
  await shot('vote')
  await Promise.all(frames.map((frame) => frame.locator('[data-do="vote:' + duck + '"]').click()))
  await f.getByText('威胁已全部清除').waitFor()
  await shot('end')
  await Promise.all([p, ...others.map((o) => o.page)].map((page) => page.close()))
}

async function atlas() {
  const { page: p, f, button, shot } = await client()
  await reset(p, f, 12)
  await shot('lobby')
  await p.setViewportSize({ width: 390, height: 844 })
  await shot('phone')
  await p.setViewportSize({ width: 1230, height: 850 })
  for (let i = process.argv.includes('--layers-only') ? 10 : 1; i <= 12; i++) {
    if (i !== 1) await p.locator('button').click()
    await f.locator('.mapChoice').click()
    await button('map:' + i).click()
    await button('start').click()
    await f.locator('#world').waitFor()
    assert.equal(await f.locator('#title').innerText(), maps[i].name)
    console.log(i, await f.locator('#title').innerText())
    await f.locator('#mini').click()
    await f.locator('#route').waitFor()
    await shot('route-' + i)
    await f.locator('#close').click()
    if (i === 10) {
      await f.locator('#mini').click()
      const r = await f.locator('#route').boundingBox(),
        q = maps[10].nodes[0]
      const scale = Math.min(r.width / 1200, r.height / 900)
      await p.mouse.click(r.x + r.width / 2 + (q.x - 600) * scale, r.y + r.height / 2 + (q.y - 450) * scale)
      await wait(1300)
      await shot('manhole')
      await button('use:ladder').waitFor()
      await button('use:ladder').click()
      await f.locator('#tools>b').filter({ hasText: '中央井' }).waitFor()
      await wait(450)
      await shot('map-13')
      await button('use:ladder').click()
      await f.locator('#tools>b').filter({ hasText: '主路' }).waitFor()
    }
    if (i === 12) {
      await f
        .locator('#center')
        .getByText(/射线预警/)
        .waitFor()
      await shot('ray-warning')
    }
    if (i === 4) {
      await shot('world')
      await p.setViewportSize({ width: 390, height: 844 })
      await shot('mobile')
      await p.setViewportSize({ width: 1230, height: 850 })
    }
    {
      await shot('map-' + i)
      await button('settings').click()
      await button('atlas').click()
      await f.locator('#plan').screenshot({ path: 'output/playwright/plan-' + i + '.png' })
      if (i === 10) {
        await button('atlas:13').click()
        await f.locator('#plan').screenshot({ path: 'output/playwright/plan-13.png' })
      }
      await f.locator('#plan').scrollIntoViewIfNeeded()
      await shot('atlas-' + i)
      await f.locator('#close').click()
      if (i === 4) await exerciseManor(p, f, button, shot)
    }
  }
  const post = async (data) =>
    (await p.context().request.post(origin + '/step', { data, headers: { Origin: origin } })).json()
  const request = {
    seat: 1,
    method: 'input',
    body: { commandId: crypto.randomUUID(), action: { type: 'say', text: '重复回执测试' } },
  }
  const [a, c] = await Promise.all([post(request), post(request)])
  assert.deepEqual(a, c)
  assert.deepEqual(await post({ method: 'receipt', body: { commandId: request.body.commandId } }), c)
  await wait(250)
  const view = await post({ seat: 1, method: 'view' })
  assert.equal(view.data.self.chat.filter((x) => x.text === '重复回执测试').length, 1)
}

async function exerciseManor(page, f, button, shot) {
  const read = async (seat) =>
    (
      await (
        await page
          .context()
          .request.post(origin + '/step', { data: { seat, method: 'view' }, headers: { Origin: origin } })
      ).json()
    ).data
  const seats = await Promise.all(Array.from({ length: 12 }, (_, i) => read(i + 1)))
  const duck = seats.findIndex((v) => v.self.team === '鸭') + 1
  const goose = seats.findIndex((v) => v.self.team === '鹅') + 1
  assert.ok(duck && goose)
  async function until(seat, condition) {
    const end = Date.now() + 14000
    while (Date.now() < end) {
      const v = await read(seat)
      if (condition(v)) return v
      await wait(150)
    }
    throw Error('庄园实机操作未到达预期位置或状态 ' + seat)
  }
  const select = async (seat) => {
    await page.locator('#seat').selectOption(String(seat))
    await wait(350)
    await f.locator('#mini').click()
    await f.locator('#route').waitFor()
    await page.keyboard.press('Tab')
    await f.locator('dialog').waitFor({ state: 'hidden' })
  }
  const walkBath = async (seat) => {
    await select(seat)
    await page.keyboard.press('Tab')
    const r = await f.locator('#route').boundingBox()
    const n = maps[4].nodes[5]
    const scale = Math.min(r.width / 1200, r.height / 900)
    await page.mouse.click(r.x + r.width / 2 + (n.x - 600) * scale, r.y + r.height / 2 + (n.y - 450) * scale)
    await until(seat, (v) => v.field.room === 5 && !v.self.walking)
    await wait(250)
  }
  const interact = async (key) => {
    if (await button('use:' + key).count()) await page.keyboard.press('e')
    else {
      await button('choices:use').click()
      await f.locator('dialog [data-do="use:' + key + '"]').click()
    }
  }
  await walkBath(duck)
  await shot('bath')
  await interact('hide')
  await until(duck, (v) => v.self.hidden)
  await walkBath(goose)
  await interact('flush')
  await until(duck, (v) => !v.self.hidden && v.field.room === 7)
  await select(duck)
  await shot('pond')
  await page.keyboard.press('m')
  await until(duck, (v) => v.self.micOff)
  await page.keyboard.press('p')
  await until(duck, (v) => v.self.deaf)
  await page.setViewportSize({ width: 844, height: 390 })
  await button('settings').click()
  await button('toggleStick').click()
  await f.locator('#close').click()
  await f.locator('#stick').waitFor()
  await shot('landscape')
  const stick = await f.locator('#stick').boundingBox()
  const x = stick.x + stick.width / 2,
    y = stick.y + stick.height / 2
  const before = (await read(duck)).self
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + 30)
  await wait(220)
  await page.mouse.up()
  await until(duck, (v) => Math.abs(v.self.y - before.y) > 3)
  await page.setViewportSize({ width: 1230, height: 850 })
  await page.locator('#seat').selectOption('1')
  console.log('庄园双人走到洗手间、躲藏、冲到池塘、M/P 与摇杆通过')
}
