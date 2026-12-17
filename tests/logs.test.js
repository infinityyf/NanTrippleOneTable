import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { execFile, spawnSync } from 'node:child_process'
import { promisify } from 'node:util'
const execFileAsync = promisify(execFile)
import { request as httpRequest } from 'node:http'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { platform } from '../server/app.js'
import { createLogger, queryLogDir } from '../server/logger.js'
import {
  bindLogKey,
  clearLogOverride,
  listLogKeys,
  logSignMessage,
  revokeLogKey,
  setLogOverride,
} from '../server/logs.js'
import { execute, stream } from '../server/runtime.js'
import { bind, installSigned, packet } from '../server/packages.js'
import { transition } from '../server/operations.js'
import { verifyRelease } from '../server/preflight.js'
import { createGameLogger, createRuleLogger } from '../sdk/log.js'
import { buildTailQuery, remoteQuery } from '../tools/logs.js'

const pair = () => generateKeyPairSync('ed25519')
const pubPem = (k) => k.publicKey.export({ format: 'pem', type: 'spki' })
const privPem = (k) => k.privateKey.export({ format: 'pem', type: 'pkcs8' })
const signBytes = (k, bytes) => sign(null, Buffer.from(bytes), k.privateKey).toString('base64')

function makeTemp(t, prefix = 'nan-logs-') {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function makeClient(origin) {
  let cookie = ''
  return async (op, body) => {
    const res = await fetch(origin + '/api/v1/' + op, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json', origin }),
        ...(cookie ? { cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const setCookie = res.headers.get('set-cookie')
    if (setCookie) cookie = setCookie.split(';')[0]
    const data = await res.json()
    return { status: res.status, data }
  }
}

test('滚动 JSONL 存储、自动清理、敏感字段脱敏与多源分页查询', (t) => {
  const dir = makeTemp(t)
  const siteLog = createLogger({ source: 'site', dir, maxBytes: 1200, maxFiles: 3, stdout: false })
  const delLog = createLogger({ source: 'delivery', dir, maxBytes: 1200, maxFiles: 3, stdout: false })
  const baseTs = Date.now() - 5000
  for (let i = 0; i < 25; i++) {
    siteLog.warn('http', 'test_event', {
      ts: baseTs + i * 10,
      gameId: i % 2 === 0 ? 'alpha' : 'beta',
      scope: i % 2 === 0 ? 'game' : 'ops',
      msg: `line\nwith\x07control #${i}`,
      meta: {
        password: 'super-secret-password',
        sessionToken: 'abc123',
        hand: ['ace', 'king'],
        state: { secret: true },
        okField: 'visible-' + i,
      },
    })
  }
  delLog.info('delivery', 'delivery_online', {
    ts: baseTs + 125,
    gameId: 'alpha',
    version: '1.0.0',
    scope: 'game',
    msg: '上线完成',
  })

  const siteFiles = readdirSync(dir).filter((f) => f.startsWith('site-'))
  assert.ok(siteFiles.length <= 3, '旧分片应按 maxFiles 自动清理')

  // Rotation sequence numbers >= 10000 (5+ digits) must remain queryable and pruned by maxFiles
  const hiSeqDir = makeTemp(t, 'nan-logs-hiseq-')
  const hiDayTs = Date.UTC(2026, 11, 17, 1, 0, 0)
  const seedLine =
    JSON.stringify({
      ts: hiDayTs,
      id: `${hiDayTs}-0001-000001`,
      level: 'info',
      cat: 'system',
      event: 'seed_9999',
      source: 'site',
      scope: 'ops',
      msg: 'x'.repeat(280),
      meta: { pad: 'p'.repeat(900) },
    }) + '\n'
  writeFileSync(join(hiSeqDir, 'site-2026-12-17.9999.jsonl'), seedLine, 'utf8')
  const hiSeqLog = createLogger({ source: 'site', dir: hiSeqDir, maxBytes: 1024, maxFiles: 2, stdout: false })
  for (let i = 0; i < 4; i++) {
    hiSeqLog.info('system', 'rot_10k_' + i, {
      ts: hiDayTs + (i + 1) * 1000,
      meta: { pad: 'q'.repeat(900) },
    })
  }
  const hiFiles = readdirSync(hiSeqDir).filter((f) => f.startsWith('site-2026-12-17.'))
  assert.equal(hiFiles.length, 2, '超过 10000 个轮转分片后仍须遵守 maxFiles 清理上限')
  assert.ok(hiFiles.some((f) => /\.1000\d\.jsonl$/.test(f)), '应生成并识别 5 位及以上序号分片')
  const hiQueried = queryLogDir(hiSeqDir, { order: 'asc', limit: 20 })
  assert.ok(hiQueried.entries.some((e) => e.event === 'rot_10k_3'), '5 位及以上序号分片必须可被正常查询')

  const merged = queryLogDir(dir, { order: 'asc', limit: 200 })
  assert.ok(merged.entries.some((e) => e.source === 'site'))
  assert.ok(merged.entries.some((e) => e.source === 'delivery'))

  const sample = merged.entries.find((e) => e.event === 'test_event')
  assert.ok(sample)
  assert.equal(sample.msg.includes('\n'), false)
  assert.equal(sample.meta.password, '[REDACTED]')
  assert.equal(sample.meta.sessionToken, '[REDACTED]')
  assert.equal(sample.meta.hand, '[REDACTED]')
  assert.equal(sample.meta.state, '[REDACTED]')
  assert.match(sample.meta.okField, /^visible-/)

  // Cursor pagination yields distinct ordered entries with no overlap.
  const page1 = queryLogDir(dir, { order: 'desc', limit: 4 })
  assert.equal(page1.entries.length, 4)
  assert.ok(page1.hasMore)
  assert.ok(page1.nextCursor)
  const page2 = queryLogDir(dir, { order: 'desc', limit: 4, cursor: page1.nextCursor })
  assert.equal(page2.entries.length, 4)
  const ids1 = new Set(page1.entries.map((e) => e.id))
  for (const e of page2.entries) assert.equal(ids1.has(e.id), false)

  // Scan-limited pagination must advance past already-scanned ranges to reach older retained logs
  const scanDir = makeTemp(t, 'nan-logs-scan-')
  const scanLog = createLogger({ source: 'site', dir: scanDir, maxBytes: 700, maxFiles: 20, stdout: false })
  const scanBase = Date.now() - 100000
  for (let i = 0; i < 30; i++) {
    scanLog.info('http', i === 0 ? 'oldest_needle' : 'filler_event', {
      ts: scanBase + i * 100,
      msg: 'entry-' + i,
    })
  }
  let cur
  let foundNeedle = false
  for (let step = 0; step < 20; step++) {
    const res = queryLogDir(scanDir, {
      order: 'desc',
      event: 'oldest_needle',
      limit: 5,
      cursor: cur,
      maxScanLines: 6,
      maxScanBytes: 1500,
    })
    if (res.entries.some((e) => e.event === 'oldest_needle')) {
      foundNeedle = true
      break
    }
    if (!res.hasMore) break
    assert.ok(res.nextCursor && res.nextCursor !== cur, '受扫描上限截断时必须推进游标')
    cur = res.nextCursor
  }
  assert.equal(foundNeedle, true, '分页应能跨越扫描上限到达更早的保留日志')

  // Even a single oversized file exceeding maxScanBytes must be read in bounded slices and paginate cleanly
  const bigDir = makeTemp(t, 'nan-logs-bigfile-')
  const bigLog = createLogger({ source: 'site', dir: bigDir, maxBytes: 1024 * 1024, maxFiles: 5, stdout: false })
  const bigBase = Date.now() - 200000
  for (let i = 0; i < 40; i++) {
    bigLog.info('http', i === 0 ? 'big_oldest' : 'big_row', {
      ts: bigBase + i * 100,
      msg: `row-${i}-` + 'x'.repeat(80),
    })
  }
  assert.equal(readdirSync(bigDir).length, 1, '全部 40 条应位于单个文件中')
  let bigCur
  let foundBigOldest = false
  let sawTruncated = false
  for (let step = 0; step < 30; step++) {
    const res = queryLogDir(bigDir, {
      order: 'desc',
      limit: 50,
      cursor: bigCur,
      maxScanBytes: 2400,
      maxScanLines: 500,
    })
    if (res.truncated) sawTruncated = true
    if (res.entries.some((e) => e.event === 'big_oldest')) {
      foundBigOldest = true
      break
    }
    if (!res.hasMore) break
    assert.ok(res.nextCursor && res.nextCursor !== bigCur)
    bigCur = res.nextCursor
  }
  assert.equal(sawTruncated, true, '首个大文件超出 maxScanBytes 时必须触发有界切片并标记 truncated')
  assert.equal(foundBigOldest, true, '大单文件应能通过游标翻页到达最早日志')

  // Multi-source truncated pagination: older site files + newer delivery file must never lose delivery entries
  const multiDir = makeTemp(t, 'nan-logs-multisource-')
  const mSite = createLogger({ source: 'site', dir: multiDir, maxBytes: 1024, maxFiles: 10, stdout: false })
  const mDel = createLogger({ source: 'delivery', dir: multiDir, maxBytes: 1024, maxFiles: 10, stdout: false })
  const mBase = Date.now() - 50000
  for (let i = 0; i < 16; i++) {
    mSite.info('http', 'site_ev', { ts: mBase + i * 100, msg: 's-' + i })
  }
  for (let i = 0; i < 5; i++) {
    mDel.info('delivery', 'del_ev', { ts: mBase + 2000 + i * 100, msg: 'd-' + i })
  }
  const seenMulti = new Set()
  let mCur
  for (let step = 0; step < 30; step++) {
    const res = queryLogDir(multiDir, { order: 'desc', limit: 10, cursor: mCur, maxScanLines: 6 })
    for (const e of res.entries) {
      assert.equal(seenMulti.has(e.id), false, '跨源分页不应返回重复日志')
      seenMulti.add(e.id)
    }
    if (!res.hasMore) break
    assert.ok(res.nextCursor && res.nextCursor !== mCur)
    mCur = res.nextCursor
  }
  assert.equal(seenMulti.size, 21, '跨源截断分页必须完整覆盖 site(16) 与 delivery(5) 全部 21 条日志')

  // Large entries (>4 KiB each) in a single oversized file + another source must paginate completely without losing entries
  const largeDir = makeTemp(t, 'nan-logs-large-entry-')
  const lSite = createLogger({ source: 'site', dir: largeDir, maxBytes: 20 * 1024 * 1024, maxFiles: 5, stdout: false })
  const lDel = createLogger({ source: 'delivery', dir: largeDir, maxBytes: 20 * 1024 * 1024, maxFiles: 5, stdout: false })
  const lBase = Date.now() - 80000
  const bigMeta = { a: 'a'.repeat(950), b: 'b'.repeat(950), c: 'c'.repeat(950), d: 'd'.repeat(950) }
  for (let i = 0; i < 40; i++) {
    lSite.info('http', 'large_row', { ts: lBase + i * 100, msg: 'm'.repeat(290), meta: bigMeta })
  }
  lDel.info('delivery', 'large_del', { ts: lBase + 1500, msg: 'delivery-row' })
  const seenLarge = new Set()
  let lCur
  for (let step = 0; step < 30; step++) {
    const res = queryLogDir(largeDir, { order: 'desc', limit: 20, cursor: lCur, maxScanBytes: 80000 })
    for (const e of res.entries) {
      assert.equal(seenLarge.has(e.id), false, '大条目分页不应重复')
      seenLarge.add(e.id)
    }
    if (!res.hasMore) break
    assert.ok(res.nextCursor && res.nextCursor !== lCur)
    lCur = res.nextCursor
  }
  assert.equal(seenLarge.size, 41, '超过 4 KiB 的大日志条目在超出扫描预算时仍应完整分页返回全部 41 条')
})

test('规则子进程 NAN_LOG 结构化通道、崩溃保留、限流与慢规则告警', async () => {
  const logger = createLogger({ source: 'site', dir: null, stdout: false, slowRuleMs: 15, slowFrameMs: 10 })
  const ruleLogSrc = readFileSync('sdk/log.js', 'utf8')
    .replaceAll('export function ', 'function ')

  // 1. Structured NAN_LOG + per-call rate cap (max 8) + debug ignored + 301-char truncation fits schema
  const okWorker = `
    ${ruleLogSrc}
    const log = createRuleLogger({ maxPerRun: 20 })
    log.debug('hidden_debug', 'should not appear')
    log.error('long_msg', 'x'.repeat(305))
    for (let i = 0; i < 10; i++) {
      log.info('turn_trace', 'step ' + i, { idx: i, hand: 'secret-hand' })
    }
    const t0 = Date.now(); while (Date.now() - t0 < 25) {}
    process.stdout.write(JSON.stringify({ state: { ok: 1 }, views: [{}, {}], out: {} }))
  `
  const out = await execute(
    okWorker,
    { op: 'setup', seats: [1], hostSeat: 1 },
    { logger, context: { gameId: 'alpha', version: '1.0.0' } },
  )
  assert.deepEqual(out.state, { ok: 1 })

  const ruleLogs = logger.query({ categories: ['rule'], order: 'asc', limit: 50 }).entries
  const longEntry = ruleLogs.find((e) => e.event === 'long_msg')
  assert.ok(longEntry, '超长消息截断后应不超过 300 字符并被规则通道接纳')
  assert.ok(longEntry.msg.length <= 300)
  const traces = ruleLogs.filter((e) => e.event === 'turn_trace')
  assert.equal(traces.length, 7, '含 long_msg 在内单次调用上限共 8 条')
  assert.equal(traces[0].gameId, 'alpha')
  assert.equal(traces[0].scope, 'game')
  assert.equal(traces[0].meta.hand, '[REDACTED]')
  assert.equal(ruleLogs.some((e) => e.event === 'hidden_debug'), false, '生产规则进程忽略 debug')
  assert.ok(ruleLogs.some((e) => e.event === 'rule_log_dropped'), '超限应折叠产生告警')
  assert.ok(ruleLogs.some((e) => e.event === 'slow_rule'), '超阈值应产生慢规则告警')

  // 1b. Noisy stderr flood (>64 KiB & many NAN_LOG frames) is bounded before JSON/Zod parsing
  const floodLogger = createLogger({ source: 'site', dir: null, stdout: false, slowRuleMs: 5000 })
  const floodWorker = `
    for (let i = 0; i < 2000; i++) {
      process.stderr.write('NAN_LOG {"level":"info","event":"spam","msg":"' + 'a'.repeat(120) + '"}\\n')
    }
    process.stdout.write(JSON.stringify({ state: { ok: 1 }, views: [{}, {}], out: {} }))
  `
  const floodOut = await execute(
    floodWorker,
    { op: 'setup', seats: [1], hostSeat: 1 },
    { logger: floodLogger, context: { gameId: 'alpha', version: '1.0.0' } },
  )
  assert.deepEqual(floodOut.state, { ok: 1 })
  const floodLogs = floodLogger.query({ categories: ['rule'], limit: 50 }).entries
  assert.equal(floodLogs.filter((e) => e.event === 'spam').length, 8)
  assert.ok(floodLogs.some((e) => e.event === 'rule_log_dropped'))

  // 1c. Large rule metadata (16 x 256 chars) is bounded <= 4096 chars by createRuleLogger and accepted without dropping later errors
  const bigFrameLogger = createLogger({ source: 'site', dir: null, stdout: false, slowRuleMs: 5000 })
  const bigFrameWorker = `
    ${ruleLogSrc}
    const log = createRuleLogger({ maxPerRun: 8 })
    const meta = Object.fromEntries(Array.from({ length: 16 }, (_, i) => ['f' + i, 'x'.repeat(256)]))
    log.error('oversized_meta_event', 'failed', meta)
    log.error('follow_up_error', 'still delivered')
    process.stdout.write(JSON.stringify({ state: { ok: 1 }, views: [{}, {}], out: {} }))
  `
  await execute(
    bigFrameWorker,
    { op: 'setup', seats: [1], hostSeat: 1 },
    { logger: bigFrameLogger, context: { gameId: 'alpha', version: '1.0.0' } },
  )
  const bigFrameLogs = bigFrameLogger.query({ categories: ['rule'], order: 'asc', limit: 20 }).entries
  assert.ok(bigFrameLogs.some((e) => e.event === 'oversized_meta_event' && e.meta?._truncated === true))
  assert.ok(bigFrameLogs.some((e) => e.event === 'follow_up_error'), '单条超长 meta 被裁剪后不应阻断后续日志')
  assert.equal(bigFrameLogs.some((e) => e.event === 'rule_log_dropped'), false)

  // 2. Crash preserves prior structured NAN_LOG but NEVER persists raw unredacted stderr text
  const crashWorker = `
    process.stderr.write('NAN_LOG ' + JSON.stringify({ level: 'warn', event: 'before_crash', msg: 'about to die' }) + '\\n')
    process.stderr.write('raw-secret-hand-card-ace-of-spades\\n')
    process.exit(2)
  `
  await assert.rejects(
    execute(crashWorker, { op: 'act', seats: [1], seat: 1 }, { logger, context: { gameId: 'alpha', version: '1.0.0' } }),
    (e) => e.code === 'RULE_UNAVAILABLE',
  )
  const afterCrash = logger.query({ categories: ['rule'], order: 'asc', limit: 50 }).entries
  assert.ok(afterCrash.some((e) => e.event === 'before_crash'))
  const failed = afterCrash.find((e) => e.event === 'worker_failed' && e.code === 'RULE_EXIT')
  assert.ok(failed)
  assert.equal(failed.meta.exitCode, 2)
  assert.ok(failed.meta.stderrBytes > 0)
  assert.equal(failed.meta.stderr, undefined, '非结构化原始 stderr 不得写入持久化日志')
  assert.equal(JSON.stringify(afterCrash).includes('raw-secret-hand-card-ace-of-spades'), false)

  // 3. Realtime stream per-match 30/min cap
  const streamLogger = createLogger({ source: 'site', dir: null, stdout: false, slowFrameMs: 5000 })
  const streamWorker = `
    globalThis.nanFrame = (req) => {
      for (let i = 0; i < 6; i++) {
        process.stderr.write('NAN_LOG ' + JSON.stringify({ level: 'info', event: 'tick_log', msg: 'f' + i }) + '\\n')
      }
      return { state: req.state ?? {}, views: [{}, {}], out: {} }
    }
  `
  const handle = stream(streamWorker, {
    logger: streamLogger,
    context: { gameId: 'alpha', version: '1.0.0', matchId: 'm-1' },
  })
  try {
    for (let i = 0; i < 12; i++) {
      await handle.run({ op: 'frame', seats: [1], state: {}, inputs: [], now: Date.now() })
    }
    await new Promise((r) => setTimeout(r, 40))
  } finally {
    handle.close()
  }
  const streamEntries = streamLogger.query({ categories: ['rule'], order: 'asc', limit: 100 }).entries
  assert.equal(streamEntries.filter((e) => e.event === 'tick_log').length, 30, '实时流每局每分钟上限 30 条')
  assert.equal(
    streamEntries.filter((e) => e.event === 'rule_log_dropped').length,
    1,
    '同一分钟流配额耗尽时只应输出 1 条折叠告警，而非每帧重复写入',
  )
})

test('分层 Ed25519 远程拉取、跨游戏隔离、客户端上报、动态 info 开关与 CLI 端到端', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'nan-logs-'))
  const opsKey = pair()
  const alphaLogKey = pair()
  const alphaPubKey = pair()
  const betaLogKey = pair()
  const strangerKey = pair()

  // 1. Default fail-closed returns 503 LOGS_DISABLED
  const closedApp = platform({ path: ':memory:', port: 16201, gamePort: 16202 })
  await closedApp.start()
  let app
  t.after(async () => {
    await app?.close()
    await closedApp.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const closedDiscovery = await (await fetch(closedApp.origin + '/.well-known/nan-platform.json')).json()
  assert.equal(closedDiscovery.logs.format, 1)
  assert.equal(closedDiscovery.logs.enabled, false)
  const closedRes = await fetch(closedApp.origin + '/api/v1/logs/query', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: closedApp.origin },
    body: '{}',
  })
  assert.equal(closedRes.status, 503)
  assert.equal((await closedRes.json()).error.code, 'LOGS_DISABLED')
  // Server-side 5xx Problems (like 503 LOGS_DISABLED) must still emit HTTP error completion logs,
  // while repeated unauthenticated probes are rate-limited by IP and coalesced to avoid log amplification.
  for (let i = 0; i < 64; i++) {
    const r = await fetch(closedApp.origin + '/api/v1/logs/query', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: closedApp.origin },
      body: '{}',
    })
    const body = await r.json()
    if (i < 59) {
      assert.equal(r.status, 503)
      assert.equal(body.error.code, 'LOGS_DISABLED')
    } else {
      assert.equal(r.status, 429)
      assert.equal(body.error.code, 'RATE_LIMIT')
    }
  }
  const closedHttpErrs = closedApp.logger.query({ categories: ['http'], levels: ['error'], limit: 20 }).entries
  assert.equal(
    closedHttpErrs.filter((e) => e.status === 503 && e.code === 'LOGS_DISABLED').length,
    1,
    '5xx LOGS_DISABLED 响应应保留首条 HTTP 错误日志且在窗口内折叠重复告警',
  )
  const closedRateWarns = closedApp.logger.query({ categories: ['http'], levels: ['warn'], limit: 20 }).entries
  assert.equal(
    closedRateWarns.filter((e) => e.event === 'rate_limit').length,
    1,
    '触发 IP 限流后同一窗口内只应写入 1 条 rate_limit 折叠告警',
  )
  assert.equal(
    closedRateWarns.filter((e) => e.event === 'http_request' && e.status === 429).length,
    0,
    '429 RATE_LIMIT 不得在 finish 回调重复写入 http_request 告警',
  )

  // Repeated unauthenticated WebSocket upgrades must coalesce ws_upgrade_rejected logs
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => {
      const req = httpRequest(closedApp.origin + '/api/v1/live', {
        headers: {
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
          'Sec-WebSocket-Version': '13',
          Origin: closedApp.origin,
        },
      })
      req.on('error', () => resolve())
      req.on('response', (res) => {
        res.resume()
        res.on('end', resolve)
      })
      req.on('upgrade', (_res, sock) => {
        sock.destroy()
        resolve()
      })
      req.end()
    })
  }
  const wsRejects = closedApp.logger.query({ categories: ['ws'], event: 'ws_upgrade_rejected', limit: 20 }).entries
  assert.equal(wsRejects.length, 1, '未鉴权 WebSocket 握手拒绝日志应在同一窗口内折叠为 1 条')

  // 2. Enabled platform with ops key + game pull
  const dbPath = join(dir, 'table.sqlite')
  app = platform({
    path: dbPath,
    port: 16211,
    gamePort: 16212,
    logs: { opsKey: pubPem(opsKey), gamePull: true, logger: { stdout: false } },
  })
  await app.start()

  // Install a tiny signed game "alpha" so we can create a real match for client log verification
  bind(app.db, 'alpha', pubPem(alphaPubKey))
  const alphaPkg = packet.parse({
    format: 1,
    manifest: { id: 'alpha', version: '1.0.0', name: 'Alpha', description: 'test', genre: 'test', driver: 'alpha', sdk: 1 },
    files: { 'index.html': '<html></html>', 'client.js': 'void 0' },
    contract: { min: 1, max: 2, view: { type: 'object' }, action: { type: 'object' } },
    worker: `const n = globalThis.nanInput.seats.length + 1; process.stdout.write(JSON.stringify({ state: { n }, views: Array.from({ length: n }, () => ({})), out: {} }))`,
    compatibility: { saveSchema: 1, reads: [1] },
  })
  const pkgBytes = Buffer.from(JSON.stringify(alphaPkg))
  installSigned(app.db, 'alpha', pkgBytes, signBytes(alphaPubKey, pkgBytes))
  await verifyRelease(app.db, 'alpha', '1.0.0', { gameOrigin: app.gameOrigin })
  transition(app.db, 'alpha', 'promote', { version: '1.0.0', revision: 0, request: 'open-alpha' })

  // Bind dedicated read-only log keys for alpha and beta
  bindLogKey(app.db, 'alpha', pubPem(alphaLogKey))
  bindLogKey(app.db, 'beta', pubPem(betaLogKey))
  assert.equal(listLogKeys(app.db).length, 2)

  // Verify /sdk/log.js is served on both site and game host
  const siteSdk = await fetch(app.origin + '/sdk/log.js')
  assert.equal(siteSdk.status, 200)
  await siteSdk.text()
  const gameSdk = await fetch(app.gameOrigin + '/sdk/log.js')
  assert.equal(gameSdk.status, 200)
  await gameSdk.text()

  // Register two users, Alice creates a room & starts an alpha match, Bob is an outsider
  const alice = makeClient(app.origin)
  const bob = makeClient(app.origin)
  assert.equal((await alice('register', { login: 'alice1', password: 'password123', name: 'Alice' })).status, 200)
  assert.equal((await bob('register', { login: 'bob1', password: 'password123', name: 'Bob' })).status, 200)
  const created = await alice('rooms/create', { game: { id: 'alpha', version: '1.0.0' } })
  assert.equal(created.status, 200)
  const state = await alice('state')
  const started = await alice('rooms/start', { roomId: created.data.roomId, revision: state.data.room.revision })
  assert.equal(started.status, 200)
  const matchId = started.data.matchId

  // Anonymous client log rejected 401
  const anonRes = await fetch(app.origin + '/api/v1/logs/client', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: app.origin },
    body: JSON.stringify({ source: 'host', entries: [{ level: 'error', kind: 'error', message: 'nope' }] }),
  })
  assert.equal(anonRes.status, 401)
  await anonRes.json()

  // Outsider Bob cannot forge game logs for Alice's match
  const spoof = await bob('logs/client', {
    source: 'game',
    matchId,
    entries: [{ level: 'error', kind: 'render', message: 'forged' }],
  })
  assert.equal(spoof.status, 403)

  // Host route containing #invite/<token> must strip hash/query and redact invite tokens
  const secretInvite = 'SecretInviteToken12345678901234567890123456'
  const hostReport = await alice('logs/client', {
    source: 'host',
    route: '/#invite/' + secretInvite,
    entries: [
      {
        level: 'error',
        kind: 'error',
        message: 'crash at /#invite/' + secretInvite,
        stack: 'at https://play.example.com/#invite/' + secretInvite,
      },
    ],
  })
  assert.equal(hostReport.status, 200)
  const hostLogs = app.logger.query({ categories: ['client'], limit: 20 }).entries
  assert.equal(JSON.stringify(hostLogs).includes(secretInvite), false, '邀请令牌绝不可落盘到日志')
  assert.ok(hostLogs.some((e) => e.meta?.route === '/' && e.msg?.includes('#invite/[REDACTED]')))

  // Alice sends warn + info before info override: warn accepted, info dropped
  const c1 = await alice('logs/client', {
    source: 'game',
    matchId,
    entries: [
      { level: 'warn', kind: 'render', event: 'atlas_miss', message: '贴图缺失', detail: { sprite: 'hero' } },
      { level: 'info', kind: 'custom', event: 'trace_step', message: '默认应被忽略' },
    ],
  })
  assert.equal(c1.status, 200)
  assert.deepEqual(c1.data, { ok: true, accepted: 1, dropped: 1 })

  // Enable temporary info override for alpha -> /config.json reflects it and info is accepted
  setLogOverride(app.db, 'alpha', 'info', 10)
  const cfg1 = await (await fetch(app.origin + '/config.json')).json()
  assert.deepEqual(cfg1.infoGames, ['alpha'])
  const c2 = await alice('logs/client', {
    source: 'game',
    matchId,
    entries: [{ level: 'info', kind: 'custom', event: 'trace_enabled', message: '临时 info 生效' }],
  })
  assert.deepEqual(c2.data, { ok: true, accepted: 1, dropped: 0 })

  // Clear override -> info dropped again
  clearLogOverride(app.db, 'alpha')
  const cfg2 = await (await fetch(app.origin + '/config.json')).json()
  assert.deepEqual(cfg2.infoGames, [])
  const c3 = await alice('logs/client', {
    source: 'game',
    matchId,
    entries: [{ level: 'info', kind: 'custom', event: 'trace_off', message: '关闭后丢弃' }],
  })
  assert.deepEqual(c3.data, { ok: true, accepted: 0, dropped: 1 })

  // Inject an ops-only entry and a beta game entry to test strict isolation
  app.logger.error('rule', 'beta_crash', { scope: 'game', gameId: 'beta', version: '1.0.0', msg: 'beta only' })

  // Ops pulls all categories and sees userId on HTTP logs
  const opsOut = await remoteQuery({
    origin: app.origin,
    keyPem: privPem(opsKey),
    role: 'ops',
    query: { limit: 100 },
  })
  assert.ok(opsOut.entries.some((e) => e.cat === 'http' && e.userId))
  assert.ok(opsOut.entries.some((e) => e.gameId === 'alpha' && e.cat === 'client'))
  assert.ok(opsOut.entries.some((e) => e.gameId === 'beta' && e.cat === 'rule'))

  // Alpha pulls with dedicated read-only log key: ONLY alpha + safe categories, NO beta/http/userId
  const alphaOut = await remoteQuery({
    origin: app.origin,
    keyPem: privPem(alphaLogKey),
    role: 'game',
    gameId: 'alpha',
    query: { limit: 100 },
  })
  assert.ok(alphaOut.entries.length >= 2)
  for (const e of alphaOut.entries) {
    assert.equal(e.gameId, 'alpha')
    assert.ok(['rule', 'bot', 'delivery', 'client'].includes(e.cat))
    assert.equal(e.userId, undefined)
    assert.equal(e.roomId, undefined)
    assert.equal(e.reqId, undefined)
  }
  assert.ok(alphaOut.entries.some((e) => e.msg === '贴图缺失'))
  assert.ok(alphaOut.entries.some((e) => e.msg === '临时 info 生效'))

  // Alpha can also pull with existing publisher_keys
  const alphaByPub = await remoteQuery({
    origin: app.origin,
    keyPem: privPem(alphaPubKey),
    role: 'game',
    gameId: 'alpha',
    query: { limit: 10 },
  })
  assert.ok(alphaByPub.entries.length >= 1)

  // Beta key cannot pull alpha logs
  await assert.rejects(
    remoteQuery({ origin: app.origin, keyPem: privPem(betaLogKey), role: 'game', gameId: 'alpha' }),
    (e) => e.status === 403 && e.code === 'BAD_SIGNATURE',
  )

  // Replay protection (same nonce rejected 409) and expired timestamp rejected 403
  const nonce = randomUUID()
  const now = Date.now()
  const payload = { role: 'ops', query: { limit: 5 }, issuedAt: now, nonce }
  const sig = signBytes(opsKey, logSignMessage(app.origin, payload))
  const first = await fetch(app.origin + '/api/v1/logs/query', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: app.origin },
    body: JSON.stringify({ ...payload, signature: sig }),
  })
  assert.equal(first.status, 200)
  await first.json()
  const replay = await fetch(app.origin + '/api/v1/logs/query', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: app.origin },
    body: JSON.stringify({ ...payload, signature: sig }),
  })
  assert.equal(replay.status, 409)
  await replay.json()

  const stalePayload = { role: 'ops', query: {}, issuedAt: now - 300000, nonce: randomUUID() }
  const staleRes = await fetch(app.origin + '/api/v1/logs/query', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: app.origin },
    body: JSON.stringify({ ...stalePayload, signature: signBytes(opsKey, logSignMessage(app.origin, stalePayload)) }),
  })
  assert.equal(staleRes.status, 403)
  await staleRes.json()

  // Unauthenticated bad-signature flood must NOT exhaust shared game role quota (30/min)
  for (let i = 0; i < 32; i++) {
    const badPayload = { role: 'game', gameId: 'alpha', query: { limit: 1 }, issuedAt: Date.now(), nonce: randomUUID() }
    const badRes = await fetch(app.origin + '/api/v1/logs/query', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: app.origin },
      body: JSON.stringify({
        ...badPayload,
        signature: signBytes(strangerKey, logSignMessage(app.origin, badPayload)),
      }),
    })
    assert.equal(badRes.status, 403)
    await badRes.json()
  }
  const alphaStillAllowed = await remoteQuery({
    origin: app.origin,
    keyPem: privPem(alphaPubKey),
    role: 'game',
    gameId: 'alpha',
    query: { limit: 5 },
  })
  assert.ok(alphaStillAllowed.entries.length >= 1, '未验签请求不应消耗共享游戏日志配额')

  // Revoke alpha dedicated log key -> dedicated key stops working immediately
  revokeLogKey(app.db, 'alpha')
  await assert.rejects(
    remoteQuery({ origin: app.origin, keyPem: privPem(alphaLogKey), role: 'game', gameId: 'alpha' }),
    (e) => e.status === 403,
  )

  // Stranger key rejected 403
  await assert.rejects(
    remoteQuery({ origin: app.origin, keyPem: privPem(strangerKey), role: 'ops' }),
    (e) => e.status === 403,
  )

  // CLI end-to-end: keygen + pull + local
  const keyDir = join(dir, 'cli-keys')
  const gen = spawnSync(process.execPath, ['tools/logs.js', 'keygen', keyDir], { encoding: 'utf8' })
  assert.equal(gen.status, 0, gen.stderr)
  bindLogKey(app.db, 'beta', readFileSync(join(keyDir, 'public.pem'), 'utf8'))

  const cliPull = await execFileAsync(
    process.execPath,
    [
      'tools/logs.js',
      'pull',
      '--origin',
      app.origin,
      '--key',
      join(keyDir, 'private.pem'),
      '--role',
      'game',
      '--game',
      'beta',
      '--format',
      'jsonl',
    ],
    { encoding: 'utf8' },
  )
  const pulledLines = cliPull.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
  assert.equal(pulledLines.length, 1)
  assert.equal(pulledLines[0].event, 'beta_crash')

  const cliLocal = spawnSync(
    process.execPath,
    ['tools/logs.js', 'local', '--dir', app.logger.dir, '--game', 'beta', '--format', 'jsonl'],
    { encoding: 'utf8' },
  )
  assert.equal(cliLocal.status, 0, cliLocal.stderr)
  assert.match(cliLocal.stdout, /beta_crash/)

  // Tail loop preserves `since` across scan-budget catch-up cursors older than `since`
  const tailDir = join(dir, 'tail-since')
  const tailLogger = createLogger({ source: 'site', dir: tailDir, stdout: false })
  for (let i = 0; i < 6; i++) {
    tailLogger.info('system', 'old_evt_' + i, { ts: 1_700_000_000_000 + i * 1000 })
  }
  const sinceTs = 1_700_000_010_000
  for (let i = 0; i < 3; i++) {
    tailLogger.info('system', 'new_evt_' + i, { ts: sinceTs + i * 1000 })
  }
  const tailBase = { since: sinceTs, limit: 10 }
  let tailCursor
  const tailSeen = []
  for (let round = 0; round < 6; round++) {
    const q = buildTailQuery(tailBase, tailCursor)
    assert.equal(q.since, sinceTs, 'tail 推进游标时必须保留 since 起始时间过滤')
    const page = queryLogDir(tailDir, { ...q, maxScanLines: 2 })
    tailSeen.push(...page.entries)
    if (page.nextCursor && (page.entries.length || page.hasMore)) tailCursor = page.nextCursor
    if (!page.hasMore) break
  }
  assert.deepEqual(
    tailSeen.map((e) => e.event),
    ['new_evt_0', 'new_evt_1', 'new_evt_2'],
    '超过扫描预算分批追赶时不得输出早于 since 的历史日志',
  )
})

