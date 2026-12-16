import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { channelTree } from '../tools/delivery/channel-tree.js'

test('partial channel keeps old remote blobs but requires all new content locally', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'nan-channel-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const git = (args, input) =>
    execFileSync('git', args, {
      env: { ...process.env, GIT_OBJECT_DIRECTORY: dir, GIT_NO_LAZY_FETCH: '1' },
      encoding: 'utf8',
      input,
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim()
  const blob = (value) => git(['hash-object', '-w', '--stdin'], value)
  const index = 'index.json'
  const oldName = 'a'.repeat(64)
  const oldOid = 'c'.repeat(40)
  const name = 'b'.repeat(64)
  const old = '100644 blob ' + oldOid + '\t' + oldName + '\n'
  const original = old + '100644 blob ' + blob('original') + '\t' + index + '\n'
  assert.throws(() => git(['mktree'], original), /unavailable/)
  const parent = git(['mktree', '--missing'], original)
  const changes = new Map([
    [index, blob('new index')],
    [name, blob('new game')],
  ])
  const tree = channelTree(git, parent, changes)
  assert.equal(git(['rev-parse', tree + ':' + oldName]), oldOid)
  assert.equal(git(['cat-file', 'blob', tree + ':' + name]), 'new game')
  assert.equal(git(['cat-file', 'blob', tree + ':' + index]), 'new index')
  assert.equal(git(['ls-tree', parent]) + '\n', original)
  assert.throws(() => channelTree(git, parent, new Map([[index, oldOid]])), /Unavailable/)
  assert.throws(() => channelTree(git, parent, new Map(changes).set(name, oldOid)), /Unavailable/)
  assert.throws(() => channelTree(git, parent, new Map(changes).set(name, tree)), /Unavailable/)
  assert.throws(() => channelTree(git, parent, new Map(changes).set(oldName, blob('other'))), /collision/)
  assert.throws(() => channelTree(git, parent, new Map(changes).set('../bad', oldOid)), /match/)
  assert.throws(() => channelTree(git, parent, new Map([[name, blob('game')]])), /Missing channel index/)
  const unsafe = git(['mktree'], '120000 blob ' + blob('link') + '\t' + name + '\n')
  assert.throws(() => channelTree(git, unsafe, changes), /Invalid channel tree/)
})
