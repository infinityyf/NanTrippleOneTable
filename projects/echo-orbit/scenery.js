// Hull decorations are cached. Machinery and light effects are drawn independently.
const ink = '#08132c',
  metal = '#5e7996',
  edge = '#9fc3d5',
  gold = '#ffbd59',
  aqua = '#6dedff',
  tau = 2 * Math.PI
const palettes = [
  ['#2765a0', '#69dffc', '#f5a454'],
  ['#9a4962', '#ffbe80', '#97dffc'],
  ['#484fac', '#88bfff', '#a7ffed'],
  ['#a33b3e', '#ff9861', '#ffdc79'],
  ['#126461', '#66f9bc', '#eb8ab1'],
]
const contents = [
  [1, 0, 6, 5, 7, 3, 2, 0, 6],
  [6, 5, 3, 2, 6, 5, 0, 1, 3, 7],
  [7, 2, 6, 2, 5, 7, 0, 5, 2, 7],
  [0, 3, 7, 6, 3, 2, 5, 1, 0, 2, 0],
  [4, 2, 4, 2, 4, 5, 4, 7, 4, 4, 6],
]

export function furnish(c, r, m, { box, orb, line, glow, words, prop }) {
  const w = r.w / 2,
    h = r.h / 2,
    [base, light, accent] = palettes[r.theme]
  c.save()
  box(c, -w + 10, -h + 10, r.w - 20, r.h - 20, r.curve - 10, null, '#070f2733')
  c.clip()
  // Recessed conduits with alternating gasket and hazard bands.
  for (const [offset, col, stroke] of [
    [30, '#0a132e55', 27],
    [33, '#171d3966', 5],
    [23, light + '42', 3],
  ]) {
    box(c, -w + offset, -h + offset, r.w - 2 * offset, r.h - 2 * offset, r.curve - offset, null, col, stroke)
  }
  for (const d of [-1, 1]) {
    c.save()
    c.scale(d, 1)
    for (let i = -1; i <= 1; i++) {
      const y = i * h * 0.43
      box(c, w - 47, y - 17, 35, 34, 4, '#101a34bb', '#a8bddd62')
      for (let j = -1; j <= 1; j++)
        line(
          c,
          [
            [w - 39, y + j * 8 + 2],
            [w - 21, y + j * 8 - 2],
          ],
          '#7585a8',
          3,
        )
    }
    c.restore()
  }
  // The topology also sets the orientation of safety stripes and floor arrows.
  for (const e of m.edges.filter((pair) => pair.includes(r.id))) {
    const other = m.rooms[e.find((i) => i !== r.id)]
    const angle = Math.atan2(other.y - r.y, other.x - r.x)
    const reach = Math.min(w / Math.abs(Math.cos(angle)), h / Math.abs(Math.sin(angle)))
    c.save()
    c.rotate(angle)
    for (const side of [-1, 1]) {
      const y = side * 68
      line(
        c,
        [
          [86, y],
          [reach, y],
        ],
        '#1022417a',
        9,
      )
      line(
        c,
        [
          [86, y],
          [reach, y],
        ],
        light + '66',
        2,
      )
      for (let j = 0; j < 6; j++)
        line(
          c,
          [
            [reach - j * 13, y - 10],
            [reach - j * 13 - 7, y + 10],
          ],
          j % 2 ? '#091631' : gold + 'c0',
          7,
        )
    }
    for (let i = 0; i < 2; i++) {
      const x = Math.max(112, reach - 100) + i * 18
      line(
        c,
        [
          [x - 10, -19],
          [x, 0],
          [x - 10, 19],
        ],
        '#c2eaff54',
        6,
      )
    }
    c.restore()
  }
  if (!r.id) {
    // A broad assembly marking with different inlays for each base.
    for (let i = 0; i < 3; i++) {
      c.setLineDash(i === 1 ? [3, 13] : [])
      orb(c, 0, 0, 201 + i * 14, null, i === 1 ? light + '68' : '#070c2983', i === 1 ? 12 : 4, 172 + i * 14)
    }
    c.setLineDash([])
    for (let i = 0; i < 10; i++) {
      const t = (i * tau) / 10
      orb(c, Math.cos(t) * 231, Math.sin(t) * 202, 6, light, ink, 3)
    }
    words(
      c,
      ['DOCK  ·  01', 'ZENITH  ·  02', 'AURORA  ·  03', 'EXPRESS  ·  04', 'REEF  ·  05'][r.theme],
      0,
      -251,
      light + 'a5',
      23,
      null,
    )
    for (const d of [-1, 1]) {
      const x = 265 * d
      box(c, x - 21, -115, 42, 230, 16, '#09173772', '#99bed446')
      for (let y = -94; y < 105; y += 22) box(c, x - 12, y, 24, 9, 2, light + '45')
    }
  } else {
    // The local workstation is connected to the central power bus.
    const tx = r.console.x - r.x,
      ty = r.console.y - r.y
    const cable = [
      [tx, ty],
      [tx * 0.8, ty * 0.78],
      [tx * 0.33 - ty * 0.15, ty * 0.4 + tx * 0.15],
      [0, 0],
    ]
    line(c, cable, '#101d38ac', 14)
    line(c, cable, light + '97', 4)
    orb(c, tx, ty, 64, '#0b1b3655', '#07132d75', 7, 49)
    c.setLineDash([8, 8])
    orb(c, tx, ty, 67, null, light + '80', 3, 51)
    c.setLineDash([])
    words(c, String(r.id).padStart(2, '0'), 0, h - 82, light + '44', 56, null)
  }
  // A themed glass observation bay with depth, rails and reflections along the far wall.
  const available = Math.min(w * 0.51, 146)
  const y = -h + 30
  box(c, -available - 9, y - 26, 2 * available + 18, 50, 14, '#1a2440', ink, 4)
  const g = c.createLinearGradient(0, y - 20, 0, y + 16)
  g.addColorStop(0, ink)
  g.addColorStop(1, base)
  box(c, -available, y - 19, 2 * available, 34, 8, g, light, 2)
  for (let i = 0; i < 16; i++) {
    const x = (i / 16 - 0.5) * available * 1.8
    if (r.theme === 0) {
      orb(c, x, y + Math.sin(i * 13) * 12, 1 + (i % 3) * 0.5, '#ffffffcd')
      if (i === 12) {
        orb(c, x, y, 12, base, light)
        line(
          c,
          [
            [x - 17, y + 7],
            [x + 17, y - 7],
          ],
          light,
          2,
        )
      }
    } else if (r.theme === 1) {
      orb(c, x, y + 6 + Math.cos(i * 0.7) * 4, 12, i % 3 ? '#ffbc95' : '#ef917e', null, 0, 6)
    } else if (r.theme === 2) {
      line(
        c,
        [
          [x - 6, y + 9],
          [x, y - 6 - Math.sin(i * 8) * 7],
          [x + 8, y + 10],
        ],
        i % 3 ? light : accent,
        6,
      )
    } else if (r.theme === 3) {
      line(
        c,
        [
          [x, y + (i % 7) * 3 - 12],
          [x + 17, y + (i % 7) * 3 - 12],
        ],
        i % 4 ? light : accent,
        2,
      )
    } else {
      orb(c, x, y + 6, 6, i % 3 ? '#42bca4' : accent, ink, 1, 7 + (i % 5) * 3)
    }
  }
  for (let i = -1; i <= 1; i++) {
    const x = i * available * 0.62
    line(
      c,
      [
        [x - 14, y - 15],
        [x - 26, y + 11],
      ],
      '#ffffff45',
      7,
    )
    box(c, x - 4, y - 23, 8, 43, 2, metal, ink)
  }
  c.restore()
  // Meeting table, landing target, or access point. These are walkable.
  if (r.id) {
    const gate = m.gates.includes(r.id)
    const special = m.bridge.includes(r.id) || m.device[0] === r.id || (r.theme === 3 && r.id === 7)
    const col = gate ? '#c5a0ff' : special ? light : edge
    orb(c, 0, 0, 79, '#1019336a', '#121e39a3', 6, 58)
    orb(c, 0, 0, 69, '#0f21496b', col + '99', 3, 51)
    c.setLineDash([14, 7])
    orb(c, 0, 0, 59, null, col + '8f', 5, 45)
    c.setLineDash([])
    orb(c, 0, 0, 46, '#1b3048ad', ink, 3, 34)
    if (gate) words(c, '»', 0, -1, col, 42)
    else if (special) words(c, '◆', 0, 0, col, 25)
    else for (let i = -1; i <= 1; i++) box(c, -23, i * 10 - 2, 46, 4, 2, '#566583')
  } else {
    orb(c, 0, 0, 95, '#0c1438ab', ink, 4, 64)
    orb(c, 0, -9, 91, metal, ink, 4, 61)
    orb(c, 0, -11, 81, base, light, 3, 52)
    for (const d of [-1, 1])
      for (let i = -1; i <= 1; i++) box(c, d * 64 - 4, i * 10 - 4, 8, 6, 2, i === 1 ? gold : light)
  }
  for (const [i, b] of r.blocks.entries()) {
    const x = b.x - r.x,
      y = b.y - r.y
    c.save()
    c.translate(x, y)
    c.scale(b.r / 50, b.r / 50)
    orb(c, 3, 8, 61, '#040c2886', null, 0, 47)
    orb(c, 0, 0, 55, '#101b35', ink, 4, 44)
    orb(c, 0, -6, 52, metal, ink, 3, 41)
    orb(c, 0, -6, 45, '#324160', light + 'bd', 2, 35)
    const kind = i === 0 ? contents[r.theme][r.id] : r.theme === 4 && i % 2 ? 4 : b.kind
    if (kind === 0) {
      prop(c, -13, -17, 0, light)
      prop(c, 16, 4, 0, accent)
      c.scale(0.72, 0.72)
      prop(c, -27, 19, 0, light)
    } else if (kind === 1 || kind === 3) {
      box(c, -43, -21, 86, 44, 13, base, ink, 3)
      box(c, -43, -33, 86, 39, 10, edge, ink, 3)
      box(c, -37, -28, 74, 29, 6, metal, ink, 2)
      for (let j = -3; j <= 3; j++) box(c, j * 9 - 3, -8, 6, 5, 1, j === 2 ? gold : ink)
      prop(c, -10, -14, 1, kind === 1 ? light : accent)
      box(c, 22, -41, 13, 28, 4, ink)
      for (let j = 0; j < 3; j++) orb(c, 28, j * 8 - 35, 3, j ? light : gold)
      if (kind === 3) {
        orb(c, 1, 10, 18, ink, null, 1, 11)
        orb(c, 1, 4, 17, base, ink, 3, 11)
        box(c, -19, 6, 40, 14, 6, metal, ink, 3)
      }
    } else if (kind === 2) {
      prop(c, -19, -6, 2, light)
      prop(c, 18, 9, 2, accent)
      line(
        c,
        [
          [-25, -59],
          [-25, -69],
          [17, -69],
          [17, -43],
        ],
        ink,
        10,
      )
      line(
        c,
        [
          [-25, -59],
          [-25, -69],
          [17, -69],
          [17, -43],
        ],
        metal,
        5,
      )
    } else if (kind === 4) {
      orb(c, 0, -7, 44, '#144456', aqua, 2, 32)
      for (let j = 0; j < 9; j++) {
        const a = (tau * j) / 9
        c.save()
        c.translate(29 * Math.cos(a), 20 * Math.sin(a) - 7)
        c.rotate(a + 0.9)
        orb(c, 0, -12, 9, j % 3 ? '#35ae83' : '#9ee89a', ink, 2, 24)
        c.restore()
      }
      prop(c, 0, -4, 3, light)
      for (const [x, y] of [
        [-22, -12],
        [18, -30],
        [5, -5],
      ]) {
        for (let j = 0; j < 5; j++)
          orb(c, x + 6 * Math.cos((j * tau) / 5), y + 6 * Math.sin((j * tau) / 5), 5, accent)
        orb(c, x, y, 4, gold)
      }
    } else if (kind === 5) {
      for (const [y, rad, col] of [
        [4, 48, ink],
        [-11, 47, edge],
        [-11, 40, ink],
        [-11, 35, base],
      ])
        orb(c, 0, y, rad, col, ink, 2, rad * 0.78)
      c.save()
      c.translate(0, -11)
      c.scale(1, 0.78)
      for (let j = 0; j < 8; j++) {
        c.rotate(tau / 8)
        orb(c, 19, -6, 14, metal, ink, 2, 6)
      }
      orb(c, 0, 0, 11, light, ink, 3)
      c.restore()
    } else if (kind === 6) {
      prop(c, 0, 11, 4, light)
      box(c, -7, -39, 14, 39, 5, metal, ink, 3)
      c.save()
      c.translate(0, -38)
      c.rotate(-0.38)
      orb(c, 0, 0, 43, edge, ink, 3, 22)
      orb(c, 0, -7, 40, metal, ink, 3, 16)
      line(
        c,
        [
          [-35, -6],
          [0, -32],
          [30, -6],
        ],
        ink,
        3,
      )
      line(
        c,
        [
          [0, -3],
          [0, -32],
        ],
        light,
        5,
      )
      orb(c, 0, -32, 6, gold, ink, 2)
      c.restore()
    } else {
      for (let j = 0; j < 4; j++) {
        const y = 7 - j * 16
        orb(c, 0, y, 38, ink, ink, 3, 18)
        orb(c, 0, y - 5, 38, j % 2 ? accent : light, ink, 3, 18)
        orb(c, 0, y - 8, 29, base, ink, 2, 14)
      }
      glow(c, 0, -26, 60, accent)
      for (const d of [-1, 1]) box(c, d * 35 - 6, -50, 12, 65, 6, metal, ink, 3)
      orb(c, 0, -50, 17, accent, ink, 3, 9)
    }
    c.restore()
  }
  if (r.hatch) {
    const x = r.hatch.x - r.x,
      y = r.hatch.y - r.y
    box(c, x - 49, y - 30, 98, 64, 12, metal, ink, 4)
    box(c, x - 43, y - 24, 86, 51, 8, '#170c38', ink, 3)
    for (let i = -2; i <= 2; i++) box(c, x - 36, y - 2 + i * 9, 72, 5, 2, '#786998')
    for (const d of [-1, 1]) box(c, x - 19, y + d * 29 - 2, 38, 4, 2, '#e195ff')
  }
}
