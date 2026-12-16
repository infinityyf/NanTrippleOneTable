import { CHARACTER_MAP, cardInfo } from './data.js'

function hasKey(city, key) {
  return city.some((b) => cardInfo(b.cardId).key === key)
}

function effectiveBuildCost(city, cardId) {
  const info = cardInfo(cardId)
  let cost = info.cost
  if (info.color === 'purple' && info.key !== 'factory' && hasKey(city, 'factory')) {
    cost = Math.max(0, cost - 1)
  }
  return cost
}

function canBuildCard(player, hand, cardId) {
  const info = cardInfo(cardId)
  const dup = player.city.some((b) => cardInfo(b.cardId).key === info.key)
  if (dup && !hasKey(player.city, 'quarry')) return { ok: false }

  const cost = effectiveBuildCost(player.city, cardId)
  if (info.key === 'thieves_den') {
    const others = hand.filter((id) => id !== cardId)
    if (player.gold + others.length < cost) return { ok: false }
    // Prefer paying with gold first, then discard lowest-value / duplicate cards
    const needDiscard = Math.max(0, cost - player.gold)
    const rankedDiscards = [...others].sort((a, b) => {
      const aDup = player.city.some((c) => cardInfo(c.cardId).key === cardInfo(a).key) ? -10 : 0
      const bDup = player.city.some((c) => cardInfo(c.cardId).key === cardInfo(b).key) ? -10 : 0
      return aDup + cardInfo(a).cost - (bDup + cardInfo(b).cost)
    })
    return { ok: true, cost, discardIds: rankedDiscards.slice(0, needDiscard) }
  }

  if (player.gold < cost) return { ok: false }
  return { ok: true, cost, discardIds: [] }
}

function countTaxColor(city, color) {
  let n = 0
  for (const b of city) {
    const info = cardInfo(b.cardId)
    if (info.color === color || info.key === 'school_of_magic') n++
  }
  return n
}

function scoreCharacterForPlayer(rank, player, hand, view) {
  const city = player.city
  const handCount = hand ? hand.length : player.handCount
  const nearEnd = city.length >= view.targetDistricts - 2
  const maxOppCity = Math.max(
    0,
    ...view.players.filter((p) => p.seat !== player.seat).map((p) => p.city.length),
  )

  let score = 10
  if (rank === 1) {
    // Assassin: strong when rich, leading, or someone is near winning
    score += (nearEnd ? 7 : 2) + (maxOppCity >= view.targetDistricts - 1 ? 6 : 0) + (player.gold >= 5 ? 4 : 0)
  } else if (rank === 2) {
    // Thief: great when opponents hold lots of gold
    const oppGold = Math.max(0, ...view.players.filter((p) => p.seat !== player.seat).map((p) => p.gold))
    score += oppGold * 1.6 + (player.gold <= 2 ? 3 : 0)
  } else if (rank === 3) {
    // Magician: strong when low on cards while an opponent has many
    const maxOppHand = Math.max(0, ...view.players.filter((p) => p.seat !== player.seat).map((p) => p.handCount))
    score += Math.max(0, maxOppHand - handCount) * 3.5 + (handCount <= 1 ? 7 : 0)
  } else if (rank === 4) {
    // King: yellow tax + crown (especially valuable with Statue!)
    score += countTaxColor(city, 'yellow') * 3.2 + (hasKey(city, 'statue') ? 8 : 3.5)
  } else if (rank === 5) {
    // Bishop: blue tax + protection when ahead
    score += countTaxColor(city, 'blue') * 3.2 + (nearEnd ? 7 : 1.5)
  } else if (rank === 6) {
    // Merchant: reliable +1 gold + green tax
    score += 4.5 + countTaxColor(city, 'green') * 3.2 + (player.gold <= 3 ? 3 : 0)
  } else if (rank === 7) {
    // Architect: strong when rich or ready to rush finish
    score += (player.gold >= 5 ? 7 : 2) + (handCount <= 2 ? 4 : 1) + (nearEnd && player.gold >= 4 ? 6 : 0)
  } else if (rank === 8) {
    // Warlord: red tax + disruption if an opponent is close to finishing
    score += countTaxColor(city, 'red') * 3.2 + (maxOppCity >= view.targetDistricts - 2 ? 5 : 1)
  }
  return score
}

