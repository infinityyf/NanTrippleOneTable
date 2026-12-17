import { asset } from './sdk/resources.js'
import { color } from './position.js'
import { linear, halo, brass, frame, disc, path, rand, corners, slab } from './painting.js'
export const width = 888,
  height = 888,
  offset = 94
let atlas
export function setAtlas(image) {
  atlas = image
}
export const ready =
  typeof Image === 'undefined'
    ? Promise.resolve()
    : new Promise((resolve) => {
        const image = new Image()
        image.onerror = () => resolve()
        image.onload = () => {
          setAtlas(image)
          resolve()
        }
        image.src = asset('boot/pieces.webp')
      })

// Low contrast, layered stone veins. The upper edge of every tile catches
// cool reflected light. The texture is drawn once into a cached surface.
function marble(g, x, y, light, r) {
  g.save()
  g.translate(x, y)
  g.beginPath()
  g.rect(0, 0, 100, 100)
  g.clip()
  const colors = light ? ['#fff6dd', '#e5d8c1', '#f4e8d6'] : ['#5d799a', '#3e5376', '#2b405f']
  g.fillStyle = linear(g, 0, 0, 65 + r() * 50, 100, ...colors)
  g.fillRect(0, 0, 100, 100)
  for (let i = 0; i < 14; i++) {
    const a = r() * 200 - 50
    const curve = new Path2D()
    curve.moveTo(a, 0)
    let cx = a
    for (let j = 1; j <= 22; j++) {
      cx += r() * 10 - 8
      curve.lineTo(cx, j * 5)
    }
    g.lineWidth = r() * 7 + 2
    g.strokeStyle = light ? '#ac8f6820' : '#16243e1c'
    g.stroke(curve)
    g.lineWidth = r() * 1.3
    g.strokeStyle = light ? '#fffef387' : '#e2f4ff29'
    g.stroke(curve)
  }
  path(g, 'M0 100V0H100', '#ffffff55', 2)
  path(g, 'M0 100H100V0', '#0307146b', 2)
  g.restore()
}
export function table(g, flip = false) {
  slab(g, width, height, 41, '#293451')
  const r = rand(2408)
  for (let i = 0; i < 64; i++) {
    const a = i % 8,
      b = i >> 3
    marble(g, 44 + a * 100, 44 + b * 100, (a + b) % 2 === 0, r)
  }
  g.fillStyle = halo(g, 372, 320, 675, '#fff7de15', '#06041a02', '#07102252')
  g.fillRect(44, 44, 800, 800)
  g.save()
  g.beginPath()
  g.rect(44, 44, 800, 800)
  g.clip()
  g.shadowBlur = 14
  g.shadowColor = '#020516c8'
  g.lineWidth = 10
  g.strokeStyle = '#100d14'
  g.strokeRect(39, 39, 810, 810)
  g.restore()
  frame(g, 42, 42, 804, 804, 2, null, linear(g, 0, 0, 850, 850, ...brass), 3)
  corners(g, width, height, () => {
    const gold = linear(g, 9, 9, 40, 40, ...brass)
    path(
      g,
      'M11 76L19 47V19H47L76 11M12 12L38 38M23 31Q16 45 28 52Q23 44 30 34M31 23Q45 16 52 28Q44 23 34 30',
      gold,
      1.5,
    )
    path(g, 'M15 25L25 15L35 25L25 35Z', gold, 1.6)
    disc(g, 25, 25, 4, '#ffde96', '#6a421a')
  })
  g.fillStyle = '#eed6a3'
  g.font = 'bold 18px Georgia,serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  for (let i = 0; i < 8; i++) {
    const n = flip ? 7 - i : i
    for (const d of [26, 862]) {
      g.fillText('ABCDEFGH'[n], 94 + i * 100, d)
      g.fillText(8 - n, d, 94 + i * 100)
    }
  }
}
const cuts = [
  [146, 26, 236, 451, 68, 91],
  [405, 59, 232, 418, 70, 91],
  [651, 85, 217, 392, 63, 86],
  [903, 94, 268, 383, 78, 85],
  [1167, 137, 234, 340, 72, 79],
  [1411, 176, 204, 301, 59, 68],
]
export function piece(g, p, x, y, scale = 1) {
  const side = color(p),
    i = 'kqbnrp'.indexOf(p.toLowerCase())
  const [cx, top, sw, sh, w, h] = cuts[i]
  g.save()
  g.translate(x, y)
  g.scale(scale, scale)
  g.save()
  g.translate(3, 37)
  g.scale(1, 0.28)
  disc(g, 0, 0, w * 0.69, halo(g, 0, 0, w * 0.69, '#0c0817d0', '#0a081780', '#15122b00'))
  g.restore()
  g.shadowColor = '#060719b5'
  g.shadowBlur = 4 * scale
  g.shadowOffsetX = 1.5 * scale
  g.shadowOffsetY = 3 * scale
  if (atlas) {
    const adjust = side ? 509 : 0
    g.drawImage(atlas, cx - sw / 2, top + adjust - 4, sw, sh + 9, -w / 2, 42 - h, w, h)
  } else {
    g.font = '84px serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.strokeStyle = side ? '#e7d8aa' : '#150d1a'
    g.lineWidth = 3
    g.fillStyle = side ? '#10131d' : '#fff2cd'
    const mark = '♚♛♝♞♜♟'[i]
    g.strokeText(mark, 0, 4)
    g.fillText(mark, 0, 4)
  }
  g.restore()
}
