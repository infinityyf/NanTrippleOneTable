import test from 'node:test'
import assert from 'node:assert/strict'
import driver from './rules.js'
import { run } from './runtime.js'
import { ALL_CARDS, CARD_BY_ID, DISTRICT_TEMPLATES, cardInfo } from './src/data.js'
import { computeFinalScoring } from './src/scoring.js'

function findCardId(key, nth = 0) {
  const matches = ALL_CARDS.filter((c) => c.key === key)
  assert.ok(matches[nth], `missing card ${key}#${nth}`)
  return matches[nth].id
}

function makeControlledState(seats, overrides = {}) {
  const res = run(driver, { op: 'setup', seats, hostSeat: seats[0] })
  assert.ok(!res.error)
  const state = structuredClone(res.state)
  Object.assign(state, overrides)
  return state
}

function act(state, seats, seat, action) {
  return run(driver, { op: 'act', state, seats, seat, hostSeat: seats[0], action })
}

function assertDeckConservation(state) {
  const seen = new Set()
  const add = (id) => {
    assert.ok(!seen.has(id), `duplicate cardId ${id}`)
    seen.add(id)
  }
  for (const id of state.deck) add(id)
  if (state.turn?.drawnOptions) {
    for (const id of state.turn.drawnOptions) add(id)
  }
  for (const s of state.seats) {
    for (const id of state.players[s].hand) add(id)
    for (const b of state.players[s].city) add(b.cardId)
  }
  assert.equal(seen.size, 68, 'Total card count must stay conserved at 68')
}

test('Deck composition matches strict FFG 2016 standard 68 cards', () => {
  assert.equal(ALL_CARDS.length, 68)
  const byColor = { yellow: 0, blue: 0, green: 0, red: 0, purple: 0 }
  for (const c of ALL_CARDS) byColor[CARD_BY_ID[c.id].color]++
  assert.deepEqual(byColor, { yellow: 12, blue: 11, green: 20, red: 11, purple: 14 })
  assert.equal(DISTRICT_TEMPLATES.filter((t) => t.color === 'purple').length, 14)
})

test('Draft setup across 2–7 players: faceup discards never contain King (#4)', () => {
  for (let n = 2; n <= 7; n++) {
    const seats = Array.from({ length: n }, (_, i) => i + 1)
    for (let trial = 0; trial < 25; trial++) {
      const res = run(driver, { op: 'setup', seats, hostSeat: 1 })
      assert.ok(!res.error)
      const st = res.state
      assert.equal(st.targetDistricts, n <= 3 ? 8 : 7)
      assert.ok(!st.draft.faceup.includes(4), `King #4 must never be faceup discarded (${n} players)`)
      const expectedFaceup = n === 4 ? 2 : n === 5 ? 1 : 0
      assert.equal(st.draft.faceup.length, expectedFaceup)
      assert.equal(st.draft.facedown.length, 1)
      assertDeckConservation(st)
    }
  }
})

test('2-player draft flow includes strategic facedown discard steps', () => {
  const seats = [1, 2]
  let res = run(driver, { op: 'setup', seats, hostSeat: 1 })
  let st = res.state
  const p1 = st.crownSeat
  const p2 = p1 === 1 ? 2 : 1

  // Step 1: Crown picks 1 from 7
  assert.equal(st.phase, 'draft_pick')
  assert.equal(st.draft.pool.length, 7)
  res = act(st, seats, p1, { type: 'draft_pick', character: st.draft.pool[0] })
  assert.ok(!res.error)
  st = res.state

  // Step 2: Opponent picks 1 from 6 -> must enter draft_discard with 5
  assert.equal(st.phase, 'draft_pick')
  assert.equal(st.draft.pool.length, 6)
  res = act(st, seats, p2, { type: 'draft_pick', character: st.draft.pool[0] })
  assert.ok(!res.error)
  st = res.state
  assert.equal(st.phase, 'draft_discard')
  assert.equal(st.draft.pool.length, 5)
  res = act(st, seats, p2, { type: 'draft_discard', character: st.draft.pool[0] })
  assert.ok(!res.error)
  st = res.state

  // Step 3: Crown picks 1 from 4 -> must enter draft_discard with 3
  assert.equal(st.phase, 'draft_pick')
  assert.equal(st.draft.pool.length, 4)
  res = act(st, seats, p1, { type: 'draft_pick', character: st.draft.pool[0] })
  assert.ok(!res.error)
  st = res.state
  assert.equal(st.phase, 'draft_discard')
  assert.equal(st.draft.pool.length, 3)
  res = act(st, seats, p1, { type: 'draft_discard', character: st.draft.pool[0] })
  assert.ok(!res.error)
  st = res.state

  // Step 4: Opponent picks 1 from 2 -> remaining 1 goes facedown and calling begins
  assert.equal(st.phase, 'draft_pick')
  assert.equal(st.draft.pool.length, 2)
  res = act(st, seats, p2, { type: 'draft_pick', character: st.draft.pool[0] })
  assert.ok(!res.error)
  st = res.state
  assert.equal(st.players[1].characters.length, 2)
  assert.equal(st.players[2].characters.length, 2)
  assert.equal(st.draft.facedown.length, 4)
  assert.equal(st.phase, 'turn_resource')
})

