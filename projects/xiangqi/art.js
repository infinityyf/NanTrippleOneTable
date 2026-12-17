import { glyph, color } from './position.js'
import { linear, halo, brass, frame, disc, path, rand, corners, slab } from './painting.js'
export const width = 960,
  height = 1060,
  offset = 80
export const brush = '"STKaiti","KaiTi","Kaiti SC","FangSong","Songti SC","SimSun",serif'
export const ready = Promise.resolve()

function grain(g, w, h, density, seed) {
  const r = rand(seed)
  for (let i = 0; i < density; i++) {
    const y = r() * h,
      x = r() * w * 0.9 - w * 0.2,
      d = r() * w * 0.96
    g.strokeStyle = i % 3 ? 'rgba(111,49,9,' + r() * 0.09 + ')' : 'rgba(255,248,187,' + r() * 0.22 + ')'
    g.lineWidth = r() * 1.1 + 0.35
    g.beginPath()
    g.moveTo(x, y)
    g.bezierCurveTo(
      x + 0.33 * d,
      y + Math.sin(y / 20) * 7,
      x + 0.67 * d,
      y + Math.sin(y / 13) * 9,
      x + d,
      y + r() * 4,
    )
    g.stroke()
  }
}

export function table(g) {
  slab(g, width, height, 26, '#793718')
  const gold = linear(g, 0, 0, 34, 34, ...brass)
  corners(g, width, height, () => {
    path(g, 'M9 66V9H66 M14 52V36H21V46H18 M52 14H36V21H46V18 M14 30V14H30V29H21V21H25', gold, 2.2)
    disc(g, 16, 16, 2.3, '#ffeca5')
  })
  g.save()
  g.translate(26, 26)
  g.beginPath()
  g.rect(0, 0, 908, 1008)
  g.clip()
  g.fillStyle = linear(g, 0, 0, 820, 1220, '#dc9a53', '#f4c987', '#ecb773', '#f2c583', '#ce8848')
  g.fillRect(0, 0, 908, 1008)
  grain(g, 908, 1008, 4400, 76439)
  g.fillStyle = halo(g, 400, 400, 680, '#ffffdb44', '#d4974309', '#7e300850')
  g.fillRect(0, 0, 908, 1008)
  g.shadowColor = '#542101c0'
  g.shadowBlur = 16
  g.strokeStyle = '#66300b'
  g.lineWidth = 8
  g.strokeRect(-4, -4, 916, 1016)
  g.restore()
  const ink = '#633419'
  g.lineJoin = 'round'
  g.shadowColor = '#ffdfa1'
  g.shadowOffsetY = 1.4
  frame(g, 72, 72, 816, 916, 1, null, ink, 4.5)
  frame(g, 80, 80, 800, 900, 0, null, ink, 2.5)
  for (let i = 1; i < 9; i++) {
    const a = 80 + i * 100
    path(g, 'M80 ' + a + 'h800', ink, 2.3)
    if (i < 8) path(g, 'M' + a + ' 80v400m0 100v400', ink, 2.3)
  }
  path(g, 'M380 80l200 200m-200 0L580 80M380 780l200 200M380 980l200-200', ink, 2.25)
  for (const [x, y] of [
    [1, 2],
    [7, 2],
    [1, 7],
    [7, 7],
    ...[3, 6].flatMap((y) => [0, 2, 4, 6, 8].map((x) => [x, y])),
  ]) {
    for (const sy of [-1, 1])
      for (const sx of [-1, 1]) {
        if ((!x && sx < 0) || (x === 8 && sx > 0)) continue
        g.save()
        g.translate(80 + x * 100, 80 + y * 100)
        g.scale(sx, sy)
        path(g, 'M6 21V6H21', ink, 2.6)
        g.restore()
      }
  }
  g.fillStyle = '#613014'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = 'bold 62px ' + brush
  for (const [i, c] of [...'楚河汉界'].entries()) g.fillText(c, [225, 329, 631, 735][i], 534)
  for (const s of [-1, 1]) {
    g.save()
    g.translate(480, 530)
    g.scale(s, 1)
    path(
      g,
      'M23 2H96 M46 -5H70 C86 -5 83 -20 74 -18 C68 -17 68 -11 72 -11 M33 9H56 C68 9 65 23 59 21 C54 20 55 15 58 15 M32 -5h7 M69 9h12',
      '#884621',
      2.3,
    )
    g.restore()
  }
  g.save()
  g.translate(480, 530)
  g.rotate(0.7854)
  frame(g, -13, -13, 26, 26, 2, '#a42e18', '#7c200f', 1)
  frame(g, -8, -8, 16, 16, 2, null, '#ffd987', 1.7)
  disc(g, 0, 0, 3, '#ffda95')
  g.restore()
  g.shadowOffsetY = 0
}

// Lathed boxwood men. Layered profiles separate the polished lip, the
// recessed groove and the sunlit face. The same renderer paints the badges.
export function piece(g, p, x, y, scale = 1) {
  const side = color(p),
    ink = side ? '#241914' : '#ac1b12'
  g.save()
  g.translate(x, y - 2 * scale)
  g.scale(scale, scale)
  g.shadowColor = '#3c1605ae'
  g.shadowBlur = 6 * scale
  g.shadowOffsetY = 5 * scale
  g.shadowOffsetX = 2 * scale
  disc(
    g,
    0,
    4,
    45,
    linear(g, -45, 0, 90, 0, '#6d2e09', '#cd7926', '#9c470e', '#ca822f', '#482107'),
    '#542307',
    1.3,
  )
  g.shadowColor = 'transparent'
  g.shadowBlur = 0
  g.shadowOffsetX = 0
  g.shadowOffsetY = 0
  disc(g, 0, 0, 45, linear(g, -30, -35, 52, 76, '#fff5c4', '#ebae59', '#87380a'), '#592812', 1.15)
  disc(g, 0, 0, 42, linear(g, 0, -42, 0, 84, '#ffe8a6', '#f4b45f', '#ffde92'), '#fff4ca', 1)
  disc(g, 0, 0, 38.6, linear(g, 0, -40, 0, 80, '#6c2c07', '#c08443', '#fff0b8'), ink, 1.9)
  disc(g, 0, 0.8, 35.8, halo(g, -10, -15, 54, '#fff2c7', '#ffde9c', '#e8a24b'), '#8a421a', 0.9)
  g.save()
  g.clip()
  g.translate(-36, -36)
  grain(g, 78, 76, 74, 115 + p.charCodeAt(0))
  g.restore()
  disc(g, 0, 1, 32.9, null, side ? '#4e2c19a6' : '#bc391cb5', 0.9)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = 'bold 54px ' + brush
  g.fillStyle = '#fff3c4'
  g.fillText(glyph[p], 0, 5, 56)
  g.lineWidth = 0.7
  g.strokeStyle = side ? '#160d05' : '#891100'
  g.strokeText(glyph[p], 0, 3.2, 56)
  g.fillStyle = ink
  g.fillText(glyph[p], 0, 3.2, 56)
  g.restore()
}
