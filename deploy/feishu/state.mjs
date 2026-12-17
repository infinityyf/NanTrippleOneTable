import { DatabaseSync } from 'node:sqlite'
import { check } from './github.mjs'
import { isUser, isChat } from './chat.mjs'

// Local, service-only database. A lost response must not be converted into a second deployment.
export class State {
  constructor(path, { app, group, owner }) {
    check(/^cli_[A-Za-z0-9]+$/.test(app) && isChat(group) && isUser(owner))
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS identity (id INTEGER PRIMARY KEY, scope TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS allowed (id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS cards (message TEXT PRIMARY KEY, chat TEXT NOT NULL, expires INTEGER, payload TEXT);
      CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, time INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS audit (time INTEGER, operator TEXT, operation TEXT, subject TEXT);
      CREATE TABLE IF NOT EXISTS flags (name TEXT PRIMARY KEY, value TEXT NOT NULL);
    `)
    const scope = JSON.stringify([app, group, owner])
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if (this.run('INSERT OR IGNORE INTO identity VALUES (1,?)', scope).changes) this.allow(owner, true)
      check(this.get('SELECT scope FROM identity WHERE id=1').scope === scope, 'identity')
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  run(sql, ...args) {
    return this.db.prepare(sql).run(...args)
  }
  get(sql, ...args) {
    return this.db.prepare(sql).get(...args)
  }
  flag(name) {
    return this.get('SELECT value FROM flags WHERE name=?', name)?.value
  }
  set(name, value) {
    this.run('INSERT OR REPLACE INTO flags VALUES (?,?)', name, value)
  }
  allow(id, yes) {
    check(isUser(id))
    this.run(yes ? 'INSERT OR IGNORE INTO allowed VALUES (?)' : 'DELETE FROM allowed WHERE id=?', id)
  }
  allowed(id) {
    return Boolean(this.get('SELECT 1 FROM allowed WHERE id=?', id))
  }
  record(who, what, subject) {
    this.run('INSERT INTO audit VALUES (?,?,?,?)', Date.now(), who, what, String(subject))
  }
  remember({ message, chat }, payload, ttl) {
    this.run('INSERT INTO cards VALUES (?,?,?,?)', message, chat, Date.now() + ttl, JSON.stringify(payload))
  }
  accept(event) {
    // The v2 callback header can carry a microsecond Unix timestamp.
    const stamp = String(event.create_time)
    if (!/^\d{13}(?:\d{3})?$/.test(stamp)) return
    const created = Number(stamp.slice(0, 13))
    const now = Date.now(),
      context = event.context,
      key = event.action?.value?.key
    if (
      !context ||
      typeof key !== 'string' ||
      typeof event.event_id !== 'string' ||
      !event.event_id ||
      Math.abs(now - created) > 120000 ||
      typeof context.open_message_id !== 'string' ||
      !isChat(context.open_chat_id)
    )
      return
    const row = this.get(
      'SELECT payload FROM cards WHERE message=? AND chat=? AND expires>?',
      context.open_message_id,
      context.open_chat_id,
      now,
    )
    if (!row) return
    const data = JSON.parse(row.payload)
    if (!Object.hasOwn(data.choices, key)) return
    if (!this.run('INSERT OR IGNORE INTO events VALUES (?,?)', event.event_id, now).changes) return
    return { ...data, choice: data.choices[key] }
  }
  clean() {
    this.run('DELETE FROM events WHERE time<?', Date.now() - 3600000)
    this.run('DELETE FROM cards WHERE expires<=?', Date.now())
    this.run('DELETE FROM audit WHERE time<?', Date.now() - 90 * 86400000)
  }
  lock(pin) {
    return this.run("INSERT OR IGNORE INTO flags VALUES ('active',?)", pin).changes === 1
  }
  release(pin) {
    this.run("DELETE FROM flags WHERE name='active' AND value=?", pin)
  }
}
