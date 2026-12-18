import { stepClear } from './navigation.js'

// Local feedback only. Authority, interaction candidates and visibility all
// use the latest server frame. Never continue predicting a missing stream.
export function lead(m, p, intent, now) {
  if (!intent || !p.steer || p.walking || now - intent.seen > 180) return p
  const length = Math.hypot(intent.x, intent.y)
  if (!length) return p
  let ahead = Math.max(0, Math.min(95, now - intent.since, 60 + now - intent.seen)) * 0.113
  while (ahead > 0.25) {
    const q = { x: p.x + (intent.x * ahead) / length, y: p.y + (intent.y * ahead) / length, z: p.z }
    if (stepClear(m, p, q)) return q
    ahead *= 0.5
  }
  return p
}
