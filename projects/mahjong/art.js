import { names, range, rank } from './tiles.js'

// Local design coordinates 144 x 192. Faces are independent texture layers,
// including their mip chain. No atlas neighbour can appear at any zoom.
const ink = '#102644',
  red = '#c11b23',
  jade = '#007052',
  gold = '#cc8a37',
  pale = '#fff2c4',
  teal = '#0a9690'
const tau = Math.PI * 2
function shape(g, d, c) {
  g.fillStyle = c
  g.fill(new Path2D(d))
}
function line(g, d, c, w) {
  g.strokeStyle = c
  g.lineWidth = w
  g.stroke(new Path2D(d))
}
function oval(g, x, y, r, h, c) {
  g.beginPath()
  g.ellipse(x, y, r, h, 0, 0, tau)
  g.fillStyle = c
  g.fill()
}
function ring(g, r, c, w) {
  g.beginPath()
  g.arc(0, 0, r, 0, tau)
  g.strokeStyle = c
  g.lineWidth = w
  g.stroke()
}
function place(g, x, y, sx, sy, fn) {
  g.save()
  g.translate(x, y)
  g.scale(sx, sy)
  fn()
  g.restore()
}
// Individually cut calligraphic outlines. Each digit is optically centered
// on a 100-unit square; the counters are left open to show the porcelain.
const digits = [
  'M4 48 Q17 51 68 42 C81 38 91 39 97 49 Q97 54 90 54 C64 51 40 55 21 61 Q9 62 4 48',
  'M16 27 Q35 28 66 18 C81 15 87 26 79 29 Q52 36 32 38 Q22 38 16 27 M3 72 Q15 75 74 64 Q88 61 97 72 Q99 79 90 78 Q63 74 21 84 Q9 86 3 72',
  'M14 17 Q33 18 62 9 Q75 5 83 16 Q87 22 43 26 Q20 31 14 17 M23 46 Q39 46 59 39 Q76 36 78 47 Q78 50 39 56 Q30 57 23 46 M2 79 C21 82 57 70 79 71 Q94 71 98 83 Q98 88 87 86 Q53 82 20 92 Q8 93 2 79',
  'M4 22 L16 23 Q37 19 75 13 Q87 10 96 22 C91 40 92 77 83 86 Q77 94 71 83 Q45 81 26 86 Q21 95 15 84 C11 69 14 36 4 22~M22 33 L25 75 Q53 69 77 71 L81 24 Z M30 32 L42 29 Q49 50 25 68 C33 53 34 45 30 32 M51 28 L63 26 Q57 53 65 52 L76 50 Q82 64 61 62 Q48 61 51 28',
  'M13 15 Q39 17 63 8 Q81 3 86 16 Q85 22 50 25 L46 41 L65 37 Q76 34 83 45 L74 73 L83 72 Q93 72 98 83 Q97 88 86 87 Q58 83 19 93 Q7 93 2 81 L24 79 L33 54 Q20 57 14 46 L35 43 L37 26 Q20 30 13 15~M44 52 L37 77 L61 74 L66 48Z',
  'M36 5 Q61 8 58 27 Q50 38 36 5 M4 40 Q16 43 72 31 Q90 29 97 41 Q96 48 82 46 Q52 46 22 54 Q10 55 4 40 M28 56 Q42 58 43 68 Q32 87 7 94 Q24 74 28 56 M59 55 Q89 65 91 84 Q90 99 80 91 Q70 81 59 55',
  'M30 9 C44 9 52 12 50 19 L46 41 Q76 27 85 29 Q97 32 96 40 Q94 44 75 44 L45 52 C44 81 45 85 71 78 Q78 76 81 54 Q86 70 92 80 Q97 96 59 95 C27 96 31 79 32 56 L14 65 Q6 65 1 52 L32 44 Q35 21 30 9',
  'M29 27 Q43 29 45 41 Q29 82 1 89 Q22 62 29 27 M51 14 Q64 10 68 16 Q74 55 100 77 Q92 84 81 84 C68 81 60 22 51 14',
  'M29 5 Q47 7 47 17 L44 34 L63 29 Q75 24 81 38 C67 68 65 85 81 78 Q88 75 91 55 L97 82 C98 98 54 101 54 82 Q53 70 64 41 L42 46 Q35 85 3 97 Q22 75 27 49 Q9 56 5 40 L29 37 Q34 19 29 5',
]
const wan =
  'M2 14 Q39 12 85 6 Q95 5 98 14 L91 16 L8 23Z M23 3 Q39 2 38 8 L37 26 L30 29Z M64 1 Q78 1 77 7 Q66 26 57 26Z M15 29 Q32 29 71 23 L85 29 L79 62 L69 59 L31 64 L25 66Z~M30 36 L31 56 L69 52 L71 31Z M29 43 L74 38 L73 45 L30 50Z M43 32 L55 31 L53 80 L43 82Z M5 68 L18 69 L84 61 L95 68 C89 85 94 94 82 100 L67 89 L80 89 L80 70 L20 77 L19 96 L11 98Z M23 81 L61 76 L58 70 Q73 71 72 85 L66 87 L63 83 L30 91Z'
