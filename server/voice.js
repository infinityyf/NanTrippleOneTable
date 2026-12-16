import { randomInt } from 'node:crypto'
import { WebSocketServer } from 'ws'
import { z } from 'zod'
import { IDLE_MS } from './rooms.js'
import { ensure } from './security.js'

// Rows and columns follow the trusted roster, never caller-provided user IDs.
// Invalid/missing policy must NOT roll back an elimination or keep the old grant.
const matrix = z.strictObject({
  channel: z.string().regex(/^[a-z0-9_-]{1,32}$/),
  rows: z.array(z.array(z.int().min(0).max(100)).max(12).nullable()).max(12),
})
export function routing(seats, voice, strict = false) {
  const parsed = matrix.safeParse(voice)
  const valid =
    parsed.success &&
    parsed.data.rows.length === seats.length &&
    parsed.data.rows.every((row, i) => !row || (row.length === seats.length && !row[i]))
  if (strict) ensure(valid, 'BAD_VOICE', '请提供按席位排序的完整语音策略')
  if (!valid) return '{}'
  const { channel, rows } = parsed.data
  const routes = {}
  rows.forEach((row, i) => {
    if (row) routes[seats[i]] = Object.fromEntries(row.map((gain, j) => [seats[j], gain]))
  })
  return JSON.stringify({ channel, routes })
}

function bucket(rate, capacity) {
  let balance = capacity,
    last = performance.now()
  return (cost) => {
    const now = performance.now()
    balance = Math.min(capacity, balance + ((now - last) * rate) / 1000)
    last = now
    if (balance < cost) return false
    balance -= cost
    return true
  }
}

// Prepay in 256 KiB blocks. A restart can waste credit, never replenish it.
// Only site aggregates survive. Use a single guarded UPDATE, no write per packet.
export function allowance(db, daily, monthly) {
  const mib = 1024 * 1024
  const reserve = db.db.prepare(`
    UPDATE voice_budget SET day=?,today=iif(day=?,today,0)+?,month=?,monthly=iif(month=?,monthly,0)+?
    WHERE singleton=1 AND day<=? AND month<=?
      AND iif(day=?,today,0)+?<=? AND iif(month=?,monthly,0)+?<=?`)
  let day,
    credit = 0,
    locked = false
  return (bytes, now = Date.now()) => {
    const date = new Date(now + 8 * 3600000).toISOString().slice(0, 10)
    if (day !== date) {
      day = date
      credit = 0
      locked = false
    }
    if (locked) return false
    if (credit < bytes) {
      const amount = mib / 4,
        month = day.slice(0, 7)
      try {
        if (
          !reserve.run(
            day,
            day,
            amount,
            month,
            month,
            amount,
            day,
            month,
            day,
            amount,
            daily * mib,
            month,
            amount,
            monthly * mib,
          ).changes
        )
          locked = true
      } catch {
        locked = true
      }
      if (locked) return false
      credit += amount
    }
    credit -= bytes
    return true
  }
}

