// Shared vector drawing codec, palette presets, point simplification and byte budgets.
export const CANVAS_W = 640
export const CANVAS_H = 400

export const PALETTE = [
  '#1E1E24', // 0 炭黑
  '#FFFFFF', // 1 纯白
  '#9CA3AF', // 2 浅灰
  '#4B5563', // 3 深灰
  '#EF4444', // 4 朱红
  '#991B1B', // 5 深红
  '#F97316', // 6 橘橙
  '#F59E0B', // 7 琥珀
  '#FACC15', // 8 明黄
  '#FEF08A', // 9 奶黄
  '#84CC16', // 10 嫩绿
  '#22C55E', // 11 草绿
  '#15803D', // 12 森绿
  '#14B8A6', // 13 青绿
  '#06B6D4', // 14 天青
  '#3B82F6', // 15 亮蓝
  '#1D4ED8', // 16 深蓝
  '#6366F1', // 17 靛紫
  '#A855F7', // 18 紫罗兰
  '#EC4899', // 19 桃粉
  '#FBCFE8', // 20 樱粉
  '#FED7AA', // 21 肤色
  '#B45309', // 22 赭棕
  '#78350F', // 23 深棕
]

export const BRUSH_SIZES = [2, 5, 10, 18, 30]

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const REV = new Int8Array(128).fill(-1)
for (let i = 0; i < B64.length; i++) REV[B64.charCodeAt(i)] = i

export const STAGE_MAX_OPS = 200
export const STAGE_MAX_BYTES = 10000
export const WHISPER_MAX_OPS = 160

const FULL_RE = /^[A-Za-z0-9_-]{4}(?:![A-Za-z0-9_-]{4}|[A-Za-z0-9_-]{2})*$/
const TAIL_RE = /^(?:![A-Za-z0-9_-]{4}|[A-Za-z0-9_-]{2})*$/

export function clampX(x) {
  const n = Math.round(Number(x) || 0)
  return n < 0 ? 0 : n > CANVAS_W ? CANVAS_W : n
}

export function clampY(y) {
  const n = Math.round(Number(y) || 0)
  return n < 0 ? 0 : n > CANVAS_H ? CANVAS_H : n
}

function packAbs(x, y) {
  const v = (clampX(x) << 9) | clampY(y)
  return B64[(v >> 18) & 63] + B64[(v >> 12) & 63] + B64[(v >> 6) & 63] + B64[v & 63]
}

function unpackAbs(str, offset) {
  const c0 = REV[str.charCodeAt(offset)]
  const c1 = REV[str.charCodeAt(offset + 1)]
  const c2 = REV[str.charCodeAt(offset + 2)]
  const c3 = REV[str.charCodeAt(offset + 3)]
  if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) return null
  const v = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3
  return [clampX(v >> 9), clampY(v & 511)]
}

export function isValidEncodedStroke(d) {
  return typeof d === 'string' && d.length >= 4 && d.length <= 4096 && FULL_RE.test(d)
}

export function isValidEncodedTail(d) {
  return typeof d === 'string' && d.length >= 2 && d.length <= 1200 && TAIL_RE.test(d)
}

export function encodePoints(pts) {
  if (!Array.isArray(pts) || pts.length === 0) return ''
  let px = clampX(pts[0][0])
  let py = clampY(pts[0][1])
  let out = packAbs(px, py)
  for (let i = 1; i < pts.length; i++) {
    const x = clampX(pts[i][0])
    const y = clampY(pts[i][1])
    const dx = x - px
    const dy = y - py
    if (dx === 0 && dy === 0) continue
    if (dx >= -31 && dx <= 31 && dy >= -31 && dy <= 31) {
      out += B64[dx + 32] + B64[dy + 32]
    } else {
      out += '!' + packAbs(x, y)
    }
    px = x
    py = y
  }
  return out
}

export function encodeDeltaSegment(prevX, prevY, pts) {
  let px = clampX(prevX)
  let py = clampY(prevY)
  let out = ''
  for (let i = 0; i < pts.length; i++) {
    const x = clampX(pts[i][0])
    const y = clampY(pts[i][1])
    const dx = x - px
    const dy = y - py
    if (dx === 0 && dy === 0) continue
    if (dx >= -31 && dx <= 31 && dy >= -31 && dy <= 31) {
      out += B64[dx + 32] + B64[dy + 32]
    } else {
      out += '!' + packAbs(x, y)
    }
    px = x
    py = y
  }
  return { tail: out, lastX: px, lastY: py }
}

