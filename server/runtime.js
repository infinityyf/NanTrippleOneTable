import { spawn } from 'node:child_process'
import { z } from 'zod'
import { ensure, Problem, hash } from './security.js'

const failure = () => new Problem(503, 'RULE_UNAVAILABLE', '此游戏的规则进程暂不可用')
const decision = z.strictObject({ action: z.record(z.string(), z.json()).nullable() })
const reply = z.union([
  z.strictObject({
    error: z.strictObject({ code: z.string().regex(/^[A-Z_]{2,40}$/), message: z.string().min(1).max(160) }),
  }),
  z.strictObject({
    voice: z.json().optional(),
    state: z.json(),
    views: z.array(z.json()).min(2).max(13),
    out: z.strictObject({
      running: z.literal(true).optional(),
      private: z.boolean().optional(),
      scores: z.array(z.int()).max(12).optional(),
    }),
  }),
])
const ruleLogFrame = z.strictObject({
  level: z.enum(['debug', 'info', 'warn', 'error']),
  event: z.string().regex(/^[a-zA-Z0-9_.-]{1,64}$/),
  msg: z.string().max(300).optional(),
  code: z.string().regex(/^[A-Z0-9_.-]{1,64}$/).optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
})
const NAN_LOG_PREFIX = 'NAN_LOG '
const MAX_STDERR_PROCESS_BYTES = 64 * 1024
const MAX_NAN_LOG_LINE = 4096
const MAX_RULE_LOGS_PER_CALL = 8
const MAX_NAN_LOG_ATTEMPTS_PER_CALL = 16
const MAX_STREAM_LOGS_PER_MIN = 30
const MAX_STREAM_ATTEMPTS_PER_MIN = 64
const MAX_STREAM_STDERR_BYTES_PER_MIN = 128 * 1024

function bounded(value, depth = 0) {
  if (depth > 48) throw failure()
  if (value && typeof value === 'object') for (const child of Object.values(value)) bounded(child, depth + 1)
}
function decode(data, req) {
  let result
  try {
    const raw = JSON.parse(data)
    bounded(raw)
    if (req.op === 'bot') {
      if (Buffer.byteLength(data) > 32768) {
        const e = failure()
        e.diagnostic = { reason: 'RULE_OUTPUT_LIMIT' }
        throw e
      }
      return decision.parse(raw)
    }
    result = reply.parse(raw)
  } catch (err) {
    const e = err instanceof Problem ? err : failure()
    if (!e.diagnostic) {
      e.diagnostic =
        err instanceof SyntaxError
          ? { reason: 'RULE_BAD_JSON' }
          : err?.issues
            ? { reason: 'RULE_BAD_SCHEMA', zodPaths: err.issues.slice(0, 6).map((i) => i.path.join('.')) }
            : { reason: 'RULE_BAD_OUTPUT' }
    }
    throw e
  }
  if (result.error) {
    const { code, message } = result.error
    throw new Problem(code === 'INVALID' ? 400 : 409, code, message)
  }
  ensure(result.views.length === req.seats.length + 1, 'BAD_PROJECTION', '缺少玩家视图', 502)
  ensure(
    req.op === 'act' ||
      (req.op === 'frame' && !result.out.private && !result.out.running) ||
      !Object.keys(result.out).length,
    'BAD_RESULTS',
    '无效开局结果',
    502,
  )
  return result
}