test('7-player draft merges initial facedown card for the 7th picker', () => {
  const seats = [1, 2, 3, 4, 5, 6, 7]
  let res = run(driver, { op: 'setup', seats, hostSeat: 1 })
  let st = res.state
  const initialHidden = st.draft.initialFacedown
  assert.ok(initialHidden >= 1 && initialHidden <= 8)

  for (let i = 0; i < 6; i++) {
    const picker = st.draft.plan[st.draft.stepIndex].seat
    res = act(st, seats, picker, { type: 'draft_pick', character: st.draft.pool[0] })
    assert.ok(!res.error)
    st = res.state
  }

  // 7th player must see 2 options including the initial facedown card
  assert.equal(st.phase, 'draft_pick')
  assert.equal(st.draft.pool.length, 2)
  assert.ok(st.draft.pool.includes(initialHidden))

  const lastPicker = st.draft.plan[6].seat
  res = act(st, seats, lastPicker, { type: 'draft_pick', character: initialHidden })
  assert.ok(!res.error)
  st = res.state
  assert.ok(st.players[lastPicker].characters.includes(initialHidden))
  assert.equal(st.phase, 'turn_resource')
})

test('Privacy isolation: spectators and non-active players never leak hidden state', () => {
  const seats = [2, 5, 7] // non-contiguous seats
  const res = run(driver, { op: 'setup', seats, hostSeat: 2 })
  assert.ok(!res.error)
  const [spectator, v2, v5, v7] = res.views
  const activeSeat = spectator.activeSeat
  assert.ok(seats.includes(activeSeat))

  assert.equal(spectator.me, null)
  assert.deepEqual(spectator.draftStep.options, [])

  const viewsBySeat = { 2: v2, 5: v5, 7: v7 }
  for (const s of seats) {
    const v = viewsBySeat[s]
    assert.equal(v.me.seat, s)
    assert.equal(v.me.hand.length, 4)
    if (s === activeSeat) {
      assert.equal(v.draftStep.options.length, 7)
    } else {
      assert.deepEqual(v.draftStep.options, [])
    }
  }
})

test('Assassin kills King (#4): King skips turn but STILL claims Crown at end of round', () => {
  const seats = [1, 2, 3, 4]
  const st = makeControlledState(seats, {
    round: 1,
    crownSeat: 1,
    phase: 'turn_actions',
    currentCharacter: 1,
    calledCharacters: [1],
    revealedCharacters: [{ character: 1, seat: 1, dead: false }],
    turn: {
      seat: 1,
      character: 1,
      buildsLeft: 1,
      abilityUsed: false,
      taxCollected: false,
      labUsed: false,
      smithyUsed: false,
      drawnOptions: [],
    },
  })
  st.players[1].characters = [1]
  st.players[1].revealedCharacters = [1]
  st.players[2].characters = [4] // King
  st.players[2].revealedCharacters = []
  st.players[3].characters = [6] // Merchant
  st.players[3].revealedCharacters = []
  st.players[4].characters = [7] // Architect
  st.players[4].revealedCharacters = []

  // Assassin kills King (#4) and ends turn
  let res = act(st, seats, 1, { type: 'assassin_kill', targetCharacter: 4 })
  assert.ok(!res.error)
  res = act(res.state, seats, 1, { type: 'end_turn' })
  assert.ok(!res.error)

  // Should skip #2, #3, #4 (killed), #5 -> jump straight to #6 Merchant
  assert.equal(res.state.currentCharacter, 6)
  assert.equal(res.state.crownSeat, 1, 'Killed King must not claim Crown until end of round')

  // Merchant takes gold (+2 +1 merchant bonus = +3) and ends turn
  const mGoldBefore = res.state.players[3].gold
  res = act(res.state, seats, 3, { type: 'take_gold' })
  assert.ok(!res.error)
  assert.equal(res.state.players[3].gold, mGoldBefore + 3)
  res = act(res.state, seats, 3, { type: 'end_turn' })
  assert.ok(!res.error)

  // Architect (#7) takes gold -> also auto-draws 2 cards & has 3 buildsLeft
  const aHandBefore = res.state.players[4].hand.length
  res = act(res.state, seats, 4, { type: 'take_gold' })
  assert.ok(!res.error)
  assert.equal(res.state.players[4].hand.length, aHandBefore + 2)
  assert.equal(res.state.turn.buildsLeft, 3)

  // End Architect turn -> round ends -> Killed King (seat 2) claims Crown for Round 2!
  res = act(res.state, seats, 4, { type: 'end_turn' })
  assert.ok(!res.error)
  assert.equal(res.state.round, 2)
  assert.equal(res.state.crownSeat, 2)
  assert.equal(res.state.phase, 'draft_pick')
})

