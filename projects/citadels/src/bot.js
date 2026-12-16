import { randomInt } from 'node:crypto'
import { CHARACTER_MAP, cardInfo } from './data.js'

/**
 * 4 distinct AI personas derived deterministically from seat so multi-bot tables feel varied
 * without modifying server state or leaking private information.
 */
const PERSONAS = [
  {
    name: 'economist',
    roleBias: { 1: -0.5, 2: 1.0, 3: 0, 4: 1.5, 5: 0.5, 6: 2.2, 7: 0.5, 8: -0.5 },
    purpleWeight: 1.2,
    aggression: 0.85,
  },
  {
    name: 'aggressor',
    roleBias: { 1: 2.0, 2: 1.8, 3: 0.5, 4: 0, 5: 0, 6: -0.3, 7: 0.2, 8: 2.0 },
    purpleWeight: 0.95,
    aggression: 1.3,
  },
  {
    name: 'builder',
    roleBias: { 1: 0, 2: 0, 3: 1.4, 4: 0.5, 5: 1.0, 6: 0.8, 7: 2.2, 8: -0.4 },
    purpleWeight: 1.1,
    aggression: 0.9,
  },
  {
    name: 'balanced',
    roleBias: { 1: 0.4, 2: 0.4, 3: 0.4, 4: 0.6, 5: 0.6, 6: 0.6, 7: 0.6, 8: 0.4 },
    purpleWeight: 1.0,
    aggression: 1.0,
  },
]

function personaForSeat(seat) {
  return PERSONAS[Math.abs(seat) % PERSONAS.length]
}

/**
 * Controlled probabilistic selection: when #1 clearly dominates, pick #1;
 * when #1 and #2 are within `threshold`, pick #2 with 25% probability to prevent rote counter-play.
 */
function pickWithJitter(scored, threshold = 1.1) {
  if (!scored.length) return null
  scored.sort((a, b) => b.score - a.score)
  if (scored.length >= 2 && scored[0].score - scored[1].score < threshold) {
    return randomInt(4) === 0 ? scored[1].item : scored[0].item
  }
  return scored[0].item
}

function hasKey(city, key) {
  return city.some((b) => cardInfo(b.cardId).key === key)
}

function countColors(city) {
  const counts = { yellow: 0, blue: 0, green: 0, red: 0, purple: 0 }
  for (const b of city) counts[cardInfo(b.cardId).color]++
  return counts
}

function distinctColorCount(city, finalRound) {
  const set = new Set()
  let usableHaunted = false
  for (const b of city) {
    const info = cardInfo(b.cardId)
    if (info.key === 'haunted_quarter' && b.builtRound < finalRound) {
      usableHaunted = true
    } else {
      set.add(info.color)
    }
  }
  if (set.size >= 5) return 5
  return usableHaunted ? Math.min(5, set.size + 1) : set.size
}

function effectiveBuildCost(cityHasFactory, cardId) {
  const info = cardInfo(cardId)
  if (info.color === 'purple' && info.key !== 'factory' && cityHasFactory) {
    return Math.max(0, info.cost - 1)
  }
  return info.cost
}

function countTaxColor(city, color) {
  let n = 0
  for (const b of city) {
    const info = cardInfo(b.cardId)
    if (info.color === color || info.key === 'school_of_magic') n++
  }
  return n
}

function isLateGame(player, view) {
  if (view.finalRound) return true
  if (player.city.length >= view.targetDistricts - 2) return true
  return view.players.some((p) => p.city.length >= view.targetDistricts - 2)
}

/**
 * Evaluate a player's propensity to draft each character (using ONLY public info when hand is null).
 */