function createStreamQuota() {
  let windowUntil = Date.now() + 60000
  let windowCount = 0
  let windowAttempts = 0
  let windowBytes = 0
  let windowDropped = false
  function roll() {
    const now = Date.now()
    if (now >= windowUntil) {
      windowUntil = now + 60000
      windowCount = 0
      windowAttempts = 0
      windowBytes = 0
      windowDropped = false
    }
  }
  return {
    remainingBytes() {
      roll()
      return Math.max(0, MAX_STREAM_STDERR_BYTES_PER_MIN - windowBytes)
    },
    addBytes(n) {
      roll()
      windowBytes += n
      return windowBytes >= MAX_STREAM_STDERR_BYTES_PER_MIN
    },
    isExhausted() {
      roll()
      return windowCount >= MAX_STREAM_LOGS_PER_MIN || windowAttempts >= MAX_STREAM_ATTEMPTS_PER_MIN
    },
    takeAttempt() {
      roll()
      if (windowAttempts >= MAX_STREAM_ATTEMPTS_PER_MIN || windowCount >= MAX_STREAM_LOGS_PER_MIN) return false
      windowAttempts++
      return true
    },
    takeLog() {
      roll()
      if (windowCount >= MAX_STREAM_LOGS_PER_MIN) return false
      windowCount++
      return true
    },
    claimDropWarn() {
      roll()
      if (windowDropped) return false
      windowDropped = true
      return true
    },
  }
}

function createStderrCollector({ logger, getContext, streamQuota } = {}) {
  let lineBuf = ''
  let processedBytes = 0
  let rawBytes = 0
  let callCount = 0
  let callAttempts = 0
  let callDropped = false

  function markDropped(ctx, msg = '规则日志超出频率上限，已折叠') {
    if (streamQuota) {
      if (!streamQuota.claimDropWarn()) return
    } else {
      if (callDropped) return
      callDropped = true
    }
    logger?.warn('rule', 'rule_log_dropped', {
      scope: 'game',
      gameId: ctx.gameId,
      version: ctx.version,
      matchId: ctx.matchId,
      op: ctx.op,
      code: 'RULE_LOG_RATE_LIMIT',
      msg,
    })
  }

  function emitStructured(line) {
    if (!logger) return
    const ctx = getContext?.() ?? {}
    if (streamQuota) {
      if (streamQuota.isExhausted()) {
        markDropped(ctx)
        return
      }
      if (line.length > MAX_NAN_LOG_LINE || !streamQuota.takeAttempt()) {
        markDropped(ctx)
        return
      }
    } else {
      if (callDropped) return
      if (
        line.length > MAX_NAN_LOG_LINE ||
        callCount >= MAX_RULE_LOGS_PER_CALL ||
        callAttempts >= MAX_NAN_LOG_ATTEMPTS_PER_CALL
      ) {
        markDropped(ctx)
        return
      }
      callAttempts++
    }
    let parsed
    try {
      parsed = ruleLogFrame.parse(JSON.parse(line.slice(NAN_LOG_PREFIX.length)))
    } catch {
      return
    }
    if (parsed.level === 'debug') return
    if (streamQuota) {
      if (!streamQuota.takeLog()) {
        markDropped(ctx)
        return
      }
    } else {
      callCount++
    }
    logger.write(parsed.level, 'rule', parsed.event, {
      scope: 'game',
      gameId: ctx.gameId,
      version: ctx.version,
      matchId: ctx.matchId,
      op: ctx.op,
      code: parsed.code,
      msg: parsed.msg,
      meta: parsed.meta,
    })
  }

  function countRaw(line) {
    if (!line) return
    rawBytes += Buffer.byteLength(line) + 1
  }

  return {
    resetCall() {
      rawBytes = 0
      if (!streamQuota) {
        lineBuf = ''
        processedBytes = 0
        callCount = 0
        callAttempts = 0
        callDropped = false
      }
    },
    push(part) {
      const remaining = streamQuota ? streamQuota.remainingBytes() : MAX_STDERR_PROCESS_BYTES - processedBytes
      if (remaining <= 0) {
        rawBytes += part.length
        lineBuf = ''
        return
      }
      const chunk = part.length > remaining ? part.subarray(0, remaining) : part
      const capped = streamQuota ? streamQuota.addBytes(chunk.length) : (processedBytes += chunk.length) >= MAX_STDERR_PROCESS_BYTES
      if (part.length > chunk.length) rawBytes += part.length - chunk.length
      if (lineBuf.length > 16384) lineBuf = lineBuf.slice(-4096)
      lineBuf += chunk.toString('utf8')
      let idx
      while ((idx = lineBuf.indexOf('\n')) !== -1) {
        const line = lineBuf.slice(0, idx).replace(/\r$/, '')
        lineBuf = lineBuf.slice(idx + 1)
        if (line.startsWith(NAN_LOG_PREFIX)) emitStructured(line)
        else countRaw(line)
      }
      if (capped) {
        lineBuf = ''
        markDropped(getContext?.() ?? {}, '规则 stderr 输出超出处理上限，已停止解析')
      }
    },
    flushBytes() {
      if (lineBuf) {
        const tail = lineBuf.replace(/\r$/, '')
        lineBuf = ''
        if (tail.startsWith(NAN_LOG_PREFIX)) emitStructured(tail)
        else countRaw(tail)
      }
      return rawBytes
    },
  }
}

