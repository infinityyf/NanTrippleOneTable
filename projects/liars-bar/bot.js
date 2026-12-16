// AI Tavern Patron strategy using strictly the bot's own visible view (no hidden state leakage).
import { randomInt } from 'node:crypto'

function randFloat() {
  return randomInt(10000) / 10000
}

export function decideBot(view, seat) {
  if (view.phase === 'setup') {
    if (view.leader === seat) return { type: 'launch' }
    return null
  }

  const me = view.players.find((p) => p.seat === seat)
  if (!me || !me.alive) return null

  if (view.phase === 'roulette_aim' && view.roulette) {
    if (view.roulette.needsTarget && view.roulette.chooserSeat === seat) {
      const targets = view.players.filter((p) => p.alive && p.seat !== seat)
      if (!targets.length) return null
      // Prefer highest-risk or fullest-hand opponent
      targets.sort((a, b) => b.shotsFired - a.shotsFired || b.handCount - a.handCount)
      const pick = randFloat() < 0.7 ? targets[0] : targets[randomInt(targets.length)]
      return { type: 'pull', targetSeat: pick.seat }
    }
    if (!view.roulette.needsTarget && view.roulette.actorSeat === seat) {
      return { type: 'pull' }
    }
    return null
  }

  if (view.phase !== 'turn' || view.turnSeat !== seat) return null

  // Forced showdown when last player with cards
  if (view.mustCall && view.lastPlay) {
    return { type: 'call' }
  }

  const hand = view.myHand || []
  const tc = view.tableCard
  const validIdx = []
  const bluffIdx = []
  const specialIdx = []

  for (let i = 0; i < hand.length; i++) {
    const c = hand[i]
    if (c === 'D' || c === 'M' || c === 'C') specialIdx.push(i)
    else if (c === tc || c === 'J') validIdx.push(i)
    else bluffIdx.push(i)
  }

  // Evaluate calling LIAR! on previous play
  if (view.lastPlay) {
    const lp = view.lastPlay
    const myValidCount = validIdx.length
    // Base suspicion increases with claimed count, total pile size, and how many matching cards we hold
    let callProb = 0.14
    if (lp.count === 2) callProb += 0.16
    if (lp.count === 3) callProb += 0.40
    if (view.pileCount >= 6) callProb += 0.16
    if (view.pileCount >= 9) callProb += 0.18
    if (myValidCount >= 3) callProb += 0.22
    if (validIdx.length === 0 && specialIdx.length === 0) callProb += 0.14 // desperate if holding pure bluffs
    if (me.shotsFired >= 4) callProb *= 0.72 // cautious when close to lethal chamber
    // If previous player emptied their hand, much higher incentive to challenge
    const prevPlayer = view.players.find((p) => p.seat === lp.seat)
    if (prevPlayer && prevPlayer.handCount === 0) callProb += 0.28

    if (randFloat() < Math.min(0.86, callProb)) {
      return { type: 'call' }
    }
  }

  if (!hand.length) {
    return view.lastPlay ? { type: 'call' } : null
  }

  // Special bait card (Devil / Chaos / Master) played solo
  if (specialIdx.length && (randFloat() < 0.42 || (validIdx.length === 0 && randFloat() < 0.7))) {
    return { type: 'play', indices: [specialIdx[0]] }
  }

  // Honest play when holding valid cards
  if (validIdx.length > 0) {
    // Occasionally mix 1 bluff card with 1 valid card if brave
    const wantCount = Math.min(validIdx.length, randFloat() < 0.58 ? 1 : randFloat() < 0.85 ? 2 : 3)
    const chosen = validIdx.slice(0, wantCount)
    if (chosen.length === 1 && bluffIdx.length > 0 && me.shotsFired <= 2 && randFloat() < 0.20) {
      chosen.push(bluffIdx[0])
    }
    chosen.sort((a, b) => a - b)
    return { type: 'play', indices: chosen }
  }

  // Pure bluff play
  if (bluffIdx.length > 0) {
    const wantCount = Math.min(bluffIdx.length, randFloat() < 0.68 ? 1 : 2)
    const chosen = bluffIdx.slice(0, wantCount)
    chosen.sort((a, b) => a - b)
    return { type: 'play', indices: chosen }
  }

  return { type: 'play', indices: [0] }
}
