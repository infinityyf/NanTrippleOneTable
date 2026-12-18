import { lead } from './motion.js'
import { visibility, stepClear } from './navigation.js'
import { asset } from './sdk/resources.js'
import { area, distance, maps } from './maps.js'
import { icon, fatal } from './catalog.js'
import { tracks, travel, swept, along, dangerAreas } from './hazards.js'

const cache = new Map()
function bitmap(path) {
  if (!cache.has(path)) {
    const img = new Image()
    img.src = asset('play/' + path + '.png')
    cache.set(path, img)
  }
  const img = cache.get(path)
  return img.complete && img.naturalWidth ? img : null
}
function dot(c, x, y, r, col, stroke = '', w = 1) {
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.fillStyle = col
  c.fill()
  if (stroke) {
    c.strokeStyle = stroke
    c.lineWidth = w
    c.stroke()
  }
}
function line(c, a, b, w, col) {
  c.beginPath()
  c.moveTo(a.x, a.y)
  c.lineTo(b.x, b.y)
  c.lineWidth = w
  c.strokeStyle = col
  c.stroke()
}
function label(c, s, x, y, color = '#fff', size = 12) {
  c.font = 'bold ' + size + 'px "Microsoft YaHei",sans-serif'
  c.textAlign = 'center'
  c.lineJoin = 'round'
  c.lineWidth = 3
  c.strokeStyle = '#061421ed'
  c.fillStyle = color
  c.strokeText(s, x, y)
  c.fillText(s, x, y)
}
function rect(c, x, y, w, h, col, r = 2) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fillStyle = col
  c.fill()
}
function light(c, x, y, r, color) {
  const g = c.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, color)
  g.addColorStop(1, 'transparent')
  dot(c, x, y, r, g)
}
// The sprite sheet contains four rows, separated by transparent gutters.
function prop(c, i, x, y, size) {
  const img = bitmap(i < 16 ? 'icons/furniture' : 'icons/fixtures')
  i %= 16
  if (!img) return
  const col = i % 4,
    row = Math.floor(i / 4),
    sx = [0, 312, 625, 943, 1261],
    sy = [0, 306, 624, 927, 1247]
  c.drawImage(
    img,
    sx[col] + 2,
    sy[row] + 1,
    sx[col + 1] - sx[col] - 4,
    sy[row + 1] - sy[row] - 3,
    x - size / 2,
    y - size,
    size,
    size,
  )
}
function polygon(points, close = true) {
  const path = new Path2D()
  path.moveTo(...points[0])
  for (const p of points.slice(1)) path.lineTo(...p)
  if (close) path.closePath()
  return path
}
const tones = {
  1: '337686 7042a0 833952 337592 773788 927f54 438a88 765985 64489b 864969 906a52 904263 567984 424f99 345c96',
  2: '6f8c4d 979142 7a7065 894c55 658562 946158 8b4a35 996744 746b65 926831 9e823d 925e3b 687539 658440 7b5231',
  3: '978439 4068b9 47978d b75854 8b5abe a15479 649946 407894 a06836 95478f 777573 74a341 3c998d 934887',
  4: '918145 8d7447 b1563d b68740 b2563e 6b956e b35442 307d85 7b9253 9e7141 a5804e 966543 466c50 927345 b15042 a47e47 668574 91744e b65b44 81472c 466c50 466c50',
  5: 'aa4733 aa4733 457091 82834b b45737 986338 868452 3d7678 9c432e 9c6736 a44639 4a5c99 a37241 85814f 926133 b04938 544982 9b452d 85814f 9e4434',
  6: '3a8567 629748 337e77 388867 6a954a 3f9682 70a552 34885c 65a051 438f79 6a9856 367e70 328665 a04132 a54233 656246',
  7: '75429f 683898 9c4ba2 632d96 953ea2 674397 843d9f 713598 8c3b91 73449e 6d4994 452f65 6d3d99 583a9c 914591',
  8: 'a27548 a57c50 9f6e39 bb884c bb884c c46e51 b0885b ba8950 936838 b0885b a78042 a57c45 947035 967442 ae885b 94603e 955037 8d4534 b55c40 b55c40',
  9: '948035 875941 957735 74814c 676943 896146 807031 886245',
  10: '565a70 636297 768055 8a5687 9f7141 724d9a 486d85 a04747 598453',
  11: '756bad ba924a 913c8d 534c7d 499896 ac464f a07b38 5b6c9a 38978e',
  12: '3f707c 326179 5b7889 8a4859 565366 436279 776c5d 595170 875b47 454361 546e83 517192 794c68 396076 3e795e',
  13: '43617b 566289 727d55 814f7d 99613e 674888 417581 a34c46 36674a',
}
const halls = [
  '',
  '3a4273',
  '785932',
  '66677a',
  '984c39',
  '898053',
  '746b3b',
  '432b5d',
  'ac834b',
  '605934',
  '646477',
  '615c94',
  '3e586b',
  '344458',
]
// Draw the same registered picture at three scales. A new area is decoded once.
export function prepare(i) {
  bitmap('scenes/' + i)
}
function backdrop(c, m) {
  const image = bitmap('scenes/' + m.id)
  if (!image) return false
  c.imageSmoothingQuality = 'medium'
  c.drawImage(image, ...m.frame)
  return true
}
const outlines = new Map()
function plan(m) {
  if (outlines.has(m.id)) return outlines.get(m.id)
  const sheet = document.createElement('canvas')
  sheet.width = 1200
  sheet.height = 900
  const c = sheet.getContext('2d')
  const hull = new Path2D()
  const palette = tones[m.id].split(' ')
  c.lineJoin = c.lineCap = 'round'
  for (const s of m.shapes) hull.addPath(polygon(s.vertices))
  c.fillStyle = '#0b142b88'
  c.fillRect(0, 0, 1200, 900)
  c.globalCompositeOperation = 'destination-out'
  c.fillStyle = '#000'
  c.fill(hull)
  c.globalCompositeOperation = 'source-over'
  c.strokeStyle = '#d8faffb8'
  c.lineWidth = 4
  c.stroke(hull)
  c.fillStyle = '#' + halls[m.id] + '44'
  c.fill(hull)
  for (const s of m.shapes)
    if (s.i >= 0) {
      c.fillStyle = '#' + (palette[s.i] || halls[m.id]) + '76'
      c.fill(polygon(s.vertices))
    }
  c.fillStyle = '#070e20be'
  c.strokeStyle = '#b3d0da'
  c.lineWidth = 2
  for (const s of m.holes) {
    const path = polygon(s.vertices)
    c.stroke(path)
    c.fill(path)
  }
  c.fillStyle = '#130f2047'
  for (const s of m.solids) c.fill(polygon(s.vertices))
  c.strokeStyle = '#16101e'
  c.lineWidth = 5
  for (const v of m.walls) c.stroke(polygon(v, false))
  outlines.set(m.id, sheet)
  return sheet
}
function fixtures(c, m, t) {
  if (m.id === 13) return
  const { x, y } = m.nodes[0]
  light(c, x, y, 23, '#ffb43455')
  dot(c, x, y, 10, '#281c21', '#f1b867', 1.6)
  dot(c, x, y - 2, 7, '#bd322a', '#662027', 1.5)
  dot(c, x - 1, y - 4, 5, '#ff5a35')
  dot(c, x - 3, y - 6, 2, '#ffcb93')
  if (m.id === 4) {
    prop(c, 4, 704, 310, 49)
    prop(c, 27, 680, 801, 54)
    prop(c, 24, 452, 797, 42)
  }
  if (m.id === 3)
    for (const i of [0, 11]) {
      const q = m.nodes[i]
      light(c, q.x, q.y, 24 + 4 * Math.sin(t * 2), '#45ffe1ac')
      prop(c, 2, q.x, q.y + 7, 40)
    }
}
function dangerZone(c, n, blocked = false) {
  const vertices = n.vertices
  const fill = blocked ? '#0d0e18e8' : '#ff391a36',
    stroke = blocked ? '#ba7d54' : '#ff5b45'
  if (!vertices) {
    dot(c, n.x, n.y, n.r, fill, stroke, 3)
    return
  }
  const path = polygon(vertices)
  c.save()
  c.lineWidth = 3
  c.fillStyle = fill
  c.strokeStyle = stroke
  c.fill(path)
  c.stroke(path)
  c.clip(path)
  c.beginPath()
  for (let x = -900; x < 1200; x += 19) {
    c.moveTo(x, 0)
    c.lineTo(x + 900, 900)
  }
  c.strokeStyle = blocked ? '#d0884329' : '#ff773536'
  c.lineWidth = 6
  c.stroke()
  c.restore()
}
function doors(c, m) {
  for (const [[x, y], [a, b]] of m.doors || []) {
    line(c, { x, y }, { x: a, y: b }, 9, '#34131b')
    line(c, { x, y }, { x: a, y: b }, 5, '#ffad4b')
    label(c, '锁', (x + a) / 2, (y + b) / 2 + 5, '#ffeec1', 14)
  }
}
function alertArea(c, m, e, mini) {
  const info = tracks[e.name]
  if (!info) {
    if (fatal.includes(e.name)) {
      for (const zone of dangerAreas(m, e.name, e.i)) dangerZone(c, zone)
    } else if (e.name !== '锁门' && !(e.name === '随机锁门' && !e.z)) {
      const q = m.nodes[e.i]
      dot(c, q.x, q.y, 22, '#ff4d2330', '#ff8955', 3)
    }
    return
  }
  const at = travel(info, e.fraction),
    q = along(info, at)
  c.save()
  c.lineJoin = c.lineCap = 'round'
  const paint = (points, color, width) => {
    if (points.length === 2 && points[0].x === points[1].x && points[0].y === points[1].y) {
      dot(c, points[0].x, points[0].y, width / 2, color)
      return
    }
    c.beginPath()
    for (const p of points) c.lineTo(p.x, p.y)
    c.strokeStyle = color
    c.lineWidth = width
    c.stroke()
  }
  const remaining = swept(info, Math.max(0, at), info.length)
  paint(remaining, '#ff342334', 2 * info.radius)
  c.setLineDash([9, 6])
  paint(remaining, '#ff9367c4', 3)
  c.setLineDash([])
  if (at >= 0) paint(swept(info, at, at), '#f1382cdd', 2 * info.radius)
  if (mini) marker(c, q, '#ffdf68', 13)
  else if (at >= 0) {
    c.translate(q.x, q.y)
    c.rotate(q.angle)
    if (e.name === '校车') {
      c.scale(-1, 0.68)
      prop(c, 9, 0, 52, 112)
    } else if (e.name === '滚石') {
      c.rotate(at / 24)
      dot(c, 0, 0, 24, '#554135', '#281f27', 2)
      dot(c, -5, -6, 16, '#786655')
      dot(c, -12, -13, 5, '#a58a6b')
    } else {
      for (const x of [-24, 0, 24]) {
        const car = along(info, at + x)
        c.save()
        c.rotate(-q.angle)
        c.translate(car.x - q.x, car.y - q.y)
        c.rotate(car.angle)
        for (const y of [-13, 13]) {
          dot(c, -6, y, 3, '#202236', '#090e1f', 1)
          dot(c, 6, y, 3, '#202236', '#090e1f', 1)
        }
        c.fillStyle = '#be332d'
        c.strokeStyle = '#351926'
        c.lineWidth = 1.5
        c.beginPath()
        c.roundRect(-11, -13, 22, 26, 6)
        c.fill()
        c.stroke()
        c.fillStyle = '#192138'
        c.fillRect(-7, -9, 11, 18)
        line(c, { x: -5, y: -8 }, { x: -5, y: 8 }, 3, '#6b4457')
        line(c, { x: 1, y: -10 }, { x: 1, y: 10 }, 2, '#e9ac58')
        line(c, { x: 6, y: -10 }, { x: 6, y: 10 }, 2, '#fa6930')
        for (const y of [-7, 7]) dot(c, 8, y, 2, '#fff7ae', '#b46128')
        c.restore()
      }
    }
  }
  c.restore()
}
function effects(c, m, f, t) {
  const e = f.alert
  if (m.id === 3) {
    for (const i of [2, 9, 12, 13]) {
      const n = m.nodes[i],
        danger = e?.name === '传送干扰' || e?.name === '穿梭机故障'
      const color = danger ? '#ff443d' : '#59ffc6'
      light(c, n.x + 14, n.y - 21, 12 + (danger ? 6 * Math.sin(t * 9) : 0), color + 'af')
      dot(c, n.x + 14, n.y - 21, 3, color, '#05112b', 1.3)
    }
  }
  if (m.id === 4) {
    const q = m.nodes[10]
    if (!f.blocked.includes(10)) {
      const drop = e?.name === '吊灯' ? 1 - e.fraction : 0
      prop(c, 3, q.x + drop * Math.sin(t * 26) * 6, q.y - 9 + drop * 21, 70)
    }
  }
  if (!e || e.z !== (m.id === 13 ? 1 : 0)) return
  if (e.name === '纵火') {
    const n = m.nodes[e.i]
    for (let j = 0; j < 8; j++) {
      const x = n.x - 35 + j * 10,
        y = n.y + Math.sin(j * 13) * 16
      light(c, x, y, 29, '#ff4b00a3')
      for (let i = 0; i < 5; i++)
        dot(c, x + Math.sin(t * 8 + j + i) * 2, y - 4 * i, 8 - i * 1.15, i < 2 ? '#ffcc53' : '#fc582c')
    }
  }
}

