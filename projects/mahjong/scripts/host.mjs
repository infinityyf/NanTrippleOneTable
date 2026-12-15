import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { bot } from '../bot.js'
import { modeNames, choices } from '../tiles.js'
const origin = 'http://127.0.0.1:' + Number(process.env.PORT || 16702)
const base = origin + '/api/v1/'
import { readFileSync } from 'node:fs'
const game = { id: 'mahjong', version: JSON.parse(readFileSync('game.json')).version }
const out = 'output/motion/host-' + Number(process.env.PORT || 16702) + '/'
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  channel: process.env.BROWSER || 'chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
})
const prefix = 'mj' + randomUUID().slice(0, 8),
  password = randomUUID()
const users = [],
  issues = [],
  clips = [],
  played = []
async function launch(i, copy = false) {
  const c = await browser.newContext({
    viewport: { width: i === 3 ? 884 : 1360, height: i === 3 ? 444 : 820 },
    locale: 'zh-CN',
    ...(i === 1 && process.argv.includes('--record')
      ? { recordVideo: { dir: out + 'live', size: { width: 1360, height: 820 } } }
      : {}),
  })
  await c.exposeBinding('noteAudio', (_, kind) => played.push([i, kind]))
  await c.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function (...args) {
      this.addEventListener('playing', () => window.noteAudio('played'), { once: true })
      return play.apply(this, args)
    }
  })
  const page = await c.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', (e) => {
    issues.push(e.message)
    console.log('page error', i, e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('Failed to load resource'))
      console.log('console', m.text().slice(0, 200))
  })
  page.on('response', (r) => {
    if (r.url().includes('.mp3')) clips.push([i, r.status()])
  })
  async function call(op, payload, fail) {
    const result = await c.request.fetch(base + op, {
      method: payload ? 'POST' : 'GET',
      headers: { Origin: origin },
      data: payload,
    })
    const body = await result.json()
    if (fail) {
      assert.equal(body.error?.code, fail)
      return
    }
    if (!result.ok()) throw Error(op + ' ' + JSON.stringify(body.error))
    return body
  }
  const name = i < 3 ? '小满' : ['青岚', '云舟', '旁观'][i - 3]
  const login = prefix + i
  if (copy) await call('login', { login, password })
  else {
    await call('register', { login, password, name })
    await call('profile', { name, avatar: [0, 0, 0, 4, 6, 7][i] })
  }
  const state = () => call('state')
  const player = (await state()).me
  return { i, c, page, call, state, player, login, frame: page.frameLocator('iframe') }
}
const clicked = new Set()
let roomId,
  matchId,
  serial = 0
const guard = async (u, op, data = {}) =>
  u.call('rooms/' + op, { roomId, revision: (await u.state()).room.revision, ...data })
async function start() {
  const x = await guard(users[0], 'start')
  matchId = x.matchId
  console.log('match', ++serial, 'started')
}
async function enter(u, claim = true) {
  const { page, frame } = u
  await page.goto(origin + '/play/' + matchId)
  if (claim) {
    const response = page.waitForResponse((r) => r.url() === base + 'matches/claim')
    await page.getByRole('button', { name: '接管座位' }).click()
    u.controller = (await (await response).json()).controller
  }
  await frame.locator('#tools button').first().waitFor()
}
const view = (u) => u.call('matches/view', { matchId, controller: u.controller ?? null })
const act = (u, a, w, commandId = randomUUID(), fail) =>
  u.call('matches/act', { matchId, controller: u.controller, window: w, commandId, action: a }, fail)
