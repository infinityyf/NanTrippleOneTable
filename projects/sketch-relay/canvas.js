import {
  BRUSH_SIZES,
  CANVAS_H,
  CANVAS_W,
  PALETTE,
  STAGE_MAX_BYTES,
  STAGE_MAX_OPS,
  WHISPER_MAX_OPS,
  canvasBytes,
  clampX,
  clampY,
  decodePoints,
  encodeDeltaSegment,
  encodePoints,
  opBytes,
  simplifyPoints,
} from './codec.js'

function hexToRgba(hex) {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255]
}

const PALETTE_RGBA = PALETTE.map(hexToRgba)

function floodFill(ctx, startX, startY, colorIndex) {
  const sx = clampX(startX)
  const sy = clampY(startY)
  if (sx >= CANVAS_W || sy >= CANVAS_H) return
  const fill = PALETTE_RGBA[colorIndex] ?? PALETTE_RGBA[0]
  const img = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H)
  const data = img.data
  const startIdx = (sy * CANVAS_W + sx) * 4
  const sr = data[startIdx]
  const sg = data[startIdx + 1]
  const sb = data[startIdx + 2]
  if (Math.abs(sr - fill[0]) <= 4 && Math.abs(sg - fill[1]) <= 4 && Math.abs(sb - fill[2]) <= 4) return

  const tol = 36
  const match = (idx) =>
    Math.abs(data[idx] - sr) <= tol && Math.abs(data[idx + 1] - sg) <= tol && Math.abs(data[idx + 2] - sb) <= tol

  const visited = new Uint8Array(CANVAS_W * CANVAS_H)
  const stack = new Int32Array(CANVAS_W * CANVAS_H)
  let top = 0
  stack[top++] = sy * CANVAS_W + sx

  while (top > 0) {
    const pos = stack[--top]
    const y = (pos / CANVAS_W) | 0
    let x = pos - y * CANVAS_W
    while (x > 0 && !visited[y * CANVAS_W + x - 1] && match((y * CANVAS_W + x - 1) * 4)) x--
    let spanUp = false
    let spanDown = false
    while (x < CANVAS_W) {
      const p = y * CANVAS_W + x
      const idx = p * 4
      if (visited[p] || !match(idx)) break
      visited[p] = 1
      data[idx] = fill[0]
      data[idx + 1] = fill[1]
      data[idx + 2] = fill[2]
      data[idx + 3] = 255

      if (y > 0) {
        const up = p - CANVAS_W
        const upOk = !visited[up] && match(up * 4)
        if (!spanUp && upOk) {
          stack[top++] = up
          spanUp = true
        } else if (spanUp && !upOk) {
          spanUp = false
        }
      }
      if (y < CANVAS_H - 1) {
        const dn = p + CANVAS_W
        const dnOk = !visited[dn] && match(dn * 4)
        if (!spanDown && dnOk) {
          stack[top++] = dn
          spanDown = true
        } else if (spanDown && !dnOk) {
          spanDown = false
        }
      }
      x++
    }
  }
  ctx.putImageData(img, 0, 0)
}

export function drawStrokePoints(ctx, pts, colorHex, width) {
  if (!pts || !pts.length) return
  ctx.save()
  ctx.strokeStyle = colorHex
  ctx.fillStyle = colorHex
  ctx.lineWidth = width
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (pts.length === 1) {
    ctx.beginPath()
    ctx.arc(pts[0][0], pts[0][1], Math.max(1, width / 2), 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    return
  }
  ctx.beginPath()
  ctx.moveTo(pts[0][0], pts[0][1])
  if (pts.length === 2) {
    ctx.lineTo(pts[1][0], pts[1][1])
  } else {
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2
      const my = (pts[i][1] + pts[i + 1][1]) / 2
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my)
    }
    const last = pts[pts.length - 1]
    ctx.lineTo(last[0], last[1])
  }
  ctx.stroke()
  ctx.restore()
}

