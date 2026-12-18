import { area, distance, nearest, sight } from './maps.js'

export const night = (s) => s.map === 9 && s.cycle % 80000 >= 60000
export const storm = (s) => s.map === 8 && s.cycle % 50000 >= 38000
export const dark = (s) => ['黑暗', '关灯', '室内断电'].includes(s.event?.name)

export function vision(s, p) {
  if (p.dead || p.scope > s.t || p.scoped || p.anchor) return 1500
  if (p.team === '鹅' && p.role !== 'saint' && p.corrupt >= 3) return 48
  if (
    (s.map === 7 && nearest(s, p).i === 13) ||
    storm(s) ||
    (dark(s) && p.team !== '鸭' && (s.map !== 10 || ![0, 9, 10, 11].includes(nearest(s, p).i)))
  )
    return 83
  if (p.role === 'hawk') return 218 + Math.round(1.6 * p.charge)
  return p.team === '鸭' ? 268 : 218
}
export const bodyPos = (p) => p.anchor || p
export const anonymous = (s, p, q) =>
  p !== q &&
  (((night(s) || s.event?.name === '恶魔变身') && p.team !== '鸭') ||
    s.event?.name === '浓雾' ||
    (s.event?.name === '纵火' && s.map === 4) ||
    (s.map === 7 && nearest(s, q).i === 13))
export function visible(s, p, q) {
  if (p === q) return true
  if (p.stomach || p.ride || q.ride) return false
  if (q.stomach || (!p.dead && (q.dead || q.hidden || q.invisible > s.t || p.invisible > s.t))) return false
  const d = distance(p, bodyPos(q))
  if (d > vision(s, p) || (p.role === 'birdwatcher' && p.scoped && d < 90)) return false
  return p.dead || p.scoped || p.scope > s.t || p.anchor || sight(area(s, p.z), p, bodyPos(q))
}
