import { range, rank, names } from './tiles.js'
const red = '#c42e26',
  ink = '#102843',
  jade = '#09775f',
  gold = '#e0b975'
const tau = Math.PI * 2
function disk(g, x, y, r, color) {
  g.beginPath()
  g.arc(x, y, r, 0, tau)
  g.fillStyle = color
  g.fill()
}
function stroke(g, d, c, w = 2) {
  g.strokeStyle = c
  g.lineWidth = w
  g.stroke(new Path2D(d))
}
function fill(g, d, c) {
  g.fillStyle = c
  g.fill(new Path2D(d))
}
function symbol(g, s, x, y, size, color) {
  g.fillStyle = color
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = 'bold ' + size + 'px KaiTi, STKaiti, serif'
  g.fillText(s, x, y)
}
function pip(g, x, y, r, c) {
  disk(g, x, y, r, c)
  disk(g, x, y, r * 0.74, '#fff8e9')
  disk(g, x, y, r * 0.61, c)
  disk(g, x, y, r * 0.27, '#fff8e9')
  if (r > 35) {
    for (let i = 0; i < 10; i++)
      disk(g, x + Math.cos((i * tau) / 10) * r * 0.5, y + Math.sin((i * tau) / 10) * r * 0.5, 4, gold)
    disk(g, x, y, r * 0.2, red)
  }
}
function reed(g, x, y, h, c) {
  g.save()
  g.translate(x, y)
  g.scale(h / 50, h / 50)
  fill(g, 'M-8 -26 Q0 -23 8 -26 L6 -4 L10 -2 L9 4 L6 5 L9 26 Q0 23 -9 26 L-6 5 L-10 4 L-10 -2 L-6 -4 Z', c)
  stroke(g, 'M-3 -20 L-3 -6 M-3 8L-3 21', '#f7ffec', 2)
  g.restore()
}
function bird(g) {
  fill(
    g,
    'M34 166 Q95 130 66 95 Q22 116 26 52 Q67 58 76 88 Q98 80 84 53 Q52 37 79 24 Q109 18 106 43 L124 52 L101 51 Q139 140 34 166',
    jade,
  )
  fill(g, 'M36 171 Q89 162 104 109 Q117 146 36 171M68 177 Q112 156 109 133 L119 156Z', ink)
  stroke(g, 'M78 28 L59 13 M78 24 L72 9 M68 95 Q40 85 33 63 M84 113 Q95 89 99 80', gold, 4)
  disk(g, 93, 35, 6, 'ivory')
  disk(g, 93, 35, 3, ink)
  disk(g, 85, 55, 9, red)
  fill(g, 'M65 119 Q95 119 105 87 Q67 88 42 139Z', red)
}
function pattern(g, t) {
  const n = rank(t)
  if (t < 9) {
    symbol(g, names[t][0], 72, 50, 91, ink)
    symbol(g, '萬', 72, 147, 88, red)
  } else if (t < 27) {
    const b = t >= 18
    if (b && n === 1) return bird(g)
    if (!b && n === 1) return pip(g, 72, 96, 58, jade)
    const layout = [
      [],
      [],
      [
        [1, 0],
        [1, 2],
      ],
      [
        [0, 0],
        [1, 1],
        [2, 2],
      ],
      [
        [0, 0],
        [2, 0],
        [0, 2],
        [2, 2],
      ],
      [
        [0, 0],
        [2, 0],
        [1, 1],
        [0, 2],
        [2, 2],
      ],
      [
        [0, 0],
        [2, 0],
        [0, 1],
        [2, 1],
        [0, 2],
        [2, 2],
      ],
      [
        [0, 0],
        [1, 0.22],
        [2, 0.44],
        [0, 1.15],
        [2, 1.15],
        [0, 2],
        [2, 2],
      ],
      [
        [0, 0],
        [2, 0],
        [0, 0.67],
        [2, 0.67],
        [0, 1.33],
        [2, 1.33],
        [0, 2],
        [2, 2],
      ],
      range(9).map((i) => [i % 3, Math.floor(i / 3)]),
    ][n]
    if (b && n === 3) layout.splice(0, 3, [1, 0], [0, 2], [2, 2])
    if (b && n === 7) layout.splice(0, 7, [1, 0], [0, 1], [1, 1], [2, 1], [0, 2], [1, 2], [2, 2])
    for (const [i, [x, y]] of layout.entries()) {
      const color = b
        ? (n === 5 && i === 2) || (n === 7 && !i) || (n === 9 && x === 1)
          ? red
          : jade
        : [
            [ink],
            [ink],
            [ink, jade],
            [ink, red, jade],
            [ink, jade, jade, ink],
            [ink, ink, red, ink, ink],
            [jade, jade, red, red, red, red],
            [jade, jade, jade, red, red, red, red],
            [],
            [ink, ink, ink, red, red, red, jade, jade, jade],
          ][n][i] || ink
      const dx = 72 + (x - 1) * (n === 9 || n === 7 ? 43 : 35),
        dy = 96 + (y - 1) * (n === 2 ? 44 : n === 4 ? 48 : 62)
      if (b) reed(g, dx, dy, n === 8 ? 35 : n < 5 ? 66 : 50, color)
      else pip(g, dx, dy, n <= 2 ? 34 : n === 4 ? 30 : n === 8 ? 19 : n >= 7 ? 20 : 25, color)
    }
  } else if (t === 33) {
    g.strokeStyle = ink
    g.lineWidth = 8
    g.strokeRect(22, 24, 100, 144)
    g.lineWidth = 3
    g.strokeRect(32, 34, 80, 124)
    for (const x of [23, 121]) for (const y of [44, 84, 124]) g.clearRect(x - 5, y, 10, 13)
  } else if (t < 34) symbol(g, '東南西北中發'[t - 27], 72, 104, 120, t === 31 ? red : t === 32 ? jade : ink)
  else {
    symbol(g, names[t], 72, 133, 83, t < 38 ? red : jade)
    for (let k = 0; k < 5; k++)
      disk(g, 72 + Math.cos((k * tau) / 5) * 21, 46 + Math.sin((k * tau) / 5) * 21, 16, k % 2 ? red : jade)
    disk(g, 72, 46, 10, gold)
  }
}
export function atlas() {
  const c = document.createElement('canvas')
  c.width = 1152
  c.height = 1152
  const g = c.getContext('2d')
  for (let t = 0; t < 42; t++) {
    g.save()
    g.translate(144 * (t % 8), 192 * Math.floor(t / 8))
    pattern(g, t)
    g.restore()
  }
  return c
}
