// Run against a fresh tests/preview.js. Age only this fixture's room as in docs/verification.md.
async (page) => {
  const base = new URL(page.url()).origin
  if (base !== 'http://127.0.0.1:14310') throw Error('Use the isolated browser verification server')
  const context = await page.context().browser().newContext()
  const play = await context.newPage()
  const lobby = await context.newPage()
  const errors = []
  for (const p of [play, lobby]) {
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(7000)
  }
  const click = (name) => play.getByRole('button', { name, exact: true }).click()
  try {
    await play.goto(base)
    await play.getByText('骰子工坊', { exact: true }).click()
    await click('还没有账号？立即注册')
    await play.locator('[name=login]').fill('idle_browser_' + Date.now().toString(36))
    await play.locator('[name=name]').fill('测试玩家')
    await play.locator('[name=password]').fill('browser-only-' + Date.now())
    await click('注册并登录')
    await play.locator('dialog').getByRole('button', { name: '创建房间' }).click()
    await click('开始游戏')
    await play.frameLocator('iframe').getByRole('button', { name: 'D20' }).waitFor()
    const id = new URL(play.url()).pathname.split('/').pop()
    await lobby.goto(base + '/#room')
    await lobby.getByRole('button', { name: '进入对局' }).waitFor()
    await Promise.all([play, lobby].map(async (p, i) => {
      await p.getByText(/60 分钟无人操作/).waitFor({ timeout: 55000 })
      await p.waitForURL(base + '/#home')
      await p.getByRole('button', { name: '创建房间' }).waitFor()
      await p.screenshot({ path: 'output/playwright/expired-' + i + '.png' })
    }))
    if (await play.evaluate((key) => sessionStorage.getItem(key), id)) throw Error('controller retained')
    await click('创建房间')
    await play.locator('dialog').getByRole('button', { name: '创建房间' }).click()
    await play.getByRole('button', { name: '邀请好友' }).waitFor()
    return { success: true, errors }
  } finally {
    await context.close()
  }
}