const honors = [
  'M3 21 L81 11 Q95 10 98 22 L12 31Z M15 34 L72 26 L86 32 L81 68 L70 65 L27 70 L22 72Z~M30 42 L31 61 L68 56 L70 36Z M26 49 L74 43 L73 50 L27 56Z M40 3 Q60 1 58 11 L54 94 L49 100 L43 93 L45 19Z M36 62 L48 66 Q33 89 1 92 Q26 76 36 62 M53 61 Q75 74 100 79 L85 92 Q76 94 52 67Z',
  'M1 19 Q31 20 84 9 Q98 9 99 20 L8 30Z M42 2 Q61 3 59 11 L51 35 L39 36Z M5 35 L20 35 L82 28 L96 35 L91 87 Q88 107 64 87 L78 86 L79 39 L21 45 L20 92 Q17 102 10 91Z M28 45 Q45 42 44 56 L36 58Z M58 39 L70 44 L54 58 L47 57Z M25 57 L66 51 L72 58 L30 65Z M24 72 L65 65 L74 73 L29 80Z M42 61 L56 59 L53 94 L46 98 L42 89Z',
  'M3 13 Q31 14 76 6 Q96 3 98 16 L10 25Z M30 21 L44 20 Q46 58 23 71 Q33 50 30 21 M53 19 L67 18 L64 53 Q64 59 79 55 L80 65 Q47 75 52 53Z M4 34 L18 35 L82 27 L95 35 L91 90 Q88 100 76 91 L25 95 Q20 102 14 96Z~M22 44 L25 84 L77 80 L79 38Z',
  'M27 8 Q47 9 44 17 L41 96 Q34 104 29 93 L30 68 L11 83 Q5 84 0 69 L30 56 L30 43 Q8 51 3 37 L30 31Z M51 5 Q70 6 69 14 L65 49 Q82 28 81 21 Q96 29 94 37 Q83 48 65 57 C63 81 64 87 81 81 Q88 79 90 57 L99 86 Q100 95 75 96 Q50 98 51 79 L55 20Z',
  'M0 30 L15 32 L81 24 Q91 21 100 33 L90 73 Q85 79 76 70 L22 74 L13 79 L8 72Z~M20 41 L23 63 L76 58 L80 35Z M39 2 Q56 2 60 10 L55 91 Q49 109 42 93 L43 17Z',
  'M5 10 Q20 10 35 5 L47 13 Q32 39 0 49 Q12 38 18 31 L6 24 L12 18 L25 24 L31 15 L11 19Z M47 4 L56 4 L62 14 L74 2 L82 9 L68 21 L73 25 L88 13 L96 20 L82 30 L100 36 L88 46 Q62 34 47 4 M24 37 L68 32 L77 40 L30 46Z M8 48 L35 43 L44 49 L39 65 L22 67 L21 71 L43 69 Q42 96 29 100 L13 89 L26 90 L30 78 L10 81 L13 59 L30 57 L31 53 L13 56Z M47 46 L71 42 L79 46 Q76 58 87 55 L92 46 L96 58 Q92 66 76 63 Q65 62 67 51 L58 53 Q57 64 44 68Z M45 68 L78 64 L88 71 L73 84 L100 93 Q94 103 81 98 L64 90 Q49 98 38 98 L56 84 L46 76 L56 75 L65 80 L72 73 L49 77Z',
]
function glyph(g, d, x, y, w, h, c) {
  place(g, x - w / 2, y - h / 2, w / 100, h / 100, () => {
    // Joined subpaths mark counters. Fill each stroke separately so
    // overlapping brush strokes stay solid where the ink crosses.
    g.fillStyle = c
    for (const path of d.split(' M'))
      g.fill(new Path2D((path.startsWith('M') ? '' : 'M') + path.replace('~', ' ')), 'evenodd')
  })
}

