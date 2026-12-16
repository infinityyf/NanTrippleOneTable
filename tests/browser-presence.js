// playwright-cli run-code --filename tests/browser-presence.js on a fresh tests/preview.js instance.
async (page) => {
  const base = new URL(page.url()).origin
  if (base !== 'http://127.0.0.1:14310') throw Error('Use the isolated browser verification server')
  const browser = page.context().browser()
  const a = await browser.newPage({ viewport: { width: 1250, height: 880 } })
  const b = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
  const capture = (p, name) => p.screenshot({ path: 'output/playwright/presence-' + name + '.png', fullPage: true })
  const post = async (p, op, data) => {
    const res = await p.request.post(base + '/api/v1/' + op, { data, headers: { origin: base } })
    if (!res.ok()) throw Error(op + ' ' + await res.text())
    return res.json()
  }
  const state = async (p) => (await p.request.get(base + '/api/v1/state')).json()
  const id = Date.now().toString(36)
  const login = 'lin_' + id
  try {
    for (const p of [a, b]) {
      p.setDefaultTimeout(6000)
      p.on('pageerror', (e) => errors.push(e.message))
      await post(p, 'register', { login: p === a ? login : 'yu_' + id, name: p === a ? '小林' : '小雨', password: 'lab-' + id })
    }
    await post(a, 'friends/request', { login: 'yu_' + id })
    await post(b, 'friends/accept', { userId: (await state(a)).me.id })
    const { id: game, version, name } = (await state(a)).games.find((g) => g.id === 'dice')
    const { roomId } = await post(a, 'rooms/create', { game: { id: game, version } })
    await a.goto(base + '/#room')
    await b.goto(base + '/#friends')
    const status = (text) => b.locator('.person').getByText(text, { exact: true }).waitFor()
    await status('在线')
    await a.bringToFront()
    await click(a, '开始游戏')
    await a.locator('iframe').waitFor()
    await status('正在玩「' + name + '」')
    await capture(b, 'friends')
    await click(a, '返回房间')
    await a.locator('.user').click()
    await click(a, '离线')
    await status('离线')
    if ((await state(b)).friends[0].playing) throw Error('offline game disclosed')
    await a.reload()
    await a.getByRole('button', { name: '离线', pressed: true }).waitFor()
    await capture(a, 'account')
    await click(a, '在线')
    await status('正在玩「' + name + '」')
    await click(b, '游戏大厅')
    const counts = (await state(b)).gameCounts.find((g) => g.id === game)
    const card = b.locator('.game').filter({ hasText: name })
    await card.getByText(counts.rooms + ' 间', { exact: true }).waitFor()
    await card.locator('.game-counts').getByText(counts.players + ' 人', { exact: true }).waitFor()
    await capture(b, 'mobile')
    await b.locator('.user').click()
    await click(b, '离线')
    await b.getByRole('button', { name: '离线', pressed: true }).waitFor()
    await capture(b, 'mobile-account')
    await click(a, '游戏大厅')
    await a.locator('.game-counts').first().waitFor()
    await capture(a, 'home')
    for (const width of [1250, 960, 741, 390, 320]) {
      await a.setViewportSize({ width, height: 880 })
      const fits = await a.evaluate(() =>
        document.documentElement.scrollWidth <= innerWidth &&
        [...document.querySelectorAll('.cover')].every((el) => {
          const [limit, counts] = [...el.querySelectorAll('.badge')].map((b) => b.getBoundingClientRect())
          const box = el.getBoundingClientRect()
          return limit.right < counts.left && counts.right <= box.right && counts.top === limit.top
        }))
      if (!fits) throw Error('overlap at ' + width)
    }
    await click(b, '好友')
    await post(a, 'matches/abort', { matchId: (await state(a)).room.matchId })
    await status('在线')
    await click(b, '游戏大厅')
    await card.getByText(counts.rooms + ' 间', { exact: true }).waitFor()
    await post(a, 'rooms/close', { roomId, revision: (await state(a)).room.revision })
    await card.getByText((counts.rooms - 1) + ' 间', { exact: true }).waitFor()
    await card.locator('.game-counts').getByText((counts.players - 1) + ' 人', { exact: true }).waitFor()
    if (errors.length) throw Error(errors.join(', '))
    return 'Presence, friends, reconnect, mobile toggle and cover badges passed'
  } finally {
    await a.close()
    await b.close()
  }
}
