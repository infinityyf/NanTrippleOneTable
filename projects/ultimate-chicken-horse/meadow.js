// Draw once on resize. The lobby never needs a full-screen animation loop.
export function meadow(canvas) {
  const w = innerWidth,
    h = innerHeight,
    d = Math.min(2, devicePixelRatio)
  canvas.width = w * d
  canvas.height = h * d
  const g = canvas.getContext('2d')
  g.scale((w * d) / 1600, (h * d) / 900)
  const path = (fill, coords) => {
    g.fillStyle = fill
    g.fill(new Path2D(coords))
  }
  const circle = (x, y, r, c) => {
    g.fillStyle = c
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    g.fill()
  }
  const line = (x, y, a, b, c, l) => {
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(a, b)
    g.strokeStyle = c
    g.lineWidth = l
    g.stroke()
  }
  let seed = 481
  function rand() {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  const sky = g.createLinearGradient(0, 0, 0, 730)
  sky.addColorStop(0, '#64ceef')
  sky.addColorStop(0.75, '#bfefec')
  sky.addColorStop(1, '#fffdd3')
  g.fillStyle = sky
  g.fillRect(0, 0, 1600, 900)
  function cloud(x, y, a, c) {
    g.save()
    g.translate(x, y)
    g.scale(a, a)
    path(
      c,
      'M-200 15 Q-190 -15 -139 -12 Q-122 -70 -65 -53 C-45 -170 110 -144 110 -57 Q165 -78 180 -22 Q248 -27 254 15 Q-100 37 -200 15',
    )
    g.restore()
  }
  cloud(1550, 260, 1.25, '#fffceeaa')
  cloud(780, 203, 0.62, '#e9fffad9')
  cloud(47, 441, 1.12, '#fffeefcf')
  cloud(820, 478, 1.26, '#fffdedf2')
  cloud(131, 277, 0.33, '#cefbf5')
  path('#85cdbc', 'M0 584 Q200 470 375 540 Q710 625 1050 476 Q1300 440 1600 536 V900 H0Z')
  path('#72b49a', 'M0 623 Q190 523 420 585 Q620 630 780 538 T1170 580 T1600 515 V900 H0Z')
  for (let i = 0; i < 77; i++) {
    const x = rand() * 1600,
      y = 610 + rand() * 54,
      r = rand() * 33 + 15
    circle(x, y, r, '#529f77')
    circle(x + r * 0.5, y + 8, r * 0.8, '#69ac67')
    if (i % 6 === 0) {
      line(x, y, x, y - 90, '#4a8262', 6)
      circle(x, y - 85, 27, '#50986f')
      circle(x - 8, y - 101, 19, '#6fb26d')
    }
  }
  path('#93bc58', 'M0 645 Q600 576 1050 671 L1600 564 V900 H0Z')
  path('#b7d267', 'M0 580 Q220 582 830 722 L1600 621 V900 H0Z')
  // Barn and windmill
  g.save()
  g.translate(-25, 468)
  path('#cd5240', 'M0 76 L76 31 L169 83 L163 186 H0Z')
  path('#e37050', 'M0 76 L83 25 L93 180 H0Z')
  path('#575363', 'M-5 100 L10 44 L72 9 L156 42 L186 109 L145 102 L72 39 L0 123Z')
  path('#fff3cd', 'M57 181 L58 124 H116 V181 H110 V131 H65 V181Z')
  line(65, 132, 111, 180, '#f7dcae', 6)
  line(111, 132, 65, 180, '#f7dcae', 6)
  g.restore()
  g.save()
  g.translate(808, 467)
  path('#fff0bf', 'M-19 0 H18 L32 162 H-37Z')
  path('#dfbb8c', 'M6 0 H18 L32 162 H0Z')
  path('#b65644', 'M-33 12 L0 -33 L32 12Z')
  for (let i = 0; i < 4; i++) {
    g.rotate(Math.PI / 2 + (i ? 0 : 0.44))
    path('#fffcdf', 'M0 0 L5 -114 L27 -107 L12 -25Z')
    line(0, 0, 5, -114, '#975545', 5)
  }
  circle(0, 0, 13, '#684032')
  g.restore()
  for (let i = 0; i < 2; i++) line(0, 679 + i * 44, 1600, 636 + i * 44, '#ba8153', 19)
  for (let x = 20; x < 1700; x += 148) {
    line(x, 625 - x * 0.026, x + 5, 770 - x * 0.026, '#996345', 27)
    line(x - 5, 625 - x * 0.026, x, 770 - x * 0.026, '#e3aa6d', 16)
  }
  path('#86c84d', 'M0 766 Q391 674 858 738 Q1250 794 1600 664 V900 H0Z')
  path('#65b649', 'M0 817 Q517 742 952 809 Q1171 848 1600 723 V900 H0Z')
  path('#4b9e4d', 'M0 858 Q548 783 1034 873 Q1138 893 1600 781 V900 H0Z')
  for (let i = 0; i < 1400; i++) {
    const x = rand() * 1600,
      y = 780 + rand() * 145 - Math.sin(x / 280) * 30,
      r = rand()
    if (x > 840 && x < 1400) continue
    line(x, y, x + r * 13 - 5, y - 3 - r * 12, rand() > 0.45 ? '#c3df596b' : '#2e84415c', 2 + r * 2)
    if (r > 0.972) {
      for (let j = 0; j < 5; j++)
        circle(x + Math.sin(j * 1.257) * 6, y + Math.cos(j * 1.257) * 6, 4.6, i % 3 ? '#fffce6' : '#ffcf53')
      circle(x, y, 4, '#f39d32')
    }
  }
  // Suspended pennants
  for (const flip of [false, true]) {
    g.save()
    if (flip) {
      g.translate(1600, -16)
      g.scale(-1, 1)
    }
    for (let i = 0; i < 10; i++) {
      const x = i * 64,
        y = 26 + 56 * Math.sin(x / 153) - x * 0.12,
        Y = 26 + 56 * Math.sin((x + 64) / 153) - (x + 64) * 0.12
      line(x, y, x + 64, Y, '#6e5850', 3)
      g.save()
      g.translate(x + 6, y)
      g.rotate(Math.atan2(Y - y, 64))
      path(['#ffca3d', '#ed685a', '#1e9995', '#fff3bc'][i % 4], 'M0 0 H51 L25 57Z')
      path('#ffffff46', 'M0 0 H51 L48 7 H3Z')
      g.restore()
    }
    g.restore()
  }
}
