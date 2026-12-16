const paths={
  lamp:'M9 6V4a3 3 0 0 1 6 0v2M5 7h14l-3-2H8L5 7Zm2 1-1 11h12L17 8M5 22h14M12 16c-3 0-1-4 0-5 1 1 3 5 0 5Z',
  pick:'m4 18 12-12 2 2L6 21 3 22 4 18Zm2-15c7-2 17 7 15 15-3-7-8-12-15-15Z',
  cart:'M2 5h3l3 11h11l3-9H6M10 20a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0ZM20 20a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0ZM9 7l3-4 3 3 2-2 3 3',
  book:'M12 6C9 4 6 3 2 4v15c4-1 7 0 10 2 3-2 6-3 10-2V4c-4-1-7 0-10 2Zm0 0v15',
  cards:'M8 6h12v16H8zM5 18 2 3l12-2 .5 2',
  eye:'M2 12Q12-3 22 12 12 27 2 12ZM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
  gem:'m2 9 5-6h10l5 6-10 12L2 9Zm0 0h20M7 3l2 6 3 12 3-12 2-6M9 9l3-6 3 6',
  rota:'M4 10a8 8 0 1 1 2 8M4 4v6h6',
  trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  search:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0Zm-2 6 6 6M6 10h8M10 6v8',
  back:'M20 12H4m7-7-7 7 7 7', close:'M5 5l14 14M19 5 5 19',
  log:'M4 5h16M4 12h16M4 19h10',
}
export function icon(key) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[key]+'"/></svg>'
}
export const esc = name=>String(name).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
