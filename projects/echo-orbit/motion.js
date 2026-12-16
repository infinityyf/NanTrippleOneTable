import { dist, walkable } from './maps.js'
import { direction, walk, walkingSpeed } from './movement.js'

// Only the display reads these positions. Abilities and the HUD use the latest projection.
function advance(map, p, dir, ms) {
  if (!dir) return
  while (ms > 0) {
    const step = (walkingSpeed * Math.min(ms, 50)) / 1000
    if (!walk(map, p, dir.x * step, dir.y * step)) break
    ms -= 50
  }
}

function between(map, a, b, k) {
  const x = a.x + (b.x - a.x) * k
  const y = a.y + (b.y - a.y) * k
  return walkable(map, { x, y }) ? { x, y } : { x: b.x, y: b.y }
}

export function motion() {
  let tracks = new Map(), history = [], local, previous, received, elapsed
  let delay = 75, displayTime
  function reset() {
    tracks.clear()
    history = []
    local = previous = received = elapsed = displayTime = undefined
    delay = 75
  }
  function input(x, y, now) {
    const dir = direction(x, y)
    const last = history.at(-1)?.dir
    if (last?.x === dir?.x && last?.y === dir?.y) return
    history.push({ dir, at: now })
    while (history.length > 2 && history[1].at < now - 300) history.shift()
  }
  function latency(ms) {
    // One input round trip includes host scheduling. Outliers must not cause long coasting.
    delay += (Math.max(20, Math.min(ms, 170)) - delay) * 0.25
  }
  function snapshot(visible, tick, now) {
    if (tick < elapsed || tick - elapsed > 400 || now - received > 500) reset()
    const next = new Map()
    for (const p of visible) {
      let samples = tracks.get(p.id)
      const last = samples?.at(-1)
      if (!last || dist(last.p, p) > 95 || last.p.ghost !== p.ghost) samples = []
      else if (last.tick === tick) samples.pop()
      samples.push({ tick, p })
      if (samples.length > 6) samples.shift()
      next.set(p.id, samples)
    }
    tracks = next // immediately forget hidden seats, even if they reappear before the next paint
    if (elapsed !== tick) received = now
    elapsed = tick
  }
  function replay(map, p, from, to) {
    let dir
    for (const cmd of history) {
      if (cmd.at > to) break
      if (cmd.at > from) {
        advance(map, p, dir, cmd.at - from)
        from = cmd.at
      }
      dir = cmd.dir
    }
    advance(map, p, dir, to - from)
    return dir
  }
  function predict(map, p, now, dt) {
    // Replay only our own recent direction changes. Limit the total lead and expire on stalls.
    const age = Math.max(0, now - received)
    const lead = Math.max(0, Math.min(240, age + delay, 440 - age))
    const target = { x: p.x, y: p.y }
    const dir = replay(map, target, now - lead, now)
    if (!local || dt > 150 || dist(local, p) > 95) local = target
    else {
      if (age < 200) replay(map, local, now - dt, now)
      const factor = 1 - Math.exp(-dt / (dir ? 105 : 52))
      local = dist(local, target) < 0.12 ? target : between(map, local, target, factor)
    }
    const moving = dir && lead > 0 && (p.walking || dist(p, target) > 0.1)
    return { ...p, ...local, walking: !!moving, face: moving && dir.x ? Math.sign(dir.x) : p.face }
  }
  function remote(map, p) {
    const samples = tracks.get(p.id)
    if (!samples?.length) return p
    let a = samples[0]
    for (let i = 1; i < samples.length; i++) {
      const b = samples[i]
      if (displayTime <= b.tick) {
        const k = Math.max(0, (displayTime - a.tick) / (b.tick - a.tick))
        return { ...p, ...between(map, a.p, b.p, k) }
      }
      a = b
    }
    return p
  }
  function render(map, visible, seat, now) {
    const dt = Math.max(0, now - (previous ?? now))
    previous = now
    // Use the server's timeline, not the uneven intervals between message deliveries.
    const wanted = elapsed - 95 + Math.min(95, Math.max(0, now - received))
    if (displayTime == null || dt > 150) displayTime = wanted
    else displayTime = Math.min(elapsed, displayTime + Math.max(0, Math.min(dt * 1.25, wanted - displayTime)))
    return visible.map(p => p.id === seat ? predict(map, p, now, dt) : remote(map, p))
  }
  return { reset, input, latency, snapshot, render }
}