const read = async (u) => {
  const v = await view(u)
  const { me, data: d } = v
  assert.ok(!d.wall && !d.pending && !d.reserve)
  for (const p of d.players) {
    assert.ok(!p.hand)
    if (p.seat !== me.seat) for (const g of p.melds) if (g.type === 'hidden') assert.deepEqual(g.tiles, [])
  }
  if (me.seat === null) {
    assert.ok(!v.canAct)
    assert.deepEqual(d.hand, [])
    assert.deepEqual(d.actions, [])
    assert.equal(d.drawn, null)
  } else assert.equal(v.players.find((j) => j.id === me.id).seat, me.seat)
  return v
}
async function snap(u, file) {
  await u.page.waitForTimeout(370)
  await u.page.screenshot({ path: out + file + '.png' })
}
async function screenshotTable(u) {
  await snap(u, 'desktop')
  await users[4].page.setViewportSize({ width: 1024, height: 768 })
  await snap(users[4], 'spectator')
  await users[3].page.setViewportSize({ width: 884, height: 444 })
  await snap(users[3], 'mobile')
  await users[3].page.setViewportSize({ width: 390, height: 820 })
  await snap(users[3], 'portrait')
  await users[3].page.setViewportSize({ width: 884, height: 444 })
}
async function pick(u, mode) {
  const { frame } = u
  await frame.getByRole('button', { name: modeNames[mode], exact: true }).click()
  if (mode === 'duo') await frame.getByRole('button', { name: '四局', exact: true }).click()
  await frame.getByRole('button', { name: /开局/ }).click()
  await frame.locator('.seat').first().waitFor()
}
async function finish(players, options = {}) {
  let contention = 0,
    ui = 0,
    steps = 0,
    replies = 0
  while (steps < 430) {
    let views = await Promise.all(players.map(read))
    if (views.some((v) => v.status === 'finished')) {
      views = await Promise.all(players.map(read))
      const totals = views[0].results
      if (views[0].data.mode === 'duo') assert.equal(views[0].data.round, 4)
      console.log('completed hands', views[0].data.round)
      assert.equal(
        totals.reduce((sum, r) => sum + r.score, 0),
        0,
      )
      for (const v of views) assert.deepEqual(v.results, totals)
      console.log(views[0].data.mode, {
        steps,
        contention,
        replies,
        ui,
        scores: totals.map((r) => r.score),
        reason: views[0].data.reason,
      })
      return
    }
    const moves = views.map((v, i) => ({ u: players[i], v, a: bot(v.data, v.me.seat) })).filter((x) => x.a)
    if (!moves.length && options.bots) {
      await players[0].page.waitForTimeout(240)
      continue
    }
    assert.ok(moves.length, 'no movable seat')
    if (moves.length > 1) {
      contention++
      if (moves[0].v.data.phase === 'reply') replies++
    }
    // Use a real offered button once per call type, without changing
    // the concurrent reply windows that are checked below.
    const { u: caller, a: choice, v: before } = moves[0]
    if (
      !options.bots &&
      moves.length === 1 &&
      ['chi', 'pong', 'kong', 'hu', 'pass', 'hidden', 'add'].includes(choice.type) &&
      !clicked.has(choice.type)
    ) {
      const button = caller.frame.locator('#actions [data-action="' + choice.type + '"]').first()
      await button.waitFor()
      await snap(caller, 'actual-' + choice.type)
      const pending = caller.page.waitForResponse((r) => r.url() === base + 'matches/act')
      await button.click()
      const reply = await pending
      assert.ok(reply.ok(), choice.type + ' ' + reply.status())
      const posted = reply.request().postDataJSON()
      assert.equal(posted.window, before.window)
      assert.deepEqual(posted.action, choice)
      clicked.add(choice.type)
      console.log('confirmed action button', choice.type)
    } else if (options.ui && ui < 12 && moves.length === 1 && moves[0].a.type === 'discard') {
      const { u, v, a } = moves[0],
        target = u.frame.locator('button.hit[data-tile="' + a.tile + '"]:enabled').first()
      await u.frame.locator('.seat.s0.focus').waitFor()
      if (u.i === 4) await u.page.waitForTimeout(520)
      const response = u.page.waitForResponse((r) => r.url() === base + 'matches/act', { timeout: 12000 })
      await target.click()
      await target.click()
      const reply = await response
      if (!reply.ok()) {
        const code = (await reply.json()).error.code
        console.log('ui rejection', u.i, steps, code)
        assert.equal(code, 'STALE_WINDOW')
        await u.page.waitForTimeout(450)
        continue
      }
      ui++
    } else {
      await Promise.all(
        moves.map(async ({ u, a, v }) => {
          try {
            await act(u, a, v.window)
          } catch (e) {
            if (!options.bots || !/STALE_WINDOW|ENDED|STATE_CHANGED/.test(e.message)) throw e
          }
        }),
      )
    }
    steps += moves.length
    if (steps >= 19 && steps <= 21 && options.ui) await screenshotTable(players[0])
    if (options.ui && steps % 10 === 0) await read(users[4])
  }
  throw Error('excess moves')
}
async function room() {
  for (let i = 1; i <= 5; i++) users.push(await launch(i))
  const [a, b, c, d, e] = users
  await a.call('friends/request', { login: b.login })
  await b.call('friends/accept', { userId: a.player.id })
  ;({ roomId } = await a.call('rooms/create', { game }))
  const ticket = await a.call('rooms/invite', { roomId, target: b.player.id })
  await b.call('invites/accept', { inviteId: ticket.id })
  const link = await a.call('rooms/invite', { roomId, uses: 3 })
  for (const u of [c, d, e]) await u.call('invites/accept', { token: link.token })
  for (const [i, u] of [b, c, d].entries()) await guard(u, 'seat', { seat: i + 2 })
  await a.call('rooms/chat', { roomId, text: '房内见' })
  assert.ok((await b.state()).room.messages.some((m) => m.text === '房内见'))
  await start()
  await Promise.all(users.map((u, i) => enter(u, i !== 4)))
  await snap(a, 'start')
  await Promise.all(
    users.map((u) =>
      u.frame.locator('#board').evaluate((board) => {
        const record = () => {
          const phase = board.dataset.motion
          if (window.motionStages.at(-1) !== phase) window.motionStages.push(phase)
        }
        window.motionStages = []
        new MutationObserver(record).observe(board, { attributes: true, attributeFilter: ['data-motion'] })
        record()
      }),
    ),
  )
  await pick(a, 'classic')
  await Promise.all(users.map((u) => u.frame.locator('.seat').first().waitFor()))
  await a.frame.locator('#skip-deal').waitFor()
  await a.page.screenshot({ path: out + 'shuffle.png' })
  await Promise.all(users.map((u) => u.frame.locator('#board[data-motion="idle"]').waitFor()))
  for (const u of users) {
    const stages = await u.frame.locator('#board').evaluate(() => window.motionStages)
    console.log('opening', u.i, stages.join(' '))
    assert.ok(stages.includes('wash') && stages.includes('deal') && stages.at(-1) === 'idle')
  }
  await screenshotTable(a)
  await snap(a, 'opening')
  const views = await Promise.all(users.map(read))
  assert.equal(new Set(views.map((x) => x.me.id)).size, 5)
  for (const [i, v] of views.entries())
    if (i !== 4) {
      const chip = users[i].frame.locator('.s0')
      assert.equal(await chip.getAttribute('data-id'), v.me.id)
      assert.equal(await chip.locator('.avatar').getAttribute('data-avatar'), String(v.me.avatar))
    }
  console.log(
    'identity / observer / invitations / chat OK',
    await a.frame.locator('canvas#board').getAttribute('data-renderer'),
  )
}
async function interaction() {
  const [a, b, c, d, e] = users
  for (const [idx, u] of [a, b, c].entries()) {
    await u.frame.getByLabel('语音设置').click()
    await u.frame.getByRole('button', { name: ['普通话', '四川话', '北京话'][idx] }).click()
    await u.frame.getByLabel('收起').click()
  }
  await a.frame.getByLabel('同桌聊天').click()
  await a.frame.getByLabel('聊天内容').fill('等我一下 🌙')
  await a.frame.getByRole('button', { name: '发送' }).click()
  await b.frame.locator('.bubble').filter({ hasText: '等我一下' }).waitFor()
  await snap(b, 'bubble')
  await a.frame.getByRole('button', { name: /好牌/ }).click()
  await e.frame.locator('.bubble').filter({ hasText: choices[3] }).waitFor()
  await a.frame.getByLabel('收起').click()
  await a.page.waitForTimeout(800)
  console.log('clip status', clips)
  assert.ok([1, 2, 3].every((i) => clips.filter((c) => c[0] === i && c[1] < 300).length >= 2))
  assert.ok(!clips.some((c) => c[0] === 4))
  console.log(
    'playing events',
    played.map((e) => e[0]),
  )
  assert.ok([1, 2, 3].every((i) => played.filter((c) => c[0] === i).length >= 2))
  assert.ok(!played.some((e) => e[0] === 4))
  await b.frame.getByLabel('语音设置').click()
  await b.frame.getByRole('button', { name: '关闭声音' }).click()
  await b.frame.getByLabel('收起').click()
  const before = clips.filter((x) => x[0] === 2).length
  const w = (await read(a)).window,
    id = randomUUID(),
    cmd = { type: 'quick', voice: 1 }
  const first = await act(a, cmd, w, id)
  assert.deepEqual(await act(a, cmd, w, id), first)
  assert.deepEqual(await a.call('matches/receipt', { matchId, commandId: id }), first)
  await act(a, { type: 'quick', voice: 3 }, w, id, 'ID_REUSED')
  await act(a, cmd, w, randomUUID(), 'STALE_WINDOW')
  await e.frame.locator('.bubble').filter({ hasText: choices[1] }).waitFor()
  assert.equal(clips.filter((x) => x[0] === 2).length, before)
  const preOffline = (await read(b)).data.hand
  await b.c.setOffline(true)
  await act(a, { type: 'chat', text: '断线期间' }, first.window)
  await b.c.setOffline(false)
  await b.page.reload()
  await b.frame.locator('.s0').waitFor()
  assert.equal(await b.frame.locator('.bubble').count(), 0)
  assert.deepEqual((await read(b)).data.hand, preOffline)
  const old = await read(c),
    replacement = await launch(3, true)
  await enter(replacement)
  assert.deepEqual((await read(replacement)).data.hand, old.data.hand)
  await act(c, { type: 'chat', text: '旧设备' }, old.window, randomUUID(), 'CONTROL_LOST')
  await c.c.close()
  users[2] = replacement
  const slow = await d.c.newCDPSession(d.page)
  await slow.send('Network.enable')
  await slow.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 220,
    downloadThroughput: 300000,
    uploadThroughput: 100000,
  })
  console.log('quick voice / mute / takeover / offline / idempotency OK')
}
try {
  await room()
  if (process.argv.includes('--smoke')) {
    await interaction()
  } else {
    await interaction()
    await finish(users.slice(0, 4), { ui: true })
    const stages = await users[0].frame.locator('#board').evaluate(() => window.motionStages)
    assert.ok(stages.includes('draw') && stages.includes('discard'))
    console.log(
      'observed live motion',
      Object.fromEntries(['discard', 'draw'].map((type) => [type, stages.filter((p) => p === type).length])),
    )
    await users[0].frame.locator('.summary').waitFor()
    await snap(users[0], 'settled')
    if (process.argv.includes('--record')) {
      const video = users[0].page.video()
      await users[0].page.close()
      await video.saveAs(out + 'local-match.webm')
      users[0].page = await users[0].c.newPage()
      users[0].frame = users[0].page.frameLocator('iframe')
      users[0].page.setDefaultTimeout(12000)
      users[0].page.on('pageerror', (e) => issues.push(e.message))
    }
    const [a, b, c, d, e] = users
    await guard(b, 'seat', { seat: null })
    await guard(c, 'seat', { seat: 2 })
    await guard(b, 'seat', { seat: 3 })
    for (const u of [a, d])
      if (!(await u.state()).room.members.find((m) => m.id === u.player.id)?.ready)
        await guard(u, 'ready', { ready: true })
    await start()
    await Promise.all(users.map((u, i) => enter(u, i !== 4)))
    await pick(a, 'battle')
    assert.equal((await read(b)).me.seat, 3)
    assert.equal((await read(c)).me.seat, 2)
    await finish(users.slice(0, 4))
    if (process.argv.includes('--all'))
      for (const mode of ['gd', 'tw', 'red', 'cs', 'river', 'hz', 'sx']) {
        for (const u of [a, b, c, d])
          if (!(await u.state()).room.members.find((m) => m.id === u.player.id).ready)
            await guard(u, 'ready', { ready: true })
        await start()
        await Promise.all(users.map((u, i) => enter(u, i !== 4)))
        await pick(a, mode)
        await snap(a, mode)
        await finish(users.slice(0, 4))
        await read(e)
      }
    for (const [who, mode] of [
      [[a, b, d], 'sx'],
      [[a, d], 'duo'],
    ]) {
      for (const u of [a, b, c, d]) {
        const member = (await u.state()).room.members.find((m) => m.id === u.player.id)
        if (!who.includes(u) && member.seat) await guard(u, 'seat', { seat: null })
        if (who.includes(u) && !member.ready) await guard(u, 'ready', { ready: true })
      }
      await start()
      await Promise.all(who.map((u) => enter(u)))
      await pick(a, mode)
      await finish(who)
    }
    await guard(d, 'seat', { seat: null })
    for (const seat of [2, 3, 4]) await guard(a, 'bot', { seat, add: true })
    if (!(await a.state()).room.members.find((m) => m.id === a.player.id).ready)
      await guard(a, 'ready', { ready: true })
    await start()
    await enter(a)
    await pick(a, 'classic')
    await a.frame.locator('#board[data-motion="idle"]').waitFor()
    await snap(a, 'bots')
    assert.equal((await read(a)).players.filter((p) => p.bot).length, 3)
    await finish([a], { bots: true })
    await guard(a, 'close')
  }
  assert.deepEqual(issues, [])
  console.log('PASS')
} catch (e) {
  for (const u of users.slice(0, 2)) await snap(u, 'error' + u.i).catch(() => {})
  throw e
} finally {
  await browser.close()
}
