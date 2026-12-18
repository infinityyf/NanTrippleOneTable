import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { platform } from '../server/app.js'
import { seed, createRoom, until } from './voice-lab.js'
import { openFeedback } from '../server/feedback-store.js'
import { feishu } from '../deploy/feedback/feishu.mjs'
import { processOne, cleanImage } from '../deploy/feedback/service.mjs'

const jpeg = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJ/AB//Z',
  'base64',
)
const message = () => ({ commandId: randomUUID(), category: 'idea', text: 'test <at id=all> 用户原文' })
const report = (pictures = []) => ({
  actor: 'anonymous',
  command: randomUUID(),
  fingerprint: '1234',
  payload: { page: '大厅', device: 'Android', text: '不含账号', category: 'idea' },
  pictures,
})
function file(t, close) {
  const dir = mkdtempSync(join(tmpdir(), 'nan-feedback-'))
  t.after(async () => {
    await close()
    rmSync(dir, { recursive: true, force: true })
  })
  return join(dir, 'test.sqlite')
}
function form(data, images) {
  const body = new FormData()
  for (const [k, v] of Object.entries(data)) body.set(k, v)
  for (const photo of images)
    body.append('pictures', new Blob([photo], { type: 'image/jpeg' }), 'untrusted.jpg')
  return body
}

test('feedback opt-in, HTTP limits, server context, parallel live and voice traffic', async (t) => {
  const path = file(t, () => app.close())
  const app = platform({
    path: ':memory:',
    port: 15961,
    gamePort: 15962,
    feedback: { path },
    voice: { kbps: 2000, talkers: 1 },
  })
  seed(app.db)
  await app.start()
  const {
    match,
    roomId,
    users: [host, peer, observer],
    start,
    input,
  } = await createRoom(app, 2, 'comments', 1)
  const send = async (body, user = host, origin = app.origin) =>
    fetch(app.origin + '/api/v1/feedback/images', {
      method: 'POST',
      body,
      headers: { origin, cookie: user.cookie },
    })
  const fields = { ...message(), ...match }
  assert.equal((await send(form(fields, [jpeg]), host, app.gameOrigin)).status, 403)
  assert.equal((await send(form(fields, [jpeg]), { cookie: '' })).status, 401)
  assert.equal((await send(form(fields, [jpeg, jpeg, jpeg]))).status, 400)
  assert.equal((await send(form(fields, [Buffer.alloc(262145)]))).status, 400)
  assert.equal((await send(form(fields, [Buffer.alloc(532480)]))).status, 413)
  assert.equal((await send(form(fields, [Buffer.from('not jpeg')]))).status, 400)
  const huge = Buffer.from(jpeg)
  huge.writeUInt16BE(1281, huge.indexOf(Buffer.from([255, 192])) + 5)
  assert.equal((await send(form(fields, [huge]))).status, 400)
  await peer.call('feedback', { ...fields, game: 'other' }, 400)
  await peer.call('feedback', { ...fields, text: 'a'.repeat(501) }, 400)
  await peer.call('feedback', { ...fields, matchId: randomUUID() }, 403)
  await peer.call('feedback', { ...fields, text: ' ' }, 400)
  const live = await host.ws('live')
  await start()
  const a = await host.ws('voice'),
    b = await peer.ws('voice')
  const frame = Buffer.alloc(60, 1)
  frame.writeUInt32BE(b.messages.find((m) => m.type === 'grant').grant, 0)
  frame.writeUInt32BE(Date.now() >>> 0, 4)
  const pending = send(form(fields, [jpeg, jpeg]))
  b.send(frame)
  await input(live, { far: 3 })
  await until(() => a.audio.length > 0)
  const submitted = await pending
  assert.equal(submitted.status, 200)
  const result = await submitted.json()
  assert.match(result.number, /^FB-[A-F0-9]{12}$/)
  assert.deepEqual(await (await send(form(fields, [jpeg, jpeg]))).json(), result)
  assert.equal((await send(form(fields, [jpeg]))).status, 409)
  const same = await observer.call('feedback', fields)
  assert.notEqual(same.number, result.number)
  await observer.call('feedback', message(), 429)
  await peer.call('feedback', { ...message(), roomId })
  const store = openFeedback(path)
  try {
    assert.equal(store.stats().pending, 3)
    const item = store.next()
    assert.equal(item.payload.game, 'audio-lab')
    assert.equal(item.payload.version, '1.0.0')
    assert.equal(item.payload.matchId, match.matchId)
    assert.deepEqual(Object.keys(item.payload).sort(), [
      'category',
      'device',
      'game',
      'matchId',
      'page',
      'text',
      'version',
    ])
    assert.equal(item.pictures.length, 2)
    assert.equal(store.next().payload.page, '对局')
    assert.equal(store.next().payload.page, '房间')
  } finally {
    store.close()
  }
  assert.equal(app.db.one("SELECT count(*) n FROM sqlite_master WHERE name='reports'").n, 0)
  for (const ws of [live, a, b]) ws.close()
})

