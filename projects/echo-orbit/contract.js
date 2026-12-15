import { z } from 'zod'
const seat = z.int().min(1).max(12),
  n = z.number(),
  i = z.int(),
  b = z.boolean(),
  s = z.string()
const at = { x: n, y: n },
  room = i.min(0).max(10),
  map = i.min(0).max(4)
const job = z.strictObject({
  id: room,
  kind: i.min(0).max(9),
  code: i,
  group: z.enum(['common', 'short', 'long', 'visual']),
  next: i,
  step: i,
  until: n,
  done: b,
})
const tag = (k, fields = {}) => z.strictObject({ type: z.literal(k), ...fields })
export const action = z.discriminatedUnion('type', [
  tag('launch', { map, visual: b.optional() }),
  tag('move', { x: n.min(-1).max(1), y: n.min(-1).max(1) }),
  tag('task', { id: room, answer: z.array(i.min(0).max(7)).max(5) }),
  tag('report'),
  tag('call'),
  tag('disable', { target: seat }),
  tag('jam'),
  tag('repair'),
  tag('tunnel'),
  tag('device'),
  tag('scan'),
  tag('say', { text: s.min(1).max(96) }),
  tag('vote', { target: i.min(0).max(12) }),
])
const role = z.enum(['pilot', 'scan', 'rift'])
const actor = z.strictObject({ ...at, id: seat, walking: b, face: i, ghost: b, fx: s })
export const view = z.strictObject({
  phase: z.enum(['pick', 'intro', 'run', 'meeting', 'result', 'end']),
  map,
  elapsed: n,
  remaining: n,
  left: n,
  leader: seat,
  round: i,
  teamJobs: i,
  total: i,
  jam: n,
  jamCD: n,
  repairs: z.array(room),
  clearAir: n,
  deviceCD: n,
  visual: b,
  visible: z.array(actor),
  lost: z.array(z.strictObject({ ...at, id: seat })),
  me: z
    .strictObject({
      role,
      allies: z.array(seat),
      jobs: z.array(job),
      ghost: b,
      call: b,
      callCD: n,
      cd: n,
      transit: n,
      hatchCD: n,
      exit: i,
      scan: n,
      records: z.array(z.strictObject({ id: seat, room, at: n })),
      recordTime: n,
      counts: z.array(i),
      voted: i,
      vision: n,
      clue: i,
      ready: n,
    })
    .nullable(),
  meeting: z
    .strictObject({
      caller: seat,
      found: i,
      room: i,
      dead: z.array(seat),
      discussion: n,
      chat: z.array(z.strictObject({ id: seat, text: s })),
      tally: z.array(i),
      removed: i,
    })
    .nullable(),
  winner: s,
  why: s,
  reveal: z.array(z.strictObject({ id: seat, role, dead: b })),
})
