import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../', import.meta.url))
export function openStore(path = process.env.NAN_DB || resolve(root, 'data/platform.sqlite')) {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(
    'PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;',
  )
  // Cache only compiled SQL on this connection, never bindings/results across calls.
  // Bound uncommon query shapes (including operator tools).
  const statements = new Map()
  function prepare(sql) {
    let statement = statements.get(sql)
    if (!statement) {
      statement = db.prepare(sql)
      if (statements.size >= 192) statements.delete(statements.keys().next().value)
      statements.set(sql, statement)
    }
    return statement
  }
  const store = {
    db,
    resourceRoot: path === ':memory:' ? null : resolve(path) + '.assets',
    one: (sql, ...v) => prepare(sql).get(...v),
    all: (sql, ...v) => prepare(sql).all(...v),
    run: (sql, ...v) => prepare(sql).run(...v),
    transaction(fn) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const out = fn()
        if (out?.then) throw Error('transaction must be synchronous')
        db.exec('COMMIT')
        return out
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
  }
  store.transaction(() => {
    const dir = resolve(root, 'migrations')
    db.exec('CREATE TABLE IF NOT EXISTS migrations(name TEXT PRIMARY KEY, applied INTEGER NOT NULL) STRICT')
    for (const name of readdirSync(dir)
      .filter((n) => /^\d+\.sql$/.test(n))
      .sort()) {
      if (store.one('SELECT name FROM migrations WHERE name=?', name)) continue
      db.exec(readFileSync(resolve(dir, name), 'utf8'))
      store.run('INSERT INTO migrations VALUES(?,?)', name, Date.now())
    }
  })
  return store
}
