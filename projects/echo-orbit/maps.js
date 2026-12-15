// The walkable area is a union of rounded rooms and oriented passageways.
function graph(rooms, edges) {
  const lanes = edges.map(([i, j]) => {
    const a = rooms[i],
      b = rooms[j],
      length = dist(a, b)
    return { x: a.x, y: a.y, ux: (b.x - a.x) / length, uy: (b.y - a.y) / length, length }
  })
  const cost = rooms.map((a, i) => rooms.map((b, j) => (i === j ? 0 : Infinity)))
  const next = cost.map((row) => row.map((_, i) => i))
  for (const [a, b] of edges) cost[a][b] = cost[b][a] = dist(rooms[a], rooms[b])
  for (const k of rooms.keys())
    for (const i of rooms.keys())
      for (const j of rooms.keys()) {
        if (cost[i][k] + cost[k][j] < cost[i][j]) {
          cost[i][j] = cost[i][k] + cost[k][j]
          next[i][j] = next[i][k]
        }
      }
  return {
    rooms,
    edges,
    lanes,

    cost,
    next,
  }
}
export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function deck(name, rule, hue, tint, names, coords, links, gates, critical, bridge, backup, device) {
  const rooms = names.split(' ').map((label, id) => {
    const [x, y, w = 314, h = 260, curve = 38] = coords[id]
    return {
      id,
      label,
      x: Math.round(x * 1.82),
      y: Math.round(y * 1.82),
      w: w * 2,
      h: h * 2,
      curve: curve * 2,
    }
  })
  const edges = links.split(' ').map((e) => e.split('-').map(Number))
  const base = { name, rule, hue, tint, gates, critical, backup, bridge, device }
  return { ...base, ...graph(rooms, edges), open: { ...base, ...graph(rooms, [...edges, bridge]) } }
}
export const maps = [
  deck(
    '星环船坞',
    '调阅门禁 · 可展开货运栈桥',
    '#53e2ff',
    '#29436a',
    '调度厅 货运栈 信标塔 镜阵室 动力井 观测台 燃料仓 回收站 接驳桥',
    [
      [0, 0, 460, 355, 112],
      [-786, -94, 370, 280, 62],
      [-355, -498, 275, 245, 110],
      [280, -517, 405, 228],
      [735, -222, 272, 365, 106],
      [658, 339, 340, 302, 139],
      [95, 527, 401, 235],
      [-495, 383, 292, 280, 70],
      [-297, 780, 300, 182],
    ],
    '1-2 2-3 3-4 4-5 5-6 6-7 7-1 6-8 7-8 0-2 0-4 0-6',
    [1, 5, 8],
    4,
    [0, 1],
    2,
    [5, '调阅门禁'],
  ),
  deck(
    '云巅天线',
    '中央扫描阵列 · 横跨峡谷的风桥',
    '#ffaf67',
    '#673f54',
    '天穹厅 风向标 星图室 光谱塔 天线台 气象站 云梯库 缆车站 落日台 航电舱',
    [
      [0, 0, 470, 338, 144],
      [-559, 4, 240, 282, 98],
      [-814, -428, 330, 254],
      [-242, -583, 254, 216, 105],
      [490, -451, 390, 235, 91],
      [1030, -275, 360, 323, 130],
      [752, 220, 241, 292],
      [313, 566, 315, 207, 88],
      [-1135, 215, 361, 293, 105],
      [-682, 586, 434, 201],
    ],
    '0-1 1-2 2-3 3-0 4-0 4-5 5-6 6-7 7-0 1-8 8-9 9-7',
    [9, 2, 6],
    3,
    [3, 4],
    6,
    [0, '阵列扫描'],
  ),
  deck(
    '极夜冻原',
    '风暴中点燃暖炉 · 放下冰桥',
    '#9daaff',
    '#343567',
    '极光营 冰泉 探针阵 冷凝井 冰脊 暖炉站 地质舱 钻探站 样本库 供暖塔',
    [
      [0, 0, 490, 370, 62],
      [-931, -452, 321, 282, 123],
      [-162, -488, 440, 240],
      [519, -660, 311, 220, 82],
      [982, -131, 322, 423, 154],
      [508, 88, 285, 254, 118],
      [686, 590, 404, 230],
      [-15, 525, 270, 321, 97],
      [-832, 532, 403, 294],
      [-577, -24, 253, 283, 122],
    ],
    '0-9 0-2 0-5 1-2 2-3 3-4 4-5 5-6 6-7 7-8 8-9 9-1 4-6',
    [3, 7, 9],
    5,
    [0, 7],
    8,
    [5, '点燃暖炉'],
  ),
  deck(
    '赤沙列车',
    '首尾穿梭机 · 升起车厢连廊',
    '#ff7960',
    '#6c3948',
    '换乘厅 车头 制动室 引力舱 瞭望台 沙漏舱 砂滤室 尾舱 采样室 冷却室 货梯',
    [
      [0, 0, 460, 330, 38],
      [-1160, -196, 358, 228, 95],
      [-571, -32, 392, 216],
      [-810, -492, 410, 182],
      [-155, -472, 460, 221, 90],
      [500, -371, 277, 235],
      [615, 102, 338, 236],
      [1157, 178, 308, 293, 87],
      [970, 634, 384, 180],
      [206, 521, 429, 201],
      [-460, 449, 290, 302],
    ],
    '0-2 2-1 2-3 3-4 4-5 5-6 6-0 6-7 7-8 8-9 9-10 10-2 9-0',
    [10, 4, 8],
    1,
    [4, 0],
    7,
    [1, '首尾穿梭'],
  ),
  deck(
    '潮汐花园',
    '净化孢子雾 · 唤醒藤蔓浮桥',
    '#59edb5',
    '#205062',
    '温室厅 孵化巢 叶脉桥 蓝藻池 菌丝林 雨水塔 育苗室 深根井 珊瑚池 露台 光合室',
    [
      [0, 0, 458, 359, 155],
      [-514, -175, 314, 290, 136],
      [-1006, -413, 328, 228, 105],
      [-189, -612, 290, 256, 124],
      [398, -373, 318, 302, 147],
      [975, -130, 302, 336, 150],
      [507, 337, 403, 269, 116],
      [-35, 581, 323, 267, 110],
      [-775, 323, 375, 348, 158],
      [-1170, 99, 240, 218, 94],
      [1000, -595, 345, 260, 93],
    ],
    '0-1 0-4 0-7 1-2 2-3 3-4 4-5 4-10 5-10 5-6 6-7 7-8 8-9 8-1 9-2',
    [9, 10, 7],
    6,
    [0, 6],
    1,
    [5, '驱散孢子'],
  ),
]
export const reach = { center: 105, report: 118, pulse: 98, hatch: 84 }
export const floor = (v) => (v.bridge ? maps[v.map].open : maps[v.map])
export const contains = (r, p, inset = 0) => {
  const dx = Math.abs(p.x - r.x) - (r.w / 2 - r.curve),
    dy = Math.abs(p.y - r.y) - (r.h / 2 - r.curve)
  return Math.max(dx, 0) ** 2 + Math.max(dy, 0) ** 2 <= (r.curve - inset) ** 2
}
const surface = (m, p) =>
  m.rooms.some((r) => contains(r, p, 15)) ||
  m.lanes.some((l) => {
    const x = p.x - l.x,
      y = p.y - l.y,
      q = x * l.ux + y * l.uy
    return q >= 0 && q <= l.length && Math.abs(x * l.uy - y * l.ux) <= 62
  })
