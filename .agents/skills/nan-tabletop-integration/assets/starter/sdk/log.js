// NanTrippleOne Universal Sub-Game Logger v1 (zero-dependency, isomorphic browser + rule worker).
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 }
const REDACT_KEY =
  /(pass(word)?|cookie|token|secret|auth(orization)?|session|private|state|views|hand|cards|key|sig(nature)?|credential)/i
const KINDS = new Set(['error', 'unhandledrejection', 'sdk', 'network', 'render', 'custom'])

function clean(value, max = 300, allowNewlines = false) {
  if (value === undefined || value === null) return ''
  let text = String(value)
  text = allowNewlines
    ? text.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ')
    : text.replace(/[\x00-\x1f\x7f]/g, ' ')
  if (text.length <= max) return text
  return max <= 1 ? text.slice(0, max) : text.slice(0, max - 1) + '…'
}

function safeId(value, max = 48, pattern = /^[a-zA-Z0-9_.-]+$/) {
  const s = clean(value, max).trim()
  if (!s) return undefined
  return pattern.test(s) ? s : s.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, max) || undefined
}

function sanitizeNested(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value)
  if (typeof value === 'bigint') return value.toString() + 'n'
  if (typeof value === 'string') return clean(value, 256, true)
  if (value instanceof Error) {
    return {
      name: clean(value.name, 64),
      ...(value.code ? { code: clean(value.code, 48) } : {}),
      message: clean(value.message, 256),
    }
  }
  if (typeof value === 'object') {
    if (seen.has(value)) return '[CIRCULAR]'
    if (depth >= 2) return '[DEPTH_LIMIT]'
    seen.add(value)
    try {
      if (Array.isArray(value)) return value.slice(0, 12).map((item) => sanitizeNested(item, depth + 1, seen))
      const out = {}
      let count = 0
      for (const [rawKey, rawVal] of Object.entries(value)) {
        if (rawVal === undefined) continue
        if (++count > 16) break
        const key = clean(rawKey, 48)
        if (!key) continue
        out[key] = REDACT_KEY.test(key) ? '[REDACTED]' : sanitizeNested(rawVal, depth + 1, seen)
      }
      return out
    } finally {
      seen.delete(value)
    }
  }
  return clean(value, 128)
}

function safeStringify(value) {
  try {
    return JSON.stringify(sanitizeNested(value, 0))
  } catch {
    return '[UNSERIALIZABLE]'
  }
}

function sanitizeDetail(input) {
  if (!input || typeof input !== 'object') return undefined
  const out = {}
  let count = 0
  for (const [rawKey, rawVal] of Object.entries(input)) {
    if (rawVal === undefined) continue
    if (count >= 8) break
    const key = safeId(rawKey, 32)
    if (!key) continue
    if (REDACT_KEY.test(key)) {
      out[key] = '[REDACTED]'
      count++
      continue
    }
    if (rawVal === null || typeof rawVal === 'boolean') out[key] = rawVal
    else if (typeof rawVal === 'number') out[key] = Number.isFinite(rawVal) ? rawVal : String(rawVal)
    else if (typeof rawVal === 'bigint') out[key] = clean(rawVal.toString() + 'n', 120)
    else if (typeof rawVal === 'string') out[key] = clean(rawVal, 120)
    else out[key] = clean(safeStringify(rawVal), 120)
    count++
  }
  return count ? out : undefined
}

function sanitizeRuleMeta(value) {
  if (!value || typeof value !== 'object') return undefined
  const cleaned = sanitizeNested(value, 0)
  return cleaned && typeof cleaned === 'object' && Object.keys(cleaned).length ? cleaned : undefined
}

