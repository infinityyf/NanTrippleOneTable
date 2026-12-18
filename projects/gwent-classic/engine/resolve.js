import { randomInt } from 'node:crypto'
import {
  CARD_BY_ID,
  FACTIONS,
  PASSIVE_LEADERS,
  PREMADE_DECKS,
  ROWS,
  TOKEN_IDS,
  isDeckEligible,
  isHeroCard,
  isSpecialOrWeather,
  isUnitCard,
  musterKey,
} from './cards.js'
import { bestAgileRow, calcRowScores, computeBoardScores, getActiveWeather, isNonHeroUnit } from './score.js'
import { ensure } from '../runtime.js'

const WEATHER_KEYS = ['storm', 'frost', 'fog', 'rain']
const EPHEMERAL_TOKENS = new Set([TOKEN_IDS.CHORT, TOKEN_IDS.HEMDALL])

function weatherKindOf(card) {
  return WEATHER_KEYS.find((k) => card?.abilities?.includes(k)) || null
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

function allocInst(state, cardId) {
  const uid = state.nextUid++
  return { uid, cardId }
}

function emptyRows() {
  return {
    close: { cards: [], special: null, leaderHorn: false, mardroeme: false },
    ranged: { cards: [], special: null, leaderHorn: false, mardroeme: false },
    siege: { cards: [], special: null, leaderHorn: false, mardroeme: false },
  }
}

export function otherSeat(state, seat) {
  return state.seats[0] === seat ? state.seats[1] : state.seats[0]
}

export function playerOf(state, seat) {
  return state.players[String(seat)]
}

function pushEvent(state, ev) {
  state.lastEvents.push(ev)
  if (state.lastEvents.length > 14) state.lastEvents.splice(0, state.lastEvents.length - 14)
}

export function validateDeckSpec(spec) {
  ensure(spec && FACTIONS.includes(spec.faction), 'INVALID_DECK', '阵营无效')
  const leader = CARD_BY_ID[spec.leaderId]
  ensure(leader && leader.row === 'leader' && leader.deck === spec.faction, 'INVALID_DECK', '领袖与阵营不匹配')
  ensure(Array.isArray(spec.cards) && spec.cards.length > 0 && spec.cards.length <= 120, 'INVALID_DECK', '卡组不能为空')

  const seen = new Map()
  let units = 0
  let specials = 0
  for (const [cardId, count] of spec.cards) {
    const card = CARD_BY_ID[cardId]
    ensure(Number.isInteger(count) && count > 0, 'INVALID_DECK', '卡牌数量无效')
    ensure(isDeckEligible(card, spec.faction), 'INVALID_DECK', '包含不可用卡牌')
    const total = (seen.get(cardId) || 0) + count
    ensure(total <= card.count, 'INVALID_DECK', '超出卡牌最大携带张数')
    seen.set(cardId, total)
    if (isUnitCard(card)) units += count
    else if (isSpecialOrWeather(card)) specials += count
  }
  ensure(units >= 22, 'INVALID_DECK', '单位牌至少需要 22 张')
  ensure(specials <= 10, 'INVALID_DECK', '特殊牌与天气牌最多 10 张')
  return seen
}

export function createInitialState({ seats, bots = [] }) {
  ensure(Array.isArray(seats) && seats.length === 2, 'PLAYER_COUNT', '昆特牌固定为 2 人对战')
  const players = {}
  for (const s of seats) {
    players[String(s)] = {
      seat: s,
      ready: false,
      faction: null,
      leaderId: null,
      leaderUsed: false,
      leaderDisabled: false,
      halfWeather: false,
      gems: 2,
      passed: false,
      mulligansLeft: 2,
      deck: [],
      hand: [],
      grave: [],
      rows: emptyRows(),
      revealedOppHand: [],
    }
  }
  return {
    phase: 'deck_select',
    seats: [...seats],
    bots: [...bots],
    round: 1,
    turn: null,
    firstPlayer: null,
    globalFlags: { randomRespawn: false, doubleSpyPower: false },
    weather: [],
    players,
    pending: null,
    roundHistory: [],
    lastEvents: [],
    nextUid: 1,
  }
}

export function hasActiveLeaderAbility(p) {
  if (!p || p.leaderUsed || p.leaderDisabled || p.leaderId === null) return false
  const leader = CARD_BY_ID[p.leaderId]
  if (!leader) return false
  const ab = leader.abilities[0]
  return Boolean(ab && !PASSIVE_LEADERS.has(ab))
}

function drawCards(p, n) {
  let drawn = 0
  for (let i = 0; i < n; i++) {
    if (p.deck.length === 0) break
    p.hand.push(p.deck.pop())
    drawn++
  }
  return drawn
}

function startMatchAfterDecks(state) {
  const [s1, s2] = state.seats
  const p1 = playerOf(state, s1)
  const p2 = playerOf(state, s2)

  // Check Emhyr White Flame cancelling opponent leader ability
  const ab1 = CARD_BY_ID[p1.leaderId]?.abilities[0]
  const ab2 = CARD_BY_ID[p2.leaderId]?.abilities[0]
  if (ab1 === 'emhyr_whiteflame') p2.leaderDisabled = true
  if (ab2 === 'emhyr_whiteflame') p1.leaderDisabled = true

  // Apply remaining passive leader abilities
  for (const p of [p1, p2]) {
    if (p.leaderDisabled) continue
    const ab = CARD_BY_ID[p.leaderId]?.abilities[0]
    if (ab === 'emhyr_invader') state.globalFlags.randomRespawn = true
    if (ab === 'eredin_treacherous') state.globalFlags.doubleSpyPower = true
    if (ab === 'king_bran') p.halfWeather = true
  }

  // Shuffle decks and draw 10 (+1 for Francesca Daisy if not disabled)
  for (const p of [p1, p2]) {
    shuffle(p.deck)
    const extra = !p.leaderDisabled && CARD_BY_ID[p.leaderId]?.abilities[0] === 'francesca_daisy' ? 1 : 0
    drawCards(p, 10 + extra)
    p.ready = false
    p.mulligansLeft = 2
  }

  // Determine first player (Scoia'tael perk if exactly one player is Scoia'tael)
  const sc1 = p1.faction === 'scoiatael'
  const sc2 = p2.faction === 'scoiatael'
  if (sc1 !== sc2) {
    state.phase = 'coin_flip'
    state.turn = sc1 ? s1 : s2
    pushEvent(state, { kind: 'coin_choice', seat: state.turn, sfx: 'game_opening' })
  } else {
    state.firstPlayer = state.seats[randomInt(2)]
    state.turn = state.firstPlayer
    state.phase = 'mulligan'
    pushEvent(state, { kind: 'mulligan_start', seat: state.firstPlayer, sfx: 'game_start' })
  }
}

export function submitDeck(state, seat, action) {
  ensure(state.phase === 'deck_select', 'WRONG_PHASE', '当前不在选卡组阶段')
  const p = playerOf(state, seat)
  ensure(!p.ready, 'ALREADY_READY', '已锁定卡组')

  let spec
  if (Number.isInteger(action.premadeIndex)) {
    const preset = PREMADE_DECKS[action.premadeIndex]
    ensure(preset, 'INVALID_DECK', '预设卡组不存在')
    spec = { faction: preset.faction, leaderId: preset.leader, cards: preset.cards }
  } else {
    spec = { faction: action.faction, leaderId: action.leaderId, cards: action.cards }
  }

  const counts = validateDeckSpec(spec)
  p.faction = spec.faction
  p.leaderId = spec.leaderId
  p.deck = []
  for (const [cardId, cnt] of counts.entries()) {
    for (let i = 0; i < cnt; i++) p.deck.push(allocInst(state, cardId))
  }
  p.ready = true

  const opp = playerOf(state, otherSeat(state, seat))
  if (!opp.ready) {
    return { private: true }
  }

  startMatchAfterDecks(state)
  return {}
}

export function chooseFirstPlayer(state, seat, firstSeat) {
  ensure(state.phase === 'coin_flip', 'WRONG_PHASE', '当前不在先手选择阶段')
  ensure(state.turn === seat, 'OUT_OF_TURN', '非当前操作席位')
  ensure(state.seats.includes(firstSeat), 'INVALID', '无效席位')
  state.firstPlayer = firstSeat
  state.turn = firstSeat
  state.phase = 'mulligan'
  pushEvent(state, { kind: 'first_chosen', seat: firstSeat, sfx: 'game_start' })
  return {}
}

export function mulliganAction(state, seat, action) {
  ensure(state.phase === 'mulligan', 'WRONG_PHASE', '当前不在调度阶段')
  const p = playerOf(state, seat)
  ensure(!p.ready, 'ALREADY_READY', '已完成调度')

  if (action.type === 'mulligan_swap') {
    ensure(p.mulligansLeft > 0, 'NO_MULLIGAN', '没有剩余换牌次数')
    const idx = p.hand.findIndex((c) => c.uid === action.uid)
    ensure(idx !== -1, 'INVALID_CARD', '手牌中未找到该卡牌')
    ensure(p.deck.length > 0, 'EMPTY_DECK', '牌库已空无法换牌')
    const [removed] = p.hand.splice(idx, 1)
    const drawIdx = randomInt(p.deck.length)
    const [drawn] = p.deck.splice(drawIdx, 1)
    p.hand.push(drawn)
    p.deck.push(removed)
    shuffle(p.deck)
    p.mulligansLeft--
    if (p.mulligansLeft === 0) p.ready = true
  } else {
    p.ready = true
  }

  const opp = playerOf(state, otherSeat(state, seat))
  if (!p.ready || !opp.ready) {
    return { private: true }
  }

  // Both finished mulligan -> start round 1
  state.phase = 'playing'
  state.round = 1
  state.turn = state.firstPlayer
  pushEvent(state, { kind: 'round_start', round: 1, seat: state.turn, sfx: 'round1_start' })
  autoPassIfNeeded(state)
  return {}
}

function sendToGrave(p, inst) {
  if (!EPHEMERAL_TOKENS.has(inst.cardId)) {
    p.grave.push(inst)
  }
}

function triggerAvengerIfAny(state, ownerSeat, cardInst) {
  const c = CARD_BY_ID[cardInst.cardId]
  if (!c) return
  if (c.abilities.includes('avenger')) {
    const token = allocInst(state, TOKEN_IDS.CHORT)
    playerOf(state, ownerSeat).rows.close.cards.push(token)
    pushEvent(state, { kind: 'avenger', seat: ownerSeat, cardId: TOKEN_IDS.CHORT, sfx: 'muster' })
  } else if (c.abilities.includes('avenger_kambi')) {
    const token = allocInst(state, TOKEN_IDS.HEMDALL)
    playerOf(state, ownerSeat).rows.close.cards.push(token)
    pushEvent(state, { kind: 'avenger', seat: ownerSeat, cardId: TOKEN_IDS.HEMDALL, sfx: 'hero' })
  }
}

function hasMardroemeOnRow(rowState) {
  if (rowState.mardroeme) return true
  if (rowState.special && CARD_BY_ID[rowState.special.cardId]?.abilities.includes('mardroeme')) return true
  return rowState.cards.some((u) => CARD_BY_ID[u.cardId]?.abilities.includes('mardroeme'))
}

function transformBerserkersInRow(state, seat, rowName) {
  const rowState = playerOf(state, seat).rows[rowName]
  if (!hasMardroemeOnRow(rowState)) return
  let changed = false
  for (let i = 0; i < rowState.cards.length; i++) {
    const inst = rowState.cards[i]
    const c = CARD_BY_ID[inst.cardId]
    if (c && c.abilities.includes('berserker')) {
      const targetId = c.name.includes('Young') ? TOKEN_IDS.YOUNG_VILDKAARL : TOKEN_IDS.VILDKAARL
      rowState.cards[i] = allocInst(state, targetId)
      changed = true
    }
  }
  if (changed) {
    pushEvent(state, { kind: 'mardroeme', seat, sfx: 'mardroeme' })
  }
}

function applyScorchGlobal(state, excludeUid = null) {
  const scores = computeBoardScores(state)
  let maxPower = 0
  const candidates = []
  for (const s of state.seats) {
    const p = playerOf(state, s)
    const pScore = scores[String(s)]
    for (const r of ROWS) {
      for (const inst of p.rows[r].cards) {
        if (inst.uid === excludeUid) continue
        const c = CARD_BY_ID[inst.cardId]
        if (!isNonHeroUnit(c)) continue
        const pw = pScore.cardPowers[inst.uid] ?? 0
        if (pw > maxPower) {
          maxPower = pw
          candidates.length = 0
          candidates.push({ seat: s, row: r, inst })
        } else if (pw === maxPower && pw > 0) {
          candidates.push({ seat: s, row: r, inst })
        }
      }
    }
  }
  if (maxPower <= 0 || candidates.length === 0) return false
  for (const item of candidates) {
    const p = playerOf(state, item.seat)
    const arr = p.rows[item.row].cards
    const idx = arr.findIndex((u) => u.uid === item.inst.uid)
    if (idx !== -1) {
      arr.splice(idx, 1)
      sendToGrave(p, item.inst)
      triggerAvengerIfAny(state, item.seat, item.inst)
    }
  }
  pushEvent(state, { kind: 'scorch', count: candidates.length, sfx: 'scorch' })
  return true
}

function applyScorchRow(state, targetSeat, rowName) {
  const scores = computeBoardScores(state)
  const targetScore = scores[String(targetSeat)]
  if ((targetScore.rows[rowName] ?? 0) < 10) return false
  const p = playerOf(state, targetSeat)
  let maxPower = 0
  const victims = []
  for (const inst of p.rows[rowName].cards) {
    const c = CARD_BY_ID[inst.cardId]
    if (!isNonHeroUnit(c)) continue
    const pw = targetScore.cardPowers[inst.uid] ?? 0
    if (pw > maxPower) {
      maxPower = pw
      victims.length = 0
      victims.push(inst)
    } else if (pw === maxPower && pw > 0) {
      victims.push(inst)
    }
  }
  if (maxPower <= 0 || victims.length === 0) return false
  for (const inst of victims) {
    const idx = p.rows[rowName].cards.findIndex((u) => u.uid === inst.uid)
    if (idx !== -1) {
      p.rows[rowName].cards.splice(idx, 1)
      sendToGrave(p, inst)
      triggerAvengerIfAny(state, targetSeat, inst)
    }
  }
  pushEvent(state, { kind: 'scorch', seat: targetSeat, row: rowName, count: victims.length, sfx: 'scorch' })
  return true
}

function playWeatherCard(state, seat, inst) {
  const c = CARD_BY_ID[inst.cardId]
  const p = playerOf(state, seat)
  if (c.abilities.includes('clear')) {
    for (const w of state.weather) {
      // Clear removes active weather from board
      if (w.ownerSeat) sendToGrave(playerOf(state, w.ownerSeat), { uid: w.uid, cardId: w.cardId })
    }
    state.weather = []
    sendToGrave(p, inst)
    pushEvent(state, { kind: 'weather', seat, cardId: inst.cardId, sfx: 'clear' })
    return
  }
  const wType = weatherKindOf(c)
  const exists = state.weather.some((w) => weatherKindOf(CARD_BY_ID[w.cardId]) === wType)
  if (exists) {
    sendToGrave(p, inst)
  } else {
    state.weather.push({ uid: inst.uid, cardId: inst.cardId, ownerSeat: seat })
  }
  const sfx = wType === 'frost' ? 'frost' : wType === 'fog' ? 'fog' : 'rain'
  pushEvent(state, { kind: 'weather', seat, cardId: inst.cardId, sfx })
}

function placeUnitOnBoard(state, actorSeat, inst, chosenRow, { allowMuster = true, endTurnAfter = true } = {}) {
  const c = CARD_BY_ID[inst.cardId]
  const isSpy = c.abilities.includes('spy')
  const boardSeat = isSpy ? otherSeat(state, actorSeat) : actorSeat
  let rowName = c.row === 'agile' ? chosenRow : c.row
  if (!ROWS.includes(rowName)) rowName = 'close'

  const boardPlayer = playerOf(state, boardSeat)
  boardPlayer.rows[rowName].cards.push(inst)

  // Determine placement SFX
  let sfx = isHeroCard(c)
    ? 'hero'
    : isSpy
      ? 'spy'
      : c.abilities.includes('horn')
        ? 'horn'
        : c.abilities.includes('morale')
          ? 'morale'
          : rowName === 'close'
            ? 'common_close'
            : rowName === 'ranged'
              ? 'common_ranged'
              : 'common_siege'
  pushEvent(state, { kind: 'play', seat: actorSeat, cardId: inst.cardId, row: rowName, sfx })

  // Berserker / Mardroeme interaction
  if (c.abilities.includes('mardroeme')) {
    boardPlayer.rows[rowName].mardroeme = true
  }
  if (c.abilities.includes('mardroeme') || c.abilities.includes('berserker')) {
    transformBerserkersInRow(state, boardSeat, rowName)
  }

  // Spy draws 2 for actor
  if (isSpy) {
    drawCards(playerOf(state, actorSeat), 2)
    pushEvent(state, { kind: 'spy_draw', seat: actorSeat, sfx: 'draw' })
  }

  // Tight Bond visual cue
  if (c.abilities.includes('bond')) {
    const sameCount = boardPlayer.rows[rowName].cards.filter((u) => CARD_BY_ID[u.cardId]?.name === c.name).length
    if (sameCount > 1) pushEvent(state, { kind: 'bond', seat: boardSeat, cardId: inst.cardId, sfx: 'bond' })
  }

  // Scorch abilities on units
  if (c.abilities.includes('scorch')) applyScorchGlobal(state, inst.uid)
  if (c.abilities.includes('scorch_c')) applyScorchRow(state, otherSeat(state, actorSeat), 'close')
  if (c.abilities.includes('scorch_r')) applyScorchRow(state, otherSeat(state, actorSeat), 'ranged')
  if (c.abilities.includes('scorch_s')) applyScorchRow(state, otherSeat(state, actorSeat), 'siege')

  // Muster pulls matching cards from actor's hand and deck
  if (allowMuster && c.abilities.includes('muster')) {
    const key = musterKey(c)
    const actor = playerOf(state, actorSeat)
    const pulled = []
    for (let i = actor.hand.length - 1; i >= 0; i--) {
      if (CARD_BY_ID[actor.hand[i].cardId]?.name.startsWith(key)) {
        pulled.push(actor.hand.splice(i, 1)[0])
      }
    }
    for (let i = actor.deck.length - 1; i >= 0; i--) {
      if (CARD_BY_ID[actor.deck[i].cardId]?.name.startsWith(key)) {
        pulled.push(actor.deck.splice(i, 1)[0])
      }
    }
    if (pulled.length > 0) {
      pushEvent(state, { kind: 'muster', seat: actorSeat, count: pulled.length, sfx: 'muster' })
      for (const mInst of pulled) {
        const mc = CARD_BY_ID[mInst.cardId]
        const targetRow = mc.row === 'agile' ? 'close' : mc.row
        placeUnitOnBoard(state, actorSeat, mInst, targetRow, { allowMuster: false, endTurnAfter })
      }
    }
  }

  // Medic triggers graveyard revive
  if (c.abilities.includes('medic')) {
    const actor = playerOf(state, actorSeat)
    const revivable = actor.grave.filter((g) => isNonHeroUnit(CARD_BY_ID[g.cardId]))
    if (revivable.length > 0) {
      if (state.globalFlags.randomRespawn) {
        const pick = revivable[randomInt(revivable.length)]
        const idx = actor.grave.findIndex((g) => g.uid === pick.uid)
        actor.grave.splice(idx, 1)
        const rc = CARD_BY_ID[pick.cardId]
        const rRow =
          rc.row === 'agile'
            ? bestAgileRow(actor, pick, getActiveWeather(state.weather), {
                halfWeather: actor.halfWeather,
                doubleSpyPower: state.globalFlags.doubleSpyPower,
              })
            : rc.row
        pushEvent(state, { kind: 'medic', seat: actorSeat, cardId: pick.cardId, sfx: 'medic' })
        placeUnitOnBoard(state, actorSeat, pick, rRow, { allowMuster: true, endTurnAfter })
      } else {
        state.pending = { seat: actorSeat, kind: 'medic', endTurnAfter }
        return true // waiting for pending choice
      }
    }
  }

  return Boolean(state.pending)
}

export function playCardAction(state, seat, action) {
  ensure(state.phase === 'playing', 'WRONG_PHASE', '当前不在出牌阶段')
  ensure(!state.pending, 'PENDING_CHOICE', '请先完成当前选择')
  ensure(state.turn === seat, 'OUT_OF_TURN', '尚未轮到你行动')
  const p = playerOf(state, seat)
  ensure(!p.passed, 'ALREADY_PASSED', '本局已让过')

  const handIdx = p.hand.findIndex((c) => c.uid === action.uid)
  ensure(handIdx !== -1, 'INVALID_CARD', '手牌中不存在该卡牌')
  const inst = p.hand[handIdx]
  const card = CARD_BY_ID[inst.cardId]

  // Weather card
  if (card.row === 'weather') {
    p.hand.splice(handIdx, 1)
    playWeatherCard(state, seat, inst)
    return finishTurn(state, seat)
  }

  // Special cards
  if (card.row === 'special') {
    if (card.abilities.includes('decoy')) {
      ensure(Number.isInteger(action.targetUid), 'INVALID_TARGET', '请选择要替换的己方非英雄单位')
      let foundRow = null
      let foundIdx = -1
      for (const r of ROWS) {
        const idx = p.rows[r].cards.findIndex((u) => u.uid === action.targetUid)
        if (idx !== -1) {
          foundRow = r
          foundIdx = idx
          break
        }
      }
      ensure(foundRow !== null, 'INVALID_TARGET', '未找到目标单位')
      const targetInst = p.rows[foundRow].cards[foundIdx]
      ensure(isNonHeroUnit(CARD_BY_ID[targetInst.cardId]), 'INVALID_TARGET', '只能替换非英雄单位')
      p.hand.splice(handIdx, 1)
      p.rows[foundRow].cards[foundIdx] = inst
      p.hand.push(targetInst)
      pushEvent(state, { kind: 'decoy', seat, cardId: targetInst.cardId, row: foundRow, sfx: 'decoy' })
      return finishTurn(state, seat)
    }

    if (card.abilities.includes('scorch')) {
      p.hand.splice(handIdx, 1)
      applyScorchGlobal(state, null)
      sendToGrave(p, inst)
      return finishTurn(state, seat)
    }

    if (card.abilities.includes('horn') || card.abilities.includes('mardroeme')) {
      ensure(ROWS.includes(action.row), 'INVALID_ROW', '请选择有效的目标排')
      ensure(!p.rows[action.row].special, 'SLOT_OCCUPIED', '该排特殊槽位已满')
      p.hand.splice(handIdx, 1)
      p.rows[action.row].special = inst
      if (card.abilities.includes('mardroeme')) {
        p.rows[action.row].mardroeme = true
        transformBerserkersInRow(state, seat, action.row)
      }
      pushEvent(state, {
        kind: card.abilities.includes('horn') ? 'horn' : 'mardroeme',
        seat,
        row: action.row,
        cardId: inst.cardId,
        sfx: card.abilities.includes('horn') ? 'horn' : 'mardroeme',
      })
      return finishTurn(state, seat)
    }
  }

  // Unit card
  let chosenRow = card.row
  if (card.row === 'agile') {
    ensure(action.row === 'close' || action.row === 'ranged', 'INVALID_ROW', '敏捷单位须选择近战或远程排')
    chosenRow = action.row
  }
  p.hand.splice(handIdx, 1)
  const waiting = placeUnitOnBoard(state, seat, inst, chosenRow, { allowMuster: true, endTurnAfter: true })
  if (waiting) return {}
  return finishTurn(state, seat)
}

function optimizeFrancescaHope(state, seat) {
  const p = playerOf(state, seat)
  const weatherFlags = getActiveWeather(state.weather)
  const flags = { halfWeather: p.halfWeather, doubleSpyPower: state.globalFlags.doubleSpyPower }
  const closeAgile = p.rows.close.cards.filter((u) => CARD_BY_ID[u.cardId]?.row === 'agile')
  const rangedAgile = p.rows.ranged.cards.filter((u) => CARD_BY_ID[u.cardId]?.row === 'agile')
  const allAgile = [...closeAgile, ...rangedAgile]
  if (allAgile.length === 0) return

  const closeFixed = p.rows.close.cards.filter((u) => CARD_BY_ID[u.cardId]?.row !== 'agile')
  const rangedFixed = p.rows.ranged.cards.filter((u) => CARD_BY_ID[u.cardId]?.row !== 'agile')

  // Exact search up to 12 agile units; greedy fallback beyond 12 to guarantee bounded execution time
  let bestClose = p.rows.close.cards
  let bestRanged = p.rows.ranged.cards
  let bestScore =
    calcRowScores('close', p.rows.close, weatherFlags, flags).total +
    calcRowScores('ranged', p.rows.ranged, weatherFlags, flags).total

  if (allAgile.length <= 12) {
    const totalMasks = 1 << allAgile.length
    for (let mask = 0; mask < totalMasks; mask++) {
      const cCards = [...closeFixed]
      const rCards = [...rangedFixed]
      for (let i = 0; i < allAgile.length; i++) {
        if (mask & (1 << i)) rCards.push(allAgile[i])
        else cCards.push(allAgile[i])
      }
      const sc =
        calcRowScores('close', { ...p.rows.close, cards: cCards }, weatherFlags, flags).total +
        calcRowScores('ranged', { ...p.rows.ranged, cards: rCards }, weatherFlags, flags).total
      if (sc > bestScore) {
        bestScore = sc
        bestClose = cCards
        bestRanged = rCards
      }
    }
  } else {
    const cCards = [...closeFixed]
    const rCards = [...rangedFixed]
    for (const u of allAgile) {
      const scC = calcRowScores('close', { ...p.rows.close, cards: [...cCards, u] }, weatherFlags, flags).total
      const scR = calcRowScores('ranged', { ...p.rows.ranged, cards: [...rCards, u] }, weatherFlags, flags).total
      if (scR > scC) rCards.push(u)
      else cCards.push(u)
    }
    bestClose = cCards
    bestRanged = rCards
  }
  p.rows.close.cards = bestClose
  p.rows.ranged.cards = bestRanged
}

export function useLeaderAction(state, seat) {
  ensure(state.phase === 'playing', 'WRONG_PHASE', '当前不在出牌阶段')
  ensure(!state.pending, 'PENDING_CHOICE', '请先完成当前选择')
  ensure(state.turn === seat, 'OUT_OF_TURN', '尚未轮到你行动')
  const p = playerOf(state, seat)
  const opp = playerOf(state, otherSeat(state, seat))
  ensure(!p.passed, 'ALREADY_PASSED', '本局已让过')
  ensure(hasActiveLeaderAbility(p), 'LEADER_UNAVAILABLE', '领袖技能不可用')

  const leader = CARD_BY_ID[p.leaderId]
  const ab = leader.abilities[0]
  p.leaderUsed = true
  pushEvent(state, { kind: 'leader', seat, cardId: p.leaderId, sfx: 'hero' })

  const pullWeatherByAbility = (wAb) => {
    const idx = p.deck.findIndex((u) => CARD_BY_ID[u.cardId]?.abilities.includes(wAb))
    if (idx !== -1) {
      const [inst] = p.deck.splice(idx, 1)
      shuffle(p.deck)
      playWeatherCard(state, seat, inst)
    }
  }

  switch (ab) {
    case 'foltest_king':
      pullWeatherByAbility('fog')
      break
    case 'foltest_lord':
      for (const w of state.weather) {
        if (w.ownerSeat) sendToGrave(playerOf(state, w.ownerSeat), { uid: w.uid, cardId: w.cardId })
      }
      state.weather = []
      pushEvent(state, { kind: 'weather', seat, sfx: 'clear' })
      break
    case 'foltest_siegemaster':
      p.rows.siege.leaderHorn = true
      pushEvent(state, { kind: 'horn', seat, row: 'siege', sfx: 'horn' })
      break
    case 'foltest_steelforged':
      applyScorchRow(state, opp.seat, 'siege')
      break
    case 'foltest_son':
      applyScorchRow(state, opp.seat, 'ranged')
      break
    case 'emhyr_imperial':
      pullWeatherByAbility('rain')
      break
    case 'emhyr_emperor': {
      const pool = [...opp.hand]
      shuffle(pool)
      p.revealedOppHand = pool.slice(0, 3).map((u) => u.cardId)
      break
    }
    case 'emhyr_relentless': {
      const opts = opp.grave.filter((g) => isNonHeroUnit(CARD_BY_ID[g.cardId]))
      if (opts.length > 0) {
        if (state.globalFlags.randomRespawn) {
          const pick = opts[randomInt(opts.length)]
          opp.grave.splice(
            opp.grave.findIndex((g) => g.uid === pick.uid),
            1,
          )
          p.hand.push(pick)
        } else {
          state.pending = { seat, kind: 'enemy_grave_hand', endTurnAfter: true }
          return {}
        }
      }
      break
    }
    case 'eredin_commander':
      p.rows.close.leaderHorn = true
      pushEvent(state, { kind: 'horn', seat, row: 'close', sfx: 'horn' })
      break
    case 'eredin_bringer_of_death': {
      const opts = p.grave.filter((g) => isNonHeroUnit(CARD_BY_ID[g.cardId]))
      if (opts.length > 0) {
        if (state.globalFlags.randomRespawn) {
          const pick = opts[randomInt(opts.length)]
          p.grave.splice(
            p.grave.findIndex((g) => g.uid === pick.uid),
            1,
          )
          p.hand.push(pick)
        } else {
          state.pending = { seat, kind: 'own_grave_hand', endTurnAfter: true }
          return {}
        }
      }
      break
    }
    case 'eredin_destroyer': {
      const discardCount = Math.min(2, p.hand.length)
      if (discardCount > 0) {
        state.pending = { seat, kind: 'discard_for_deck', remaining: discardCount, endTurnAfter: true }
        return {}
      }
      if (p.deck.length > 0) {
        state.pending = { seat, kind: 'pick_from_deck', endTurnAfter: true }
        return {}
      }
      break
    }
    case 'eredin_king': {
      const hasWeather = p.deck.some((u) => CARD_BY_ID[u.cardId]?.row === 'weather')
      if (hasWeather) {
        state.pending = { seat, kind: 'pick_weather_from_deck', endTurnAfter: true }
        return {}
      }
      break
    }
    case 'francesca_queen':
      applyScorchRow(state, opp.seat, 'close')
      break
    case 'francesca_beautiful':
      p.rows.ranged.leaderHorn = true
      pushEvent(state, { kind: 'horn', seat, row: 'ranged', sfx: 'horn' })
      break
    case 'francesca_pureblood':
      pullWeatherByAbility('frost')
      break
    case 'francesca_hope':
      optimizeFrancescaHope(state, seat)
      break
    case 'crach_an_craite':
      for (const pl of [p, opp]) {
        while (pl.grave.length > 0) pl.deck.push(pl.grave.pop())
        shuffle(pl.deck)
      }
      pushEvent(state, { kind: 'shuffle_graves', seat, sfx: 'redraw' })
      break
    default:
      break
  }

  return finishTurn(state, seat)
}

export function resolveChoiceAction(state, seat, action) {
  ensure(state.phase === 'playing', 'WRONG_PHASE', '当前不在出牌阶段')
  ensure(state.pending && state.pending.seat === seat, 'NO_PENDING', '当前无需选择')

  const pending = state.pending
  const p = playerOf(state, seat)
  const opp = playerOf(state, otherSeat(state, seat))

  if (pending.kind === 'medic') {
    const idx = p.grave.findIndex((g) => g.uid === action.uid)
    ensure(idx !== -1, 'INVALID_TARGET', '墓地中未找到该单位')
    const picked = p.grave[idx]
    const rc = CARD_BY_ID[picked.cardId]
    ensure(isNonHeroUnit(rc), 'INVALID_TARGET', '只能复活非英雄单位')
    p.grave.splice(idx, 1)
    if (rc.row === 'agile' && action.row !== 'close' && action.row !== 'ranged') {
      state.pending = { seat, kind: 'agile_row', card: picked, endTurnAfter: pending.endTurnAfter }
      return {}
    }
    state.pending = null
    pushEvent(state, { kind: 'medic', seat, cardId: picked.cardId, sfx: 'medic' })
    const waiting = placeUnitOnBoard(state, seat, picked, rc.row === 'agile' ? action.row : rc.row, {
      allowMuster: true,
      endTurnAfter: pending.endTurnAfter,
    })
    if (waiting) return {}
    return pending.endTurnAfter ? finishTurn(state, seat) : {}
  }

  if (pending.kind === 'agile_row') {
    ensure(action.row === 'close' || action.row === 'ranged', 'INVALID_ROW', '请选择近战或远程排')
    const picked = pending.card
    state.pending = null
    const waiting = placeUnitOnBoard(state, seat, picked, action.row, {
      allowMuster: true,
      endTurnAfter: pending.endTurnAfter,
    })
    if (waiting) return {}
    return pending.endTurnAfter ? finishTurn(state, seat) : {}
  }

  if (pending.kind === 'enemy_grave_hand') {
    const idx = opp.grave.findIndex((g) => g.uid === action.uid)
    ensure(idx !== -1, 'INVALID_TARGET', '对手墓地中未找到该单位')
    ensure(isNonHeroUnit(CARD_BY_ID[opp.grave[idx].cardId]), 'INVALID_TARGET', '只能选择非英雄单位')
    const [picked] = opp.grave.splice(idx, 1)
    p.hand.push(picked)
    state.pending = null
    pushEvent(state, { kind: 'draw', seat, sfx: 'draw' })
    return finishTurn(state, seat)
  }

  if (pending.kind === 'own_grave_hand') {
    const idx = p.grave.findIndex((g) => g.uid === action.uid)
    ensure(idx !== -1, 'INVALID_TARGET', '墓地中未找到该单位')
    ensure(isNonHeroUnit(CARD_BY_ID[p.grave[idx].cardId]), 'INVALID_TARGET', '只能选择非英雄单位')
    const [picked] = p.grave.splice(idx, 1)
    p.hand.push(picked)
    state.pending = null
    pushEvent(state, { kind: 'draw', seat, sfx: 'draw' })
    return finishTurn(state, seat)
  }

  if (pending.kind === 'discard_for_deck') {
    const idx = p.hand.findIndex((u) => u.uid === action.uid)
    ensure(idx !== -1, 'INVALID_CARD', '手牌中未找到该卡牌')
    const [disc] = p.hand.splice(idx, 1)
    sendToGrave(p, disc)
    pushEvent(state, { kind: 'discard', seat, cardId: disc.cardId, sfx: 'discard' })
    const rem = pending.remaining - 1
    if (rem > 0 && p.hand.length > 0) {
      state.pending = { ...pending, remaining: rem }
      return {}
    }
    if (p.deck.length > 0) {
      state.pending = { seat, kind: 'pick_from_deck', endTurnAfter: pending.endTurnAfter }
      return {}
    }
    state.pending = null
    return finishTurn(state, seat)
  }

  if (pending.kind === 'pick_from_deck') {
    const idx = p.deck.findIndex((u) => u.uid === action.uid)
    ensure(idx !== -1, 'INVALID_CARD', '牌库中未找到该卡牌')
    const [picked] = p.deck.splice(idx, 1)
    shuffle(p.deck)
    p.hand.push(picked)
    state.pending = null
    pushEvent(state, { kind: 'draw', seat, sfx: 'draw' })
    return finishTurn(state, seat)
  }

  if (pending.kind === 'pick_weather_from_deck') {
    const idx = p.deck.findIndex((u) => u.uid === action.uid)
    ensure(idx !== -1, 'INVALID_CARD', '牌库中未找到该天气牌')
    ensure(CARD_BY_ID[p.deck[idx].cardId]?.row === 'weather', 'INVALID_CARD', '只能选择天气牌')
    const [picked] = p.deck.splice(idx, 1)
    shuffle(p.deck)
    state.pending = null
    playWeatherCard(state, seat, picked)
    return finishTurn(state, seat)
  }

  ensure(false, 'INVALID', '未知待选状态')
}

export function passAction(state, seat) {
  ensure(state.phase === 'playing', 'WRONG_PHASE', '当前不在出牌阶段')
  ensure(!state.pending, 'PENDING_CHOICE', '请先完成当前选择')
  ensure(state.turn === seat, 'OUT_OF_TURN', '尚未轮到你行动')
  const p = playerOf(state, seat)
  ensure(!p.passed, 'ALREADY_PASSED', '本局已让过')
  p.passed = true
  pushEvent(state, { kind: 'pass', seat, sfx: 'pass' })
  return finishTurn(state, seat)
}

function autoPassIfNeeded(state) {
  let guard = 0
  while (state.phase === 'playing' && !state.pending && guard++ < 6) {
    const p1 = playerOf(state, state.seats[0])
    const p2 = playerOf(state, state.seats[1])
    if (p1.passed && p2.passed) {
      return resolveRoundEnd(state)
    }
    const cur = playerOf(state, state.turn)
    if (!cur.passed && cur.hand.length === 0 && !hasActiveLeaderAbility(cur)) {
      cur.passed = true
      pushEvent(state, { kind: 'pass', seat: cur.seat, auto: true, sfx: 'pass' })
      const opp = playerOf(state, otherSeat(state, cur.seat))
      if (!opp.passed) state.turn = opp.seat
      continue
    }
    break
  }
  return {}
}

function finishTurn(state, actorSeat) {
  const actor = playerOf(state, actorSeat)
  const opp = playerOf(state, otherSeat(state, actorSeat))
  if (actor.passed && opp.passed) {
    return resolveRoundEnd(state)
  }
  if (!opp.passed) {
    state.turn = opp.seat
  } else {
    state.turn = actorSeat
  }
  return autoPassIfNeeded(state)
}

function resolveRoundEnd(state) {
  const scores = computeBoardScores(state)
  const [s1, s2] = state.seats
  const p1 = playerOf(state, s1)
  const p2 = playerOf(state, s2)
  const sc1 = scores[String(s1)].total
  const sc2 = scores[String(s2)].total

  let winner = 0
  if (sc1 > sc2) {
    winner = s1
    p2.gems = Math.max(0, p2.gems - 1)
  } else if (sc2 > sc1) {
    winner = s2
    p1.gems = Math.max(0, p1.gems - 1)
  } else {
    // Draw: Nilfgaard wins draws if only one side is Nilfgaard
    const n1 = p1.faction === 'nilfgaard'
    const n2 = p2.faction === 'nilfgaard'
    if (n1 && !n2) {
      winner = s1
      p2.gems = Math.max(0, p2.gems - 1)
    } else if (n2 && !n1) {
      winner = s2
      p1.gems = Math.max(0, p1.gems - 1)
    } else {
      winner = 0
      p1.gems = Math.max(0, p1.gems - 1)
      p2.gems = Math.max(0, p2.gems - 1)
    }
  }

  state.roundHistory.push({
    round: state.round,
    scores: { [String(s1)]: sc1, [String(s2)]: sc2 },
    winner,
  })
  pushEvent(state, { kind: 'round_end', round: state.round, winner, sc1, sc2, sfx: winner ? 'round_win' : 'round_lose' })

  // Check match end
  if (p1.gems <= 0 || p2.gems <= 0) {
    state.phase = 'finished'
    state.turn = null
    const finalScores = state.seats.map((s) => (playerOf(state, s).gems > 0 ? 1 : 0))
    pushEvent(state, { kind: 'match_end', sfx: 'game_win' })
    return { scores: finalScores }
  }

  // Prepare next round
  state.round++

  // Monsters passive: pick 1 random non-hero unit per Monsters player to keep on battlefield
  const keepMap = new Map()
  for (const p of [p1, p2]) {
    if (p.faction === 'monsters') {
      const units = []
      for (const r of ROWS) {
        for (const u of p.rows[r].cards) {
          if (isNonHeroUnit(CARD_BY_ID[u.cardId])) units.push(u.uid)
        }
      }
      if (units.length > 0) {
        const chosen = units[randomInt(units.length)]
        keepMap.set(p.seat, chosen)
        pushEvent(state, { kind: 'faction_monsters', seat: p.seat, sfx: 'muster' })
      }
    }
  }

  // Clear weather & board, collect Avengers
  for (const w of state.weather) {
    if (w.ownerSeat) sendToGrave(playerOf(state, w.ownerSeat), { uid: w.uid, cardId: w.cardId })
  }
  state.weather = []

  const avengersToSpawn = []
  for (const p of [p1, p2]) {
    const keepUid = keepMap.get(p.seat)
    p.passed = false
    p.revealedOppHand = []
    for (const r of ROWS) {
      const rowState = p.rows[r]
      const kept = []
      for (const inst of rowState.cards) {
        if (inst.uid === keepUid) {
          kept.push(inst)
        } else {
          sendToGrave(p, inst)
          const c = CARD_BY_ID[inst.cardId]
          if (c?.abilities.includes('avenger') || c?.abilities.includes('avenger_kambi')) {
            avengersToSpawn.push({ seat: p.seat, inst })
          }
        }
      }
      rowState.cards = kept
      if (rowState.special) {
        sendToGrave(p, rowState.special)
        rowState.special = null
      }
      rowState.leaderHorn = false
      rowState.mardroeme = false
    }
  }

  for (const item of avengersToSpawn) {
    triggerAvengerIfAny(state, item.seat, item.inst)
  }

  // Northern Realms passive: winner draws 1 card
  if (winner !== 0) {
    const wp = playerOf(state, winner)
    if (wp.faction === 'realms') {
      if (drawCards(wp, 1) > 0) pushEvent(state, { kind: 'faction_realms', seat: winner, sfx: 'draw' })
    }
  }

  // Skellige passive: at start of Round 3, place 2 random non-hero units from graveyard
  if (state.round === 3) {
    for (const p of [p1, p2]) {
      if (p.faction !== 'skellige') continue
      let revived = 0
      for (let i = 0; i < 2; i++) {
        const pool = p.grave.filter((g) => isNonHeroUnit(CARD_BY_ID[g.cardId]))
        if (pool.length === 0) break
        const pick = pool[randomInt(pool.length)]
        p.grave.splice(
          p.grave.findIndex((g) => g.uid === pick.uid),
          1,
        )
        const rc = CARD_BY_ID[pick.cardId]
        const targetRow =
          rc.row === 'agile'
            ? bestAgileRow(p, pick, getActiveWeather(state.weather), {
                halfWeather: p.halfWeather,
                doubleSpyPower: state.globalFlags.doubleSpyPower,
              })
            : rc.row
        // Note: Skellige R3 revives units directly to row without interactive pending lock
        p.rows[targetRow].cards.push(pick)
        if (rc.abilities.includes('berserker')) transformBerserkersInRow(state, p.seat, targetRow)
        revived++
      }
      if (revived > 0) pushEvent(state, { kind: 'faction_skellige', seat: p.seat, count: revived, sfx: 'medic' })
    }
  }

  // Next round turn order: round winner starts; on draw alternate from firstPlayer
  state.turn = winner !== 0 ? winner : state.round % 2 === 0 ? otherSeat(state, state.firstPlayer) : state.firstPlayer
  pushEvent(state, { kind: 'round_start', round: state.round, seat: state.turn, sfx: 'round1_start' })
  return autoPassIfNeeded(state)
}
