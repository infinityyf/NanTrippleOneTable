import { CARD_BY_ID, ROWS, isHeroCard, isUnitCard } from './cards.js'

export function isNonHeroUnit(card) {
  return Boolean(card && isUnitCard(card) && !isHeroCard(card))
}

export function getActiveWeather(weatherCards = []) {
  const flags = { frost: false, fog: false, rain: false }
  for (const inst of weatherCards) {
    const c = CARD_BY_ID[inst.cardId]
    if (!c) continue
    if (c.abilities.includes('frost')) flags.frost = true
    if (c.abilities.includes('fog') || c.abilities.includes('storm')) flags.fog = true
    if (c.abilities.includes('rain') || c.abilities.includes('storm')) flags.rain = true
  }
  return flags
}

export function calcRowScores(rowName, rowState, weatherFlags, { halfWeather = false, doubleSpyPower = false } = {}) {
  const cards = rowState?.cards || []
  const weathered =
    (rowName === 'close' && weatherFlags.frost) ||
    (rowName === 'ranged' && weatherFlags.fog) ||
    (rowName === 'siege' && weatherFlags.rain)

  const bondCounts = Object.create(null)
  let moraleCount = 0
  let unitHornCount = 0
  for (const inst of cards) {
    const c = CARD_BY_ID[inst.cardId]
    if (!c) continue
    if (c.abilities.includes('morale')) moraleCount++
    if (!c.abilities.includes('hero') && c.abilities.includes('bond')) {
      bondCounts[c.name] = (bondCounts[c.name] || 0) + 1
    }
    if (isUnitCard(c) && c.abilities.includes('horn')) {
      unitHornCount++
    }
  }

  const specialCard = rowState?.special ? CARD_BY_ID[rowState.special.cardId] : null
  const hasRowHorn = Boolean(rowState?.leaderHorn || specialCard?.abilities?.includes('horn'))

  let total = 0
  const cardPowers = {}
  for (const inst of cards) {
    const c = CARD_BY_ID[inst.cardId]
    if (!c) {
      cardPowers[inst.uid] = 0
      continue
    }
    if (c.abilities.includes('decoy')) {
      cardPowers[inst.uid] = 0
      continue
    }
    if (c.abilities.includes('hero')) {
      cardPowers[inst.uid] = c.strength
      total += c.strength
      continue
    }
    let p = c.strength
    if (doubleSpyPower && c.abilities.includes('spy')) p *= 2
    if (weathered && p > 0) {
      p = halfWeather ? Math.floor(p / 2) : 1
    }
    if (c.abilities.includes('bond') && bondCounts[c.name] > 1) {
      p *= bondCounts[c.name]
    }
    const moraleBonus = moraleCount - (c.abilities.includes('morale') ? 1 : 0)
    if (moraleBonus > 0) p += moraleBonus
    const doubled = hasRowHorn || unitHornCount > (c.abilities.includes('horn') ? 1 : 0)
    if (doubled) p *= 2
    cardPowers[inst.uid] = p
    total += p
  }

  return { total, cardPowers, weathered, horned: hasRowHorn || unitHornCount > 0 }
}

export function computeBoardScores(state) {
  const weatherFlags = getActiveWeather(state.weather)
  const doubleSpyPower = Boolean(state.globalFlags?.doubleSpyPower)
  const out = {}
  for (const seat of state.seats) {
    const p = state.players[String(seat)]
    const rows = {}
    const cardPowers = {}
    let total = 0
    for (const r of ROWS) {
      const res = calcRowScores(r, p.rows[r], weatherFlags, {
        halfWeather: Boolean(p.halfWeather),
        doubleSpyPower,
      })
      rows[r] = res.total
      total += res.total
      Object.assign(cardPowers, res.cardPowers)
    }
    out[String(seat)] = { rows, total, cardPowers }
  }
  return out
}

export function bestAgileRow(playerState, cardInst, weatherFlags, flags) {
  const tryRow = (r) => {
    const before = calcRowScores(r, playerState.rows[r], weatherFlags, flags).total
    const afterState = { ...playerState.rows[r], cards: [...playerState.rows[r].cards, cardInst] }
    const after = calcRowScores(r, afterState, weatherFlags, flags).total
    return after - before
  }
  return tryRow('ranged') > tryRow('close') ? 'ranged' : 'close'
}