function runner(mode, live = false) {
  const args = ['--permission', '--max-old-space-size=64', '--input-type=module', '-']
  let command = process.execPath
  let env =
    process.platform === 'win32'
      ? {
          SystemRoot: process.env.SystemRoot,
          ...Object.fromEntries(
            'HOMEDRIVE HOMEPATH LOGONSERVER PATH SYSTEMDRIVE TEMP USERDOMAIN USERNAME USERPROFILE WINDIR'
              .split(' ')
              .map((k) => [k, '']),
          ),
        }
      : {}
  if (mode === 'docker') {
    command = 'docker'
    env = process.env
    args.unshift(
      'run',
      '--rm',
      '--pull=never',
      '--network=none',
      '--user=1000:1000',
      '--read-only',
      '--cap-drop=ALL',
      '--security-opt=no-new-privileges',
      '--pids-limit=32',
      '--memory=192m',
      '--cpus=0.75',
      '-i',
      'node:24.13.0-bookworm-slim',
      'timeout',
      '-s',
      'KILL',
      live ? '1800' : '3',
      'node',
    )
  } else if (mode !== 'local') throw failure()
  return { args, command, env }
}

export function execute(worker, req, { timeout = 3500, mode = 'local', logger, context } = {}) {
  const { args, command, env } = runner(mode)
  const started = performance.now()
  const stderr = createStderrCollector({ logger, getContext: () => ({ ...context, op: req.op }) })
  // No filesystem grants, inherited secrets, open DB handles, request headers or player IDs.
  const source = 'globalThis.nanInput=JSON.parse(' + JSON.stringify(JSON.stringify(req)) + ');\n' + worker
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], env, windowsHide: true })
    const chunks = []
    let size = 0,
      done = false
    const timer = setTimeout(() => fail('RULE_TIMEOUT'), timeout)
    function logFailure(reason, extra = {}) {
      if (!logger) return
      const stderrBytes = stderr.flushBytes()
      logger.error('rule', 'worker_failed', {
        scope: 'game',
        gameId: context?.gameId,
        version: context?.version,
        matchId: context?.matchId,
        op: req.op,
        code: reason,
        status: 503,
        ms: performance.now() - started,
        msg: '规则进程执行失败',
        meta: {
          reason,
          ...extra,
          ...(stderrBytes ? { stderrBytes } : {}),
        },
      })
    }
    function fail(reason = 'RULE_UNAVAILABLE', extra = {}) {
      if (done) return
      done = true
      clearTimeout(timer)
      child.kill('SIGKILL')
      logFailure(reason, extra)
      reject(failure())
    }
    child.on('error', (err) => fail('RULE_SPAWN_ERROR', { errCode: err?.code }))
    child.stdin.on('error', () => fail('RULE_STDIN_ERROR'))
    child.stdout.on('error', () => fail('RULE_STDOUT_ERROR'))
    child.stderr.on('error', () => {})
    child.stderr.on('data', (part) => stderr.push(part))
    child.stdout.on('data', (part) => {
      size += part.length
      if (size > 2 * 1024 * 1024) fail('RULE_OUTPUT_LIMIT', { bytes: size })
      else chunks.push(part)
    })
    child.on('close', (code, signal) => {
      if (done) return
      if (code !== 0) return fail('RULE_EXIT', { exitCode: code, signal })
      clearTimeout(timer)
      done = true
      stderr.flushBytes()
      const ms = performance.now() - started
      try {
        const out = decode(Buffer.concat(chunks).toString('utf8'), req)
        if (logger && ms >= logger.slowRuleMs) {
          logger.warn('rule', 'slow_rule', {
            scope: 'game',
            gameId: context?.gameId,
            version: context?.version,
            matchId: context?.matchId,
            op: req.op,
            ms,
            msg: '规则执行耗时过长',
          })
        }
        resolve(out)
      } catch (e) {
        if (logger && !(e instanceof Problem && e.status < 500)) {
          logFailure(e.diagnostic?.reason ?? e.code ?? 'RULE_BAD_OUTPUT', {
            ...(e.diagnostic?.zodPaths ? { zodPaths: e.diagnostic.zodPaths } : {}),
          })
        }
        reject(e)
      }
    })
    child.stdin.end(source)
  })
}

