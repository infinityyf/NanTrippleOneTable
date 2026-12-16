import { cardInfo } from './data.js'

/**
 * Evaluate whether a player's city achieves all 5 district colors.
 * Haunted Quarter counts as any 1 color ONLY IF built before the final round.
 */
export function hasAllFiveColors(city, finalRound) {
  const baseColors = new Set()
  let usableHaunted = false

  for (const built of city) {
    const info = cardInfo(built.cardId)
    if (info.key === 'haunted_quarter') {
      if (built.builtRound < finalRound) {
        usableHaunted = true
      } else {
        baseColors.add('purple')
      }
    } else {
      baseColors.add(info.color)
    }
  }

  if (baseColors.size >= 5) return true
  if (usableHaunted) {
    // Haunted Quarter itself can stand in for 1 missing color (including purple if needed)
    return baseColors.size >= 4
  }
  return false
}

export function computePlayerScore(player, state) {
  const finalRound = state.round
  const target = state.targetDistricts
  let basePoints = 0
  let purpleCount = 0
  const keys = new Set()

  for (const built of player.city) {
    const info = cardInfo(built.cardId)
    basePoints += info.cost
    keys.add(info.key)
    if (info.color === 'purple') purpleCount++
  }

  const allColorsBonus = hasAllFiveColors(player.city, finalRound) ? 3 : 0

  let completionBonus = 0
  if (state.firstCompleter === player.seat) {
    completionBonus = 4
  } else if (player.city.length >= target) {
    completionBonus = 2
  }

  const uniqueDetails = []
  let uniqueBonus = 0

  if (keys.has('dragon_gate')) {
    uniqueBonus += 2
    uniqueDetails.push({ key: 'dragon_gate', name: '龙门', points: 2 })
  }
  if (keys.has('statue') && state.crownSeat === player.seat) {
    uniqueBonus += 5
    uniqueDetails.push({ key: 'statue', name: '雕像（持冠）', points: 5 })
  }
  if (keys.has('imperial_treasury') && player.gold > 0) {
    uniqueBonus += player.gold
    uniqueDetails.push({ key: 'imperial_treasury', name: `皇家宝库（${player.gold}金）`, points: player.gold })
  }
  if (keys.has('map_room') && player.hand.length > 0) {
    uniqueBonus += player.hand.length
    uniqueDetails.push({ key: 'map_room', name: `地图室（${player.hand.length}手牌）`, points: player.hand.length })
  }
  if (keys.has('wishing_well')) {
    const otherPurple = Math.max(0, purpleCount - 1)
    if (otherPurple > 0) {
      uniqueBonus += otherPurple
      uniqueDetails.push({ key: 'wishing_well', name: `许愿井（${otherPurple}其他紫卡）`, points: otherPurple })
    }
  }

  const total = basePoints + allColorsBonus + completionBonus + uniqueBonus

  // FFG 2016 Tiebreaker: highest-numbered character revealed/held in the final round
  const highestRank = player.characters.length > 0 ? Math.max(...player.characters) : 0

  return {
    seat: player.seat,
    basePoints,
    allColorsBonus,
    completionBonus,
    uniqueBonus,
    uniqueDetails,
    total,
    highestRank,
    cityCount: player.city.length,
    isWinner: false,
  }
}

export function computeFinalScoring(state) {
  const rows = state.seats.map((seat) => computePlayerScore(state.players[seat], state))
  const maxTotal = Math.max(...rows.map((r) => r.total))
  const tied = rows.filter((r) => r.total === maxTotal)
  let tiebreakUsed = false

  if (tied.length === 1) {
    tied[0].isWinner = true
  } else {
    tiebreakUsed = true
    const maxRank = Math.max(...tied.map((r) => r.highestRank))
    for (const r of tied) {
      if (r.highestRank === maxRank) r.isWinner = true
    }
  }

  const winnerSeats = rows.filter((r) => r.isWinner).map((r) => r.seat)
  const scores = rows.map((r) => r.total)

  return {
    rows,
    winnerSeats,
    tiebreakUsed,
    scores,
  }
}