function scoreCharacterForPlayer(rank, player, hand, view, persona = null) {
  const city = player.city
  const handCount = hand ? hand.length : player.handCount
  const distLeft = Math.max(0, view.targetDistricts - city.length)
  const nearEnd = distLeft <= 2
  const oneAway = distLeft <= 1
  const opponents = view.players.filter((p) => p.seat !== player.seat)
  const maxOppCity = Math.max(0, ...opponents.map((p) => p.city.length))
  const oppNearEnd = maxOppCity >= view.targetDistricts - 1
  const hasStatue = hasKey(city, 'statue')
  const hasTreasury = hasKey(city, 'imperial_treasury')
  const hasMapRoom = hasKey(city, 'map_room')
  const hasLibrary = hasKey(city, 'library')

  let score = 10
  if (rank === 1) {
    // Assassin: strong when protecting a lead, holding lots of gold, or stopping a 1-away rival
    score += (oneAway ? 8 : nearEnd ? 4.5 : 1.5) + (oppNearEnd ? 7 : 0) + (player.gold >= 6 ? 4.5 : 0)
  } else if (rank === 2) {
    // Thief: scales with opponent gold & own poverty
    const sortedGold = opponents.map((o) => o.gold).sort((a, b) => b - a)
    const topGold = sortedGold[0] ?? 0
    const avgTop2 = ((sortedGold[0] ?? 0) + (sortedGold[1] ?? topGold)) / 2
    score += avgTop2 * 1.85 + (player.gold <= 2 ? 3.5 : 0) - (view.finalRound ? 2 : 0)
  } else if (rank === 3) {
    // Magician: strong when low on cards vs rich-hand opponent, or with Map Room
    const maxOppHand = Math.max(0, ...opponents.map((o) => o.handCount))
    score += Math.max(0, maxOppHand - handCount) * 3.6 + (handCount <= 1 ? 8 : 0) + (hasMapRoom && maxOppHand > handCount ? 3 : 0)
  } else if (rank === 4) {
    // King: Yellow tax + Crown tempo; HUGE priority when holding Statue!
    score += countTaxColor(city, 'yellow') * 3.4 + (hasStatue ? (nearEnd ? 15 : 10) : 3.5)
    if (view.crownSeat !== player.seat && nearEnd) score += 2.5
  } else if (rank === 5) {
    // Bishop: Blue tax + Warlord immunity when near completion or ahead
    score += countTaxColor(city, 'blue') * 3.4 + (oneAway ? 8.5 : nearEnd ? 5.5 : 1.2)
    if (city.length >= maxOppCity && city.length >= 4) score += 2.5
  } else if (rank === 6) {
    // Merchant: reliable +1 gold + Green tax + Imperial Treasury synergy
    score += 4.6 + countTaxColor(city, 'green') * 3.4 + (player.gold <= 3 ? 3 : 0) + (hasTreasury ? 2.5 : 0)
  } else if (rank === 7) {
    // Architect: explosive multi-build finish or card refill
    score += (player.gold >= 5 ? 7.5 : 2) + (handCount <= 2 ? 4.5 : 1)
    if (nearEnd && player.gold >= 4) score += 8
    if (oneAway && player.gold >= 3) score += 4
    if (hasMapRoom) score += 3.5
    if (hasLibrary) score += 1.5
  } else if (rank === 8) {
    // Warlord: Red tax + late-game disruption & highest tiebreak rank in final round!
    score += countTaxColor(city, 'red') * 3.4 + (oppNearEnd ? 7.5 : maxOppCity >= view.targetDistricts - 2 ? 4 : 1)
    if (view.finalRound || nearEnd) score += 2.2
  }

  // Own-hand awareness when drafting for self
  if (hand && hand.length > 0) {
    const cheapCount = hand.filter((id) => cardInfo(id).cost <= 3).length
    if (rank === 7 && cheapCount >= 2 && player.gold >= 4) score += 3.5
    const chColor = CHARACTER_MAP[rank]?.color
    if (chColor && hand.some((id) => cardInfo(id).color === chColor && cardInfo(id).cost <= player.gold + 2)) {
      score += 1.8
    }
  }

  if (persona) score += persona.roleBias[rank] ?? 0
  return score
}

/**
 * Normalized probability distribution of which role in `candidates` an opponent is likely holding.
 */
function estimateOpponentRoleProbs(opp, candidates, view) {
  const weights = candidates.map((r) => ({ r, s: scoreCharacterForPlayer(r, opp, null, view) }))
  const maxS = Math.max(...weights.map((w) => w.s))
  const exps = weights.map((w) => ({ r: w.r, e: Math.exp((w.s - maxS) / 4.2) }))
  const sum = exps.reduce((acc, x) => acc + x.e, 0) || 1
  const probs = new Map()
  for (const x of exps) probs.set(x.r, x.e / sum)
  return probs
}