function cardBuildPriority(cardId, player, view) {
  const info = cardInfo(cardId)
  const existingColors = new Set(player.city.map((b) => cardInfo(b.cardId).color))
  let score = info.cost * 2.2
  // Reward completing distinct colors
  if (!existingColors.has(info.color)) score += 3.5
  // Reward strong purple utility early and scoring purples late
  if (info.color === 'purple') {
    if (['library', 'factory', 'laboratory', 'smithy', 'school_of_magic', 'keep'].includes(info.key)) {
      score += player.city.length <= 4 ? 5 : 2
    }
    if (info.key === 'dragon_gate') score += 4
    if (info.key === 'statue' && view.crownSeat === player.seat) score += 6
    if (info.key === 'haunted_quarter' && !view.finalRound) score += 4
  }
  // If 1 away from finishing, strongly prefer cheap buildable cards to close out!
  if (player.city.length >= view.targetDistricts - 1) {
    score += 12
  }
  return score
}

export function decideBotAction(view, seat) {
  if (view.phase === 'finished' || view.activeSeat !== seat || !view.me) return null
  const mePlayer = view.players.find((p) => p.seat === seat)
  if (!mePlayer) return null

  // 1. Draft pick
  if (view.phase === 'draft_pick') {
    const options = view.draftStep?.options ?? []
    if (!options.length) return null
    let best = options[0]
    let bestScore = -Infinity
    for (const rank of options) {
      const s = scoreCharacterForPlayer(rank, mePlayer, view.me.hand, view)
      if (s > bestScore) {
        bestScore = s
        best = rank
      }
    }
    return { type: 'draft_pick', character: best }
  }

  // 2. Draft strategic discard (2-player mode) — deny opponent's strongest role
  if (view.phase === 'draft_discard') {
    const options = view.draftStep?.options ?? []
    if (!options.length) return null
    const opp = view.players.find((p) => p.seat !== seat)
    let worstForOpp = options[0]
    let maxOppScore = -Infinity
    for (const rank of options) {
      const s = opp ? scoreCharacterForPlayer(rank, opp, null, view) : rank
      if (s > maxOppScore) {
        maxOppScore = s
        worstForOpp = rank
      }
    }
    return { type: 'draft_discard', character: worstForOpp }
  }

  // 3. Resource step
  if (view.phase === 'turn_resource') {
    if (view.deckCount === 0) return { type: 'take_gold' }
    const hasLib = hasKey(mePlayer.city, 'library')
    const buildableNow = view.me.hand.some((id) => canBuildCard(mePlayer, view.me.hand, id).ok)
    if (hasLib && view.me.hand.length <= 5) return { type: 'draw_cards' }
    if (view.me.hand.length === 0) return { type: 'draw_cards' }
    if (!buildableNow && mePlayer.gold >= 4) return { type: 'draw_cards' }
    if (view.me.hand.length <= 1 && mePlayer.gold >= 3) return { type: 'draw_cards' }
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
      const val = cardBuildPriority(id, mePlayer, view) - (isDup ? 20 : 0)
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
    const opponents = view.players.filter((p) => p.seat !== seat)

    // 5a. Assassin kill
    if (turn.character === 1 && !turn.abilityUsed) {
      const exclude = new Set([1, ...view.faceupDiscards, ...view.me.characters])
      const candidates = [2, 3, 4, 5, 6, 7, 8].filter((r) => !exclude.has(r))
      const pool = candidates.length ? candidates : [2, 3, 4, 5, 6, 7, 8]
      // Predict the strongest character for the leading opponent
      const leader = [...opponents].sort((a, b) => b.city.length - a.city.length || b.gold - a.gold)[0]
      let target = pool[0]
      let bestScore = -Infinity
      for (const r of pool) {
        const s = leader ? scoreCharacterForPlayer(r, leader, null, view) : r
        if (s > bestScore) {
          bestScore = s
          target = r
        }
      }
      return { type: 'assassin_kill', targetCharacter: target }
    }

    // 5b. Thief steal
    if (turn.character === 2 && !turn.abilityUsed) {
      const exclude = new Set([1, 2, ...view.faceupDiscards, ...view.me.characters])
      if (view.assassinated) exclude.add(view.assassinated)
      const candidates = [3, 4, 5, 6, 7, 8].filter((r) => !exclude.has(r))
      const fallback = [3, 4, 5, 6, 7, 8].filter((r) => r !== view.assassinated)
      const pool = candidates.length ? candidates : fallback
      // Prefer Architect / Merchant / King / Warlord held by richest opponent
      const richest = [...opponents].sort((a, b) => b.gold - a.gold)[0]
      let target = pool[0]
      let bestScore = -Infinity
      for (const r of pool) {
        const s = (richest ? scoreCharacterForPlayer(r, richest, null, view) : 0) + (r === 6 || r === 7 ? 3 : 0)
        if (s > bestScore) {
          bestScore = s
          target = r
        }
      }
      return { type: 'thief_steal', targetCharacter: target }
    }

    // 5c. Magician swap or redraw before building
    if (turn.character === 3 && !turn.abilityUsed) {
      const richestHandOpp = [...opponents].sort((a, b) => b.handCount - a.handCount)[0]
      if (richestHandOpp && richestHandOpp.handCount >= view.me.hand.length + 2) {
        return { type: 'magician_swap', targetSeat: richestHandOpp.seat }
      }
      if (view.deckCount > 0 && view.me.hand.length > 0) {
        const existingKeys = new Set(mePlayer.city.map((b) => cardInfo(b.cardId).key))
        const hasQuarry = hasKey(mePlayer.city, 'quarry')
        const junk = view.me.hand.filter((id) => {
          const info = cardInfo(id)
          return (existingKeys.has(info.key) && !hasQuarry) || (info.cost >= 5 && mePlayer.gold <= 1)
        })
        if (junk.length > 0) {
          return { type: 'magician_redraw', cardIds: junk }
        }
      }
    }

    // 5d. Smithy if low on cards & affordable
    if (hasKey(mePlayer.city, 'smithy') && !turn.smithyUsed && mePlayer.gold >= 4 && view.me.hand.length <= 2 && view.deckCount > 0) {
      return { type: 'use_smithy' }
    }

    // 5e. Laboratory: discard duplicate or unbuildable card for 2 gold
    if (hasKey(mePlayer.city, 'laboratory') && !turn.labUsed && view.me.hand.length >= 2) {
      const existingKeys = new Set(mePlayer.city.map((b) => cardInfo(b.cardId).key))
      const hasQuarry = hasKey(mePlayer.city, 'quarry')
      const dupCard = view.me.hand.find((id) => existingKeys.has(cardInfo(id).key) && !hasQuarry)
      if (dupCard) return { type: 'use_laboratory', cardId: dupCard }
      if (mePlayer.gold <= 2 && view.me.hand.length >= 3) {
        const cheapest = [...view.me.hand].sort((a, b) => cardInfo(a).cost - cardInfo(b).cost)[0]
        return { type: 'use_laboratory', cardId: cheapest }
      }
    }

    // 5f. Build vs Tax ordering:
    // If we can build a card matching our tax color right now, build it FIRST to earn +1 more tax!
    const buildables = view.me.hand
      .map((id) => ({ id, check: canBuildCard(mePlayer, view.me.hand, id) }))
      .filter((x) => x.check.ok)

    if (ch.color && !turn.taxCollected) {
      const matchingColorBuildable = buildables.find((b) => {
        const info = cardInfo(b.id)
        return info.color === ch.color || info.key === 'school_of_magic'
      })
      if (matchingColorBuildable && turn.buildsLeft > 0) {
        const payload = { type: 'build', cardId: matchingColorBuildable.id }
        if (matchingColorBuildable.check.discardIds.length) {
          payload.discardIds = matchingColorBuildable.check.discardIds
        }
        return payload
      }
      // Otherwise collect tax first so we have more gold to build!
      if (countTaxColor(mePlayer.city, ch.color) > 0) {
        return { type: 'collect_tax' }
      }
    }

    // 5g. Build best affordable district
    if (turn.buildsLeft > 0 && buildables.length > 0) {
      buildables.sort(
        (a, b) => cardBuildPriority(b.id, mePlayer, view) - cardBuildPriority(a.id, mePlayer, view),
      )
      const chosen = buildables[0]
      const payload = { type: 'build', cardId: chosen.id }
      if (chosen.check.discardIds.length) payload.discardIds = chosen.check.discardIds
      return payload
    }

    // 5h. Warlord destroy: target leading opponent's affordable district (never Keep, never complete city, never alive Bishop)
    if (turn.character === 8 && !turn.abilityUsed) {
      const bishopRevealedSeat = view.revealedCharacters.find((r) => r.character === 5 && !r.dead)?.seat ?? null
      const targets = opponents
        .filter((p) => p.city.length > 0 && p.city.length < view.targetDistricts && p.seat !== bishopRevealedSeat)
        .sort((a, b) => b.city.length - a.city.length)

      for (const opp of targets) {
        // Pick cheapest high-impact target (cost 1 free destroy is always great!)
        const destroyable = opp.city
          .map((b) => ({ cardId: b.cardId, info: cardInfo(b.cardId), destroyCost: Math.max(0, cardInfo(b.cardId).cost - 1) }))
          .filter((x) => x.info.key !== 'keep' && x.destroyCost <= mePlayer.gold)
          .sort((a, b) => a.destroyCost - b.destroyCost)

        if (destroyable.length > 0) {
          const pick = destroyable[0]
          // Always destroy if free (0 gold), or if opponent is close to winning and cost <= 2
          if (pick.destroyCost === 0 || (opp.city.length >= view.targetDistricts - 2 && pick.destroyCost <= 2)) {
            return { type: 'warlord_destroy', targetSeat: opp.seat, cardId: pick.cardId }
          }
        }
      }
    }

    return { type: 'end_turn' }
  }

  return null
}
