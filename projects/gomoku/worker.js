import driver from './rules.js'
import { run } from './runtime.js'
// One JSON invocation. The host injects only this game's request before module startup.
process.stdout.write(JSON.stringify(run(driver, globalThis.nanInput)))
