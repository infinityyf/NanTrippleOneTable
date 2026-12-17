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
      if (Buffer.byteLength(data) > 32768) throw failure()
      return decision.parse(raw)
    }
    result = reply.parse(raw)
  } catch {
    throw failure()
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

export function execute(worker, req, { timeout = 3500, mode = 'local' } = {}) {
  const { args, command, env } = runner(mode)
  // No filesystem grants, inherited secrets, open DB handles, request headers or player IDs.
  const source = 'globalThis.nanInput=JSON.parse(' + JSON.stringify(JSON.stringify(req)) + ');\n' + worker
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'ignore'], env, windowsHide: true })
    const chunks = []
    let size = 0,
      done = false
    const timer = setTimeout(fail, timeout)
    function fail() {
      if (done) return
      done = true
      clearTimeout(timer)
      child.kill('SIGKILL')
      reject(failure())
    }
    child.on('error', fail)
    child.stdin.on('error', fail)
    child.stdout.on('error', fail)
    child.stdout.on('data', (part) => {
      size += part.length
      if (size > 2 * 1024 * 1024) fail()
      else chunks.push(part)
    })
    child.on('close', (code) => {
      if (done) return
      if (code !== 0) return fail()
      clearTimeout(timer)
      done = true
      try {
        resolve(decode(Buffer.concat(chunks).toString('utf8'), req))
      } catch (e) {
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
export function stream(worker, { mode = 'local', timeout = 3500 } = {}, onExit = () => {}) {
  const { command, args, env } = runner(mode, true)
  args.splice(-1, 1, '-e', bootstrap)
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'ignore'], env, windowsHide: true })
  let pending,
    lastState,
    dead = false,
    timer
  function close() {
    if (dead) return
    dead = true
    lastState = null
    clearTimeout(timer)
    onExit()
    child.kill('SIGKILL')
    pending?.reject(failure())
    pending = null
  }
  child.on('error', close).on('close', close)
  child.stdin.on('error', close)
  child.stdout.on('error', close).on('data', (part) => {
    if (!pending || (pending.size += part.length) > 2 * 1024 * 1024) return close()
    pending.chunks.push(part)
    if (!part.includes(10)) return
    const { resolve, reject, req, chunks, size: pendingBytes } = pending
    pending = null
    clearTimeout(timer)
    timer = setTimeout(close, 4000).unref()
    try {
      const data = Buffer.concat(chunks).toString('utf8')
      const result = decode(data, req)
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
      reject(e)
      close()
    }
  })
  child.stdin.write(Buffer.from(worker).toString('base64') + '\n')
  return {
    close,
    get inputBytes() {
      return child.stdin.bytesWritten
    },
    get busy() {
      return !!pending
    },
    run(req, serialized) {
      return new Promise((resolve, reject) => {
        if (dead || pending) return reject(failure())
        pending = { resolve, reject, req, chunks: [], size: 0 }
        clearTimeout(timer)
        timer = setTimeout(close, timeout)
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
  constructor(id, key, worker, input, scope, serialized) {
    Object.assign(this, { id, key, worker, input, scope, serialized })
  }
}
export function createRuntime(db, { mode = process.env.NAN_RUNNER || 'local', timeout, run = execute } = {}) {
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
        stream(job.worker, { mode, timeout }, () => pool.delete(job.scope)),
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
            throw new Pending(g.id, key, worker, input, scope, serialized)
          }),
        )
      } catch (job) {
        if (!(job instanceof Pending)) throw job
        running.set(job.id, (running.get(job.id) ?? 0) + 1)
        try {
          cached.set(
            job.key,
            await (job.scope && run === execute ? frame(job) : run(job.worker, job.input, { mode, timeout })),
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
