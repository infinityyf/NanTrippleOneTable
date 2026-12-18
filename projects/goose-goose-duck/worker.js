import driver from './rules.js'
import { run } from './runtime.js'
if (globalThis.nanInput.op === 'stream') {
  globalThis.nanFrame = ({ state, seats, ...batch }) => {
    const out = driver.frame(state, batch)
    return {
      state,
      out,
      views: [null, ...seats].map((id) => driver.project(state, id)),
      voice: driver.voice(state, seats),
    }
  }
} else process.stdout.write(JSON.stringify(run(driver, globalThis.nanInput)))
