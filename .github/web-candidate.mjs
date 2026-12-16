// Static clients and external manifests produce independent artifacts per project.
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const { GAME_ID: id, GITHUB_SHA: commit, RUNNER_TEMP, GITHUB_OUTPUT } = process.env
const read = (path) => readFileSync(path, 'utf8')
const manifest = JSON.parse(read('game.json'))
if (manifest.id !== id || !/^[a-f0-9]{40}$/.test(commit)) throw Error('Project or commit mismatch')
const files = manifest.entry
  ? null
  : Object.fromEntries(['index.html', 'client.js', 'game.css'].filter(existsSync).map((k) => [k, read(k)]))
const bytes = Buffer.from(JSON.stringify({ commit, manifest, files }))
const sha256 = createHash('sha256').update(bytes).digest('hex')
writeFileSync(join(RUNNER_TEMP, 'web.json'), bytes, { flag: 'wx' })
appendFileSync(GITHUB_OUTPUT, 'sha256=' + sha256 + '\n')
console.log(id, commit, sha256)
