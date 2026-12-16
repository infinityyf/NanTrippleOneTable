import { walkable } from './maps.js'

export const walkingSpeed = 225 // world units per second for every role, surface and control method
export function walk(m, a, dx, dy) {
  const { x, y } = a
  if (walkable(m, { x: x + dx, y: y + dy })) {
    a.x += dx
    a.y += dy
  } else {
    if (dx && walkable(m, { x: x + dx, y })) a.x += dx
    if (dy && walkable(m, { x: a.x, y: y + dy })) a.y += dy
  }
  return x !== a.x || y !== a.y
}

export function direction(x, y) {
  const length = Math.hypot(x, y)
  return length < 1e-6 ? null : { x: x / length, y: y / length }
}
