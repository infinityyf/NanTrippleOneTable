import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  statSync,
  unlinkSync,
} from 'node:fs'
import { join, resolve } from 'node:path'

export const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 }
export const CATEGORIES = new Set(['system', 'http', 'ws', 'voice', 'rule', 'bot', 'room', 'delivery', 'client'])
export const GAME_CATEGORIES = new Set(['rule', 'bot', 'delivery', 'client'])

const REDACT_KEY =
  /(pass(word)?|cookie|token|secret|auth(orization)?|session|private|state|views|hand|cards|key|sig(nature)?|credential)/i
const FILE_RE = /^(site|delivery)-(\d{4}-\d{2}-\d{2})\.(\d{4,})\.jsonl$/
const MAX_SCAN_BYTES = 25 * 1024 * 1024
const MAX_SCAN_LINES = 50000
const PID_TAG = process.pid.toString(16).padStart(4, '0')

export function cleanText(value, max = 300, allowNewlines = false) {
  if (value === undefined || value === null) return ''
  let text = String(value)
  text = allowNewlines
    ? text.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ')
    : text.replace(/[\x00-\x1f\x7f]/g, ' ')
  if (text.length <= max) return text
  return max <= 1 ? text.slice(0, max) : text.slice(0, max - 1) + '…'
}

function sanitizeValue(value, depth = 0) {
  if (value === null || value === undefined) return value
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value)
  if (typeof value === 'string') return cleanText(value, 1024, true)
  if (value instanceof Error) {
    return {
      name: cleanText(value.name, 64),
      ...(value.code ? { code: cleanText(value.code, 64) } : {}),
      message: cleanText(value.message, 300),
      ...(value.stack
        ? {
            stack: cleanText(
              value.stack
                .split('\n')
                .slice(0, 8)
                .join('\n'),
              1024,
              true,
            ),
          }
        : {}),
    }
  }
  if (depth >= 3) return '[DEPTH_LIMIT]'
  if (Array.isArray(value)) return value.slice(0, 24).map((item) => sanitizeValue(item, depth + 1))
  if (typeof value === 'object') {
    const out = {}
    let count = 0
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue
      if (++count > 24) {
        out._more = true
        break
      }
      const key = cleanText(k, 64)
      if (!key) continue
      out[key] = REDACT_KEY.test(key) ? '[REDACTED]' : sanitizeValue(v, depth + 1)
    }
    return out
  }
  return cleanText(value, 256)
}

export function sanitizeMeta(meta) {
  if (!meta || typeof meta !== 'object') return undefined
  const cleaned = sanitizeValue(meta, 0)
  if (!cleaned || typeof cleaned !== 'object' || !Object.keys(cleaned).length) return undefined
  const serialized = JSON.stringify(cleaned)
  if (Buffer.byteLength(serialized) <= 4096) return cleaned
  return { _truncated: true, keys: Object.keys(cleaned).slice(0, 16) }
}

function dayOf(ts) {
  return new Date(ts).toISOString().slice(0, 10)
}

function encodeCursor(entry) {
  return Buffer.from(JSON.stringify({ ts: entry.ts, id: entry.id })).toString('base64url')
}

function decodeCursor(raw) {
  if (!raw) return null
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
    if (Number.isSafeInteger(parsed?.ts) && typeof parsed?.id === 'string' && parsed.id.length <= 64)
      return parsed
  } catch {
    /* ignore malformed cursor */
  }
  return null
}

