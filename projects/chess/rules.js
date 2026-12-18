import { z } from 'zod'
import { create, apply } from './match.js'
import { choose } from './bot.js'

const cell = z.int().min(0).max(63)
const step = { from: cell, to: cell, promote: z.enum(['q', 'b', 'n', 'r']).optional() }
const piece = z.string().length(1)
export default {
  min: 2,
  max: 2,
  action: z.union([
    z.strictObject({ type: z.literal('move'), ...step }),
    z.strictObject({ type: z.literal('offer'), kind: z.literal('undo') }),
    z.strictObject({ type: z.literal('answer'), accept: z.boolean() }),
    z.strictObject({ type: z.literal('cancel') }),
    z.strictObject({ type: z.literal('resign') }),
    z.strictObject({ type: z.literal('say'), text: z.string().min(1).max(120) }),
  ]),
  view: z.strictObject({
    seats: z.array(z.int()).length(2),
    board: z.array(piece).length(64),
    turn: z.int().min(0).max(1),
    offer: z
      .strictObject({ kind: z.literal('undo'), seat: z.int().positive(), count: z.int().min(1).max(2) })
      .nullable()
      .default(null),
    quiet: z.int(),
    castle: z.string(),
    ep: z.int(),
    messages: z.array(z.strictObject({ seat: z.int(), text: z.string().max(120) })).max(40),
    check: z.boolean(),
    history: z.array(z.strictObject({ ...step, text: z.string(), taken: piece, check: z.boolean() })),
    result: z.strictObject({ winner: z.int(), why: z.string() }).nullable(),
  }),
  setup: ({ seats }) => create(seats),
  project: ({ keys, ...view }) => view,
  reduce: (state, { seat, action }) => apply(state, seat, action),
  bot(v, seat) {
    if (v.result || !v.seats.includes(seat)) return null
    if (v.offer) return v.offer.seat === seat ? null : { type: 'answer', accept: true }
    return v.seats[v.turn] === seat ? choose(v, 3) : null
  },
}
