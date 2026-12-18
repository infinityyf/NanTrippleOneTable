import { clamp } from './world.js'
import { scene } from './mechanisms.js'
import { JUMP, stepPlayer } from './physics.js'

const ms = 1000 / 60
const lerp = (a, b, f) => a + (b - a) * f
// Smooth clock drift without ever moving simulation time backwards on a late packet.
function slew(t, goal, dt) {
  if (t == null || Math.abs(goal - t) > 350) return goal
  const next = t + dt
  return next + clamp(((goal - next) * dt) / 320, -dt * 0.08, dt * 0.08)
}
const travel = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2
// Use part of the spare time on slow connections to absorb a late snapshot.
// Advance only the remaining portion of this frame inside the soft limit.
// Slew from the resulting clock on receipt to avoid an instant catch-up.
function localClock(previous, goal, dt, limit, reserve) {
  const next = slew(previous, goal, dt)
  const start = limit - reserve
  if (!reserve || previous == null || dt > 250 || next <= start || limit - previous < 0.1)
    return Math.min(limit, next)
  const from = Math.max(start, previous)
  return limit - (limit - from) * Math.exp(-(next - from) / reserve)
}
function advanceShots(shots, ticks) {
  if (!shots.length) return shots
  const seconds = ticks / 60
  return shots.map(([x, y, vx, vy, k, owner, id]) => [
    x + seconds * vx,
    y + seconds * vy,
    vx,
    vy,
    k,
    owner,
    id,
  ])
}