test('Thief cannot rob Assassin or assassinated target, steals BEFORE resource step & Merchant +1', () => {
  const seats = [1, 2, 3, 4]
  const st = makeControlledState(seats, {
    round: 1,
    phase: 'turn_actions',
    currentCharacter: 2,
    assassinated: 5,
    calledCharacters: [1, 2],
    revealedCharacters: [{ character: 2, seat: 1, dead: false }],
    turn: {
      seat: 1,
      character: 2,
      buildsLeft: 1,
      abilityUsed: false,
      taxCollected: false,
      labUsed: false,
      smithyUsed: false,
      drawnOptions: [],
    },
  })
  st.draft.faceup = [3, 7]
  st.players[1].characters = [2]
  st.players[1].gold = 1
  st.players[2].characters = [6]
  st.players[2].gold = 5
  st.players[3].characters = [5]
  st.players[4].characters = [8]

  // Cannot rob assassinated #5
  let bad = act(st, seats, 1, { type: 'thief_steal', targetCharacter: 5 })
  assert.equal(bad.error?.code, 'INVALID_TARGET')

  // Rob #6 Merchant
  let res = act(st, seats, 1, { type: 'thief_steal', targetCharacter: 6 })
  assert.ok(!res.error)
  res = act(res.state, seats, 1, { type: 'end_turn' })
  assert.ok(!res.error)

  // Merchant turn starts: gold stolen BEFORE take_gold & Merchant +1
  assert.equal(res.state.currentCharacter, 6)
  assert.equal(res.state.players[1].gold, 6)
  assert.equal(res.state.players[2].gold, 0)

  // Merchant takes gold -> now has 2 + 1 = 3 gold
  res = act(res.state, seats, 2, { type: 'take_gold' })
  assert.ok(!res.error)
  assert.equal(res.state.players[2].gold, 3)
})

test('Warlord rules: Keep protection, alive Bishop protection vs assassinated Bishop vulnerability, complete city immunity', () => {
  const seats = [1, 2, 3, 4]
  const keepId = findCardId('keep')
  const tavernId = findCardId('tavern')
  const churchId = findCardId('church')
  const templeId = findCardId('temple')

  const st = makeControlledState(seats, {
    round: 3,
    phase: 'turn_actions',
    currentCharacter: 8,
    assassinated: null,
    calledCharacters: [1, 2, 3, 4, 5, 6, 7, 8],
    turn: {
      seat: 1,
      character: 8,
      buildsLeft: 1,
      abilityUsed: false,
      taxCollected: false,
      labUsed: false,
      smithyUsed: false,
      drawnOptions: [],
    },
  })
  st.players[1].characters = [8]
  st.players[1].gold = 10
  st.players[2].characters = [5] // Alive Bishop
  st.players[2].city = [{ cardId: churchId, builtRound: 1 }]
  st.players[3].characters = [4]
  st.players[3].city = [
    { cardId: keepId, builtRound: 1 },
    { cardId: tavernId, builtRound: 1 },
  ]
  // Seat 4 has complete city (7 districts)
  st.players[4].characters = [7]
  st.players[4].city = [
    findCardId('temple', 0),
    findCardId('market', 0),
    findCardId('manor', 0),
    findCardId('castle', 0),
    findCardId('palace', 0),
    findCardId('watchtower', 0),
    findCardId('prison', 0),
  ].map((cardId) => ({ cardId, builtRound: 1 }))

  // Cannot destroy alive Bishop's city
  assert.equal(act(st, seats, 1, { type: 'warlord_destroy', targetSeat: 2, cardId: churchId }).error?.code, 'BISHOP_PROTECTED')
  // Cannot destroy Keep
  assert.equal(act(st, seats, 1, { type: 'warlord_destroy', targetSeat: 3, cardId: keepId }).error?.code, 'KEEP_PROTECTED')
  // Cannot destroy complete city
  assert.equal(act(st, seats, 1, { type: 'warlord_destroy', targetSeat: 4, cardId: templeId }).error?.code, 'CITY_COMPLETE')

  // If Bishop WAS assassinated, Warlord CAN destroy Bishop's district (cost 2 - 1 = 1 gold)
  const stDeadBishop = structuredClone(st)
  stDeadBishop.assassinated = 5
  const res = act(stDeadBishop, seats, 1, { type: 'warlord_destroy', targetSeat: 2, cardId: churchId })
  assert.ok(!res.error)
  assert.equal(res.state.players[1].gold, 9)
  assert.equal(res.state.players[2].city.length, 0)
  assert.equal(res.state.deck.at(-1), churchId)

  // Destroying cost-1 Tavern costs 0 gold
  const resFree = act(st, seats, 1, { type: 'warlord_destroy', targetSeat: 3, cardId: tavernId })
  assert.ok(!resFree.error)
  assert.equal(resFree.state.players[1].gold, 10)
})

