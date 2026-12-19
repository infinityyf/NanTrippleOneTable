import { z } from 'zod'
import { dispatch } from './lobby.js'
import { applyFrame } from './matches.js'
import { principal, ensure, Problem } from './security.js'
import { IDLE_MS } from './rooms.js'

// Anchor this 50 ms query at the <=12 clocks. SQLite may otherwise scan match history.
export const activeClocks =
  'SELECT f.match FROM match_clocks f CROSS JOIN matches m ON m.id=f.match CROSS JOIN rooms r ON r.id=m.room WHERE r.last_activity>?'

const message = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('watch'),
    controller: z.uuid().nullable(),
    push: z.literal(1).optional(),
  }),
  z.strictObject({ type: z.literal('ping'), seq: z.int().nonnegative() }),
  z.strictObject({
    type: z.literal('input'),
    controller: z.uuid(),
    commandId: z.uuid(),
    action: z.record(z.string(), z.json()),
  }),
])
function send(ws, data) {
  if (ws.readyState !== 1) return
  if (ws.bufferedAmount > 262144) return ws.terminate()
  ws.send(JSON.stringify(data))
}
function reply({ ws, b }, result, e) {
  const error =
    e instanceof Problem
      ? { code: e.code, message: e.message }
      : { code: 'RULE_UNAVAILABLE', message: '实时服务暂不可用' }
  send(ws, { type: 'inputAck', commandId: b.commandId, ...(e ? { error } : { result }) })
}

