const shapes = {
  chat: 'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-6 4 1-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM7 9h10M7 13h6',
  send: 'M3 3l19 9-19 9 2-9-2-9ZM5 12h16',
  volume: 'M11 4 5 9H2v6h3l6 5z M15 8q4 4 0 8 M18 4Q26 12 18 20',
  mute: 'M11 4 5 9H2v6h3l6 5z M16 9l6 6 M22 9l-6 6',
  book: 'M12 6C8 3 5 3 2 4v15q5-2 10 1 5-3 10-1V4q-5-1-10 2v14 M5.5 8q1-.4 3 .4M5.5 12q1-.4 3 .4M15.5 8.4q1-.7 3-.4m-3 4.4q1-.7 3-.4',
  full: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  exit: 'M9 3v6H3m18 0h-6V3m0 18v-6h6M3 15h6v6',
  scroll:
    'M6 17V6a3 3 0 0 0-6 0v1h6M3 3h14a3 3 0 0 1 3 3v11m-5 0h8q0 4-4 4H9q-4 0-4-4h10q0 4 4 4M10 8h6m-6 4h4',
  undo: 'M8 4 2 10l6 6M2 10h12a7 7 0 0 1 7 7v3',
  hint: 'M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9ZM10 21h4m-4-13q0-2 2-2',
  flip: 'M3 10a9 9 0 0 1 16-4l2 3m0-6v6h-6M21 14a9 9 0 0 1-16 4l-2-3m0 6v-6h6',
  flag: 'M5 22V3m0 1c6-4 9 4 15 0v10c-6 4-9-4-15 0',
  first: 'M6 5v14M18 5l-8 7 8 7',
  prev: 'M15 5l-8 7 8 7',
  next: 'M9 5l8 7-8 7',
  last: 'M18 5v14M6 5l8 7-8 7',
  swords:
    'M15 18 3 6 2 2l4 1 12 12M14 20l6-6m-3 3 5 5M9 12l-3 3m0 0-2-1 6 6-1-2m-2-1-5 5M12 9l6-6 4-1-1 4-6 6',
  close: 'M5 5l14 14M5 19 19 5',
  back: 'M10 4l-8 8 8 8M2 12h20',
}
export function icon(target, key) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute('d', shapes[key])
  svg.append(path)
  target.querySelector('svg')?.remove()
  target.prepend(svg)
  if (target.title) target.setAttribute('aria-label', target.title)
}
