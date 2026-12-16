import { z } from 'zod'

export const MODES = ['classic', 'devil', 'chaos']
export const TABLE_CARDS = ['Q', 'K', 'A']
export const ALL_CARDS = ['Q', 'K', 'A', 'J', 'D', 'M', 'C']
export const EMOTES = ['lean', 'shake', 'nod', 'knock']
export const QUICK_LINES = [
  '这手全是真货，信不信由你。',
  '你手在抖，别装了。',
  '敢掀我的牌？掂量好弹巢。',
  '这把很稳，轮到你表演了。',
  '眼神躲什么？看着我说话。',
  '赌命的时候，别眨眼。',
]

export const CardSchema = z.enum(['Q', 'K', 'A', 'J', 'D', 'M', 'C'])
export const TableCardSchema = z.enum(['Q', 'K', 'A'])
export const ModeSchema = z.enum(['classic', 'devil', 'chaos'])
export const PhaseSchema = z.enum([
  'setup',
  'deal',
  'turn',
  'reveal',
  'roulette_aim',
  'roulette_result',
  'finished',
])

export const action = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('configure'),
    mode: ModeSchema,
    turnSec: z.union([z.literal(20), z.literal(25), z.literal(35)]).optional(),
  }),
  z.object({
    type: z.literal('avatar'),
    character: z.number().int().min(0).max(3),
  }),
  z.object({
    type: z.literal('launch'),
  }),
  z.object({
    type: z.literal('play'),
    indices: z.array(z.number().int().min(0).max(4)).min(1).max(3),
  }),
  z.object({
    type: z.literal('call'),
  }),
  z.object({
    type: z.literal('pull'),
    targetSeat: z.number().int().min(1).max(12).optional(),
  }),
  z.object({
    type: z.literal('look'),
    yaw: z.number().min(-2).max(2),
    pitch: z.number().min(-1).max(1),
    tilt: z.number().min(-1).max(1),
  }),
  z.object({
    type: z.literal('emote'),
    kind: z.enum(['lean', 'shake', 'nod', 'knock']),
  }),
  z.object({
    type: z.literal('chat'),
    text: z.string().max(80).optional(),
    quick: z.number().int().min(0).max(QUICK_LINES.length - 1).optional(),
  }),
])

const PlayerPublicSchema = z.object({
  seat: z.number().int().min(1).max(12),
  character: z.number().int().min(0).max(3),
  alive: z.boolean(),
  handCount: z.number().int().min(0).max(5),
  shotsFired: z.number().int().min(0).max(6),
  yaw: z.number(),
  pitch: z.number(),
  tilt: z.number(),
  emote: z.enum(['', 'lean', 'shake', 'nod', 'knock']),
  emoteAt: z.number().int().min(0),
})

const LastPlayPublicSchema = z
  .object({
    seat: z.number().int().min(1).max(12),
    count: z.number().int().min(1).max(3),
    claimedCard: TableCardSchema,
    seq: z.number().int().min(0),
  })
  .nullable()

const RevealSchema = z
  .object({
    accuserSeat: z.number().int().min(1).max(12),
    accusedSeat: z.number().int().min(1).max(12),
    cards: z.array(CardSchema).min(1).max(3),
    outcome: z.enum(['liar', 'innocent', 'devil', 'master', 'chaos']),
    seq: z.number().int().min(0),
  })
  .nullable()

const RouletteSchema = z
  .object({
    actorSeat: z.number().int().min(1).max(12),
    chooserSeat: z.number().int().min(1).max(12).nullable(),
    needsTarget: z.boolean(),
    chamber: z.number().int().min(0).max(6),
    outcome: z.enum(['aiming', 'click', 'bang']),
    reason: z.enum(['liar', 'innocent', 'devil', 'master', 'chaos']),
    remainingQueue: z.number().int().min(0).max(8),
    seq: z.number().int().min(0),
  })
  .nullable()

const ChatMsgSchema = z.object({
  id: z.number().int().min(1),
  seat: z.number().int().min(1).max(12),
  text: z.string().min(1).max(80),
  at: z.number().int().min(0),
})

export const view = z.object({
  phase: PhaseSchema,
  mode: ModeSchema,
  turnSec: z.number().int().min(20).max(35),
  leader: z.number().int().min(1).max(12),
  round: z.number().int().min(0),
  elapsed: z.number().int().min(0),
  tableCard: TableCardSchema.nullable(),
  turnSeat: z.number().int().min(1).max(12).nullable(),
  turnLeftMs: z.number().int().min(0),
  phaseLeftMs: z.number().int().min(0),
  mustCall: z.boolean(),
  pileCount: z.number().int().min(0),
  lastPlay: LastPlayPublicSchema,
  reveal: RevealSchema,
  roulette: RouletteSchema,
  players: z.array(PlayerPublicSchema),
  myHand: z.array(CardSchema),
  canChat: z.boolean(),
  chat: z.array(ChatMsgSchema),
  winnerSeat: z.number().int().min(1).max(12).nullable(),
  eventSeq: z.number().int().min(0),
})
