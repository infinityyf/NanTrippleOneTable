import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { resourceView, sendResource, route as resourceRoute, immutable } from '../sdk/resource-pack.mjs'
import { root } from './db.js'
import { hash } from './security.js'
import { json, mime, sendEncoded } from './responses.js'

function text(name, source, policy) {
  const body = Buffer.isBuffer(source) ? source : Buffer.from(source)
  const type = mime[name.split('.').pop()] + '; charset=utf-8'
  const etag = policy === 'no-cache' ? 'W/"' + hash(body) + '"' : null
  return { body, type, policy, etag }
}

function sendText(req, res, item) {
  res.setHeader('Content-Type', item.type)
  res.setHeader('Cache-Control', item.policy)
  if (item.etag) {
    res.setHeader('ETag', item.etag)
    if (req.headers['if-none-match'] === item.etag)
      return res.writeHead(304, { Vary: 'Accept-Encoding' }).end()
  }
  return sendEncoded(req, res, item)
}

// Only same-origin, known static module imports can become Link headers.
function moduleLinks(client) {
  const paths = new Set()
  for (const match of client.matchAll(/\b(?:from|import)\s*['"](\/(?:config|sdk\/(?:client|log|resources))\.js)['"]/g))
    paths.add(match[1])
  return [...paths].map(path => '<' + path + '>; rel=modulepreload; fetchpriority=high').join(', ')
}

// Bundle ids cover the signed manifest, text files and resource pack. Cache
// only their transformed bytes, never exposure or maintenance decisions.
function bundleCache(db, gameOrigin, hostModule) {
  const cache = new Map()
  const maxBytes = 16 * 1024 * 1024
  let used = 0
  return (id, game) => {
    const hit = cache.get(id)
    if (hit) {
      cache.delete(id)
      cache.set(id, hit)
      return hit
    }
    const row = db.one(
      'SELECT b.files,p.manifest AS pack FROM bundles b LEFT JOIN resource_packs p ON p.bundle=b.id WHERE b.id=?',
      id,
    )
    if (!row) return
    const source = JSON.parse(row.files)
    const media = row.pack && resourceView(game, JSON.parse(row.pack), gameOrigin)
    if (media) {
      source['index.html'] = media.html(source['index.html'])
      if (source['game.css']) source['game.css'] = media.expand(source['game.css'])
      source['config.js'] = media.module + hostModule
    }
    const files = new Map()
    let size = 0
    for (const [name, value] of Object.entries(source)) {
      const item = text(name, value, name === 'index.html' ? 'no-store' : immutable)
      files.set(name, item)
      // Reserve room for both identity and gzip including small-file overhead.
      size += item.body.length * 2 + 1024
    }
    const entry = { files, size, media: media?.prefix, links: moduleLinks(source['client.js']) }
    if (size <= maxBytes) {
      while (cache.size >= 32 || used + size > maxBytes) {
        const oldest = cache.keys().next().value
        used -= cache.get(oldest).size
        cache.delete(oldest)
      }
      used += size
      cache.set(id, entry)
    }
    return entry
  }
}

export function createGameServer({ db, origin, front, prefix }) {
  const hostModule = 'export default ' + JSON.stringify(origin)
  const config = text('config.js', hostModule, 'no-cache')
  const bundles = bundleCache(db, front.origin, hostModule)
  const sdk = new Map()
  return createServer((req, res) => {
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'self'; frame-ancestors ${origin}; object-src 'none'; base-uri 'none'; connect-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'`,
    )
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    const host = req.headers.host ?? ''
    const sub = host.endsWith('.' + front.host) ? host.slice(0, -front.host.length - 1) : ''
    const site =
      front.hostname === 'localhost' ? sub.match(/^([a-f0-9]{32})\.game-([a-z][a-z0-9-]{1,39})$/) : null
    // Existing unprefixed URLs remain valid for tabs opened before the switch.
    const bundle = site ? site[1] : prefix && sub.startsWith(prefix) ? sub.slice(prefix.length) : sub
    if (host !== front.host && !/^[a-f0-9]{32}$/.test(bundle)) return res.writeHead(403).end()
    const resource = resourceRoute.exec(req.url)
    if (resource && !bundle) {
      const [, id, key] = resource
      const obj = db.one('SELECT bytes FROM resource_objects WHERE game=? AND name=?', id, key)
      if (!obj || !db.resourceRoot) return res.writeHead(404).end()
      return void sendResource(req, res, join(db.resourceRoot, id), key, obj.bytes)
    }
    if (bundle) {
      const row = db.one(
        'SELECT b.game,c.exposed,o.mode,o.deadline,p.bundle AS pack FROM bundles b JOIN release_checks c USING(game,version) JOIN game_ops o ON o.game=b.game LEFT JOIN resource_packs p ON p.bundle=b.id WHERE b.id=?',
        bundle,
      )
      if (!row || (site && (!row.pack || site[2] !== row.game))) return res.writeHead(404).end()
      if (req.url === '/.well-known/nan-bundle') return json(res, 200, { bundleId: bundle })
      if (!row.exposed || row.mode === 'offline') return res.writeHead(404).end()
      if (row.mode === 'maintenance' || (row.mode === 'draining' && Date.now() >= row.deadline))
        return res.writeHead(503).end()
      const name = req.url.slice(1)
      if (!['index.html', 'client.js', 'game.css', 'config.js', 'sdk/client.js', 'sdk/log.js', 'sdk/resources.js'].includes(name))
        return res.writeHead(404).end()
      const entry = bundles(bundle, row.game)
      if (!entry) return res.writeHead(404).end()
      if (entry.media) {
        const src = "'self' " + entry.media
        res.setHeader('Content-Security-Policy',
          res.getHeader('Content-Security-Policy') + '; img-src ' + src + '; media-src ' + src + '; font-src ' + src)
      }
      if (name === 'index.html' && entry.links) res.setHeader('Link', entry.links)
      const item = entry.files.get(name)
      if (item) return sendText(req, res, item)
    }
    if (req.url === '/sdk/client.js' || req.url === '/sdk/log.js' || (bundle && req.url === '/sdk/resources.js')) {
      // These are platform files, not part of the signed bundle digest.
      const name = req.url.slice(1)
      if (!sdk.has(name)) sdk.set(name, text(name, readFileSync(join(root, name)), 'no-cache'))
      return sendText(req, res, sdk.get(name))
    }
    if (req.url === '/config.js') return sendText(req, res, config)
    res.writeHead(404).end()
  })
}