test('子游戏通用 SDK（sdk/log.js）行为、去重限流、动态级别及 Starter 同步一致性', async (t) => {
  // 1. Starter SDK files must be byte-for-byte identical to root sdk/
  const kit = '.agents/skills/nan-tabletop-integration/'
  for (const name of ['client.js', 'client.d.ts', 'driver.d.ts', 'log.js', 'log.d.ts']) {
    assert.deepEqual(
      readFileSync(join(kit, 'assets/starter/sdk', name)),
      readFileSync(join('sdk', name)),
      `Starter sdk/${name} 与根 sdk/${name} 必须逐字节一致`,
    )
  }

  // 2. Browser logger: local ring buffer, dedupe, throttle, redaction, dynamic remoteLevel
  const sent = []
  let configListener = null
  const fakeSdk = {
    log: async (entry) => {
      sent.push(entry)
      return { ok: true }
    },
    onLogConfig: (fn) => {
      configListener = fn
      return () => (configListener = null)
    },
  }
  const log = createGameLogger({
    sdk: fakeSdk,
    level: 'info',
    remoteLevel: 'warn',
    console: false,
    bufferSize: 5,
    maxRemotePerMin: 3,
  })
  log.info('boot', 'started', {
    token: 'secret-tok',
    ok: 1,
    longText: 'z'.repeat(150),
    context: { token: 'nested-secret', hand: ['ace'], keep: 'ok' },
  })
  assert.equal(sent.length, 0, '默认 info 不上传服务端')
  assert.equal(log.history()[0].detail.token, '[REDACTED]')
  assert.ok(log.history()[0].detail.longText.length <= 120, '浏览器 detail 截断应将省略号计入上限')
  assert.equal(log.history()[0].detail.context.includes('nested-secret'), false, '嵌套对象序列化前须脱敏')
  assert.equal(log.history()[0].detail.context.includes('ace'), false, '嵌套敏感键 hand 须脱敏')

  // Circular object and BigInt metadata must never throw synchronously from logger
  const cyclic = { label: 'loop' }
  cyclic.self = cyclic
  assert.doesNotThrow(() => log.warn('non_json', 'edge values', { elapsed: 12n, cyclic }))
  assert.equal(sent.length, 1)
  assert.equal(sent[0].detail.elapsed, '12n')
  assert.match(sent[0].detail.cyclic, /CIRCULAR/)

  log.warn('miss', 'missing sprite')
  log.warn('miss', 'missing sprite') // deduped within 60s
  assert.equal(sent.length, 2, '同内容 60 秒内去重')

  // Host dynamically promotes remoteLevel to 'info'
  configListener({ remoteLevel: 'info' })
  log.info('trace_a', 'now uploaded')
  log.info('trace_b', 'throttled by maxRemotePerMin=3')
  assert.equal(sent.length, 3, '受每分钟远端限流约束')

  // Ring buffer bounded to 5
  assert.equal(log.history().length, 5)
  assert.equal(log.exportJsonl().split('\n').length, 5)
  log.dispose()

  // 3. Rule logger sink + redaction + per-run cap
  const frames = []
  const rlog = createRuleLogger({ level: 'info', maxPerRun: 2, sink: (f) => frames.push(f) })
  rlog.debug('skip', 'nope')
  rlog.info('ev1', 'first', { cards: [1, 2], turn: 1 })
  rlog.warn('ev2', 'second')
  rlog.error('ev3', 'over cap')
  assert.equal(frames.length, 2)
  assert.equal(frames[0].meta.cards, '[REDACTED]')
  assert.equal(frames[0].meta.turn, 1)

  // 4. new-game.mjs starter template passes static checker
  const dir = makeTemp(t, 'nan-starter-log-')
  const gameDir = join(dir, 'demo-log-game')
  const created = spawnSync(process.execPath, [join(kit, 'scripts/new-game.mjs'), gameDir, 'demo-log-game'], {
    encoding: 'utf8',
  })
  assert.equal(created.status, 0, created.stderr)
  // Static check in starter directory (check.mjs checks imports including sdk/log.js)
  const check = spawnSync(process.execPath, [join(kit, 'scripts/check.mjs'), gameDir, 'demo-log-game', 'static'], {
    encoding: 'utf8',
  })
  assert.equal(check.status, 0, check.stderr)
})
