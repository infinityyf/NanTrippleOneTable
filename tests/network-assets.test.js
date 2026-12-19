import assert from 'node:assert/strict'
import { request } from 'node:http'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import { platform } from '../server/app.js'
import { install, release } from '../server/catalog.js'

test('公开大目录按当前内容压缩，私人快照不共享，游戏入口复用同版本资源', async t => {
  const app = platform({ path: ':memory:', port: 15847, gamePort: 15848 })
  t.after(() => app.close())
  const add = i => install(app.db, {
    manifest: {
      id: 'speed-' + i, version: '1.0.0', driver: 'speed-' + i, name: 'Network ' + i,
      description: 'Lobby test game with local synthetic assets.', genre: 'simulation', sdk: 1,
    },
    contract: { min: 1, max: 2, action: {}, view: {} },
    worker: 'test',
    files: {
      'index.html': '<script type="module" src="/client.js"></script>',
      'client.js': "import origin from '/config.js';import '/sdk/client.js';import '/other.js';" + '// fake game code\n'.repeat(10000),
      'game.css': 'body{}',
    },
  }, { seed: true })
  app.db.transaction(() => {
    for (let i = 0; i < 24; i++) add(i)
  })
  await app.start()
  const host = release(app.db, 'speed-1', '1.0.0').bundleId + '.localhost:15848'
  const get = (path, headers = {}) => new Promise((resolve, reject) => {
    const port = headers.host ? 15848 : 15847
    request({ host: '127.0.0.1', port, path, headers: { 'accept-encoding': 'gzip', ...headers } }, res => {
      const chunks = []
      res.on('data', c => chunks.push(c)).on('error', reject).on('end', () => {
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) })
      })
    }).on('error', reject).end()
  })
  for (const op of ['state', 'games/status']) {
    const path = '/api/v1/' + op
    const plain = await get(path, { 'accept-encoding': 'gzip;q=0, *;q=1' })
    assert.equal(plain.headers['content-encoding'], undefined)
    const replies = await Promise.all([get(path), get(path)])
    for (const response of replies) {
      assert.equal(response.status, 200)
      assert.equal(response.headers['cache-control'], 'no-store')
      assert.equal(response.headers['content-encoding'], 'gzip')
      assert.equal(response.headers.vary, 'Accept-Encoding')
      assert.deepEqual(gunzipSync(response.body), plain.body)
      assert(response.body.length < plain.body.length)
    }
    t.diagnostic(op + ' bytes ' + plain.body.length + ' -> ' + replies[0].body.length)
  }
  add(24)
  for (const op of ['state', 'games/status']) {
    const updated = await get('/api/v1/' + op)
    assert.equal(JSON.parse(gunzipSync(updated.body)).games.length, 25)
  }
  const registration = await fetch(app.origin + '/api/v1/register', {
    method: 'POST', headers: { origin: app.origin, 'content-type': 'application/json' },
    body: JSON.stringify({ login: 'private1', name: 'private1', password: 'only-for-lab' }),
  })
  assert.equal(registration.status, 200)
  const cookie = registration.headers.get('set-cookie').split(';')[0]
  const personal = await get('/api/v1/state', { cookie })
  assert.equal(personal.headers['content-encoding'], undefined)
  assert.equal(JSON.parse(personal.body).me.login, 'private1')
  assert.equal(JSON.parse(gunzipSync((await get('/api/v1/state')).body)).me, null)
  const page = await get('/index.html', { host })
  assert.match(page.headers.link, /<\/sdk\/client\.js>; rel=modulepreload/)
  assert.doesNotMatch(page.headers.link, /other\.js/)
  const clients = await Promise.all(Array.from({ length: 8 }, () => get('/client.js', { host })))
  for (const client of clients) {
    assert.equal(client.status, 200)
    assert.deepEqual(client.body, clients[0].body)
    assert(gunzipSync(client.body).length > 170000)
  }
})