test('Unique purple districts: Factory + Thieves Den, Quarry, Library, Laboratory, Smithy, School of Magic', () => {
  const seats = [1, 2, 3, 4]
  const factoryId = findCardId('factory')
  const thievesDenId = findCardId('thieves_den')
  const quarryId = findCardId('quarry')
  const libraryId = findCardId('library')
  const labId = findCardId('laboratory')
  const smithyId = findCardId('smithy')
  const schoolId = findCardId('school_of_magic')
  const manor1 = findCardId('manor', 0)
  const manor2 = findCardId('manor', 1)
  const tavern1 = findCardId('tavern', 0)
  const temple1 = findCardId('temple', 0)

  const st = makeControlledState(seats, {
    round: 4,
    phase: 'turn_resource',
    currentCharacter: 4, // King
    turn: {
      seat: 1,
      character: 4,
      buildsLeft: 3,
      abilityUsed: false,
      taxCollected: false,
      labUsed: false,
      smithyUsed: false,
      drawnOptions: [],
    },
  })
  // Put unique cards in city / hand while ensuring no duplicates in deck
  const used = new Set([factoryId, thievesDenId, quarryId, libraryId, labId, smithyId, schoolId, manor1, manor2, tavern1, temple1])
  st.deck = st.deck.filter((id) => !used.has(id))
  for (const s of [2, 3, 4]) st.players[s].hand = st.players[s].hand.filter((id) => !used.has(id))

  st.players[1].characters = [4]
  st.players[1].gold = 3
  st.players[1].city = [
    { cardId: factoryId, builtRound: 1 },
    { cardId: libraryId, builtRound: 1 },
    { cardId: labId, builtRound: 1 },
    { cardId: smithyId, builtRound: 1 },
    { cardId: schoolId, builtRound: 1 },
    { cardId: manor1, builtRound: 1 },
  ]
  st.players[1].hand = [thievesDenId, manor2, tavern1, temple1]

  // Library: draw_cards keeps BOTH cards immediately and transitions to turn_actions
  let res = act(st, seats, 1, { type: 'draw_cards' })
  assert.ok(!res.error)
  assert.equal(res.state.phase, 'turn_actions')
  assert.equal(res.state.players[1].hand.length, 6)

  // School of Magic + Manor -> King collects 2 gold tax!
  res = act(res.state, seats, 1, { type: 'collect_tax' })
  assert.ok(!res.error)
  assert.equal(res.state.players[1].gold, 5)

  // Laboratory: discard 1 card -> +2 gold (once per turn)
  res = act(res.state, seats, 1, { type: 'use_laboratory', cardId: tavern1 })
  assert.ok(!res.error)
  assert.equal(res.state.players[1].gold, 7)
  assert.equal(act(res.state, seats, 1, { type: 'use_laboratory', cardId: temple1 }).error?.code, 'ALREADY_USED')

  // Smithy: pay 2 gold -> draw 3 cards (once per turn)
  const hBefore = res.state.players[1].hand.length
  res = act(res.state, seats, 1, { type: 'use_smithy' })
  assert.ok(!res.error)
  assert.equal(res.state.players[1].gold, 5)
  assert.equal(res.state.players[1].hand.length, hBefore + 3)
  assert.equal(act(res.state, seats, 1, { type: 'use_smithy' }).error?.code, 'ALREADY_USED')

  // Duplicate Manor rejected without Quarry
  assert.equal(act(res.state, seats, 1, { type: 'build', cardId: manor2 }).error?.code, 'DUPLICATE_DISTRICT')

  // With Quarry added, duplicate Manor succeeds
  res.state.players[1].city.push({ cardId: quarryId, builtRound: 2 })
  res = act(res.state, seats, 1, { type: 'build', cardId: manor2 })
  assert.ok(!res.error)
  assert.equal(res.state.players[1].gold, 2)

  // Factory discounts Thieves' Den from 6 -> 5; pay 2 gold + 3 hand cards!
  const discards = res.state.players[1].hand.filter((id) => id !== thievesDenId).slice(0, 3)
  res = act(res.state, seats, 1, { type: 'build', cardId: thievesDenId, discardIds: discards })
  assert.ok(!res.error)
  assert.equal(res.state.players[1].gold, 0)
  assert.ok(res.state.players[1].city.some((b) => b.cardId === thievesDenId))
})

