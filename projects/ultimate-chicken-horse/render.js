import { asset } from './sdk/resources.js'
import { items, maps, safeZones, dirs, clamp } from './world.js'
import { scene } from './mechanisms.js'
export const skinURL = (i) => asset(([0, 2, 4, 6].includes(i) ? 'boot/' : 'play/') + 'p' + i + '.png')
export const mapURL = (i) => asset('play/map' + i + '.jpg')
export const itemURL = (k) => asset('play/' + k + '.png')
const images = new Map()
export function load(src) {
  let i = images.get(src)
  if (!i) {
    i = new Image()
    i.decoding = 'async'
    i.onload = () => window.dispatchEvent(new Event('art-ready'))
    i.src = src
    images.set(src, i)
  }
  return i.complete && i.naturalWidth ? i : null
}
const tau = 2 * Math.PI,
  colors = ['#ffcd3a', '#ef8177', '#91daff', '#99f5bb']
const canvas = document.querySelector('#stage'),
  backdrop = document.querySelector('#backdrop')
const foreground = canvas.getContext('2d'),
  ground = backdrop.getContext('2d', { alpha: false })
let g = foreground,
  backdropKey = ''
const widths = new Map()
window.addEventListener('art-ready', () => {
  backdropKey = ''
})
const fill = (x, y, w, h, c) => {
  g.fillStyle = c
  g.fillRect(x, y, w, h)
}
const dot = (x, y, r, c) => {
  g.beginPath()
  g.arc(x, y, r, 0, tau)
  g.fillStyle = c
  g.fill()
}
function line(x, y, a, b, c, w = 0.06) {
  g.strokeStyle = c
  g.lineWidth = w
  g.beginPath()
  g.moveTo(x, y)
  g.lineTo(a, b)
  g.stroke()
}
function label(x, y, t, bg, fg = '#fffdec', size = 0.52) {
  g.save()
  g.translate(x, y)
  g.scale(0.01, 0.01)
  g.font = '900 ' + size * 100 + 'px "Microsoft YaHei",sans-serif'
  const key = size + '|' + t
  let w = widths.get(key)
  if (!w) {
    w = g.measureText(t).width + 43
    if (widths.size >= 128) widths.clear()
    widths.set(key, w)
  }
  g.fillStyle = bg
  g.beginPath()
  g.roundRect(-w / 2, -39, w, 78, 26)
  g.fill()
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = fg
  g.fillText(t, 0, 3)
  g.restore()
}
export function resize() {
  const width = Math.round(Math.min(2240, canvas.clientWidth * Math.min(2, devicePixelRatio)) / 36) * 36
  if (width && width !== canvas.width) {
    canvas.width = width
    canvas.height = (width / 36) * 20
    backdrop.width = width
    backdrop.height = canvas.height
    backdropKey = ''
  }
}
function background(s, t) {
  const m = maps[s.map],
    i = load(mapURL(s.map))
  fill(0, 0, 36, 20, '#84def1')
  if (i) {
    const w = i.naturalWidth,
      h = i.naturalHeight
    if (m.top > 0) g.drawImage(i, 0, 0, w, 2, 0, 0, 36, m.top + 0.02)
    g.drawImage(i, 0, m.top, 36, m.height)
    if (s.map === 0) g.drawImage(i, 1540, 460, 65, 89, 28.84, 11.2, 1.08, 1.78)
    if (s.map === 2) g.drawImage(i, w * 0.51, h * 0.852, w * 0.1, h * 0.148, 25.96, 14.144, 4.55, 2.456)
    if (m.top + m.height < 20)
      g.drawImage(i, 0, h - 2, w, 2, 0, m.top + m.height - 0.03, 36, 20 - m.top - m.height + 0.03)
  }
  // Define playable edges clearly, including the walkable parts of each panorama.
  for (const [x, y, w, h] of m.ground) {
    fill(x, y, w, Math.min(h, 0.24), '#46354cbf')
    fill(x, y, w, 0.074, '#fff3b7')
    if (s.map === 0 || s.map === 3 || s.map === 4) {
      fill(x, y + 0.22, w, Math.min(h - 0.2, 0.25), '#3b364a99')
      if (s.map === 0) fill(x, y + 0.42, w, 8, '#47335033')
    }
  }
  if (s.map === 0 && i) {
    // The overview includes a miniature spawn marker. Keep the actor layer legible.
    g.drawImage(i, 260, 500, 55, 49, 6.05, 11.99, 0.96, 1)
  }
  if (s.phase === 'build') {
    fill(0, 0, 36, 20, '#17203418')
    for (let x = 0; x <= 36; x++) line(x, 0, x, 20, '#22345359', 0.026)
    for (let y = 0; y <= 20; y++) line(0, y, 36, y, '#22345359', 0.026)
    safeZones(s.map).forEach((z, i) => {
      fill(z.x, z.y, 4, 4, '#b8334554')
      label(z.x + 2, z.y + 0.53, (i ? '终点' : '起点') + ' · 禁建', '#802f43')
    })
  }
}
function flag(s, t) {
  const [x, y] = maps[s.map].goal
  line(x, y, x, y - 3.12, '#43283c', 0.12)
  dot(x, y - 3.12, 0.12, '#fff3ac')
  g.fillStyle = '#f13940'
  g.beginPath()
  g.moveTo(x, y - 3)
  g.quadraticCurveTo(x - 0.65, y - 3.24, x - 1.6, y - 2.92 + Math.sin(t * 4) * 0.14)
  g.lineTo(x - 1.6, y - 2.08 + Math.sin(t * 4) * 0.14)
  g.quadraticCurveTo(x - 0.8, y - 2.4, x, y - 2.1)
  g.fill()
}
function rectStroke(b, c, width = 0.09) {
  g.strokeStyle = c
  g.lineWidth = width
  g.strokeRect(b.x, b.y, b.w, b.h)
}
function piece(b, time, world) {
  const { x, y, k, r, id } = b
  if (k === 'boat') {
    fill(x, y, b.w, b.h, '#98423c')
    fill(x, y, b.w, 0.14, '#fff1cc')
    return
  }
  const { w, h } = items[k],
    i = load(itemURL(k))
  g.save()
  g.translate(x + b.w / 2, y + b.h / 2)
  g.rotate((r * Math.PI) / 2 + (b.angle || 0))
  g.translate(-w / 2, -h / 2)
  if (k === 'wood' && i) g.drawImage(i, 10, 95, 280, 74, 0, 0, w, h)
  else if (
    [
      'blue_platform',
      'red_platform',
      'purple_platform',
      'fan_platform',
      'linear_saw',
      'trigger_spikes',
    ].includes(k)
  ) {
    const color =
      { blue_platform: '#4289b1', red_platform: '#bc6551', purple_platform: '#8e63a6' }[k] || '#606777'
    fill(0, 0, w, h, '#423646')
    fill(0.07, 0.07, w - 0.14, h - 0.19, color)
    fill(0.08, 0.07, w - 0.16, 0.1, '#fff1c3a8')
    for (let a = 0.14; a < w - 0.6; a++) line(a, 0.8, a + 0.65, 0.16, '#f5f6de80', 0.09)
    if (k.endsWith('platform')) label(w / 2, 0.5, k === 'red_platform' ? '↗' : '➜', color)
  } else if (k === 'spinning_saw' || k === 'wrecking_ball' || k === 'boxing_glove') {
    fill(0, 0, 1, 1, '#77483b')
    dot(0.5, 0.5, 0.37, '#aaa5a2')
    dot(0.5, 0.5, 0.19, '#564a48')
  } else if (k === 'crumbling_block') {
    fill(0, 0, 1, 1, '#796871')
    fill(0.04, 0.04, 0.92, 0.87, '#d1c5b6')
    line(0.2, 0, 0.45, 0.45, '#847773')
    line(0.45, 0.45, 0.31, 0.9, '#847773')
  } else if (k === 'ferris_wheel' && world) {
    for (const q of world.solids.filter((q) => q.id >= 200 + id * 4 && q.id < 204 + id * 4)) {
      const u = q.x + 1 - x - b.w / 2,
        v = q.y + 0.3 - y - b.h / 2
      const [dx, dy] = dirs[r]
      line(w / 2, h / 2, w / 2 + dx * u + dy * v, h / 2 + dx * v - dy * u, '#645260', 0.13)
    }
    dot(w / 2, h / 2, 0.45, '#ffb944')
  } else if (k === 'coin') {
    g.translate(0.5, 0.5 + Math.cos(time * 5) * 0.08)
    g.scale(0.35 + 0.65 * Math.abs(Math.cos(time * 2.5)), 1)
    dot(0, 0, 0.51, '#ff9c09')
    dot(0, 0, 0.44, '#ffef64')
    dot(0, 0, 0.31, '#ffc325')
    fill(-0.06, -0.19, 0.12, 0.38, '#ffffbc')
  } else if (k === 'door' && world) {
    const c = world.solids.find((c) => c.id === id)
    if (i) g.drawImage(i, 0, 0, w, r % 2 ? c.w : c.h)
  } else if (i) {
    if (k === 'black_hole') {
      g.translate(0.5, 0.5)
      g.rotate(time * 5)
      g.scale(1.7, 1.7)
      g.translate(-0.5, -0.5)
    }
    if (k === 'crossbow') {
      g.translate(0.5, 1)
      g.rotate(Math.PI / 2)
      g.drawImage(i, -0.9, -0.6, 1.8, 1.2)
    } else if (k === 'ice' || k === 'honey_glue') g.drawImage(i, 0, 0.72, w, 0.44)
    else g.drawImage(i, 0, 0, w, h)
    if (k === 'fan')
      for (let a = 0; a < 8; a++) {
        const u = 0.3 + ((a * 79) % 23) / 10,
          v = -((time * 6 + a * 1.6) % 9)
        line(u, v, u, v - 0.7, '#ffffffe0', 0.05)
      }
    if (['crossbow', 'cannon', 'hockey_shooter', 'treadmill', 'one_way_door'].includes(k))
      label(w / 2, h * 0.5, '➜', '#352835ce', '#fff093', 0.5)
  } else fill(0, 0, w, h, '#956c4f')
  g.restore()
}
function hazard(a, world, t) {
  const { kind, x, y, w, h } = a,
    cx = x + w / 2,
    cy = y + h / 2
  if (kind === 'sea') {
    fill(0, y, 36, 5, '#2b75c88c')
    return
  }
  if (kind === 'wreck' || kind === 'saw') {
    const b = world.sprites.find((b) => b.id === a.id)
    if (b) line(b.x + b.w / 2, b.y + b.h / 2, cx, cy, '#534141', 0.13)
    if (kind === 'wreck') {
      dot(cx, cy, 1, '#912d36')
      dot(cx - 0.27, cy - 0.26, 0.42, '#cf4341')
      return
    }
  }
  if (kind === 'saw' || kind === 'thresher') {
    for (let j = 0; j < (kind === 'saw' ? 1 : 3); j++) {
      const r = kind === 'saw' ? w / 2 : 1.05
      g.save()
      g.translate(kind === 'saw' ? cx : x + j * 1.96 + 1, cy)
      g.rotate(t * 7)
      g.beginPath()
      for (let i = 0; i < 28; i++) {
        const a = (i * tau) / 28,
          d = i % 2 ? r : r * 0.7
        g.lineTo(Math.sin(a) * d, Math.cos(a) * d)
      }
      g.closePath()
      g.fillStyle = '#ede2d6'
      g.fill()
      g.strokeStyle = '#5f4b54'
      g.lineWidth = 0.067
      g.stroke()
      dot(0, 0, r * 0.53, '#898183')
      dot(0, 0, r * 0.26, '#bb3c35')
      g.restore()
    }
  } else if (kind === 'spikes') {
    fill(x, y, w, h, '#dd393e99')
    for (let i = 0.16; i < w; i += 0.3) line(x + i, y, x + i - 0.13, y + h, '#fff1db', 0.1)
  } else if (kind === 'punch') fill(x, y, w, h, '#c93139')
  else if (kind === 'flame' || kind === 'fireball') {
    dot(cx, cy, w * 0.65, '#ee551e')
    dot(cx, cy, w * 0.42, '#ffdc39')
  } else if (kind === 'arrow' || kind === 'puck') {
    dot(cx, cy, 0.23, '#352638')
    dot(cx, cy, 0.12, '#ff7a34')
  }
}
function animal(p, mine, i, t) {
  const img = load(skinURL(p.skin))
  if (p.out || p.cannon) return
  const dancing = p.keys & 64 || p.finish,
    run = Math.abs(p.vx) > 1 && p.ground
  const a = Math.sin(t * (dancing ? 15 : run ? 23 : 4) + i),
    dy = dancing ? 0.2 : run ? 0.09 : 0.025
  const x = p.x,
    y = p.y - Math.abs(a) * dy,
    h = p.h
  g.save()
  if (p.ground) {
    g.fillStyle = '#291e3947'
    g.beginPath()
    g.ellipse(x, p.y, 0.63, 0.11, 0, 0, tau)
    g.fill()
  }
  g.translate(x, y - h / 2)
  g.scale(p.dir || 1, 1)
  g.rotate(
    p.dead ? p.dead * 0.18 : dancing ? a * 0.33 : run ? 0.15 + a * 0.09 : clamp(p.vy * 0.009, -0.15, 0.15),
  )
  if (p.dead) g.globalAlpha = 0.7
  if (img) {
    const w = clamp((img.naturalWidth / img.naturalHeight) * 1.95, 1.1, 2.35)
    g.drawImage(img, -w / 2, -h / 2, w, h)
  } else dot(0, 0, 0.6, colors[i])
  if (p.jet) {
    fill(-0.73, -0.42, 0.32, 0.88, '#ab452e')
    dot(-0.56, 0.54, 0.14, '#ffcc55')
  }
  g.restore()
  if (!p.dead) {
    const title = p.finish ? '✓' : mine ? '我' : p.seat + 'P'
    label(
      x,
      Math.max(0.52, y - h - 0.74),
      title + (p.gold ? ' ●' + p.gold : ''),
      mine ? '#ffce32' : colors[i],
      '#412c3c',
      0.49,
    )
  }
}
// Keep a copy of the cells beneath the fingertip outside the active board.
// Copy only on a changed preview, with no pixel readback or new resources.
export function detail(target, b) {
  const ctx = target.getContext('2d')
  const cell = canvas.width / 36
  const w = Math.max(12, (b.h + 1) * 2.4)
  const h = w / 2.4
  const x = clamp(b.x + b.w / 2 - w / 2, 0, 36 - w)
  const y = clamp(b.y + b.h / 2 - h / 2 - 0.5, 0, 20 - h)
  for (const layer of [backdrop, canvas])
    ctx.drawImage(layer, x * cell, y * cell, w * cell, h * cell, 0, 0, target.width, target.height)
}
export function render(s, level, people, seat, ghost, error, t) {
  if (!canvas.width) return
  g.setTransform(canvas.width / 36, 0, 0, canvas.width / 36, 0, 0)
  const time = s.time
  g.clearRect(0, 0, 36, 20)
  const world = scene(level, time, s.fx, s.damage, s.shots)
  const key = s.map + ':' + (s.phase === 'build')
  if (key !== backdropKey) {
    backdropKey = key
    g = ground
    g.setTransform(canvas.width / 36, 0, 0, canvas.width / 36, 0, 0)
    background(s, t)
    g = foreground
  }
  if (s.map === 0 || !load(mapURL(s.map))) flag(s, t)
  for (const b of world.sprites) piece(b, t, world)
  for (const b of world.solids) {
    if (b.one) fill(b.x, b.y, b.w, b.h, b.k === 'plane' ? '#fffefd' : '#62d9f9')
    if (b.k === 'ferris_wheel') fill(b.x, b.y, b.w, b.h, '#466079')
  }
  for (const a of world.hazards) hazard(a, world, t)
  for (const [x, y] of s.bees)
    for (let i = 0; i < 8; i++)
      dot(
        x + 0.38 * Math.sin(i * 5 + t * 8),
        y + 0.38 * Math.cos(i * 2 + t * 10),
        0.12,
        i % 2 ? '#493926' : '#ffd400',
      )
  if (s.phase === 'build' && ghost) {
    const b = ghost
    const color = error ? '#ff374886' : items[b.k].bomb ? '#ff97278a' : '#33ff9696'
    fill(b.x, b.y, b.w, b.h, color)
    g.globalAlpha = 0.76
    piece(b, 0)
    g.globalAlpha = 1
    rectStroke(b, error ? '#bc2033' : '#13685c')
    label(
      clamp(b.x + b.w / 2, 3, 33),
      Math.max(1, b.y - 0.72),
      error || items[b.k].name,
      error ? '#ad2a38' : '#176855',
    )
  }
  if (s.blast.length && s.tick - s.blast[3] < 30) {
    const [x, y, w, start] = s.blast
    g.globalAlpha = 1 - (s.tick - start) / 30
    dot(x + w / 2, y + w / 2, w * 0.72, '#ffaa26')
    dot(x + w / 2, y + w / 2, w * 0.55, '#fffdd4')
    g.globalAlpha = 1
  }
  const [x, y] = maps[s.map].start
  const actors =
    people[0].x !== undefined
      ? people
      : people.map((p, i) =>
          p.x === undefined
            ? { ...p, x: x + (i - (people.length - 1) / 2) * 1.22, y, h: 1.85, vy: 0, dir: 1 }
            : p,
        )
  for (const own of [false, true])
    actors.forEach((p, i) => {
      if ((p.seat === seat) === own) animal(p, own, i, t)
    })
}
