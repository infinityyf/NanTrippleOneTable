import driver from './rules.js'
import { run } from './runtime.js'
process.stdout.write(JSON.stringify(run(driver,globalThis.nanInput)))