export class Playback {
  history = []
  pending = []
  latency = 24
  delays = []
  jitter = 0
  // Use receipts already sent for picks and placements, so the first key after
  // countdown need not wait for its own round trip to establish the replay window.
  observe(elapsed) {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > 700) return
    this.delays.push(clamp(elapsed - 25, 12, 245))
    if (this.delays.length > 9) this.delays.shift()
    const sorted = this.delays.slice().sort((a, b) => a - b)
    const estimate = (sorted[sorted.length >> 1] + sorted[(sorted.length - 1) >> 1]) / 2
    this.latency = this.delays.length <= 3 ? estimate : lerp(this.latency, estimate, 0.35)
  }
  mark(seq, mask, at = performance.now()) {
    if (this.local && this.local.keys !== mask) this.changed = true
    this.pending.push({ seq, mask, at })
    if (this.pending.length > 32) this.pending.shift()
  }
  reset(keepLatency = false) {
    this.history.length = this.pending.length = 0
    this.local = this.sim = this.drawn = this.renderState = null
    this.remoteClock = this.clock = this.frameAt = null
    this.jitter = 0
    this.offset = null
    this.changed = false
    if (!keepLatency) {
      this.delays.length = 0
      this.latency = 24
    }
  }
  receive(s, seat, at) {
    if (s.phase !== 'run') {
      if (this.history.length) this.reset(true)
      return
    }
    const h = this.history
    let previous = h.at(-1)
    if (previous && (s.epoch !== previous.s.epoch || at - previous.at > 350)) {
      this.reset()
      previous = null
    }
    const time = s.tick * ms
    if (previous && time < previous.time) return
    if (previous && time === previous.time) {
      previous.s = s
    } else {
      const offset = at - time
      if (previous) {
        const variation = Math.abs(offset - (previous.at - previous.time))
        this.jitter += 0.12 * (Math.min(90, variation) - this.jitter)
      }
      this.offset = this.offset == null ? offset : lerp(this.offset, offset, 0.09)
      h.push({ s, time, at })
      if (h.length > 10) h.shift()
    }
    this.seat = seat
    const me = s.players.find((p) => p.seat === seat)
    if (!me || me.finish || me.out) {
      this.local = this.drawn = this.sim = null
      this.pending.length = 0
      return
    }
    const ack = this.pending.find((m) => m.seq === me.seq)
    if (ack) {
      const cold = !this.delays.length
      this.observe(at - ack.at)
      if (cold && this.delays.length) this.clock = null
    }
    while (this.pending.length && (this.pending[0].seq <= me.seq || at - this.pending[0].at > 350))
      this.pending.shift()
    this.reconcile = true
    this.replayFrom(s, me)
  }
  replayFrom(s, me) {
    this.changed = false
    this.local = { ...me, coins: [] }
    this.sim = { ...s, elapsed: s.age, fx: { ...s.fx }, bees: [], previous: null }
    this.steps = this.edge = 0
  }
  predict(s, level, at, mask, dt, ahead) {
    if (this.changed)
      this.replayFrom(
        s,
        s.players.find((q) => q.seat === this.seat),
      )
    const p = this.local,
      sim = this.sim
    // A control change can arrive while the last fractional tick is cached.
    // Replay it on the next draw. Before the first ack, retain the unconfirmed
    // action's elapsed time even when a newer snapshot contains the old pose.
    const oldest = this.pending[0]
    if (oldest && !this.delays.length) ahead = Math.max(ahead, clamp(at - oldest.at, 0, 300))
    const frames = ahead / ms
    while (this.steps < Math.ceil(frames)) {
      this.steps++
      const stamp = at + this.steps * ms - ahead
      while (this.edge < this.pending.length && this.pending[this.edge].at <= stamp) {
        const next = this.pending[this.edge++].mask
        if (next & JUMP && !(p.keys & JUMP)) p.buffer = 7
        p.keys = next
      }
      if (!this.pending.length) p.keys = mask
      this.x = p.x
      this.y = p.y
      sim.elapsed++
      if (sim.slow > 0 && --sim.slow % 2) continue
      sim.previous = sim.world ?? scene(level, sim.time, sim.fx, sim.damage, s.shots)
      ++sim.time
      sim.world = scene(level, sim.time, sim.fx, sim.damage, advanceShots(s.shots, sim.time - s.time))
      stepPlayer(p, sim, true)
    }
    const fraction = this.steps - frames
    const snap = !this.steps || (p.x - this.x) ** 2 + (p.y - this.y) ** 2 > 2.56
    const x = snap ? p.x : lerp(p.x, this.x, fraction),
      y = snap ? p.y : lerp(p.y, this.y, fraction)
    const prev = this.drawn
    if (!prev || snap || dt > 80 || (prev.x - x) ** 2 + (prev.y - y) ** 2 > 2.56) {
      this.dx = this.dy = 0
    } else if (this.reconcile) {
      // Carry only the error at the time of correction. Smoothing the absolute
      // position each frame would add input lag and expose the 60 Hz step.
      const seconds = dt / (s.slow ? 2000 : 1000)
      this.dx = prev.x + prev.vx * seconds - x
      this.dy = prev.y + prev.vy * seconds - y
      if (Math.abs(this.dx) < 0.001) this.dx = 0
      if (Math.abs(this.dy) < 0.001) this.dy = 0
    }
    this.reconcile = false
    const decay = Math.exp(-dt / 48)
    this.dx *= decay
    this.dy *= decay
    return (this.drawn = {
      x: x + this.dx,
      y: y + this.dy,
      dir: p.dir,
      vy: p.vy,
      vx: p.vx,
      h: p.h,
      ground: p.ground,
      keys: mask,
    })
  }
  sample(s, level, mask, at) {
    const h = this.history
    if (s.phase !== 'run' || !h.length) {
      this.renderState = s
      return s.players
    }
    const dt = Math.max(0, at - (this.frameAt ?? at))
    this.frameAt = at
    const newest = h.at(-1)
    const server = at - this.offset
    const buffer = clamp(36 + this.jitter * 1.65, 36, 125)
    this.remoteClock = Math.min(newest.time + 65, slew(this.remoteClock, server - buffer, dt))
    // Include both the input transit time and a missed snapshot. Never
    // advance more than the host's 18-tick held-key timeout.
    const horizon = clamp(this.latency + 170, 220, 300)
    const reserve = clamp(this.latency - 140, 0, 36)
    this.clock = localClock(this.clock, server + this.latency, dt, newest.time + horizon, reserve)
    const ahead = Math.max(0, this.clock - newest.time)
    const ticks = ahead / ms
    const extra = ticks - Math.min(ticks, s.slow) * 0.5 + (s.slow % 2) * 0.5
    const bees = s.bees.length
      ? s.bees.map(([x, y, seat, owner]) => {
          const target = s.players.find((q) => q.seat === seat)
          if (!target) return [x, y, seat, owner]
          const u = target.x - x,
            v = target.y - 0.8 - y
          const f = Math.min(1, (extra * 0.12) / Math.max(0.001, Math.hypot(u, v)))
          return [x + u * f, y + v * f, seat, owner]
        })
      : s.bees
    this.renderState = { ...s, time: s.time + extra, shots: advanceShots(s.shots, extra), bees }
    let i = 1
    while (i < h.length - 1 && h[i].time < this.remoteClock) i++
    const a = h[i - 1],
      b = h[i] ?? a
    const u = clamp((this.remoteClock - a.time) / Math.max(1, b.time - a.time), 0, 1)
    const extraSeconds = Math.max(0, this.remoteClock - b.time) / (b.s.slow ? 2000 : 1000)
    return s.players.map((q, index) => {
      if (this.seat === q.seat && (q.finish || q.out)) return q
      if (this.local?.seat === q.seat) return { ...q, ...this.predict(s, level, at, mask, dt, ahead) }
      const from = a.s.players[index],
        to = b.s.players[index]
      if (travel(from, to) > 9 || from.out !== to.out || from.cannon !== to.cannon) return u < 1 ? from : to
      if (extraSeconds > 0 && !to.finish && !to.out && !to.cannon)
        return { ...to, x: to.x + extraSeconds * to.vx, y: to.y + extraSeconds * to.vy }
      return { ...(u < 0.5 ? from : to), x: lerp(from.x, to.x, u), y: lerp(from.y, to.y, u) }
    })
  }
}
