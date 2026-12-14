async (page) => {
  const base = new URL(page.url()).origin
  if (base !== 'http://127.0.0.1:14310') throw Error('Use test instance')
  const click = (name) => page.getByRole('button', { name, exact: true }).click({ timeout: 4500 })
  const errors = []
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.goto(base)
    await page.getByText('星辰骰', { exact: true }).click({ timeout: 4500 })
    await page.locator('dialog button.primary').click()
    await click('开始游戏')
    const game = page.frameLocator('iframe')
    await game.getByText('掷 D20').click({ timeout: 6000 })
    await game.getByText(/已保存/).waitFor({ timeout: 4000 })
    await page.reload()
    const restored = await game.getByText(/上次记录/).textContent({ timeout: 5000 })
    await page.screenshot({ path: 'output/playwright/approved.png' })
    await game.getByText('结束并计分').click()
    await game.getByText(/已结束/).waitFor({ timeout: 4000 })
    await click('返回房间')
    return { restored, errors }
  } catch (e) {
    return {
      message: String(e).slice(0, 350),
      page: page.url(),
      errors,
      frames: page.frames().map((f) => f.url()),
      body: (await page.locator('body').innerText()).slice(0, 280),
    }
  }
}
