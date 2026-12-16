export const $ = s => document.querySelector(s)
export function el(tag, text = '', cls = '') {
  const item = document.createElement(tag)
  item.className = cls
  item.textContent = text
  return item
}
export function button(name, click, cls = '') {
  const b = el('button', name, cls)
  b.onclick = click
  return b
}

const symbols = {
  undo: 'M9 4 3 10l6 6M3 10h11a6 6 0 0 1 0 12h-4',
  draw: 'M4 5h16v14H4zM8 10h8M8 14h8',
  resign: 'M5 22V4c5-5 9 5 15 0v10c-6 5-10-5-15 0',
  record: 'M3 4q5-2 9 1 4-3 9-1v16q-5-2-9 1-4-3-9-1zM12 5v16',
  chat: 'M8 19H6l-3 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8M8 9h8M8 13h5',
  options: 'M3 6h4m4 0h10M3 18h10m4 0h4M9 3v6m6 6v6M3 12h18',
  bot: 'M12 2v4M4 6h16v13H4zM8 11v1m8-1v1M10 16h4M2 10v5m20-5v5',
  planet: 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M5 12C-2 17-1 21 13 14S24 3 18 6',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
  club: 'M9 16a5 5 0 1 1-2-9 5 5 0 1 1 10 0 5 5 0 1 1-2 9L17 22H7z',
  diamond: 'M12 2 21 12 12 22 3 12z',
  lightning: 'M14 1 3 14h8l-1 9 11-13h-8z',
  spade: 'M12 2C-9 16 7 21 10 16l-2 6h8l-2-6c3 5 19 0-2-14Z',
  leaf: 'M21 3C13 2 0 4 6 18c14 6 16-7 15-15ZM3 21l12-12',
  heart: 'M12 21C-10 7 9-2 12 7c3-9 22 0 0 14Z',
}
function icon(key) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute('d', symbols[key])
  svg.append(path)
  return svg
}
export function tool(id, name, fn) {
  const item = button(name, fn)
  item.id = id
  item.prepend(icon(id))
  $('nav').append(item)
  return item
}

export function player(root, sdk, notify) {
  let key
  const photo = button('', null, 'portrait')
  const label = el('b')
  const detail = el('span')
  const pieces = el('small')
  const side = root.id === 'black' ? '黑棋' : '白棋'
  root.append(photo, label, detail, pieces)
  return (view, seat, turn, count) => {
    const p = view.players.find(p => p.seat === seat)
    if (!p) return
    label.textContent = p.name
    label.title = p.name
    detail.textContent = side + (view.data.chooser ? ' · 待选' : p.bot ? ' · 大师 AI' : seat === view.me.seat ? ' · 我' : '')
    pieces.textContent = count + ' 子'
    root.classList.toggle('active', turn === seat)
    const current = [view.matchId, seat, p.id, p.avatar, p.bot].join()
    if (current === key) return
    key = current
    const avatar = ['planet','sun','club','diamond','lightning','spade','leaf','heart'][p.avatar]
    photo.replaceChildren(icon(p.bot ? 'bot' : avatar || 'planet'))
    photo.dataset.color = p.bot ? 'bot' : p.avatar
    photo.disabled = !!p.bot
    photo.setAttribute('aria-label', p.name + (view.data.chooser ? ' · 待选' : p.bot ? ' · 大师 AI' : ' · 查看资料'))
    if (p.bot) return
    photo.onclick = async () => {
      try {
        if (!(await sdk.openPlayer(seat)).ok) throw Error()
      } catch { notify('请在平台的同桌菜单中查看资料') }
    }
    // Only the bridge can fetch participant PNGs. Ignore late replies after a seat change.
    sdk.getAvatar(seat).then(async ({ png }) => {
      if (!png || key !== current) return
      const image = await createImageBitmap(new Blob([png], {type:'image/png'}))
      if (key === current) {
        const canvas = el('canvas')
        canvas.width = canvas.height = 88
        canvas.getContext('2d').drawImage(image, 0, 0, 88, 88)
        photo.replaceChildren(canvas)
      }
      image.close()
    }).catch(() => {})
  }
}

let audio
export function unlock() {
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') audio.resume().catch(() => {})
  } catch { /* Sound is optional. */ }
}
export function chime(win) {
  if (audio?.state !== 'running') return
  const notes = win ? [523, 659, 784, 1047] : [830, 1290, 1935]
  notes.forEach((freq, i) => {
    const wave = audio.createOscillator()
    const gain = audio.createGain()
    const t = audio.currentTime + (win ? .4 + .105 * i : 0)
    const duration = win ? .68 : .095 - .016 * i
    wave.type = win ? 'sine' : 'triangle'
    wave.frequency.setValueAtTime(freq, t)
    if (!win) wave.frequency.exponentialRampToValueAtTime(freq * .6, t + duration)
    gain.gain.setValueAtTime( .068 / (1 + i), t)
    gain.gain.exponentialRampToValueAtTime(.0001, t + duration)
    wave.connect(gain).connect(audio.destination)
    wave.start(t)
    wave.stop(t + duration)
  })
}
