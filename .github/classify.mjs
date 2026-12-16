import { isDeepStrictEqual } from 'node:util'
const docs = /^(README|VERIFICATION|MAPS|COVER)\.md$/
const metadata = ['game.json', 'package.json', 'package-lock.json']
const media =
  /^resources\/(boot|play|detail|original)\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(webp|png|jpg|ogg|mp3)$/
function mediaType(b, ext) {
  const magic = b.subarray(0, 12).toString('latin1')
  return {
    webp: magic.startsWith('RIFF') && magic.endsWith('WEBP'),
    png: magic.startsWith('\x89PNG\r\n\x1a\n'),
    jpg: magic.startsWith('\xff\xd8\xff'),
    ogg: magic.startsWith('OggS'),
    mp3: magic.startsWith('ID3') || (b[0] === 255 && (b[1] & 224) === 224),
  }[ext]
}
export function classify(changes, oldGame, assigned) {
  if (!assigned || !oldGame || changes.length === 0 || changes.length > 40) return 'manual: scope or author'
  let next,
    assets = false,
    total = 0
  const versions = new Set()
  for (const { path, mode, previousMode, read } of changes) {
    if (mode !== '100644' || !['100644', '000000'].includes(previousMode)) return 'manual: mode or deletion'
    if (path === 'resources/boot/cover.webp') return 'manual: public lobby cover'
    if (docs.test(path)) {
      const b = read()
      if (b.length > 65536 || /<script|javascript:|data:|-----BEGIN .*PRIVATE KEY/i.test(b.toString()))
        return 'manual: document'
    } else if (metadata.includes(path)) {
      if (previousMode !== '100644') return 'manual: new metadata'
      const old = JSON.parse(read(true)),
        updated = JSON.parse(read())
      const version = updated.version
      if (
        old.version !== oldGame.version ||
        !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version) ||
        (next && version !== next)
      )
        return 'manual: version'
      const normalize = (v) => v.split('.').reduce((n, p) => n * 10000 + Number(p), 0)
      if (normalize(version) <= normalize(old.version)) return 'manual: downgrade'
      old.version = version
      if (path === 'package-lock.json') old.packages[''].version = version
      if (!isDeepStrictEqual(old, updated)) return 'manual: metadata beyond version'
      next = version
      versions.add(path)
    } else if (path === 'game.css' && previousMode === '100644') {
      const css = read().toString()
      if (css.length > 60000 || /url\s*\(|@import|image-set|expression\s*\(|\\|[<>]/i.test(css))
        return 'manual: CSS with external or dynamic content'
      assets = true
    } else if (media.test(path)) {
      const b = read()
      total += b.length
      if (total > 8 * 1024 * 1024 || !mediaType(b, path.split('.').pop())) return 'manual: media'
      assets = true
    } else return 'manual: code, configuration or unknown path'
  }
  return assets
    ? versions.size === 3
      ? 'auto'
      : 'manual: missing version bump'
    : versions.size
      ? 'manual: version only'
      : 'auto'
}