test('End-game scoring: Haunted Quarter last-round clause, all bonus purples, and FFG 2016 tiebreaker', () => {
  const seats = [1, 2]
  const st = makeControlledState(seats, {
    round: 5,
    targetDistricts: 8,
    crownSeat: 1,
    firstCompleter: 1,
    finalRound: true,
  })

  // Player 1: 4 colors + Haunted Quarter built in round 4 (valid -> +3 all-colors!), Statue (+5 crown), Dragon Gate (+2),
  // Imperial Treasury (+3 gold), Map Room (+2 hand), Wishing Well (+4 other purples), firstCompleter (+4)
  st.players[1].gold = 3
  st.players[1].hand = [findCardId('tavern', 1), findCardId('temple', 1)]
  st.players[1].characters = [4] // Rank 4
  st.players[1].city = [
    { cardId: findCardId('manor', 0), builtRound: 1 }, // yellow 3
    { cardId: findCardId('temple', 0), builtRound: 1 }, // blue 1
    { cardId: findCardId('tavern', 0), builtRound: 1 }, // green 1
    { cardId: findCardId('haunted_quarter'), builtRound: 4 }, // purple 2 -> fills red!
    { cardId: findCardId('statue'), builtRound: 2 }, // purple 3 (+5 crown)
    { cardId: findCardId('dragon_gate'), builtRound: 2 }, // purple 6 (+2)
    { cardId: findCardId('imperial_treasury'), builtRound: 3 }, // purple 5 (+3 gold)
    { cardId: findCardId('map_room'), builtRound: 3 }, // purple 5 (+2 hand)
    { cardId: findCardId('wishing_well'), builtRound: 4 }, // purple 5 (+5 other purples: haunted, statue, dragon, treasury, map)
  ]
  // Base = 3+1+1+2+3+6+5+5+5 = 31; allColors = 3; completion = 4; unique = 5+2+3+2+5 = 17 => Total = 55

  // Player 2: Haunted Quarter built in FINAL round 5 -> does NOT fill missing red color!
  st.players[2].gold = 0
  st.players[2].hand = []
  st.players[2].characters = [8] // Rank 8
  st.players[2].city = [
    { cardId: findCardId('manor', 1), builtRound: 1 }, // yellow 3
    { cardId: findCardId('temple', 2), builtRound: 1 }, // blue 1
    { cardId: findCardId('tavern', 2), builtRound: 1 }, // green 1
    { cardId: findCardId('haunted_quarter'), builtRound: 5 }, // built on final round -> NO all-colors bonus
  ]

  const scoring = computeFinalScoring(st)
  const r1 = scoring.rows.find((r) => r.seat === 1)
  const r2 = scoring.rows.find((r) => r.seat === 2)
  assert.equal(r1.basePoints, 31)
  assert.equal(r1.allColorsBonus, 3)
  assert.equal(r1.completionBonus, 4)
  assert.equal(r1.uniqueBonus, 17)
  assert.equal(r1.total, 55)
  assert.equal(r2.allColorsBonus, 0)
  assert.deepEqual(scoring.winnerSeats, [1])

  // Tiebreak test: equal totals -> higher character rank in final round wins
  const tieState = makeControlledState([1, 2], { round: 5, targetDistricts: 8, crownSeat: 1, firstCompleter: null })
  tieState.players[1].characters = [3]
  tieState.players[1].city = [{ cardId: findCardId('palace', 0), builtRound: 1 }] // 5 pts
  tieState.players[2].characters = [8]
  tieState.players[2].city = [{ cardId: findCardId('fortress', 0), builtRound: 1 }] // 5 pts
  const tieRes = computeFinalScoring(tieState)
  assert.equal(tieRes.tiebreakUsed, true)
  assert.deepEqual(tieRes.winnerSeats, [2])
})

test('Full automated Bot simulations complete cleanly for 2, 3, 4, 5, 6, and 7 players (including non-contiguous seats)', () => {
  const configs = [
    [1, 2],
    [2, 5, 9],
    [1, 2, 3, 4],
    [1, 3, 4, 6, 8],
    [1, 2, 3, 4, 5, 6],
    [1, 2, 3, 4, 5, 6, 7],
  ]

  for (const seats of configs) {
    let step = run(driver, { op: 'setup', seats, hostSeat: seats[0], bots: seats })
    assert.ok(!step.error, `setup failed for ${seats}`)
    let actions = 0
    while (!step.out.scores) {
      actions++
      assert.ok(actions < 1500, `Game stalled for seats ${seats} at phase ${step.state.phase}`)
      const activeSeat = step.views[0].activeSeat
      assert.ok(seats.includes(activeSeat), `Invalid activeSeat ${activeSeat}`)

      // Non-active bots must return null
      for (const s of seats) {
        if (s !== activeSeat) {
          const idleView = step.views[seats.indexOf(s) + 1]
          const idleRes = run(driver, { op: 'bot', seats, seat: s, view: idleView })
          assert.equal(idleRes.action, null)
        }
      }

      const activeView = step.views[seats.indexOf(activeSeat) + 1]
      const botRes = run(driver, { op: 'bot', seats, seat: activeSeat, view: activeView })
      assert.ok(botRes.action, `Bot returned null on active seat ${activeSeat} in phase ${step.state.phase}`)

      const next = run(driver, {
        op: 'act',
        state: step.state,
        seats,
        seat: activeSeat,
        hostSeat: seats[0],
        action: botRes.action,
      })
      assert.ok(!next.error, `Bot produced illegal action ${JSON.stringify(botRes.action)}: ${next.error?.message}`)
      step = next
      assertDeckConservation(step.state)
    }

    assert.equal(step.out.scores.length, seats.length)
    assert.ok(step.out.scores.every((n) => Number.isSafeInteger(n) && n >= 0))
    const stateBytes = Buffer.byteLength(JSON.stringify(step.state))
    assert.ok(stateBytes < 65536, `State size ${stateBytes} should stay compact well under 512 KiB`)
  }
})

