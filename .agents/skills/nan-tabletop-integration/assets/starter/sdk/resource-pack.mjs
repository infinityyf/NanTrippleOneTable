// SDK v1. Pure Node packaging, verification, and immutable asset delivery.
import { createHash, randomUUID } from 'node:crypto'
import { join, resolve, extname } from 'node:path'
import {
  statSync,
  lstatSync,
  realpathSync,
  existsSync,
  mkdirSync,
  readdirSync,
  openSync,
  readSync,
  closeSync,
  writeSync,
  renameSync,
  unlinkSync,
} from 'node:fs'
import { open } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'

export const types = {
  webp: 'image/webp',
  jpg: 'image/jpeg',
  png: 'image/png',
  avif: 'image/avif',
  ogg: 'audio/ogg',
  mp3: 'audio/mpeg',
  woff2: 'font/woff2',
}
export const logical =
  /^(boot|play|detail|original)\/(?:[a-z0-9][a-z0-9_-]*\/)*[a-z0-9][a-z0-9_-]*\.(?:webp|jpg|png|avif|ogg|mp3|woff2)$/
export const route =
  /^\/assets\/v1\/([a-z][a-z0-9-]{1,39})\/([0-9a-f]{64}\.(?:webp|jpg|png|avif|ogg|mp3|woff2))$/
export const maxBytes = 16 * 1024 * 1024
export const maxCount = 2048
export const fileKey = (e) => e.sha256 + extname(e.path)
function check(ok, message) {
  if (!ok) throw Error('Resource pack: ' + message)
}
export function validatePack(pack) {
  check(
    pack?.format === 1 &&
      Array.isArray(pack.entries) &&
      pack.entries.length > 0 &&
      pack.entries.length <= maxCount,
    'format/count',
  )
  let total = 0,
    boot = 0,
    count = 0
  const paths = new Set()
  for (const e of pack.entries) {
    check(
      typeof e.path === 'string' && e.path.length <= 144 && logical.test(e.path) && !paths.has(e.path),
      'invalid or duplicate path ' + e.path,
    )
    check(
      typeof e.sha256 === 'string' &&
        /^[a-f0-9]{64}$/.test(e.sha256) &&
        Number.isSafeInteger(e.bytes) &&
        e.bytes > 0 &&
        e.bytes <= maxBytes,
      'digest/size',
    )
    if (e.path.startsWith('boot/')) {
      check(!/\.(mp3|ogg)$/.test(e.path), 'audio must load on demand')
      boot += e.bytes
      count++
    }
    total += e.bytes
    paths.add(e.path)
  }
  check(total <= 256 * 1024 * 1024 && boot <= 2 * 1024 * 1024 && count <= 32, 'exceeds total or boot budget')
  return total
}
function directory(dir, create = false) {
  const full = resolve(dir)
  if (create) mkdirSync(full, { recursive: true })
  check(
    !lstatSync(full).isSymbolicLink() && realpathSync(full) === full && statSync(full).isDirectory(),
    'invalid directory ' + full,
  )
  return full
}
function regular(path) {
  const st = lstatSync(path)
  check(
    st.isFile() && !st.isSymbolicLink() && st.nlink === 1 && st.size > 0 && st.size <= maxBytes,
    'invalid file ' + path,
  )
  return st.size
}
function inspect(path, out) {
  const size = regular(path)
  const fd = openSync(path, 'r'),
    hash = createHash('sha256'),
    buf = Buffer.allocUnsafe(65536)
  let bytes = 0
  try {
    for (let n; (n = readSync(fd, buf, 0, buf.length, null));) {
      bytes += n
      check(bytes <= size, 'unexpected file change')
      hash.update(buf.subarray(0, n))
      if (out !== undefined) for (let p = 0; p < n;) p += writeSync(out, buf, p, n - p)
    }
  } finally {
    closeSync(fd)
  }
  check(bytes === size, 'incomplete file')
  return { bytes, sha256: hash.digest('hex') }
}
function verify(path, e, out) {
  const got = inspect(path, out)
  check(got.bytes === e.bytes && got.sha256 === e.sha256, 'verification failed ' + e.path)
}
function publish(src, dir, e) {
  const dest = join(dir, fileKey(e))
  if (existsSync(dest)) {
    verify(src, e)
    verify(dest, e)
    return
  }
  const tmp = join(dir, '.' + randomUUID())
  const fd = openSync(tmp, 'wx')
  try {
    try {
      verify(src, e, fd)
    } finally {
      closeSync(fd)
    }
    renameSync(tmp, dest)
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp)
  }
}
export function verifyPack(pack, source, dest) {
  validatePack(pack)
  const root = directory(source)
  for (const e of pack.entries) verify(join(root, fileKey(e)), e)
  if (dest) {
    const target = directory(dest, true)
    for (const e of pack.entries) publish(join(root, fileKey(e)), target, e)
  }
}
export function buildResources(source = 'resources', target = 'dist/resources') {
  if (!existsSync(source)) return undefined
  const root = directory(source)
  const entries = []
  function walk(name) {
    const path = join(root, name)
    for (const f of readdirSync(path, { withFileTypes: true })) {
      const k = name ? name + '/' + f.name : f.name
      const file = join(root, k)
      check(!f.isSymbolicLink() && k.length <= 144, 'invalid path ' + k)
      if (f.isDirectory()) {
        directory(file)
        walk(k)
        continue
      }
      check(f.isFile() && logical.test(k) && entries.length < maxCount, 'unexpected file ' + k)
      entries.push({ path: k, ...inspect(file) })
    }
  }
  walk('')
  if (!entries.length) return undefined
  const pack = { format: 1, entries: entries.sort((a, b) => (a.path < b.path ? -1 : 1)) }
  validatePack(pack)
  const dir = directory(target, true)
  for (const e of entries) publish(join(root, e.path), dir, e)
  return pack
}

