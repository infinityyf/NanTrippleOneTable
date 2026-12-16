import { randomInt } from 'node:crypto'
import { z } from 'zod'
import { ensure } from '../runtime.js'
import {
  ALL_CARDS,
  CHARACTER_MAP,
  cardInfo,
  faceupDiscardCountFor,
  targetDistrictsFor,
} from './data.js'
import { computeFinalScoring } from './scoring.js'
import { decideBotAction } from './bot.js'

const MAX_LOGS = 40

function shuffle(items) {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

function orderFromCrown(seats, crownSeat) {
  const idx = seats.indexOf(crownSeat)
  if (idx <= 0) return [...seats]
  return [...seats.slice(idx), ...seats.slice(0, idx)]
}

function pushLog(state, text) {
  state.nextLogId += 1
  state.log.push({ id: state.nextLogId, round: Math.max(1, state.round), text })
  if (state.log.length > MAX_LOGS) {
    state.log.splice(0, state.log.length - MAX_LOGS)
  }
}

export function playerHasKey(player, key) {
  return player.city.some((b) => cardInfo(b.cardId).key === key)
}

export function calcTaxAmount(player, characterRank) {
  const ch = CHARACTER_MAP[characterRank]
  if (!ch?.color) return 0
  let total = 0
  for (const built of player.city) {
    const info = cardInfo(built.cardId)
    if (info.color === ch.color || info.key === 'school_of_magic') {
      total += 1
    }
  }
  return total
}

export function calcBuildCost(player, cardId) {
  const info = cardInfo(cardId)
  let cost = info.cost
  if (info.color === 'purple' && info.key !== 'factory' && playerHasKey(player, 'factory')) {
    cost = Math.max(0, cost - 1)
  }
  return cost
}

function drawFromDeck(state, count) {
  const drawn = []
  for (let i = 0; i < count && state.deck.length > 0; i++) {
    drawn.push(state.deck.shift())
  }
  return drawn
}

function putBottom(state, cardIds) {
  for (const id of cardIds) state.deck.push(id)
}

function buildDraftPlan(seats, crownSeat) {
  const order = orderFromCrown(seats, crownSeat)
  const n = order.length
  if (n === 2) {
    return [
      { seat: order[0], discardAfter: false },
      { seat: order[1], discardAfter: true },
      { seat: order[0], discardAfter: true },
      { seat: order[1], discardAfter: false },
    ]
  }
  if (n === 3) {
    return [
      { seat: order[0], discardAfter: false },
      { seat: order[1], discardAfter: false },
      { seat: order[2], discardAfter: false },
      { seat: order[0], discardAfter: false },
      { seat: order[1], discardAfter: false },
      { seat: order[2], discardAfter: false },
    ]
  }
  return order.map((seat) => ({ seat, discardAfter: false }))
}

function startRound(state) {
  state.round += 1
  state.assassinated = null
  state.robbed = null
  state.calledCharacters = []
  state.revealedCharacters = []
  state.currentCharacter = null
  state.turn = null

  for (const seat of state.seats) {
    state.players[seat].characters = []
    state.players[seat].revealedCharacters = []
  }

  let pool = shuffle([1, 2, 3, 4, 5, 6, 7, 8])

  // 1 facedown discard at start of every round
  const initialFacedown = pool.pop()
  const facedown = [initialFacedown]

  // Faceup discards (King #4 may NEVER be discarded faceup)
  const faceupCount = faceupDiscardCountFor(state.seats.length)
  const faceup = []
  while (faceup.length < faceupCount) {
    const candidate = pool.pop()
    if (candidate === 4) {
      pool.push(4)
      pool = shuffle(pool)
    } else {
      faceup.push(candidate)
    }
  }
  faceup.sort((a, b) => a - b)

  const plan = buildDraftPlan(state.seats, state.crownSeat)
  state.draft = {
    pool: pool.sort((a, b) => a - b),
    faceup,
    facedown,
    initialFacedown,
    plan,
    stepIndex: 0,
    awaitingDiscard: false,
  }
  state.phase = 'draft_pick'
  const faceupText = faceup.length
    ? `明弃：${faceup.map((r) => `${r}号${CHARACTER_MAP[r].name}`).join('、')}`
    : '无明弃角色'
  pushLog(state, `第 ${state.round} 轮选角开始（皇冠：${state.crownSeat} 号位，${faceupText}）。`)
}

function findOwnerOfCharacter(state, rank) {
  for (const seat of state.seats) {
    if (state.players[seat].characters.includes(rank)) return state.players[seat]
  }
  return null
}

function enterTurnActions(state) {
  const turn = state.turn
  const owner = state.players[turn.seat]

  // FFG 2016 timing: Merchant +1 gold & Architect +2 cards trigger right after resource step
  if (turn.character === 6) {
    owner.gold += 1
    pushLog(state, `${owner.seat} 号位（商人）额外获得 1 枚金币。`)
  } else if (turn.character === 7) {
    const bonus = drawFromDeck(state, 2)
    owner.hand.push(...bonus)
    pushLog(state, `${owner.seat} 号位（建筑师）额外摸取了 ${bonus.length} 张牌。`)
  }

  state.phase = 'turn_actions'
}

function finishRound(state) {
  // FFG 2016: If the King (#4) was assassinated, reveal at end of round and take the Crown
  if (state.assassinated === 4) {
    const kingOwner = findOwnerOfCharacter(state, 4)
    if (kingOwner) {
      if (!kingOwner.revealedCharacters.includes(4)) {
        kingOwner.revealedCharacters.push(4)
      }
      if (!state.revealedCharacters.some((r) => r.character === 4)) {
        state.revealedCharacters.push({ character: 4, seat: kingOwner.seat, dead: true })
      }
      state.crownSeat = kingOwner.seat
      pushLog(state, `轮末揭示：${kingOwner.seat} 号位（被刺杀的国王）依然继承皇冠！`)
    }
  }

  if (state.finalRound) {
    // Reveal any remaining unrevealed (e.g. assassinated) characters for transparent tiebreaking
    for (const seat of state.seats) {
      const p = state.players[seat]
      for (const ch of p.characters) {
        if (!p.revealedCharacters.includes(ch)) {
          p.revealedCharacters.push(ch)
        }
        if (!state.revealedCharacters.some((r) => r.character === ch)) {
          state.revealedCharacters.push({ character: ch, seat, dead: ch === state.assassinated })
        }
      }
    }
    const scoring = computeFinalScoring(state)
    state.scoring = {
      winnerSeats: scoring.winnerSeats,
      tiebreakUsed: scoring.tiebreakUsed,
      rows: scoring.rows,
    }
    state.phase = 'finished'
    state.turn = null
    state.currentCharacter = null
    const winStr = scoring.winnerSeats.map((s) => `${s} 号位`).join('、')
    pushLog(
      state,
      `对局结束！${winStr} 获胜${scoring.tiebreakUsed ? '（经终局轮最高角色编号决胜）' : ''}。`,
    )
    return { scores: scoring.scores }
  }

  startRound(state)
  return {}
}

function advanceCall(state, startRank) {
  for (let rank = startRank; rank <= 8; rank++) {
    state.calledCharacters.push(rank)
    const ch = CHARACTER_MAP[rank]
    const owner = findOwnerOfCharacter(state, rank)

    if (rank === state.assassinated) {
      pushLog(state, `${rank} 号 ${ch.name} 已被刺杀，本轮跳过回合。`)
      continue
    }

    if (!owner) {
      pushLog(state, `${rank} 号 ${ch.name} 无人应答。`)
      continue
    }

    // Reveal active character
    state.currentCharacter = rank
    if (!owner.revealedCharacters.includes(rank)) {
      owner.revealedCharacters.push(rank)
    }
    state.revealedCharacters.push({ character: rank, seat: owner.seat, dead: false })
    pushLog(state, `叫号 ${rank} 号 ${ch.name}：${owner.seat} 号位翻开身份。`)

    // Thief steals BEFORE resource step, tax, or Merchant bonus
    if (rank === state.robbed) {
      const thiefOwner = findOwnerOfCharacter(state, 2)
      if (thiefOwner) {
        const stolen = owner.gold
        owner.gold = 0
        thiefOwner.gold += stolen
        pushLog(
          state,
          stolen > 0
            ? `盗贼（${thiefOwner.seat} 号位）抢走了 ${owner.seat} 号位全部 ${stolen} 枚金币！`
            : `盗贼（${thiefOwner.seat} 号位）试图行窃，但 ${owner.seat} 号位囊中空空。`,
        )
      }
    }

    // King claims the Crown immediately upon revealing
    if (rank === 4) {
      state.crownSeat = owner.seat
      pushLog(state, `${owner.seat} 号位（国王）获得皇冠标记！`)
    }

    state.turn = {
      seat: owner.seat,
      character: rank,
      buildsLeft: rank === 7 ? 3 : 1,
      abilityUsed: false,
      taxCollected: false,
      labUsed: false,
      smithyUsed: false,
      drawnOptions: [],
    }
    state.phase = 'turn_resource'
    return {}
  }

  return finishRound(state)
}

function advanceDraftAfterStep(state) {
  const draft = state.draft
  draft.stepIndex += 1
  draft.awaitingDiscard = false

  // 7-player special rule: 7th player merges the last card with the initial facedown discard
  if (state.seats.length === 7 && draft.stepIndex === 6 && draft.initialFacedown !== null) {
    const idx = draft.facedown.indexOf(draft.initialFacedown)
    if (idx !== -1) draft.facedown.splice(idx, 1)
    draft.pool.push(draft.initialFacedown)
    draft.pool.sort((a, b) => a - b)
    draft.initialFacedown = null
  }

  if (draft.stepIndex >= draft.plan.length) {
    // Remaining unchosen card(s) go facedown
    while (draft.pool.length > 0) {
      draft.facedown.push(draft.pool.pop())
    }
    pushLog(state, `第 ${state.round} 轮选角完成，开始按编号 1 至 8 叫号！`)
    return advanceCall(state, 1)
  }

  state.phase = 'draft_pick'
  return {}
}

export const actionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('draft_pick'), character: z.int().min(1).max(8) }),
  z.strictObject({ type: z.literal('draft_discard'), character: z.int().min(1).max(8) }),
  z.strictObject({ type: z.literal('take_gold') }),
  z.strictObject({ type: z.literal('draw_cards') }),
  z.strictObject({ type: z.literal('keep_card'), cardId: z.int().min(1).max(68) }),
  z.strictObject({ type: z.literal('collect_tax') }),
  z.strictObject({
    type: z.literal('build'),
    cardId: z.int().min(1).max(68),
    discardIds: z.array(z.int().min(1).max(68)).max(6).optional(),
  }),
  z.strictObject({ type: z.literal('assassin_kill'), targetCharacter: z.int().min(2).max(8) }),
  z.strictObject({ type: z.literal('thief_steal'), targetCharacter: z.int().min(3).max(8) }),
  z.strictObject({ type: z.literal('magician_swap'), targetSeat: z.int().min(1) }),
  z.strictObject({ type: z.literal('magician_redraw'), cardIds: z.array(z.int().min(1).max(68)).min(1).max(68) }),
  z.strictObject({
    type: z.literal('warlord_destroy'),
    targetSeat: z.int().min(1),
    cardId: z.int().min(1).max(68),
  }),
  z.strictObject({ type: z.literal('use_laboratory'), cardId: z.int().min(1).max(68) }),
  z.strictObject({ type: z.literal('use_smithy') }),
  z.strictObject({ type: z.literal('end_turn') }),
])

