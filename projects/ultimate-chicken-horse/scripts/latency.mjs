// Replay wall-clock key edges through the real batched server, not an idealized trajectory.
import { Playback } from '../playback.js'
import { setup, advance } from '../match.js'
import { compile } from '../mechanisms.js'
import { pack, unpack } from '../wire.js'
const percentile = (a, q) =>
  +a
    .slice()
    .sort((a, b) => a - b)
    [Math.ceil(q * a.length) - 1]?.toFixed(1)
export function trial(hz, rtt, phase, mask, warm = false) {
  const s = setup([1], [], 1)
  Object.assign(s, { phase: 'run', now: 1000, limit: 3000, elapsed: 0 })
  const level = compile(s.map, [])
  const actor = new Playback()
  const lag = rtt / 2,
    start = 500 + phase,
    release = start + (mask === 4 ? 290 : 205)
  if (warm) actor.observe(rtt + 25)
  const steps = [
    [start, mask],
    [start + 135, mask],
    [release, 0],
  ]
  let j = 0,
    next = 0,
    held = 0,
    snap,
    first,
    confirm,
    remoteAt,
    peak = 0,
    retract = 0,
    distance = 0
  const spectator = new Playback(),
    queue = [],
    outbound = []
  const origin = mask === 4 ? 13 : 5
  const travel = (p) => (mask === 4 ? origin - p.y : p.x - origin)
  for (let frame = 0; frame < 2 * hz; frame++) {
    const at = (frame * 1000) / hz
    while (j < steps.length && steps[j][0] <= at) {
      const [time, key] = steps[j++]
      held = key
      actor.mark(j, key, time)
      outbound.push({
        seat: 1,
        action: { type: 'keys', seq: j, mask: key, epoch: s.epoch },
        received: 1000 + time + lag,
      })
    }
    while (next <= at) {
      const inputs = []
      while (outbound.length && outbound[0].received <= 1000 + next) inputs.push(outbound.shift())
      advance(s, 1000 + next, inputs)
      queue.push({ state: unpack(pack(s)), at: next + lag })
      next += 50
    }
    while (queue[0]?.at <= at) {
      const entry = queue.shift()
      snap = entry.state
      actor.receive(snap, 1, entry.at)
      spectator.receive(snap, null, entry.at)
      if (snap.players[0].seq > 0 && !confirm) confirm = entry.at - start
    }
    if (!snap) continue
    const value = travel(actor.sample(snap, level, held, at)[0])
    const other = travel(spectator.sample(snap, level, 0, at)[0])
    if (value > 0.002 && first == null) first = at - start
    if (other > 0.002 && remoteAt == null) remoteAt = at - start
    if (at >= start && at < start + Math.min(300, rtt + 60)) {
      peak = Math.max(peak, value)
      retract = Math.max(retract, peak - value)
    }
    if (at >= start && at < start + 150) distance = value
  }
  return { first, confirm, remoteAt, retract, distance }
}
export function compare(hz, rtt, mask, warm = false) {
  const rows = Array.from({ length: 50 }, (_, i) => trial(hz, rtt, i + 0.1, mask, warm))
  const p = (name, q = 0.95) =>
    percentile(
      rows.map((z) => z[name]),
      q,
    )
  return {
    hz,
    rtt,
    mask,
    warm,
    localP95: p('first'),
    confirmP95: p('confirm'),
    otherP95: p('remoteAt'),
    distanceAt150: p('distance', 0.5),
    largestReversal: Math.max(...rows.map((x) => x.retract)).toFixed(3),
  }
}
if (import.meta.main)
  console.table(
    [60, 144].flatMap((hz) =>
      [20, 100, 190, 240].flatMap((rtt) =>
        [2, 4].map((k) => compare(hz, rtt, k, process.argv.includes('--warm'))),
      ),
    ),
  )
