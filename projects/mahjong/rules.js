import { z } from 'zod'
import { legal, reduce } from './actions.js'
import { remaining } from './round.js'
import { waits } from './score.js'
import { bot } from './bot.js'
import { modeNames, sorted } from './tiles.js'

const obj = z.strictObject,
  int = z.int(),
  seat = int.min(1).max(4),
  tile = int.min(0).max(41),
  tiles = z.array(tile),
  bool = z.boolean()
const start = obj({
  type: z.literal('start'),
  mode: z.enum(Object.keys(modeNames)),
  limit: z.union([z.literal(1), z.literal(4)]),
})
const play = z.union([
  start,
  obj({ type: z.enum(['pass', 'next', 'ready', 'reveal']) }),
  obj({ type: z.literal('swap'), tiles: tiles.length(3) }),
  obj({ type: z.enum(['hu', 'discard', 'listen', 'miss', 'pong']), tile }),
  obj({ type: z.enum(['kong', 'add', 'hidden']), tile, flip: z.literal(true).optional() }),
  obj({ type: z.literal('chi'), tile, start: tile }),
])
const action = z.union([
  play,
  obj({
    type: z.literal('chat'),
    text: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[^\p{Cc}\p{Cf}]+$/u),
  }),
  obj({ type: z.literal('quick'), voice: int.min(0).max(5) }),
])
const view = obj({
  mode: z.string(),
  phase: z.enum(['choose', 'swap', 'miss', 'early', 'open', 'play', 'reply', 'flip', 'between', 'done']),
  seats: z.array(seat),
  dealer: seat.nullable(),
  turn: seat.nullable(),
  round: int,
  limit: int,
  streak: int,
  left: int,
  hand: tiles,
  drawn: tile.nullable(),
  waiting: bool,
  water: bool,
  actions: z.array(play),
  waits: tiles,
  offer: obj({ kind: z.enum(['rob', 'flip', 'discard']), from: seat, tiles }).nullable(),
  players: z.array(
    obj({
      seat,
      score: int,
      start: int,
      count: int,
      river: tiles,
      flowers: tiles,
      wins: tiles,
      miss: int,
      ready: int,
      locked: bool,
      float: int,
      shown: tiles,
      initial: z.array(z.string()),
      melds: z.array(obj({ type: z.enum(['chi', 'pong', 'add', 'kong', 'hidden']), from: seat, tiles })),
    }),
  ),
  events: z.array(obj({ id: int, kind: z.string(), seat: int, tile: int, text: z.string(), voice: int })),
  reason: z.string(),
  bonusTiles: tiles,
  bills: z.array(obj({ from: seat, to: seat, points: int, why: z.string() })),
})
export function setup({ seats, bots = [] }) {
  return {
    seats,
    phase: 'choose',
    mode: '',
    turn: seats.find((i) => !bots.includes(i)) ?? seats[0],
    dealer: null,
    round: 0,
    limit: 1,
    streak: 0,
    serial: 0,
    events: [],
    wall: [],
    dead: 0,
    offer: null,
    reason: '',
    bonusTiles: [],
    bills: [],
    pending: {},
    players: Object.fromEntries(
      seats.map((i) => [
        i,
        {
          seat: i,
          score: 0,
          start: 0,
          hand: [],
          river: [],
          flowers: [],
          melds: [],
          wins: [],
          miss: -1,
          ready: 0,
          locked: false,
          float: 0,
          shown: [],
          initial: [],
        },
      ]),
    ),
  }
}
export function project(s, i) {
  const p = s.players[i],
    o = s.offer,
    hand = p?.hand ?? []
  const { mode, seats, turn, dealer, round, streak, limit, phase, events, reason, bills, bonusTiles } = s
  const drawn = p && phase === 'play' && turn === i ? s.drawn : null
  const w =
    p && ['play', 'reply'].includes(phase) && hand.length % 3 === 1 && !(mode === 'battle' && p.wins.length)
      ? waits(s, p)
      : []
  return {
    mode,
    seats,
    turn,
    dealer,
    round,
    limit,
    phase,
    events,
    reason,
    bills,
    bonusTiles,
    streak,
    left: remaining(s),
    waiting: !!s.pending[i],
    water: !!p?.water,
    hand: drawn === null ? sorted(hand) : [...sorted(hand.slice(0, -1)), drawn],
    drawn,
    waits: w,
    actions: legal(s, i),
    offer: o ? { kind: o.kind, from: o.from, tiles: o.tiles } : null,
    players: seats.map((j) => {
      const {
        seat,
        score,
        start,
        river,
        flowers,
        wins,
        miss,
        ready,
        locked,
        float,
        shown,
        initial,
        melds,
        hand,
      } = s.players[j]
      return {
        seat,
        score,
        start,
        river,
        flowers,
        wins,
        miss,
        ready,
        locked,
        float,
        shown,
        initial,
        count: hand.length,
        melds: melds.map(({ type, tiles, from }) => ({
          type,
          from,
          tiles: type === 'hidden' && i !== j ? [] : tiles,
        })),
      }
    }),
  }
}
export default { min: 2, max: 4, setup, project, reduce, bot, action, view }