// Keep a single isolated child per live match and release digest. No handles
// or identities cross the process boundary. A stalled child cannot block the DB.
const bootstrap = `
import {createInterface} from 'node:readline'
let ready=false,previous
for await (const line of createInterface({input:process.stdin})) {
 if(!ready){
   globalThis.nanInput={op:'stream'}
   await import('data:text/javascript;base64,'+line)
   ready=true
 } else {
   // A reference is valid only within this stream and only for the immediately
   // preceding, fully serialized reply. Parse fresh objects for every call.
   const request=JSON.parse(line)
   if(request.reuse===true)request.input.state=JSON.parse(previous).state
   else if(request.serialized!==undefined)request.input.state=JSON.parse(request.serialized)
   previous=JSON.stringify(globalThis.nanFrame(request.input))
   process.stdout.write(previous+'\\n')
 }
}`
export function stream(worker, { mode = 'local', timeout = 3500, logger, context } = {}, onExit = () => {}) {
  const { command, args, env } = runner(mode, true)
  args.splice(-1, 1, '-e', bootstrap)
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], env, windowsHide: true })
  let pending,
    lastState,
    dead = false,
    timer
  const streamQuota = createStreamQuota()
  const stderr = createStderrCollector({
    logger,
    getContext: () => ({ ...context, op: pending?.req?.op ?? 'stream' }),
    streamQuota,
  })
  function close(reason, extra = {}) {
    if (dead) return
    dead = true
    lastState = null
    clearTimeout(timer)
    onExit()
    child.kill('SIGKILL')
    const stderrBytes = stderr.flushBytes()
    if (pending && logger && reason) {
      logger.error('rule', 'worker_failed', {
        scope: 'game',
        gameId: context?.gameId,
        version: context?.version,
        matchId: context?.matchId,
        op: pending.req.op,
        code: reason,
        status: 503,
        ms: performance.now() - pending.started,
        msg: '实时规则进程异常中断',
        meta: {
          reason,
          ...extra,
          ...(stderrBytes ? { stderrBytes } : {}),
        },
      })
    }
    pending?.reject(failure())
    pending = null
  }
  child.on('error', (err) => close('RULE_SPAWN_ERROR', { errCode: err?.code }))
  child.on('close', (code, signal) => close(code ? 'RULE_EXIT' : 'RULE_STREAM_BROKEN', { exitCode: code, signal }))
  child.stdin.on('error', () => close('RULE_STDIN_ERROR'))
  child.stderr.on('error', () => {})
  child.stderr.on('data', (part) => stderr.push(part))
  child.stdout.on('error', () => close('RULE_STDOUT_ERROR')).on('data', (part) => {
    if (!pending) return close('RULE_STREAM_BROKEN')
    if ((pending.size += part.length) > 2 * 1024 * 1024) return close('RULE_OUTPUT_LIMIT', { bytes: pending.size })
    pending.chunks.push(part)
    if (!part.includes(10)) return
    const { resolve, reject, req, chunks, size: pendingBytes, started } = pending
    pending = null
    clearTimeout(timer)
    timer = setTimeout(() => close(), 4000).unref()
    const ms = performance.now() - started
    try {
      const data = Buffer.concat(chunks).toString('utf8')
      const result = decode(data, req)
      if (logger) {
        const threshold = req.op === 'frame' ? logger.slowFrameMs : logger.slowRuleMs
        if (ms >= threshold) {
          logger.warn('rule', 'slow_rule', {
            scope: 'game',
            gameId: context?.gameId,
            version: context?.version,
            matchId: context?.matchId,
            op: req.op,
            ms,
            msg: req.op === 'frame' ? '实时帧规则计算耗时过长' : '规则执行耗时过长',
          })
        }
      }
      // The database is authoritative on retries and after a worker restart.
      // Only reuse a bounded, unchanged state at the start of the wire reply.
      // A different key order or any normalization simply forces a full transfer.
      const serialized = req.op === 'frame' && pendingBytes >= 4096 ? JSON.stringify(result.state) : null
      lastState =
        serialized &&
        serialized.length >= 4096 &&
        serialized.length <= 524288 &&
        pendingBytes <= serialized.length * 4 &&
        data.startsWith('{"state":' + serialized + ',')
          ? serialized
          : null
      resolve(result)
    } catch (e) {
      if (logger && !(e instanceof Problem && e.status < 500)) {
        const stderrBytes = stderr.flushBytes()
        logger.error('rule', 'worker_failed', {
          scope: 'game',
          gameId: context?.gameId,
          version: context?.version,
          matchId: context?.matchId,
          op: req.op,
          code: e.diagnostic?.reason ?? e.code ?? 'RULE_BAD_OUTPUT',
          status: 503,
          ms,
          msg: '实时规则输出校验失败',
          meta: {
            reason: e.diagnostic?.reason ?? e.code ?? 'RULE_BAD_OUTPUT',
            ...(e.diagnostic?.zodPaths ? { zodPaths: e.diagnostic.zodPaths } : {}),
            ...(stderrBytes ? { stderrBytes } : {}),
          },
        })
      }
      reject(e)
      close()
    }
  })
  child.stdin.write(Buffer.from(worker).toString('base64') + '\n')
  return {
    close: () => close(),
    get inputBytes() {
      return child.stdin.bytesWritten
    },
    get busy() {
      return !!pending
    },
    run(req, serialized) {
      return new Promise((resolve, reject) => {
        if (dead || pending) return reject(failure())
        stderr.resetCall()
        pending = { resolve, reject, req, chunks: [], size: 0, started: performance.now() }
        clearTimeout(timer)
        timer = setTimeout(() => close('RULE_TIMEOUT'), timeout)
        const reuse =
          !!lastState && req.op === 'frame' && (serialized ?? JSON.stringify(req.state)) === lastState
        const input = reuse ? { ...req, state: null } : req
        child.stdin.write(
          JSON.stringify({
            reuse,
            input,
            serialized: reuse ? undefined : serialized,
          }) + '\n',
        )
      })
    },
  }
}