// Only authenticated, match-scoped connections opt in. A socket never chooses a
// seat. HTTP and live requests use the same room, admission and controller guards.
export function realtime({ db, transact, batch, limit, logger, logic = { dispatch, frame: applyFrame } }) {
  const watching = new Map(),
    queued = new Map(),
    busy = new Map(),
    retry = new Map()
  function request({ ws, b }, op, projection) {
    const { key, user } = ws
    ensure(principal(db, key) === user, 'UNAUTHORIZED', '请先登录', 401)
    return logic.dispatch({ db, user, key, b, op, projection, now: Date.now() })
  }
  function unwatch(ws) {
    const group = watching.get(ws.match)
    group?.delete(ws)
    if (!group?.size) watching.delete(ws.match)
  }
  function snapshot(ws, projection) {
    try {
      const view = request(
        { ws, b: { matchId: ws.match, controller: ws.controller } },
        'matches/view',
        projection,
      )
      ensure(ws.push || view.game.realtime === 1, 'INVALID', '未启用实时模式')
      send(ws, { type: 'snapshot', view })
      return true
    } catch {
      unwatch(ws)
      // Let HTTP resolve expiration, maintenance and revocation without a reconnect loop.
      if (ws.push) send(ws, { type: 'sync', recover: true })
      else ws.close(1008)
      return false
    }
  }
  function sync(ws, update, projection) {
    if (ws.roomUpdates && !ws.match && update &&
        db.one('SELECT 1 FROM members WHERE uid=? AND room=?', ws.user, update.roomId)) {
      return send(ws, { type: 'room', update })
    }
    if (ws.push) {
      if (watching.get(ws.match)?.has(ws)) return snapshot(ws, projection)
      return send(ws, { type: 'sync', recover: true })
    }
    send(ws, ws.protocol === 'nan.live.v2' ? { type: 'sync', push: 1 } : { type: 'sync' })
  }
  function connect(ws, user, match) {
    ws.user = user
    ws.match = match
    ws.on('close', () => unwatch(ws))
    ws.on('message', (bytes, binary) => {
      let item
      try {
        if (binary) return ws.close(1008)
        limit('live:' + user, 1800)
        const { type, ...fields } = message.parse(JSON.parse(bytes.toString()))
        if (type === 'ping' && ws.protocol === 'nan.live.v2') {
          if (principal(db, ws.key) !== user) return ws.close(4001)
          return send(ws, { type: 'pong', seq: fields.seq })
        }
        if (!match) return ws.close(1008)
        if (type === 'watch') {
          ws.push = ws.protocol === 'nan.live.v2' && fields.push === 1
          ws.controller = fields.controller
          if (!snapshot(ws)) return
          if (!watching.has(match)) watching.set(match, new Set())
          watching.get(match).add(ws)
          return
        }
        item = { ws, b: { ...fields, matchId: match }, received: Date.now() }
        ensure(
          watching.get(match)?.has(ws) && ws.controller === fields.controller,
          'CONTROL_LOST',
          '请先订阅当前席位',
          403,
        )
        const check = request(item, 'matches/input')
        if (check.window !== undefined) return reply(item, check)
        const entries = queued.get(match) ?? []
        ensure(entries.filter((e) => e.ws.user === user).length < 12, 'RULE_BUSY', '输入队列已满', 429)
        entries.push(item)
        queued.set(match, entries)
      } catch (e) {
        if (item) reply(item, null, e)
        else ws.close(1008)
      }
    })
  }
  async function advance(match, now) {
    const entries = queued.get(match) ?? []
    queued.delete(match)
    let notify
    try {
      const results = await transact((compute) => {
        notify = batch()
        const commands = new Map()
        const replies = entries.map((item) => {
          try {
            const cmd = request(item, 'matches/input')
            if (cmd.window !== undefined) return { ack: cmd }
            const key = cmd.user + cmd.commandId
            const prior = commands.get(key)
            if (prior) {
              ensure(prior.fingerprint === cmd.fingerprint, 'ID_REUSED', '同一命令编号对应不同内容')
              return prior
            }
            cmd.received = item.received
            commands.set(key, cmd)
            return cmd
          } catch (error) {
            return { error }
          }
        })
        logic.frame({ db, compute, notify, now }, match, [...commands.values()])
        return replies
      })
      retry.delete(match)
      for (const [i, r] of results.entries()) reply(entries[i], r.ack, r.error)
      // Only disposable clock frames may be skipped. Acks and the terminal
      // state are never coalesced. No private projection survives this fanout.
      const projection = {}
      const finished = !db.one('SELECT 1 FROM match_clocks WHERE match=?', match)
      for (const ws of watching.get(match) ?? []) {
        if (ws.readyState !== 1 || (finished && ws.push)) continue
        if (!finished && ws.bufferedAmount > 32768) {
          if (ws.bufferedAmount > 262144 || !principal(db, ws.key)) {
            logger?.warn('ws', 'realtime_backpressure_drop', {
              scope: 'ops',
              matchId: match,
              gameId: ws.game || undefined,
              userId: ws.user,
              meta: { bufferedAmount: ws.bufferedAmount },
            })
            ws.terminate()
          }
          continue
        }
        snapshot(ws, projection)
      }
      notify.flush()
    } catch (e) {
      for (const item of entries) reply(item, null, e)
      if (
        !['RULE_BUSY', 'ENDED', 'ROOM_EXPIRED'].includes(e.code) &&
        db.one('SELECT 1 FROM match_clocks WHERE match=?', match)
      ) {
        if (!retry.has(match)) {
          const info = db.one('SELECT game,version FROM matches WHERE id=?', match)
          if (logger) {
            logger.warn('rule', 'clock_paused', {
              scope: 'game',
              gameId: info?.game,
              version: info?.version,
              matchId: match,
              op: 'frame',
              code: e.code ?? 'RULE_UNAVAILABLE',
              msg: '实时时钟因规则异常暂停重试',
            })
          } else console.warn('clock paused', e.code ?? 'RULE_UNAVAILABLE')
        }
        retry.set(match, Date.now() + 1000)
      }
    }
  }
  // Never build a backlog of expired ticks. A slow match can occupy one slot
  // and can have at most one turn waiting. Simulate from the actual start time.
  const due = new Set()
  function pump() {
    while (!closed && busy.size < 3 && due.size) {
      const match = due.values().next().value
      due.delete(match)
      if (busy.has(match) || retry.get(match) > Date.now()) continue
      busy.set(
        match,
        advance(match, Date.now()).finally(() => {
          busy.delete(match)
          pump()
        }),
      )
    }
  }
  const tick = () => {
    const now = Date.now()
    const active = new Set(db.all(activeClocks, now - IDLE_MS).map((r) => r.match))
    for (const [id, items] of queued)
      if (!active.has(id)) {
        queued.delete(id)
        for (const item of items) reply(item, null, new Problem(409, 'ENDED', '对局已经结束'))
      }
    for (const id of retry.keys()) if (!active.has(id)) retry.delete(id)
    for (const id of due) if (!active.has(id)) due.delete(id)
    for (const id of active) if (!busy.has(id)) due.add(id)
    pump()
  }
  let closed = false
  const timer = setInterval(tick, 50).unref()
  return {
    connect,
    sync,
    release(match) {
      due.delete(match)
      watching.delete(match)
      retry.delete(match)
      for (const item of queued.get(match) ?? [])
        reply(item, null, new Problem(410, 'ROOM_EXPIRED', '房间已自动释放'))
      queued.delete(match)
      transact.release(match)
    },
    async close() {
      closed = true
      clearInterval(timer)
      await Promise.allSettled(busy.values())
      transact.close()
    },
  }
}
