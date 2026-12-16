import test from 'node:test'
import assert from 'node:assert/strict'
import { call, fetchData } from '../web/api.js'

test('缺少 AbortSignal 静态方法时仍能读取大厅，旧请求可被取消', async (t) => {
  for (const key of ['any', 'timeout']) {
    t.mock.method(AbortSignal, key, () => { throw Error('Unsupported ' + key) })
  }
  const cancel = {}
  let first
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/v1/state')
    if (first) return { ok: true, json: async () => ({ games: [] }) }
    first = init.signal
    return new Promise(() => {})
  })
  const prior = call('state', undefined, { cancel })
  cancel.abort()
  await assert.rejects(prior, /取消/)
  assert(first.aborted)
  assert.equal(cancel.abort, null)
  assert.deepEqual(await call('state'), { games: [] })
})

test('无 AbortController 且响应正文卡住时按时结束，重试只由调用方发起', async (t) => {
  const controller = globalThis.AbortController
  t.after(() => { globalThis.AbortController = controller })
  globalThis.AbortController = undefined
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let requests = 0
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    assert(!init.signal)
    requests++
    return { ok: true, json: () => requests === 1 ? new Promise(() => {}) : { games: [] } }
  })
  const waiting = call('state')
  await Promise.resolve()
  t.mock.timers.tick(8000)
  await assert.rejects(waiting, /超时/)
  assert.equal(requests, 1)
  assert.deepEqual(await call('state'), { games: [] })
})

test('响应结束后清除定时器，保留业务错误和请求选项', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const signals = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    signals.push(init.signal)
    if (url === '/config.json') return { ok: true, json: () => ({ voice: false }) }
    assert.equal(init.method, 'POST')
    assert.equal(init.keepalive, true)
    assert.deepEqual(JSON.parse(init.body), { event: 'stop' })
    return { ok: false, json: () => ({ error: { code: 'UNAUTHORIZED', message: '请先登录' } }) }
  })
  assert.deepEqual(await fetchData('/config.json', (res) => res.json()), { voice: false })
  await assert.rejects(call('matches/time', { event: 'stop' }, { keepalive: true }), { code: 'UNAUTHORIZED' })
  t.mock.timers.tick(10000)
  assert.equal(signals.length, 2)
  assert(signals.every((signal) => !signal.aborted))
})
