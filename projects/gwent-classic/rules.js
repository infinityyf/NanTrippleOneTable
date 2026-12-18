import { z } from 'zod'
import { CARD_BY_ID, FACTIONS, ROWS, isUnitCard } from './engine/cards.js'
import { computeBoardScores, getActiveWeather, isNonHeroUnit } from './engine/score.js'
import {
  chooseFirstPlayer,
  createInitialState,
  mulliganAction,
  otherSeat,
  passAction,
  playCardAction,
  playerOf,
  resolveChoiceAction,
  submitDeck,
  useLeaderAction,
} from './engine/resolve.js'
import { decideBotAction } from './engine/bot.js'

const rowEnum = z.enum(['close', 'ranged', 'siege'])
const factionEnum = z.enum(['realms', 'nilfgaard', 'monsters', 'scoiatael', 'skellige'])

const cardInstSchema = z.object({
  uid: z.number().int().positive(),
  cardId: z.number().int().min(0).max(215),
  power: z.number().int().min(0).optional(),
})

const rowViewSchema = z.object({
  cards: z.array(cardInstSchema),
  special: cardInstSchema.nullable(),
  leaderHorn: z.boolean(),
  mardroeme: z.boolean(),
  total: z.number().int().min(0),
})

const playerViewSchema = z.object({
  seat: z.number().int().positive(),
  ready: z.boolean(),
  faction: factionEnum.nullable(),
  leaderId: z.number().int().min(0).max(215).nullable(),
  leaderUsed: z.boolean(),
  leaderDisabled: z.boolean(),
  halfWeather: z.boolean(),
  gems: z.number().int().min(0).max(2),
  passed: z.boolean(),
  mulligansLeft: z.number().int().min(0).max(2),
  deckCount: z.number().int().min(0),
  handCount: z.number().int().min(0),
  hand: z.array(cardInstSchema),
  grave: z.array(cardInstSchema),
  rows: z.object({
    close: rowViewSchema,
    ranged: rowViewSchema,
    siege: rowViewSchema,
  }),
  total: z.number().int().min(0),
  revealedOppHand: z.array(z.number().int().min(0).max(215)),
})

const pendingViewSchema = z
  .object({
    seat: z.number().int().positive(),
    kind: z.enum([
      'medic',
      'enemy_grave_hand',
      'own_grave_hand',
      'discard_for_deck',
      'pick_from_deck',
      'pick_weather_from_deck',
      'agile_row',
    ]),
    remaining: z.number().int().min(0).max(2).optional(),
    card: cardInstSchema.optional(),
    options: z.array(cardInstSchema),
  })
  .nullable()

const eventSchema = z.object({
  kind: z.string().max(40),
  seat: z.number().int().positive().optional(),
  cardId: z.number().int().min(0).max(215).optional(),
  row: rowEnum.optional(),
  round: z.number().int().positive().optional(),
  winner: z.number().int().min(0).optional(),
  count: z.number().int().min(0).optional(),
  sc1: z.number().int().min(0).optional(),
  sc2: z.number().int().min(0).optional(),
  auto: z.boolean().optional(),
  sfx: z.string().max(32).optional(),
})

const action = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('submit_deck'),
    premadeIndex: z.number().int().min(0).max(9).optional(),
    faction: factionEnum.optional(),
    leaderId: z.number().int().min(0).max(215).optional(),
    cards: z.array(z.tuple([z.number().int().min(0).max(215), z.number().int().min(1).max(4)])).max(120).optional(),
  }),
  z.object({
    type: z.literal('choose_first'),
    firstSeat: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('mulligan_swap'),
    uid: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('mulligan_done'),
  }),
  z.object({
    type: z.literal('play_card'),
    uid: z.number().int().positive(),
    row: rowEnum.optional(),
    targetUid: z.number().int().positive().optional(),
  }),
  z.object({
    type: z.literal('use_leader'),
  }),
  z.object({
    type: z.literal('resolve_choice'),
    uid: z.number().int().positive().optional(),
    row: rowEnum.optional(),
  }),
  z.object({
    type: z.literal('pass'),
  }),
])

const view = z.object({
  phase: z.enum(['deck_select', 'coin_flip', 'mulligan', 'playing', 'finished']),
  seats: z.array(z.number().int().positive()).length(2),
  round: z.number().int().positive(),
  turn: z.number().int().positive().nullable(),
  firstPlayer: z.number().int().positive().nullable(),
  randomRespawn: z.boolean(),
  doubleSpyPower: z.boolean(),
  weather: z.array(cardInstSchema),
  weatherFlags: z.object({ frost: z.boolean(), fog: z.boolean(), rain: z.boolean() }),
  players: z.record(z.string(), playerViewSchema),
  pending: pendingViewSchema,
  roundHistory: z.array(
    z.object({
      round: z.number().int().positive(),
      scores: z.record(z.string(), z.number().int().min(0)),
      winner: z.number().int().min(0),
    }),
  ),
  lastEvents: z.array(eventSchema),
})