export const viewSchema = z.strictObject({
  phase: z.enum(['draft_pick', 'draft_discard', 'turn_resource', 'turn_pick_card', 'turn_actions', 'finished']),
  round: z.int().min(1),
  seats: z.array(z.int().min(1)),
  targetDistricts: z.int().min(7).max(8),
  crownSeat: z.int().min(1),
  firstCompleter: z.int().min(1).nullable(),
  finalRound: z.boolean(),
  deckCount: z.int().min(0),
  faceupDiscards: z.array(z.int().min(1).max(8)),
  facedownCount: z.int().min(0),
  activeSeat: z.int().min(1).nullable(),
  currentCharacter: z.int().min(1).max(8).nullable(),
  assassinated: z.int().min(2).max(8).nullable(),
  robbed: z.int().min(3).max(8).nullable(),
  calledCharacters: z.array(z.int().min(1).max(8)),
  revealedCharacters: z.array(
    z.strictObject({
      character: z.int().min(1).max(8),
      seat: z.int().min(1),
      dead: z.boolean(),
    }),
  ),
  draftStep: z
    .strictObject({
      index: z.int().min(0),
      total: z.int().min(1),
      needsDiscard: z.boolean(),
      options: z.array(z.int().min(1).max(8)),
    })
    .nullable(),
  turn: z
    .strictObject({
      seat: z.int().min(1),
      character: z.int().min(1).max(8),
      buildsLeft: z.int().min(0).max(3),
      abilityUsed: z.boolean(),
      taxCollected: z.boolean(),
      labUsed: z.boolean(),
      smithyUsed: z.boolean(),
      drawnOptions: z.array(z.int().min(1).max(68)),
    })
    .nullable(),
  players: z.array(
    z.strictObject({
      seat: z.int().min(1),
      gold: z.int().min(0),
      handCount: z.int().min(0),
      city: z.array(
        z.strictObject({
          cardId: z.int().min(1).max(68),
          builtRound: z.int().min(1),
        }),
      ),
      characterCount: z.int().min(0).max(2),
      revealedCharacters: z.array(z.int().min(1).max(8)),
    }),
  ),
  me: z
    .strictObject({
      seat: z.int().min(1),
      hand: z.array(z.int().min(1).max(68)),
      characters: z.array(z.int().min(1).max(8)),
    })
    .nullable(),
  log: z.array(
    z.strictObject({
      id: z.int().min(1),
      round: z.int().min(1),
      text: z.string(),
    }),
  ),
  scoring: z
    .strictObject({
      winnerSeats: z.array(z.int().min(1)),
      tiebreakUsed: z.boolean(),
      rows: z.array(
        z.strictObject({
          seat: z.int().min(1),
          basePoints: z.int(),
          allColorsBonus: z.int(),
          completionBonus: z.int(),
          uniqueBonus: z.int(),
          uniqueDetails: z.array(
            z.strictObject({
              key: z.string(),
              name: z.string(),
              points: z.int(),
            }),
          ),
          total: z.int(),
          highestRank: z.int(),
          cityCount: z.int(),
          isWinner: z.boolean(),
        }),
      ),
    })
    .nullable(),
})

