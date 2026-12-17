import { asset } from './sdk/resources.js'
import { C, name, stats } from './catalog/public.js'
export const $ = (selector) => document.querySelector(selector)
export const el = (tag, cls = '', ...children) => {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  node.append(...children.flat().filter((x) => x !== null && x !== undefined && x !== false))
  return node
}
export const div = (cls, ...kids) => el('div', cls, ...kids)
export const btn = (text, fn, cls = '', title = '') => {
  const b = el('button', cls, text)
  b.type = 'button'
  b.onclick = fn
  if (title) {
    b.title = title
    b.setAttribute('aria-label', title)
  }
  if (!fn) b.disabled = true
  return b
}
export const img = (path, cls = '') => {
  const i = el('img', cls)
  i.alt = ''
  if (path.startsWith('boot/characters/')) {
    i.onload = () => i.classList.add('ready')
    i.onerror = () => {
      i.onerror = null
      setTimeout(() => { if (i.isConnected) i.src = asset(path) }, 1200)
    }
  }
  i.src = asset(path)
  i.draggable = false
  return i
}
export const portrait = (id, cls = 'portrait') => img('boot/characters/' + id + '.webp', cls)
export function human(v, i) {
  return v.players.find((x) => x.seat === i)?.name || '观众'
}
export const player = (v, i) => v.data.players.find((p) => p.seat === i)
export const shortName = (id) => name(id).split(/[·“]/)[0]
export function icon(key) {
  const paths = {
    house: 'M2 21H22 M5 21V11L12 4L19 11V21 M2 13L12 2L22 13 M16 6V3H19V9 M10 21V15H14V21 M11 10H13V12H11Z',
    book: 'M12 6C10 4 6 3 2 4V19Q8 18 12 21Q16 18 22 19V4Q16 3 12 6V21 M5 8L9 9 M15 9L19 8 M5 12L9 13 M15 13L19 12',
    sound: 'M3 9H7L13 4V20L7 15H3Z M16 8Q20 12 16 16 M19 4Q26 12 19 20',
    mute: 'M3 9H7L13 4V20L7 15H3Z M17 10L22 15 M17 15L22 10',
    leave: 'M12 3H4V21H12 M10 12H22L17 7 M22 12L17 17',
    chat: 'M3 4H21V17H10L4 21V17H3Z M7 9H17 M7 13H13',
    mic: 'M9 5A3 3 0 0 1 15 5V12A3 3 0 0 1 9 12Z M5 11A7 7 0 0 0 19 11 M12 18V22 M8 22H16',
    arrow: 'M3 12H21 M14 5L21 12L14 19',
    star: 'M12 1L14 9L22 12L14 15L12 23L10 15L2 12L10 9Z',
    eye: 'M1 12Q12 -2 23 12Q12 26 1 12Z M8 12A4 4 0 1 1 16 12A4 4 0 1 1 8 12',
    bag: 'M4 8H20L22 21H2Z M9 10V6A3 3 0 0 1 15 6V10',
    log: 'M6 3H20V21H6Z M3 7H8 M3 12H8 M3 17H8 M11 9H16 M11 13H16',
    pin: 'M12 3C2 3 2 15 12 22C22 15 22 3 12 3Z M9 10A3 3 0 1 1 15 10A3 3 0 1 1 9 10',
  }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const d = document.createElementNS(svg.namespaceURI, 'path')
  d.setAttribute('d', paths[key])
  svg.append(d)
  return svg
}
export function traitsBox(id, p) {
  return div(
    'traits',
    Object.entries(stats).map(([k, txt]) => {
      const track = C[id].traits[k],
        ix = p ? p.track[k] : track.start_index
      const bar = div(
        'bar',
        track.track
          .slice(1)
          .map((n, j) =>
            el('span', (j + 1 === ix ? 'now ' : '') + (j + 1 === track.start_index ? 'origin' : ''), String(n)),
          ),
      )
      return div('trait', el('span', '', txt), bar, el('b', '', String(track.track[ix])))
    }),
  )
}
export function modal(title, body) {
  const d = $('#sheet')
  d.replaceChildren(
    div(
      'sheet-head',
      el('h2', '', title),
      btn('×', () => d.close(), 'close', '关闭'),
    ),
    div('sheet-body', body),
  )
  if (!d.open) d.showModal()
}
let timer
export function toast(message) {
  const o = $('output')
  o.textContent = message
  clearTimeout(timer)
  timer = setTimeout(() => (o.textContent = ''), 3800)
}
let audio, ctx
export function sound(on, haunt) {
  const src = asset('play/audio/' + (haunt ? 'haunttheme' : 'hauntedhouse') + '.mp3')
  if (!on) {
    audio?.pause()
    return
  }
  if (audio?.getAttribute('src') !== src) {
    audio?.pause()
    audio = new Audio(src)
    audio.volume = 0.23
    audio.loop = true
  }
  audio.play().catch(() => {})
}
export function chime(pitch = 294) {
  try {
    ctx ??= new AudioContext()
    for (const r of [1, 1.5, 2.01]) {
      const a = ctx.createOscillator(),
        g = ctx.createGain(),
        t = ctx.currentTime
      a.frequency.value = pitch * r
      g.gain.setValueAtTime(0.025 / r, t)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.63)
      a.connect(g)
      g.connect(ctx.destination)
      a.start(t)
      a.stop(t + 0.7)
    }
  } catch {}
}
