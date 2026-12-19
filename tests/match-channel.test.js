import test from 'node:test'
import assert from 'node:assert/strict'
import { connectMatch, supportsMethod } from '../web/network/match.js'

function fixture(t) {
  const calls = [], frames = [], views = [], exits = []
  let emit, connected, stops = 0
  const match = connectMatch({
    matchId: 'table', controller: () => 'seat',
    onView: value => views.push(value),
    onOnline() {}, onMode() {}, onSettings() {}, onPeople() {},
    onFailure: assert.fail, onExit: e => exits.push(e.code),
  }, {
    http(op, fields) {
      if (op === 'games/status') return Promise.resolve({ games: [] })
      const entry = { op, fields, ...Promise.withResolvers() }
      calls.push(entry)
      return entry.promise
    },
    listen(receive, connection) {
      emit = receive
      connected = connection
      const stop = () => { stops++ }
      stop.send = frame => { frames.push(frame); return true }
      stop.timeout = () => 800
      return stop
    },
  })
  t.after(() => match.close())
  connected(true)
  emit({ type: 'sync', push: 1 })
  return { match, calls, frames, views, exits, emit, connected, stops: () => stops }
}

test('同窗口推送撤权后迟到读取不能恢复控制，动作只使用宿主对局和控制号', async t => {
  const { match, calls, views, emit } = fixture(t)
  const view = { window: 1, game: {}, canAct: false }
  emit({ type: 'snapshot', view })
  calls[0].resolve({ ...view, canAct: true })
  await calls[0].promise
  assert.deepEqual(views, [view])
  assert.equal(supportsMethod('constructor'), false)
  const action = match.request('act', { matchId: 'other', controller: 'other', action: {} })
  assert.deepEqual(calls[1].fields, { matchId: 'table', controller: 'seat', action: {} })
  emit({ type: 'snapshot', view: { ...view, window: 2 } })
  calls[1].resolve({ window: 2 })
  await action
  assert.equal(calls.length, 2)
})

test('实时操作断线结束等待，重连只订阅，迟到确认和重复发送不会重放', async t => {
  const { match, frames, emit, connected } = fixture(t)
  emit({ type: 'snapshot', view: { window: 1, canAct: true, game: { realtime: 1 } } })
  const body = { commandId: 'step', action: {} }
  const reply = match.request('input', body)
  await assert.rejects(match.request('input', body), { code: 'BUSY' })
  connected(false)
  await assert.rejects(reply, { code: 'NETWORK' })
  connected(true)
  emit({ type: 'sync', push: 1 })
  emit({ type: 'inputAck', commandId: 'step', result: {} })
  assert.deepEqual(frames.map(m => m.type), ['watch', 'input', 'watch'])
})

test('恢复补读合并，终止后关闭一次并忽略旧响应', async t => {
  const { match, calls, views, emit, exits, stops } = fixture(t)
  const read = emit({ type: 'resume' })
  emit()
  emit()
  assert.equal(calls.length, 2)
  calls[1].reject({ code: 'MATCH_RELEASED' })
  await read
  calls[0].resolve({ window: 1, game: {} })
  await calls[0].promise
  match.close()
  assert.equal(stops(), 1)
  assert.deepEqual(exits, ['MATCH_RELEASED'])
  assert.deepEqual(views, [])
})
