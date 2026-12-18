import { width, height, offset, table, piece as renderPiece, ready } from './art.js'
import { cols, rows, glyph, square } from './position.js'
import { disc, frame, path } from './painting.js'

const canvas = document.querySelector('#board')
const ctx = canvas.getContext('2d')
let background, rotation, scene, glide, request, drag, cursor
const sprites = new Map()
function piece(g, code, x, y, scale = 1) {
  let tile = sprites.get(code)
  if (!tile) {
    tile = document.createElement('canvas')
    tile.width = tile.height = Math.ceil((128 * canvas.width) / width)
    const image = tile.getContext('2d')
    image.scale(tile.width / 128, tile.height / 128)
    renderPiece(image, code, 64, 64)
    sprites.set(code, tile)
  }
  g.save()
  g.translate(x, y)
  const radius = 64 * scale
  g.drawImage(tile, -radius, -radius, 2 * radius, 2 * radius)
  g.restore()
}
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const at = (cell, flip = scene.flip) => {
  const t = flip ? rows * cols - 1 - cell : cell
  return [offset + (t % cols) * 100, offset + Math.floor(t / cols) * 100]
}
function surface() {
  const buffer = document.createElement('canvas')
  buffer.width = canvas.width
  buffer.height = canvas.height
  buffer.getContext('2d').scale(canvas.width / width, canvas.height / height)
  return buffer
}
function resize() {
  const d = Math.min(3, devicePixelRatio || 1)
  const scale = Math.max(1, Math.min(2, (canvas.clientWidth * d) / width))
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  background = null
  sprites.clear()
  paint()
}
export function show(next) {
  const prev = scene
  scene = next
  const m = next.pos.history.at(-1)
  if (
    m &&
    prev &&
    prev.matchId === next.matchId &&
    next.pos.history.length === prev.pos.history.length + 1 &&
    next.animate &&
    !reduced.matches &&
    prev.flip === next.flip &&
    prev.pos.board[m.from] !== '.'
  ) {
    glide = {
      start: performance.now(),
      duration: next.animate,
      m,
      p: prev.pos.board[m.from],
      target: prev.pos.board[m.to],
    }
  } else if (
    !prev ||
    prev.matchId !== next.matchId ||
    prev.flip !== next.flip ||
    prev.pos.history.length !== next.pos.history.length ||
    prev.pos.board.some((p, i) => p !== next.pos.board[i])
  ) {
    glide = null
    drag = null
  }
  if (!next.canMove) drag = null
  paint()
}
function schedulePaint() {
  if (!request) request = requestAnimationFrame(paint)
}
function paint() {
  if (request) cancelAnimationFrame(request)
  request = null
  if (!scene) return
  const { pos, selected, options, hint, flip, canMove } = scene
  const g = ctx
  if (!background || rotation !== flip) {
    background = surface()
    rotation = flip
    table(background.getContext('2d'), flip)
  }
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, canvas.width, canvas.height)
  g.drawImage(background, 0, 0)
  g.scale(canvas.width / width, canvas.height / height)
  const last = pos.history.at(-1)
  function mark(cell, tint, border) {
    const [x, y] = at(cell)
    frame(g, x - 48, y - 48, 96, 96, 3, tint, border, 4)
  }
  if (last) {
    mark(last.from, '#efb34266', '#e8b353')
    mark(last.to, '#ffca40a1', '#ffdf73')
  }
  if (pos.check) mark(pos.board.indexOf(pos.turn ? 'k' : 'K'), '#d50017bb', '#fa4125')
  if (selected != null) mark(selected, '#58e2b090', '#6affd0')
  if (hint) {
    mark(hint.from, '#3bcab288', '#00b396')
    mark(hint.to, '#1ecabf77', '#40ffdc')
  }
  if (cursor != null && document.activeElement === canvas) {
    const [x, y] = at(cursor)
    frame(g, x - 48, y - 48, 96, 96, 9, null, '#fff', 4)
  }
  let t = 0
  if (glide) {
    t = (performance.now() - glide.start) / glide.duration
    if (t >= 1) glide = null
  }
  for (let i = 0; i < pos.board.length; i++) {
    let p = pos.board[i]
    if (glide && i === glide.m.to) p = glide.target
    if (p === '.' || (drag?.active && i === drag.from)) continue
    const [x, y] = at(i)
    piece(g, p, x, y - (selected === i ? 5 : 0), selected === i ? 1.055 : 1)
  }
  if (canMove && selected != null) {
    for (const i of new Set(options.filter((m) => m.from === selected).map((m) => m.to))) {
      const [x, y] = at(i)
      if (pos.board[i] === '.') disc(g, x, y, 13, '#075543c9', '#b4ffdc', 2.7)
      else {
        g.save()
        g.translate(x, y)
        for (let j = 0; j < 4; j++) {
          path(g, 'M-46 -24V-46H-24', '#e74022', 7)
          g.rotate(Math.PI / 2)
        }
        g.restore()
      }
    }
  }
  if (hint) {
    const [x, y] = at(hint.from),
      [a, b] = at(hint.to)
    g.save()
    g.translate(x, y)
    g.rotate(Math.atan2(b - y, a - x))
    const end = Math.hypot(a - x, b - y) - 10
    g.strokeStyle = '#067c70'
    g.lineWidth = 10
    g.lineCap = 'round'
    g.lineJoin = 'round'
    g.beginPath()
    g.moveTo(28, 0)
    g.lineTo(end, 0)
    g.lineTo(end - 21, 18)
    g.moveTo(end, 0)
    g.lineTo(end - 21, -18)
    g.stroke()
    g.restore()
  }
  if (glide) {
    const [x, y] = at(glide.m.from),
      [a, b] = at(glide.m.to),
      f = 1 - (1 - t) ** 3
    piece(
      g,
      glide.p,
      x + (a - x) * f,
      y + (b - y) * f - 16 * Math.sin(t * Math.PI),
      1 + 0.07 * Math.sin(t * Math.PI),
    )
    schedulePaint()
  }
  if (drag?.active) piece(g, pos.board[drag.from], drag.x, drag.y, 1.1)
}
function pointer(e) {
  const b = canvas.getBoundingClientRect()
  const x = ((e.clientX - b.left) * width) / b.width,
    y = ((e.clientY - b.top) * height) / b.height
  const file = Math.round((x - offset) / 100),
    rank = Math.round((y - offset) / 100)
  let cell = null
  if (file >= 0 && file < cols && rank >= 0 && rank < rows) {
    cell = file + rank * cols
    if (scene.flip) cell = cols * rows - 1 - cell
  }
  return { x, y, cell }
}
export function interact(tap, prime) {
  canvas.onpointerdown = (e) => {
    if (!scene || !e.isPrimary || e.button !== 0) return
    const { cell, x, y } = pointer(e)
    if (cell === null) return
    cursor = null
    if (scene.canMove) glide = null
    if (scene.canMove && scene.options.some((m) => m.from === cell)) {
      const selected = scene.selected === cell
      drag = { from: cell, x, y, id: e.pointerId, active: false, selected }
      canvas.setPointerCapture(e.pointerId)
      if (!selected) tap(cell)
    } else tap(cell)
  }
  canvas.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return
    const { x, y } = pointer(e)
    if (!drag.active && Math.hypot(drag.x - x, drag.y - y) > 12) drag.active = true
    if (drag?.active) {
      drag.x = x
      drag.y = y
      schedulePaint()
    }
  }
  canvas.onpointerup = (e) => {
    if (!drag || drag.id !== e.pointerId) return
    const old = drag
    drag = null
    const { cell, x, y } = pointer(e)
    const moved = old.active || Math.hypot(old.x - x, old.y - y) > 12
    if (moved && cell !== null && cell !== old.from) tap(cell, true)
    else if (!moved && old.selected) tap(old.from)
    else if (old.active) paint()
    prime()
  }
  canvas.onlostpointercapture = canvas.onpointercancel = (e) => {
    if (drag?.id !== e.pointerId) return
    drag = null
    paint()
  }
  canvas.onblur = () => {
    cursor = null
    paint()
  }
  canvas.onkeydown = (e) => {
    if (!scene) return
    const d = { ArrowUp: -cols, ArrowDown: cols, ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!d && !['Enter', ' ', 'Escape'].includes(e.key)) return
    e.preventDefault()
    if (cursor === null || cursor === undefined) cursor = scene.flip ? 0 : cols * rows - 1
    if (d) cursor = Math.min(cols * rows - 1, Math.max(0, cursor + d * (scene.flip ? -1 : 1)))
    else {
      prime()
      tap(e.key === 'Escape' ? null : cursor)
    }
    canvas.setAttribute('aria-label', square(cursor) + ' ' + (glyph[scene.pos.board[cursor]] ?? '空位'))
    paint()
  }
  new ResizeObserver(resize).observe(canvas)
  ready.then(resize)
}
