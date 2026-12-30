import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { copyFileSync, mkdtempDisposableSync, mkdirSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { game, lab } from './update-lab.js'
import { createRoom, until } from './voice-lab.js'
import { hash } from '../server/security.js'
import { platform } from '../server/app.js'

test('部署验收取得精确的静态入口，真实对局保留内联配置', async () => {
  // The hot-swap fixture below has no </head>, so it cannot exercise meta injection.
  let shell = readFileSync('web/index.html', 'utf8')
  for (const name of ['app.js', 'app.css', 'icons.svg']) {
    const digest = hash(readFileSync(join('dist', name)))
    shell = shell.replace('/' + name, '/static/' + digest + '/' + name)
  }
  for (const enabled of [false, true]) {
    const feedback = enabled ? { path: ':memory:', motion: true } : undefined
    const port = enabled ? 15755 : 15753
    const app = platform({ path: ':memory:', port, gamePort: port + 1, releaseLink: resolve('.'), feedback })
    try {
      await app.start()
      const get = async path => {
        const response = await fetch(app.origin + path)
        assert.equal(response.status, 200)
        return response.text()
      }
      const tag = enabled ? '<meta name="nan-feedback" content="1">' : ''
      const expected = shell.replace('</head>', tag + '</head>')
      for (const id of ['0'.repeat(36), 'a'.repeat(36)]) {
        assert.equal(await get('/play/' + id), expected)
      }
      const config = JSON.parse(await get('/config.json'))
      const inline = '<meta name="nan-config" content="' + encodeURIComponent(JSON.stringify(config)) + '">'
      assert.equal(await get('/play/' + randomUUID()), shell.replace('</head>', inline + tag + '</head>'))
      assert.match(await get('/'), /<meta name="nan-config"/)
    } finally {
      await app.close()
    }
  }
})

test('前端换版保持原局、语音和旧页面静态资源，失败恢复旧入口，后端切换窗口阻止新建房间', async (t) => {
  mkdirSync('output', { recursive: true })
  const tmp = mkdtempDisposableSync(resolve('output', 'hot-platform-'))
  const link = join(tmp.path, 'current')
  const marker = join(tmp.path, '.switching')
  const point = (dir) => symlinkSync(dir, link, 'junction')
  const create = (name) => {
    const dir = join(tmp.path, name)
    mkdirSync(join(dir, 'dist'), { recursive: true })
    mkdirSync(join(dir, 'web'))
    copyFileSync('dist/handlers.cjs', join(dir, 'dist/handlers.cjs'))
    writeFileSync(join(dir, 'web/index.html'), name + ' /app.js /app.css /icons.svg')
    for (const file of ['app.js', 'app.css', 'icons.svg']) writeFileSync(join(dir, 'dist', file), name + file)
    return dir
  }
  const v1 = create('first')
  const v2 = create('second')
  point(v1)
  const { app, close } = await lab(15660, { releaseLink: link })
  t.after(async () => {
    await close()
    tmp.remove()
  })
  const get = async (path, code = 200) => {
    const res = await fetch(app.origin + path)
    assert.equal(res.status, code, path)
    return res.text()
  }
  const health = async () => JSON.parse(await get('/health'))
  const checkPage = async (name) => {
    const html = await get('/')
    assert.ok(html.startsWith(name))
    assert.equal(await get('/play/' + '0'.repeat(36)), html)
    for (const asset of ['app.js', 'app.css', 'icons.svg']) {
      const path = '/static/' + hash(name + asset) + '/' + asset
      assert.ok(html.includes(path))
      assert.equal(await get(path), name + asset)
      assert.equal(await get('/' + asset), name + asset)
    }
  }
  assert.equal((await health()).platformIdle, true)
  await checkPage('first')
  const room = await createRoom(app, 2, 'shell', 0, game)
  const [a, b] = room.users
  const live = await a.ws('live')
  await room.start()
  const voice = await a.ws('voice')
  const peer = await b.ws('voice')
  assert.equal((await health()).platformIdle, false)
  unlinkSync(link)
  point(v2)
  const results = await Promise.all([health(), health()])
  assert.ok(results.every((r) => r.platformHot && !r.platformIdle))
  await checkPage('second')
  const legacy = (name) => '/static/' + hash(name + 'app.js') + '/app.js'
  assert.equal(await get(legacy('first')), 'firstapp.js')
  const packet = Buffer.alloc(60, 1)
  packet.writeUInt32BE(voice.messages[0].grant)
  packet.writeUInt32BE(Date.now() >>> 0, 4)
  voice.send(packet)
  await until(() => peer.audio.length === 1)
  await room.input(live, { move: true })
  const invalid = create('invalid')
  unlinkSync(join(invalid, 'dist/app.css'))
  unlinkSync(link)
  point(invalid)
  await get('/health', 500)
  await checkPage('second')
  unlinkSync(link)
  point(v1)
  await health()
  await checkPage('first')
  assert.equal(await get(legacy('second')), 'secondapp.js')
  writeFileSync(marker, '')
  const failed = await a.call('rooms/create', { game, fromRoomId: room.roomId }, 503)
  assert.equal(failed.error.code, 'BUSY')
  await room.input(live, { move: true })
  assert.ok([live, voice, peer].every((ws) => ws.readyState === 1))
})