/**
 * Evaluate a single card's standalone keep/discard desirability.
 */
function cardValueForPlayer(cardId, player, view, persona) {
  const info = cardInfo(cardId)
  const existingColors = new Set(player.city.map((b) => cardInfo(b.cardId).color))
  const late = isLateGame(player, view)
  const pMult = persona?.purpleWeight ?? 1

  let val = info.cost * 2.5
  if (!existingColors.has(info.color)) val += 4.2

  if (info.color === 'purple') {
    let pVal = 0
    if (info.key === 'dragon_gate') pVal += 5.5
    else if (info.key === 'statue') pVal += view.crownSeat === player.seat ? 9.5 : 4.5
    else if (info.key === 'imperial_treasury') pVal += player.gold >= 4 ? 6.5 : 3.5
    else if (info.key === 'map_room') pVal += player.handCount >= 3 ? 6.0 : 3.5
    else if (info.key === 'wishing_well') {
      const purples = player.city.filter((b) => cardInfo(b.cardId).color === 'purple').length
      pVal += purples * 2.6 + 2.5
    } else if (info.key === 'haunted_quarter') {
      // Haunted Quarter is useless for color bonus if built on the final round!
      pVal += view.finalRound ? -1.5 : 5.5
    } else if (['library', 'factory', 'laboratory', 'smithy', 'school_of_magic', 'keep', 'quarry'].includes(info.key)) {
      pVal += late ? 2.0 : 5.8
    } else if (info.key === 'thieves_den') {
      pVal += 4.2
    }
    val += pVal * pMult
    if (hasKey(player.city, 'wishing_well')) val += 2.6
    if (hasKey(player.city, 'factory') && info.key !== 'factory') val += 2.2
  }

  if (player.city.length >= view.targetDistricts - 1) {
    // When 1 away from finishing, affordable cards are hugely more valuable than unaffordable 6-cost cards
    val += info.cost <= player.gold + 2 ? 12 : -4
  }
  return val
}

/**
 * Exact 1..buildsLeft subset knapsack planner (hand <= ~10 cards => tiny search space, < 2ms).
 * Handles Factory ordering (-1 gold on subsequent purples), Quarry duplicates, Thieves' Den card-for-gold
 * payment, 5-color completion (+3), and first-completer (+4) rush detection.
 */