function compareEntries(a, b) {
  if (a.ts !== b.ts) return a.ts - b.ts
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

function listFiles(dir, sourceFilter) {
  if (!dir || !existsSync(dir)) return []
  const items = []
  for (const name of readdirSync(dir)) {
    const m = FILE_RE.exec(name)
    if (!m) continue
    const [, source, date, seq] = m
    if (sourceFilter && source !== sourceFilter) continue
    items.push({ name, path: join(dir, name), source, date, seq: Number(seq) })
  }
  return items
}

export function projectEntry(entry, { stripOpsFields = false } = {}) {
  if (!stripOpsFields) return entry
  const out = {
    ts: entry.ts,
    id: entry.id,
    level: entry.level,
    cat: entry.cat,
    event: entry.event,
    source: entry.source,
  }
  if (entry.gameId) out.gameId = entry.gameId
  if (entry.version) out.version = entry.version
  if (entry.matchId) out.matchId = entry.matchId
  if (entry.op) out.op = entry.op
  if (entry.code) out.code = entry.code
  if (entry.status !== undefined) out.status = entry.status
  if (entry.ms !== undefined) out.ms = entry.ms
  if (entry.msg) out.msg = entry.msg
  if (entry.meta) out.meta = entry.meta
  return out
}

function matchesEntry(entry, filters, cursor, order) {
  if (filters.requireGameScope && entry.scope !== 'game') return false
  if (filters.allowedCategories && !filters.allowedCategories.has(entry.cat)) return false
  if (filters.source && entry.source !== filters.source) return false
  if (filters.since !== undefined && entry.ts < filters.since) return false
  if (filters.until !== undefined && entry.ts > filters.until) return false
  if (filters.levels && !filters.levels.has(entry.level)) return false
  if (filters.categories && !filters.categories.has(entry.cat)) return false
  if (filters.gameId && entry.gameId !== filters.gameId) return false
  if (filters.version && entry.version !== filters.version) return false
  if (filters.matchId && entry.matchId !== filters.matchId) return false
  if (filters.code && entry.code !== filters.code) return false
  if (filters.event && entry.event !== filters.event) return false
  if (cursor) {
    const cmp = compareEntries(entry, cursor)
    if (order === 'desc' ? cmp >= 0 : cmp <= 0) return false
  }
  if (filters.search) {
    const haystack = (
      (entry.event ?? '') +
      ' ' +
      (entry.msg ?? '') +
      ' ' +
      (entry.code ?? '') +
      ' ' +
      (entry.op ?? '') +
      ' ' +
      (entry.gameId ?? '') +
      ' ' +
      (entry.meta ? JSON.stringify(entry.meta) : '')
    ).toLowerCase()
    if (!haystack.includes(filters.search)) return false
  }
  return true
}

function parseLineCursor(line) {
  if (!line) return null
  try {
    const parsed = JSON.parse(line)
    if (Number.isSafeInteger(parsed?.ts) && typeof parsed?.id === 'string')
      return { ts: parsed.ts, id: parsed.id }
  } catch {
    /* ignore partial or malformed line */
  }
  return null
}

const PROBE_CHUNK = 16384
const MAX_PROBE_BYTES = 65536

function readLineAfter(fd, size, offset) {
  let pos = offset
  let text = ''
  let skippedPartial = offset === 0
  let readTotal = 0
  while (pos < size && readTotal < MAX_PROBE_BYTES) {
    const len = Math.min(size - pos, PROBE_CHUNK, MAX_PROBE_BYTES - readTotal)
    const buf = Buffer.allocUnsafe(len)
    const n = readSync(fd, buf, 0, len, pos)
    if (n <= 0) break
    pos += n
    readTotal += n
    text += buf.toString('utf8', 0, n)
    if (!skippedPartial) {
      const nl = text.indexOf('\n')
      if (nl === -1) continue
      text = text.slice(nl + 1)
      skippedPartial = true
    }
    let idx
    while ((idx = text.indexOf('\n')) !== -1) {
      const line = text.slice(0, idx)
      text = text.slice(idx + 1)
      const parsed = parseLineCursor(line)
      if (parsed) return parsed
    }
  }
  if (skippedPartial && pos >= size && text) {
    const parsed = parseLineCursor(text)
    if (parsed) return parsed
  }
  return null
}

function readLastLine(fd, size) {
  let tailLen = Math.min(size, PROBE_CHUNK)
  while (tailLen <= Math.min(size, MAX_PROBE_BYTES)) {
    const pos = size - tailLen
    const buf = Buffer.allocUnsafe(tailLen)
    const n = readSync(fd, buf, 0, tailLen, pos)
    let text = buf.toString('utf8', 0, n)
    if (pos > 0) {
      const nl = text.indexOf('\n')
      text = nl === -1 ? '' : text.slice(nl + 1)
    }
    const lines = text.split('\n')
    for (let i = lines.length - 1; i >= 0; i--) {
      const parsed = parseLineCursor(lines[i])
      if (parsed) return parsed
    }
    if (tailLen >= size || tailLen >= MAX_PROBE_BYTES) break
    tailLen = Math.min(size, MAX_PROBE_BYTES, tailLen * 2)
  }
  return null
}

function fileBounds(filePath, size) {
  if (!size) return null
  const fd = openSync(filePath, 'r')
  try {
    const first = readLineAfter(fd, size, 0)
    const last = readLastLine(fd, size)
    if (!first && !last) return null
    return { first: first ?? last, last: last ?? first }
  } finally {
    closeSync(fd)
  }
}

function findCursorOffsets(fd, size, cursor) {
  let lo = 0
  let hi = size
  while (hi - lo > 512) {
    const mid = Math.floor((lo + hi) / 2)
    const entry = readLineAfter(fd, size, mid)
    if (!entry) {
      hi = mid
      continue
    }
    if (compareEntries(entry, cursor) < 0) lo = mid
    else hi = mid
  }
  return { lo, hi }
}

function readBoundedFile(filePath, size, budget, order, cursor) {
  const fd = openSync(filePath, 'r')
  try {
    if (size <= budget) {
      const buf = Buffer.allocUnsafe(size)
      const n = readSync(fd, buf, 0, size, 0)
      return { text: buf.toString('utf8', 0, n), bytesRead: n, partial: false }
    }
    const slack = Math.min(16384, Math.floor(budget / 4))
    let start, end
    if (cursor) {
      const { lo, hi } = findCursorOffsets(fd, size, cursor)
      if (order === 'desc') {
        end = Math.min(size, hi + slack)
        start = Math.max(0, end - budget)
      } else {
        start = Math.max(0, lo - slack)
        end = Math.min(size, start + budget)
      }
    } else if (order === 'desc') {
      end = size
      start = Math.max(0, size - budget)
    } else {
      start = 0
      end = Math.min(size, budget)
    }
    const len = end - start
    const buf = Buffer.allocUnsafe(len)
    const n = readSync(fd, buf, 0, len, start)
    let text = buf.toString('utf8', 0, n)
    if (start > 0) {
      const nl = text.indexOf('\n')
      text = nl === -1 ? '' : text.slice(nl + 1)
    }
    if (end < size) {
      const nl = text.lastIndexOf('\n')
      text = nl === -1 ? '' : text.slice(0, nl)
    }
    const partial = order === 'desc' ? start > 0 : end < size
    return { text, bytesRead: n, partial }
  } finally {
    closeSync(fd)
  }
}

function scanSourceFiles(files, filters, order, cursor, maxScanBytes, maxScanLines) {
  const matched = []
  let scannedBytes = 0
  let scannedLines = 0
  let truncated = false
  let boundary = null

  for (const file of files) {
    const remaining = maxScanBytes - scannedBytes
    if (remaining <= 0 || (file.size > remaining && scannedBytes > 0)) {
      truncated = true
      break
    }
    let slice
    try {
      slice = readBoundedFile(file.path, file.size, remaining, order, cursor)
    } catch {
      continue
    }
    scannedBytes += slice.bytesRead
    if (slice.partial) truncated = true
    const lines = slice.text.split('\n')
    if (order === 'desc') lines.reverse()
    for (const line of lines) {
      if (!line) continue
      let entry
      try {
        entry = JSON.parse(line)
      } catch {
        continue
      }
      if (cursor) {
        const cmp = compareEntries(entry, cursor)
        if (order === 'desc' ? cmp >= 0 : cmp <= 0) continue
      }
      if (++scannedLines > maxScanLines) {
        truncated = true
        break
      }
      if (
        !boundary ||
        (order === 'desc' ? compareEntries(entry, boundary) < 0 : compareEntries(entry, boundary) > 0)
      ) {
        boundary = entry
      }
      if (matchesEntry(entry, filters, null, order)) matched.push(entry)
    }
    if (truncated) break
  }

  return { matched, truncated, boundary }
}

export function queryLogDir(dir, options = {}, memoryEntries = null) {
  const order = options.order === 'asc' ? 'asc' : 'desc'
  const limit = Math.max(1, Math.min(200, Number(options.limit) || 50))
  const maxScanBytes = Number.isSafeInteger(options.maxScanBytes) && options.maxScanBytes > 0 ? options.maxScanBytes : MAX_SCAN_BYTES
  const maxScanLines = Number.isSafeInteger(options.maxScanLines) && options.maxScanLines > 0 ? options.maxScanLines : MAX_SCAN_LINES
  const cursor = decodeCursor(options.cursor)
  const filters = {
    source: options.source || undefined,
    since: Number.isSafeInteger(options.since) ? options.since : undefined,
    until: Number.isSafeInteger(options.until) ? options.until : undefined,
    levels: options.levels?.length ? new Set(options.levels) : null,
    categories: options.categories?.length ? new Set(options.categories) : null,
    allowedCategories: options.allowedCategories ? new Set(options.allowedCategories) : null,
    requireGameScope: Boolean(options.requireGameScope),
    gameId: options.gameId || undefined,
    version: options.version || undefined,
    matchId: options.matchId || undefined,
    code: options.code || undefined,
    event: options.event || undefined,
    search: options.search ? String(options.search).toLowerCase() : '',
  }
  const stripOpsFields = Boolean(options.stripOpsFields)
  let matched = []
  let truncated = false
  let safeWatermark = null

  if (!dir) {
    const sourceList = memoryEntries ?? []
    for (const entry of sourceList) {
      if (matchesEntry(entry, filters, cursor, order)) matched.push(entry)
    }
  } else {
    let minDay = filters.since !== undefined ? dayOf(filters.since - 86400000) : null
    let maxDay = filters.until !== undefined ? dayOf(filters.until + 86400000) : null
    if (cursor) {
      if (order === 'desc') {
        const cursorMax = dayOf(cursor.ts + 86400000)
        maxDay = maxDay && maxDay < cursorMax ? maxDay : cursorMax
      } else {
        const cursorMin = dayOf(cursor.ts - 86400000)
        minDay = minDay && minDay > cursorMin ? minDay : cursorMin
      }
    }
    const bySource = new Map()
    for (const file of listFiles(dir, filters.source)) {
      if ((minDay && file.date < minDay) || (maxDay && file.date > maxDay)) continue
      let size, bounds
      try {
        size = statSync(file.path).size
        bounds = fileBounds(file.path, size)
      } catch {
        continue
      }
      if (!bounds) continue
      if (cursor) {
        if (order === 'desc' && compareEntries(bounds.first, cursor) >= 0) continue
        if (order === 'asc' && compareEntries(bounds.last, cursor) <= 0) continue
      }
      const list = bySource.get(file.source) ?? []
      list.push({ ...file, size, bounds })
      bySource.set(file.source, list)
    }

    const activeSources = [...bySource.values()]
    if (activeSources.length) {
      const perSourceBytes = Math.max(1024, Math.floor(maxScanBytes / activeSources.length))
      const perSourceLines = Math.max(1, Math.floor(maxScanLines / activeSources.length))
      const results = activeSources.map((files) => {
        files.sort((a, b) =>
          order === 'desc'
            ? compareEntries(b.bounds.last, a.bounds.last)
            : compareEntries(a.bounds.first, b.bounds.first),
        )
        return scanSourceFiles(files, filters, order, cursor, perSourceBytes, perSourceLines)
      })
      for (const r of results) {
        if (r.truncated) {
          truncated = true
          if (
            r.boundary &&
            (!safeWatermark ||
              (order === 'desc'
                ? compareEntries(r.boundary, safeWatermark) > 0
                : compareEntries(r.boundary, safeWatermark) < 0))
          ) {
            safeWatermark = r.boundary
          }
        }
      }
      for (const r of results) {
        for (const entry of r.matched) {
          if (
            safeWatermark &&
            (order === 'desc'
              ? compareEntries(entry, safeWatermark) < 0
              : compareEntries(entry, safeWatermark) > 0)
          ) {
            continue
          }
          matched.push(entry)
        }
      }
    }
  }

  matched.sort((a, b) => (order === 'desc' ? -compareEntries(a, b) : compareEntries(a, b)))
  const hasMore = matched.length > limit || truncated
  const page = matched.slice(0, limit).map((e) => projectEntry(e, { stripOpsFields }))
  let nextCursor = null
  if (matched.length > limit) nextCursor = encodeCursor(page[page.length - 1])
  else if (truncated && safeWatermark) nextCursor = encodeCursor(safeWatermark)
  else if (page.length) nextCursor = encodeCursor(page[page.length - 1])
  return { entries: page, nextCursor, hasMore, truncated }
}

function envInt(name, fallback, min, max) {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const value = Number(raw)
  return Number.isSafeInteger(value) && value >= min && value <= max ? value : fallback
}

export function defaultLogDir(dbPath) {
  if (process.env.NAN_LOG_DIR) return resolve(process.env.NAN_LOG_DIR)
  if (!dbPath || dbPath === ':memory:') return null
  return resolve(dbPath) + '.logs'
}

export function createLogger({
  source = 'site',
  dir,
  dbPath,
  level = process.env.NAN_LOG_LEVEL || 'info',
  stdout = process.env.NAN_LOG_STDOUT === '1',
  maxBytes = envInt('NAN_LOG_MAX_BYTES', 10 * 1024 * 1024, 1024, MAX_SCAN_BYTES),
  maxFiles = envInt('NAN_LOG_MAX_FILES', 20, 1, 500),
  maxDays = envInt('NAN_LOG_MAX_DAYS', 14, 1, 365),
  memoryLimit = 2000,
  slowHttpMs = envInt('NAN_LOG_SLOW_HTTP_MS', 500, 10, 60000),
  slowRuleMs = envInt('NAN_LOG_SLOW_RULE_MS', 400, 10, 60000),
  slowFrameMs = envInt('NAN_LOG_SLOW_FRAME_MS', 40, 5, 10000),
} = {}) {
  const targetDir = dir !== undefined ? (dir ? resolve(dir) : null) : defaultLogDir(dbPath)
  const minLevel = LEVELS[level] ?? LEVELS.info
  const memory = []
  let seq = 0
  let currentDay = ''
  let currentSeq = 0
  let currentFile = ''
  let currentBytes = 0
  let lastWriteWarn = 0

  if (targetDir) mkdirSync(targetDir, { recursive: true })

  function prune(now) {
    if (!targetDir) return
    const cutoff = dayOf(now - maxDays * 86400000)
    const files = listFiles(targetDir, source).sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq,
    )
    const kept = []
    for (const f of files) {
      if (f.date < cutoff) {
        try {
          unlinkSync(f.path)
        } catch {
          /* best effort */
        }
      } else kept.push(f)
    }
    const limit = kept.some((f) => f.path === currentFile) ? maxFiles : Math.max(0, maxFiles - 1)
    while (kept.length > limit) {
      const oldest = kept.shift()
      if (oldest.path === currentFile) break
      try {
        unlinkSync(oldest.path)
      } catch {
        /* best effort */
      }
    }
  }

  function ensureFile(now, lineBytes) {
    const day = dayOf(now)
    if (day !== currentDay) {
      currentDay = day
      const existing = listFiles(targetDir, source)
        .filter((f) => f.date === day)
        .sort((a, b) => a.seq - b.seq)
      if (existing.length) {
        const last = existing[existing.length - 1]
        const size = statSync(last.path).size
        if (size + lineBytes <= maxBytes) {
          currentSeq = last.seq
          currentFile = last.path
          currentBytes = size
        } else {
          currentSeq = last.seq + 1
          currentFile = join(targetDir, `${source}-${day}.${String(currentSeq).padStart(4, '0')}.jsonl`)
          currentBytes = 0
        }
      } else {
        currentSeq = 0
        currentFile = join(targetDir, `${source}-${day}.0000.jsonl`)
        currentBytes = 0
      }
      prune(now)
      return
    }
    if (currentBytes + lineBytes > maxBytes && currentBytes > 0) {
      currentSeq++
      currentFile = join(targetDir, `${source}-${day}.${String(currentSeq).padStart(4, '0')}.jsonl`)
      currentBytes = 0
      prune(now)
    }
  }

  function write(lvl, cat, event, fields = {}) {
    const rank = LEVELS[lvl]
    if (!rank || rank < minLevel) return null
    const now = Number.isSafeInteger(fields.ts) ? fields.ts : Date.now()
    const entry = {
      ts: now,
      id: `${now}-${PID_TAG}-${String(++seq).padStart(6, '0')}`,
      level: lvl,
      cat: CATEGORIES.has(cat) ? cat : 'system',
      event: cleanText(event || 'log', 64),
      source,
      scope: fields.scope === 'game' ? 'game' : 'ops',
    }
    if (fields.gameId) entry.gameId = cleanText(fields.gameId, 48)
    if (fields.version) entry.version = cleanText(fields.version, 24)
    if (fields.matchId) entry.matchId = cleanText(fields.matchId, 48)
    if (fields.op) entry.op = cleanText(fields.op, 64)
    if (fields.code) entry.code = cleanText(fields.code, 64)
    if (Number.isInteger(fields.status)) entry.status = fields.status
    if (typeof fields.ms === 'number' && Number.isFinite(fields.ms)) entry.ms = Math.round(fields.ms * 10) / 10
    if (fields.reqId) entry.reqId = cleanText(fields.reqId, 48)
    if (fields.userId) entry.userId = cleanText(fields.userId, 48)
    if (fields.roomId) entry.roomId = cleanText(fields.roomId, 48)
    if (fields.msg) entry.msg = cleanText(fields.msg, 300)
    const meta = sanitizeMeta(fields.meta)
    if (meta) entry.meta = meta

    const line = JSON.stringify(entry) + '\n'
    if (stdout) {
      try {
        process.stdout.write(line)
      } catch {
        /* ignore broken pipe */
      }
    }
    if (targetDir) {
      try {
        const bytes = Buffer.byteLength(line)
        ensureFile(now, bytes)
        appendFileSync(currentFile, line, 'utf8')
        currentBytes += bytes
      } catch (e) {
        if (now - lastWriteWarn > 30000) {
          lastWriteWarn = now
          process.stderr.write(`nan-logger write failed: ${e.code ?? e.message}\n`)
        }
      }
    } else {
      memory.push(entry)
      if (memory.length > memoryLimit) memory.splice(0, memory.length - memoryLimit)
    }
    return entry
  }

  return {
    dir: targetDir,
    source,
    slowHttpMs,
    slowRuleMs,
    slowFrameMs,
    write,
    debug: (cat, event, fields) => write('debug', cat, event, fields),
    info: (cat, event, fields) => write('info', cat, event, fields),
    warn: (cat, event, fields) => write('warn', cat, event, fields),
    error: (cat, event, fields) => write('error', cat, event, fields),
    query: (options = {}) => queryLogDir(targetDir, options, memory),
    close() {
      /* synchronous appends need no drain */
    },
  }
}
