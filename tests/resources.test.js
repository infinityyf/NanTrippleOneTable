import { promote, stubRule } from './promote-fixture.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, copyFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { request } from 'node:http'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { platform } from '../server/app.js'
import { bind, installSigned } from '../server/packages.js'
import { transition, plan } from '../server/operations.js'
import { bundlePrefix, release } from '../server/catalog.js'
import { buildResources, validatePack, fileKey, resourceView } from '../sdk/resource-pack.mjs'

test('only HTTPS wildcard DNS providers need a non-hex digest label', () => {
  for (const host of ['g.2b81adad.sslip.io', 'g.2b81adad.nip.io', 'nip.io'])
    assert.equal(bundlePrefix('https://' + host), 'b-')
  for (const origin of ['http://localhost:4311', 'https://notnip.io', 'https://nip.io.example.org'])
    assert.equal(bundlePrefix(origin), '')
})

test('lobby cover uses the approved WebP by content hash and supports immutable caching', async (t) => {
  const app = platform({ path: ':memory:', port: 14783, gamePort: 14784 })
  await app.start()
  t.after(() => app.close())
  const art = readFileSync('web/covers/gem-ateliers.webp')
  const key = createHash('sha256').update(art).digest('hex') + '.webp'
  const path = '/covers/' + key
  assert.ok(readFileSync('dist/app.js', 'utf8').includes(path))
  const res = await fetch(app.origin + path)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'image/webp')
  assert.match(res.headers.get('cache-control'), /immutable/)
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), art)
  const cached = await fetch(app.origin + path, { headers: { 'If-None-Match': res.headers.get('etag') } })
  assert.equal(cached.status, 304)
  assert.equal((await fetch(app.origin + '/covers/gem-ateliers.webp')).status, 404)
  assert.equal((await fetch(app.origin + '/covers/' + '0'.repeat(64) + '.webp')).status, 404)
})

