// Captures real compiled frames using a reproducible local rule sequence.
// The host test independently exercises the live server and five accounts.
import { setup, project } from '../rules.js'
import { reduce } from '../actions.js'
import { range } from '../tiles.js'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
export async function timeline(page, frame, out, game) {
  const movie = process.argv.includes('--movie')
  const fallback = process.argv.includes('--canvas')
  const players = range(4).map((i) => ({
    id: 'local-' + i,
    seat: i + 1,
    name: ['青岚', '明月', '清和', '秋水'][i],
    avatar: [0, 4, 3, 2][i],
  }))
  const state = setup({ seats: [1, 2, 3, 4] })
  let n = 0
  const rand = (limit) => (!n++ ? 0 : ((Math.imul(n, 2654435761) ^ (n * 17137)) >>> 0) % limit)
  let serial = 0
  const get = (i = 1) =>
    structuredClone({
      gameId: 'mahjong',
      matchId: 'timeline',
      game,
      players,
      canAct: !!i,
      status: 'active',
      window: ++serial,
      me: players[i - 1] || { seat: null, id: 'observer' },
      data: project(state, i || 0),
    })
  const lobby = get()
  reduce(state, { seat: 1, action: { type: 'start', limit: 1, mode: 'classic' } }, rand)
  const open = get()
  const views = [open],
    picks = []
  for (let turn = 0; turn < 5; turn++) {
    const d = state.turn
    const v = project(state, d)
    const options = v.actions.filter((a) => a.type === 'discard')
    const action = options.find((a) => a.tile === v.hand[3]) || options[0]
    picks.push(action)
    reduce(state, { seat: d, action }, rand)
    while (state.phase === 'reply') {
      const who = state.seats.find((i) => project(state, i).actions.length)
      reduce(state, { seat: who, action: { type: 'pass' } }, rand)
    }
    assert.equal(state.phase, 'play')
    views.push(get())
  }
  assert.equal(views[4].data.turn, 1)
  await page.setViewportSize({ width: 1280, height: 720 })
  await frame.evaluate(() => {
    let time = 0,
      token = 0
    const frames = new Map()
    performance.now = () => time
    window.requestAnimationFrame = (f) => {
      frames.set(++token, f)
      return token
    }
    window.cancelAnimationFrame = (i) => frames.delete(i)
    window.tick = (ms) => {
      time = ms
      const pending = [...frames.values()]
      frames.clear()
      for (const draw of pending) draw(time)
      return document.querySelector('#board').dataset.motion
    }
    window.got = 0
    new MutationObserver(() => window.got++).observe(document.querySelector('#tag'), { childList: true })
  })
  const send = async (v) => {
    const before = await frame.evaluate(() => window.got)
    await page.evaluate((v) => window.sendView(v), v)
    await frame.waitForFunction((x) => window.got > x, before, { polling: 10, timeout: 4000 })
  }
  const tick = (ms) => frame.evaluate((t) => window.tick(t), ms)
  const shot = (name) => page.screenshot({ path: out + name + '.png' })
  await send(lobby)
  await send(open)
  await frame.evaluate(() => document.fonts.ready)
  const samples = new Map([
    [500, 'wash'],
    [1450, 'stack'],
    [2150, 'wall'],
    [2925, 'deal'],
    [4000, 'turn'],
    [4500, 'ready'],
    [5100, 'discard'],
    [5350, 'draw'],
    [8100, 'arrival'],
    [8990, 'hand'],
  ])
  if (movie) mkdirSync(out + 'frames', { recursive: true })
  const times = movie
    ? range(301).map((i) => (i * 1000) / 30)
    : [...samples.keys(), 4600, 4700, 4950, 5825, 6700, 7575, 8200, 9100, 9700]
  const steps = [4600, 4950, 5825, 6700, 7575, 8200, 9150]
  let index = 0,
    prior = '',
    frameNo = 0
  for (const ms of times.sort((a, b) => a - b)) {
    let phase = await tick(ms)
    if (!movie && ms === 500) {
      await page.setViewportSize({ width: 390, height: 820 })
      await frame.waitForFunction(() => document.querySelector('#board').width === 390, null, { polling: 15 })
      assert.equal(await tick(643), 'wash')
      await shot('portrait-wash')
      await page.setViewportSize({ width: 1280, height: 720 })
      await frame.waitForFunction(() => document.querySelector('#board').width === 1280, null, {
        polling: 15,
      })
      assert.equal(await tick(808), 'wash')
    }
    while (index < steps.length && steps[index] <= ms) {
      if (index === 0 || index === 6) {
        const t = picks[index === 0 ? 0 : 4].tile
        const hit = frame.locator('button.hit[data-tile="' + t + '"]').first()
        await hit.evaluate((b) => b.click())
        if (index === 6) await send(views[5])
      } else if (index <= 4) await send(views[index])
      index++
      phase = await frame.locator('#board').getAttribute('data-motion')
    }
    if (phase !== prior) console.log(Math.round(ms), phase)
    prior = phase
    if (movie)
      await page.screenshot({
        path: out + 'frames/' + String(frameNo++).padStart(4, '0') + '.jpg',
        quality: 96,
      })
    else if (samples.has(ms)) {
      const name = samples.get(ms)
      await shot('phase-' + name)
      if (['wash', 'stack', 'deal', 'turn', 'discard', 'draw'].includes(name)) assert.equal(phase, name)
      if (name === 'hand' || name === 'ready') assert.equal(phase, 'idle')
      assert.equal(await frame.locator('#hits').evaluate((e) => e.inert), phase !== 'idle')
    }
  }
  // No view replay on a repeated snapshot, switching seats, network recovery
  // or a first view mid-hand. Reduced motion and explicit skipping are instant.
  await tick(11000)
  await send(views[5])
  assert.equal(await tick(11020), 'idle')
  await send(get(0))
  assert.equal(await frame.locator('.hit').count(), 0)
  assert.equal(await tick(11050), 'idle')
  lobby.matchId = open.matchId = 'table-' + serial++
  await send(lobby)
  await send(open)
  assert.equal(await tick(11150), 'wash')
  await frame.locator('#skip-deal').evaluate((b) => b.click())
  assert.equal(await tick(11200), 'idle')
  assert.equal(await frame.locator('.hit').count(), 14)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  lobby.matchId = open.matchId = 'table-' + serial++
  await send(lobby)
  await send(open)
  assert.equal(await tick(11260), 'idle')
  assert.equal(await frame.locator('#board').getAttribute('data-renderer'), fallback ? 'Canvas2D' : 'WebGL2')
  console.log('timeline, observer, skip and reduced motion PASS', frameNo)
}
