// Repeatable single-host workload. Never open an existing site database.
import assert from 'node:assert/strict'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { platform } from '../server/app.js'
import { openStore } from '../server/db.js'
import { activeClocks } from '../server/realtime.js'
import { duePresence, dueRooms, IDLE_MS, sweep } from '../server/rooms.js'

const tmp = mkdtempDisposableSync(join(tmpdir(), 'nan-load-'))
const path = join(tmp.path, 'load.sqlite')
const db = openStore(path)
const now = Date.now()
const size = 1024
const ms = (t) => +t.toFixed(3)
const changes = () => db.one('SELECT total_changes() n').n
const explain = (sql) => db.all('EXPLAIN QUERY PLAN ' + sql).map((r) => r.detail)
try {
  db.transaction(() => {
    db.run("INSERT INTO releases VALUES('load','1.0.0','{}','fixture',1,1)")
    for (let i = 0; i < 2 * size; i++) {
      const id = String(i + 100000)
      const last = i < size ? now - IDLE_MS : now - 60000
      db.run('INSERT INTO users VALUES(?,?,?,?,0,?)', id, id, 'test', id, last)
      db.run("INSERT INTO rooms(id,code,host,game,version,created,updated,last_activity) VALUES(?,?,?,'load','1.0.0',?,?,?)", id, id, id, last, last, last)
      db.run('INSERT INTO members(uid,room,seat,joined,seen) VALUES(?,?,1,?,0)', id, id, last)
      db.run('INSERT INTO chat(room,uid,text,created) VALUES(?,?,?,?)', id, id, 'message', last)
      // Leave a pending invite even on due rooms to exercise cascading cleanup, not TTL pruning.
      db.run('INSERT INTO invites VALUES(?,NULL,?,?,NULL,?,1)', id, id, id, now + 60000)
      if (i % 2) {
        db.run("INSERT INTO matches(id,room,game,version,state,created) VALUES(?,?,'load','1.0.0','{}',?)", id, id, last)
        db.run("INSERT INTO participants(match,uid,seat,controller,session) VALUES(?,?,1,'ctl','session')", id, id)
        db.run('INSERT INTO room_bots VALUES(?,2)', id)
        db.run("INSERT INTO match_bots(match,seat,due,ticket) VALUES(?,2,?,'test')", id, last)
      }
    }
  })
  const plans = { idle: explain(dueRooms), presence: explain(duePresence), clocks: explain(activeClocks) }
  console.log(plans)
  assert.match(plans.idle[0], /SEARCH rooms USING INDEX idle_rooms/)
  assert.match(plans.presence[0], /SEARCH rooms USING INDEX presence_checks/)
  assert.match(plans.clocks[0], /SCAN f\b/)
  const notify = {
    room(id) { db.all('SELECT uid FROM members WHERE room=?', id) },
    release() {},
    user() {},
  }
  const run = (when) => db.transaction(() => sweep({ db, now: when, online: () => true, notify }))
  const stable = () => {
    const start = performance.now()
    const n = changes()
    for (let i = 0; i < 100; i++) assert.equal(run(now - 1), false)
    assert.equal(changes(), n)
    return ms((performance.now() - start) / 100)
  }
  const before = stable()
  const times = []
  const start = performance.now()
  let more
  do {
    const t = performance.now()
    more = run(now)
    times.push(performance.now() - t)
    if (more) await setImmediate()
  } while (more)
  const elapsed = performance.now() - start
  times.sort((a,b) => a - b)
  const after = stable()
  assert.equal(db.one('SELECT count(*) n FROM rooms WHERE closed IS NOT NULL').n, size)
  assert.equal(db.one('SELECT count(*) n FROM members').n, size)
  assert.equal(db.one('SELECT count(*) n FROM matches WHERE ended IS NULL').n, size / 2)
  assert.equal(db.one('SELECT count(*) n FROM match_bots WHERE due IS NOT NULL').n, size / 2)
  assert.equal(db.one('SELECT count(*) n FROM invites').n, size)
  assert.equal(db.one('SELECT count(*) n FROM chat').n, size)
  assert.deepEqual(db.all('PRAGMA foreign_key_check'), [])
  assert.equal(db.one('PRAGMA integrity_check').integrity_check, 'ok')
  console.log({ expired: size, retained: size, passes: times.length, totalMs: ms(elapsed),
    p95Ms: ms(times[Math.ceil(times.length * 0.95) - 1]), maxMs: ms(times.at(-1)),
    stableBeforeMs: before, stableAfterMs: after, stableWrites: 0 })
  // Simulate downtime, then exercise the actual startup continuations without a manual sweep.
  db.run('UPDATE rooms SET last_activity=? WHERE closed IS NULL', now - IDLE_MS)
  const restart = performance.now()
  const app = platform({ path })
  try {
    let turns = 0
    while (db.one('SELECT 1 FROM members LIMIT 1')) {
      assert.ok(++turns < 1000, 'background batches did not drain')
      await setImmediate()
    }
    assert.ok(turns > 1)
    assert.equal(db.one('SELECT count(*) n FROM room_expirations').n, size * 2)
    assert.equal(db.one('SELECT count(*) n FROM match_bots WHERE due IS NOT NULL').n, 0)
    console.log({ startupMs: ms(performance.now() - restart), turns })
  } finally {
    await app.close()
  }
} finally {
  db.db.close()
  tmp.remove()
}