export const walkable = (m, p) => {
  if (!surface(m, p)) return false
  return !m.blocks.some((o) => Math.abs(p.x - o.x) < o.r && (p.x - o.x) ** 2 + (p.y - o.y) ** 2 < o.r ** 2)
}
export const roomOf = (m, p) => m.rooms.find((r) => contains(r, p))?.id ?? -1
export function clear(m, a, b) {
  const n = Math.ceil(dist(a, b) / 10)
  for (let i = 1; i < n; i++)
    if (!walkable(m, { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n })) return false
  return true
}
export function botPath(m, p, to) {
  if (to >= 100) {
    const room = to % 100
    if (clear(m, p, pointOf(m, to))) return [to]
    const path = botPath(m, p, room)
    return path.length ? [...path, to] : []
  }
  if (clear(m, p, m.rooms[to])) return [to]
  let start = -1,
    best = Infinity
  for (const a of m.rooms) {
    const score = dist(a, p) + m.cost[a.id][to]
    if (score < best && clear(m, p, a)) {
      best = score
      start = a.id
    }
  }
  if (start < 0) {
    // A bot may be behind a stack of cargo. Route via the room's clear inner ring.
    const room = roomOf(m, p)
    if (room < 0) return []
    const via = detour(m, p, m.rooms[room])
    if (!via.length) return []
    return room === to ? via : [...via, ...botPath(m, m.rooms[room], to)]
  }
  const path = [start]
  while (path.at(-1) !== to) path.push(m.next[path.at(-1)][to])
  return path
}
export function weather(map, elapsed) {
  if (map === 2 && elapsed % 30000 >= 21800) return -2
  if (map === 4) return 1 + (Math.floor(elapsed / 12500) % 10)
  return -1
}
export const colors = [
  '#ffcb46',
  '#67deff',
  '#fc7769',
  '#b789ff',
  '#76e7ad',
  '#ff90c0',
  '#89a6ff',
  '#ff974c',
  '#bef570',
  '#39d7cc',
  '#eeeefc',
  '#db73fc',
]
export const roles = { tech: '跃迁师', pilot: '巡航员', scan: '观测员', rift: '潜伏者' }
export const roleNotes = {
  tech: '可从三座跃迁井穿行。与队友完成任务，表决移除潜伏者。',
  pilot: '前往标记舱室完成检修。留意同伴行踪，发现尸体及时报告。',
  scan: '可远程扫描各舱人数。比对证词，完成全队任务。',
  rift: '制造故障、穿行跃迁井。隐蔽地使对手失联，拖到人数持平。',
}

