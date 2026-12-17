import { shape, sites, goods, terrain, types, labels, sum } from './board.js'
import { art, piece, esc, glyph, btn } from './ui.js'
const R = 100,
  X = (Math.sqrt(3) * R) / 2,
  Y = R / 2
const terrains = ['forest_lumber', 'hills_brick', 'pasture_wool', 'fields_grain', 'mountains_ore', 'desert']
const pos = (p) => [p.x * X, p.y * Y]
function image(name, x, y, w, h = w, cls = '') {
  return (
    '<image class="' +
    cls +
    '" x="' +
    (x - w / 2) +
    '" y="' +
    (y - h / 2) +
    '" width="' +
    w +
    '" height="' +
    h +
    '" href="' +
    art(name) +
    '"' +
    (cls === 'route' ? ' preserveAspectRatio="none"' : '') +
    '/>'
  )
}
function building(s, id, kind, x, y) {
  const city = kind === 'city'
  return image(
    piece(s, id, kind),
    x,
    y - 2,
    city ? 72 : 57,
    city ? 64 : 57,
    'pawn' + (id === -1 ? ' idle' : ''),
  )
}
const line = (x, y, a, b, cls) =>
  '<line x1="' + x + '" y1="' + y + '" x2="' + a + '" y2="' + b + '" class="' + cls + '"/>'
const group = (cmd, label, child, cls = '') =>
  '<g class="' +
  cls +
  '" ' +
  (cmd ? 'role="button" tabindex="0" data-cmd="' + cmd + '" aria-label="' + esc(label) + '"' : '') +
  '><title>' +
  esc(label) +
  '</title>' +
  child +
  '</g>'