export function decodePoints(str) {
  if (typeof str !== 'string' || str.length < 4) return []
  const first = unpackAbs(str, 0)
  if (!first) return []
  const pts = [first]
  let px = first[0]
  let py = first[1]
  let i = 4
  while (i < str.length) {
    if (str.charCodeAt(i) === 33) {
      // '!'
      if (i + 5 > str.length) break
      const pt = unpackAbs(str, i + 1)
      if (!pt) break
      px = pt[0]
      py = pt[1]
      pts.push(pt)
      i += 5
    } else {
      if (i + 2 > str.length) break
      const c0 = REV[str.charCodeAt(i)]
      const c1 = REV[str.charCodeAt(i + 1)]
      if (c0 < 0 || c1 < 0) break
      px = clampX(px + c0 - 32)
      py = clampY(py + c1 - 32)
      pts.push([px, py])
      i += 2
    }
  }
  return pts
}

function sqSegDist(p, a, b) {
  let x = a[0]
  let y = a[1]
  let dx = b[0] - x
  let dy = b[1] - y
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy)
    if (t > 1) {
      x = b[0]
      y = b[1]
    } else if (t > 0) {
      x += dx * t
      y += dy * t
    }
  }
  dx = p[0] - x
  dy = p[1] - y
  return dx * dx + dy * dy
}

export function simplifyPoints(pts, eps = 1.6) {
  if (!Array.isArray(pts) || pts.length <= 2) return pts ? pts.slice() : []
  const sqEps = eps * eps
  const keep = new Uint8Array(pts.length)
  keep[0] = 1
  keep[pts.length - 1] = 1
  const stack = [[0, pts.length - 1]]
  while (stack.length) {
    const [first, last] = stack.pop()
    let maxDist = 0
    let index = -1
    for (let i = first + 1; i < last; i++) {
      const d = sqSegDist(pts[i], pts[first], pts[last])
      if (d > maxDist) {
        maxDist = d
        index = i
      }
    }
    if (maxDist > sqEps && index !== -1) {
      keep[index] = 1
      stack.push([first, index], [index, last])
    }
  }
  const out = []
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push([clampX(pts[i][0]), clampY(pts[i][1])])
  return out
}

export function sanitizeOp(raw) {
  if (!raw || typeof raw !== 'object') return null
  const k = raw.k
  const id = Number.isInteger(raw.id) && raw.id >= 1 && raw.id <= 9999 ? raw.id : 1
  const c = Number.isInteger(raw.c) && raw.c >= 0 && raw.c < PALETTE.length ? raw.c : 0
  const w = Number.isInteger(raw.w) && raw.w >= 0 && raw.w < BRUSH_SIZES.length ? raw.w : 1
  if (k === 'p' || k === 'e') {
    if (!isValidEncodedStroke(raw.d)) return null
    return { id, k, c: k === 'e' ? 1 : c, w, d: raw.d }
  }
  if (k === 'l' || k === 'r' || k === 'o') {
    const x0 = clampX(raw.x0)
    const y0 = clampY(raw.y0)
    const x1 = clampX(raw.x1)
    const y1 = clampY(raw.y1)
    const f = raw.f ? 1 : 0
    return { id, k, c, w, f, x0, y0, x1, y1 }
  }
  if (k === 'b') {
    return { id, k, c, x0: clampX(raw.x0), y0: clampY(raw.y0) }
  }
  return null
}

export function opBytes(op) {
  if (!op) return 0
  if (op.k === 'p' || op.k === 'e') return 36 + (op.d?.length ?? 0)
  if (op.k === 'b') return 34
  return 56
}

export function canvasBytes(ops) {
  let total = 2
  for (let i = 0; i < ops.length; i++) total += opBytes(ops[i]) + 1
  return total
}

export function whisperDrawingBudget(seatCount, totalSteps) {
  const drawSteps = Math.max(1, Math.floor(totalSteps / 2))
  const totalDrawings = Math.max(1, seatCount * drawSteps)
  // Keep all drawings combined comfortably <= 300 KB so full match state stays well under 512 KiB.
  const raw = Math.floor(300000 / totalDrawings)
  return Math.max(3600, Math.min(12000, raw))
}

export function packOpsJson(ops) {
  return JSON.stringify(ops)
}

export function unpackOpsJson(str, maxBytes, maxOps = WHISPER_MAX_OPS) {
  if (typeof str !== 'string' || str.length > maxBytes + 256) return null
  let arr
  try {
    arr = JSON.parse(str)
  } catch {
    return null
  }
  if (!Array.isArray(arr) || arr.length > maxOps) return null
  const out = []
  let bytes = 2
  for (const item of arr) {
    const clean = sanitizeOp(item)
    if (!clean) return null
    bytes += opBytes(clean) + 1
    if (bytes > maxBytes) return null
    out.push(clean)
  }
  return out
}