export const roleTeam = (r) => (r === 'rift' ? '潜伏者' : '巡航组')
export { jobCode } from './missions.js'

// Only the bot controller uses waypoints. Human input is a direction vector.
export function pointOf(m, node) {
  if (typeof node === 'object') return node
  return node >= 200 ? m.rooms[node - 200].hatch : node >= 100 ? m.rooms[node - 100].stand : m.rooms[node]
}
function detour(m, p, r) {
  const nodes = [p]
  for (const b of r.blocks)
    for (let i = 0; i < 12; i++) {
      const t = (i * Math.PI) / 6,
        q = { x: b.x + (b.r + 12) * Math.cos(t), y: b.y + (b.r + 12) * Math.sin(t) }
      if (contains(r, q, 17) && walkable(m, q)) nodes.push(q)
    }
  nodes.sort((a, b) => dist(p, a) + dist(a, r) - dist(p, b) - dist(b, r))
  const parent = new Map([[p, null]])
  const queue = [p]
  for (const q of queue) {
    if (clear(m, q, r)) {
      const points = [r.id]
      for (let u = q; u !== p; u = parent.get(u)) points.unshift(u)
      return points
    }
    for (const n of nodes)
      if (!parent.has(n) && clear(m, q, n)) {
        parent.set(n, q)
        queue.push(n)
      }
  }
  return []
}
const connections = [
  [
    [1, 5],
    [3, 7],
  ],
  [
    [2, 6],
    [5, 9],
  ],
  [
    [1, 6],
    [3, 8],
  ],
  [
    [1, 8],
    [3, 7],
  ],
  [
    [2, 6],
    [10, 9],
  ],
]
for (const [theme, m] of maps.entries()) {
  const blocks = []
  const distanceToLine = (p, a, b) => {
    const dx = b.x - a.x,
      dy = b.y - a.y
    const f = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)))
    return Math.hypot(a.x + dx * f - p.x, a.y + dy * f - p.y)
  }
  for (const r of m.rooms) {
    r.theme = theme
    const phi = r.id * 2.38 + 1.3 + theme * 0.8
    const at = (angle, radius) => ({
      x: Math.round(r.x + Math.cos(angle) * radius),
      y: Math.round(r.y + Math.sin(angle) * radius),
    })
    r.console = r.id ? at(phi, Math.min(178, Math.min(r.w, r.h) * 0.33)) : { x: r.x, y: r.y }
    const link = connections[theme].find((pair) => pair.includes(r.id))
    if (link) r.hatch = { ...at(phi + Math.PI, Math.min(r.w, r.h) * 0.343), to: link.find((n) => n !== r.id) }
    r.blocks = []
    // Keep a clear path between every door, the centre, the terminal and the hatch.
    for (let i = 0; i < 24 && r.blocks.length < (r.id ? 4 : 7); i++) {
      const t = phi + (((i * 7) % 24) * Math.PI) / 12
      const pos = {
        x: Math.round(r.x + (r.w / 2 - 84) * Math.cos(t)),
        y: Math.round(r.y + (r.h / 2 - 82) * Math.sin(t)),
      }
      const rad = 45 + ((r.id + i) % 3) * 5
      if (!contains(r, pos, rad + 29) || dist(pos, r) < (r.id ? 118 : 248) || dist(pos, r.console) < rad + 88)
        continue
      if (r.hatch && distanceToLine(pos, r, r.hatch) < rad + 60) continue
      if (distanceToLine(pos, r, r.console) < rad + 31) continue
      if (m.open.edges.some(([a, b]) => distanceToLine(pos, m.rooms[a], m.rooms[b]) < rad + 66)) continue
      if (blocks.some((b) => dist(b, pos) < b.r + rad + 42)) continue
      const block = { ...pos, r: rad, kind: (r.id + theme + r.blocks.length * 3) % 8 }
      blocks.push(block)
      r.blocks.push(block)
    }
  }
  m.blocks = blocks
  m.open.blocks = blocks
  for (const r of m.rooms) {
    // Park beside the terminal, keeping controls in view and the centre pad clear.
    const tx = r.console.x,
      ty = r.console.y
    r.stand =
      [1, -1]
        .flatMap((d) => [
          [d * 80, 15],
          [d * 77, -12],
          [d * 66, 45],
          [d * 66, -45],
          [d * 50, -60],
        ])
        .map(([dx, dy]) => ({ x: tx + dx, y: ty + dy }))
        .filter((p) => contains(r, p, 32) && walkable(m, p) && clear(m, r, p) && clear(m, r.console, p))
        .sort(
          (p, q) =>
            Number(dist(q, r) > 112) - Number(dist(p, r) > 112) ||
            Math.abs(p.x - tx) * -1 + Math.abs(q.x - tx) ||
            dist(p, r) - dist(q, r),
        )[0] ?? r.console
  }
}
