export function el(tag, text = '', cls = '', fn) {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = text
  if (fn) e.onclick = fn
  return e
}
export const btn = (text, fn, cls) => el('button', text, cls, fn)
export const section = (...items) => {
  const x = el('div')
  x.append(...items)
  return x
}
const paths = {
  moon: 'M17 3A10 10 0 1 0 21 17 9 9 0 0 1 17 3Z M18 7Q18 11 22 11 Q18 11 18 15 Q18 11 14 11 Q18 11 18 7Z',
  skip: 'M4 6L11 12 4 18 M13 6L20 12 13 18',
  chat: 'M8 4H16Q21 4 21 9V12Q21 17 16 17H11L5 21L6 17Q3 16 3 12V9Q3 4 8 4 M8 10.5h.4M12 10.5h.4M16 10.5h.4',
  sound: 'M3 9h4l5-5v16l-5-5H3z M15 8q4 4 0 8 M18 5q7 7 0 14',
  mute: 'M3 9h4l5-5v16l-5-5H3z M16 9l6 6m0-6-6 6',
  book: 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  close: 'M5 5l14 14M19 5L5 19',
  exit: 'M14 4H6Q3 4 3 7V17Q3 20 6 20H14M10 12H21M16 7l5 5-5 5',
  0: 'M5 16a8 8 0 1 1 14-7 M19 10a8 8 0 0 1-14 6M5 11C-10 28 34 3 18 8',
  1: 'M12 6a6 6 0 1 0 .01 0 M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
  2: 'M11 15C-1 23 0 6 8 10 3-1 21-1 16 10 25 6 25 23 13 15L15 21H9z',
  3: 'M12 2l8 10-8 10-8-10z',
  4: 'M14 1L4 14h7l-1 9 10-14h-7z',
  5: 'M12 2Q-6 16 10 16L9 21H15L14 16Q30 16 12 2Z',
  6: 'M4 17Q0 2 21 3 21 24 7 19 M3 22L16 9',
  7: 'M12 21C-9 8 7 0 12 7 17 0 33 8 12 21Z',
}
export function icon(key) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute('d', paths[key])
  svg.append(path)
  return svg
}
export function tool(key, name, fn) {
  const b = btn('', fn, 'tool')
  b.title = name
  b.ariaLabel = name
  b.append(icon(key))
  return b
}
export function avatar(player) {
  const a = el('span', '', 'avatar a' + player.avatar)
  a.append(icon(player.avatar))
  a.dataset.avatar = player.avatar
  return a
}