// Two small, indexed reads per incoming packet validates publisher AND receivers.
// The site and its single SQLite writer serialize the commit and this synchronous fanout.
export function voiceRelay(db, { kbps, talkers = 3, rooms = 4, daily = 100, monthly = 1024 }, limit, logger) {
  const spend = allowance(db, daily, monthly)
  const enabled =
    [daily, monthly].every((n) => Number.isSafeInteger(n) && n >= 1 && n <= 1048576) &&
    Number.isInteger(kbps) &&
    kbps >= 128 &&
    kbps <= 100000 &&
    Number.isInteger(talkers) &&
    talkers >= 1 &&
    talkers <= 12 &&
    Number.isInteger(rooms) &&
    rooms > 0 &&
    rooms <= 12
  const budget = bucket(kbps * 125, kbps * 25)
  const groups = new Map()
  const server = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 256 })
  const current = db.db.prepare(`
    SELECT v.policy,m.reason,m.window,f.match AS clock FROM room_voice v
    JOIN rooms r ON r.id=v.room JOIN matches m ON m.id=v.match
    JOIN engines e ON e.game=m.game AND e.version=m.version
    JOIN game_ops o ON o.game=m.game LEFT JOIN match_clocks f ON f.match=v.match
    WHERE v.match=? AND r.closed IS NULL AND r.last_activity>? AND m.termination IS NULL
      AND r.game=m.game AND r.version=m.version AND e.paused=0
      AND (o.mode='online' OR (o.mode='draining' AND o.deadline>? AND m.ended IS NULL))`)
  const roster = db.db.prepare(`
    SELECT p.seat,p.uid,p.controller,p.session FROM participants p
    JOIN sessions s ON s.uid=p.uid AND s.digest=p.session
    JOIN members b ON b.uid=p.uid AND b.room=(SELECT room FROM room_voice WHERE match=?) AND b.seat=p.seat
    WHERE p.match=? AND s.expires>?`)
  const control = (ws, data) => {
    if (ws.readyState !== 1) return
    if (ws.bufferedAmount > 4096) return ws.terminate()
    ws.send(JSON.stringify(data))
  }
  function stop(ws, to) {
    const id = to.active.get(ws)
    if (id !== undefined) {
      to.active.delete(ws)
      control(to, { type: 'cut', id })
    }
  }
  function remove(ws, code = 4003) {
    const group = groups.get(ws.match)
    if (group?.delete(ws)) {
      for (const to of group) stop(ws, to)
      if (!group.size) groups.delete(ws.match)
    }
    ws.grant = 0
    if (ws.readyState === 1) ws.close(code)
  }
  function read(match, group, now) {
    const state = current.get(match, now - IDLE_MS, now)
    if (!state) return
    if (group.window !== state.window) {
      group.window = state.window
      group.changed = now
    }
    if (state.clock && now - group.changed > 1000) return
    if (group.raw !== state.policy) {
      group.policy = JSON.parse(state.policy)
      group.raw = state.policy
    }
    return { ...group.policy, ended: !!state.reason, members: roster.all(match, match, now) }
  }
  function sync(match, group = groups.get(match), now = Date.now()) {
    if (!group) return
    let state
    try {
      state = read(match, group, now)
    } catch {
      /* database unavailable: fail closed */
    }
    for (const ws of group) {
      if (
        ws.readyState !== 1 ||
        !state?.members.some(
          (p) =>
            p.uid === ws.user && p.session === ws.key && p.controller === ws.controller && p.seat === ws.seat,
        )
      ) {
        remove(ws)
        continue
      }
      const row = state.ended ? 'all' : state.routes?.[ws.seat]
      const channel = state.ended ? '$return' : state.channel
      const rotate = ws.channel !== channel || !!row !== !!ws.grant || ws.grant === undefined
      ws.row = row
      if (rotate) {
        ws.grant = row ? randomInt(1, 2 ** 32) : 0
        ws.channel = channel
        ws.until = 0
        control(ws, { type: 'grant', grant: ws.grant, at: now })
      }
      for (const to of group) {
        if (rotate || (row !== 'all' && !row?.[to.seat])) stop(ws, to)
      }
    }
    return state
  }
  let lastBudgetLog = 0
  function charge(bytes) {
    if (spend(bytes)) return true
    const now = Date.now()
    if (now - lastBudgetLog > 60000) {
      lastBudgetLog = now
      logger?.warn('voice', 'voice_budget_exhausted', {
        scope: 'ops',
        code: 'VOICE_BUDGET',
        status: 4010,
        msg: '语音流量配额耗尽，断开语音连接',
        meta: { activeClients: server.clients.size },
      })
    }
    for (const client of server.clients) remove(client, 4010)
    return false
  }
  function forward(ws, bytes) {
    const group = groups.get(ws.match)
    if (!group?.has(ws)) return
    const now = Date.now()
    if (bytes.length < 9 || bytes.length > 208 || !ws.frames(1) || !ws.bytes(bytes.length))
      return remove(ws, 4008)
    if (!charge(bytes.length + 160)) return
    if (!ws.grant || bytes.readUInt32BE(0) !== ws.grant) return
    const age = (now - bytes.readUInt32BE(4)) | 0
    if (
      age > 210 ||
      age < -120 ||
      !sync(ws.match, group, now) ||
      !ws.grant ||
      bytes.readUInt32BE(0) !== ws.grant
    )
      return
    const targets = []
    let busy = 0
    for (const to of group) {
      if (to === ws) continue
      if (to.until > now) busy++
      const gain = ws.row === 'all' ? 100 : ws.row?.[to.seat]
      if (gain && to.bufferedAmount < 2048) targets.push([to, gain])
    }
    if (!targets.length) return
    // Budget includes a conservative per-copy framing, TLS and IP allowance.
    if ((ws.until <= now && busy >= talkers) || !budget((bytes.length + 96) * targets.length)) {
      if (!(ws.notice > now)) {
        ws.notice = now + 1200
        control(ws, { type: 'busy' })
      }
      return
    }
    if (!charge((bytes.length + 160) * targets.length)) return
    ws.until = now + 180
    for (const [to, gain] of targets) {
      let id = to.active.get(ws)
      if (id === undefined) {
        do {
          id = randomInt(256)
        } while ([...to.active.values()].includes(id))
        to.active.set(ws, id)
      }
      const packet = Buffer.allocUnsafe(bytes.length - 2)
      packet[0] = id
      packet[1] = gain
      bytes.copy(packet, 2, 4)
      to.send(packet)
    }
  }
  function connect(ws, user, key, match) {
    Object.assign(ws, {
      user,
      key,
      match,
      active: new Map(),
      until: 0,
      frames: bucket(55, 32),
      bytes: bucket(5500, 3200),
    })
    const timer = setTimeout(() => remove(ws), 4000).unref()
    ws.on('error', () => ws.terminate())
    ws.on('close', () => {
      clearTimeout(timer)
      remove(ws)
    })
    ws.on('pong', () => {
      ws.alive = true
    })
    ws.alive = true
    if (!charge(8192)) return
    ws.on('message', (payload, binary) => {
      try {
        if (ws.readyState !== 1) return
        if (binary) return ws.seat ? forward(ws, payload) : remove(ws)
        if (ws.seat) return remove(ws)
        const { controller } = z.strictObject({ controller: z.uuid() }).parse(JSON.parse(payload))
        const group = groups.get(match) ?? new Set()
        const person = read(match, group, Date.now())?.members.find(
          (p) => p.uid === user && p.session === key && p.controller === controller,
        )
        if (!person) return remove(ws)
        if (!group.size && groups.size >= rooms) {
          logger?.warn('voice', 'voice_room_limit', {
            scope: 'ops',
            matchId: match,
            userId: user,
            code: 'VOICE_ROOM_LIMIT',
            status: 4008,
            meta: { rooms },
          })
          return remove(ws, 4008)
        }
        clearTimeout(timer)
        ws.controller = controller
        ws.seat = person.seat
        for (const old of group) if (old.seat === ws.seat) remove(old, 4009)
        groups.set(match, group)
        group.add(ws)
        sync(match)
      } catch {
        remove(ws)
      }
    })
  }
  const check = setInterval(() => {
    const now = Date.now()
    for (const [match, group] of groups) {
      sync(match, group, now)
      for (const ws of group) {
        for (const from of ws.active.keys()) if (from.until <= now) stop(from, ws)
      }
    }
  }, 200).unref()
  const ping = setInterval(() => {
    for (const ws of server.clients) {
      if (!ws.alive || ws.readyState !== 1) ws.terminate()
      else if (charge(1024)) {
        ws.alive = false
        ws.ping()
        control(ws, { type: 'time', at: Date.now() })
      }
    }
  }, 5000).unref()
  return {
    enabled,
    sync,
    upgrade(req, socket, head, user, key, match) {
      try {
        limit('voice:' + user, 24)
      } catch {
        return socket.destroy()
      }
      if (!enabled || server.clients.size >= rooms * 12 + 12) return socket.destroy()
      server.handleUpgrade(req, socket, head, (ws) => connect(ws, user, key, match))
    },
    close() {
      clearInterval(check)
      clearInterval(ping)
      groups.clear()
      for (const ws of server.clients) ws.terminate()
      server.close()
    },
  }
}
