import { readFileSync, readdirSync, mkdirSync, writeFileSync, lstatSync, realpathSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { hash } from '../server/security.js'

const out = resolve('output', 'production-' + (process.argv[2] ?? Date.now()))
if (dirname(out) !== resolve('output')) throw Error('Invalid output path')
mkdirSync('output', { recursive: true })
mkdirSync(out)
const checks = []
function put(file, bytes) {
  mkdirSync(dirname(join(out, file)), { recursive: true })
  writeFileSync(join(out, file), bytes, { flag: 'wx' })
  checks.push(hash(bytes) + '  ' + file)
}
function read(file) {
  if (!lstatSync(file).isFile() || realpathSync(file) !== resolve(file))
    throw Error('Expected a regular file: ' + file)
  return readFileSync(file)
}
const files = [
  'web/index.html',
  'web/mic.js',
  'dist/app.js',
  'dist/app.css',
  'dist/icons.svg',
  'dist/handlers.cjs',
  'sdk/client.js',
  'sdk/client.d.ts',
  'sdk/driver.d.ts',
  'sdk/log.js',
  'sdk/log.d.ts',
  'sdk/resources.js',
  'sdk/resources.d.ts',
  'sdk/resource-pack.mjs',
  'sdk/cover.mjs',
  ...'app bots versions catalog connections db game-assets responses feedback feedback-inbox feedback-store lobby logger logs matches operations packages people preflight realtime rooms runtime schema seating security start sync voice'
    .split(' ')
    .map((x) => 'server/' + x + '.js'),
  ...'discovery.json openapi.json game.schema.json resources.schema.json release.schema.json resources.md integration.md voice.md boundaries.md game-updates.md'
    .split(' ')
    .map((x) => 'docs/' + x),
  'tools/admin.js',
  'tools/logs.js',
  'tools/delivery/trust.js',
  'tools/delivery/channel.js',
  'tools/delivery/updater.js',
  'tools/delivery/run.js',
  ...readdirSync('migrations')
    .filter((x) => /^\d+\.sql$/.test(x))
    .map((x) => 'migrations/' + x),
  ...Object.values(JSON.parse(read('web/legacy-covers.json'))).map((digest) => 'dist/covers/' + digest + '.webp'),
]
for (const file of new Set(files)) put(file, read(file))
put('server/feedback-heic.js', read('dist/feedback-heic.js'))
// Only runtime dependencies. A clean npm ci in CI exercises this reduced lock file.
const {
  name,
  version,
  engines,
  dependencies: { ws, zod },
} = JSON.parse(read('package.json'))
const pkg = { name, version, engines, dependencies: { ws, zod } }
const lock = JSON.parse(read('package-lock.json'))
const packages = { '': pkg }
for (const id of Object.keys(pkg.dependencies)) {
  const key = 'node_modules/' + id
  const entry = lock.packages[key]
  if (entry.version !== pkg.dependencies[id] || entry.dependencies || !entry.integrity)
    throw Error('Review runtime lock ' + id)
  packages[key] = entry
}
put(
  'package.json',
  JSON.stringify({
    ...pkg,
    type: 'module',
    private: true,
    scripts: { start: 'node server/start.js', platform: 'node tools/admin.js', logs: 'node tools/logs.js' },
  }) + '\n',
)
put(
  'package-lock.json',
  JSON.stringify({ name, version, lockfileVersion: 3, requires: true, packages }) + '\n',
)
writeFileSync(join(out, 'SHA256SUMS'), checks.sort().join('\n') + '\n')
console.log(out)
