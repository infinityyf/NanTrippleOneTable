import { furnish } from './scenery.js'
import { station, equipment, taskLabel } from './missions.js'
import { maps, contains, colors, roomOf, weather, dist } from './maps.js'
const ink = '#060d23',
  ice = '#e8fbff',
  gold = '#ffcf52',
  cyan = '#54eeff',
  red = '#ff5d70'
const tau = 2 * Math.PI
function box(c, x, y, w, h, r, fill, stroke, lw = 2) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  if (fill) {
    c.fillStyle = fill
    c.fill()
  }
  if (stroke) {
    c.strokeStyle = stroke
    c.lineWidth = lw
    c.stroke()
  }
}
function line(c, points, col, width = 2) {
  c.beginPath()
  c.moveTo(...points[0])
  for (const pt of points.slice(1)) c.lineTo(...pt)
  c.strokeStyle = col
  c.lineWidth = width
  c.stroke()
}
function orb(c, x, y, r, color, edge, w = 2, ry = r) {
  c.beginPath()
  c.ellipse(x, y, r, ry, 0, 0, tau)
  if (color) {
    c.fillStyle = color
    c.fill()
  }
  if (edge) {
    c.strokeStyle = edge
    c.lineWidth = w
    c.stroke()
  }
}
function glow(c, x, y, r, color) {
  const g = c.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, color + '72')
  g.addColorStop(1, color + '00')
  orb(c, x, y, r, g)
}
function words(c, str, x, y, col = ice, size = 15, bg = ink) {
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = 'bold ' + size + 'px "Microsoft YaHei", sans-serif'
  if (bg) {
    c.lineWidth = 4
    c.strokeStyle = bg
    c.strokeText(str, x, y)
  }
  c.fillStyle = col
  c.fillText(str, x, y)
}
export function cat(c, t, id, walking = false, face = 1, fx = '') {
  c.save()
  const color = colors[id - 1],
    wave = Math.sin(t * 0.016 + id),
    bounce = walking ? Math.abs(wave) * 4 : Math.sin(t * 0.003 + id) * 1.4
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.scale(face, 1)
  c.rotate(walking ? wave * 0.055 : 0)
  const tail = [
    [-6, -10],
    [-20, -8],
    [-31, -12 + bounce],
    [-34, -23 + Math.sin(t * 0.005) * 4],
  ]
  line(c, tail, ink, 9)
  line(c, tail, color, 5)
  line(
    c,
    [
      [-24, -9],
      [-27, -10],
    ],
    ink,
    6,
  )
  for (const d of [-1, 1]) {
    const foot = d * 8 + (walking ? wave * d * 6 : 0)
    box(c, foot - 6, -11 + (walking ? Math.min(0, wave * d * 7) : 0), 14, 12, 5, color, ink, 3)
  }
  c.translate(0, -bounce)
  box(c, -14, -29, 28, 22, 8, color, ink, 3)
  box(c, -5, -19, 11, 7, 2, cyan, ink, 2)
  line(
    c,
    [
      [-10, -25],
      [-23, -23],
      [-29, -26 + Math.cos(t * 0.01) * 2],
    ],
    ink,
    9,
  )
  line(
    c,
    [
      [-10, -25],
      [-23, -23],
      [-29, -26 + Math.cos(t * 0.01) * 2],
    ],
    red,
    5,
  )
  box(c, -16, -30, 34, 9, 4, red, ink, 2)
  for (const d of [-1, 1]) {
    const y = -14 + (walking ? -d * wave * 5 : fx === 'work' ? -9 : 0)
    orb(c, d * 17, y, 6, ice, ink, 2)
  }
  catHead(c, color, t, id, fx)
  c.restore()
}
function catHead(c, color, t, id, fx) {
  for (const d of [-1, 1]) {
    c.save()
    c.scale(d, 1)
    c.beginPath()
    c.moveTo(4, -54)
    c.lineTo(20, -69)
    c.lineTo(23, -45)
    c.closePath()
    c.fillStyle = color
    c.fill()
    c.strokeStyle = ink
    c.lineWidth = 3
    c.stroke()
    line(
      c,
      [
        [13, -54],
        [18, -59],
        [19, -51],
      ],
      '#744150',
      3,
    )
    c.restore()
  }
  box(c, -24, -58, 49, 33, 14, color, ink, 3)
  line(
    c,
    [
      [-15, -54],
      [4, -55],
    ],
    '#ffffffaa',
    2,
  )
  box(c, -18, -53, 39, 24, 10, ink, '#392e43', 1)
  if (fx === 'fallen') {
    for (const x of [-8, 10]) {
      for (const d of [-1, 1])
        line(
          c,
          [
            [x - 4.5, -41 - 5 * d],
            [x + 4.5, -41 + 5 * d],
          ],
          '#affaff',
          3.5,
        )
    }
  } else {
    const blink = (Math.floor(t / 85) + id * 11) % 41 === 0
    for (const x of [-8, 10]) {
      const eyes = fx === 'pulse' ? red : cyan
      glow(c, x, -42, 10, eyes)
      box(c, x - 2.4, blink ? -43 : -49, 4.8, blink ? 2 : 12, 2.4, eyes)
    }
    line(
      c,
      [
        [-3, -38],
        [-1, -36],
        [1, -38],
        [3, -36],
        [5, -38],
      ],
      cyan,
      1.6,
    )
  }
  orb(c, -22, -40, 5, color, ink, 2, 8)
  orb(c, -22, -40, 2, ink)
}
// A floor decal shares the body's visibility and lifetime. Draw below all feet.
let poolShape
function bloodPool(c, body) {
  poolShape ??= new Path2D(
    'M-44 10 C-50 4 -37 -1 -27 0 Q-22 -9 0 -7 C14 -12 40 -8 42 0 ' +
      'C57 0 62 10 53 14 C49 16 54 21 43 23 Q36 24 34 28 ' +
      'C29 34 16 29 9 32 C-5 37 -13 28 -23 28 C-37 29 -34 22 -42 21 ' +
      'C-53 20 -55 14 -44 10Z',
  )
  c.save()
  c.translate(body.x, body.y)
  const blood = c.createLinearGradient(0, -8, 0, 34)
  blood.addColorStop(0, '#750d26')
  blood.addColorStop(0.55, '#9e0d20')
  blood.addColorStop(1, '#dd1c32')
  c.fillStyle = blood
  c.fill(poolShape)
  c.strokeStyle = '#510c23'
  c.lineWidth = 1.7
  c.stroke(poolShape)
  orb(c, 44, 30, 4, '#bc1028', '#570b20', 1, 2.3)
  orb(c, 53, 27, 2, '#a60d24', null, 0, 1.4)
  orb(c, -39, 27, 3, '#b71725', '#570b20', 1, 1.8)
  c.lineCap = 'round'
  line(
    c,
    [
      [16, 27],
      [23, 27],
      [27, 25],
    ],
    '#ff6870',
    1.8,
  )
  orb(c, 9, 28, 2, '#ff7378', null, 0, 1)
  c.restore()
}
// The suit stays at the fall position even when its owner moves as a ghost.
function fallenCat(c, p) {
  const color = colors[p.id - 1]
  c.save()
  c.translate(p.x, p.y)
  c.lineCap = 'round'
  c.lineJoin = 'round'
  orb(c, 0, 9, 43, '#050e2b99', null, 0, 11)
  const tail = [
    [-18, -6],
    [-31, -14],
    [-45, -12],
    [-51, -4],
  ]
  line(c, tail, ink, 9)
  line(c, tail, color, 5)
  line(
    c,
    [
      [-38, -14],
      [-39, -11],
    ],
    ink,
    3,
  )
  orb(c, -9, -16, 6, ice, ink, 2)
  for (const [x, y] of [
    [-35, -13],
    [-39, 0],
  ])
    box(c, x, y, 17, 13, 5, color, ink, 3)
  box(c, -27, -14, 30, 27, 9, color, ink, 3)
  box(c, -21, -6, 8, 11, 2, '#536b8d', ink, 2)
  box(c, -7, -17, 10, 32, 4, red, ink, 2)
  const scarf = [
    [-4, 9],
    [-16, 15],
    [-27, 14],
  ]
  line(c, scarf, ink, 9)
  line(c, scarf, red, 5)
  orb(c, -10, 12, 6, ice, ink, 2)
  c.translate(20, -3)
  c.rotate(0.34)
  c.translate(0, 42)
  catHead(c, color, 0, p.id, 'fallen')
  c.restore()
}
export function portrait(canvas, id) {
  canvas.width = 120
  canvas.height = 120
  const c = canvas.getContext('2d')
  c.translate(60, 119)
  c.scale(1.65, 1.65)
  cat(c, 0, id)
}
function fit(m, w, h, pad) {
  const left = Math.min(...m.rooms.map((r) => r.x - r.w / 2)),
    right = Math.max(...m.rooms.map((r) => r.x + r.w / 2))
  const top = Math.min(...m.rooms.map((r) => r.y - r.h / 2)),
    bottom = Math.max(...m.rooms.map((r) => r.y + r.h / 2))
  const k = Math.min((w - 2 * pad) / (right - left), (h - 2 * pad) / (bottom - top))
  return { k, x: w / 2 - ((left + right) * k) / 2, y: h / 2 - ((top + bottom) * k) / 2 }
}
export function chart(canvas, map, v, self, mode = 'mini', focus = -1) {
  const m = maps[map],
    big = mode === 'full',
    thumb = mode === 'card'
  const w = canvas.width,
    h = canvas.height,
    c = canvas.getContext('2d')
  c.clearRect(0, 0, w, h)
  c.lineJoin = 'round'
  const { k, x, y } = fit(m, w, h, big ? 65 : thumb ? 25 : 16)
  const point = (r) => [x + r.x * k, y + r.y * k]
  if (thumb) {
    const g = c.createLinearGradient(0, 0, w, h)
    g.addColorStop(0, m.tint)
    g.addColorStop(1, '#0c132c')
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 65; i++)
      orb(c, (((i * 717) % 503) * w) / 503, (((i * 86) % 83) * h) / 83, i % 4 === 0 ? 1.6 : 1, '#ffffff65')
    glow(c, w * 0.55, h * 0.55, w * 0.6, m.hue)
    c.setLineDash([6, 10])
    orb(c, w * 0.5, h * 0.52, w * 0.37, null, '#ffffff44', 1, h * 0.44)
    c.setLineDash([])
  }
  for (const [i, j] of m.edges) {
    const p = [point(m.rooms[i]), point(m.rooms[j])]
    line(c, p, ink, k * 174)
    line(c, p, m.hue, k * 113)
  }
  c.setLineDash(v?.bridge ? [] : [k * 32, k * 19])
  line(
    c,
    m.bridge.map((i) => point(m.rooms[i])),
    v?.bridge ? '#46ffb4' : '#f899ff',
    Math.max(2, k * 60),
  )
  c.setLineDash([])
  for (const r of m.rooms) {
    const [a, b] = point(r),
      job = v?.me?.jobs.find((z) => z.id === r.id && !z.done)
    const color = v?.repairs.includes(r.id) ? red : job ? gold : m.hue
    const rw = big ? 148 : r.w * k,
      rh = big ? 78 : r.h * k
    box(
      c,
      a - rw / 2,
      b - rh / 2,
      rw,
      rh,
      big ? 12 : Math.min(r.curve * k, rh / 2),
      big ? '#142744' : color + 'c5',
      color,
      big ? 3 : 2,
    )
    if (big && focus === r.id) box(c, a - rw / 2 - 8, b - rh / 2 - 8, rw + 16, rh + 16, 18, null, ice, 5)
    if (!big && job) orb(c, a, b, 7, gold, ink, 2)
    if (big) {
      words(c, r.label, a, b - 8, color, 26)
      const count = v.me?.counts[r.id]
      const label =
        count != null
          ? count + ' 人'
          : v.repairs.includes(r.id)
            ? '抢修'
            : job
              ? taskLabel(map, job)
              : m.device[0] === r.id
                ? m.device[1]
                : m.bridge.includes(r.id)
                  ? '浮桥'
                  : m.gates.includes(r.id)
                    ? '跃迁井'
                    : r.id === 0
                      ? '会议'
                      : map === 3 && [1, 7].includes(r.id)
                        ? '穿梭机'
                        : ''
      if (label) words(c, label, a, b + 21, ice, 19)
    }
  }
  if (self) {
    const [a, b] = point(self)
    const current = big && m.rooms.find((r) => contains(r, self))
    const [u, v] = current ? point(current) : [a, b]
    const px = current ? u + 64 : a,
      py = current ? v - 30 : b
    orb(c, px, py, big ? 13 : 10, ice, ink, 3)
    orb(c, px, py, big ? 7 : 5, '#0087df')
  }
}
function prop(c, x, y, kind, hue) {
  c.save()
  c.translate(x, y)
  orb(c, 2, 6, 33, '#060a285e', null, 0, 12)
  if (kind === 0) {
    box(c, -27, -27, 54, 39, 6, '#805230', ink, 3)
    box(c, -27, -36, 54, 24, 5, '#d78b39', ink, 3)
    for (const d of [-17, 13]) box(c, d, -34, 6, 44, 1, '#433e4b', ink, 1)
    box(c, -7, -11, 14, 8, 1, gold, ink)
  } else if (kind === 1) {
    box(c, -29, -41, 58, 50, 8, '#536384', ink, 3)
    box(c, -25, -37, 50, 26, 4, ink)
    line(
      c,
      [
        [-20, -24],
        [-12, -24],
        [-6, -31],
        [1, -17],
        [8, -24],
        [19, -24],
      ],
      hue,
      3,
    )
    for (let k = -20; k < 23; k += 10) box(c, k, -5, 6, 4, 1, k % 20 ? gold : ice)
  } else if (kind === 2) {
    box(c, -20, -50, 40, 56, 8, '#183451', ink, 3)
    box(c, -15, -42, 30, 38, 5, hue + '99', hue)
    for (let i = 0; i < 4; i++) orb(c, i % 2 ? 6 : -6, -13 - i * 7, 3, ice)
    for (const y of [-48, 1]) orb(c, 0, y, 23, '#58698b', ink, 2, 7)
    glow(c, 0, -24, 32, hue)
  } else if (kind === 3) {
    box(c, -22, -19, 44, 29, 8, '#90604b', ink, 3)
    for (const d of [-1, 1, 0]) {
      c.save()
      c.rotate(d * 0.65)
      orb(c, 0, -29, 10, d ? '#4cad94' : '#72d899', ink, 2, 24)
      line(
        c,
        [
          [0, -15],
          [0, -38],
        ],
        '#246066',
        2,
      )
      c.restore()
    }
  } else {
    for (const [y, r, col] of [
      [0, 31, '#52637e'],
      [-12, 31, '#809fc7'],
      [-13, 24, ink],
      [-13, 17, hue],
      [-13, 9, ink],
    ])
      orb(c, 0, y, r, col, ink, 2, r * 0.64)
  }
  c.restore()
}
// Exterior scenery is cached with the hull. Distinct landmarks orient players at junctions.
function vista(c, m) {
  const theme = maps.indexOf(m)
  for (let i = 0; i < 470; i++) {
    const x = ((i * 1069) % 2900) - 1450,
      y = ((i * i * 157) % 1800) - 900
    orb(c, x, y, 1 + (i % 3) * 0.3, m.hue + '88')
  }
  for (const [x, y, d] of [
    [-340, 244, 1],
    [337, -242, -1],
    [-940, -232, 1],
    [875, 265, -1],
  ]) {
    c.save()
    c.translate(x, y)
    c.scale(d, 1)
    glow(c, 0, 0, 175, m.hue)
    if (theme === 0) {
      c.rotate(-0.4)
      const g = c.createLinearGradient(-45, -60, 45, 45)
      g.addColorStop(0, '#9bfaff')
      g.addColorStop(0.26, '#3d95e8')
      g.addColorStop(0.7, '#233e81')
      g.addColorStop(1, '#091032')
      orb(c, 0, 0, 72, g, m.hue, 1)
      c.beginPath()
      c.ellipse(0, 0, 121, 20, 0, -0.98, Math.PI + 0.9)
      c.strokeStyle = '#9ee9ffab'
      c.lineWidth = 8
      c.stroke()
      c.beginPath()
      c.ellipse(0, 0, 135, 24, 0, -0.98, Math.PI + 0.9)
      c.strokeStyle = '#9ee9ffac'
      c.lineWidth = 2
      c.stroke()
      orb(c, -100, -50, 8, '#dbf8ff')
    } else if (theme === 1) {
      orb(c, 0, -12, 55, '#fff4bc')
      for (let j = 0; j < 4; j++) {
        const col = ['#ffb690', '#bf7989', '#865b84', '#51436f'][j]
        for (let i = -3; i <= 3; i++)
          orb(c, i * 31, 15 + j * 16 + 12 * Math.sin(i * 1.3 + j), 39, col, null, 1, 20 + 6 * Math.cos(i + j))
      }
    } else if (theme === 2) {
      for (let i = -2; i <= 2; i++) {
        c.save()
        c.translate(i * 32, 57)
        c.rotate(0.25 * i)
        const h = 117 - Math.abs(i) * 22
        c.beginPath()
        c.moveTo(0, -h)
        c.lineTo(-21, -h * 0.62)
        c.lineTo(-14, 0)
        c.lineTo(14, 0)
        c.lineTo(21, -h * 0.62)
        c.closePath()
        c.fillStyle = '#4b6bbd'
        c.fill()
        c.lineWidth = 2
        c.strokeStyle = '#a5eaff'
        c.stroke()
        c.beginPath()
        c.moveTo(0, -h)
        c.lineTo(-21, -h * 0.62)
        c.lineTo(2, -3)
        c.fillStyle = '#c2f9ff99'
        c.fill()
        c.restore()
      }
    } else if (theme === 3) {
      for (let i = 0; i < 3; i++) {
        c.beginPath()
        c.moveTo(-158, 91)
        for (let u = -158; u <= 158; u += 4)
          c.lineTo(u, 18 * Math.sin(0.025 * u + i * 2) + u * 0.11 + 36 * i - 30)
        c.lineTo(158, 91)
        c.fillStyle = ['#e6884b', '#b45039', '#752d38'][i]
        c.fill()
        c.strokeStyle = '#ffc784'
        c.lineWidth = 2
        c.stroke()
      }
      orb(c, -62, -73, 22, '#ffca76')
    } else {
      for (let i = 0; i < 11; i++) {
        c.save()
        c.rotate((i * tau) / 11)
        orb(c, 0, -43, 16, i % 2 ? '#286c6b' : '#37ae8c', '#74e1ae', 1, 37)
        line(
          c,
          [
            [0, -10],
            [0, -73],
          ],
          '#135763',
          3,
        )
        c.restore()
      }
      orb(c, 0, 0, 33, '#804b88', '#efa1b8', 3)
      for (let j = 0; j < 6; j++)
        orb(c, 17 * Math.cos((j * tau) / 6), 17 * Math.sin((j * tau) / 6), 6, '#ffc687')
    }
    c.restore()
  }
}
function background(m) {
  const can = document.createElement('canvas')
  can.width = 4050
  can.height = 2700
  const c = can.getContext('2d')
  c.scale(0.75, 0.75)
  c.translate(2700, 1800)
  c.lineJoin = 'round'
  c.save()
  c.scale(1.82, 1.82)
  vista(c, m)
  c.restore()
  for (const [n, col] of [
    [22, ink],
    [17, '#405674'],
    [13, '#202d4d'],
    [7, m.hue],
    [5, '#111f36'],
    [0, m.tint],
  ]) {
    c.lineCap = 'round'
    for (const [i, j] of m.edges) {
      const endpoints = [i, j].map((id) => [m.rooms[id].x, m.rooms[id].y + (n === 22 ? 12 : 0)])
      line(c, endpoints, col, 154 + n * 2)
    }
    for (const r of m.rooms)
      box(
        c,
        r.x - r.w / 2 - n,
        r.y - r.h / 2 - n + (n === 22 ? 12 : 0),
        r.w + n * 2,
        r.h + n * 2,
        r.curve + n,
        col,
      )
  }
  for (const [i, j] of m.edges) {
    const a = m.rooms[i],
      b = m.rooms[j]
    const d = dist(a, b),
      ang = Math.atan2(b.y - a.y, b.x - a.x)
    c.save()
    c.translate(a.x, a.y)
    c.rotate(ang)
    for (let x = 0; x < d; x += 38)
      line(
        c,
        [
          [x, -76],
          [x, 76],
        ],
        '#040b2250',
        3,
      )
    for (const k of [-1, 1]) {
      line(
        c,
        [
          [0, k * 69],
          [d, k * 69],
        ],
        '#121e38',
        9,
      )
      for (let x = 0; x < d; x += 64)
        line(
          c,
          [
            [x, k * 69],
            [x + 36, k * 69],
          ],
          m.hue,
          3,
        )
    }
    for (let x = d / 2 - 32; x <= d / 2 + 32; x += 32)
      line(
        c,
        [
          [x, -10],
          [x + 9, 0],
          [x, 10],
        ],
        '#ffffff40',
        5,
      )
    c.restore()
  }
  for (const r of m.rooms) {
    c.save()
    c.translate(r.x, r.y)
    const w = r.w / 2,
      h = r.h / 2
    box(c, -w, -h, r.w, r.h, r.curve, m.tint)
    c.save()
    c.clip()
    const light = c.createLinearGradient(0, -h, 0, h)
    light.addColorStop(0, '#050a2677')
    light.addColorStop(1, '#ffffff08')
    c.fillStyle = light
    c.fillRect(-w, -h, w * 2, h * 2)
    for (let x = -w + 20; x < w - 40; x += 48)
      for (let y = -h + 16; y < h - 34; y += 45) {
        box(c, x, y, 45, 42, 4, '#ffffff09', '#060f262c', 1)
        orb(c, x + 6, y + 6, 1.6, '#ffffff25')
      }
    c.restore()
    // Cut the hull trim where an angled corridor actually intersects the room.
    const exits = m.edges.filter((e) => e.includes(r.id)).map((e) => m.rooms[e.find((i) => i !== r.id)])
    const span = (x, y) =>
      exits.some((a) => {
        const dx = a.x - r.x,
          dy = a.y - r.y
        return x * dx + y * dy > 0 && Math.abs(x * dy - y * dx) < 82 * Math.hypot(dx, dy)
      })
    for (let i = 0; i < 96; i++) {
      const arc = (j) => {
        const a = (j * tau) / 96,
          cs = Math.cos(a),
          sn = Math.sin(a)
        let lo = 0,
          hi = Math.max(w, h) * 1.5
        for (let n = 0; n < 10; n++) {
          const d = (lo + hi) / 2
          if (contains(r, { x: r.x + cs * d, y: r.y + sn * d }, 8)) lo = d
          else hi = d
        }
        return [cs * lo, sn * lo]
      }
      const a = arc(i),
        b = arc(i + 1)
      if (span(...a)) continue
      line(c, [a, b], ink, 14)
      line(c, [a, b], i % 8 < 3 ? m.hue : '#546583', 5)
    }

    c.restore()
  }
  return can
}
// Lazy high resolution interiors, independent of the hull cache.
const interiors = new Map()
function interior(m, r) {
  if (interiors.has(r)) return interiors.get(r)
  const layer = document.createElement('canvas')
  layer.width = Math.round((r.w + 24) * 1.4)
  layer.height = Math.round((r.h + 24) * 1.4)
  const c = layer.getContext('2d')
  c.translate(layer.width / 2, layer.height / 2)
  c.scale(1.4, 1.4)
  c.lineCap = 'round'
  c.lineJoin = 'round'
  furnish(c, r, m, { box, orb, line, glow, words, prop })

  interiors.set(r, layer)
  return layer
}
function machine(c, x, y, kind, color, t) {
  c.save()
  c.translate(x, y)
  if (kind === 4 || kind === 0) {
    box(c, -32, -43, 64, 54, 8, '#536887', ink, 3)
    box(c, -27, -38, 54, 36, 6, ink)
    for (let i = 0; i < 4; i++) {
      const col = [cyan, gold, red, '#a38aff'][i]
      if (kind === 4) {
        const y = i * 8 - 32
        line(
          c,
          [
            [-21, y],
            [-10, y],
            [9, -8 - i * 8],
            [21, -8 - i * 8],
          ],
          col,
          3,
        )
        orb(c, -21, y, 3, ice)
        orb(c, 21, -8 - i * 8, 3, ice)
      } else
        box(
          c,
          i * 12 - 22,
          -9 - (10 + Math.sin(t * 0.006 + i) * 8),
          8,
          10 + Math.sin(t * 0.006 + i) * 8,
          2,
          col,
        )
    }
    box(c, -13, 2, 26, 5, 2, color)
  } else if (kind === 5) {
    box(c, -32, -41, 64, 50, 8, '#778ea8', ink, 3)
    box(c, -28, -38, 56, 38, 7, '#294369', ink)
    for (let j = 0; j < 5; j++)
      line(
        c,
        [
          [-21, -32 + j * 7],
          [21, -32 + j * 7],
        ],
        color + 'bb',
        3,
      )
    const u = Math.cos(t / 510) * 21
    line(
      c,
      [
        [u, -36],
        [u, -3],
      ],
      ice,
      4,
    )
    orb(c, u, -25, 4, ice)
  } else if (kind === 9) {
    box(c, -31, -29, 62, 38, 7, '#456185', ink, 3)
    for (const d of [-1, 1]) {
      c.save()
      c.translate(d * 16, -25)
      orb(c, 0, 0, 16, ink, ice, 2)
      c.rotate(Math.sin(t * 0.003 + d) * 0.55)
      line(
        c,
        [
          [0, 0],
          [0, -12],
        ],
        d === -1 ? color : red,
        3,
      )
      orb(c, 0, 0, 4, ice)
      c.restore()
      orb(c, d * 15, 0, 6, d === -1 ? color : red, ink)
    }
  } else if (kind === 8) {
    for (let i = -1; i <= 1; i++) {
      box(c, 18 * i - 7, -45, 14, 47, 7, [cyan, color, '#b5ee73'][i + 1], ink)
      box(c, 18 * i - 10, -46, 20, 8, 3, '#7295b3', ink)
      orb(c, 18 * i, -8 - ((t / 90 + 9 * i + 24) % 24), 2.5, ice)
    }
    box(c, -32, -10, 64, 17, 5, '#637e9c', ink)
    box(c, -13, -5, 26, 6, 2, color, ink)
  } else {
    prop(c, 0, 0, [1, 1, 0, 4, 1, 0, 4, 2][kind], color)
    if (kind === 6 || kind === 3) {
      c.save()
      c.translate(0, -18)
      c.rotate(t * 0.002)
      line(
        c,
        [
          [-22, 0],
          [22, 0],
        ],
        color,
        4,
      )
      orb(c, 18, 0, 5, ice)
      c.restore()
    }
  }
  c.restore()
}
let deck,
  oldMap = -1