function telegraph(c, m, f) {
  const target = m.nodes[f.warning.i]
  c.save()
  c.setLineDash([10, 6])
  line(c, f.beast, target, 4, '#ff614b')
  for (const zone of dangerAreas(m, '热线', target.i)) dangerZone(c, zone)
  c.restore()
}
function marker(c, q, color, r = 10) {
  dot(c, q.x, q.y, r, '#092032', color, 2)
  dot(c, q.x, q.y, r * 0.52, color)
}
export function drawMap(canvas, v, full = false) {
  if (!canvas || !v.field) return
  const f = v.field,
    p = v.self,
    m = area(v, p.z),
    c = canvas.getContext('2d')
  c.resetTransform()
  c.fillStyle = '#091927'
  c.fillRect(0, 0, canvas.width, canvas.height)
  if (full) c.scale(canvas.width / 1200, canvas.height / 900)
  else {
    c.translate(canvas.width / 2, canvas.height / 2)
    c.scale(canvas.width / 470, canvas.height / 470)
    c.translate(-p.x, -p.y)
  }
  c.lineCap = 'round'
  if (!backdrop(c, m) && full && canvas.id === 'plan') {
    const img = cache.get('scenes/' + m.id)
    if (!img.complete)
      img.addEventListener(
        'load',
        () => {
          if (canvas.isConnected) drawMap(canvas, v, true)
        },
        { once: true },
      )
  }
  c.drawImage(plan(maps[m.id]), 0, 0)
  doors(c, m)
  for (const n of m.nodes) {
    if (!p.z && f.blocked.includes(n.i)) dangerZone(c, dangerAreas(m, '废墟', n.i)[0], true)
    if (full) {
      const facilities = Object.entries(m.tools)
        .filter(([, arr]) => arr.includes(n.i))
        .map(([k]) => k)
      label(c, n.title, n.x, n.y + 5, n.i === 0 ? '#ffe898' : '#fff', n.r < 43 ? 17 : 21)
      if (facilities.length) label(c, facilities.join(' · '), n.x, n.y + 26, '#85ffef', 15)
    }
  }
  if (p.route?.length) {
    c.save()
    c.setLineDash(full ? [8, 6] : [15, 10])
    let last = p
    for (const q of p.route) {
      line(c, last, q, full ? 4 : 5, '#65ffdd')
      last = q
    }
    c.restore()
  }
  for (const j of f.jobs)
    if (j.z === p.z) {
      const q = m.nodes[j.i]
      marker(c, { x: q.x, y: q.y - (full ? 27 : 0) }, j.type === 'job' ? '#ffdb54' : '#fd7f86', full ? 11 : 8)
    }
  if (f.ring) dot(c, m.nodes[0].x, m.nodes[0].y, f.ring, 'transparent', '#ffce64', 5)
  if (f.warning) telegraph(c, m, f)
  if (f.ray) {
    line(c, f.beast, f.ray, 66, '#a8fff950')
    line(c, f.beast, f.ray, 6, '#97ecff')
  }
  for (const q of f.pins)
    if (q.z === p.z) marker(c, q, q.kind === 'body' ? '#6ca3ff' : '#ff715e', full ? 10 : 9)
  if (f.alert && f.alert.z === p.z) alertArea(c, m, f.alert, true)
  for (const q of f.alert?.rabbits || []) marker(c, q, 'white', 18)
  if (f.ping) dot(c, f.ping.x, f.ping.y, 270, 'transparent', f.hot ? '#ec5353' : '#58ff8a', 7)
  if (Number.isFinite(p.x)) marker(c, p, '#4fffd6', full ? 14 : 11)
}
let cam = null,
  lastFrame = 0,
  previous = new Map()