test('AI v1.1.0 tactics: Magician builds last affordable card FIRST then swaps 0-for-N', () => {
  const seats = [1, 2, 3, 4]
  const tavernId = findCardId('tavern', 0)
  const st = makeControlledState(seats, {
    round: 2,
    phase: 'turn_actions',
    currentCharacter: 3,
    calledCharacters: [1, 2, 3],
    revealedCharacters: [{ character: 3, seat: 1, dead: false }],
    turn: {
      seat: 1,
      character: 3,
      buildsLeft: 1,
      abilityUsed: false,
      taxCollected: false,
      labUsed: false,
      smithyUsed: false,
      drawnOptions: [],
    },
  })
  st.players[1].characters = [3]
  st.players[1].gold = 2
  st.players[1].hand = [tavernId]
  st.players[1].city = []
  st.players[2].hand = [findCardId('manor', 0), findCardId('castle', 0), findCardId('palace', 0), findCardId('church', 0), findCardId('temple', 0)]
  st.players[3].hand = [findCardId('market', 0)]
  st.players[4].hand = [findCardId('docks', 0)]

  // Step 1: Magician Bot builds Tavern FIRST instead of giving it away!
  const v1 = driver.project(st, 1)
  const act1 = driver.bot(v1, 1)
  assert.deepEqual(act1, { type: 'build', cardId: tavernId })

  const next = act(st, seats, 1, act1)
  assert.ok(!next.error)
  assert.equal(next.state.players[1].hand.length, 0)

  // Step 2: Now with 0 cards, Magician Bot swaps with Seat 2 (5 cards)!
  const v2 = driver.project(next.state, 1)
  const act2 = driver.bot(v2, 1)
  assert.deepEqual(act2, { type: 'magician_swap', targetSeat: 2 })
})

test('AI v1.1.0 tactics: Architect 1-3 knapsack closes game (+4 first completer) and builds Factory before other purples', () => {
  const seats = [1, 2, 3, 4]
  const palaceId = findCardId('palace', 0) // 5g
  const marketId = findCardId('market', 0) // 2g
  const monasteryId = findCardId('monastery', 0) // 3g

  // Scenario A: 5/7 built, 5 gold -> 2+3=5g closes to 7/7 (+4 bonus) instead of single 5g Palace!
  const stClose = makeControlledState(seats, {
    round: 5,
    phase: 'turn_actions',
    currentCharacter: 7,
    turn: {
      seat: 1,
      character: 7,
      buildsLeft: 3,
      abilityUsed: false,
      taxCollected: false,
      labUsed: false,
      smithyUsed: false,
      drawnOptions: [],
    },
  })
  stClose.players[1].characters = [7]
  stClose.players[1].gold = 5
  stClose.players[1].hand = [palaceId, marketId, monasteryId]
  stClose.players[1].city = [
    findCardId('tavern', 0),
    findCardId('temple', 0),
    findCardId('watchtower', 0),
    findCardId('manor', 0),
    findCardId('prison', 0),
  ].map((cardId) => ({ cardId, builtRound: 1 }))

  const a1 = driver.bot(driver.project(stClose, 1), 1)
  assert.equal(a1.type, 'build')
  assert.ok([marketId, monasteryId].includes(a1.cardId), 'Architect should start 2+3 closeout combo, not single Palace')
  const sAfter1 = act(stClose, seats, 1, a1).state
  const a2 = driver.bot(driver.project(sAfter1, 1), 1)
  assert.equal(a2.type, 'build')
  assert.ok([marketId, monasteryId].includes(a2.cardId) && a2.cardId !== a1.cardId)
  const sAfter2 = act(sAfter1, seats, 1, a2).state
  assert.equal(sAfter2.players[1].city.length, 7)
  assert.equal(sAfter2.firstCompleter, 1)

  // Scenario B: 11 gold with Factory (6g) + Dragon Gate (6g -> discounted to 5g) => MUST build Factory first!
  const factoryId = findCardId('factory')
  const dragonId = findCardId('dragon_gate')
  const stFac = makeControlledState(seats, {
    round: 3,
    phase: 'turn_actions',
    currentCharacter: 7,
    turn: {
      seat: 1,
      character: 7,
      buildsLeft: 3,
      abilityUsed: false,
      taxCollected: false,
      labUsed: false,
      smithyUsed: false,
      drawnOptions: [],
    },
  })
  stFac.players[1].characters = [7]
  stFac.players[1].gold = 11
  stFac.players[1].hand = [dragonId, factoryId]
  stFac.players[1].city = []

  const b1 = driver.bot(driver.project(stFac, 1), 1)
  assert.deepEqual(b1, { type: 'build', cardId: factoryId })
  const sFac2 = act(stFac, seats, 1, b1).state
  const b2 = driver.bot(driver.project(sFac2, 1), 1)
  assert.deepEqual(b2, { type: 'build', cardId: dragonId })
})

