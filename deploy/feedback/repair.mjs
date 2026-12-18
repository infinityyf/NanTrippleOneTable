import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { tracker, validThread, validReceipt } from './repair-release.mjs'
import { createServer } from 'node:http'
import { randomUUID, timingSafeEqual } from 'node:crypto'
import { feishu, repairLink, repairPath } from './feishu.mjs'
import { pages, fingerprint } from './repair-page.mjs'
import { describe, failure, clock } from './repair-board.mjs'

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
  // Keep the queue and existing attempt IDs intact on upgrade.
  const additions = {
    game: 'TEXT',
    version: 'TEXT',
    submitted: 'INTEGER',
    started: 'INTEGER',
    ended: 'INTEGER',
    beat: 'INTEGER',
    phase: 'INTEGER DEFAULT 0',
    reason: 'TEXT',
    changed: 'INTEGER DEFAULT 0',
    push: 'INTEGER DEFAULT 0',
    tries: 'INTEGER DEFAULT 1',
    delivery: 'INTEGER NOT NULL DEFAULT 0',
    authorized: 'INTEGER NOT NULL DEFAULT 0',
    thread: 'TEXT',
    pr: 'INTEGER',
    prHead: 'TEXT',
    target: 'TEXT',
    release: 'TEXT',
    merged: 'TEXT',
    finalHead: 'TEXT',
    deployed: 'TEXT',
    published: 'INTEGER',
    nextCheck: 'INTEGER DEFAULT 0',
  }
  const names = db
    .prepare('PRAGMA table_info(jobs)')
    .all()
    .map((c) => c.name)
  db.exec('BEGIN IMMEDIATE')
  try {
    for (const [name, type] of Object.entries(additions))
      if (!names.includes(name)) db.exec('ALTER TABLE jobs ADD COLUMN ' + name + ' ' + type)
    if (!names.includes('started'))
      db.exec(`UPDATE jobs SET started=until-10800000 WHERE state='running'
        OR (state IN ('failed','done') AND due>0 AND until>due AND until-due<=10800000);
        UPDATE jobs SET submitted=until-86400000 WHERE state='queued'`)
    db.exec(`CREATE TABLE IF NOT EXISTS conversations(thread TEXT PRIMARY KEY, key TEXT NOT NULL, attempt TEXT NOT NULL UNIQUE, started INTEGER NOT NULL) STRICT;
      CREATE INDEX IF NOT EXISTS conversation_key ON conversations(key,started);
      CREATE INDEX IF NOT EXISTS check_release ON jobs(release,nextCheck);
      COMMIT`)
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  const one = (sql, ...args) => db.prepare(sql).get(...args)
  const run = (sql, ...args) => db.prepare(sql).run(...args).changes
  const get = (key) => one('SELECT * FROM jobs WHERE key=?', key)
  let syncing = false,
    taking = false
  let seen = null
  function board(filter, page) {
    const counts = { queued: 0, running: 0, failed: 0, done: 0, published: 0 }
    const visible = "CASE WHEN release='published' THEN 'published' ELSE state END"
    for (const r of db.prepare('SELECT ' + visible + ' AS state,count(*) n FROM jobs GROUP BY 1').all())
      counts[r.state] = r.n
    const size = 25
    const total = filter ? counts[filter] : Object.values(counts).reduce((s, v) => s + v, 0)
    const pages = Math.max(1, Math.ceil(total / size))
    page = Math.min(page, pages)
    const rows = db
      .prepare(
        `SELECT key,${visible} AS state,game,version,submitted,started,ended,beat,phase,
      reason,changed,tries,dirty,push,thread,pr,target,release,merged,published,deployed FROM jobs WHERE (?='' OR ${visible}=?)
      ORDER BY CASE state WHEN 'running' THEN 0 WHEN 'queued' THEN 1 ELSE 2 END,
      CASE WHEN state='queued' THEN until END, coalesce(ended,started,submitted,0) DESC,rowid DESC
      LIMIT ? OFFSET ?`,
      )
      .all(filter, filter, size, (page - 1) * size)
    return { counts, rows, seen, time: now(), filter, page, pages }
  }
  function enqueue(key, record, snapshot, last, info = {}, delivery = false) {
    return (
      run(
        `INSERT INTO jobs(key,record,snapshot,attempt,state,until,game,version,submitted,delivery) VALUES(?,?,?,?,'queued',?,?,?,?,?)
      ON CONFLICT(key) DO UPDATE SET snapshot=excluded.snapshot,attempt=excluded.attempt,state='queued',
      delivery=excluded.delivery,authorized=0,thread=NULL,pr=NULL,prHead=NULL,target=NULL,release=NULL,merged=NULL,finalHead=NULL,deployed=NULL,published=NULL,nextCheck=0,
      game=excluded.game,version=excluded.version,submitted=excluded.submitted,started=NULL,ended=NULL,
      beat=NULL,phase=0,reason=NULL,changed=0,push=0,tries=tries+1,
      until=excluded.until,dirty=1,due=0 WHERE jobs.attempt=? AND jobs.state='failed' AND jobs.dirty=0 AND jobs.record=excluded.record`,
        key,
        record,
        snapshot,
        randomUUID(),
        now() + 24 * hour,
        info.game ?? null,
        info.version ?? null,
        now(),
        delivery === true ? 1 : 0,
        last ?? null,
      ) === 1
    )
  }
  const history = (key) =>
    db.prepare('SELECT thread FROM conversations WHERE key=? ORDER BY started DESC LIMIT 20').all(key)
  function bind(attempt, thread) {
    if (!validThread(thread)) return false
    const job = one(
      "SELECT key,thread FROM jobs WHERE attempt=? AND state='running' AND until>?",
      attempt,
      now(),
    )
    if (!job) return false
    if (job.thread) return job.thread === thread
    run(
      'INSERT OR IGNORE INTO conversations(thread,key,attempt,started) VALUES(?,?,?,?)',
      thread,
      job.key,
      attempt,
      now(),
    )
    if (!one('SELECT 1 FROM conversations WHERE attempt=? AND thread=?', attempt, thread)) return false
    run('UPDATE jobs SET thread=?,push=0 WHERE attempt=?', thread, attempt)
    return true
  }
  async function authorize(attempt, thread) {
    if (typeof attempt !== 'string' || !bind(attempt, thread)) return false
    const job = one('SELECT * FROM jobs WHERE attempt=? AND delivery=1', attempt)
    if (!job) return false
    await bot.owner()
    const row = await bot.report(job.key)
    if (row.record !== job.record || row.status !== '修复中' || fingerprint(row) !== job.snapshot)
      return false
    return (
      run(
        "UPDATE jobs SET authorized=1 WHERE attempt=? AND state='running' AND until>?",
        attempt,
        now() + 180000,
      ) === 1
    )
  }
  function pulse(attempt, phase, changed, thread) {
    if (
      typeof attempt !== 'string' ||
      !Number.isInteger(phase) ||
      phase < 0 ||
      phase > 4 ||
      (phase === 4 && !one('SELECT 1 FROM jobs WHERE attempt=? AND delivery=1', attempt)) ||
      typeof changed !== 'boolean'
    )
      return false
    if (thread !== undefined && !bind(attempt, thread)) return false
    const time = now()
    const accepted =
      run(
        `UPDATE jobs SET beat=?,push=CASE WHEN phase<? OR changed<? THEN 0 ELSE push END,
      phase=max(phase,?),changed=max(changed,?) WHERE attempt=? AND state='running' AND until>?`,
        time,
        phase,
        +changed,
        phase,
        +changed,
        attempt,
        time,
      ) === 1
    if (accepted) seen = time
    return accepted
  }
  function finish(attempt, ok, reason, changed, thread, receipt) {
    if (typeof ok !== 'boolean' || typeof attempt !== 'string') return false
    const state = ok ? 'done' : 'failed'
    const job = one('SELECT * FROM jobs WHERE attempt=?', attempt)
    if (!job) return false
    if (job.state !== 'running') return job.state === state
    if (thread !== undefined && !bind(attempt, thread)) return false
    if (ok && job.delivery && (!job.authorized || !validThread(thread) || !validReceipt(job, receipt)))
      return false
    const result = job.delivery && ok ? receipt : null
    seen = now()
    return (
      run(
        "UPDATE jobs SET state=?,dirty=1,due=0,push=0,ended=?,reason=?,changed=max(changed,?),pr=?,prHead=?,target=?,release=? WHERE attempt=? AND state='running' AND until>?",
        state,
        now(),
        ok ? null : typeof reason === 'string' && Object.hasOwn(failure, reason) ? reason : 'unknown',
        changed === true ? 1 : 0,
        result?.pr ?? null,
        result?.head ?? null,
        result?.target ?? null,
        result ? 'review' : null,
        attempt,
        now(),
      ) === 1 || !!one('SELECT 1 FROM jobs WHERE attempt=? AND state=?', attempt, state)
    )
  }
  let checking = false
  async function reconcile(inspect) {
    if (checking) return
    checking = true
    try {
      const job = one(
        "SELECT * FROM jobs WHERE state='done' AND release IN ('review','merged') AND nextCheck<=? ORDER BY nextCheck,rowid LIMIT 1",
        now(),
      )
      if (!job) return
      run(
        'UPDATE jobs SET nextCheck=? WHERE attempt=?',
        now() + (job.game === '平台' ? 300000 : 120000),
        job.attempt,
      )
      const result = await inspect(job)
      if (!result) return
      const guard = " WHERE attempt=? AND state='done' AND release=?"
      if (result.release === 'closed' && job.release === 'review')
        run(
          "UPDATE jobs SET state='failed',reason='closed',release='closed',dirty=1,due=0,push=0" + guard,
          job.attempt,
          job.release,
        )
      if (result.release === 'merged' && job.release === 'review')
        run(
          "UPDATE jobs SET release='merged',merged=?,finalHead=?,target=?,nextCheck=0,push=0,dirty=1,due=0" +
            guard,
          result.merged,
          result.finalHead,
          result.target,
          job.attempt,
          job.release,
        )
      if (result.release === 'published' && job.release === 'merged')
        run(
          "UPDATE jobs SET release='published',deployed=?,published=?,dirty=1,due=0,push=0" + guard,
          result.deployed ?? null,
          now(),
          job.attempt,
          job.release,
        )
    } finally {
      checking = false
    }
  }
  async function sync() {
    if (syncing) return
    syncing = true
    try {
      run(
        "UPDATE jobs SET reason=CASE state WHEN 'queued' THEN 'expired' ELSE 'timeout' END,state='failed',dirty=1,due=0,push=0,ended=? WHERE state IN ('running','queued') AND until<=?",
        now(),
        now(),
      )
      const job = one('SELECT * FROM jobs WHERE dirty=1 AND due<=? ORDER BY due,rowid LIMIT 1', now())
      if (!job) {
        if (!bot.progress) return
        const item = one('SELECT * FROM jobs WHERE push<=? AND dirty=0 ORDER BY push,rowid LIMIT 1', now())
        if (!item) return
        run('UPDATE jobs SET push=? WHERE attempt=?', now() + 60000, item.attempt)
        const row = await bot.report(item.key)
        if (row.record !== item.record) throw Error('record')
        const fresh = get(item.key)
        if (fresh.attempt !== item.attempt || fresh.dirty) return
        const at = fresh.published ?? fresh.ended ?? fresh.beat ?? fresh.started ?? fresh.submitted
        await bot.progress(item.key, item.record, (at ? clock(at) + ' · ' : '') + describe(fresh), fresh)
        run(
          `UPDATE jobs SET game=coalesce(game,?),version=coalesce(version,?),push=NULL
          WHERE attempt=? AND state=? AND phase=? AND changed=? AND release IS ?`,
          row.info.game,
          row.info.version,
          fresh.attempt,
          fresh.state,
          fresh.phase,
          fresh.changed,
          fresh.release,
        )
        return
      }
      run('UPDATE jobs SET due=? WHERE attempt=?', now() + 30000, job.attempt)
      const row = await bot.report(job.key)
      if (row.record !== job.record) throw Error('record')
      await bot.update(job.record, {
        状态: { published: '已发布', merged: '已合并', review: '待审核' }[job.release] || status[job.state],
      })
      run(
        'UPDATE jobs SET dirty=0 WHERE attempt=? AND state=? AND release IS ?',
        job.attempt,
        job.state,
        job.release,
      )
    } finally {
      syncing = false
    }
  }
  async function take(delivery = false) {
    seen = now()
    if (taking || one("SELECT 1 FROM jobs WHERE state='running'")) return null
    const job = one(
      "SELECT * FROM jobs WHERE state='queued' AND dirty=0 AND until>? AND delivery<=? ORDER BY until LIMIT 1",
      now(),
      delivery === true ? 1 : 0,
    )
    if (!job) return null
    taking = true
    try {
      await bot.owner()
      const row = await bot.report(job.key)
      if (row.record !== job.record || fingerprint(row) !== job.snapshot || row.status !== '修复中') {
        run(
          "UPDATE jobs SET state='failed',reason='stale',ended=?,dirty=1,due=0,push=0 WHERE attempt=? AND state='queued'",
          now(),
          job.attempt,
        )
        return null
      }
      const images = await bot.screenshots(row.attachments)
      if (
        !run(
          "UPDATE jobs SET state='running',until=?,started=?,beat=?,push=0,game=?,version=? WHERE attempt=? AND state='queued' AND until>?",
          now() + 3 * hour,
          now(),
          now(),
          row.info.game,
          row.info.version,
          job.attempt,
          now(),
        )
      )
        return null
      return { attempt: job.attempt, info: row.info, images, delivery: !!job.delivery }
    } finally {
      taking = false
    }
  }
  return {
    get,
    enqueue,
    sync,
    take,
    pulse,
    finish,
    board,
    authorize,
    history,
    reconcile,
    close: () => db.close(),
  }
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
        if (!['take', 'finish', 'pulse', 'authorize'].includes(msg.op)) return reject()
        const answer =
          msg.op === 'take'
            ? await queue.take(msg.delivery)
            : {
                accepted:
                  msg.op === 'authorize'
                    ? await queue.authorize(msg.attempt, msg.thread)
                    : msg.op === 'pulse'
                      ? queue.pulse(msg.attempt, msg.phase, msg.changed, msg.thread)
                      : queue.finish(msg.attempt, msg.ok, msg.reason, msg.changed, msg.thread, msg.receipt),
              }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(answer))
        return
      }
      const board =
        /^(\/feedback-repair\/(?:[a-f0-9-]{36}\.[\w-]{43}\/)?board)(?:\?filter=(queued|running|failed|done|published|all)&page=([1-9]\d{0,5}))?$/.exec(
          path,
        )
      const base = board ? board[1].slice(0, -6) : path
      const key = base.slice(repairPath.length).split('.')[0]
      if (
        !(board && board[1] === repairPath + 'board') &&
        (!/^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.test(key) ||
          !equal(origin + base, repairLink(env, key)?.link))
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
      if (board && data && (!key || !['send', 'verify'].includes(data.get('action')))) return reject()
      await page({
        key,
        res,
        cookie: req.headers.cookie || '',
        data,
        path,
        board,
        link: (k) => repairLink(env, k).link,
      })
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
  const inspect = tracker(readFileSync(new URL('./automatic-public.pem', import.meta.url)))
  setInterval(
    () => queue.reconcile(inspect).catch(() => console.error('feedback delivery check pending')),
    30000,
  )
  setInterval(() => queue.sync().catch(() => console.error('feedback status sync pending')), 2000)
  server.listen(4387, '127.0.0.1')
}