function normalize(event, msgOrMeta, maybeMeta, baseMeta) {
  const safeEvent = safeId(event, 48) ?? 'log'
  let message = ''
  let code
  let stack
  let kind = 'custom'
  let meta = baseMeta ? { ...baseMeta } : {}

  if (msgOrMeta instanceof Error) {
    message = clean(msgOrMeta.message || msgOrMeta.name || safeEvent, 300)
    code = safeId(msgOrMeta.code, 48, /^[A-Z0-9_.-]+$/)
    stack = msgOrMeta.stack ? clean(msgOrMeta.stack, 1500, true) : undefined
    kind = 'error'
    if (maybeMeta && typeof maybeMeta === 'object') Object.assign(meta, maybeMeta)
  } else if (typeof msgOrMeta === 'string') {
    message = clean(msgOrMeta, 300)
    if (maybeMeta && typeof maybeMeta === 'object') Object.assign(meta, maybeMeta)
  } else if (msgOrMeta && typeof msgOrMeta === 'object') {
    Object.assign(meta, msgOrMeta)
  }

  if (meta.code && !code) code = safeId(String(meta.code).toUpperCase(), 48, /^[A-Z0-9_.-]+$/)
  if (meta.kind && KINDS.has(meta.kind)) kind = meta.kind
  if (meta.stack && !stack && typeof meta.stack === 'string') stack = clean(meta.stack, 1500, true)
  const { code: _c, kind: _k, stack: _s, ...rest } = meta
  return { event: safeEvent, message: message || safeEvent, code, kind, stack, meta: rest }
}

export function createGameLogger({
  sdk = null,
  level = 'info',
  remoteLevel = 'warn',
  captureGlobal = false,
  bufferSize = 100,
  console: useConsole = true,
  maxRemotePerMin = 10,
  dedupeMs = 60000,
} = {}) {
  let localRank = LEVELS[level] ?? LEVELS.info
  let remoteRank = LEVELS[remoteLevel] ?? LEVELS.warn
  const buffer = []
  const dedupe = new Map()
  const remoteTimestamps = []

  function shouldSendRemote(lvl, key, now) {
    if (!sdk || typeof sdk.log !== 'function') return false
    const rank = LEVELS[lvl] ?? 0
    if (lvl === 'debug' || rank < remoteRank) return false
    const prev = dedupe.get(key)
    if (prev && now - prev < dedupeMs) return false
    while (remoteTimestamps.length && now - remoteTimestamps[0] >= 60000) remoteTimestamps.shift()
    if (remoteTimestamps.length >= maxRemotePerMin) return false
    dedupe.set(key, now)
    if (dedupe.size > 128) {
      for (const [k, ts] of dedupe) if (now - ts >= dedupeMs) dedupe.delete(k)
    }
    remoteTimestamps.push(now)
    return true
  }

  function emit(lvl, event, msgOrMeta, maybeMeta, baseMeta) {
    const rank = LEVELS[lvl] ?? LEVELS.info
    const now = Date.now()
    const item = normalize(event, msgOrMeta, maybeMeta, baseMeta)
    const detail = sanitizeDetail(item.meta)
    const record = {
      ts: now,
      level: lvl,
      kind: item.kind,
      event: item.event,
      ...(item.code ? { code: item.code } : {}),
      message: item.message,
      ...(item.stack ? { stack: item.stack } : {}),
      ...(detail ? { detail } : {}),
    }

    if (rank >= localRank) {
      buffer.push(record)
      if (buffer.length > bufferSize) buffer.splice(0, buffer.length - bufferSize)
      if (useConsole && typeof globalThis.console === 'object') {
        const fn =
          lvl === 'error'
            ? globalThis.console.error
            : lvl === 'warn'
              ? globalThis.console.warn
              : lvl === 'debug'
                ? globalThis.console.debug
                : globalThis.console.info
        try {
          fn?.(`[nan:${item.event}]`, item.message, ...(detail ? [detail] : []))
        } catch {
          /* ignore console errors */
        }
      }
    }

    const dedupeKey = `${lvl}|${item.event}|${item.code ?? ''}|${item.message}`
    if (shouldSendRemote(lvl, dedupeKey, now)) {
      Promise.resolve(
        sdk.log({
          level: lvl,
          kind: item.kind,
          event: item.event,
          ...(item.code ? { code: item.code } : {}),
          message: item.message,
          ...(item.stack ? { stack: item.stack } : {}),
          ...(detail ? { detail } : {}),
        }),
      ).catch(() => {})
    }
    return record
  }

  const unsubConfig = sdk?.onLogConfig?.((cfg) => {
    if (cfg?.remoteLevel && Object.hasOwn(LEVELS, cfg.remoteLevel)) remoteRank = LEVELS[cfg.remoteLevel]
  })

  let onError, onRejection
  if (captureGlobal && typeof globalThis.addEventListener === 'function') {
    onError = (ev) => {
      const err = ev?.error instanceof Error ? ev.error : null
      emit('error', 'uncaught_error', err ?? clean(ev?.message || 'Uncaught script error', 300), {
        kind: 'error',
        ...(ev?.filename ? { file: clean(ev.filename, 120) } : {}),
        ...(ev?.lineno ? { line: ev.lineno } : {}),
      })
    }
    onRejection = (ev) => {
      const reason = ev?.reason
      const err = reason instanceof Error ? reason : null
      emit('error', 'unhandled_rejection', err ?? clean(reason || 'Unhandled promise rejection', 300), {
        kind: 'unhandledrejection',
      })
    }
    globalThis.addEventListener('error', onError)
    globalThis.addEventListener('unhandledrejection', onRejection)
  }

  function make(baseMeta) {
    return {
      debug: (event, msgOrMeta, meta) => emit('debug', event, msgOrMeta, meta, baseMeta),
      info: (event, msgOrMeta, meta) => emit('info', event, msgOrMeta, meta, baseMeta),
      warn: (event, msgOrMeta, meta) => emit('warn', event, msgOrMeta, meta, baseMeta),
      error: (event, msgOrMeta, meta) => emit('error', event, msgOrMeta, meta, baseMeta),
      child: (extra) => make({ ...(baseMeta ?? {}), ...(extra ?? {}) }),
      setLevel(next) {
        if (Object.hasOwn(LEVELS, next)) localRank = LEVELS[next]
      },
      setRemoteLevel(next) {
        if (Object.hasOwn(LEVELS, next)) remoteRank = LEVELS[next]
      },
      history: () => buffer.slice(),
      exportJsonl: () => buffer.map((r) => JSON.stringify(r)).join('\n'),
      dispose() {
        unsubConfig?.()
        if (onError && typeof globalThis.removeEventListener === 'function') {
          globalThis.removeEventListener('error', onError)
          globalThis.removeEventListener('unhandledrejection', onRejection)
        }
      },
    }
  }

  return make(null)
}