export function draw(canvas, v, id, names, t, actors) {
  const w = innerWidth,
    h = innerHeight,
    scale = Math.min(2, devicePixelRatio || 1)
  if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
    canvas.width = Math.round(w * scale)
    canvas.height = Math.round(h * scale)
  }
  const c = canvas.getContext('2d'),
    m = maps[v.map],
    self = actors.find((p) => p.id === id)
  if (!self) return
  if (oldMap !== v.map) {
    interiors.clear()
    deck = background(m)
    oldMap = v.map
  }
  c.setTransform(scale, 0, 0, scale, 0, 0)
  c.fillStyle = ink
  c.fillRect(0, 0, w, h)
  const k = Math.max(0.63, Math.min(w / 1080, h / 680, 1.45))
  glow(c, w * 0.15, h * 0.8, w * 0.6, m.tint)
  for (let i = 0; i < 220; i++) {
    const x = (((i * 827 - w - self.x * 0.08) % w) + w) % w,
      y = (((i * i * 127 - self.y * 0.08) % h) + h) % h
    orb(c, x, y, i % 13 ? 1 : 1.7, '#d0f2ff94')
  }
  c.save()
  c.translate(w / 2, h / 2 + 10)
  c.scale(k, k)
  c.translate(-self.x, -self.y)
  const vx = self.x - w / (2 * k) - 20,
    vy = self.y - h / (2 * k) - 35,
    vw = w / k + 40,
    vh = h / k + 70
  c.drawImage(deck, (vx + 2700) * 0.75, (vy + 1800) * 0.75, vw * 0.75, vh * 0.75, vx, vy, vw, vh)
  for (const r of m.rooms) {
    const x = r.x - r.w / 2 - 12,
      y = r.y - r.h / 2 - 12
    if (x > vx + vw || x + r.w + 24 < vx || y > vy + vh || y + r.h + 24 < vy) continue
    c.drawImage(interior(m, r), x, y, r.w + 24, r.h + 24)
  }
  const ends = m.bridge.map((id) => m.rooms[id])
  const [a, b] = ends
  c.save()
  c.translate(a.x, a.y)
  c.rotate(Math.atan2(b.y - a.y, b.x - a.x))
  const length = dist(a, b)
  const boundary = (from, to) => {
    let lo = 0,
      hi = length
    for (let i = 0; i < 12; i++) {
      const d = (lo + hi) / 2
      if (
        contains(from, {
          x: from.x + ((to.x - from.x) * d) / length,
          y: from.y + ((to.y - from.y) * d) / length,
        })
      )
        lo = d
      else hi = d
    }
    return lo - 28
  }
  const start = boundary(a, b),
    end = length - boundary(b, a)
  if (v.bridge) {
    box(c, start, -77, end - start, 154, 15, '#103451', '#81ffcc', 4)
    for (let x = start + 6; x < end - 20; x += 31) box(c, x, -68, 23, 136, 6, '#3be9bb50')
    for (const y of [-65, 65])
      line(
        c,
        [
          [start, y],
          [end, y],
        ],
        '#9dfbe7',
        3,
      )
  } else {
    c.setLineDash([8, 12])
    line(
      c,
      [
        [start, 0],
        [end, 0],
      ],
      '#df98ff9c',
      3,
    )
    c.setLineDash([])
  }
  for (const x of [start, end]) {
    box(c, x - 9, -75, 18, 150, 6, ink, '#445379', 3)
    for (let j = -3; j <= 3; j++) box(c, x - 5, j * 20 - 6, 10, 12, 2, v.bridge ? '#76ffdb' : '#e0a5ff')
  }
  c.restore()
  for (const r of ends)
    if (!actors.some((p) => Math.abs(p.x - r.x) < 79 && p.y > r.y + 37 && p.y < r.y + 160))
      words(c, v.bridge ? '浮桥已展开' : '◇ 展开浮桥', r.x, r.y + 68, '#f7acff', 14)
  const device = m.rooms[m.device[0]]
  words(c, m.device[1], device.x, device.y - 55, cyan, 15)
  const fog = v.clearAir ? -1 : weather(v.map, v.elapsed)
  const pulse = Math.sin(t * 0.004)
  for (const r of m.rooms) {
    if (dist(r, self) > 980) continue
    const task = v.me.jobs.find((j) => j.id === r.id && !j.done),
      urgent = v.repairs.includes(r.id)
    const color = task ? gold : r.id === 0 ? red : m.hue
    if (urgent) {
      glow(c, r.x, r.y, 112 + pulse * 15, red)
      orb(c, r.x, r.y, 74 + pulse * 4, null, red, 4, 54)
      words(c, '⚠ 抢修', r.x, r.y - 30, red, 19)
    }
    if (r.hatch) {
      const { x: hx, y: hy } = r.hatch
      for (let i = 0; i < 3; i++) {
        const f = (t / 1500 + i * 0.33) % 1
        orb(
          c,
          hx + Math.sin(f * 7 + i * 6) * 18,
          hy - 3 - f * 53,
          3 + f * 6,
          'rgba(216,174,255,' + 0.43 * (1 - f) + ')',
        )
      }
      if (dist(self, r.hatch) < 265) words(c, '暗道', hx, hy + 47, '#e1bcff', 15)
    }
    if (m.gates.includes(r.id)) words(c, '跃迁井', r.x, r.y + 40, '#e3beff', 15)
    if (v.map === 3 && r.id === 7) words(c, '首尾穿梭', r.x, r.y - 55, cyan, 15)
    for (const b of r.blocks) {
      if (dist(b, self) > 590) continue
      const flicker = Math.sin(t * 0.0025 + b.x)
      const lamp = flicker > -0.25 ? m.hue : gold
      glow(c, b.x, b.y + 30, 18 + flicker * 5, lamp)
      box(c, b.x - 9, b.y + 28, 18, 4, 2, lamp)
    }
    const { x, y } = station(m, r.id)
    if (fog === r.id) glow(c, x, y, 230, '#49f576')
    orb(c, x, y, 52, '#111d36aa', color + '86', 2, 34)
    orb(c, x, y, 36, ink, color, 3, 25)
    glow(c, x, y, 56 + pulse * 7, color)
    if (!r.id) {
      orb(c, x, y - 3, 23, red, ink, 3, 14)
      orb(c, x, y - 10, 22, '#fa6469', ink, 2, 12)
      words(c, '!', x, y - 10, ice, 19)
    } else {
      const kind = equipment[v.map][r.id][1]
      machine(c, x, y, kind, color, t)
      if (task)
        words(
          c,
          task.until > v.elapsed
            ? Math.ceil((task.until - v.elapsed) / 1000) + 's'
            : '◆ ' + taskLabel(v.map, task),
          x,
          y - (dist(self, { x, y }) < 65 ? 114 : 63) + pulse * 4,
          color,
          15,
        )
    }

    words(c, r.label, r.x, r.y + r.h / 2 - 33, '#b9d7ed', 17)
  }
  const rad = v.me.vision
  const shade = c.createRadialGradient(self.x, self.y, rad * 0.48, self.x, self.y, rad * 1.55)
  shade.addColorStop(0, '#03082100')
  shade.addColorStop(0.6, '#0308216c')
  shade.addColorStop(1, '#020617c4')
  c.fillStyle = shade
  c.fillRect(self.x - w / k, self.y - h / k, (w * 2) / k, (h * 2) / k)
  for (const body of v.lost) bloodPool(c, body)
  // A prone suit extends below the standing actor's feet at the same position.
  const figures = [...actors, ...v.lost.map((body) => ({ ...body, fallen: true }))]
  const depth = (p) => p.y + (p.fallen ? 16 : 0)
  for (const p of figures.sort((a, b) => depth(a) - depth(b))) {
    if (p.fallen) {
      fallenCat(c, p)
      continue
    }
    c.save()
    c.translate(p.x, p.y)
    const mine = p.id === id
    orb(c, 0, 1, 26, '#050e2baa', mine ? gold : null, 2, 10)
    if (p.ghost) c.globalAlpha = 0.57
    if (p.fx === 'certified') {
      const col = [gold, cyan, '#b9a0ff', red, '#68ffc3'][v.map]
      glow(c, 0, -30, 110, col)
      for (let i = 0; i < 12; i++) {
        const a = (i * tau) / 12 + t * 0.003,
          r = 58 + 15 * Math.cos(i * 3 + v.map + t * 0.005)
        const x = Math.cos(a) * r,
          y = -42 + Math.sin(a) * r
        if (v.map === 3)
          line(
            c,
            [
              [0, -15],
              [x * 0.7, y + 10],
              [x, y],
            ],
            col,
            2,
          )
        orb(c, x, y, 4, col, ice, 1, v.map === 4 ? 11 : 4)
      }
      words(c, '✓ 认证', 0, -108, col, 16)
    } else if (p.fx) {
      const col = p.fx === 'pulse' || p.fx === 'fade' ? red : cyan
      const phase = (t % 720) / 720
      glow(c, 0, -20, 65, col)
      orb(c, 0, 0, 35 + phase * 53, null, col, 3, 20 + phase * 22)
    }
    cat(c, t, p.id, p.walking, p.face, p.fx)
    c.restore()
  }
  // Lay out nameplates last. Crowded doorways fall back to numbered tags.
  const tags = []
  for (const p of actors.slice().sort((a, b) => Number(b.id === id) - Number(a.id === id))) {
    const mine = p.id === id,
      color = mine ? gold : v.me.allies.includes(p.id) ? red : ice
    const crowded = actors.some((q) => q !== p && dist(p, q) < 70)
    const title = crowded ? String(p.id) : p.id + ' ' + names[p.id].slice(0, 6)
    const half = title.length * 6 + 4
    const slots = [
      [0, -81],
      [0, 17],
      [45, -36],
      [-45, -36],
      [0, -104],
      [0, 38],
      [-64, -80],
      [64, -80],
      [-64, 22],
      [64, 22],
    ]
    let label
    for (const [dx, dy] of slots) {
      const x = p.x + dx,
        y = p.y + dy
      if (tags.some((l) => Math.abs(l.y - y) < 18 && Math.abs(l.x - x) < l.half + half)) continue
      if (actors.some((q) => Math.abs(q.x - x) < 23 + half && y > q.y - 73 && y < q.y + 7)) continue
      if (v.lost.some((q) => Math.abs(q.x - x) < 44 + half && Math.abs(q.y - y) < 29)) continue
      if (Math.abs(x - self.x) < 55 && y < self.y - (h / 2 - 58) / k) continue
      label = { x, y, half }
      break
    }
    if (!label) continue
    tags.push(label)
    if (crowded) box(c, label.x - half, label.y - 9, half * 2, 18, 6, colors[p.id - 1], ink)
    words(c, title, label.x, label.y, crowded ? ink : color, 14, crowded ? null : ink)
  }
  c.restore()
  if (v.jam || v.me.ghost) {
    c.strokeStyle = v.jam ? 'rgba(255,60,80,' + (0.5 + pulse * 0.2) + ')' : '#b793ff66'
    c.lineWidth = 12
    c.strokeRect(0, 0, w, h)
  }
  if (fog === -2 || (fog === roomOf(m, self) && fog > 0))
    for (let i = 0; i < 90; i++) orb(c, (i * 567 + t * 0.04) % w, (i * 473 + t * 0.08) % h, 2.4, '#edffff70')
}
