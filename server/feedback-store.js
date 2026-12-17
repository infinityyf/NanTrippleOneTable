// Private outbox, never opened on the game event loop. The archiver only needs this file.
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'

const MiB = 1024 ** 2
const day = 86400000
const hongKong = (now) => new Date(now + 8 * 3600000).toISOString().slice(0, 10)
export const numberOf = (id) => 'FB-' + id.slice(0, 8).toUpperCase() + id.slice(9, 13).toUpperCase()

export function openFeedback(
  path,
  {
    daily = Number(process.env.NAN_FEEDBACK_DAY_MIB ?? 50),
    monthly = Number(process.env.NAN_FEEDBACK_MONTH_MIB ?? 1024),
    capacity = 100 * MiB,
    maxQueue = 1000,
  } = {},
) {
  const db = new DatabaseSync(path)
  if (
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name NOT IN ('reports','traffic','pictures') LIMIT 1",
      )
      .get()
  ) {
    db.close()
    throw Error('expected a dedicated feedback database')
  }
  db.exec(`PRAGMA busy_timeout=1500; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
    PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS reports(
      id TEXT PRIMARY KEY, actor TEXT NOT NULL, command TEXT NOT NULL, fingerprint TEXT NOT NULL,
      created INTEGER NOT NULL, payload TEXT NOT NULL, bytes INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, due INTEGER NOT NULL, lease TEXT, error TEXT,
      destination TEXT, record TEXT, sent INTEGER, UNIQUE(actor,command)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS reports_actor ON reports(actor,created);
    CREATE INDEX IF NOT EXISTS reports_due ON reports(due) WHERE sent IS NULL;
    CREATE TABLE IF NOT EXISTS pictures(
      report TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
      slot INTEGER NOT NULL, jpeg BLOB NOT NULL, token TEXT, PRIMARY KEY(report,slot)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS traffic(
      direction TEXT PRIMARY KEY, day TEXT NOT NULL, today INTEGER NOT NULL, monthly INTEGER NOT NULL
    ) STRICT;`)
  const one = (sql, ...args) => db.prepare(sql).get(...args)
  const run = (sql, ...args) => db.prepare(sql).run(...args)
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const value = fn()
      db.exec('COMMIT')
      return value
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  // Split the allowance equally. A flood of rejected uploads cannot starve the sender.
  // Charge BEFORE I/O, including failed attempts. Restarting never resets these counters.
  function reserve(direction, bytes, now = Date.now(), actor) {
    return transaction(() => {
      const date = hongKong(now)
      const usage = one('SELECT * FROM traffic WHERE direction=?', direction)
      const today = (usage?.day === date ? usage.today : 0) + bytes
      const month = (usage?.day.slice(0, 7) === date.slice(0, 7) ? usage.monthly : 0) + bytes
      if (!(today <= (daily * MiB) / 2 && month <= (monthly * MiB) / 2)) return false
      if (actor && direction === 'in') {
        const old = one('SELECT today FROM traffic WHERE direction=? AND day=?', actor, date)
        const amount = (old?.today || 0) + bytes
        if (amount > 3 * MiB) return false
        run('INSERT OR REPLACE INTO traffic VALUES(?,?,?,0)', actor, date, amount)
      }
      run('INSERT OR REPLACE INTO traffic VALUES(?,?,?,?)', direction, date, today, month)
      return true
    })
  }
  function save({ actor, command, fingerprint, payload, pictures }, now = Date.now()) {
    return transaction(() => {
      const old = one('SELECT id,fingerprint FROM reports WHERE actor=? AND command=?', actor, command)
      if (old) return old.fingerprint === fingerprint ? { number: numberOf(old.id) } : { error: 'ID_REUSED' }
      const recent = one(
        'SELECT count(*) n,max(created) last FROM reports WHERE actor=? AND created>?',
        actor,
        now - day,
      )
      if (recent.n >= 5 || (recent.n && now - recent.last < 60000)) return { error: 'RATE_LIMIT' }
      const queued = one('SELECT count(*) n,coalesce(sum(bytes),0) total FROM reports WHERE sent IS NULL')
      if (queued.n >= maxQueue) return { error: 'QUEUE_FULL' }
      const bytes = pictures.reduce((n, p) => n + p.length, 0)
      if (bytes && queued.total + bytes > capacity) return { error: 'IMAGES_BUSY' }
      const id = randomUUID()
      run(
        'INSERT INTO reports(id,actor,command,fingerprint,created,payload,bytes,due) VALUES(?,?,?,?,?,?,?,?)',
        id,
        actor,
        command,
        fingerprint,
        now,
        JSON.stringify(payload),
        bytes,
        now,
      )
      pictures.forEach((photo, i) =>
        run('INSERT INTO pictures(report,slot,jpeg) VALUES(?,?,?)', id, i, photo),
      )
      return { number: numberOf(id) }
    })
  }
  function next(now = Date.now()) {
    if (!one('SELECT 1 FROM reports WHERE sent IS NULL AND due<=? LIMIT 1', now)) return
    return transaction(() => {
      const row = one('SELECT * FROM reports WHERE sent IS NULL AND due<=? ORDER BY due LIMIT 1', now)
      if (!row) return
      const lease = randomUUID()
      run('UPDATE reports SET lease=?,due=? WHERE id=?', lease, now + 300000, row.id)
      const pictures = db.prepare('SELECT * FROM pictures WHERE report=? ORDER BY slot').all(row.id)
      function update(change, ...args) {
        if (!run('UPDATE reports SET ' + change + ' WHERE id=? AND lease=?', ...args, row.id, lease).changes)
          throw Error('lease')
      }
      return {
        ...row,
        payload: JSON.parse(row.payload),
        pictures,
        bind: (destination) => update('destination=?', destination),
        uploaded(slot, token) {
          transaction(() => {
            update('error=NULL')
            run('UPDATE pictures SET token=? WHERE report=? AND slot=?', token, row.id, slot)
          })
        },
        archived(record) {
          transaction(() => {
            update('record=?,bytes=0,attempts=0,error=NULL', record)
            run('DELETE FROM pictures WHERE report=?', row.id)
          })
        },
        done: (time) => update('sent=?,lease=NULL,error=NULL', time),
        retry: (due, error) => update('due=?,error=?,attempts=attempts+1,lease=NULL', due, error),
      }
    })
  }
  return {
    save,
    next,
    reserve,
    close: () => db.close(),
    cleanup: (now = Date.now()) => {
      run("DELETE FROM traffic WHERE direction NOT IN ('in','out') AND day<?", hongKong(now))
      run('DELETE FROM reports WHERE sent<?', now - 30 * day)
    },
    stats: () =>
      one(`SELECT count(*) total,count(*) FILTER(WHERE sent IS NULL) pending,
      count(*) FILTER(WHERE sent IS NULL AND error IS NOT NULL) failed,coalesce(sum(bytes),0) bytes FROM reports`),
  }
}