export function resetCamera() {
  previous.clear()
  cam = null
  lastFrame = 0
}
export function paint(canvas, v, now, nickname, intent) {
  const f = v.field,
    p = v.self,
    m = area(v, p.z),
    w = canvas.clientWidth,
    h = canvas.clientHeight
  if (!w || !h) return
  const ratio = Math.min(devicePixelRatio, 2)
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio)
    canvas.height = Math.round(h * ratio)
  }
  const c = canvas.getContext('2d'),
    zoom = p.scope ? 0.55 : Math.max(1.08, Math.min(4.4, w / (w < 650 ? 290 : 466), h / 295))
  const footing = area(v, p.z, p)
  const ahead = lead(footing, p, intent, now)
  const elapsed = Math.max(0, now - lastFrame)
  const blend = 1 - Math.exp(-elapsed / 46)
  const follow = ahead === p ? blend : 1 - Math.exp(-elapsed / 22)
  lastFrame = now
  if (
    !cam ||
    distance(cam, p) > 130 ||
    cam.seat !== p.id ||
    (!p.dead && !p.anchor && !stepClear(footing, cam, ahead))
  ) {
    cam = { ...p, seat: p.id }
    previous.clear()
  }
  cam.x += (ahead.x - cam.x) * follow
  cam.y += (ahead.y - cam.y) * follow
  c.setTransform(ratio, 0, 0, ratio, 0, 0)
  c.fillStyle = '#04101b'
  c.fillRect(0, 0, w, h)
  if (p.inside) {
    label(c, '在鹈鹕腹中等待救援', w / 2, h / 2, '#ffdeaa', 18)
    return
  }
  c.save()
  c.translate(w / 2, h / 2)
  c.scale(zoom, zoom)
  c.translate(-cam.x, -cam.y + 20)
  if (!backdrop(c, m)) {
    c.restore()
    label(c, '正在载入' + m.name, w / 2, h / 2, '#fff', 18)
    return
  }
  const t = now / 1000
  if (!p.dead && f.vision < 1000) {
    const shade = polygon(visibility(m, p))
    shade.rect(-1200, -900, 3600, 2700)
    c.fillStyle = f.night ? '#0509139c' : '#04081770'
    c.fill(shade, 'evenodd')
  }
  fixtures(c, m, t)
  effects(c, m, f, t)
  doors(c, m)
  if (p.route?.length) {
    c.save()
    c.setLineDash([0.6, 8])
    c.lineCap = 'round'
    c.lineDashOffset = -14 * t
    let last = p
    for (const q of p.route) {
      line(c, last, q, 2.6, '#98ffdecc')
      last = q
    }
    c.restore()
  }
  for (const [k, indices] of Object.entries(m.tools))
    for (const i of indices) {
      const n = m.nodes[i]
      if (distance(p, n) > f.vision + 60) continue
      const j = Object.entries(m.tools)
        .filter(([, v]) => v.includes(i))
        .findIndex(([key]) => key === k)
      const dx = n.x + (j ? 23 : -23),
        dy = n.y + 6
      dot(c, dx, dy, 10, '#102438', '#b3d2cf', 1)
      const img = icon[k] && bitmap('icons/' + icon[k])
      if (img) c.drawImage(img, dx - 10, dy - 10, 20, 20)
      else label(c, k[0], dx, dy + 3, '#dffbfc', 10)
      label(c, k, dx, dy + 19, '#b3f5fd', 8)
    }
  for (const j of f.jobs) {
    if (j.z !== p.z) continue
    const n = m.nodes[j.i],
      color = j.type === 'job' ? '#ffdb54' : '#ff858f',
      y = n.y - 23 + Math.sin(t * 3) * 3
    light(c, n.x, n.y, 47, color + '45')
    dot(c, n.x, y, 10, '#0c1b27', color, 2)
    label(c, '!', n.x, y + 5, color, 14)
  }
  for (const q of f.pins)
    if (q.kind === 'egg' && p.z === q.z) {
      dot(c, q.x, q.y + 8, 5, '#ffe1b0', '#704f3b')
      label(c, q.label, q.x, q.y + 23, '#fff3ca', 9)
    }
  for (const q of f.tokens) dot(c, q.x, q.y, 7, '#a738ef', '#efbaff', 2)
  if (f.ring) dot(c, m.nodes[0].x, m.nodes[0].y, f.ring, 'transparent', '#ffd18c', 4)
  if (f.warning) telegraph(c, m, f)
  if (f.beast) prop(c, 11, f.beast.x, f.beast.y + 18 + Math.sin(t * 4) * 3, 110)
  if (f.ray) {
    line(c, f.beast, f.ray, 66, '#a8fff950')
    line(c, f.beast, f.ray, 6, '#ccffff')
  }
  if (f.alert) {
    const e = f.alert
    if (e.z === p.z) {
      const n = m.nodes[e.i]
      alertArea(c, m, e, false)
      if (!tracks[e.name] && e.name !== '锁门' && e.name !== '地陷' && distance(p, n) > 55)
        label(c, e.name, n.x, n.y - 39, '#ff948d', 13)
    }
    if (e.monster) label(c, e.name, e.monster.x, e.monster.y, '#ff5973', 20)
    for (const q of e.rabbits) {
      const img = bitmap('roles/rabbit')
      if (img) c.drawImage(img, q.x - 15, q.y - 22 + Math.sin(t * 12) * 4, 30, 30)
    }
  }
  for (const i of f.blocked)
    if (!p.z) {
      const q = m.nodes[i]
      dangerZone(c, dangerAreas(m, '废墟', i)[0], true)
      label(c, '封路', q.x, q.y)
    }
  const next = new Map(),
    tags = []
  function draw(q, corpse = false) {
    const key = q.me ? 'me' : q.id + '-' + q.color
    let a = previous.get(key)
    const k =
      !corpse && !q.me && q.id && a && distance(a, q) < 80 && (q.ghost || stepClear(m, a, q)) ? blend : 1
    let x = k === 1 ? q.x : a.x + (q.x - a.x) * k,
      y = k === 1 ? q.y : a.y + (q.y - a.y) * k
    if (q.me) {
      x = cam.x
      y = cam.y
    }
    if (!corpse) next.set(key, { x, y, z: q.z })
    c.save()
    c.translate(x, y)
    c.save()
    c.scale(1, 0.45)
    dot(c, 0, 1, 16, '#03111e70', q.me ? '#66ffda' : 'transparent', 2)
    c.restore()
    if (q.ghost || (q.me && p.hidden)) c.globalAlpha = 0.55
    const bounce = q.moving ? Math.abs(Math.sin(t * 13)) * 4 : Math.sin(t * 2) * 0.7
    c.save()
    if (corpse && !q.standing) {
      c.translate(-16, 0)
      c.rotate(1.47)
    }
    if (q.flip) c.scale(-1, 1)
    c.translate(0, -bounce)
    if (q.moving) c.rotate(Math.sin(t * 13) * 0.055)
    const img = bitmap(
      q.color === 'demon'
        ? 'roles/demon_hunter'
        : q.color === 'rabbit'
          ? 'roles/rabbit'
          : 'colors/' + q.color,
    )
    if (img) c.drawImage(img, -13, -44, 26, 47)
    c.restore()
    if (!corpse && q.id) tags.push({ q, x, y: y - 49 - bounce })

    c.restore()
  }
  for (const b of f.bodies)
    if (b.z === p.z) draw({ ...b, color: v.roster.find((q) => q.id === b.id).color }, true)
  if (p.anchor) draw({ ...p.anchor, color: v.roster.find((q) => q.id === p.id).color, id: p.id })
  for (const q of [...f.units].sort((a, b) => a.y - b.y)) draw(q)
  const placed = []
  for (const { q, x, y } of tags.sort((a, b) => Number(b.q.me) - Number(a.q.me))) {
    const crowded = tags.some((a) => a.q !== q && Math.abs(x - a.x) < 71 && Math.abs(y - a.y) < 25)
    const text = q.me ? '我 · ' + q.id : crowded ? String(q.id) : q.id + ' ' + nickname(q.id).slice(0, 6)
    const half = text.length * 4.5
    let top = y
    while (placed.some((a) => Math.abs(top - a.y) < 12 && Math.abs(x - a.x) < a.half + half + 3)) top -= 12
    placed.push({ x, y: top, half })
    label(c, text, x, top, q.me ? '#79ffcc' : q.ally ? '#ff8387' : '#fff', 10)
  }
  previous = next
  c.restore()
  const radius = f.vision * zoom
  const fog = c.createRadialGradient(w / 2, h / 2, radius * 0.5, w / 2, h / 2, radius * 1.1)
  fog.addColorStop(0, '#05112500')
  fog.addColorStop(1, f.storm ? '#6b4c2bea' : '#020918ee')
  c.fillStyle = fog
  c.fillRect(0, 0, w, h)
  if (f.alert?.name === '浓雾' || (m.id === 4 && f.alert?.name === '纵火')) {
    for (let i = 0; i < 13; i++) {
      const x = ((t * 21 + i * 997) % (w + 360)) - 180,
        y = h * (0.5 + 0.5 * Math.sin(i * 53 + t * 0.28))
      light(c, x, y, Math.max(w, h) * 0.35, m.id === 4 ? '#735c573e' : '#d4e2e447')
    }
  }
  canvas.classList.toggle('mono', !!p.anchor)
  if (f.night) {
    c.fillStyle = '#390f883b'
    c.fillRect(0, 0, w, h)
  }
  for (const q of f.pins) {
    if (q.z !== p.z) continue
    const a = Math.atan2(q.y - p.y, q.x - p.x)
    c.save()
    c.translate(w / 2, h / 2)
    c.rotate(a)
    c.translate(69, 0)
    c.fillStyle = q.kind === 'body' ? '#65b2ff' : '#fd8263'
    c.beginPath()
    c.moveTo(9, 0)
    c.lineTo(-8, -7)
    c.lineTo(-4, 0)
    c.lineTo(-8, 7)
    c.fill()
    c.restore()
  }
}