function planBestBuildSequence(mePlayer, hand, buildsLeft, view, persona, taxColor = null) {
  if (buildsLeft <= 0 || !hand.length) return null

  const baseKeys = new Set(mePlayer.city.map((b) => cardInfo(b.cardId).key))
  const baseHasQuarry = hasKey(mePlayer.city, 'quarry')
  const baseHasFactory = hasKey(mePlayer.city, 'factory')
  const baseHasWishingWell = hasKey(mePlayer.city, 'wishing_well')
  const baseHasTreasury = hasKey(mePlayer.city, 'imperial_treasury')
  const baseHasMapRoom = hasKey(mePlayer.city, 'map_room')
  const baseDistinct = distinctColorCount(mePlayer.city, view.round + 1)
  const late = isLateGame(mePlayer, view)
  const maxK = Math.min(buildsLeft, hand.length, 3)

  // Generate candidate combinations of size 1..maxK
  const combos = []
  const n = hand.length
  for (let i = 0; i < n; i++) {
    combos.push([hand[i]])
    if (maxK >= 2) {
      for (let j = i + 1; j < n; j++) {
        combos.push([hand[i], hand[j]])
        if (maxK >= 3) {
          for (let k = j + 1; k < n; k++) {
            combos.push([hand[i], hand[j], hand[k]])
          }
        }
      }
    }
  }

  let bestPlan = null
  let bestScore = -Infinity

  for (const rawCombo of combos) {
    // Order combo optimally:
    // 1. Quarry first (enables duplicate in same turn)
    // 2. Factory before other purples (saves 1 gold!)
    // 3. Matching taxColor early if tax not yet collected
    const ordered = [...rawCombo].sort((a, b) => {
      const ia = cardInfo(a)
      const ib = cardInfo(b)
      const prio = (info) => {
        if (info.key === 'quarry') return 0
        if (info.key === 'factory') return 1
        if (taxColor && (info.color === taxColor || info.key === 'school_of_magic')) return 2
        if (info.key === 'thieves_den') return 4
        return 3
      }
      return prio(ia) - prio(ib) || ia.cost - ib.cost
    })

    // Simulate legality & compute minimum gold/discard cost
    const simKeys = new Set(baseKeys)
    let simQuarry = baseHasQuarry
    let simFactory = baseHasFactory
    let goldLeft = mePlayer.gold
    let legal = true
    const comboSet = new Set(ordered)
    const spareHand = hand.filter((id) => !comboSet.has(id))
    let denDiscards = []

    for (const id of ordered) {
      const info = cardInfo(id)
      if (simKeys.has(info.key) && !simQuarry) {
        legal = false
        break
      }
      const effCost = effectiveBuildCost(simFactory, id)
      if (info.key === 'thieves_den') {
        if (goldLeft + spareHand.length < effCost) {
          legal = false
          break
        }
        // Choose how many cards to discard vs gold to spend
        // If we have Imperial Treasury late, spending spare junk cards beats spending gold!
        const minDiscards = Math.max(0, effCost - goldLeft)
        const rankedSpare = [...spareHand].sort((a, b) => {
          const aDup = simKeys.has(cardInfo(a).key) && !simQuarry ? -12 : 0
          const bDup = simKeys.has(cardInfo(b).key) && !simQuarry ? -12 : 0
          return aDup + cardInfo(a).cost - (bDup + cardInfo(b).cost)
        })
        let desiredDiscards = minDiscards
        if (baseHasTreasury && late && !baseHasMapRoom) {
          // Preserve gold for Imperial Treasury by discarding redundant/cheap cards
          const expendable = rankedSpare.filter((id2) => simKeys.has(cardInfo(id2).key) || cardInfo(id2).cost <= 2).length
          desiredDiscards = Math.min(effCost, Math.max(minDiscards, expendable))
        }
        denDiscards = rankedSpare.slice(0, desiredDiscards)
        goldLeft -= effCost - denDiscards.length
      } else {
        if (goldLeft < effCost) {
          legal = false
          break
        }
        goldLeft -= effCost
      }
      simKeys.add(info.key)
      if (info.key === 'quarry') simQuarry = true
      if (info.key === 'factory') simFactory = true
    }

    if (!legal) continue

    // Score this feasible build sequence
    const finalCityCount = mePlayer.city.length + ordered.length
    const triggersEnd = finalCityCount >= view.targetDistricts
    const simFinalRound = view.finalRound || triggersEnd
    const simCity = [
      ...mePlayer.city,
      ...ordered.map((cardId) => ({ cardId, builtRound: view.round })),
    ]
    const newDistinct = distinctColorCount(simCity, simFinalRound ? view.round : view.round + 1)

    let score = 0
    for (const id of ordered) {
      const info = cardInfo(id)
      score += cardValueForPlayer(id, mePlayer, view, persona)
      if (taxColor && (info.color === taxColor || info.key === 'school_of_magic')) {
        score += 2.2
      }
      if (baseHasWishingWell && info.color === 'purple') score += 2.6
    }

    // Bonus for building multiple districts in one turn & color completion
    score += (ordered.length - 1) * 3.5
    if (newDistinct > baseDistinct) {
      score += (newDistinct - baseDistinct) * 3.2
      if (newDistinct === 5 && baseDistinct < 5) score += 11
    }

    // Huge bonus for closing out the game as First Completer (+4) or Same-Round Completer (+2)
    if (triggersEnd) {
      if (view.firstCompleter === null) score += 28
      else if (mePlayer.city.length < view.targetDistricts) score += 14
    }

    // Account for late-game Imperial Treasury / Map Room opportunity cost
    const goldSpent = mePlayer.gold - goldLeft
    if (baseHasTreasury && late) score -= goldSpent * 1.4
    if (baseHasMapRoom && late) score -= (ordered.length + denDiscards.length) * 1.4
    score -= denDiscards.length * 1.6

    if (score > bestScore) {
      bestScore = score
      const firstId = ordered[0]
      bestPlan = {
        ordered,
        firstAction:
          cardInfo(firstId).key === 'thieves_den' && denDiscards.length > 0
            ? { type: 'build', cardId: firstId, discardIds: denDiscards }
            : { type: 'build', cardId: firstId },
        score,
        triggersEnd,
      }
    }
  }

  return bestPlan
}

