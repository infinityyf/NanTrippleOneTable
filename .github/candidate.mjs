import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, lstatSync, realpathSync, appendFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
const { GAME_ID: id, GITHUB_SHA: commit, RUNNER_TEMP } = process.env
if (!/^[a-z][a-z0-9-]{1,39}$/.test(id) || !/^[a-f0-9]{40}$/.test(commit)) throw Error('Invalid project')
const out = join(RUNNER_TEMP, 'candidate')
mkdirSync(out)
mkdirSync(join(out, 'resources'))
function copy(name, expected, size) {
  const path = resolve('dist', name)
  if (realpathSync(path) !== path || !lstatSync(path).isFile() || lstatSync(path).nlink !== 1)
    throw Error('Invalid artifact')
  const bytes = readFileSync(path)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  if (expected && (sha256 !== expected || bytes.length !== size)) throw Error('Resource mismatch')
  writeFileSync(join(out, name), bytes, { flag: 'wx' })
  return { sha256, bytes }
}
const { bytes, sha256 } = copy('release.json')
const { manifest, resources, contract } = JSON.parse(bytes)
if (manifest.id !== id) throw Error('Wrong project')
const seen = new Set()
for (const e of resources?.entries ?? []) {
  const ext = /\.[a-z0-9]{2,5}$/.exec(e.path)?.[0]
  if (!ext || !/^[a-f0-9]{64}$/.test(e.sha256)) throw Error('Invalid object')
  const key = e.sha256 + ext
  if (!seen.has(key)) copy('resources/' + key, e.sha256, e.bytes)
  seen.add(key)
}
writeFileSync(
  join(out, 'candidate.json'),
  JSON.stringify({ id, version: manifest.version, commit, sha256 }) + '\n',
)
console.log(id, commit, sha256, seen.size)
appendFileSync(
  process.env.GITHUB_OUTPUT,
  'sha256=' +
    sha256 +
    '\nflags=' +
    ['voice', 'realtime', 'bot'].map((k) => (contract[k] ? '1' : '0')).join('') +
    '\n',
)
