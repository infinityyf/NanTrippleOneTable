import driver from './rules.js'
import { run } from './runtime.js'

if (globalThis.nanInput.op === 'stream') {
  globalThis.nanFrame = (input) => run(driver, input)
} else {
  process.stdout.write(JSON.stringify(run(driver, globalThis.nanInput)))
}
