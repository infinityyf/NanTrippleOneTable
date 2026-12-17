import { asset } from './sdk/resources.js'
import { types, goods, colors, player, cards } from './board.js'

export const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
export const art = (name, tier = 'play') => asset(tier + '/' + name + '.webp')
export const img = (name, alt = '', cls = '', tier) =>
  '<img class="' + cls + '" src="' + art(name, tier) + '" alt="' + esc(alt) + '" draggable="false">'
export const cardNames = [
  'knight',
  'road_building',
  'monopoly',
  'year_of_plenty',
  'vp_chapel',
  'vp_library',
  'vp_market',
  'vp_palace_great_hall',
  'vp_university',
]
export const cardFace = (i) => img('dev_' + cardNames[i], cards[i], 'face', 'detail')
export const resource = (i) => img('res_' + types[i], goods[i])
export const icon = (i) => '<span class="chip">' + resource(i) + '</span>'
export const piece = (s, id, kind = 'settlement') =>
  kind + '_' + colors[id === -1 ? s.inactive : player(s, id).color]
export const nameOf = (v, id) => esc(v.players.find((p) => p.seat === id)?.name ?? '旁观者')
export const btn = (cmd, title, cls = '', ok = true, tip = '') =>
  '<button type="button" data-cmd="' +
  cmd +
  '" class="' +
  cls +
  '" ' +
  (ok ? '' : 'disabled ') +
  (tip ? 'title="' + esc(tip) + '" aria-label="' + esc(tip) + '"' : '') +
  '>' +
  title +
  '</button>'
export const sums = (a) => a.map((n, i) => (n ? '<span>' + icon(i) + '×' + n + '</span>' : '')).join('')
const paths = {
  exit: 'M10 4H4v16h6M9 12h12m-5-5 5 5-5 5',
  guide: 'M12 6Q6 3 2 5v15q4-2 10 1 6-3 10-1V5q-4-2-10 1v15',
  log: 'M6 4h13v17H5V4m3 5h8m-8 4h8m-8 4h5M9 2v4m6-4v4',
  trade: 'M3 8h17l-4-4m5 12H4l4 4',
  close: 'M5 5l14 14M19 5 5 19',
  zoom: 'M4 12h16m-8-8v16',
  minus: 'M4 12h16',
  fit: 'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4',
  sound: 'M3 9v6h5l5 4V5L8 9zM16 9q3 3 0 6m3-9q6 6 0 12',
  mute: 'M3 9v6h5l5 4V5L8 9zM17 10l5 5m0-5-5 5',
  point: 'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
  road: 'M2 18h6l8-12h6m-20 4h4l5-8m2 20 5-8h4',
  army: 'M4 4l8-2 8 2v7q0 7-8 11-8-4-8-11zM12 3v18',
  people: 'M8 4a4 4 0 1 1 0 8A4 4 0 0 1 8 4M2 21v-3q6-8 12 0v3M16 4q7 4 0 8m1 3q6 1 5 6',
}
export const glyph = (k) =>
  '<svg class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="' +
  paths[k] +
  '"/></svg>'
export function die(n) {
  const dots = [
    [0, 0],
    [-6, -6],
    [6, 6],
    [6, -6],
    [-6, 6],
    [-6, 0],
    [6, 0],
  ]
  return (
    '<svg class="die" viewBox="-12 -12 24 24"><rect x="-12" y="-12" width="24" height="24" rx="5"/>' +
    dots
      .map(([x, y], i) =>
        (i === 0 ? n % 2 : i <= n - (n % 2)) ? '<circle cx="' + x + '" cy="' + y + '" r="2.1"/>' : '',
      )
      .join('') +
    '</svg>'
  )
}