test('AI v1.1.0 tactics: Statue drafts King (#4), Warlord breaks 5-color/Statue & respects Imperial Treasury', () => {
  const seats = [1, 2, 3, 4]

  // A. Player with Statue strongly prefers King (#4) during draft
  const stDraft = makeControlledState(seats, {
    round: 5,
    phase: 'draft_pick',
    crownSeat: 2,
  })
  stDraft.draft.plan = [{ seat: 1, discardAfter: false }]
  stDraft.draft.stepIndex = 0
  stDraft.draft.pool = [4, 5, 6]
  stDraft.players[1].city = [
    { cardId: findCardId('statue'), builtRound: 2 },
    { cardId: findCardId('manor', 0), builtRound: 1 },
    { cardId: findCardId('castle', 0), builtRound: 2 },
    { cardId: findCardId('temple', 0), builtRound: 2 },
    { cardId: findCardId('tavern', 0), builtRound: 3 },
  ]
  const pick = driver.bot(driver.project(stDraft, 1), 1)
  assert.deepEqual(pick, { type: 'draft_pick', character: 4 })

  // B. Warlord targets Crown-holding Statue on 6/7 opponent over irrelevant cheap district
  const statueId = findCardId('statue')
  const stWar = makeControlledState(seats, {
    round: 6,
    phase: 'turn_actions',
    currentCharacter: 8,
    crownSeat: 2,
    turn: {
      seat: 1,
      character: 8,
      buildsLeft: 0,
      abilityUsed: false,
      taxCollected: true,
      labUsed: false,
      smithyUsed: false,
      drawnOptions: [],
    },
  })
  stWar.players[1].characters = [8]
  stWar.players[1].gold = 4
  stWar.players[1].hand = []
  stWar.players[2].city = [
    { cardId: statueId, builtRound: 2 }, // 3g -> destroy 2g, denies +5 crown points & stalls 6/7!
    { cardId: findCardId('manor', 0), builtRound: 1 },
    { cardId: findCardId('temple', 0), builtRound: 1 },
    { cardId: findCardId('tavern', 0), builtRound: 1 },
    { cardId: findCardId('watchtower', 0), builtRound: 1 },
    { cardId: findCardId('church', 0), builtRound: 2 },
  ]
  stWar.players[3].city = [{ cardId: findCardId('castle', 0), builtRound: 1 }]
  const warAct = driver.bot(driver.project(stWar, 1), 1)
  assert.deepEqual(warAct, { type: 'warlord_destroy', targetSeat: 2, cardId: statueId })

  // C. Warlord holding Imperial Treasury in final round avoids wasting gold on irrelevant 5-cost district
  const stTreas = makeControlledState(seats, {
    round: 7,
    finalRound: true,
    phase: 'turn_actions',
    currentCharacter: 8,
    turn: {
      seat: 1,
      character: 8,
      buildsLeft: 0,
      abilityUsed: false,
      taxCollected: true,
      labUsed: false,
      smithyUsed: false,
      drawnOptions: [],
    },
  })
  stTreas.players[1].characters = [8]
  stTreas.players[1].gold = 4
  stTreas.players[1].hand = []
  stTreas.players[1].city = [{ cardId: findCardId('imperial_treasury'), builtRound: 2 }]
  stTreas.players[2].city = [{ cardId: findCardId('palace', 0), builtRound: 1 }] // costs 4g to destroy on a 1-district player!
  const treasAct = driver.bot(driver.project(stTreas, 1), 1)
  assert.deepEqual(treasAct, { type: 'end_turn' })
})