test('motion requires an enabled archiver, matching durations, even cells and stable retries', async (t) => {
  for (const motion of [false, true]) {
    const path = file(t, () => {})
    const app = platform({ path: ':memory:', feedback: { path, motion }, port: 15973, gamePort: 15974 })
    seed(app.db)
    await app.start()
    try {
      const { users: [user] } = await createRoom(app, 2, 'motion')
      assert.equal((await (await fetch(app.origin + '/config.json')).json()).feedbackMotion, motion)
      const fields = message()
      const submit = (motionMs, images = [jpeg, jpeg]) => fetch(app.origin + '/api/v1/feedback/images', {
        method: 'POST', headers: { origin: app.origin, cookie: user.cookie },
        body: form({ ...fields, motionMs }, images),
      })
      if (!motion) {
        assert.equal((await (await submit('0,3000')).json()).error.code, 'MOTION_DISABLED')
        continue
      }
      for (const invalid of ['0,0', '250', '0,5001', '249,0'])
        assert.equal((await submit(invalid)).status, 400)
      const odd = Buffer.from(jpeg)
      odd.writeUInt16BE(7, odd.indexOf(Buffer.from([255, 192])) + 5)
      assert.equal((await submit('3000,0', [odd, jpeg])).status, 400)
      const receipt = await (await submit('0,3000')).json()
      assert.match(receipt.number, /^FB-/)
      assert.deepEqual(await (await submit('0,3000')).json(), receipt)
      assert.equal((await submit('0,3001')).status, 409)
      const store = openFeedback(path)
      try {
        assert.deepEqual(store.next().payload.motionMs, [0, 3000])
        assert.equal(store.stats().pending, 1)
      } finally {
        store.close()
      }
    } finally {
      await app.close()
    }
  }
})

test('two stalled uploads leave text, game and audio available while excess images are shed', async (t) => {
  const path = file(t, () => app.close())
  const app = platform({
    path: ':memory:',
    port: 15970,
    gamePort: 15971,
    feedback: { path },
    voice: { kbps: 2000, talkers: 1 },
  })
  seed(app.db)
  await app.start()
  const {
    match,
    users: [a, b, c],
    start,
    input,
  } = await createRoom(app, 3, 'burst')
  const live = await a.ws('live')
  await start()
  const receiver = await a.ws('voice'),
    speaker = await b.ws('voice')
  const url = app.origin + '/api/v1/feedback/images'
  const source = new Response(form({ ...message(), ...match }, [jpeg, jpeg]))
  const bytes = Buffer.from(await source.arrayBuffer())
  const blocked = []
  const probe = openFeedback(path)
  probe.close()
  const meter = new DatabaseSync(path, { readOnly: true })
  try {
    for (const user of [a, b]) {
      const req = request(url, {
        method: 'POST',
        headers: {
          origin: app.origin,
          cookie: user.cookie,
          'content-type': source.headers.get('content-type'),
          'content-length': bytes.length,
        },
      })
      req.on('error', () => {})
      req.write(bytes.subarray(0, 10))
      blocked.push(req)
    }
    await until(
      () => meter.prepare("SELECT today FROM traffic WHERE direction='in'").get()?.today === 2 * bytes.length,
    )
    const res = await fetch(url, {
      method: 'POST',
      body: form(message(), [jpeg]),
      headers: { origin: app.origin, cookie: c.cookie },
    })
    assert.equal(res.status, 429)
    assert.equal((await res.json()).error.code, 'BUSY')
    const receipt = c.call('feedback', { ...message(), ...match })
    const frame = Buffer.alloc(60, 1)
    frame.writeUInt32BE(speaker.messages.find((m) => m.type === 'grant').grant)
    frame.writeUInt32BE(Date.now() >>> 0, 4)
    speaker.send(frame)
    await input(live, { far: 3 })
    await until(() => receiver.audio.length === 1)
    assert((await receipt).number)
    await Promise.all(
      blocked.map(
        (req) =>
          new Promise((resolve, reject) => {
            req.on('error', reject)
            req.on('response', (r) => {
              r.resume()
              resolve(r.statusCode)
            })
            req.end(bytes.subarray(10))
          }),
      ),
    ).then((status) => assert.deepEqual(status, [200, 200]))
  } finally {
    for (const req of blocked) req.destroy()
    for (const ws of [live, receiver, speaker]) ws.close()
    meter.close()
  }
})