function projectPending(state, viewerSeat) {
  const pend = state.pending
  if (!pend) return null
  const isOwner = viewerSeat === pend.seat
  let options = []
  if (isOwner) {
    const p = playerOf(state, pend.seat)
    const opp = playerOf(state, otherSeat(state, pend.seat))
    if (pend.kind === 'medic' || pend.kind === 'own_grave_hand') {
      options = p.grave.filter((g) => isNonHeroUnit(CARD_BY_ID[g.cardId])).map((g) => ({ uid: g.uid, cardId: g.cardId }))
    } else if (pend.kind === 'enemy_grave_hand') {
      options = opp.grave.filter((g) => isNonHeroUnit(CARD_BY_ID[g.cardId])).map((g) => ({ uid: g.uid, cardId: g.cardId }))
    } else if (pend.kind === 'discard_for_deck') {
      options = p.hand.map((u) => ({ uid: u.uid, cardId: u.cardId }))
    } else if (pend.kind === 'pick_from_deck') {
      // Sorted by cardId so deck draw order is never revealed
      options = [...p.deck]
        .sort((a, b) => a.cardId - b.cardId || a.uid - b.uid)
        .map((u) => ({ uid: u.uid, cardId: u.cardId }))
    } else if (pend.kind === 'pick_weather_from_deck') {
      options = [...p.deck]
        .filter((u) => CARD_BY_ID[u.cardId]?.row === 'weather')
        .sort((a, b) => a.cardId - b.cardId || a.uid - b.uid)
        .map((u) => ({ uid: u.uid, cardId: u.cardId }))
    }
  }
  const out = { seat: pend.seat, kind: pend.kind, options }
  if (pend.remaining !== undefined) out.remaining = pend.remaining
  if (pend.card) out.card = { uid: pend.card.uid, cardId: pend.card.cardId }
  return out
}

export default {
  min: 2,
  max: 2,
  action,
  view,
  setup({ seats, bots = [] }) {
    return createInitialState({ seats, bots })
  },
  reduce(state, { seat, action: act }) {
    switch (act.type) {
      case 'submit_deck':
        return submitDeck(state, seat, act)
      case 'choose_first':
        return chooseFirstPlayer(state, seat, act.firstSeat)
      case 'mulligan_swap':
      case 'mulligan_done':
        return mulliganAction(state, seat, act)
      case 'play_card':
        return playCardAction(state, seat, act)
      case 'use_leader':
        return useLeaderAction(state, seat)
      case 'resolve_choice':
        return resolveChoiceAction(state, seat, act)
      case 'pass':
        return passAction(state, seat)
      default:
        return {}
    }
  },
  project(state, viewerSeat) {
    const scores = computeBoardScores(state)
    const weatherFlags = getActiveWeather(state.weather)
    const players = {}

    for (const s of state.seats) {
      const key = String(s)
      const p = state.players[key]
      const isSelf = viewerSeat === s
      const sc = scores[key]

      // CRITICAL PRIVACY BOUNDARY:
      // During concurrent private phases (deck_select / mulligan), other seats & spectators
      // MUST observe completely invariant fields so private:true never triggers PRIVATE_LEAK.
      const hideDeckProgress = state.phase === 'deck_select' && !isSelf
      const hideMulliganProgress = state.phase === 'mulligan' && !isSelf

      const rows = {}
      for (const r of ROWS) {
        rows[r] = {
          cards: p.rows[r].cards.map((u) => ({
            uid: u.uid,
            cardId: u.cardId,
            power: sc.cardPowers[u.uid] ?? 0,
          })),
          special: p.rows[r].special ? { uid: p.rows[r].special.uid, cardId: p.rows[r].special.cardId } : null,
          leaderHorn: p.rows[r].leaderHorn,
          mardroeme: p.rows[r].mardroeme,
          total: sc.rows[r],
        }
      }

      players[key] = {
        seat: p.seat,
        ready: hideDeckProgress || hideMulliganProgress ? false : p.ready,
        faction: hideDeckProgress ? null : p.faction,
        leaderId: hideDeckProgress ? null : p.leaderId,
        leaderUsed: p.leaderUsed,
        leaderDisabled: p.leaderDisabled,
        halfWeather: p.halfWeather,
        gems: p.gems,
        passed: p.passed,
        mulligansLeft: hideMulliganProgress ? 2 : p.mulligansLeft,
        deckCount: hideDeckProgress ? 0 : p.deck.length,
        handCount: p.hand.length,
        hand: isSelf ? p.hand.map((u) => ({ uid: u.uid, cardId: u.cardId })) : [],
        grave: p.grave.map((u) => ({ uid: u.uid, cardId: u.cardId })),
        rows,
        total: sc.total,
        revealedOppHand: isSelf ? [...p.revealedOppHand] : [],
      }
    }

    return {
      phase: state.phase,
      seats: [...state.seats],
      round: state.round,
      turn: state.turn,
      firstPlayer: state.firstPlayer,
      randomRespawn: Boolean(state.globalFlags.randomRespawn),
      doubleSpyPower: Boolean(state.globalFlags.doubleSpyPower),
      weather: state.weather.map((w) => ({ uid: w.uid, cardId: w.cardId })),
      weatherFlags,
      players,
      pending: projectPending(state, viewerSeat),
      roundHistory: state.roundHistory.map((h) => ({
        round: h.round,
        scores: { ...h.scores },
        winner: h.winner,
      })),
      lastEvents: state.lastEvents.map((e) => ({ ...e })),
    }
  },
  bot(v, seat) {
    return decideBotAction(v, seat)
  },
}
