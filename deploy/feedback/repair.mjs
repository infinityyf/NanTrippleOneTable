import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { randomUUID, timingSafeEqual } from 'node:crypto'
import { feishu, repairLink, repairPath } from './feishu.mjs'
import { pages, fingerprint } from './repair-page.mjs'

const hour = 3600000
const status = { queued: '修复中', running: '修复中', done: '修复完成', failed: '修复失败' }
function equal(a, b) {
  return (
    typeof a === 'string' &&
    typeof b === 'string' &&
    Buffer.byteLength(a) === Buffer.byteLength(b) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
  )
}
// Only the owner confirmation can insert a job. The cloud status is a projection,
// never a source of work. A lost worker response must not replay an edit.
export function jobs(path, bot, now = Date.now) {
  const db = new DatabaseSync(path)
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
  CREATE TABLE IF NOT EXISTS jobs(
    key TEXT PRIMARY KEY,record TEXT NOT NULL, snapshot TEXT NOT NULL,
    attempt TEXT NOT NULL UNIQUE,state TEXT NOT NULL,until INTEGER NOT NULL,
    dirty INTEGER NOT NULL DEFAULT 1, due INTEGER NOT NULL DEFAULT 0) STRICT;`)
  const one = (sql, ...args) => db.prepare(sql).get(...args)
  const run = (sql, ...args) => db.prepare(sql).run(...args).changes
  const get = (key) => one('SELECT * FROM jobs WHERE key=?', key)
  let syncing = false,
    taking = false
  function enqueue(key, record, snapshot, last) {
    return (
      run(
        `INSERT INTO jobs(key,record,snapshot,attempt,state,until) VALUES(?,?,?,?,'queued',?)
      ON CONFLICT(key) DO UPDATE SET snapshot=excluded.snapshot,attempt=excluded.attempt,state='queued',
      until=excluded.until,dirty=1,due=0 WHERE jobs.attempt=? AND jobs.state='failed' AND jobs.dirty=0 AND jobs.record=excluded.record`,
        key,
        record,
        snapshot,
        randomUUID(),
        now() + 24 * hour,
        last ?? null,
      ) === 1
    )
  }
  function finish(attempt, ok) {
    if (typeof ok !== 'boolean' || typeof attempt !== 'string') return false
    const state = ok ? 'done' : 'failed'
    return (
      run(
        "UPDATE jobs SET state=?,dirty=1,due=0 WHERE attempt=? AND state='running' AND until>?",
        state,
        attempt,
        now(),
      ) === 1 || !!one('SELECT 1 FROM jobs WHERE attempt=? AND state=?', attempt, state)
    )
  }
  async function sync() {
    if (syncing) return
    syncing = true
    try {
      run(
        "UPDATE jobs SET state='failed',dirty=1,due=0 WHERE state IN ('running','queued') AND until<=?",
        now(),
      )
      const job = one('SELECT * FROM jobs WHERE dirty=1 AND due<=? ORDER BY due,rowid LIMIT 1', now())
      if (!job) return
      run('UPDATE jobs SET due=? WHERE attempt=?', now() + 30000, job.attempt)
      const row = await bot.report(job.key)
      if (row.record !== job.record) throw Error('record')
      await bot.update(job.record, { 状态: status[job.state] })
      run('UPDATE jobs SET dirty=0 WHERE attempt=? AND state=?', job.attempt, job.state)
    } finally {
      syncing = false
    }
  }
  async function take() {
    if (taking || one("SELECT 1 FROM jobs WHERE state='running'")) return null
    const job = one(
      "SELECT * FROM jobs WHERE state='queued' AND dirty=0 AND until>? ORDER BY until LIMIT 1",
      now(),
    )
    if (!job) return null
    taking = true
    try {
      await bot.owner()
      const row = await bot.report(job.key)
      if (row.record !== job.record || fingerprint(row) !== job.snapshot || row.status !== '修复中') {
        run("UPDATE jobs SET state='failed',dirty=1,due=0 WHERE attempt=? AND state='queued'", job.attempt)
        return null
      }
      const images = await bot.screenshots(row.attachments)
      if (
        !run(
          "UPDATE jobs SET state='running',until=? WHERE attempt=? AND state='queued' AND until>?",
          now() + 3 * hour,
          job.attempt,
          now(),
        )
      )
        return null
      return { attempt: job.attempt, info: row.info, images }
    } finally {
      taking = false
    }
  }
  return { get, enqueue, sync, take, finish, close: () => db.close() }
}
async function body(req) {
  if (!/^\d{1,4}$/.test(req.headers['content-length'] ?? '') || Number(req.headers['content-length']) > 2048)
    throw Error('length')
  const parts = []
  for await (const part of req) parts.push(part)
  return Buffer.concat(parts).toString()
}
export function repairServer(env, bot, queue, now = Date.now) {
  const origin = env.NAN_REPAIR_ORIGIN,
    host = new URL(origin).host,
    token = env.NAN_REPAIR_WORKER_TOKEN
  if (
    !token ||
    token.length < 40 ||
    !env.NAN_REPAIR_OWNER ||
    env.NAN_REPAIR_LINK_KEY?.length < 40 ||
    !env.NAN_REPAIR_LINK_KEY
  )
    throw Error('configuration')
  const page = pages({ bot, queue, now })
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const reject = (code = 403) => {
      res.writeHead(code, { 'Content-Type': 'text/plain;charset=utf-8' })
      res.end(
        code === 503 ? '暂时无法连接反馈助手，请稍后从飞书重新打开。' : '链接或验证无效，请从飞书重新打开。',
      )
    }
    try {
      if (req.headers.host !== host) return reject()
      const path = req.url
      if (path === repairPath + 'worker') {
        if (
          req.method !== 'POST' ||
          !equal(req.headers.authorization, 'Bearer ' + token) ||
          req.headers['content-type'] !== 'application/json'
        )
          return reject()
        const msg = JSON.parse(await body(req))
        if (!['take', 'finish'].includes(msg.op)) return reject()
        const answer =
          msg.op === 'take' ? await queue.take() : { accepted: queue.finish(msg.attempt, msg.ok) }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(answer))
        return
      }
      const key = path.slice(repairPath.length).split('.')[0]
      if (
        !/^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.test(key) ||
        !equal(origin + path, repairLink(env, key)?.link)
      )
        return reject(404)
      let data
      if (req.method === 'POST') {
        if (
          req.headers.origin !== origin ||
          req.headers['content-type'] !== 'application/x-www-form-urlencoded'
        )
          return reject()
        data = new URLSearchParams(await body(req))
      } else if (req.method !== 'GET') return reject(405)
      await page({ key, res, cookie: req.headers.cookie || '', data, path })
    } catch {
      if (!res.headersSent) reject(503)
      else res.destroy()
    }
  })
  server.requestTimeout = 15000
  server.headersTimeout = 10000
  return server
}
if (import.meta.main) {
  const env = process.env
  const bot = feishu()
  if (!env.NAN_REPAIR_DB || !env.NAN_REPAIR_ORIGIN) throw Error('configuration')
  if (!(await bot.prepare()).links) throw Error('schema')
  await bot.owner()
  const queue = jobs(env.NAN_REPAIR_DB, bot)
  const server = repairServer(env, bot, queue)
  setInterval(() => queue.sync().catch(() => console.error('feedback status sync pending')), 2000)
  server.listen(4387, '127.0.0.1')
}
