import { slide } from './navigation.js'

// Local feedback only. Authority, interaction candidates and visibility all
// use the latest server frame. Never continue predicting a missing stream.
export function lead(m, p, intent, now) {
  if (!intent || !p.steer || p.walking || now - intent.seen > 180) return p
  const length = Math.hypot(intent.x, intent.y)
  if (!length) return p
  const ahead = Math.max(0, Math.min(95, now - intent.since, 60 + now - intent.seen)) * 0.113
  return slide(m, p, (intent.x * ahead) / length, (intent.y * ahead) / length)
}