export function createRuleLogger({ level, sink, maxPerRun = 8 } = {}) {
  const env = globalThis.process?.env ?? {}
  const resolvedLevel =
    level ??
    env.NAN_RULE_LOG_LEVEL ??
    (env.NODE_TEST_CONTEXT ? 'silent' : globalThis.nanInput !== undefined ? 'info' : 'debug')
  const minRank = LEVELS[resolvedLevel] ?? LEVELS.info
  let emitted = 0

  function emit(lvl, event, msgOrMeta, maybeMeta, baseMeta) {
    const rank = LEVELS[lvl] ?? LEVELS.info
    if (rank < minRank) return null
    if (emitted >= maxPerRun) return null
    emitted++
    const item = normalize(event, msgOrMeta, maybeMeta, baseMeta)
    const meta = sanitizeRuleMeta({
      ...item.meta,
      ...(item.stack ? { stack: clean(item.stack, 512, true) } : {}),
    })
    const frame = {
      level: lvl,
      event: item.event,
      ...(item.code ? { code: item.code } : {}),
      ...(item.message ? { msg: clean(item.message, 300) } : {}),
      ...(meta && Object.keys(meta).length ? { meta } : {}),
    }
    const MAX_FRAME_CHARS = 4096
    let serialized = 'NAN_LOG ' + JSON.stringify(frame)
    if (serialized.length > MAX_FRAME_CHARS && frame.meta) {
      frame.meta = { _truncated: true }
      serialized = 'NAN_LOG ' + JSON.stringify(frame)
    }
    if (serialized.length > MAX_FRAME_CHARS && frame.msg) {
      frame.msg = clean(frame.msg, 120)
      serialized = 'NAN_LOG ' + JSON.stringify(frame)
    }
    if (typeof sink === 'function') {
      sink(frame)
    } else if (typeof globalThis.process?.stderr?.write === 'function') {
      try {
        globalThis.process.stderr.write(serialized + '\n')
      } catch {
        /* never fail rule execution due to logging */
      }
    }
    return frame
  }

  function make(baseMeta) {
    return {
      debug: (event, msgOrMeta, meta) => emit('debug', event, msgOrMeta, meta, baseMeta),
      info: (event, msgOrMeta, meta) => emit('info', event, msgOrMeta, meta, baseMeta),
      warn: (event, msgOrMeta, meta) => emit('warn', event, msgOrMeta, meta, baseMeta),
      error: (event, msgOrMeta, meta) => emit('error', event, msgOrMeta, meta, baseMeta),
      child: (extra) => make({ ...(baseMeta ?? {}), ...(extra ?? {}) }),
      reset() {
        emitted = 0
      },
    }
  }

  return make(null)
}