// A rules request aborts the initial transaction. After the worker returns we re-run all
// guards and compare the entire input, including hidden moves which don't advance window.
class Pending {
  constructor(id, version, match, key, worker, input, scope, serialized) {
    Object.assign(this, { id, version, match, key, worker, input, scope, serialized })
  }
}
export function createRuntime(
  db,
  { mode = process.env.NAN_RUNNER || 'local', timeout, run = execute, logger } = {},
) {
  const running = new Map()
  const pool = new Map()
  function frame(job) {
    if (!pool.has(job.scope)) {
      if (pool.size >= 12) {
        const idle = Array.from(pool.values()).find((p) => !p.busy)
        ensure(idle, 'RULE_BUSY', '实时服务繁忙', 429)
        idle.close()
      }
      pool.set(
        job.scope,
        stream(
          job.worker,
          { mode, timeout, logger, context: { gameId: job.id, version: job.version, matchId: job.match } },
          () => pool.delete(job.scope),
        ),
      )
    }
    return pool.get(job.scope).run(job.input, job.serialized)
  }
  transact.close = () => {
    for (const p of pool.values()) p.close()
  }
  transact.release = (match) => {
    for (const [scope, child] of pool) if (scope.startsWith(match)) child.close()
  }
  return transact
  async function transact(fn) {
    const cached = new Map()
    let generation
    for (let attempt = 0; attempt <= 12; attempt++) {
      try {
        return db.transaction(() =>
          fn((g, input, match, serialized) => {
            const row = db.one(
              'SELECT e.paused,r.digest,o.revision FROM engines e JOIN releases r USING(game,version) JOIN game_ops o ON o.game=e.game WHERE e.game=? AND e.version=?',
              g.id,
              g.version,
            )
            ensure(row && !row.paused, 'RULE_UNAVAILABLE', '该版本规则服务已暂停或未安装', 503)
            if (generation !== undefined && generation !== row.revision) {
              // Only a chain of atomic preserve transitions may cross an in-flight computation.
              // Setup re-runs against the new version via the digest-bound cache key below.
              const n = db.one(`SELECT count(DISTINCT revision) n FROM deployment_events
                WHERE game=? AND revision>? AND revision<=? AND kind IN ('maintain','promote','rollback')
                AND json_extract(details,'$.input.preserve')=1`, g.id, generation, row.revision).n
              if (row.revision > generation && n === row.revision - generation) generation = row.revision
            }
            generation ??= row.revision
            ensure(generation === row.revision, 'RELEASE_CHANGED', '维护状态已变化，请刷新')
            const key = hash(JSON.stringify([g.id, g.version, row.digest, match, input, serialized]))
            if (cached.has(key)) return cached.get(key)
            ensure((running.get(g.id) ?? 0) < 4, 'RULE_BUSY', '这款游戏正在处理其他请求，请稍后重试', 429)
            const scope = match && match + row.digest
            // The stream already holds the immutable worker for this exact match
            // and release. Still recheck revision, paused state and input on every try.
            const worker =
              scope && run === execute && pool.has(scope)
                ? null
                : db.one('SELECT worker FROM engines WHERE game=? AND version=?', g.id, g.version).worker
            // Keep alternate runners on the same decoded contract.
            if (serialized !== undefined && (!scope || run !== execute)) {
              input = { ...input, state: JSON.parse(serialized) }
              serialized = undefined
            }
            throw new Pending(g.id, g.version, match, key, worker, input, scope, serialized)
          }),
        )
      } catch (job) {
        if (!(job instanceof Pending)) throw job
        running.set(job.id, (running.get(job.id) ?? 0) + 1)
        try {
          cached.set(
            job.key,
            await (job.scope && run === execute
              ? frame(job)
              : run(job.worker, job.input, {
                  mode,
                  timeout,
                  logger,
                  context: { gameId: job.id, version: job.version, matchId: job.match },
                })),
          )
        } finally {
          const left = running.get(job.id) - 1
          if (left) running.set(job.id, left)
          else running.delete(job.id)
        }
      }
    }
    throw new Problem(409, 'STATE_CHANGED', '局面已变化，请刷新')
  }
}