test('disabled by default, image budget exhaustion leaves text available', async (t) => {
  for (const enabled of [false, true]) {
    const app = platform({
      path: ':memory:',
      port: enabled ? 15967 : 15963,
      gamePort: enabled ? 15968 : 15964,
      feedback: enabled ? { path: ':memory:', daily: 0 } : undefined,
    })
    await app.start()
    try {
      assert.equal((await (await fetch(app.origin)).text()).includes('nan-feedback'), enabled)
      const headers = { origin: app.origin, 'Content-Type': 'application/json' }
      const res = await fetch(app.origin + '/api/v1/register', {
        method: 'POST',
        headers,
        body: JSON.stringify({ login: 'local', name: '测试', password: 'fixture-password' }),
      })
      const cookie = res.headers.get('set-cookie').split(';')[0]
      const upload = await fetch(app.origin + '/api/v1/feedback/images', {
        method: 'POST',
        headers: { origin: app.origin, cookie },
        body: form(message(), [jpeg]),
      })
      assert.equal(upload.status, enabled ? 429 : 503)
      assert.equal(
        (
          await fetch(app.origin + '/api/v1/feedback', {
            method: 'POST',
            headers: { ...headers, cookie },
            body: JSON.stringify(message()),
          })
        ).status,
        enabled ? 200 : 503,
      )
    } finally {
      await app.close()
    }
  }
})

test('one account cannot drain the image budget with rejected attempts, a full queue is bounded', (t) => {
  const store = openFeedback(':memory:', { maxQueue: 1 })
  t.after(() => store.close())
  for (let i = 0; i < 6; i++) assert(store.reserve('in', 524288, 1000, 'user1'))
  assert(!store.reserve('in', 1, 1000, 'user1'))
  assert(store.reserve('in', 524288, 1000, 'user2'))
  assert(store.save(report()).number)
  assert.equal(store.save({ ...report(), actor: 'user2' }).error, 'QUEUE_FULL')
})

test('bounded outbox, rolling account limit, retained receipts, HK traffic is durable', (t) => {
  const path = file(t, () => store.close()),
    day = 86400000
  const options = { capacity: jpeg.length, daily: 1, monthly: 1 }
  let store = openFeedback(path, options)
  const time = Date.parse('2026-12-01T15:59:59Z')
  assert(store.reserve('in', 524288, time))
  assert(store.reserve('out', 524288, time))
  store.close()
  store = openFeedback(path, options)
  assert(!store.reserve('in', 1, time + 2000))
  assert(store.reserve('in', 1, time + 32 * day))
  assert(store.save(report([jpeg]), time).number)
  assert.equal(store.save({ ...report([jpeg]), actor: 'other' }, time).error, 'IMAGES_BUSY')
  for (let i = 1; i < 5; i++) assert(store.save(report(), time + i * 60000).number)
  assert.equal(store.save(report(), time + 600000).error, 'RATE_LIMIT')
  const job = store.next(time)
  assert.equal(store.next(time), undefined)
  for (let i = 1; i < 5; i++) assert(store.next(time + i * 60000))
  const reclaimed = store.next(time + 300001)
  assert.throws(() => job.done(time), /lease/)
  assert(reclaimed)
  reclaimed.archived('rec')
  reclaimed.done(time)
  store.cleanup(time + 31 * day)
  assert.equal(store.stats().pending, 4)
  assert.equal(store.stats().total, 4)
})

