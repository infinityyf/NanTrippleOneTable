import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import driver from '../rules.js'
import { launch } from '../setup.js'
import { meeting } from '../resolution.js'

// Feed controlled snapshots through the preview's SDK bridge while a real
// pointer is held down. Only observe commands leaving the iframe.
export async function interactions(browser, origin) {
  const page = await browser.newPage({ viewport: { width: 1230, height: 850 } })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const base = await (await page.request.post(origin + '/step', {
    headers: { origin }, data: { seat: 1, resetGame: 4, human: 0 },
  })).json()
  const state = driver.setup({ seats: [1, 2, 3, 4] })
  Object.assign(state, { map: 4, mode: 'plus' })
  state.ps.forEach((p, i) => Object.assign(p, {
    role: ['medium', 'duck', 'goose', 'goose'][i], team: i === 1 ? '鸭' : '鹅',
  }))
  launch(state)
  const view = driver.project(state, 1)
  const commands = []
  await page.route(origin + '/step', async route => {
    const { method, body } = route.request().postDataJSON()
    if (method === 'input') {
      commands.push(body.action)
      await wait(180)
      return route.fulfill({ json: { commandId: body.commandId, window: 1 } })
    }
    return route.fulfill({ json: base })
  })
  await page.goto(origin)
  const frame = page.frameLocator('iframe')
  async function press(key, update, changed, valid = true) {
    const button = frame.locator('[data-do="' + key + '"]')
    await button.waitFor()
    await button.hover()
    await page.mouse.down()
    update()
    await frame.locator(changed).waitFor()
    await page.mouse.up()
    if (valid) {
      const sending = frame.locator('[data-do="' + key + '"][aria-busy="true"]')
      await sending.waitFor()
      await sending.waitFor({ state: 'detached' })
    }
  }
  try {
    base.data = view
    view.field.actions = [{ key: 'seance', group: 'skill', label: '通灵', wait: 0 }]
    await press('use:seance', () => {
      view.field.actions.push({ key: 'bell', label: '敲铃', wait: 2 })
    }, '[data-do="use:bell"]')
    await press('use:seance', () => {
      view.field.actions[0].key = 'differentTarget'
    }, '[data-do="use:differentTarget"]', false)
    view.self.puzzle = { type: 'job', kind: 0, sequence: [1, 2, 3], step: 0, solved: [] }
    await press('tap:2', () => { view.self.puzzle.step++ }, '.code strong')
    meeting(state, state.ps[0], '会议')
    Object.assign(state, { phase: 'vote', end: state.t + 20000 })
    base.data = driver.project(state, 1)
    await press('vote:2', () => {
      base.data.seconds--
      base.data.roster[2].voted = true
    }, '.ballot span:text-is("已投票")')
    console.log('Held clicks across snapshots:', commands)
    assert.deepEqual(errors, [])
    assert.deepEqual(commands, [
      { type: 'use', key: 'seance' }, { type: 'tap', n: 2 }, { type: 'vote', id: 2 },
    ])
  } finally {
    await page.close()
  }
}
