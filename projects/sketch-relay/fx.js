// Lightweight 60fps pastel storybook particle, confetti, floating text & splash overlay.
// Automatically pauses requestAnimationFrame when idle (0% idle CPU) and respects reduced-motion.

const PASTEL_COLORS = ['#FF7B89', '#FFD166', '#56C596', '#7EA8FF', '#C7A4FF', '#FF9F68', '#F9A8D4', '#67E8F9']

export function createFX(canvas) {
  const ctx = canvas.getContext('2d')
  const particles = []
  let rafId = 0
  let lastTs = 0
  let width = 0
  let height = 0

  const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    width = window.innerWidth
    height = window.innerHeight
    canvas.width = Math.max(1, Math.round(width * dpr))
    canvas.height = Math.max(1, Math.round(height * dpr))
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  resize()
  window.addEventListener('resize', resize)

  function ensureRunning() {
    if (rafId || !particles.length) return
    lastTs = performance.now()
    rafId = requestAnimationFrame(step)
  }

  function drawStar(c, r) {
    c.beginPath()
    for (let i = 0; i < 5; i++) {
      const a = (i * 2 * Math.PI) / 5 - Math.PI / 2
      const b = a + Math.PI / 5
      if (i === 0) c.moveTo(Math.cos(a) * r, Math.sin(a) * r)
      else c.lineTo(Math.cos(a) * r, Math.sin(a) * r)
      c.lineTo(Math.cos(b) * r * 0.48, Math.sin(b) * r * 0.48)
    }
    c.closePath()
    c.fill()
  }

  function step(ts) {
    const dt = Math.min(0.05, Math.max(0.008, (ts - lastTs) / 1000))
    lastTs = ts
    ctx.clearRect(0, 0, width, height)

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]
      p.age += dt
      if (p.age >= p.life) {
        particles.splice(i, 1)
        continue
      }
      const t = p.age / p.life
      const alpha = t < 0.15 ? t / 0.15 : Math.max(0, 1 - (t - 0.15) / 0.85)

      if (p.kind === 'confetti') {
        p.vy += p.gravity * dt
        p.vx *= 0.985
        p.x += p.vx * dt + Math.sin(p.age * p.wobble + p.phase) * 28 * dt
        p.y += p.vy * dt
        p.rot += p.vrot * dt
        ctx.save()
        ctx.globalAlpha = alpha
        ctx.translate(p.x, p.y)
        ctx.rotate(p.rot)
        ctx.fillStyle = p.color
        if (p.shape === 'star') {
          drawStar(ctx, p.size * 0.72)
        } else if (p.shape === 'dot') {
          ctx.beginPath()
          ctx.arc(0, 0, p.size * 0.45, 0, Math.PI * 2)
          ctx.fill()
        } else {
          ctx.fillRect(-p.size * 0.6, -p.size * 0.35, p.size * 1.2, p.size * 0.7)
        }
        ctx.restore()
      } else if (p.kind === 'splash') {
        p.vx *= 0.92
        p.vy *= 0.92
        p.x += p.vx * dt
        p.y += p.vy * dt
        ctx.save()
        ctx.globalAlpha = alpha * 0.85
        ctx.fillStyle = p.color
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.size * (1 - t * 0.45), 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      } else if (p.kind === 'ring') {
        ctx.save()
        ctx.globalAlpha = (1 - t) * 0.6
        ctx.strokeStyle = p.color
        ctx.lineWidth = Math.max(1.5, 4 * (1 - t))
        ctx.beginPath()
        ctx.arc(p.x, p.y, 10 + t * p.maxR, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      } else if (p.kind === 'emoji') {
        p.y += p.vy * dt
        p.x += Math.sin(p.age * 5 + p.phase) * 24 * dt
        const scale = t < 0.2 ? 0.6 + (t / 0.2) * 0.55 : 1.15 - (t - 0.2) * 0.25
        ctx.save()
        ctx.globalAlpha = alpha
        ctx.translate(p.x, p.y)
        ctx.scale(scale, scale)
        ctx.font = `${p.size}px system-ui, sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(p.emoji, 0, 0)
        ctx.restore()
      } else if (p.kind === 'text') {
        p.y += p.vy * dt
        p.vy *= 0.94
        const scale = t < 0.18 ? 0.7 + (t / 0.18) * 0.4 : 1.1 - (t - 0.18) * 0.15
        ctx.save()
        ctx.globalAlpha = alpha
        ctx.translate(p.x, p.y)
        ctx.scale(scale, scale)
        ctx.font = `900 ${p.size}px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.lineWidth = 5
        ctx.strokeStyle = '#FFFDF9'
        ctx.strokeText(p.text, 0, 0)
        ctx.fillStyle = p.color
        ctx.fillText(p.text, 0, 0)
        ctx.restore()
      }
    }

    if (particles.length) {
      rafId = requestAnimationFrame(step)
    } else {
      rafId = 0
      ctx.clearRect(0, 0, width, height)
    }
  }

  function pushCap(item) {
    if (particles.length >= 240) particles.shift()
    particles.push(item)
    ensureRunning()
  }

  return {
    burstConfetti({ x = width * 0.5, y = height * 0.35, count = 36, spread = 280 } = {}) {
      if (reducedMotion()) return
      const shapes = ['rect', 'star', 'dot']
      for (let i = 0; i < count; i++) {
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.4
        const speed = 110 + Math.random() * spread
        pushCap({
          kind: 'confetti',
          x: x + (Math.random() - 0.5) * 32,
          y: y + (Math.random() - 0.5) * 18,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 60,
          gravity: 460 + Math.random() * 140,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 9,
          wobble: 4 + Math.random() * 4,
          phase: Math.random() * Math.PI * 2,
          size: 7 + Math.random() * 6,
          color: PASTEL_COLORS[i % PASTEL_COLORS.length],
          shape: shapes[i % shapes.length],
          age: 0,
          life: 1.3 + Math.random() * 0.9,
        })
      }
    },
    celebrateShower() {
      if (reducedMotion()) return
      this.burstConfetti({ x: width * 0.25, y: height * 0.24, count: 32, spread: 240 })
      this.burstConfetti({ x: width * 0.75, y: height * 0.24, count: 32, spread: 240 })
    },
    floatText({ x = width * 0.5, y = height * 0.4, text = '+100', color = '#FF5E78', size = 24 } = {}) {
      if (reducedMotion()) return
      pushCap({
        kind: 'text',
        x,
        y,
        vy: -78,
        text,
        color,
        size,
        age: 0,
        life: 1.35,
      })
    },
    floatEmoji({ x = width * 0.5, y = height * 0.5, emoji = '🎨', count = 3 } = {}) {
      if (reducedMotion()) return
      for (let i = 0; i < count; i++) {
        pushCap({
          kind: 'emoji',
          x: x + (Math.random() - 0.5) * 44,
          y: y + (Math.random() - 0.5) * 16,
          vy: -75 - Math.random() * 55,
          phase: Math.random() * Math.PI * 2,
          size: 24 + Math.round(Math.random() * 10),
          emoji,
          age: 0,
          life: 1.15 + Math.random() * 0.45,
        })
      }
    },
    paintSplash({ x, y, color = '#FF7B89' } = {}) {
      if (reducedMotion() || x == null || y == null) return
      pushCap({ kind: 'ring', x, y, color, maxR: 54, age: 0, life: 0.42 })
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + Math.random() * 0.35
        const sp = 70 + Math.random() * 110
        pushCap({
          kind: 'splash',
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          size: 4 + Math.random() * 5,
          color,
          age: 0,
          life: 0.45 + Math.random() * 0.2,
        })
      }
    },
    clearSparkle(rect) {
      if (reducedMotion() || !rect) return
      for (let i = 0; i < 20; i++) {
        pushCap({
          kind: 'confetti',
          x: rect.left + Math.random() * rect.width,
          y: rect.top + Math.random() * rect.height,
          vx: (Math.random() - 0.5) * 70,
          vy: -40 - Math.random() * 60,
          gravity: 160,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 8,
          wobble: 5,
          phase: Math.random() * 6,
          size: 7 + Math.random() * 5,
          color: PASTEL_COLORS[i % PASTEL_COLORS.length],
          shape: 'star',
          age: 0,
          life: 0.65 + Math.random() * 0.35,
        })
      }
    },
    destroy() {
      cancelAnimationFrame(rafId)
      window.removeEventListener('resize', resize)
    },
  }
}