// Pips are carved coin rosettes, with a large double lotus on one circle.
function radial(g, n, paint) {
  for (let k = 0; k < n; k++) {
    g.save()
    g.rotate((k * tau) / n)
    paint(k)
    g.restore()
  }
}
function coin(g, x, y, r, c, fancy = false) {
  place(g, x, y, r / 50, r / 50, () => {
    const petals = fancy ? 12 : 8
    ring(g, 45.5, c, 9)
    ring(g, 37, c, fancy ? 2.2 : 2.6)
    if (fancy) {
      radial(g, 12, () => {
        shape(g, 'M0 -15 C-7 -24 -6 -29 0 -34 C6 -29 7 -24 0 -15', jade)
        line(g, 'M0 -28 L0 -22', gold, 1.9)
        oval(g, 5.8, -43, 1.4, 1.4, pale)
      })
      ring(g, 16, red, 5)
      ring(g, 10.5, gold, 2.3)
      oval(g, 0, 0, 7.7, 7.7, ink)
    } else {
      radial(g, petals, () => {
        shape(g, 'M0 -13 C-9 -18 -11 -29 0 -34 C11 -29 9 -18 0 -13', c)
      })
      oval(g, 0, 0, 10, 10, c)
    }
  })
}
const dots = [
  [],
  [[72, 96, 56, jade]],
  [
    [72, 57, 33, jade],
    [72, 135, 33, ink],
  ],
  [
    [40, 45, 25, ink],
    [72, 96, 25, red],
    [104, 147, 25, jade],
  ],
  [
    [43, 53, 26, ink],
    [101, 53, 26, jade],
    [43, 139, 26, jade],
    [101, 139, 26, ink],
  ],
  [
    [42, 48, 26, ink],
    [102, 48, 26, ink],
    [72, 96, 25, red],
    [42, 144, 26, ink],
    [102, 144, 26, ink],
  ],
  ...[6, 7, 8, 9].map((n) =>
    n === 7
      ? [
          [34, 34, 18, jade],
          [72, 49, 18, jade],
          [110, 64, 18, jade],
          [49, 102, 21, red],
          [95, 102, 21, red],
          [49, 148, 21, red],
          [95, 148, 21, red],
        ]
      : range(n).map((k) => {
          const col = k % (n === 9 ? 3 : 2),
            row = Math.floor(k / (n === 9 ? 3 : 2))
          return [
            n === 9 ? 34 + 38 * col : 47 + 50 * col,
            n === 8 ? 39 + 38 * row : 44 + 52 * row,
            n === 6 ? 23 : n === 8 ? 17.5 : 17.8,
            n === 8 ? ink : n === 6 ? (row ? red : jade) : [ink, red, jade][row],
          ]
        }),
  ),
]
// The shafts have three raised bindings, a waist and highlights on the cane.
function cane(g, x, y, size, c, angle = 0) {
  place(g, x, y, size / 64, size / 64, () => {
    g.rotate(angle)
    shape(g, 'M-7 -25 Q-4 -12 -7 0 Q-4 14 -7 25 L7 25 Q4 14 7 0 Q4 -12 7 -25Z', c)
    for (const [y, w] of [
      [-26, 9.5],
      [0, 8.8],
      [26, 9.5],
    ]) {
      place(g, 0, y, w / 10, 1, () => {
        shape(g, 'M-10 -4 Q0 -7 10 -4 L10 4 Q0 6 -10 4Z', c)
        line(g, 'M-7 -2 Q0 -3 7 -2', '#fffad779', 1.7)
        line(g, 'M-7 3 L8 3', '#00142362', 1.8)
      })
    }
    line(g, 'M-2 -19 L-2 -7 M-2 7 L-2 19', '#fffdeba3', 2.2)
  })
}
function sparrow(g) {
  // Kingfisher, with a vermilion bib and separate flight feathers.
  shape(g, 'M51 111 Q57 143 17 165 Q55 161 82 120 Q63 159 38 173 Q89 154 95 102Z', ink)
  shape(g, 'M47 101 Q68 136 25 160 Q68 151 81 119 L78 104Z', teal)
  shape(g, 'M56 112 Q88 142 53 160 Q103 135 92 88Z', jade)
  shape(
    g,
    'M43 100 C26 71 58 65 58 51 C54 14 105 14 109 47 L126 57 L105 59 C125 100 100 125 76 135 Q91 117 80 108Z',
    ink,
  )
  shape(g, 'M62 52 C56 24 96 20 104 46 Q88 32 62 52', jade)
  line(g, 'M67 39 Q76 29 92 33', teal, 3)
  shape(g, 'M108 49 L126 56 L105 55', gold)
  oval(g, 92, 47, 6.5, 6.5, pale)
  oval(g, 92, 47, 4, 4, ink)
  oval(g, 93, 46, 1.4, 1.4, 'white')
  shape(g, 'M72 54 Q79 43 85 52 Q89 60 101 57 Q90 69 72 54', red)
  shape(g, 'M77 62 Q95 73 102 60 Q120 95 87 119 Q103 90 77 62', pale)
  shape(g, 'M91 72 Q97 73 102 68 Q114 91 91 111 Q102 91 91 72', red)
  shape(g, 'M20 53 Q40 62 73 62 Q105 76 77 111 Q49 126 19 140 Q40 119 46 101 Q19 85 18 53', jade)
  shape(
    g,
    'M24 63 Q57 76 74 72 Q41 86 24 63 M29 81 Q50 89 77 78 Q48 99 29 81 M43 96 Q63 97 81 85 Q68 104 43 96',
    pale,
  )
  shape(g, 'M83 94 Q63 126 25 137 Q61 110 83 94', teal)
  line(g, 'M61 43 Q40 35 34 23 M68 31 Q60 27 56 20', red, 4)
  line(g, 'M85 133 L89 145 L104 140 M89 145 L98 150', gold, 3.5)
}
function bamboo(g, n) {
  if (n === 1) return sparrow(g)
  const b = (x, y, s, c = jade, a) => cane(g, x, y, s, c, a)
  if (n === 2) {
    b(72, 57, 65)
    b(72, 135, 65)
  }
  if (n === 3) {
    b(72, 55, 68)
    b(43, 135, 68)
    b(101, 135, 68)
  }
  if (n === 4 || n === 5) {
    for (const x of [38, 106]) for (const y of [54, 138]) b(x, y, 63)
    if (n === 5) b(72, 96, 59, red)
  }
  if (n === 6) for (const x of [34, 72, 110]) for (const y of [55, 137]) b(x, y, 66)
  if (n === 7 || n === 9) {
    for (const x of [34, 72, 110])
      for (const y of [43, 96, 149]) {
        if (n === 7 && y === 43 && x !== 72) continue
        b(x, y, 48, x === 72 && (n === 9 || y === 43) ? red : jade)
      }
  }
  if (n === 8)
    for (const y of [0, 1])
      for (const s of [-1, 1]) {
        b(72 + 14 * s, 55 + 82 * y, 55, jade, s * (y ? -0.18 : 0.18))
        b(72 + 43 * s, 55 + 82 * y, 55, ink, s * (y ? 0.18 : -0.18))
      }
}
function dragonFrame(g) {
  const rect = (x, y, w, h, r, n, c) => {
    g.beginPath()
    g.roundRect(x, y, w, h, r)
    g.lineWidth = n
    g.strokeStyle = c
    g.stroke()
  }
  rect(23, 28, 98, 136, 7, 7, ink)
  rect(31, 36, 82, 120, 2, 2.8, ink)
  for (const x of [23, 121])
    for (const y of [47, 96, 145]) {
      oval(g, x, y, 6.8, 8, ink)
      oval(g, x, y, 3, 4, pale)
    }
  for (const s of [0, 1])
    place(g, 72, s ? 164 : 28, 1, 1, () => {
      shape(g, 'M-21 0 L-11 -5 H11 L21 0 L11 5 H-11Z', ink)
      line(g, 'M-11 0 H11', pale, 2)
    })
}
function blossom(g, x, y, r, c, count = 5) {
  place(g, x, y, r / 20, r / 20, () => {
    radial(g, count, () => shape(g, 'M0 0 Q-16 -14 -4 -20 L0 -16 L4 -20 Q16 -14 0 0', c))
    oval(g, 0, 0, 5, 5, gold)
    oval(g, 0, 0, 2, 2, pale)
  })
}
function season(g, t) {
  const i = t - 34
  const leaf = (d, c = jade) => shape(g, d, c)
  if ([0, 4].includes(i)) {
    line(g, 'M19 96 Q64 86 94 27 M45 83 Q52 57 41 43 M66 67 L110 75', ink, 5)
    blossom(g, 45, 47, 17, red)
    blossom(g, 87, 39, 20, i === 4 ? red : '#e64d56')
    blossom(g, 101, 77, 16, red)
    leaf('M52 80 Q22 82 21 65 Q39 63 52 80 M60 78 Q77 84 73 100 Q60 94 60 78')
  } else if (i === 1) {
    leaf('M18 85 Q34 53 72 88 Q99 58 126 87 Q93 107 72 91 Q38 107 18 85')
    for (const a of [-1, -0.53, 0, 0.53, 1])
      place(g, 72, 81, 1, 1, () => {
        g.rotate(a)
        leaf('M0 0 Q-25 -25 0 -57 Q25 -25 0 0', a === 0 ? red : '#e24c4e')
        line(g, 'M0 -3 Q-15 -30 0 -54', pale, 2)
      })
  } else if (i === 2) {
    leaf(
      'M26 76 L14 53 L32 58 L28 35 L52 50 L68 20 L78 49 L107 28 L101 57 L126 56 L104 78 L110 85 L74 82 L58 97 L56 82 L27 87Z',
      red,
    )
    line(g, 'M65 103 L70 40 M36 52 L68 74 L99 48', gold, 3.8)
  } else if (i === 3) {
    place(g, 72, 60, 1, 1, () => radial(g, 6, () => line(g, 'M0 0 V-39 M-11 -31 L0 -20 L11 -31', ink, 5)))
    blossom(g, 72, 60, 17, teal, 6)
  } else if (i === 5) {
    leaf(
      'M35 98 Q42 38 80 32 Q44 56 49 98 M51 98 Q79 40 122 65 Q88 58 57 100 M40 100 Q12 60 23 42 Q24 70 45 96',
    )
    line(g, 'M49 96 Q74 88 92 32', jade, 4)
    blossom(g, 93, 40, 19, red, 4)
  } else if (i === 6) {
    for (const [x, y] of [
      [48, 77],
      [53, 39],
    ])
      cane(g, x, y, 41, jade, 0.14)
    leaf(
      'M51 64 Q89 31 118 37 Q88 40 51 64 M62 59 Q100 44 115 72 Q81 66 62 59 M65 59 Q95 70 87 97 Q71 76 65 59 M53 67 Q35 68 21 95 Q42 84 53 67',
    )
  } else {
    leaf('M72 94 Q21 104 18 67 Q67 67 72 94 M72 93 Q87 61 125 66 Q110 102 72 93')
    blossom(g, 72, 53, 32, gold, 12)
    blossom(g, 72, 53, 20, red, 9)
  }
  // Constrain the actual ink box even when the host substitutes a font.
  const label = names[t]
  g.font = 'bold 100px KaiTi,STKaiti,serif'
  const m = g.measureText(label)
  const w = m.actualBoundingBoxRight + m.actualBoundingBoxLeft,
    h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
  place(g, 72, 142, 65 / w, 60 / h, () => {
    g.fillStyle = i < 4 ? red : ink
    g.fillText(
      label,
      (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2,
      (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2,
    )
  })
}
function paint(g, t) {
  g.lineCap = 'round'
  g.lineJoin = 'round'
  if (t < 9) {
    glyph(g, digits[t], 72, 55, 91, 71, ink)
    glyph(g, wan, 72, 135, 88, 78, red)
  } else if (t < 18) {
    for (const [x, y, r, c] of dots[rank(t)]) coin(g, x, y, r, c, t === 9)
  } else if (t < 27) bamboo(g, rank(t))
  else if (t < 33)
    glyph(
      g,
      honors[t - 27],
      72,
      96,
      t === 31 ? 104 : 110,
      t === 31 ? 142 : 126,
      t === 31 ? red : t === 32 ? jade : ink,
    )
  else if (t === 33) dragonFrame(g)
  else season(g, t)
}
let layers
export function faces() {
  if (!layers)
    layers = range(names.length).map((t) => {
      const c = document.createElement('canvas')
      c.width = 216
      c.height = 288
      const g = c.getContext('2d')
      g.scale(1.5, 1.5)
      paint(g, t)
      return c
    })
  return layers
}