test('FFG 2016 v1.2.0: Abilities (Assassin, Thief, Magician, Tax, Warlord, Lab, Smithy) can run BEFORE resource step, while build/end_turn still require resources first', () => {
  const seats = [1, 2, 3]
  const tavernId = findCardId('tavern', 0)
  const manorId = findCardId('manor', 0)

  // A. Assassin kills #4 (King) during turn_resource BEFORE taking gold; build & end_turn rejected until resource taken
  const stA = makeControlledState(seats, {
    round: 1,
    phase: 'turn_resource',
    currentCharacter: 1,
    calledCharacters: [1],
    revealedCharacters: [{ character: 1, seat: 1, dead: false }],
    turn: {
      seat: 1,
      character: 1,
      buildsLeft: 1,
      abilityUsed: false,
      taxCollected: false,
      labUsed: false,
      smithyUsed: false,
      drawnOptions: [],
    },
  })
  stA.players[1].characters = [1, 5]
  stA.players[1].gold = 4
  stA.players[1].hand = [tavernId]
  stA.players[2].characters = [4, 6]
  stA.players[3].characters = [3, 8]

  // Build & end_turn must be blocked before resource step
  assert.equal(act(stA, seats, 1, { type: 'build', cardId: tavernId }).error?.code, 'BAD_PHASE')
  assert.equal(act(stA, seats, 1, { type: 'end_turn' }).error?.code, 'BAD_PHASE')

  // Assassin kills #4 BEFORE taking resources -> succeeds and remains in turn_resource!
  const k1 = act(stA, seats, 1, { type: 'assassin_kill', targetCharacter: 4 })
  assert.ok(!k1.error, k1.error?.message)
  assert.equal(k1.state.phase, 'turn_resource')
  assert.equal(k1.state.assassinated, 4)
  assert.equal(k1.state.turn.abilityUsed, true)

  // Now take gold -> enters turn_actions, then end turn -> skips #2 (unpicked), lands on #3 (seat 3)
  const k2 = act(k1.state, seats, 1, { type: 'take_gold' })
  assert.ok(!k2.error)
  assert.equal(k2.state.phase, 'turn_actions')
  const k3 = act(k2.state, seats, 1, { type: 'end_turn' })
  assert.ok(!k3.error)
  assert.equal(k3.state.currentCharacter, 3)

  // Seat 3 ends #3 -> #4 (King) MUST be skipped, lands directly on #5 (seat 1)
  const k4 = act(k3.state, seats, 3, { type: 'take_gold' })
  const k5 = act(k4.state, seats, 3, { type: 'end_turn' })
  assert.equal(k5.state.currentCharacter, 5)
  assert.ok(k5.state.log.some((l) => l.text.includes('4 号 国王 已被刺杀，本轮跳过回合')))
  assert.ok(!k5.state.log.some((l) => l.text.startsWith('叫号 4 号')))

  // Seat 2 STILL plays their OTHER character (#6 Merchant) after #5 finishes!
  const k6 = act(k5.state, seats, 1, { type: 'take_gold' })
  const k7 = act(k6.state, seats, 1, { type: 'end_turn' })
  assert.equal(k7.state.currentCharacter, 6)
  assert.equal(k7.state.turn.seat, 2)

  // B. Laboratory & Smithy & Warlord Tax before resource step
  const stB = makeControlledState(seats, {
    round: 2,
    phase: 'turn_resource',
    currentCharacter: 8,
    calledCharacters: [1, 2, 3, 4, 5, 6, 7, 8],
    revealedCharacters: [{ character: 8, seat: 1, dead: false }],
    turn: {
      seat: 1,
      character: 8,
      buildsLeft: 1,
      abilityUsed: false,
      taxCollected: false,
      labUsed: false,
      smithyUsed: false,
      drawnOptions: [],
    },
  })
  stB.players[1].characters = [8]
  stB.players[1].gold = 2
  stB.players[1].hand = [manorId]
  stB.players[1].city = [
    { cardId: findCardId('watchtower', 0), builtRound: 1 },
    { cardId: findCardId('laboratory'), builtRound: 1 },
    { cardId: findCardId('smithy'), builtRound: 1 },
  ]
  const b1 = act(stB, seats, 1, { type: 'collect_tax' })
  assert.ok(!b1.error)
  assert.equal(b1.state.phase, 'turn_resource')
  assert.equal(b1.state.players[1].gold, 3)
  const b2 = act(b1.state, seats, 1, { type: 'use_laboratory', cardId: manorId })
  assert.ok(!b2.error)
  assert.equal(b2.state.phase, 'turn_resource')
  assert.equal(b2.state.players[1].gold, 5)
  const b3 = act(b2.state, seats, 1, { type: 'use_smithy' })
  assert.ok(!b3.error)
  assert.equal(b3.state.phase, 'turn_resource')
  assert.equal(b3.state.players[1].gold, 3)
  assert.equal(b3.state.players[1].hand.length, 3)
})

test('FFG 2016 v1.2.0: Thief cannot target faceup discarded characters', () => {
  const seats = [1, 2, 3, 4]
  const st = makeControlledState(seats, {
    round: 1,
    phase: 'turn_resource',
    currentCharacter: 2,
    calledCharacters: [1, 2],
    draft: {
      pool: [],
      faceup: [3, 6],
      facedown: [7],
      initialFacedown: 7,
      plan: [],
      stepIndex: 4,
      awaitingDiscard: false,
    },
    turn: {
      seat: 1,
      character: 2,
      buildsLeft: 1,
      abilityUsed: false,
      taxCollected: false,
      labUsed: false,
      smithyUsed: false,
      drawnOptions: [],
    },
  })
  st.draft.faceup = [3, 6]
  st.players[1].characters = [2]
  const bad = act(st, seats, 1, { type: 'thief_steal', targetCharacter: 6 })
  assert.equal(bad.error?.code, 'INVALID_TARGET')
  const ok = act(st, seats, 1, { type: 'thief_steal', targetCharacter: 5 })
  assert.ok(!ok.error, ok.error?.message)
  assert.equal(ok.state.robbed, 5)
  assert.equal(ok.state.phase, 'turn_resource')
})