function activeSeatOf(state) {
  if (state.phase === 'draft_pick' || state.phase === 'draft_discard') {
    return state.draft?.plan[state.draft.stepIndex]?.seat ?? null
  }
  if (state.phase === 'turn_resource' || state.phase === 'turn_pick_card' || state.phase === 'turn_actions') {
    return state.turn?.seat ?? null
  }
  return null
}

const driver = {
  min: 2,
  max: 7,
  action: actionSchema,
  view: viewSchema,

  setup({ seats }) {
    ensure(seats.length >= 2 && seats.length <= 7, 'PLAYER_COUNT', '富饶之城需要 2 至 7 名玩家')
    const sortedSeats = [...seats].sort((a, b) => a - b)
    const deck = shuffle(ALL_CARDS.map((c) => c.id))
    const players = {}
    for (const seat of sortedSeats) {
      players[seat] = {
        seat,
        gold: 2,
        hand: deck.splice(0, 4),
        city: [],
        characters: [],
        revealedCharacters: [],
      }
    }
    const crownSeat = sortedSeats[randomInt(sortedSeats.length)]
    const state = {
      seats: sortedSeats,
      targetDistricts: targetDistrictsFor(sortedSeats.length),
      round: 0,
      phase: 'draft_pick',
      crownSeat,
      firstCompleter: null,
      finalRound: false,
      deck,
      players,
      draft: null,
      assassinated: null,
      robbed: null,
      calledCharacters: [],
      revealedCharacters: [],
      currentCharacter: null,
      turn: null,
      log: [],
      nextLogId: 0,
      scoring: null,
    }
    pushLog(
      state,
      `对局开始！${sortedSeats.length} 人局，率先建成 ${state.targetDistricts} 座建筑触发终局结算。`,
    )
    startRound(state)
    return state
  },

  project(state, seat) {
    const activeSeat = activeSeatOf(state)
    const isDraft = state.phase === 'draft_pick' || state.phase === 'draft_discard'
    const draftStep = isDraft && state.draft
      ? {
          index: state.draft.stepIndex,
          total: state.draft.plan.length,
          needsDiscard: state.phase === 'draft_discard',
          options: seat !== null && seat === activeSeat ? [...state.draft.pool] : [],
        }
      : null

    const turn = state.turn
      ? {
          seat: state.turn.seat,
          character: state.turn.character,
          buildsLeft: state.turn.buildsLeft,
          abilityUsed: state.turn.abilityUsed,
          taxCollected: state.turn.taxCollected,
          labUsed: state.turn.labUsed,
          smithyUsed: state.turn.smithyUsed,
          drawnOptions: seat !== null && seat === state.turn.seat ? [...state.turn.drawnOptions] : [],
        }
      : null

    const players = state.seats.map((s) => {
      const p = state.players[s]
      return {
        seat: p.seat,
        gold: p.gold,
        handCount: p.hand.length,
        city: p.city.map((b) => ({ cardId: b.cardId, builtRound: b.builtRound })),
        characterCount: p.characters.length,
        revealedCharacters: [...p.revealedCharacters].sort((a, b) => a - b),
      }
    })

    const me =
      seat !== null && state.players[seat]
        ? {
            seat,
            hand: [...state.players[seat].hand],
            characters: [...state.players[seat].characters].sort((a, b) => a - b),
          }
        : null

    return {
      phase: state.phase,
      round: state.round,
      seats: [...state.seats],
      targetDistricts: state.targetDistricts,
      crownSeat: state.crownSeat,
      firstCompleter: state.firstCompleter,
      finalRound: state.finalRound,
      deckCount: state.deck.length,
      faceupDiscards: state.draft ? [...state.draft.faceup] : [],
      facedownCount: state.draft ? state.draft.facedown.length : 0,
      activeSeat,
      currentCharacter: state.currentCharacter,
      assassinated: state.assassinated,
      robbed: state.robbed,
      calledCharacters: [...state.calledCharacters],
      revealedCharacters: state.revealedCharacters.map((r) => ({ ...r })),
      draftStep,
      turn,
      players,
      me,
      log: state.log.map((item) => ({ ...item })),
      scoring: state.scoring ? structuredClone(state.scoring) : null,
    }
  },

  reduce(state, { seat, action }) {
    ensure(state.phase !== 'finished', 'ENDED', '对局已结束')
    const activeSeat = activeSeatOf(state)
    ensure(seat === activeSeat, 'OUT_OF_TURN', '当前不是你的行动阶段')

    // 1. Draft pick
    if (action.type === 'draft_pick') {
      ensure(state.phase === 'draft_pick', 'BAD_PHASE', '当前不是选择角色阶段')
      const draft = state.draft
      const idx = draft.pool.indexOf(action.character)
      ensure(idx !== -1, 'INVALID_CHARACTER', '所选角色不在当前候选池中')

      draft.pool.splice(idx, 1)
      state.players[seat].characters.push(action.character)
      state.players[seat].characters.sort((a, b) => a - b)

      const step = draft.plan[draft.stepIndex]
      if (step.discardAfter) {
        draft.awaitingDiscard = true
        state.phase = 'draft_discard'
        return {}
      }
      return advanceDraftAfterStep(state)
    }

    // 2. Draft strategic facedown discard (2-player mode)
    if (action.type === 'draft_discard') {
      ensure(state.phase === 'draft_discard', 'BAD_PHASE', '当前不需要暗弃角色')
      const draft = state.draft
      const idx = draft.pool.indexOf(action.character)
      ensure(idx !== -1, 'INVALID_CHARACTER', '所选角色不在当前候选池中')

      draft.pool.splice(idx, 1)
      draft.facedown.push(action.character)
      return advanceDraftAfterStep(state)
    }

    const turn = state.turn
    const owner = state.players[seat]
    ensure(turn && owner, 'BAD_PHASE', '当前没有进行中的角色回合')

    // 3. Resource Step: Take 2 Gold
    if (action.type === 'take_gold') {
      ensure(state.phase === 'turn_resource', 'BAD_PHASE', '已完成本回合资源步骤')
      owner.gold += 2
      pushLog(state, `${seat} 号位领取了 2 枚金币。`)
      enterTurnActions(state)
      return {}
    }

    // 4. Resource Step: Draw 2 Cards (keep all if Library)
    if (action.type === 'draw_cards') {
      ensure(state.phase === 'turn_resource', 'BAD_PHASE', '已完成本回合资源步骤')
      ensure(state.deck.length > 0, 'EMPTY_DECK', '地区牌库已空，请改领金币')
      const drawn = drawFromDeck(state, 2)
      const hasLibrary = playerHasKey(owner, 'library')
      if (hasLibrary || drawn.length <= 1) {
        owner.hand.push(...drawn)
        pushLog(
          state,
          hasLibrary
            ? `${seat} 号位触发【图书馆】，摸取并保留了全部 ${drawn.length} 张牌。`
            : `${seat} 号位摸取了最后 ${drawn.length} 张地区牌。`,
        )
        enterTurnActions(state)
        return {}
      }
      turn.drawnOptions = drawn
      state.phase = 'turn_pick_card'
      pushLog(state, `${seat} 号位摸取了 2 张地区牌，正在挑选保留 1 张。`)
      return {}
    }

    // 5. Keep 1 of drawn cards
    if (action.type === 'keep_card') {
      ensure(state.phase === 'turn_pick_card', 'BAD_PHASE', '当前不在选留摸牌阶段')
      const idx = turn.drawnOptions.indexOf(action.cardId)
      ensure(idx !== -1, 'INVALID_CARD', '所选牌不在本次摸取候选中')
      const [kept] = turn.drawnOptions.splice(idx, 1)
      owner.hand.push(kept)
      putBottom(state, turn.drawnOptions)
      turn.drawnOptions = []
      pushLog(state, `${seat} 号位保留了 1 张地区牌，另 1 张放回牌库底。`)
      enterTurnActions(state)
      return {}
    }

    // FFG 2016 timing: Character abilities, color tax, Laboratory & Smithy may be used
    // at any time during your turn (before OR after the basic resource step, not while picking drawn cards).
    // Building & ending turn still require completing the basic resource step first.
    const canUseAbilityNow = state.phase === 'turn_resource' || state.phase === 'turn_actions'
    ensure(canUseAbilityNow, 'BAD_PHASE', '请先完成当前摸牌挑选步骤')

    // 6. Collect color tax (King, Bishop, Merchant, Warlord)
    if (action.type === 'collect_tax') {
      ensure(!turn.taxCollected, 'ALREADY_USED', '本回合已经领取过税收')
      const ch = CHARACTER_MAP[turn.character]
      ensure(Boolean(ch.color), 'NO_TAX', '当前角色没有按色收税能力')
      const amount = calcTaxAmount(owner, turn.character)
      turn.taxCollected = true
      owner.gold += amount
      pushLog(
        state,
        amount > 0
          ? `${seat} 号位（${ch.name}）征收了 ${amount} 枚金币税收。`
          : `${seat} 号位（${ch.name}）无可收税地区（0 金）。`,
      )
      return {}
    }

    // 7. Build a district (requires completing resource step first)
    if (action.type === 'build') {
      ensure(state.phase === 'turn_actions', 'BAD_PHASE', '请先完成基础资源步骤（拿金币或摸牌）再建造地区')
      ensure(turn.buildsLeft > 0, 'BUILD_LIMIT', '本回合建造次数已用完')
      const handIdx = owner.hand.indexOf(action.cardId)
      ensure(handIdx !== -1, 'INVALID_CARD', '手牌中没有该地区牌')
      const info = cardInfo(action.cardId)

      const hasDuplicate = owner.city.some((b) => cardInfo(b.cardId).key === info.key)
      if (hasDuplicate) {
        ensure(playerHasKey(owner, 'quarry'), 'DUPLICATE_DISTRICT', '城市中已有同名建筑（需拥有采石场才可重复建造）')
      }

      const effectiveCost = calcBuildCost(owner, action.cardId)
      const discardIds = action.discardIds ?? []

      if (info.key === 'thieves_den') {
        const uniqueDiscards = new Set(discardIds)
        ensure(uniqueDiscards.size === discardIds.length, 'INVALID_CARD', '抵费手牌不能重复')
        ensure(!uniqueDiscards.has(action.cardId), 'INVALID_CARD', '不能弃置正在建造的盗贼窝点本身')
        ensure(discardIds.length <= effectiveCost, 'TOO_MANY_DISCARDS', '抵费弃牌数不能超过建造费用')
        for (const dId of discardIds) {
          ensure(owner.hand.includes(dId), 'INVALID_CARD', '抵费牌不在手牌中')
        }
        const goldCost = effectiveCost - discardIds.length
        ensure(owner.gold >= goldCost, 'NO_GOLD', `金币不足，还需 ${goldCost} 金`)
        owner.gold -= goldCost
        // Remove built card and discarded cards
        owner.hand.splice(owner.hand.indexOf(action.cardId), 1)
        for (const dId of discardIds) {
          owner.hand.splice(owner.hand.indexOf(dId), 1)
        }
        putBottom(state, discardIds)
        owner.city.push({ cardId: action.cardId, builtRound: state.round })
        turn.buildsLeft -= 1
        pushLog(
          state,
          discardIds.length > 0
            ? `${seat} 号位建造了【${info.name}】（支付 ${goldCost} 金 + 弃 ${discardIds.length} 张手牌抵费）。`
            : `${seat} 号位建造了【${info.name}】（花费 ${goldCost} 金）。`,
        )
      } else {
        ensure(discardIds.length === 0, 'INVALID', '只有建造盗贼窝点时才能用手牌抵费')
        ensure(owner.gold >= effectiveCost, 'NO_GOLD', `金币不足，需要 ${effectiveCost} 金`)
        owner.gold -= effectiveCost
        owner.hand.splice(handIdx, 1)
        owner.city.push({ cardId: action.cardId, builtRound: state.round })
        turn.buildsLeft -= 1
        pushLog(
          state,
          effectiveCost < info.cost
            ? `${seat} 号位建造了【${info.name}】（受工厂减免花费 ${effectiveCost} 金）。`
            : `${seat} 号位建造了【${info.name}】（花费 ${effectiveCost} 金）。`,
        )
      }

      if (owner.city.length >= state.targetDistricts) {
        if (state.firstCompleter === null) {
          state.firstCompleter = seat
          pushLog(state, `${seat} 号位率先建成 ${state.targetDistricts} 座建筑！本轮结束后进入终局计分！`)
        }
        state.finalRound = true
      }
      return {}
    }

    // 8. Assassin kill
    if (action.type === 'assassin_kill') {
      ensure(turn.character === 1, 'WRONG_CHARACTER', '只有刺客可以执行刺杀')
      ensure(!turn.abilityUsed, 'ALREADY_USED', '本回合已发动过刺客技能')
      ensure(action.targetCharacter >= 2 && action.targetCharacter <= 8, 'INVALID_TARGET', '刺杀目标必须为 2 至 8 号角色')
      state.assassinated = action.targetCharacter
      turn.abilityUsed = true
      pushLog(
        state,
        `${seat} 号位（刺客）宣布刺杀 ${action.targetCharacter} 号 ${CHARACTER_MAP[action.targetCharacter].name}！`,
      )
      return {}
    }

    // 9. Thief steal
    if (action.type === 'thief_steal') {
      ensure(turn.character === 2, 'WRONG_CHARACTER', '只有盗贼可以执行偷窃')
      ensure(!turn.abilityUsed, 'ALREADY_USED', '本回合已发动过盗贼技能')
      ensure(action.targetCharacter >= 3 && action.targetCharacter <= 8, 'INVALID_TARGET', '偷窃目标必须为 3 至 8 号角色')
      ensure(action.targetCharacter !== state.assassinated, 'INVALID_TARGET', '不能偷窃已被刺杀的角色')
      ensure(!state.draft?.faceup?.includes(action.targetCharacter), 'INVALID_TARGET', '不能偷窃本轮明弃的角色')
      state.robbed = action.targetCharacter
      turn.abilityUsed = true
      pushLog(
        state,
        `${seat} 号位（盗贼）盯上了 ${action.targetCharacter} 号 ${CHARACTER_MAP[action.targetCharacter].name}！`,
      )
      return {}
    }

    // 10. Magician swap hand with another player
    if (action.type === 'magician_swap') {
      ensure(turn.character === 3, 'WRONG_CHARACTER', '只有魔术师可以交换手牌')
      ensure(!turn.abilityUsed, 'ALREADY_USED', '本回合已发动过魔术师技能')
      ensure(action.targetSeat !== seat && Boolean(state.players[action.targetSeat]), 'INVALID_TARGET', '必须选择其他玩家交换手牌')
      const target = state.players[action.targetSeat]
      const myCards = owner.hand
      owner.hand = target.hand
      target.hand = myCards
      turn.abilityUsed = true
      pushLog(
        state,
        `${seat} 号位（魔术师）与 ${action.targetSeat} 号位交换了全部手牌（${target.hand.length} 张 ⇄ ${owner.hand.length} 张）。`,
      )
      return {}
    }

    // 11. Magician discard and redraw
    if (action.type === 'magician_redraw') {
      ensure(turn.character === 3, 'WRONG_CHARACTER', '只有魔术师可以置换手牌')
      ensure(!turn.abilityUsed, 'ALREADY_USED', '本回合已发动过魔术师技能')
      const unique = new Set(action.cardIds)
      ensure(unique.size === action.cardIds.length, 'INVALID_CARD', '弃牌列表包含重复卡牌')
      for (const id of action.cardIds) {
        ensure(owner.hand.includes(id), 'INVALID_CARD', '所选弃牌不在手牌中')
      }
      for (const id of action.cardIds) {
        owner.hand.splice(owner.hand.indexOf(id), 1)
      }
      putBottom(state, action.cardIds)
      const drawn = drawFromDeck(state, action.cardIds.length)
      owner.hand.push(...drawn)
      turn.abilityUsed = true
      pushLog(state, `${seat} 号位（魔术师）弃置了 ${action.cardIds.length} 张手牌并重新摸取了 ${drawn.length} 张。`)
      return {}
    }

    // 12. Warlord destroy a district
    if (action.type === 'warlord_destroy') {
      ensure(turn.character === 8, 'WRONG_CHARACTER', '只有军阀可以摧毁建筑')
      ensure(!turn.abilityUsed, 'ALREADY_USED', '本回合已发动过军阀摧毁能力')
      const target = state.players[action.targetSeat]
      ensure(Boolean(target), 'INVALID_TARGET', '目标席位不存在')
      ensure(target.city.length < state.targetDistricts, 'CITY_COMPLETE', '无法摧毁已建成终局规模的城市')
      // Bishop protection applies ONLY if Bishop is alive (not assassinated)
      const isProtectedBishop = target.characters.includes(5) && state.assassinated !== 5
      ensure(!isProtectedBishop, 'BISHOP_PROTECTED', '存活主教的城市受宗教庇护，无法摧毁')

      const builtIdx = target.city.findIndex((b) => b.cardId === action.cardId)
      ensure(builtIdx !== -1, 'INVALID_CARD', '目标城市中没有该建筑')
      const info = cardInfo(action.cardId)
      ensure(info.key !== 'keep', 'KEEP_PROTECTED', '【堡垒】无法被军阀摧毁')

      const destroyCost = Math.max(0, info.cost - 1)
      ensure(owner.gold >= destroyCost, 'NO_GOLD', `金币不足，摧毁【${info.name}】需要 ${destroyCost} 金`)

      owner.gold -= destroyCost
      target.city.splice(builtIdx, 1)
      putBottom(state, [action.cardId])
      turn.abilityUsed = true
      pushLog(
        state,
        `${seat} 号位（军阀）花费 ${destroyCost} 金摧毁了 ${action.targetSeat} 号位的【${info.name}】！`,
      )
      return {}
    }

    // 13. Unique District: Laboratory (once per turn, discard 1 hand card -> +2 gold)
    if (action.type === 'use_laboratory') {
      ensure(playerHasKey(owner, 'laboratory'), 'NO_DISTRICT', '尚未建成【实验室】')
      ensure(!turn.labUsed, 'ALREADY_USED', '本回合已经使用过【实验室】')
      const idx = owner.hand.indexOf(action.cardId)
      ensure(idx !== -1, 'INVALID_CARD', '手牌中没有该地区牌')
      owner.hand.splice(idx, 1)
      putBottom(state, [action.cardId])
      owner.gold += 2
      turn.labUsed = true
      pushLog(state, `${seat} 号位发动【实验室】，弃置 1 张手牌获得 2 枚金币。`)
      return {}
    }

    // 14. Unique District: Smithy (once per turn, pay 2 gold -> draw 3 cards)
    if (action.type === 'use_smithy') {
      ensure(playerHasKey(owner, 'smithy'), 'NO_DISTRICT', '尚未建成【铁匠铺】')
      ensure(!turn.smithyUsed, 'ALREADY_USED', '本回合已经使用过【铁匠铺】')
      ensure(owner.gold >= 2, 'NO_GOLD', '金币不足，发动【铁匠铺】需要 2 金')
      ensure(state.deck.length > 0, 'EMPTY_DECK', '地区牌库已空，无法摸牌')
      owner.gold -= 2
      const drawn = drawFromDeck(state, 3)
      owner.hand.push(...drawn)
      turn.smithyUsed = true
      pushLog(state, `${seat} 号位发动【铁匠铺】，支付 2 金摸取了 ${drawn.length} 张牌。`)
      return {}
    }

    // 15. End turn (requires completing resource step first; auto-collect uncollected tax as convenience safeguard)
    if (action.type === 'end_turn') {
      ensure(state.phase === 'turn_actions', 'BAD_PHASE', '请先完成基础资源步骤（拿金币或摸牌）再结束回合')
      const ch = CHARACTER_MAP[turn.character]
      if (ch.color && !turn.taxCollected) {
        const amount = calcTaxAmount(owner, turn.character)
        turn.taxCollected = true
        if (amount > 0) {
          owner.gold += amount
          pushLog(state, `${seat} 号位（${ch.name}）回合结束时自动征收 ${amount} 枚金币税收。`)
        }
      }
      const nextRank = turn.character + 1
      state.turn = null
      state.currentCharacter = null
      return advanceCall(state, nextRank)
    }

    ensure(false, 'INVALID', '不支持的动作类型')
  },

  bot(view, seat) {
    return decideBotAction(view, seat)
  },
}

export default driver
