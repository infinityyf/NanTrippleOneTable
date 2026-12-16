// Read only committed metadata. Never evaluate the candidate's build script.
import assert from 'node:assert/strict'

export function verifyGameManifest(actual, declared, readPreview) {
  // The starter copies the optional theme from preview.json into its release.
  if (Object.hasOwn(actual, 'theme') && !Object.hasOwn(declared, 'theme')) {
    const preview = readPreview()
    assert(Object.hasOwn(preview, 'theme'), 'Missing committed preview theme')
    assert.deepEqual(actual, { ...declared, theme: preview.theme })
    return
  }
  assert.deepEqual(actual, declared)
}
