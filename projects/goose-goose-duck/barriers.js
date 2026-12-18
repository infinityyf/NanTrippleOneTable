import { hazardRegion } from './navigation.js'

// Endpoints in the same 600 × 450 reference space as furnishings. Only door
// openings close. A street, a change of room label or a sewer is not a gate.
const gates = {
  4: [
    [330, 299, 359, 299],
    [330, 367, 360, 367],
    [276, 325, 276, 357],
    [412, 321, 412, 350],
  ],
  5: [
    [415, 132, 433, 126],
    [319, 99, 319, 112],
  ],
  6: [
    [454, 142, 454, 155],
    [431, 175, 454, 175],
    [392, 124, 413, 124],
    [426, 129, 447, 129],
  ],
  7: [
    [294, 201, 310, 201],
    [291, 270, 312, 270],
  ],
  8: [
    [107, 192, 129, 192],
    [138, 155, 113, 155],
    [107, 224, 129, 224],
    [116, 284, 146, 284],
    [253, 303, 267, 303],
    [250, 366, 271, 366],
    [434, 345, 451, 345],
    [340, 169, 375, 169],
    [240, 88, 240, 106],
    [240, 153, 240, 167],
    [472, 89, 472, 109],
  ],
  10: {
    1: [
      [185, 93, 185, 116],
      [131, 135, 157, 135],
    ],
    2: [
      [218, 109, 218, 132],
      [372, 105, 372, 135],
      [295, 171, 324, 171],
    ],
    3: [
      [435, 90, 435, 116],
      [486, 244, 514, 244],
    ],
    4: [
      [85, 172, 111, 172],
      [140, 232, 166, 232],
    ],
    5: [
      [295, 171, 324, 171],
      [321, 231, 347, 231],
    ],
    6: [[99, 306, 117, 306]],
    7: [
      [282, 306, 307, 306],
      [218, 338, 218, 356],
    ],
    8: [
      [486, 280, 514, 280],
      [374, 311, 428, 280],
    ],
  },
  12: [
    [125, 265, 147, 265],
    [182, 239, 182, 256],
  ],
}

export const mirrorAccess = (p) => p.team === '鸭' || ['mimic', 'pigeon'].includes(p.role)
const variants = new WeakMap()
export function terrain(m, state, player) {
  if (m.id === 13) return m
  const e = state.event ?? state.field?.alert
  const locked = e?.name === '锁门' || e?.name === '随机锁门'
  const door = !locked ? -1 : m.id === 10 ? (e.node ?? e.i) : 0
  const debris = state.blocked || state.field?.blocked
  const restricted = m.id === 8 && player && !mirrorAccess(player)
  if (!locked && !debris?.length && !restricted) return m
  const opened = m.id === 8 && locked ? e.opened || 0 : 0
  // The same geometry is queried for every pair of players on a frame.
  // Encode permissions, gate set and debris without allocating a string per ray.
  let key = (door + 1) | (restricted ? 16 : 0) | (opened << 5)
  if (debris?.length) for (const i of debris) key |= 1 << (16 + i)
  if (!variants.has(m)) variants.set(m, new Map())
  const cache = variants.get(m)
  if (cache.has(key)) return cache.get(key)
  const lines = locked ? (m.id === 10 ? gates[10][door] : gates[m.id]) : null
  const doorIds = (lines || []).map((_, i) => i).filter((i) => !(opened & (1 << i)))
  const doors = doorIds.map((i) => {
    const [a, b, c, d] = lines[i]
    return [
      [2 * a, 2 * b],
      [2 * c, 2 * d],
    ]
  })
  const solids = m.solids.slice()
  if (restricted) solids.push(...m.shapes.filter((v) => v.i === 16 || v.i === 17))
  for (const i of debris || []) {
    const vertices = hazardRegion(m, i)
    if (vertices) solids.push({ vertices, i: -1 })
  }
  const result = { ...m, doors, doorIds, walls: [...m.walls, ...doors], solids }
  // A level can have at most three independently destroyed bridges.
  if (cache.size >= 8) cache.delete(cache.keys().next().value)
  cache.set(key, result)
  return result
}