export function drawOp(ctx, op) {
  if (!op) return
  const color = op.k === 'e' ? '#FFFFFF' : (PALETTE[op.c] ?? PALETTE[0])
  const width = BRUSH_SIZES[op.w] ?? BRUSH_SIZES[1]
  if (op.k === 'p' || op.k === 'e') {
    const pts = decodePoints(op.d)
    drawStrokePoints(ctx, pts, color, op.k === 'e' ? Math.max(8, width * 1.45) : width)
    return
  }
  if (op.k === 'b') {
    floodFill(ctx, op.x0, op.y0, op.c)
    return
  }
  ctx.save()
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = width
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const x0 = op.x0 ?? 0
  const y0 = op.y0 ?? 0
  const x1 = op.x1 ?? x0
  const y1 = op.y1 ?? y0
  if (op.k === 'l') {
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    ctx.lineTo(x1, y1)
    ctx.stroke()
  } else if (op.k === 'r') {
    const rx = Math.min(x0, x1)
    const ry = Math.min(y0, y1)
    const rw = Math.abs(x1 - x0)
    const rh = Math.abs(y1 - y0)
    if (op.f) ctx.fillRect(rx, ry, rw, rh)
    else ctx.strokeRect(rx, ry, rw, rh)
  } else if (op.k === 'o') {
    const cx = (x0 + x1) / 2
    const cy = (y0 + y1) / 2
    const rx = Math.max(1, Math.abs(x1 - x0) / 2)
    const ry = Math.max(1, Math.abs(y1 - y0) / 2)
    ctx.beginPath()
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
    if (op.f) ctx.fill()
    else ctx.stroke()
  }
  ctx.restore()
}

export function renderOpsToCanvas(canvas, ops) {
  canvas.width = CANVAS_W
  canvas.height = CANVAS_H
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)
  if (Array.isArray(ops)) {
    for (let i = 0; i < ops.length; i++) drawOp(ctx, ops[i])
  }
  return canvas
}

export function exportOpsAsPng(ops, filename = 'sketch-relay.png') {
  const src = document.createElement('canvas')
  renderOpsToCanvas(src, ops)
  const out = document.createElement('canvas')
  out.width = CANVAS_W * 2
  out.height = CANVAS_H * 2
  const ctx = out.getContext('2d')
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, out.width, out.height)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, 0, 0, out.width, out.height)
  const a = document.createElement('a')
  a.href = out.toDataURL('image/png')
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}

