import driver, { frame } from './rules.js'
import { run } from './runtime.js'
const input = globalThis.nanInput
if (input.op === 'stream') globalThis.nanFrame = frame
else process.stdout.write(JSON.stringify(run(driver, input)))
