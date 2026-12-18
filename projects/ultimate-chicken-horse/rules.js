import { z } from 'zod'
import { randomInt } from 'node:crypto'
import { ensure } from './runtime.js'
import { setup, start, advance } from './match.js'
import { pack } from './wire.js'
const int = (min, max) => z.int().min(min).max(max)
const map = int(0, 5),
  skin = int(0, 29),
  mode = int(0, 5),
  slot = int(0, 49)
const step = { epoch: int(1, 9999) }
const commands = [
  { type: z.literal('style'), skin, hand: int(1, 10), vote: int(-1, 5) },
  {
    type: z.literal('start'),
    map,
    mode,
    target: int(3, 20),
    rounds: int(1, 12),
    seconds: int(15, 300),
    gravity: z.union([z.literal(0.7), z.literal(1), z.literal(1.3)]),
    jumps: int(0, 2),
  },
  { type: z.literal('pick'), slot, ...step },
  { type: z.literal('swap'), slot, ...step },
  { type: z.literal('place'), x: int(0, 35), y: int(1, 19), r: int(0, 3), ...step },
  { type: z.literal('skip'), ...step },
  { type: z.literal('next'), ...step },
  { type: z.literal('keys'), mask: int(0, 127), seq: int(1, 1e7), ...step },
]
const action = z.discriminatedUnion(
  'type',
  commands.map((c) => z.strictObject(c)),
)
const n = z.number(),
  line = z.string().max(80),
  vec = z.array(n).max(32)
const view = z.strictObject({
  phase: z.enum(['lobby', 'draft', 'build', 'count', 'run', 'score', 'end']),
  epoch: n,
  tick: n,
  meta: z.array(n).length(14),
  after: line,
  label: line,
  winners: vec,
  box: z.array(slot).max(50),
  blast: vec,
  blocks: z.string().max(320),
  fx: z.array(vec).max(128),
  damage: z.array(vec).max(128),
  bees: z.array(vec).max(64),
  shots: z.array(vec).max(512),
  players: z.array(z.array(n).min(9).max(35)).min(1).max(4),
  reasons: z.array(line).max(4),
  earnings: z.array(z.array(z.tuple([line, n])).max(10)).max(4),
})
export function frame({ state: s, seats, now, inputs }) {
  const valid = []
  for (const msg of inputs) {
    const parsed = action.safeParse(msg.action)
    if (parsed.success) valid.push({ ...msg, action: parsed.data })
  }
  advance(s, now, valid)
  const v = pack(s)
  const out =
    s.phase === 'end'
      ? { scores: s.players.map((p) => (s.sudden ? (s.winners.includes(p.seat) ? 1 : 0) : p.score)) }
      : {}
  return { state: s, views: [v, ...seats.map(() => v)], out }
}
export default {
  min: 1,
  max: 4,
  action,
  view,
  bot: () => null,
  setup: ({ seats, bots }) => setup(seats, bots ?? [], randomInt(0x100000000)),
  project: pack,
  reduce(s, { seat, hostSeat, action: a }) {
    const p = s.players.find((x) => x.seat === seat)
    ensure(p && !p.bot && s.phase === 'lobby', 'INVALID', '当前不能操作')
    if (a.type === 'style') {
      p.skin = a.skin
      p.hand = a.hand * 10
      p.vote = a.vote
      return {}
    }
    ensure(a.type === 'start' && hostSeat === seat, 'HOST_ONLY', '请由在座房主开局')
    start(s, a)
    return { running: true }
  },
}