/**
 * Evaluate Warlord destruction targets using public city state (breaking 5-color, key purples, stalling leader).
 */
function pickBestWarlordTarget(mePlayer, opponents, view, persona) {
  const bishopRevealedSeat = view.revealedCharacters.find((r) => r.character === 5 && !r.dead)?.seat ?? null
  const hasTreasury = hasKey(mePlayer.city, 'imperial_treasury')
  const late = isLateGame(mePlayer, view)
  const agg = persona?.aggression ?? 1.0

  let best = null
  let bestNet = 0

  for (const opp of opponents) {
    if (opp.city.length === 0 || opp.city.length >= view.targetDistricts || opp.seat === bishopRevealedSeat) {
      continue
    }
    const oppColors = countColors(opp.city)
    const oppDistinct = distinctColorCount(opp.city, view.finalRound ? view.round : view.round + 1)
    const distLeft = view.targetDistricts - opp.city.length

    for (const built of opp.city) {
      const info = cardInfo(built.cardId)
      if (info.key === 'keep') continue
      const destroyCost = Math.max(0, info.cost - 1)
      if (destroyCost > mePlayer.gold) continue

      let value = info.cost * 1.9
      // Urgency to stall opponent close to completing city
      if (distLeft === 1) value += 13
      else if (distLeft === 2) value += 6.5
      else if (opp.city.length >= 4) value += 2.5

      // Breaking opponent's 5-color set (-3 pts)
      if (oppDistinct === 5 && oppColors[info.color] === 1) {
        value += 8.5
      }

      // High-value unique purple disruption
      if (info.color === 'purple') {
        if (info.key === 'statue' && view.crownSeat === opp.seat) value += 11
        else if (info.key === 'dragon_gate') value += 6.5
        else if (['library', 'factory', 'laboratory', 'imperial_treasury', 'map_room', 'wishing_well'].includes(info.key)) {
          value += 6.0
        } else {
          value += 3.0
        }
      }

      // Opportunity cost of spending gold (much higher when holding Imperial Treasury late!)
      const goldCostPenalty = destroyCost * (hasTreasury && late ? 4.8 : 2.55)
      const net = value * agg - goldCostPenalty

      // Always take a free (0-gold) destroy; otherwise require positive strategic net gain
      const effectiveNet = destroyCost === 0 ? Math.max(net, 1.5) : net
      if (effectiveNet > bestNet) {
        bestNet = effectiveNet
        best = { targetSeat: opp.seat, cardId: built.cardId }
      }
    }
  }

  return best
}

