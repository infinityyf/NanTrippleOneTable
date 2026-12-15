// Local, synthetic four-seat benchmark. No installed games or persistent DB.
// Count selected ASCII payload columns, not physical SQLite or network I/O.
import { openStore } from '../server/db.js'
import { install } from '../server/catalog.js'
import assert from 'node:assert/strict'
import { createRuntime } from '../server/runtime.js'
import { applyFrame, matchCall } from '../server/matches.js'
const pkg = {
  manifest: {
    id: 'bench-test',
    version: '1.0.0',
    name: 'bench',
    description: 'bench',
    driver: 'bench-v1',
    genre: '测试',
    sdk: 1,
  },
  files: { 'index.html': 'ok' },
  contract: { min: 1, max: 4, realtime: 1, action: {}, view: {} },
  worker:
    'globalThis.nanFrame=({state,seats})=>{state.tick++;return {state,views:[{},...seats.map(seat=>({seat,x:state.tick,area:"v".repeat(2000)}))],out:{}}}\n//' +
    'x'.repeat(500000),
}
async function measure(size) {
  const db = openStore(':memory:'),
    run = createRuntime(db, { mode: 'local' })
  const start = Date.now(),
    id = 'test-run',
    seats = [1, 2, 3, 4]
  db.transaction(() => install(db, pkg, { seed: true }))
  for (const seat of seats)
    db.run(
      'INSERT INTO users VALUES(?,?,?,?,?,?)',
      'u' + seat,
      'login' + seat,
      'local',
      'name' + seat,
      seat,
      start,
    )
  db.run(
    "INSERT INTO rooms(id,code,host,game,version,created,updated,last_activity) VALUES('r','abc','u1','bench-test','1.0.0',?,?,?)",
    start,
    start,
    start,
  )
  const state = JSON.stringify({
    tick: 0,
    items: Array.from({ length: size }, (_, i) => ({
      id: i,
      x: i * 0.5,
      y: i * 0.25,
      k: 4,
      data: [1, 2, 3],
    })),
  })
  db.run(
    "INSERT INTO matches(id,room,game,version,state,created,views) VALUES(?,'r','bench-test','1.0.0',?,?,?)",
    id,
    state,
    start,
    '[{}, {}, {}, {}, {}]',
  )
  db.run('INSERT INTO match_clocks VALUES(?)', id)
  for (const seat of seats)
    db.run(
      'INSERT INTO participants(match,uid,seat,controller,session) VALUES(?,?,?,?,?)',
      id,
      'u' + seat,
      seat,
      'active',
      'local',
    )
  const one = db.one
  let reads = 0,
    bytes = 0
  db.one = (q, ...args) => {
    const row = one(q, ...args)
    if (row?.worker) reads++
    if (row) bytes += (row.worker?.length ?? 0) + (row.state?.length ?? 0) + (row.views?.length ?? 0)
    return row
  }
  const call = (op, seat, now, args, projection) =>
    matchCall({
      db,
      op: 'matches/' + op,
      b: { matchId: id, controller: 'active', ...args },
      key: 'local',
      room: { id: 'r', host: 'u1' },
      user: 'u' + seat,
      now,
      projection,
    })
  let cpu, at
  try {
    for (let t = 0; t < 330; t++) {
      if (t === 30) {
        bytes = reads = 0
        cpu = process.cpuUsage()
        at = performance.now()
      }
      const now = start + t * 50
      const inputs =
        t % 2
          ? []
          : seats.map((seat) => ({
              ...call('input', seat, now, { action: { x: 1 }, commandId: 'cmd-' + seat + '-' + t }),
              received: now - 5,
            }))
      await run((compute) => applyFrame({ compute, db, now, notify: { room() {} } }, id, inputs))
      const proj = {}
      for (const seat of seats) {
        const view = call('view', seat, now, {}, proj)
        assert.equal(view.hostSeat, 1)
        assert.equal(view.data.seat, seat)
        assert.equal(view.data.x, t + 1)
      }
    }
    const dt = performance.now() - at,
      used = process.cpuUsage(cpu)
    return {
      initialBytes: state.length,
      workerReads: reads,
      selectedBytesPerFrame: Math.round(bytes / 300),
      parentCpuMsPerFrame: +((used.user + used.system) / 300000).toFixed(3),
      elapsedMsPerFrame: +(dt / 300).toFixed(3),
    }
  } finally {
    run.close()
    db.db.close()
  }
}

for (const size of [460, 810]) console.log(await measure(size))
