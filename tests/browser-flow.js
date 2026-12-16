// Use playwright-cli run-code --filename tests/browser-flow.js after opening the test instance.
async (page) => {
  const base = new URL(page.url()).origin
  if (base !== 'http://127.0.0.1:14310') throw Error('Use the isolated browser verification server')
  const browser = page.context().browser()
  const a = await browser.newPage({ viewport: { width: 1250, height: 820 } })
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const b = await phone.newPage()
  const spectator = await browser.newPage()
  const errors = []
  for (const p of [a, b, spectator]) {
    p.setDefaultTimeout(6000)
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
  }
  let step = ''
  const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
  async function checkVersion(p, container, text) {
    const badge = p.locator(container).getByText(text, { exact: true })
    await badge.waitFor()
    const fits = await badge.evaluate((el) => {
      const box = el.getBoundingClientRect()
      return box.left >= 0 && box.right <= innerWidth && el.scrollWidth <= el.clientWidth
    })
    if (!fits) throw Error('clipped version: ' + text)
  }
  const id = Date.now().toString(36)
  async function register(p, name) {
    await click(p, '还没有账号？立即注册')
    await p.locator('[name=login]').fill(name + id)
    await p.locator('[name=name]').fill(name)
    await p.locator('[name=password]').fill('sample-' + id)
    await click(p, '注册并登录')
  }
  try {
    step = 'login via game'
    await a.goto(base)
    const { games } = await (await a.request.get(base + '/api/v1/state')).json()
    const duel = games.find((g) => g.id === 'duel')
    const dice = games.find((g) => g.id === 'dice')
    for (const g of games) {
      const card = a.locator('.game').filter({ has: a.getByRole('heading', { name: g.name, exact: true }) })
      await card.getByText('上架版 v' + g.version, { exact: true }).waitFor()
    }
    await a.getByText('暗牌对决', { exact: true }).click()
    await register(a, 'Alice')
    step = 'create room'
    await a.locator('dialog').getByRole('button', { name: '创建房间' }).click()
    await click(a, '邀请好友')
    await click(a, '生成邀请链接')
    const link = await a.locator('dialog input[readonly]').inputValue()
    await click(a, '关闭')
    step = 'invite after registration'
    await b.goto(link)
    await register(b, 'Bob')
    await b.locator('dialog').getByRole('button', { name: '进入房间' }).click()
    await click(b, '2 号位')
    await a.getByText('Bob', { exact: true }).first().waitFor()
    step = 'auto seat'
    await a.getByText('2 号 · 已入座').waitFor()
    await a.screenshot({ path: 'output/playwright/room.png' })
    step = 'spectator'
    await click(a, '邀请好友')
    await click(a, '生成邀请链接')
    const watchLink = await a.locator('dialog input[readonly]').inputValue()
    await click(a, '关闭')
    // Only this spectator sees a new listing, plus a second update still missing from
    // the cached catalog. The actual room, match and SDK traffic stay unchanged.
    const listed = '1234.5678.9012'
    const freshDice = '8.7.6'
    await spectator.route('**/api/v1/{state,games/status}', async (route) => {
      const response = await route.fetch()
      const json = await response.json()
      const row = json.games.find((g) => g.id === duel.id)
      const manifest = row.game ?? row
      manifest.version = listed
      if (!row.game) json.games.find((g) => g.id === dice.id).version = freshDice
      await route.fulfill({ response, json })
    })
    await spectator.goto(watchLink)
    await register(spectator, 'Clara')
    await spectator.locator('dialog').getByRole('button', { name: '进入房间' }).click()
    await a.getByText('Clara', { exact: true }).first().waitFor()
    await checkVersion(spectator, '.selection', '本桌 v' + duel.version)
    await click(spectator, '游戏大厅')
    await checkVersion(spectator, '.grid', '上架版 v' + listed)
    await checkVersion(spectator, '.grid', '上架版 v' + freshDice)
    await click(spectator, '我的房间')
    step = 'match despite slow catalog'
    let resumeCatalog
    const hold = new Promise((resolve) => {
      resumeCatalog = resolve
    })
    await b.route('**/api/v1/games/status', async (route) => {
      await hold
      await route.continue().catch(() => {})
    })
    try {
      await click(a, '开始游戏')
      await Promise.all([a, b].map((p) => p.waitForURL(/\/play\//)))
      for (const p of [a, b]) await checkVersion(p, '.play header', 'v' + duel.version)
    } finally {
      resumeCatalog()
      await b.unroute('**/api/v1/games/status')
    }
    if (a.url() !== b.url()) throw Error('split match')
    await spectator.getByRole('button', { name: '进入观战', exact: true }).waitFor()
    if (spectator.url() !== base + '/#room') throw Error('spectator redirected')
    await click(spectator, '进入观战')
    await spectator.setViewportSize({ width: 320, height: 700 })
    await checkVersion(spectator, '.play header', 'v' + duel.version)
    const other = await b.context().newPage()
    const claimed = other.waitForResponse((r) => r.url().endsWith('/matches/claim'), { timeout: 6000 })
    await other.goto(base + '/#room')
    const extra = await (await claimed).json()
    if (extra.controller !== null) throw Error('second tab displaced player')
    await other.getByRole('button', { name: '进入对局', exact: true }).waitFor()
    await other.close()
    const fa = a.frameLocator('iframe'),
      fb = b.frameLocator('iframe')
    await click(fa, '5')
    await fa.getByText(/已选 5/).waitFor()
    await a.reload()
    await checkVersion(a, '.play header', 'v' + duel.version)
    await fa.getByText(/已选 5/).waitFor()
    step = 'offline reveal'
    await a.context().setOffline(true)
    await click(fb, '2')
    await fb.getByText(/第 2 \/ 6 轮/).waitFor()
    await a.context().setOffline(false)
    await fa.getByText(/第 2 \/ 6 轮/).waitFor()
    await a.screenshot({ path: 'output/playwright/duel.png' })
    await b.screenshot({ path: 'output/playwright/duel-phone.png' })
    step = 'switch'
    await click(a, '返回房间')
    await click(a, '更换游戏')
    await a.locator('dialog button').filter({ hasText: '骰子工坊' }).click()
    await click(a, '中止本局并更换')
    await b.waitForURL(base + '/#room')
    for (const p of [a, b]) {
      await p.getByText('骰子工坊', { exact: true }).waitFor()
      await checkVersion(p, '.selection', '本桌 v' + dice.version)
      await p.getByText('2 号 · 已入座').waitFor()
    }
    step = 'offline at start'
    await phone.setOffline(true)
    await click(a, '开始游戏')
    await a.waitForURL(/\/play\//)
    await click(fa, 'D20')
    await fa.getByText(/投出了/).waitFor()
    await phone.setOffline(false)
    await b.waitForURL(a.url())
    await fb.getByText(/投出了/).waitFor()
    for (const p of [a, b]) await checkVersion(p, '.play header', 'v' + dice.version)
    step = 'settle and retain seats'
    await click(fa, '结束并计分')
    await fa.getByText(/对局结束/).waitFor()
    await click(a, '返回房间')
    await a.getByText('骰子工坊', { exact: true }).waitFor()
    await fb.getByText(/对局结束/).waitFor()
    const last = b.url()
    await click(a, '开始游戏')
    await a.waitForURL(/\/play\//)
    if (a.url() === last) throw Error('old match resumed')
    await b.waitForURL(a.url())
    await fb.getByRole('button', { name: 'D20', exact: true }).waitFor()
    await click(a, '返回房间')
    await click(a, '中止本局')
    await click(a, '确认')
    await b.waitForURL(base + '/#room')
    await click(a, '更换游戏')
    await a.locator('dialog button').filter({ hasText: '暗牌对决' }).click()
    await click(a, '确认')
    await b.getByText('暗牌对决', { exact: true }).waitFor()
    await b.getByText('2 号 · 已入座').waitFor()
    return { success: true, errors }
  } catch (e) {
    return {
      step,
      error: String(e).slice(0, 380),
      a: (await a.locator('body').innerText()).slice(-350),
      b: (await b.locator('body').innerText()).slice(-280),
      errors: errors.slice(-5),
    }
  } finally {
    await a.context().close()
    await b.context().close()
    await spectator.context().close()
  }
}
