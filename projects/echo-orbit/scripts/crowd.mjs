// Loopback preview only. Each seat has a separate stream, control session and command IDs.
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'

const origin = 'http://127.0.0.1:' + Number(process.env.PORT || 35252)
const room = randomUUID()
const stop = new AbortController()
const peers = Array.from({ length: 12 }, (_, i) => ({
  seat: i + 1,
  query: '?size=12&humans=12&room=' + room + '&seat=' + (i + 1) + '&client=' + randomUUID(),
}))
async function send(peer, method, body) {
  const response = await fetch(origin + '/cmd' + peer.query, {
    method: 'POST', headers: { Origin: origin }, body: JSON.stringify({ method, body }),
    signal: AbortSignal.timeout(3000),
  })
  const reply = await response.json()
  assert.ok(reply.result, reply.error?.code)
  return reply.result
}
async function positions() {
  return Promise.all(peers.map(async peer => {
    const v = await send(peer, 'view', {})
    assert.ok(v.canAct && v.me.seat === peer.seat)
    return v.data.visible.find(a => a.id === peer.seat)
  }))
}
try {
  await Promise.all(peers.map(async p => {
    const feed = await fetch(origin + '/events' + p.query, { signal: stop.signal })
    assert.equal(feed.status, 200)
    feed.body.pipeTo(new WritableStream()).catch(() => {})
  }))
  await send(peers[0], 'act', { commandId: randomUUID(), window: 1, action: { type: 'launch', map: 0 } })
  const start = Date.now()
  while ((await send(peers[0], 'view', {})).data.phase !== 'run') {
    assert.ok(Date.now() - start < 8000)
    await sleep(50)
  }
  const initial = await positions()
  const steer = (peer, i, axis) => {
    const { x, y } = initial[i]
    const action = { type: 'move', x: axis === 0 ? -Math.sign(x || 1) : 0,
      y: axis === 1 ? -Math.sign(y || 1) : 0 }
    return send(peer, 'input', { commandId: randomUUID(), action })
  }
  const all = axis => Promise.all(peers.map((peer, i) => steer(peer, i, axis)))
  await all(0)
  await sleep(170)
  await all(1)
  const turned = await positions()
  await sleep(170)
  await all(2)
  const end = await positions()
  await sleep(420)
  const rested = await positions()
  for (const [i, p] of initial.entries()) {
    assert.notEqual(p.x, turned[i].x)
    assert.notEqual(turned[i].y, end[i].y)
    assert.equal(end[i].x, rested[i].x)
    assert.equal(end[i].y, rested[i].y)
    assert.ok(!rested[i].walking)
  }
  console.log('OK · all 12 seats moved, turned and stopped')
} finally {
  stop.abort()
}
