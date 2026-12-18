import { CARD_BY_ID, PASSIVE_LEADERS, PREMADE_DECKS, ROWS, isHeroCard, isUnitCard, musterKey } from './cards.js'
import { calcRowScores, getActiveWeather, isNonHeroUnit } from './score.js'

function hasActiveLeader(p) {
  if (!p || p.leaderUsed || p.leaderDisabled || p.leaderId === null) return false
  const ab = CARD_BY_ID[p.leaderId]?.abilities[0]
  return Boolean(ab && !PASSIVE_LEADERS.has(ab))
}

function weatherFlagsFromView(weather) {
  return getActiveWeather(weather || [])
}

function estimatePlayValue(view, me, opp, inst) {
  const c = CARD_BY_ID[inst.cardId]
  if (!c) return { score: -999 }
  const weatherFlags = weatherFlagsFromView(view.weather)
  const myFlags = { halfWeather: me.halfWeather, doubleSpyPower: view.doubleSpyPower }
  const oppFlags = { halfWeather: opp.halfWeather, doubleSpyPower: view.doubleSpyPower }

  // Weather cards
  if (c.row === 'weather') {
    if (c.abilities.includes('clear')) {
      if (!view.weather.length) return { score: -50 }
      const beforeMy = me.total
      const beforeOpp = opp.total
      const clearFlags = { frost: false, fog: false, rain: false }
      let afterMy = 0
      let afterOpp = 0
      for (const r of ROWS) {
        afterMy += calcRowScores(r, me.rows[r], clearFlags, myFlags).total
        afterOpp += calcRowScores(r, opp.rows[r], clearFlags, oppFlags).total
      }
      const swing = afterMy - beforeMy - (afterOpp - beforeOpp)
      return { score: swing > 3 ? swing + 4 : -40, action: { type: 'play_card', uid: inst.uid } }
    }
    const nextFlags = { ...weatherFlags }
    if (c.abilities.includes('frost')) nextFlags.frost = true
    if (c.abilities.includes('fog') || c.abilities.includes('storm')) nextFlags.fog = true
    if (c.abilities.includes('rain') || c.abilities.includes('storm')) nextFlags.rain = true
    let afterMy = 0
    let afterOpp = 0
    for (const r of ROWS) {
      afterMy += calcRowScores(r, me.rows[r], nextFlags, myFlags).total
      afterOpp += calcRowScores(r, opp.rows[r], nextFlags, oppFlags).total
    }
    const swing = me.total - afterMy < opp.total - afterOpp ? opp.total - afterOpp - (me.total - afterMy) : -30
    return { score: swing > 4 ? swing + 2 : -35, action: { type: 'play_card', uid: inst.uid } }
  }

  // Special cards
  if (c.row === 'special') {
    if (c.abilities.includes('decoy')) {
      let bestTarget = null
      let bestVal = -999
      for (const r of ROWS) {
        for (const u of me.rows[r].cards) {
          const uc = CARD_BY_ID[u.cardId]
          if (!isNonHeroUnit(uc)) continue
          let val = 0
          if (uc.abilities.includes('spy')) val = 35
          else if (uc.abilities.includes('medic')) val = 18
          else if (uc.abilities.includes('scorch_c') || uc.abilities.includes('scorch_r') || uc.abilities.includes('scorch_s')) val = 14
          else if (opp.passed && me.total - (u.power ?? uc.strength) > opp.total) val = 6
          else val = -20
          if (val > bestVal) {
            bestVal = val
            bestTarget = u
          }
        }
      }
      if (!bestTarget || bestVal <= 0) return { score: -40 }
      return { score: bestVal, action: { type: 'play_card', uid: inst.uid, targetUid: bestTarget.uid } }
    }

    if (c.abilities.includes('scorch')) {
      let maxP = 0
      let myLoss = 0
      let oppLoss = 0
      for (const [side, pl] of [
        ['me', me],
        ['opp', opp],
      ]) {
        for (const r of ROWS) {
          for (const u of pl.rows[r].cards) {
            if (!isNonHeroUnit(CARD_BY_ID[u.cardId])) continue
            const pw = u.power ?? 0
            if (pw > maxP) {
              maxP = pw
              myLoss = side === 'me' ? pw : 0
              oppLoss = side === 'opp' ? pw : 0
            } else if (pw === maxP && pw > 0) {
              if (side === 'me') myLoss += pw
              else oppLoss += pw
            }
          }
        }
      }
      const net = oppLoss - myLoss
      return { score: net >= 6 ? net + 5 : -50, action: { type: 'play_card', uid: inst.uid } }
    }

    if (c.abilities.includes('horn') || c.abilities.includes('mardroeme')) {
      const isMardroeme = c.abilities.includes('mardroeme')
      let bestRow = null
      let bestGain = -1
      for (const r of ROWS) {
        if (me.rows[r].special) continue
        if (isMardroeme) {
          const bers = me.rows[r].cards.filter((u) => CARD_BY_ID[u.cardId]?.abilities.includes('berserker')).length
          const gain = bers * 10
          if (gain > bestGain) {
            bestGain = gain
            bestRow = r
          }
        } else {
          const before = me.rows[r].total
          const after = calcRowScores(r, { ...me.rows[r], special: inst }, weatherFlags, myFlags).total
          const gain = after - before
          if (gain > bestGain) {
            bestGain = gain
            bestRow = r
          }
        }
      }
      if (!bestRow || bestGain < 6) return { score: -30 }
      return { score: bestGain + 2, action: { type: 'play_card', uid: inst.uid, row: bestRow } }
    }
    return { score: -50 }
  }

  // Unit cards
  if (c.abilities.includes('spy')) {
    const spyPenalty = (view.doubleSpyPower ? c.strength * 2 : c.strength) * 0.6
    // Spies are huge early/mid game; avoid giving lethal if opponent already passed and we need to win now
    const bonus = me.gems === 1 && opp.passed ? 8 : 34
    return { score: bonus - spyPenalty, action: { type: 'play_card', uid: inst.uid } }
  }

  const candidateRows = c.row === 'agile' ? ['close', 'ranged'] : [c.row]
  let bestRow = candidateRows[0]
  let bestGain = -999
  for (const r of candidateRows) {
    const before = me.rows[r].total
    const after = calcRowScores(r, { ...me.rows[r], cards: [...me.rows[r].cards, inst] }, weatherFlags, myFlags).total
    const gain = after - before
    if (gain > bestGain) {
      bestGain = gain
      bestRow = r
    }
  }

  let score = bestGain
  if (c.abilities.includes('medic')) {
    const hasRevivable = me.grave.some((g) => isNonHeroUnit(CARD_BY_ID[g.cardId]))
    score += hasRevivable ? 14 : -4
  }
  if (c.abilities.includes('muster')) {
    score += 7
  }
  if (c.abilities.includes('scorch_c') && opp.rows.close.total >= 10) score += 12
  if (c.abilities.includes('scorch_r') && opp.rows.ranged.total >= 10) score += 12
  if (c.abilities.includes('scorch_s') && opp.rows.siege.total >= 10) score += 12
  if (c.abilities.includes('avenger') || c.abilities.includes('avenger_kambi')) score += 8

  // Slight preference for saving high heroes when already ahead
  if (isHeroCard(c) && me.gems === 2 && me.total > opp.total + 10) score -= 4

  return {
    score,
    action: c.row === 'agile' ? { type: 'play_card', uid: inst.uid, row: bestRow } : { type: 'play_card', uid: inst.uid },
  }
}

