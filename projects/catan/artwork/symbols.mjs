// Front-facing artwork masters. WebP exports are committed so builds need no font or image tools.
import { colors, goods, types } from '../board.js'

const ink = '#102433'
const ivory = '#fffae6'
const paint = ['#eb2939', '#1283ef', '#fffdf2', '#ff8318', '#02aa64', '#99542f']
const svg = (w, h, body) =>
  '<svg xmlns="http://www.w3.org/2000/svg" width="' +
  w +
  '" height="' +
  h +
  '" viewBox="0 0 ' +
  w +
  ' ' +
  h +
  '" stroke-linejoin="round" stroke-linecap="round">' +
  body +
  '</svg>'
const path = (d, fill, stroke = 'none', thickness = 0) =>
  '<path d="' + d + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + thickness + '"/>'
const outline = (d, c, w = 5) => path(d, c, ivory, w + 6) + path(d, c, ink, w)
const label = (s, x, y, size, fill) =>
  '<text x="' +
  x +
  '" y="' +
  y +
  '" fill="' +
  fill +
  '" font-family="Microsoft YaHei, sans-serif" text-anchor="middle" font-weight="bold" font-size="' +
  size +
  '">' +
  s +
  '</text>'
function settlement(fill) {
  return svg(
    72,
    72,
    outline('M7 34 36 8 51 21V14H59V28L65 34H58V62H14V34Z', fill) +
      path('M13 36 36 16 59 36', 'none', ink, 3.6) +
      path('M29 63V47a7 7 0 0 1 14 0V63Z', ink) +
      '<circle cx="36" cy="30" r="4" fill="' +
      ink +
      '"/>',
  )
}
function city(fill) {
  return svg(
    88,
    78,
    outline('M10 68V34H7L21 10 35 34H31V40H57V34H53L67 10 81 34H78V68Z', fill) +
      path('M10 34H31M57 34H78M21 44V51M67 44V51', 'none', ink, 5) +
      path('M35 68V56a9 9 0 0 1 18 0V68Z', ink) +
      path('M44 39V9', 'none', ivory, 7) +
      path('M44 39V9', 'none', ink, 4) +
      path('M44 9H57L53 16 57 22H44Z', fill, ink, 3),
  )
}
function road(fill, white) {
  return svg(
    100,
    28,
    outline('M5 5H95V23H5Z', fill, 4) + path('M14 14H27M43 14H56M73 14H86', 'none', white ? ink : ivory, 3.5),
  )
}
function robber() {
  return svg(
    84,
    88,
    outline('M42 6Q64 10 70 36L75 56 64 61 73 76Q42 87 11 76L20 61 9 56 14 36Q20 10 42 6Z', '#34445b', 4.5) +
      path('M17 50Q18 31 42 21Q66 31 67 50L56 65H28Z', '#091421') +
      path('M23 36 38 42Q26 50 23 36 M61 36 46 42Q58 50 61 36', ivory) +
      path('M64 58 78 53 75 63 63 66 76 72 71 78 57 70Z', '#e74632', ink, 3) +
      path('M17 52 42 48 67 52 60 67 42 78 24 67Z', '#e64632', ink, 4) +
      path('M28 57 42 62 58 56', 'none', '#912330', 3),
  )
}
function harbor(k) {
  const any = k === 5
  const border = any ? '#bce8e5' : '#ffdc90'
  const anchor =
    '<g fill="none" stroke="' +
    border +
    '" stroke-width="4"><circle cx="27" cy="51" r="4.3"/><path d="M27 56V75M20 60H34M13 65Q17 74 27 75Q37 74 41 65M13 70V64L19 65M41 70V64L35 65"/></g>'
  return svg(
    132,
    86,
    '<rect x="2" y="2" width="128" height="82" rx="15" fill="#062c3b" stroke="' +
      border +
      '" stroke-width="3"/>' +
      '<path d="M4 17Q4 4 17 4H115Q128 4 128 17V40H4Z" fill="' +
      border +
      '"/>' +
      label(any ? '通用港' : goods[k] + '港', 66, 33, 29, ink) +
      anchor +
      label(any ? '3:1' : '2:1', 83, 75, 36, ivory),
  )
}
export const symbols = { token_robber: robber() }
for (const [i, color] of colors.entries()) {
  symbols['settlement_' + color] = settlement(paint[i])
  symbols['city_' + color] = city(paint[i])
  symbols['road_' + color] = road(paint[i], color === 'white')
}
for (let i = 0; i < 6; i++) symbols['port_' + (i === 5 ? '3to1_generic' : '2to1_' + types[i])] = harbor(i)
for (const i of [1, 2]) {
  symbols['token_paired_p' + i] = svg(
    36,
    36,
    '<circle cx="18" cy="18" r="17" fill="' +
      (i === 1 ? '#fbd375' : '#bce8e5') +
      '" stroke="' +
      ink +
      '" stroke-width="2"/>' +
      label(i === 1 ? '主' : '副', 18, 26, 22, ink),
  )
}