export function decideBotAction(view, seat) {
  if (view.phase === 'finished' || view.activeSeat !== seat || !view.me) return null
  const mePlayer = view.players.find((p) => p.seat === seat)
  if (!mePlayer) return null

  const persona = personaForSeat(seat)
  const opponents = view.players.filter((p) => p.seat !== seat)

  // 1. Draft pick
  if (view.phase === 'draft_pick') {
    const options = view.draftStep?.options ?? []
    if (!options.length) return null
    const scored = options.map((rank) => ({
      item: rank,
      score: scoreCharacterForPlayer(rank, mePlayer, view.me.hand, view, persona),
    }))
    return { type: 'draft_pick', character: pickWithJitter(scored, 1.1) }
  }

  // 2. Draft strategic facedown discard (2-player mode) — deny opponent's best character
  if (view.phase === 'draft_discard') {
    const options = view.draftStep?.options ?? []
    if (!options.length) return null
    const opp = opponents[0]
    const scored = options.map((rank) => ({
      item: rank,
      score: opp ? scoreCharacterForPlayer(rank, opp, null, view) : rank,
    }))
    return { type: 'draft_discard', character: pickWithJitter(scored, 0.9) }
  }

  // 3. Resource step (forward-looking: considers character bonus gold/cards & build feasibility)
  if (view.phase === 'turn_resource') {
    if (view.deckCount === 0) return { type: 'take_gold' }
    const rank = view.turn?.character
    const hasLib = hasKey(mePlayer.city, 'library')
    const hasMapRoom = hasKey(mePlayer.city, 'map_room')
    const hasTreasury = hasKey(mePlayer.city, 'imperial_treasury')
    const late = isLateGame(mePlayer, view)

    const bonusGold = (rank === 6 ? 1 : 0) + (CHARACTER_MAP[rank]?.color ? countTaxColor(mePlayer.city, CHARACTER_MAP[rank].color) : 0)
    const projectedGoldIfTakeGold = mePlayer.gold + 2 + bonusGold
    const projectedGoldIfDraw = mePlayer.gold + bonusGold

    const planIfGold = planBestBuildSequence(
      { ...mePlayer, gold: projectedGoldIfTakeGold },
      view.me.hand,
      rank === 7 ? 3 : 1,
      view,
      persona,
    )
    const planIfDrawNow = planBestBuildSequence(
      { ...mePlayer, gold: projectedGoldIfDraw },
      view.me.hand,
      rank === 7 ? 3 : 1,
      view,
      persona,
    )

    // Architect already gets +2 cards after resource step, so strongly prefer gold unless hand is empty & already rich
    if (rank === 7) {
      if (view.me.hand.length === 0 && mePlayer.gold >= 6) return { type: 'draw_cards' }
      return { type: 'take_gold' }
    }

    // If taking gold directly enables closing the game, ALWAYS take gold!
    if (planIfGold?.triggersEnd && !planIfDrawNow?.triggersEnd) return { type: 'take_gold' }
    // Library draws 2 and keeps both -> huge value unless starving for gold
    if (hasLib && view.me.hand.length <= 5 && (mePlayer.gold >= 2 || hasMapRoom)) return { type: 'draw_cards' }
    // Empty hand -> draw cards (unless holding Imperial Treasury on the final round)
    if (view.me.hand.length === 0) return hasTreasury && view.finalRound ? { type: 'take_gold' } : { type: 'draw_cards' }
    // If nothing in hand is buildable even with +2 gold (e.g. all duplicates or too expensive), draw cards
    if (!planIfGold && mePlayer.gold >= 3) return { type: 'draw_cards' }
    // Map Room late-game card accumulation if gold is sufficient
    if (hasMapRoom && late && mePlayer.gold >= 4 && !planIfGold?.triggersEnd) return { type: 'draw_cards' }
    // Low hand and decent gold
    if (view.me.hand.length <= 1 && projectedGoldIfDraw >= 3 && !planIfGold) return { type: 'draw_cards' }

    return { type: 'take_gold' }
  }

  // 4. Pick 1 of drawn cards
  if (view.phase === 'turn_pick_card') {
    const opts = view.turn?.drawnOptions ?? []
    if (!opts.length) return null
    const existingKeys = new Set(mePlayer.city.map((b) => cardInfo(b.cardId).key))
    const hasQuarry = hasKey(mePlayer.city, 'quarry')
    let best = opts[0]
    let bestVal = -Infinity
    for (const id of opts) {
      const info = cardInfo(id)
      const isDup = existingKeys.has(info.key) && !hasQuarry
      const val = cardValueForPlayer(id, mePlayer, view, persona) - (isDup ? 22 : 0)
      if (val > bestVal) {
        bestVal = val
        best = id
      }
    }
    return { type: 'keep_card', cardId: best }
  }

  // 5. Free actions phase
  if (view.phase === 'turn_actions' && view.turn) {
    const turn = view.turn
    const ch = CHARACTER_MAP[turn.character]
    const late = isLateGame(mePlayer, view)
    const hasTreasury = hasKey(mePlayer.city, 'imperial_treasury')
    const hasMapRoom = hasKey(mePlayer.city, 'map_room')

    // 5a. Assassin kill — joint probabilistic threat across all opponents
    if (turn.character === 1 && !turn.abilityUsed) {
      const exclude = new Set([1, ...view.faceupDiscards, ...view.me.characters])
      const candidates = [2, 3, 4, 5, 6, 7, 8].filter((r) => !exclude.has(r))
      const pool = candidates.length ? candidates : [2, 3, 4, 5, 6, 7, 8]

      const totalThreat = new Map(pool.map((r) => [r, 0]))
      for (const opp of opponents) {
        const probs = estimateOpponentRoleProbs(opp, pool, view)
        const distLeft = Math.max(0, view.targetDistricts - opp.city.length)
        const oppThreat =
          1 +
          opp.city.length * 1.4 +
          opp.gold * 0.45 +
          (distLeft === 1 ? 14 : distLeft === 2 ? 5.5 : 0) +
          (hasKey(opp.city, 'statue') ? 3 : 0)
        for (const r of pool) {
          let roleImpact = 1.0
          if (distLeft <= 1 && (r === 7 || r === 4 || r === 5)) roleImpact = 1.35
          totalThreat.set(r, totalThreat.get(r) + probs.get(r) * oppThreat * roleImpact)
        }
      }
      // Self-defense: if rich, weigh assassinating Thief (#2)
      if (totalThreat.has(2) && mePlayer.gold >= 6) {
        totalThreat.set(2, totalThreat.get(2) + mePlayer.gold * 0.65)
      }

      const scored = pool.map((r) => ({ item: r, score: totalThreat.get(r) }))
      return { type: 'assassin_kill', targetCharacter: pickWithJitter(scored, 0.8) }
    }

    // 5b. Thief steal — expected gold stolen across ALL opponents: Σ_opp P(opp picks r) * opp.gold
    if (turn.character === 2 && !turn.abilityUsed) {
      const exclude = new Set([1, 2, ...view.faceupDiscards, ...view.me.characters])
      if (view.assassinated) exclude.add(view.assassinated)
      const candidates = [3, 4, 5, 6, 7, 8].filter((r) => !exclude.has(r))
      const fallback = [3, 4, 5, 6, 7, 8].filter((r) => r !== view.assassinated && !view.faceupDiscards.includes(r))
      const pool = candidates.length ? candidates : fallback

      const expectedGold = new Map(pool.map((r) => [r, 0]))
      for (const opp of opponents) {
        const probs = estimateOpponentRoleProbs(opp, pool, view)
        // Slight weight (+0.3) even on 0-gold opponents so we still pick plausible roles if all have 0 gold
        const weight = opp.gold + 0.25
        for (const r of pool) {
          expectedGold.set(r, expectedGold.get(r) + probs.get(r) * weight)
        }
      }

      const scored = pool.map((r) => ({ item: r, score: expectedGold.get(r) }))
      return { type: 'thief_steal', targetCharacter: pickWithJitter(scored, 0.45) }
    }

    // 5c. Magician (Rank 3): Smart "Build-First-Then-Swap (0-for-N)" vs immediate Swap vs Redraw
    if (turn.character === 3 && !turn.abilityUsed) {
      const richestHandOpp = [...opponents].sort((a, b) => b.handCount - a.handCount)[0]
      const currentBuildPlan = planBestBuildSequence(mePlayer, view.me.hand, turn.buildsLeft, view, persona)

      // Classic pro move: if we can build right now AND swapping AFTER building nets strictly more cards
      // (especially emptying hand to 0 and swapping 0-for-N!), build FIRST!
      if (
        richestHandOpp &&
        richestHandOpp.handCount >= 2 &&
        currentBuildPlan &&
        view.me.hand.length - 1 < richestHandOpp.handCount
      ) {
        return currentBuildPlan.firstAction
      }

      // Otherwise swap if opponent has notably more cards (or our hand is empty & opponent has >= 1)
      if (
        richestHandOpp &&
        ((view.me.hand.length === 0 && richestHandOpp.handCount >= 1) ||
          richestHandOpp.handCount >= view.me.hand.length + 2 ||
          (view.me.hand.length === 1 && richestHandOpp.handCount >= 2 && !currentBuildPlan))
      ) {
        return { type: 'magician_swap', targetSeat: richestHandOpp.seat }
      }

      // Smart discard & redraw of junk cards (only when deck can replace them so Map Room doesn't lose cards)
      if (view.deckCount > 0 && view.me.hand.length > 0) {
        const existingKeys = new Set(mePlayer.city.map((b) => cardInfo(b.cardId).key))
        const hasQuarry = hasKey(mePlayer.city, 'quarry')
        const junk = view.me.hand.filter((id) => {
          const info = cardInfo(id)
          if (existingKeys.has(info.key) && !hasQuarry) return true
          if (info.key === 'haunted_quarter' && view.finalRound) return true
          if (info.cost >= 5 && mePlayer.gold <= 1 && !currentBuildPlan) return true
          return false
        })
        const safeJunk = junk.slice(0, view.deckCount)
        if (safeJunk.length > 0) {
          return { type: 'magician_redraw', cardIds: safeJunk }
        }
      }
    }

    // 5d. Smithy: pay 2 gold -> draw 3 cards (great when low on cards OR holding Map Room!)
    if (
      hasKey(mePlayer.city, 'smithy') &&
      !turn.smithyUsed &&
      mePlayer.gold >= 2 &&
      view.deckCount > 0
    ) {
      const wantForMapRoom = hasMapRoom && view.deckCount >= 3 && (!hasTreasury || view.finalRound)
      const wantForCards = mePlayer.gold >= 4 && view.me.hand.length <= 2
      if (wantForMapRoom || wantForCards) {
        return { type: 'use_smithy' }
      }
    }

    // 5e. Laboratory: discard 1 hand card -> +2 gold
    if (hasKey(mePlayer.city, 'laboratory') && !turn.labUsed && view.me.hand.length >= 1) {
      const existingKeys = new Set(mePlayer.city.map((b) => cardInfo(b.cardId).key))
      const hasQuarry = hasKey(mePlayer.city, 'quarry')
      const dupCard = view.me.hand.find((id) => existingKeys.has(cardInfo(id).key) && !hasQuarry)

      // Discard duplicate if not hurting Map Room final score (or if +2 gold nets more with Treasury / enables build)
      if (dupCard && (!hasMapRoom || hasTreasury || !view.finalRound)) {
        return { type: 'use_laboratory', cardId: dupCard }
      }

      // Discard lowest-value card if +2 gold enables a build or Imperial Treasury nets +2 gold vs -1 card!
      if (view.me.hand.length >= 2) {
        const rankedLowest = [...view.me.hand].sort(
          (a, b) => cardValueForPlayer(a, mePlayer, view, persona) - cardValueForPlayer(b, mePlayer, view, persona),
        )
        const sacrifice = rankedLowest[0]
        const planBefore = planBestBuildSequence(mePlayer, view.me.hand, turn.buildsLeft, view, persona)
        const remainingHand = view.me.hand.filter((id) => id !== sacrifice)
        const planAfter = planBestBuildSequence(
          { ...mePlayer, gold: mePlayer.gold + 2 },
          remainingHand,
          turn.buildsLeft,
          view,
          persona,
        )
        const unlocksBetterBuild =
          planAfter && (!planBefore || planAfter.score > planBefore.score + 4.5 || planAfter.triggersEnd)
        const treasuryProfit = hasTreasury && late && (!hasMapRoom || view.me.hand.length >= 2)
        if (unlocksBetterBuild || treasuryProfit || (mePlayer.gold <= 2 && view.me.hand.length >= 3 && !hasMapRoom)) {
          return { type: 'use_laboratory', cardId: sacrifice }
        }
      }
    }

    // 5f. Build vs Tax ordering:
    // If we have a buildable card matching our tax color, build it BEFORE collecting tax for +1 extra gold!
    const taxColor = ch.color && !turn.taxCollected ? ch.color : null
    const buildPlan = planBestBuildSequence(mePlayer, view.me.hand, turn.buildsLeft, view, persona, taxColor)

    if (taxColor) {
      const firstInfo = buildPlan ? cardInfo(buildPlan.firstAction.cardId) : null
      if (firstInfo && (firstInfo.color === taxColor || firstInfo.key === 'school_of_magic')) {
        return buildPlan.firstAction
      }
      if (countTaxColor(mePlayer.city, taxColor) > 0) {
        return { type: 'collect_tax' }
      }
    }

    // 5g. Execute optimal planned build (1..3 knapsack sequence, Factory-first, rush-finish aware)
    if (buildPlan) {
      return buildPlan.firstAction
    }

    // 5h. Warlord tactical destruction (after building so we know remaining gold budget)
    if (turn.character === 8 && !turn.abilityUsed) {
      const target = pickBestWarlordTarget(mePlayer, opponents, view, persona)
      if (target) {
        return { type: 'warlord_destroy', targetSeat: target.targetSeat, cardId: target.cardId }
      }
    }

    return { type: 'end_turn' }
  }

  return null
}