export function createSketchBoard({ canvas, onStageOp, onLocalOpsChange, onSplash, onClearFx }) {
  canvas.width = CANVAS_W
  canvas.height = CANVAS_H
  const ctx = canvas.getContext('2d')

  const base = document.createElement('canvas')
  base.width = CANVAS_W
  base.height = CANVAS_H
  const baseCtx = base.getContext('2d', { willReadFrequently: true })
  baseCtx.fillStyle = '#FFFFFF'
  baseCtx.fillRect(0, 0, CANVAS_W, CANVAS_H)
  const history = document.createElement('canvas')
  history.width = CANVAS_W
  history.height = CANVAS_H
  const historyCtx = history.getContext('2d', { willReadFrequently: true })
  historyCtx.fillStyle = '#FFFFFF'
  historyCtx.fillRect(0, 0, CANVAS_W, CANVAS_H)
  const ink = document.createElement('canvas')
  ink.width = CANVAS_W
  ink.height = CANVAS_H
  const inkCtx = ink.getContext('2d')

  let mode = 'readonly' // 'readonly' | 'stage' | 'whisper'
  let maxBytes = STAGE_MAX_BYTES
  let maxOps = STAGE_MAX_OPS
  let tool = 'p' // 'p' | 'e' | 'l' | 'r' | 'o' | 'b'
  let color = 0
  let size = 1
  let fillShape = 0

  let nextOpId = 1
  let localOps = []
  let remoteKey = ''
  let remoteOps = []
  let paintedOps = []
  let active = null // in-progress gesture
  let hoverPt = null // [x, y] in logical canvas coords for live brush cursor preview
  let flushTimer = null
  let paintFrame = null
  let samples = []

  function paintBase(ops) {
    // The server can extend the last stroke in place. Keep the preceding
    // operations rasterized and redraw the last operation over that prefix.
    const stable = Math.max(0, ops.length - 1)
    const previous = Math.max(0, paintedOps.length - 1)
    let start = previous
    if (stable < previous || !paintedOps.every((old, i) => i >= previous || sameOp(old, ops[i]))) {
      historyCtx.fillRect(0, 0, CANVAS_W, CANVAS_H)
      start = 0
    }
    for (let i = start; i < stable; i++) drawOp(historyCtx, ops[i])
    baseCtx.drawImage(history, 0, 0)
    drawOp(baseCtx, ops.at(-1))
    paintedOps = ops.slice()
  }

  function sameOp(a, b) {
    return (
      a === b ||
      (a.id === b.id && a.k === b.k && a.c === b.c && a.w === b.w && a.d === b.d &&
        a.x0 === b.x0 && a.y0 === b.y0 && a.x1 === b.x1 && a.y1 === b.y1 && a.f === b.f)
    )
  }

  function drawHoverCursor() {
    if (!hoverPt || mode === 'readonly') return
    const [hx, hy] = hoverPt
    ctx.save()
    if (tool === 'b') {
      ctx.strokeStyle = '#4A3B47'
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.arc(hx, hy, 7, 0, Math.PI * 2)
      ctx.moveTo(hx - 11, hy)
      ctx.lineTo(hx + 11, hy)
      ctx.moveTo(hx, hy - 11)
      ctx.lineTo(hx, hy + 11)
      ctx.stroke()
      ctx.fillStyle = PALETTE[color] ?? '#1E1E24'
      ctx.beginPath()
      ctx.arc(hx + 9, hy + 9, 4.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    } else if (tool === 'p' || tool === 'e') {
      const w = BRUSH_SIZES[size] ?? BRUSH_SIZES[1]
      const r = Math.max(2.5, (tool === 'e' ? Math.max(8, w * 1.45) : w) / 2)
      ctx.beginPath()
      ctx.arc(hx, hy, r, 0, Math.PI * 2)
      if (tool === 'e') {
        ctx.setLineDash([4, 3])
        ctx.fillStyle = 'rgba(255,255,255,0.65)'
        ctx.fill()
        ctx.strokeStyle = '#4A3B47'
        ctx.lineWidth = 1.6
        ctx.stroke()
      } else {
        ctx.fillStyle = PALETTE[color] ?? '#1E1E24'
        ctx.globalAlpha = 0.28
        ctx.fill()
        ctx.globalAlpha = 0.9
        ctx.strokeStyle = color === 1 ? '#4A3B47' : PALETTE[color]
        ctx.lineWidth = 1.6
        ctx.stroke()
      }
    } else {
      ctx.strokeStyle = PALETTE[color] ?? '#4A3B47'
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.moveTo(hx - 8, hy)
      ctx.lineTo(hx + 8, hy)
      ctx.moveTo(hx, hy - 8)
      ctx.lineTo(hx, hy + 8)
      ctx.stroke()
    }
    ctx.restore()
  }

  function composite() {
    ctx.drawImage(base, 0, 0)
    if (active) {
      if (active.k === 'p' || active.k === 'e') {
        drawActiveStroke()
      } else if (active.k === 'l' || active.k === 'r' || active.k === 'o') {
        drawOp(ctx, {
          k: active.k,
          c: active.c,
          w: active.w,
          f: active.f,
          x0: active.x0,
          y0: active.y0,
          x1: active.x1,
          y1: active.y1,
        })
      }
    }
    drawHoverCursor()
  }

  function drawActiveStroke() {
    const { pts, k, c, w } = active
    const colorHex = k === 'e' ? '#FFFFFF' : PALETTE[c]
    const width = k === 'e' ? Math.max(8, BRUSH_SIZES[w] * 1.45) : BRUSH_SIZES[w]
    // Only the newest segment depends on the next point. Commit the older
    // curves to the preview bitmap once and draw the moving tip separately.
    if (active.inkIndex < pts.length - 1) {
      inkCtx.strokeStyle = colorHex
      inkCtx.lineWidth = width
      inkCtx.lineCap = inkCtx.lineJoin = 'round'
      inkCtx.beginPath()
      inkCtx.moveTo(...active.inkEnd)
      for (let i = active.inkIndex; i < pts.length - 1; i++) {
        const [x, y] = pts[i]
        active.inkEnd = [(x + pts[i + 1][0]) / 2, (y + pts[i + 1][1]) / 2]
        inkCtx.quadraticCurveTo(x, y, ...active.inkEnd)
      }
      active.inkIndex = pts.length - 1
      inkCtx.stroke()
    }
    ctx.drawImage(ink, 0, 0)
    drawStrokePoints(ctx, pts.length === 1 ? pts : [active.inkEnd, pts.at(-1)], colorHex, width)
  }

  function pointerToLogical(e, rect = canvas.getBoundingClientRect()) {
    const rx = rect.width ? (e.clientX - rect.left) / rect.width : 0
    const ry = rect.height ? (e.clientY - rect.top) / rect.height : 0
    return [clampX(rx * CANVAS_W), clampY(ry * CANVAS_H)]
  }

  function consumeSamples() {
    if (!samples.length) return
    const rect = canvas.getBoundingClientRect()
    const last = samples.at(-1)
    hoverPt = last.pointerType === 'touch' ? null : pointerToLogical(last, rect)
    if (active) {
      if (active.k === 'p' || active.k === 'e') {
        for (const event of samples) {
          const p = pointerToLogical(event, rect)
          const [x, y] = active.pts.at(-1)
          if ((p[0] - x) ** 2 + (p[1] - y) ** 2 >= 12) active.pts.push(p)
        }
      } else {
        const [x, y] = pointerToLogical(last, rect)
        active.x1 = x
        active.y1 = y
      }
    }
    samples = []
  }

  function requestPaint() {
    if (paintFrame !== null) return
    paintFrame = requestAnimationFrame(() => {
      paintFrame = null
      consumeSamples()
      composite()
    })
  }

  function currentOps() {
    return mode === 'whisper' ? localOps : remoteOps
  }

  function canAddBytes(extra) {
    const ops = currentOps()
    if (ops.length >= maxOps) return false
    return canvasBytes(ops) + extra <= maxBytes
  }

  function flushStageStroke(final = false) {
    if (!active || mode !== 'stage' || (active.k !== 'p' && active.k !== 'e')) return
    const pendingPts = active.pts.slice(active.sentIdx)
    if (!pendingPts.length && !final) return

    if (!active.startedSent) {
      const simplified = simplifyPoints(active.pts, 2.4)
      if (!simplified.length) return
      const d = encodePoints(simplified)
      if (!d || d.length > 1100) return
      active.startedSent = true
      active.sentIdx = active.pts.length
      active.lastSentX = simplified[simplified.length - 1][0]
      active.lastSentY = simplified[simplified.length - 1][1]
      const op = { id: active.id, k: active.k, c: active.c, w: active.w, d }
      if (canAddBytes(opBytes(op) + 1)) {
        remoteOps.push(op)
        onStageOp?.({ type: 'draw', opId: op.id, k: op.k, c: op.c, w: op.w, d: op.d, append: false })
      }
      return
    }

    if (pendingPts.length) {
      const withAnchor = [[active.lastSentX, active.lastSentY], ...pendingPts]
      const simplified = simplifyPoints(withAnchor, 2.4).slice(1)
      if (!simplified.length) {
        active.sentIdx = active.pts.length
        return
      }
      const { tail, lastX, lastY } = encodeDeltaSegment(active.lastSentX, active.lastSentY, simplified)
      active.sentIdx = active.pts.length
      if (!tail) return
      // Split if somehow long
      for (let i = 0; i < tail.length; ) {
        let end = Math.min(tail.length, i + 900)
        // Ensure we don't split inside an escape '!xxxx' or a 2-char delta pair
        if (end < tail.length) {
          let cursor = i
          while (cursor < end) {
            const step = tail.charCodeAt(cursor) === 33 ? 5 : 2
            if (cursor + step > end) break
            cursor += step
          }
          end = cursor > i ? cursor : Math.min(tail.length, i + 5)
        }
        const chunk = tail.slice(i, end)
        i = end
        if (!chunk) break
        const existing = remoteOps[remoteOps.length - 1]
        if (existing && existing.id === active.id && existing.d.length + chunk.length <= 4096) {
          if (canvasBytes(remoteOps) + chunk.length <= maxBytes) {
            remoteOps[remoteOps.length - 1] = { ...existing, d: existing.d + chunk }
            onStageOp?.({
              type: 'draw',
              opId: active.id,
              k: active.k,
              c: active.c,
              w: active.w,
              d: chunk,
              append: true,
            })
          }
        }
      }
      active.lastSentX = lastX
      active.lastSentY = lastY
    }
  }

  function finishGesture() {
    if (!active) return
    consumeSamples()
    clearInterval(flushTimer)
    flushTimer = null

    if (mode === 'stage') {
      if (active.k === 'p' || active.k === 'e') {
        flushStageStroke(true)
      } else if (active.k === 'l' || active.k === 'r' || active.k === 'o') {
        const op = {
          id: active.id,
          k: active.k,
          c: active.c,
          w: active.w,
          f: active.f,
          x0: active.x0,
          y0: active.y0,
          x1: active.x1,
          y1: active.y1,
        }
        if (canAddBytes(opBytes(op) + 1)) {
          remoteOps.push(op)
          onStageOp?.({
            type: 'draw',
            opId: op.id,
            k: op.k,
            c: op.c,
            w: op.w,
            f: op.f,
            x0: op.x0,
            y0: op.y0,
            x1: op.x1,
            y1: op.y1,
          })
        }
      }
      paintBase(remoteOps)
    } else if (mode === 'whisper') {
      let op = null
      if (active.k === 'p' || active.k === 'e') {
        const simplified = simplifyPoints(active.pts, 2.4)
        let d = encodePoints(simplified)
        if (d.length > 3600) {
          d = encodePoints(simplifyPoints(active.pts, 4.0))
        }
        if (d && d.length <= 4096) {
          op = { id: active.id, k: active.k, c: active.k === 'e' ? 1 : active.c, w: active.w, d }
        }
      } else if (active.k === 'l' || active.k === 'r' || active.k === 'o') {
        op = {
          id: active.id,
          k: active.k,
          c: active.c,
          w: active.w,
          f: active.f,
          x0: active.x0,
          y0: active.y0,
          x1: active.x1,
          y1: active.y1,
        }
      }
      if (op && canAddBytes(opBytes(op) + 1)) {
        localOps.push(op)
        paintBase(localOps)
        onLocalOpsChange?.(localOps, canvasBytes(localOps))
      }
    }

    active = null
    requestPaint()
  }

  function onPointerDown(e) {
    if (mode === 'readonly' || active || e.button > 0) return
    samples = []
    e.preventDefault()
    canvas.setPointerCapture?.(e.pointerId)
    const [x, y] = pointerToLogical(e)
    hoverPt = e.pointerType === 'touch' ? null : [x, y]
    const id = nextOpId++
    if (nextOpId > 9990) nextOpId = 1

    if (tool === 'b') {
      const op = { id, k: 'b', c: color, x0: x, y0: y }
      if (!canAddBytes(opBytes(op) + 1)) return
      onSplash?.({ x: e.clientX, y: e.clientY, color: PALETTE[color] })
      if (mode === 'stage') {
        remoteOps.push(op)
        paintBase(remoteOps)
        requestPaint()
        onStageOp?.({ type: 'draw', opId: id, k: 'b', c: color, w: 0, x0: x, y0: y })
      } else if (mode === 'whisper') {
        localOps.push(op)
        paintBase(localOps)
        requestPaint()
        onLocalOpsChange?.(localOps, canvasBytes(localOps))
      }
      return
    }

    if (tool === 'p' || tool === 'e') {
      inkCtx.clearRect(0, 0, CANVAS_W, CANVAS_H)
      active = {
        pointerId: e.pointerId,
        id,
        k: tool,
        c: tool === 'e' ? 1 : color,
        w: size,
        pts: [[x, y]],
        inkEnd: [x, y],
        inkIndex: 1,
        startedSent: false,
        sentIdx: 0,
        lastSentX: x,
        lastSentY: y,
      }
      if (mode === 'stage') {
        clearInterval(flushTimer)
        flushTimer = setInterval(() => flushStageStroke(false), 220)
      }
      requestPaint()
      return
    }

    active = {
      pointerId: e.pointerId,
      id,
      k: tool,
      c: color,
      w: size,
      f: fillShape,
      x0: x,
      y0: y,
      x1: x,
      y1: y,
    }
    requestPaint()
  }

  function onPointerMove(e) {
    if (mode === 'readonly' || (active && active.pointerId !== e.pointerId)) return
    if (active) e.preventDefault()
    if (active?.k === 'p' || active?.k === 'e') {
      const batch = e.getCoalescedEvents?.()
      if (batch?.length) samples.push(...batch)
      else samples.push(e)
    } else samples = [e]
    requestPaint()
  }

  function onPointerLeave() {
    consumeSamples()
    if (hoverPt) {
      hoverPt = null
      requestPaint()
    }
  }

  function onPointerUp(e) {
    if (!active || active.pointerId !== e.pointerId) return
    e.preventDefault()
    if (e.type === 'pointerup') samples.push(e)
    finishGesture()
  }

  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerleave', onPointerLeave)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointercancel', onPointerUp)

  return {
    setMode(nextMode, opts = {}) {
      if (mode !== nextMode) {
        if (active) finishGesture()
        mode = nextMode
        samples = []
        hoverPt = null
        requestPaint()
      }
      maxBytes = opts.maxBytes ?? (mode === 'whisper' ? 8000 : STAGE_MAX_BYTES)
      maxOps = opts.maxOps ?? (mode === 'whisper' ? WHISPER_MAX_OPS : STAGE_MAX_OPS)
      canvas.classList.toggle('drawable', mode !== 'readonly')
    },
    setTool(nextTool) {
      tool = nextTool
    },
    setColor(idx) {
      color = idx
      if (tool === 'e') tool = 'p'
    },
    setSize(idx) {
      size = idx
    },
    setFill(flag) {
      fillShape = flag ? 1 : 0
    },
    getState() {
      return { tool, color, size, fillShape }
    },
    syncRemote(rev, ops, keyPrefix = '') {
      const key = `${keyPrefix}:${rev}:${ops.length}`
      if (key === remoteKey) return
      remoteKey = key
      remoteOps = ops.map((o) => ({ ...o }))
      // Keep nextOpId ahead of existing server ops
      for (const o of remoteOps) if (o.id >= nextOpId) nextOpId = o.id + 1
      paintBase(remoteOps)
      requestPaint()
    },
    resetLocal(ops = []) {
      if (active) {
        clearInterval(flushTimer)
        flushTimer = null
        active = null
      }
      samples = []
      localOps = ops.map((o) => ({ ...o }))
      nextOpId = localOps.length + 1
      paintBase(localOps)
      requestPaint()
      onLocalOpsChange?.(localOps, canvasBytes(localOps))
    },
    getLocalOps() {
      return localOps
    },
    localUndo() {
      if (mode !== 'whisper' || !localOps.length) return false
      localOps.pop()
      paintBase(localOps)
      requestPaint()
      onLocalOpsChange?.(localOps, canvasBytes(localOps))
      return true
    },
    localClear() {
      if (mode !== 'whisper' || !localOps.length) return false
      localOps = []
      paintBase(localOps)
      requestPaint()
      onClearFx?.(canvas.getBoundingClientRect())
      onLocalOpsChange?.(localOps, canvasBytes(localOps))
      return true
    },
    triggerClearFx() {
      onClearFx?.(canvas.getBoundingClientRect())
    },
    destroy() {
      clearInterval(flushTimer)
      if (paintFrame !== null) cancelAnimationFrame(paintFrame)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerleave', onPointerLeave)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerUp)
    },
  }
}
