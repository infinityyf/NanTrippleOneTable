export const coord = i => 'ABCDEFGHIJKLMNO'[i % 15] + (15 - Math.floor(i / 15))

// Static maple grain, edge inlay and lattice. Only the stones change between turns.
function drawWood(canvas) {
  const c = canvas.getContext('2d')
  const size = canvas.width
  const pitch = size / 16
  const gradient = c.createLinearGradient(0, 0, size * .76, size)
  for (const [i, color] of ['#e1a458','#ffda93','#ebaf63','#f5c47a','#d49249'].entries())
    gradient.addColorStop(i / 4, color)
  c.fillStyle = gradient
  c.fillRect(0, 0, size, size)
  let seed = 101
  function random() {
    seed = seed * 16807 % 2147483647
    return seed / 2147483647
  }
  for (let i = 0; i < 3700; i++) {
    const x = random() * size
    const y = random() * size
    const span = 30 + random() * 850
    c.beginPath()
    c.lineWidth = random() * 3 + .5
    c.strokeStyle = random() < .5 ? 'rgba(121,58,18,.026)' : 'rgba(255,242,186,.054)'
    for (let j = y - span; j <= y + span; j += 16) {
      const wave = 12 * Math.sin(x / 70 + j / 301) + 2 * Math.sin(j / 100 + x / 25)
      c.lineTo(x + wave + random(), j)
    }
    c.stroke()
  }
  c.strokeStyle = '#673b18'
  c.lineWidth = 2.5
  c.strokeRect(12, 12, size - 24, size - 24)
  c.strokeStyle = '#fff0b4'
  c.strokeRect(15, 15, size - 30, size - 30)
  c.strokeStyle = '#543714'
  c.lineWidth = 3.6
  c.strokeRect(pitch, pitch, pitch * 14, pitch * 14)
  c.lineWidth = 2.15
  c.fillStyle = '#623b1b'
  c.font = '600 32px Georgia, serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  for (let i = 1; i <= 15; i++) {
    const p = i * pitch
    if (i > 1 && i < 15) {
      c.beginPath()
      c.moveTo(pitch, p)
      c.lineTo(pitch * 15, p)
      c.moveTo(p, pitch)
      c.lineTo(p, pitch * 15)
      c.stroke()
    }
    c.fillText('ABCDEFGHIJKLMNO'[i - 1], p, size - 32)
    c.fillText(16 - i, 33, p)
  }
  c.fillStyle = '#42290f'
  for (const [x,y] of [[4,4],[12,4],[8,8],[4,12],[12,12]]) {
    c.beginPath()
    c.arc(x * pitch, y * pitch, 8, 0, Math.PI * 2)
    c.fill()
  }
}

export function board(choose) {
  drawWood(document.querySelector('#wood'))
  const grid = document.querySelector('#grid')
  const stroke = document.querySelector('#stroke')
  let focus = 112
  let enabled = false
  let gesture
  const cells = Array.from({ length: 225 }, (_, i) => {
    const b = document.createElement('button')
    b.tabIndex = i === focus ? 0 : -1
    b.dataset.point = coord(i)
    b.onkeydown = e => {
      const shift = { ArrowUp: -15, ArrowDown: 15, ArrowLeft: -1, ArrowRight: 1 }[e.key]
      if (!shift) return
      e.preventDefault()
      const next = i + shift
      if (!cells[next] || Math.abs(next % 15 - i % 15) > 1) return
      cells[focus].tabIndex = -1
      focus = next
      cells[next].tabIndex = 0
      cells[next].focus()
    }
    b.onclick = e => {
      if (enabled && e.detail === 0) choose(i)
    }
    grid.append(b)
    return b
  })
  function clear() {
    cells[gesture?.index]?.classList.remove('aim')
    gesture = null
  }
  function aim(e) {
    if (gesture?.pointer !== e.pointerId) return
    const r = grid.getBoundingClientRect()
    const x = Math.floor(15 * (e.clientX - r.left) / r.width)
    const y = Math.floor(15 * (e.clientY - r.top) / r.height)
    cells[gesture.index]?.classList.remove('aim')
    gesture.index = x >= 0 && y >= 0 && x < 15 && y < 15 ? y * 15 + x : -1
    cells[gesture.index]?.classList.add('aim')
  }
  grid.onpointerdown = e => {
    if (!enabled || !e.isPrimary || e.button !== 0) return
    grid.setPointerCapture(e.pointerId)
    gesture = { pointer: e.pointerId }
    aim(e)
  }
  grid.onpointermove = aim
  grid.onlostpointercapture = grid.onpointercancel = clear
  grid.onpointerup = e => {
    if (gesture?.pointer !== e.pointerId) return
    aim(e)
    const i = gesture.index
    clear()
    if (enabled && i >= 0) choose(i)
  }
  function winning(line) {
    const key = line.join()
    if (stroke.dataset.key === key) return
    stroke.dataset.key = key
    stroke.replaceChildren()
    if (!line.length) return
    const mark = document.createElementNS(stroke.namespaceURI, 'line')
    for (const [n, i] of [[1,line[0]], [2,line.at(-1)]]) {
      mark.setAttribute('x' + n, i % 15 + 1)
      mark.setAttribute('y' + n, Math.floor(i / 15) + 1)
    }
    mark.setAttribute('pathLength', '1')
    stroke.append(mark)
  }
  return function paint({ moves, line, play, white, preview, number, animate }) {
    enabled = play
    if (!enabled) clear()
    grid.classList.toggle('enabled', play)
    grid.classList.toggle('light', white)
    const order = Array(225).fill(0)
    moves.forEach((i, n) => { order[i] = n + 1 })
    cells.forEach((cell, i) => {
      const n = order[i]
      const last = n && n === moves.length
      const key = [n, !!last, line.includes(i), preview === i, number].join()
      const disabled = String(!play || !!n)
      if (cell.getAttribute('aria-disabled') !== disabled) cell.setAttribute('aria-disabled', disabled)
      if (key === cell.dataset.key) return
      cell.dataset.key = key
      cell.setAttribute('aria-label', coord(i) + (n ? ' ' + (n % 2 ? '黑' : '白') + '棋 第' + n + '手' : ' 空位'))
      cell.classList.toggle('chosen', preview === i)
      if (!n) return cell.replaceChildren()
      let stone = cell.firstElementChild
      if (!stone) {
        stone = document.createElement('i')
        cell.append(stone)
        if (animate && last) stone.classList.add('fall')
      }
      stone.classList.toggle('ivory', n % 2 === 0)
      stone.classList.toggle('recent', !!last)
      stone.classList.toggle('won', line.includes(i))
      stone.textContent = number ? n : ''
    })
    stroke.classList.toggle('numbered', number)
    winning(line)
  }
}