export const immutable = 'public, max-age=31536000, immutable'
export function resourceView(id, pack, base = '') {
  const prefix = base + '/assets/v1/' + id + '/'
  const entries = pack?.entries ?? []
  const urls = Object.fromEntries(entries.map((e) => [e.path, prefix + fileKey(e)]))
  // The lobby owns the cover. Keep it addressable without competing with startup scripts.
  const boot = entries.filter((e) => e.path.startsWith('boot/') && e.path !== 'boot/cover.webp')
  const preload = [...new Set(boot.map((e) => urls[e.path]))]
    .map(
      (url) =>
        '<link rel="preload" as="' +
        (url.endsWith('.woff2') ? 'font" crossorigin="anonymous' : 'image" fetchpriority="low') +
        '" href="' +
        url +
        '">',
    )
    .join('')
  const expand = (s) =>
    s.replace(/nan-asset:([a-z0-9_./-]+)/g, (_, name) => {
      check(Object.hasOwn(urls, name), 'undeclared ' + name)
      return urls[name]
    })
  return {
    urls,
    prefix,
    preload,
    expand,
    html(s) {
      const page = expand(s)
      return /<head(?:\s[^>]*)?>/i.test(page)
        ? page.replace(/<head(?:\s[^>]*)?>/i, (m) => m + preload)
        : page.replace(/^(<!doctype[^>]*>)?/i, (m) => m + preload)
    },
    module: 'export const resources=Object.freeze(' + JSON.stringify(urls) + ');\n',
    keys: new Map(entries.map((e) => [fileKey(e), e.bytes])),
  }
}
// Called after the HTTP host, game and key have matched the installed index.
export async function sendResource(req, res, dir, key, bytes) {
  const fail = (status) => {
    res.setHeader('Cache-Control', 'no-store')
    res.writeHead(status)
    res.end()
  }
  if (!bytes || !dir || !route.test('/assets/v1/ok/' + key)) return fail(404)
  if (!['HEAD', 'GET'].includes(req.method)) return fail(405)
  let fd
  try {
    fd = await open(join(dir, key), 'r')
    const st = await fd.stat()
    if (!st.isFile() || st.size !== bytes) return fail(404)
    const tag = '"' + key + '"'
    res.setHeader('Cache-Control', immutable)
    res.setHeader('ETag', tag)
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
    if (req.headers['if-none-match'] === tag) {
      res.writeHead(304)
      return res.end()
    }
    res.writeHead(200, { 'Content-Type': types[extname(key).slice(1)], 'Content-Length': bytes })
    if (req.method === 'HEAD') return res.end()
    await pipeline(fd.createReadStream({ autoClose: false }), res)
  } catch {
    if (res.headersSent || res.destroyed) res.destroy()
    else fail(404)
  } finally {
    await fd?.close().catch(() => {})
  }
}
