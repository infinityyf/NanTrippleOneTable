import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fullHost } from './full-host.js'

const { directory } = JSON.parse(readFileSync('output/full-passed.json', 'utf8'))
assert.match(directory, /^full-[a-zA-Z0-9_-]{6}$/)
const dir = join('output', directory)
const db = join(mkdtempSync(join(dir, 'preview-')), 'test.sqlite')
const { app } = await fullHost(dir, db, 14320)
console.log('Isolated preview:', app.origin, db)
process.once('SIGINT', async () => {
  await app.close()
  process.exit(0)
})
