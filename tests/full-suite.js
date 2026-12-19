// Local only. Leave platform CI independent of game code and browser tooling.
import { execFileSync } from 'node:child_process'
import { basename, join, resolve } from 'node:path'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { buildAll } from './full-build.js'

mkdirSync('output', { recursive: true })
const out = mkdtempSync(resolve('output/full-'))
console.log('Full acceptance:', out)
const env = { ...process.env, NAN_DB: join(out, 'platform.sqlite'), NAN_DELIVERY: '0', NAN_RUNNER: 'local' }
const failures = []
function check(name, ...args) {
  console.log('Testing', name)
  try {
    const log = execFileSync(process.execPath, args, {
      env, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
    })
    writeFileSync(join(out, name + '.txt'), log)
    console.log(log.trim().split('\n').slice(-8).join('\n'))
  } catch (error) {
    const log = [error.stdout, error.stderr, error.message].filter(Boolean).join('\n')
    writeFileSync(join(out, name + '.txt'), log)
    console.error(log.slice(-1200))
    failures.push(name)
  }
}
const npm = process.env.npm_execpath
check('build', npm, 'run', 'build')
check('contracts', npm, 'run', 'contracts')
check('platform', npm, 'test')
try {
  buildAll(out)
} catch (error) {
  failures.push('games')
  console.error(error.message)
}
if (!failures.includes('games')) check('all-games', 'tests/full-browser.js', out)
for (const name of ['lobby-network', 'mobile-loading', 'room-hop', 'reconnect', 'cover', 'resource', 'people', 'visibility'])
  check(name, 'tests/' + name + '-browser.js')
for (const mode of ['turn', 'clock'])
  check('latency-' + mode, 'tests/latency-browser.js', '200', mode, '8', '--stall')
check('voice', 'tests/voice-browser.js', '4', '1800', '2')
if (failures.length) throw Error('Full acceptance failed: ' + failures.join(', ') + ' — ' + out)
writeFileSync('output/full-passed.json', JSON.stringify({ directory: basename(out) }))
console.log('Full acceptance passed:', out)
