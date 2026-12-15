// Run against this project's loopback preview after npm start.
import { randomUUID, createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const origin = 'http://127.0.0.1:' + Number(process.env.PORT || 35252)
const media = readFileSync('resources/boot/cover.webp')
const sha = createHash('sha256').update(media).digest('hex')
const asset = origin + '/assets/v1/echo-orbit/' + sha + '.webp'
const initial = await fetch(asset)
assert.equal(initial.status, 200)
assert.deepEqual(Buffer.from(await initial.arrayBuffer()), media)
const cached = await fetch(asset, { headers: { 'If-None-Match': initial.headers.get('etag') } })
assert.equal(cached.status, 304)
const room = randomUUID()
async function join() {
  const query = '?room=' + room + '&size=4&humans=4&seat=1&client=' + randomUUID()
  const abort = new AbortController()
  const stream = await fetch(origin + '/events' + query, { signal: abort.signal })
  assert.equal(stream.status, 200)
  const send = async (method, body) => {
    const response = await fetch(origin + '/cmd' + query, {
      method: 'POST',
      headers: { Origin: origin },
      body: JSON.stringify({ method, body }),
    })
    return response.json()
  }
  return { send, abort }
}
const a = await join()
let b
try {
  const commandId = randomUUID()
  const request = { commandId, window: 1, action: { type: 'launch', map: 3 } }
  const first = await a.send('act', request)
  assert.equal(first.result.window, 2)
  assert.deepEqual(await a.send('act', request), first)
  assert.equal(
    (await a.send('act', { ...request, action: { type: 'launch', map: 0 } })).error.code,
    'ID_REUSED',
  )
  for (const action of [
    { type: 'route', to: 1, goal: 'station' },
    { type: 'jump' },
    { type: 'bridge' },
    { type: 'ride' },
  ]) {
    const legacy = await a.send('input', { commandId: randomUUID(), action })
    assert.ok(legacy.error, action.type)
  }
  const move = { commandId: randomUUID(), action: { type: 'move', x: 0, y: 1 } }
  const [m1, m2] = await Promise.all([a.send('input', move), a.send('input', move)])
  assert.ok(m1.result)
  assert.deepEqual(m1, m2)
  const old = await a.send('view', {})
  a.abort.abort()
  b = await join()
  const back = await b.send('view', {})
  assert.equal(back.result.canAct, true)
  assert.equal(back.result.matchId, old.result.matchId)
  assert.deepEqual(back.result.data.me.jobs, old.result.data.me.jobs)
  assert.deepEqual(await b.send('receipt', { commandId }), first)
  assert.deepEqual(await b.send('receipt', { commandId: move.commandId }), m1)
  console.log(
    'OK · asset bytes, ETag 304, command replay, ID reuse, competing inputs, rejected retired actions, disconnect and receipt recovery',
  )
} finally {
  a.abort.abort()
  b?.abort.abort()
}
