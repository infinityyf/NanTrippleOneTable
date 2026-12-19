import assert from 'node:assert/strict'
import test from 'node:test'
import { subscribe } from '../web/api.js'

function network(t, match, onResume) {
  const sockets = [],
    states = [],
    reads = []
  class Socket {
    static OPEN = 1
    readyState = 0
    bufferedAmount = 0
    sent = []
    constructor() {
      sockets.push(this)
    }
    open() {
      this.readyState = 1
      this.onopen?.()
    }
    receive(data) {
      this.onmessage({ data: JSON.stringify(data) })
    }
    send(data) {
      this.sent.push(JSON.parse(data))
    }
    close() {
      this.readyState = 3
      this.onclose()
    }
  }
  const win = new EventTarget(),
    doc = new EventTarget()
  const globals = {
    WebSocket: Socket,
    document: doc,
    window: win,
    location: { origin: 'https://test.invalid' },
    navigator: { onLine: true },
  }
  t.after(() => close())
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => (old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]))
  }
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 100000 })
  const tick = (ms) => {
    while (ms > 0) {
      const step = Math.min(100, ms)
      t.mock.timers.tick(step)
      ms -= step
    }
  }
  const close = subscribe(
    (data) => {
      reads.push(data?.type ?? 'poll')
      if (data?.type === 'resume') onResume?.(data)
    },
    (up) => states.push(up),
    match,
  )
  const socket = sockets[0]
  socket.open()
  socket.receive({ type: 'sync', push: 1 })
  tick(1000)
  const pong = (seq = socket.sent.at(-1).seq) => socket.receive({ type: 'pong', seq })
  tick(100)
  pong()
  return { sockets, socket, states, reads, tick, pong, win, doc, close }
}

for (const match of [undefined, 'match']) {
  test((match ? '对局' : '大厅') + '短时抖动和切回前台的迟到心跳保留原连接', (t) => {
    const { socket, sockets, states, reads, doc, tick, pong } = network(t, match)
    doc.dispatchEvent(new Event('resume'))
    const first = socket.sent.at(-1).seq
    tick(4200)
    assert.deepEqual(states, [true])
    assert.equal(sockets.length, 1)
    assert.equal(reads.filter((r) => r === 'resume').length, 1)
    pong(first)
    tick(4000)
    assert.equal(sockets.length, 1)
    assert.deepEqual(states, [true])
  })
}

test('常规心跳不因偶发延迟断开，持续丢包时重新连接并忽略旧响应', (t) => {
  const { socket, sockets, tick, states, pong } = network(t, 'match')
  tick(2000)
  const seq = socket.sent.at(-1).seq
  tick(3500)
  assert.deepEqual(states, [true])
  pong(seq)
  tick(14000)
  assert.equal(sockets.length, 2)
  assert.deepEqual(states, [true, false])
  socket.receive({ type: 'sync', push: 1 })
  sockets[1].open()
  assert.deepEqual(states, [true, false])
  sockets[1].receive({ type: 'sync', push: 1 })
  assert.deepEqual(states, [true, false, true])
})

test('快速补读后复核静默通道，仍无响应才提前重建', (t) => {
  let checks = 0
  const { doc, sockets, tick } = network(t, 'match', event => event.verify(() => ++checks))
  doc.dispatchEvent(new Event('resume'))
  tick(800)
  assert.equal(checks, 1)
  assert.equal(sockets.length, 1)
  tick(1400)
  assert.equal(sockets.length, 2)
})

test('复核收到快照时容忍延迟心跳，但快照不能替代心跳', (t) => {
  const { doc, socket, sockets, tick } = network(t, 'match', event => event.verify(() => true))
  doc.dispatchEvent(new Event('resume'))
  tick(900)
  socket.receive({ type: 'snapshot' })
  tick(3400)
  assert.equal(sockets.length, 1)
  tick(3000)
  assert.equal(sockets.length, 2)
})

test('发送队列堵塞时重建连接，只补读一次，不重放动作', (t) => {
  const { sockets, socket, tick, states, reads, close } = network(t, 'match')
  socket.bufferedAmount = 65537
  assert.equal(close.send({ type: 'input' }), false)
  tick(3000)
  assert.equal(sockets.length, 2)
  assert.deepEqual(states, [true, false])
  assert.deepEqual(reads, ['sync', 'poll'])
  assert.deepEqual(sockets[1].sent, [])
})

test('前台恢复遇到堵塞只执行一次恢复请求', (t) => {
  const { socket, sockets, reads, doc } = network(t, 'match')
  socket.bufferedAmount = 65537
  doc.dispatchEvent(new Event('resume'))
  assert.equal(sockets.length, 2)
  assert.deepEqual(reads, ['sync', 'resume'])
})

test('恢复前台必须收到本轮心跳，缓冲的旧快照和错误序号不能延长半开连接', (t) => {
  const { sockets, socket, tick, doc, pong } = network(t, 'match')
  doc.dispatchEvent(new Event('resume'))
  for (let i = 0; i < 7; i++) {
    tick(1000)
    socket.receive({ type: 'snapshot' })
    pong(1)
  }
  assert.equal(sockets.length, 2)
})

test('系统离线立即禁用，恢复后等消息确认，销毁后不再重试', (t) => {
  const { sockets, tick, states, win, close } = network(t)
  navigator.onLine = false
  win.dispatchEvent(new Event('offline'))
  assert.deepEqual(states, [true, false])
  tick(10000)
  assert.equal(sockets.length, 1)
  navigator.onLine = true
  win.dispatchEvent(new Event('online'))
  sockets[1].open()
  assert.deepEqual(states, [true, false])
  sockets[1].receive({ type: 'sync' })
  tick(5000)
  assert.deepEqual(sockets[1].sent, [])
  assert.deepEqual(states, [true, false, true])
  close()
  tick(10000)
  assert.equal(sockets.length, 2)
})

test('首次心跳丢失，补发回复可以恢复，重复的前台事件不会推迟探测', (t) => {
  const { doc, socket, sockets, states, tick, pong } = network(t)
  doc.dispatchEvent(new Event('resume'))
  const first = socket.sent.at(-1).seq
  for (let i = 0; i < 4; i++) {
    tick(1000)
    doc.dispatchEvent(new Event('resume'))
  }
  assert.equal(socket.sent.at(-1).seq, first + 1)
  pong()
  tick(4000)
  assert.equal(sockets.length, 1)
  assert.deepEqual(states, [true])
})

test('握手后没有首条消息继续补读，超时后重试，不提前报在线', (t) => {
  const { sockets, socket, tick, states, reads } = network(t, 'match')
  socket.close()
  tick(600)
  sockets[1].open()
  tick(10000)
  assert.ok(reads.filter((r) => r === 'poll').length >= 3)
  assert.equal(sockets[1].readyState, 3)
  assert.ok(sockets.length > 2)
  assert.ok(states.slice(1).every((up) => !up))
})