const ring = (x, y, r, cls) => '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" class="' + cls + '"/>'
export function mapView(s, ui, ability) {
  const large = s.players.length > 4
  const { points, edges, tiles } = shape(s)
  const kind = ability
    ? { village: 'settlement', link: 'road', free: 'road', robber: 'robber' }[s.phase] || ui.build
    : ''
  const list = kind && kind !== 'robber' ? sites(s, s.turn, kind) : []
  const dims = large ? [1370, 1300] : [1190, 1020]
  const box = frame(dims, ui)
  let ground = '',
    details = '',
    links = '',
    pieces = '',
    hits = ''
  tiles.forEach((t, i) => {
    const [x, y] = pos(t),
      k = s.land[i],
      n = s.numbers[i]
    const sel = ui.at === i && kind === 'robber'
    const producing = n && n === sum(s.roll) && s.robber !== i
    const label =
      terrain[k] + (n ? ' · ' + goods[k] + ' ' + n + ' 点' : '') + (i === s.robber ? ' · 强盗' : '')
    const poly = '<polygon points="' + t.vs.map((v) => pos(points[v]).join(',')).join(' ') + '" class="'
    ground += image('hex_' + terrains[k], x, y, 186, 216)
    if (producing || sel) details += poly + (sel ? 'target' : 'yield') + '"/>'
    const blocked = i === s.robber
    if (n)
      details += image(
        'num_' + String(n).padStart(2, '0') + ([6, 8].includes(n) ? '_red' : ''),
        x - (blocked ? 32 : 0),
        y,
        69,
        69,
        'token' + (blocked ? ' blocked' : ''),
      )
    if (blocked) {
      const cx = x + (n ? 35 : 0)
      details += image('token_robber', cx, y - 11, n ? 60 : 78, n ? 64 : 82, 'pawn')
      details += '<text class="robberName" x="' + cx + '" y="' + (y + (n ? 41 : 55)) + '">强盗</text>'
    }
    if (kind === 'robber' && s.robber !== i)
      hits += group('loc:' + i, '移动强盗到' + label, poly + 'pickTile"/>')
    else if (!kind) details += group((blocked ? 'robber:' : 'tile:') + i, label, poly + 'inspect"/>')
  })
  for (const { edge, kind: k } of s.ports) {
    const e = edges[edge],
      [[x, y], [u, v]] = e.ends.map((i) => pos(points[i]))
    const [a, b] = pos(tiles[e.tiles[0]])
    const px = x + u - a,
      py = y + v - b
    const name = k === 5 ? '3:1 通用港' : '2:1 ' + goods[k] + '港'
    for (const [l, m] of [
      [x, y],
      [u, v],
    ]) {
      links += line(l, m, px, py, 'dockBase') + line(l, m, px, py, 'dock') + ring(l, m, 6, 'berth')
    }
    links += group(
      'port:' + edge,
      name,
      image('port_' + (k === 5 ? '3to1_generic' : '2to1_' + types[k]), px, py, 132, 86, 'harbor'),
      'inspectable',
    )
  }
  // Disable object inspection during placement so the target hit areas stay on top.
  const inspect = (cmd, label, body) => (kind ? body : group(cmd, label, body, 'inspectable'))
  const owner = (id) => (id === -1 ? '闲置' : id + ' 席的')
  const point = (x, y, i, child) => {
    const selected = ui.at === i
    return group(
      'loc:' + i,
      '选择位置 ' + (i + 1),
      ring(x, y, 40, 'tap') +
        (child || ring(x, y, 13, 'site')) +
        (selected
          ? ring(x, y, 32, 'selected') +
            (kind === 'settlement' || kind === 'city' ? building(s, s.turn, kind, x, y) : '')
          : ''),
      selected ? 'spot chosen' : 'spot',
    )
  }
  edges.forEach((e, i) => {
    const [[x, y], [u, v]] = e.ends.map((k) => pos(points[k]))
    const cx = (x + u) / 2,
      cy = (y + v) / 2
    if (s.roads[i]) {
      const id = s.roads[i]
      const rotation = (Math.atan2(v - y, u - x) * 180) / Math.PI
      const [start, end] = e.ends.map((v) => (s.houses[v] ? (s.cities[v] ? 30 : 25) : 8))
      const length = R - start - end
      const road =
        '<g transform="translate(' +
        cx +
        ' ' +
        cy +
        ') rotate(' +
        rotation +
        ')">' +
        '<rect x="-36" y="-18" width="72" height="36" class="tap"/>' +
        image(piece(s, id, 'road'), (start - end) / 2, 0, length, 20, 'route') +
        '</g>'
      links += inspect('road:' + i, owner(id) + '道路', road)
    }
    if (kind === 'road' && list.includes(i)) {
      hits += point(
        cx,
        cy,
        i,
        line(x * 0.8 + u * 0.2, y * 0.8 + v * 0.2, x * 0.2 + u * 0.8, y * 0.2 + v * 0.8, 'site roadSite'),
      )
    }
  })
  points.forEach((pt, v) => {
    const [x, y] = pos(pt),
      id = s.houses[v]
    if (id) {
      const type = s.cities[v] ? 'city' : 'settlement'
      pieces += inspect(
        'building:' + v,
        owner(id) + labels[type],
        ring(x, y, 35, 'tap') +
          building(s, id, type, x, y) +
          (id === -1 ? '<text x="' + x + '" y="' + (y + 7) + '" class="vacant">闲</text>' : ''),
      )
    }
    if ((kind === 'city' || kind === 'settlement') && list.includes(v))
      hits += point(x, y, v, kind === 'city' ? ring(x, y, 34, 'site upgrade') : '')
  })
  return (
    '<div class="chart"><svg class="map" aria-label="卡坦岛版图" data-size="' +
    dims +
    '" viewBox="' +
    box +
    '"><g class="land">' +
    ground +
    '</g>' +
    details +
    links +
    pieces +
    hits +
    '</svg><div class="zoom">' +
    btn('zoom:1', glyph('zoom'), 'tool', ui.zoom < 2.4, '放大') +
    btn('zoom:-1', glyph('minus'), 'tool', ui.zoom > 1, '缩小') +
    btn('zoom:0', glyph('fit'), 'tool', true, '全岛') +
    '</div></div>'
  )
}
export function frame([w, h], ui) {
  const cap = (v) => (v * (1 - 1 / ui.zoom)) / 2
  ui.x = Math.min(cap(w), Math.max(-cap(w), ui.x))
  ui.y = Math.min(cap(h), Math.max(-cap(h), ui.y))
  return [ui.x - w / ui.zoom / 2, ui.y - h / ui.zoom / 2, w / ui.zoom, h / ui.zoom].join(' ')
}