test('resource pack rejects duplicates, unsafe logical names, hidden active formats, startup and byte overages', () => {
  const entry = { path: 'boot/card.webp', bytes: 456, sha256: 'a'.repeat(64) }
  const valid = (...entries) => validatePack({ format: 1, entries })
  assert.equal(valid(entry), 456)
  for (const path of [
    'boot/../../a.png',
    'play/t.js',
    'boot/face.svg',
    'boot/x.ogg',
    'detail/1.webp?x',
    'play/B.PNG',
    'other/x.jpg',
    'play/x.y.png',
    'boot/foo\\a.png',
  ])
    assert.throws(() => valid({ ...entry, path }))
  assert.throws(() => valid(entry, entry))
  assert.throws(() => valid({ ...entry, bytes: 2097153 }))
  assert.throws(() => valid({ ...entry, path: 'play/b.webp', bytes: 16777217 }))
  assert.throws(() =>
    valid(
      ...Array.from({ length: 17 }, (_, i) => ({ ...entry, path: 'play/' + i + '.webp', bytes: 16777216 })),
    ),
  )
  assert.throws(() =>
    resourceView('alpha', { format: 1, entries: [entry] }).expand('nan-asset:play/missing.jpg'),
  )
})
test('signed delivery, rollback, cross-game isolation, cache, stable hashes and new-version changes', async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), 'nan-packs-'))
  const input = join(tmp, 'input'),
    files = join(tmp, 'files')
  for (const sub of ['boot', 'play']) mkdirSync(join(input, sub), { recursive: true })
  writeFileSync(
    join(input, 'boot', 'first.png'),
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+XwFpWQAAAABJRU5ErkJggg==',
      'base64',
    ),
  )
  writeFileSync(join(input, 'play', 'next.png'), Buffer.from('fixture1'))
  const app = platform({ path: join(tmp, 'sample.db'), port: 14673, gamePort: 14674 })
  const db = app.db
  await app.start()
  t.after(() => app.close())
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  bind(db, 'alpha', publicKey.export({ type: 'spki', format: 'pem' }))
  const pkg = (version, resources) => ({
    format: 1,
    manifest: {
      id: 'alpha',
      version,
      sdk: 1,
      driver: 'alpha-v1',
      genre: 'test',
      name: 'A',
      description: 'A',
    },
    files: {
      'index.html': '<html><head></head></html>',
      'game.css': 'body{background:url(nan-asset:boot/first.png)}',
      'client.js': "import origin from '/config.js';console.log(origin)",
    },
    resources,
    worker: stubRule,
    contract: { min: 1, max: 2, action: {}, view: {} },
  })
  const deploy = (packet, source = files) => {
    const bytes = Buffer.from(JSON.stringify(packet))
    const signature = sign(null, bytes, privateKey).toString('base64')
    installSigned(db, 'alpha', bytes, signature, source)
    return release(db, 'alpha', packet.manifest.version)
  }
  const get = (path, host = 'localhost:14674', headers = {}, method = 'GET') =>
    new Promise((ok, no) => {
      request({ host: '127.0.0.1', port: 14674, path, method, headers: { host, ...headers } }, (res) => {
        const chunks = []
        res
          .on('data', (x) => chunks.push(x))
          .on('end', () => ok({ code: res.statusCode, buf: Buffer.concat(chunks), headers: res.headers }))
      })
        .on('error', no)
        .end()
    })
  const first = buildResources(input, files)
  const v1 = pkg('1.0.0', first)
  const empty = join(tmp, 'empty')
  mkdirSync(empty)
  assert.throws(() => deploy(v1, empty))
  const expected = join(files, fileKey(first.entries[1]))
  writeFileSync(expected, 'fixtureX')
  assert.throws(() => deploy(v1), /verification failed/)
  assert.equal(db.one('select count(*) as n from releases').n, 0)
  copyFileSync(join(input, 'play', 'next.png'), expected)
  const old = deploy(v1),
    oldHost = old.bundleId + '.localhost:14674'
  assert.equal((await get('/index.html', oldHost)).code, 404)
  await promote(db, 'alpha', '1.0.0')
  const { urls } = resourceView('alpha', first)
  const boot = urls['boot/first.png'],
    next = urls['play/next.png']
  assert.equal((await get(boot.replace('/alpha/', '/bravo/'))).code, 404)
  assert.equal((await get(boot + '?v=2')).code, 404)
  assert.equal((await get(boot, oldHost)).code, 404)
  assert.equal((await get(boot, undefined, {}, 'POST')).code, 405)
  const one = db.one
  let bundleReads = 0
  db.one = (sql, ...values) => {
    if (/\bb\.files\b/.test(sql)) bundleReads++
    return one(sql, ...values)
  }
  const page = await get('/index.html', oldHost)
  assert.match(page.headers['content-security-policy'], /connect-src 'none'/)
  assert.match(
    page.headers['content-security-policy'],
    /img-src 'self' http:\/\/localhost:14674\/assets\/v1\/alpha\//,
  )
  assert.ok(page.buf.includes(boot) && !page.buf.includes(next))
  assert.match(page.headers.link, /<\/config\.js>; rel=modulepreload/)
  assert.equal(page.headers['cache-control'], 'no-store')
  assert.match(page.buf.toString(), /as="image" fetchpriority="low"/)
  for (const name of ['index.html', 'client.js', 'game.css', 'config.js', 'sdk/client.js', 'sdk/resources.js']) {
    const normal = await get('/' + name, oldHost, { 'accept-encoding': 'gzip;q=0, *;q=1' })
    const zipped = await get('/' + name, oldHost, { 'accept-encoding': 'br, gzip;q=0.8' })
    assert.equal(normal.headers['content-encoding'], undefined)
    assert.equal(zipped.headers['content-encoding'], 'gzip')
    assert.equal(zipped.headers.vary, 'Accept-Encoding')
    assert.deepEqual(gunzipSync(zipped.buf), normal.buf)
    if (name.startsWith('sdk/')) {
      assert.equal(zipped.headers['cache-control'], 'no-cache')
      assert.equal((await get('/' + name, oldHost, { 'if-none-match': zipped.headers.etag })).code, 304)
    } else if (name !== 'index.html') assert.match(zipped.headers['cache-control'], /immutable/)
  }
  db.one = one
  assert.equal(bundleReads, 1, 'one immutable bundle decode across all entry requests')
  assert.equal((await get('/client.js', 'b-' + oldHost)).code, 403)
  const publicApp = platform({
    path: join(tmp, 'sample.db'), port: 14675, gamePort: 14676,
    origin: 'https://table.example.com', gameOrigin: 'https://g.2b81adad.sslip.io',
  })
  await publicApp.start()
  try {
    const probe = (port, host, path) => new Promise((resolve, reject) => {
      request({ host: '127.0.0.1', port, headers: { host }, path }, async (res) => {
        const chunks = []
        for await (const data of res) chunks.push(data)
        resolve([res.statusCode, Buffer.concat(chunks).toString()])
      }).on('error', reject).end()
    })
    const [, config] = await probe(14675, 'table.example.com', '/config.json')
    assert.equal(JSON.parse(config).bundlePrefix, 'b-')
    const hostname = old.bundleId + '.g.2b81adad.sslip.io'
    for (const label of ['', 'b-']) {
      const [code, data] = await probe(14676, label + hostname, '/.well-known/nan-bundle')
      assert.equal(code, 200)
      assert.equal(JSON.parse(data).bundleId, old.bundleId)
      assert.equal((await probe(14676, label + hostname, '/client.js'))[1], v1.files['client.js'])
    }
    for (const label of ['foo-', 'b-b-', 'b-.', 'b-0'])
      assert.equal((await probe(14676, label + hostname, '/client.js'))[0], 403)
  } finally {
    await publicApp.close()
    db.run('DELETE FROM release_site')
  }
  assert.ok((await get('/config.js', oldHost)).buf.includes(next))
  assert.ok((await get('/game.css', oldHost)).buf.includes(boot))
  const item = await get(boot)
  assert.equal(item.code, 200)
  assert.deepEqual(item.buf, readFileSync(join(input, 'boot', 'first.png')))
  assert.match(item.headers['cache-control'], /immutable/)
  assert.equal(item.headers['content-type'], 'image/png')
  assert.equal((await get(boot, undefined, { 'if-none-match': item.headers.etag })).code, 304)
  assert.equal((await get(boot, undefined, {}, 'HEAD')).buf.length, 0)
  writeFileSync(join(input, 'play', 'next.png'), 'fixture2')
  writeFileSync(join(input, 'boot', 'cover.webp'), 'a broken WebP')
  assert.throws(() => deploy(pkg('1.0.1', buildResources(input, files))), { code: 'INVALID_COVER' })
  copyFileSync('web/covers/gem-ateliers.webp', join(input, 'boot', 'cover.webp'))
  const second = buildResources(input, files)
  assert.throws(() => deploy(pkg('1.0.0', second)), { code: 'IMMUTABLE' })
  const live = deploy(pkg('1.0.1', second))
  const key = second.entries.find((e) => e.path === 'boot/cover.webp').sha256
  const cover = app.origin + '/game-covers/alpha/' + key + '.webp'
  const home = () => fetch(app.origin).then((r) => r.text())
  const state = () => fetch(app.origin + '/api/v1/state').then((r) => r.json())
  assert.equal((await state()).games[0].cover, undefined)
  assert(!(await home()).includes(key))
  assert.equal((await fetch(cover)).status, 404)
  assert.equal(
    JSON.parse((await get('/.well-known/nan-bundle', live.bundleId + '.localhost:14674')).buf).bundleId,
    live.bundleId,
  )
  await promote(db, 'alpha', '1.0.1')
  const listing = (await state()).games[0]
  assert.equal(listing.version, '1.0.1')
  assert.equal(listing.cover, key)
  const hint = 'href="/game-covers/alpha/' + key + '.webp"'
  assert((await home()).includes(hint))
  const play = await fetch(app.origin + '/play/00000000-0000-0000-0000-000000000000')
  assert(!(await play.text()).includes(hint))
  const image = await fetch(cover)
  assert.equal(image.status, 200)
  assert.match(image.headers.get('cache-control'), /immutable/)
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), readFileSync(join(input, 'boot', 'cover.webp')))
  assert.equal((await fetch(app.origin + '/api/v1/games/status').then((r) => r.json())).games[0].cover, key)
  const newer = resourceView('alpha', second).urls
  const currentHost = live.bundleId + '.localhost:14674'
  assert.ok(!(await get('/index.html', currentHost)).buf.includes(newer['boot/cover.webp']))
  assert.ok((await get('/config.js', currentHost)).buf.includes(newer['boot/cover.webp']))
  assert.notEqual(live.bundleId, old.bundleId)
  assert.equal(newer['boot/first.png'], boot)
  assert.notEqual(newer['play/next.png'], next)
  assert.equal(String((await get(next)).buf), 'fixture1')
  assert.equal(String((await get(newer['play/next.png'])).buf), 'fixture2')
  assert.equal(db.one('select count(*) as n from resource_objects').n, 4)
  await promote(db, 'alpha', '1.0.0', 'rollback')
  assert.equal((await fetch(app.origin + '/api/v1/games/status').then((r) => r.json())).games[0].cover, null)
  assert.equal((await state()).games[0].cover, undefined)
  assert(!(await home()).includes(key))
  assert.deepEqual(release(db, 'alpha', '1.0.0', true), old)
  assert.ok((await get('/config.js', oldHost)).buf.includes(next))
  transition(db, 'alpha', 'maintain', { revision: plan(db, 'alpha').revision })
  assert.equal((await get('/index.html', oldHost)).code, 503)
  assert.equal((await get('/client.js', oldHost, { 'accept-encoding': 'gzip' })).code, 503)
  assert.equal((await get('/.well-known/nan-bundle', oldHost)).code, 200)
})