export function decideBotAction(view, seat) {
  const me = view.players[String(seat)]
  if (!me) return null
  const oppSeat = view.seats[0] === seat ? view.seats[1] : view.seats[0]
  const opp = view.players[String(oppSeat)]

  // 1. Deck selection (pick a balanced premade deck deterministically-varied by seat + round)
  if (view.phase === 'deck_select') {
    if (me.ready) return null
    const idx = (seat * 3 + (view.seats[0] + view.seats[1])) % PREMADE_DECKS.length
    return { type: 'submit_deck', premadeIndex: idx }
  }

  // 2. Coin flip (Scoia'tael perk)
  if (view.phase === 'coin_flip') {
    if (view.turn !== seat) return null
    // Usually going second is strong in Gwent!
    return { type: 'choose_first', firstSeat: oppSeat }
  }

  // 3. Mulligan (swap out duplicate muster cards or low vanilla units)
  if (view.phase === 'mulligan') {
    if (me.ready) return null
    if (me.mulligansLeft <= 0 || me.deckCount === 0) return { type: 'mulligan_done' }
    const musterSeen = new Map()
    let worst = null
    let worstPriority = 0
    for (const inst of me.hand) {
      const c = CARD_BY_ID[inst.cardId]
      if (!c) continue
      if (c.abilities.includes('muster') && !isHeroCard(c)) {
        const k = musterKey(c)
        musterSeen.set(k, (musterSeen.get(k) || 0) + 1)
        if (musterSeen.get(k) > 1 && 100 > worstPriority) {
          worstPriority = 100
          worst = inst
        }
      } else if (c.name === 'Roach' && 95 > worstPriority) {
        worstPriority = 95
        worst = inst
      } else if (isUnitCard(c) && !isHeroCard(c) && c.abilities.length === 0 && c.strength <= 3 && 50 - c.strength > worstPriority) {
        worstPriority = 50 - c.strength
        worst = inst
      }
    }
    if (worst) return { type: 'mulligan_swap', uid: worst.uid }
    return { type: 'mulligan_done' }
  }

  if (view.phase !== 'playing') return null

  // 4. Pending choice resolution
  if (view.pending) {
    if (view.pending.seat !== seat) return null
    const kind = view.pending.kind
    const opts = view.pending.options || []
    if (kind === 'agile_row') {
      const weatherFlags = weatherFlagsFromView(view.weather)
      const myFlags = { halfWeather: me.halfWeather, doubleSpyPower: view.doubleSpyPower }
      const cardInst = view.pending.card
      const gC = calcRowScores('close', { ...me.rows.close, cards: [...me.rows.close.cards, cardInst] }, weatherFlags, myFlags).total - me.rows.close.total
      const gR = calcRowScores('ranged', { ...me.rows.ranged, cards: [...me.rows.ranged.cards, cardInst] }, weatherFlags, myFlags).total - me.rows.ranged.total
      return { type: 'resolve_choice', row: gR > gC ? 'ranged' : 'close' }
    }
    if (kind === 'discard_for_deck') {
      const sorted = [...opts].sort((a, b) => (CARD_BY_ID[a.cardId]?.strength ?? 0) - (CARD_BY_ID[b.cardId]?.strength ?? 0))
      return { type: 'resolve_choice', uid: sorted[0].uid }
    }
    // Medic / grave / deck pick -> pick spy > medic > highest strength
    const rank = (u) => {
      const c = CARD_BY_ID[u.cardId]
      if (!c) return 0
      if (c.abilities.includes('spy')) return 200
      if (c.abilities.includes('medic')) return 150
      if (isHeroCard(c)) return 100 + c.strength
      return c.strength
    }
    const best = [...opts].sort((a, b) => rank(b) - rank(a))[0]
    if (!best) return null
    const bc = CARD_BY_ID[best.cardId]
    if (kind === 'medic' && bc?.row === 'agile') {
      return { type: 'resolve_choice', uid: best.uid, row: 'close' }
    }
    return { type: 'resolve_choice', uid: best.uid }
  }

  // 5. Normal turn
  if (view.turn !== seat || me.passed) return null

  // Should pass?
  const diff = me.total - opp.total
  const nilfLossTie = opp.faction === 'nilfgaard' && me.faction !== 'nilfgaard'
  const winningNow = diff > 0 || (diff === 0 && me.faction === 'nilfgaard' && opp.faction !== 'nilfgaard')
  const mustWin = me.gems === 1

  // If opponent already passed and we are winning, pass immediately to save cards!
  if (opp.passed && winningNow) {
    return { type: 'pass' }
  }
  // If Round 1 (both have 2 gems), and we are way ahead (>= 20) or way behind (<= -22) with cards spent, consider passing
  if (!mustWin && !opp.passed) {
    if (diff >= 24 && me.hand.length <= opp.handCount) return { type: 'pass' }
    if (diff <= -26 && opp.total >= 26 && me.hand.length >= 4) return { type: 'pass' }
  }
  // If opponent passed and we can't reasonably catch up while having 2 gems, conserve cards
  if (opp.passed && !mustWin && diff <= -25) {
    return { type: 'pass' }
  }

  // Evaluate all playable hand cards
  let bestChoice = null
  for (const inst of me.hand) {
    const res = estimatePlayValue(view, me, opp, inst)
    if (res.action && (!bestChoice || res.score > bestChoice.score)) {
      bestChoice = res
    }
  }

  // Evaluate active leader ability
  if (hasActiveLeader(me)) {
    const ab = CARD_BY_ID[me.leaderId]?.abilities[0]
    let leaderScore = -20
    if (ab === 'foltest_lord' && view.weather.length > 0) leaderScore = 15
    else if (ab === 'foltest_siegemaster' && me.rows.siege.total >= 8 && !me.rows.siege.leaderHorn) leaderScore = me.rows.siege.total
    else if (ab === 'eredin_commander' && me.rows.close.total >= 8 && !me.rows.close.leaderHorn) leaderScore = me.rows.close.total
    else if (ab === 'francesca_beautiful' && me.rows.ranged.total >= 8 && !me.rows.ranged.leaderHorn) leaderScore = me.rows.ranged.total
    else if (ab === 'foltest_steelforged' && opp.rows.siege.total >= 10) leaderScore = 16
    else if (ab === 'foltest_son' && opp.rows.ranged.total >= 10) leaderScore = 16
    else if (ab === 'francesca_queen' && opp.rows.close.total >= 10) leaderScore = 16
    else if (ab === 'emhyr_relentless' && opp.grave.some((g) => isNonHeroUnit(CARD_BY_ID[g.cardId]))) leaderScore = 18
    else if (ab === 'eredin_bringer_of_death' && me.grave.some((g) => isNonHeroUnit(CARD_BY_ID[g.cardId]))) leaderScore = 16
    else if (ab === 'emhyr_emperor' && opp.handCount > 0) leaderScore = 4
    else if (ab === 'francesca_hope') leaderScore = 6
    else if (ab === 'crach_an_craite' && view.round >= 2 && me.grave.length >= 3) leaderScore = 7
    else if ((ab === 'foltest_king' || ab === 'emhyr_imperial' || ab === 'francesca_pureblood') && opp.total >= 10) leaderScore = 10

    if (leaderScore > 0 && (!bestChoice || leaderScore > bestChoice.score)) {
      bestChoice = { score: leaderScore, action: { type: 'use_leader' } }
    }
  }

  if (bestChoice && (bestChoice.score > -10 || mustWin || (opp.passed && (diff < 0 || nilfLossTie)))) {
    return bestChoice.action
  }

  // If must win and still have any playable card, play least bad card
  if (mustWin && me.hand.length > 0) {
    if (bestChoice) return bestChoice.action
    for (const inst of me.hand) {
      const c = CARD_BY_ID[inst.cardId]
      if (c.row === 'weather' || (c.row === 'special' && c.abilities.includes('scorch'))) {
        return { type: 'play_card', uid: inst.uid }
      }
      if (isUnitCard(c)) {
        return c.row === 'agile' ? { type: 'play_card', uid: inst.uid, row: 'close' } : { type: 'play_card', uid: inst.uid }
      }
    }
  }

  return { type: 'pass' }
}