const env = {
  NAN_FEEDBACK_APP_ID: 'cli_test',
  NAN_FEEDBACK_APP_SECRET: 'local-only',
  NAN_FEEDBACK_BASE_URL: 'https://test.feishu.cn/base/appDemo',
  NAN_FEEDBACK_CHAT_ID: 'oc_test',
}
function fake() {
  const state = {
    tables: [],
    uploads: [],
    media: [],
    records: [],
    messages: [],
    chats: [{ name: '南桌游社 · 玩家反馈', chat_id: 'oc_test' }],
  }
  const ok = (data) => Response.json({ code: 0, data })
  state.request = async (url, options) => {
    const { pathname, searchParams } = new URL(url)
    const body = typeof options.body === 'string' ? JSON.parse(options.body) : undefined
    if (pathname.endsWith('/internal'))
      return Response.json({ code: 0, tenant_access_token: 'mock', expire: 7200 })
    assert.equal(options.headers.Authorization, 'Bearer mock')
    if (pathname.endsWith('/chats')) return ok({ items: state.chats })
    if (pathname.endsWith('/tables')) {
      if (!body) return ok({ items: state.tables })
      const table = { ...body.table, table_id: 'tblDemo' }
      state.tables.push(table)
      return ok(table)
    }
    if (pathname.endsWith('/fields')) {
      if (body) state.tables[0].fields.push(body)
      return ok({ items: state.tables[0].fields })
    }
    if (pathname.endsWith('/records/rec1') && options.method === 'PUT') {
      Object.assign(state.records[0].fields, body.fields)
      return ok({ record: state.records[0] })
    }
    if (pathname.endsWith('/upload_all')) {
      const parts = await Array.fromAsync(options.body)
      const form = await new Response(Buffer.concat(parts), { headers: options.headers }).formData()
      assert.equal(form.get('parent_node'), 'appDemo')
      const movie = form.get('file_name').endsWith('.mp4')
      assert.equal(form.get('parent_type'), movie ? 'bitable_file' : 'bitable_image')
      assert.equal(form.get('file').type, movie ? 'video/mp4' : 'image/jpeg')
      assert.equal(form.get('file').size, Number(form.get('size')))
      state.media.push(form.get('file'))
      state.uploads.push(form.get('file_name'))
      return ok({ file_token: 'file' + state.uploads.length })
    }
    if (pathname.endsWith('/download'))
      return new Response(state.media[Number(pathname.match(/file(\d+)/)[1]) - 1])
    if (pathname.endsWith('/records/search')) {
      const [key] = body.filter.conditions[0].value
      return ok({ items: state.records.filter((r) => r.fields.归档键 === key) })
    }
    if (pathname.endsWith('/records')) {
      assert.equal(searchParams.get('client_token'), body.fields.归档键)
      const record = { ...body, record_id: 'rec1' }
      state.records.push(record)
      if (state.lost) throw Error('simulated lost response')
      return ok({ record })
    }
    if (pathname.endsWith('/messages')) {
      state.messages.push(body)
      if (state.busy) return Response.json({ code: 999 })
      return ok({ message_id: 'om_1', chat_id: body.receive_id })
    }
    throw Error('unexpected API')
  }
  return state
}

test('Feishu table and attachments survive restart, lost create response, and notification retry', async (t) => {
  const path = file(t, () => store.close())
  let store = openFeedback(path)
  const f = fake()
  const client = () => feishu(env, f.request)
  assert.equal(await client().findChat(), 'oc_test')
  f.chats.push(f.chats[0])
  await assert.rejects(client().findChat(), /ambiguous-chat/)
  let now = Date.now()
  const tick = async () =>
    processOne(
      store,
      client(),
      async (bytes) => bytes,
      () => now,
    )
  const receipt = store.save(report([jpeg, jpeg]), now)
  f.lost = true
  assert.equal(await tick(), 'unavailable')
  assert.equal(f.records.length, 1)
  store.close()
  store = openFeedback(path)
  now += 60000
  f.busy = true
  assert.equal(await tick(), 'api-999')
  assert.equal(store.stats().bytes, 0)
  now += 120000
  f.busy = false
  assert.equal(await tick(), 'sent')
  assert.equal(store.stats().pending, 0)
  assert.equal(f.tables.length, 1)
  assert.equal(f.uploads.length, 2)
  assert.equal(f.records.length, 1)
  assert.equal(f.records[0].fields.截图.length, 2)
  assert.equal(f.records[0].fields.反馈编号, receipt.number)
  assert.equal(f.records[0].fields.状态, '待处理')
  assert.equal(f.messages[0].uuid, f.messages[1].uuid)
  assert.equal(f.messages[0].receive_id, 'oc_test')
  assert.match(f.messages[0].content, /tblDemo&record=rec1/)
  f.tables[0].fields.pop()
  await assert.rejects(client().prepare(), /schema/)
})

