// Use playwright-cli run-code --filename tests/browser-flow.js after opening the test instance.
async (page) => {
  const base = new URL(page.url()).origin
  if (base !== 'http://127.0.0.1:14310') throw Error('Use the isolated browser verification server')
  const browser = page.context().browser()
  const a = await browser.newPage({ viewport: { width: 1250, height: 820 } })
  const b = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  for (const p of [a, b]) {
    p.setDefaultTimeout(6000)
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
  }
  let step = ''
  const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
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
    step = 'match'
    await click(a, '开始游戏')
    await click(b, '进入对局')
    const fa = a.frameLocator('iframe'),
      fb = b.frameLocator('iframe')
    await click(fa, '5')
    await fa.getByText(/已选 5/).waitFor()
    await a.reload()
    await fa.getByText(/已选 5/).waitFor()
    step = 'offline reveal'
    await a.context().setOffline(true)
    await click(fb, '2')
    await fb.getByText(/第 2 \/ 6 轮/).waitFor()
    await a.context().setOffline(false)
    await fa.getByText(/第 2 \/ 6 轮/).waitFor()
    await a.screenshot({ path: 'output/playwright/duel.png' })
    step = 'switch'
    await click(a, '返回房间')
    await click(a, '中止本局')
    await click(a, '确认')
    await click(a, '更换游戏')
    await a.locator('dialog button').filter({ hasText: '骰子工坊' }).click()
    await a.getByText('骰子工坊', { exact: true }).waitFor()
    await click(a, '开始游戏')
    step = 'dice and save'
    await click(fa, 'D20')
    await fa.getByText(/投出了/).waitFor()
    await click(fa, '结束并计分')
    await fa.getByText(/对局结束/).waitFor()
    await click(a, '返回房间')
    await a.getByText('骰子工坊', { exact: true }).waitFor()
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
  }
}
