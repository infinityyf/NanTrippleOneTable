import assert from 'node:assert/strict'

// The signer checks out a blobless partial clone. Old objects live on the same
// remote as the exact parent we just fetched. Never accept inherited IDs from a PR.
export function channelTree(git, parent, additions) {
  assert.match(parent, /^[a-f0-9]{40}$/)
  const entries = new Map()
  for (const line of git(['ls-tree', parent]).split('\n')) {
    const row = /^100644 blob ([a-f0-9]{40})\t(index\.json|[a-f0-9]{64})$/.exec(line)
    assert(row && !entries.has(row[2]), 'Invalid channel tree')
    entries.set(row[2], row[1])
  }
  assert(entries.has('index.json') && additions.has('index.json'), 'Missing channel index')
  for (const [name, oid] of additions) {
    assert.match(oid, /^[a-f0-9]{40}$/)
    if (name !== 'index.json') {
      assert.match(name, /^[a-f0-9]{64}$/)
      assert(!entries.has(name) || entries.get(name) === oid, 'Channel object collision')
    }
    entries.set(name, oid)
  }

  // Only unchanged entries may be absent locally. Check every new blob in one
  // batch without fetching anything. A missing object reports "<oid> missing".
  const types = git(
    ['--no-lazy-fetch', 'cat-file', '--batch-check=%(objecttype)'],
    [...additions.values()].join('\n') + '\n',
  )
  assert.equal(types, Array(additions.size).fill('blob').join('\n'), 'Unavailable new channel blob')
  return git(
    ['mktree', '--missing'],
    [...entries].map(([name, oid]) => '100644 blob ' + oid + '\t' + name + '\n').join(''),
  )
}