test('motion reaches Feishu as a file and repair only receives JPEGs', async (t) => {
  const store = openFeedback(':memory:')
  t.after(() => store.close())
  const f = fake()
  const client = feishu(env, f.request)
  const entry = report([jpeg, jpeg])
  entry.payload.motionMs = [3000, 0]
  store.save(entry)
  const movie = Buffer.from('000000186674797069736f6d', 'hex')
  const convert = (bytes, ms) => ms === 3000 ? movie : bytes
  assert.equal(await processOne(store, client, convert), 'sent')
  assert.match(f.uploads[0], /-1\.mp4$/)
  assert.match(f.uploads[1], /-2\.jpg$/)
  assert.match(f.records[0].fields.附件说明, /无声短片（3 秒）/)
  const row = await client.report(f.records[0].fields.归档键)
  assert.deepEqual(row.attachments, ['file1', 'file2'])
  assert.deepEqual(await client.screenshots(row.attachments), [jpeg.toString('base64')])
})

test('isolated MP4 encoder is bounded and rejects malformed sheets', {
  skip: !process.env.NAN_FEEDBACK_FFMPEG,
}, () => {
  assert.equal(cleanImage(jpeg, 5001), null)
  assert.equal(cleanImage(Buffer.from('bad'), 3000), null)
  const bytes = cleanImage(jpeg, 3000)
  assert(bytes.length <= 262144)
  assert.equal(bytes.toString('ascii', 4, 8), 'ftyp')
  assert(bytes.includes('avc1'))
  assert(!bytes.includes('soun'))
})

test('Feishu invalid attachment filtering, upload quota and destination pinning', async (t) => {
  const store = openFeedback(':memory:', { daily: 0 })
  t.after(() => store.close())
  const f = fake(),
    now = Date.now()
  store.save(report([jpeg]), now)
  assert.equal(
    await processOne(
      store,
      feishu(env, f.request),
      async (b) => b,
      () => now,
    ),
    'budget',
  )
  assert.equal(f.uploads.length, 0)
  const changed = feishu({ ...env, NAN_FEEDBACK_CHAT_ID: 'oc_other' }, f.request)
  assert.equal(
    await processOne(
      store,
      changed,
      async () => null,
      () => now + 3600000,
    ),
    'destination',
  )
  assert.equal(f.records.length, 0)
  assert.equal(
    await processOne(
      store,
      feishu(env, f.request),
      async () => null,
      () => now + 7200000,
    ),
    'sent',
  )
  assert.match(f.records[0].fields.附件说明, /过滤/)
  assert(!f.records[0].fields.截图)
})
test(
  'standalone decoder rejects corruption and strips profiles',
  { skip: !process.env.NAN_FEEDBACK_PYTHON },
  () => {
    assert.equal(cleanImage(Buffer.from('bad')), null)
    const clean = cleanImage(jpeg)
    assert(clean.length > 0 && clean.length <= 262144)
    assert(!clean.includes('ICC_PROFILE'))
  },
)

test('optional repair link on the Feishu row matches the card and never creates a task', async (t) => {
  const f = fake()
  const store = openFeedback(':memory:')
  t.after(() => store.close())
  const config = { ...env, NAN_REPAIR_ORIGIN: 'https://example.test', NAN_REPAIR_LINK_KEY: 'k'.repeat(64) }
  await feishu(config, f.request).prepare()
  f.tables[0].fields.push({ field_name: '手动修复', type: 15 })
  const client = feishu(config, f.request)
  store.save(report())
  assert.equal(await processOne(store, client), 'sent')
  const link = f.records[0].fields.手动修复
  assert.equal(link.text, '发起修复')
  assert.match(link.link, /^https:\/\/example\.test\/feedback-repair\/[a-f0-9-]{36}\.[\w-]{43}$/)
  const actions = JSON.parse(f.messages[0].content).elements.at(-1).actions
  assert.equal(actions[1].url, link.link)
  assert.equal(f.records[0].fields.状态, '待处理')
  assert.equal((await client.report(f.records[0].fields.归档键)).record, 'rec1')
  await client.prepareProgress()
  await client.prepareProgress()
  assert.equal(f.tables[0].fields.filter((field) => field.field_name === '执行进度').length, 1)
  await client.progress(f.records[0].fields.归档键, 'rec1', '等待电脑接收')
  assert.deepEqual(f.records[0].fields.执行进度, { text: '等待电脑接收', link: link.link + '/board' })
  assert.equal(f.records[0].fields.状态, '待处理')
  assert.equal(f.messages.length, 1)
  await client.prepareDelivery()
  await client.prepareDelivery()
  await client.progress(f.records[0].fields.归档键, 'rec1', '已发布', {
    delivery: 1,
    pr: 12,
    target: '2.0.0',
    game: 'sample',
  })
  assert.equal(f.records[0].fields.修复版本, '2.0.0')
  assert.equal(
    f.records[0].fields['修复 PR'].link,
    'https://github.com/infinityyf/NanTrippleOneTable/pull/12',
  )
})
