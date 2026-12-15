// Build the local Playwright CLI fixtures. Only UI events move the seat.
// Neither this observer nor the browser test scripts ship in the game.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { maps } from '../maps.js'

async function joystick(page, map) {
  await page.addInitScript(() => {
    if (window !== top || location.origin !== 'http://127.0.0.1:35252') return
    // Observe only this test seat's existing stream, without opening another controller.
    window.EventSource = class extends EventSource {
      constructor(...args) {
        super(...args)
        this.addEventListener('message', (event) => {
          const { me, data } = JSON.parse(event.data)
          const actor = data.visible.find((p) => p.id === me.seat)
          if (actor) window.testPosition = { x: actor.x, y: actor.y }
        })
      }
    }
  })
  const pos = () => page.evaluate(() => window.testPosition)
  const still = async (start) => {
    await page.waitForTimeout(420)
    const end = await pos()
    if (start.x !== end.x || start.y !== end.y) throw Error('unexpected movement after map or list click')
  }
  const walk = async (points) => {
    const stick = await page.frameLocator('iframe').locator('.stick').boundingBox()
    const x = stick.x + stick.width / 2,
      y = stick.y + stick.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    try {
      for (const target of points) {
        const start = Date.now()
        for (;;) {
          const p = await pos()
          const dx = target.x - p.x,
            dy = target.y - p.y,
            d = Math.hypot(dx, dy)
          if (d < 21) break
          if (Date.now() - start > 16000)
            throw Error('stick timeout ' + JSON.stringify([p, { x: target.x, y: target.y }]))
          await page.mouse.move(x + (dx * 35) / d, y + (dy * 35) / d)
          await page.waitForTimeout(44)
        }
      }
    } finally {
      await page.mouse.up()
    }
    await page.waitForTimeout(180)
  }
  let current = 0
  const visit = async (label) => {
    const end = map.rooms.findIndex((r) => r.label === label)
    if (end <= 0) throw Error('invalid test terminal ' + label)
    const points = [map.rooms[current]]
    while (current !== end) {
      current = map.next[current][end]
      points.push(map.rooms[current])
    }
    await walk([...points, map.rooms[end].console])
  }
  return { pos, still, walk, visit, rooms: map.rooms }
}

mkdirSync('output/playwright', { recursive: true })
const decks = maps.map(({ rooms, next }) => ({
  rooms: rooms.map(({ x, y, label, console, hatch }) => ({ x, y, label, console, hatch })),
  next,
}))
for (const file of ['tasks', 'tunnel', 'events']) {
  const script = readFileSync('scripts/' + file + '.pw', 'utf8')
  const header = 'async (page) => {'
  if (!script.startsWith(header)) throw Error('Invalid Playwright fixture')
  writeFileSync(
    'output/' + file + '.pw',
    header +
      '\nconst decks=' +
      JSON.stringify(decks) +
      '\n' +
      joystick.toString() +
      '\n' +
      script.slice(header.length),
  )
}
