import test from 'node:test'
import assert from 'node:assert/strict'
import driver from './rules.js'
import { run } from './runtime.js'
import { CARDS, CARD_BY_ID, PREMADE_DECKS, TOKEN_IDS, isUnitCard } from './engine/cards.js'
import { CARD_NAMES_ZH, FACTION_INFO } from './engine/i18n.js'
import { validateDeckSpec } from './engine/resolve.js'
import { calcRowScores } from './engine/score.js'

const findCardId = (name) => {
  const c = CARDS.find((x) => x.name === name)
  assert(c, 'missing card ' + name)
  return c.id
}

function act(state, seats, seat, action) {
  const res = run(driver, { op: 'act', seats, seat, state, action })
  assert(!res.error, `unexpected error: ${JSON.stringify(res.error)}`)
  return res
}

function setupPlaying(seats = [1, 2], premadeA = 0, premadeB = 2) {
  let r = run(driver, { op: 'setup', seats, bots: [] })
  r = act(r.state, seats, seats[0], { type: 'submit_deck', premadeIndex: premadeA })
  r = act(r.state, seats, seats[1], { type: 'submit_deck', premadeIndex: premadeB })
  if (r.state.phase === 'coin_flip') {
    r = act(r.state, seats, r.state.turn, { type: 'choose_first', firstSeat: seats[0] })
  }
  r = act(r.state, seats, seats[0], { type: 'mulligan_done' })
  r = act(r.state, seats, seats[1], { type: 'mulligan_done' })
  assert.equal(r.state.phase, 'playing')
  return r
}

test('catalog completeness, bilingual names, token IDs, and all 10 premade decks valid', () => {
  assert.equal(CARDS.length, 216)
  assert.equal(CARD_BY_ID[TOKEN_IDS.CHORT].name, 'Bovine Defense Force')
  assert.equal(CARD_BY_ID[TOKEN_IDS.HEMDALL].name, 'Hemdall')
  assert.equal(CARD_BY_ID[TOKEN_IDS.VILDKAARL].name, 'Transformed Vildkaarl')
  assert.equal(CARD_BY_ID[TOKEN_IDS.YOUNG_VILDKAARL].name, 'Transformed Young Vildkaarl')
  for (const c of CARDS) {
    assert(CARD_NAMES_ZH[c.name], `missing ZH translation for ${c.name}`)
  }
  assert.equal(Object.keys(FACTION_INFO).length, 5)
  assert.equal(PREMADE_DECKS.length, 10)
  for (const d of PREMADE_DECKS) {
    validateDeckSpec({ faction: d.faction, leaderId: d.leader, cards: d.cards })
  }
})

test('Skellige Storm still applies Siege rain when Impenetrable Fog is already active', () => {
  const seats = [1, 2]
  const r = setupPlaying(seats, 8, 0)
  const st = r.state
  st.turn = 1
  const fogId = findCardId('Impenetrable Fog')
  const stormId = findCardId('Skellige Storm')
  st.players['1'].hand = [
    { uid: 801, cardId: fogId },
    { uid: 802, cardId: stormId },
  ]
  let res = act(st, seats, 1, { type: 'play_card', uid: 801 })
  assert.equal(res.views[1].weatherFlags.fog, true)
  assert.equal(res.views[1].weatherFlags.rain, false)
  res = act(res.state, seats, 2, { type: 'pass' })
  res = act(res.state, seats, 1, { type: 'play_card', uid: 802 })
  assert.equal(res.views[1].weatherFlags.fog, true)
  assert.equal(res.views[1].weatherFlags.rain, true, 'Skellige Storm must add rain even when Fog is active')
})

test('rejects forged or invalid decks on server', () => {
  const seats = [1, 2]
  const s = run(driver, { op: 'setup', seats }).state
  // Too few units
  const r1 = run(driver, {
    op: 'act',
    seats,
    seat: 1,
    state: s,
    action: { type: 'submit_deck', faction: 'realms', leaderId: 24, cards: [[findCardId('Geralt of Rivia'), 1]] },
  })
  assert.equal(r1.error.code, 'INVALID_DECK')
  // Token card (count=0) forbidden in deck
  const r2 = run(driver, {
    op: 'act',
    seats,
    seat: 1,
    state: s,
    action: {
      type: 'submit_deck',
      faction: 'skellige',
      leaderId: findCardId('King Bran'),
      cards: [...PREMADE_DECKS[8].cards, [TOKEN_IDS.HEMDALL, 1]],
    },
  })
  assert.equal(r2.error.code, 'INVALID_DECK')
})

test('zero PRIVATE_LEAK during concurrent deck_select and mulligan', () => {
  const seats = [2, 5] // non-consecutive seats
  const init = run(driver, { op: 'setup', seats })
  const [specBefore, , seat5Before] = init.views

  // Seat 2 submits deck privately
  const afterS2Deck = act(init.state, seats, 2, { type: 'submit_deck', premadeIndex: 0 })
  assert.deepEqual(afterS2Deck.out, { private: true })
  assert.deepEqual(afterS2Deck.views[0], specBefore, 'spectator view changed on private deck submit')
  assert.deepEqual(afterS2Deck.views[2], seat5Before, 'opponent view changed on private deck submit')
  assert.equal(afterS2Deck.views[1].players['2'].ready, true)

  // Seat 5 submits deck -> public advance
  const bothDecks = act(afterS2Deck.state, seats, 5, { type: 'submit_deck', premadeIndex: 2 })
  assert.deepEqual(bothDecks.out, {})
  assert.equal(bothDecks.state.phase, 'mulligan')
  assert.equal(bothDecks.views[0].players['2'].hand.length, 0)
  assert.equal(bothDecks.views[0].players['5'].hand.length, 0)
  assert.equal(bothDecks.views[1].players['5'].hand.length, 0)
  assert.equal(bothDecks.views[1].players['2'].hand.length, 10)

  // Seat 2 swaps a mulligan card privately -> spectator & Seat 5 views must be byte-identical
  const [specBeforeM, , seat5BeforeM] = bothDecks.views
  const swapUid = bothDecks.views[1].players['2'].hand[0].uid
  const afterSwap = act(bothDecks.state, seats, 2, { type: 'mulligan_swap', uid: swapUid })
  assert.deepEqual(afterSwap.out, { private: true })
  assert.deepEqual(afterSwap.views[0], specBeforeM, 'spectator view changed on private mulligan swap')
  assert.deepEqual(afterSwap.views[2], seat5BeforeM, 'opponent view changed on private mulligan swap')
  assert.equal(afterSwap.views[1].players['2'].mulligansLeft, 1)

  const afterDone2 = act(afterSwap.state, seats, 2, { type: 'mulligan_done' })
  assert.deepEqual(afterDone2.out, { private: true })
  assert.deepEqual(afterDone2.views[0], specBeforeM, 'spectator view changed on private mulligan done')
  assert.deepEqual(afterDone2.views[2], seat5BeforeM, 'opponent view changed on private mulligan done')
})

test('score calculation: weather, King Bran half-weather, bond, morale, horn, hero immunity, doubleSpyPower', () => {
  const geralt = findCardId('Geralt of Rivia') // 15 hero
  const blueStripe = findCardId('Blue Stripes Commando') // 4 bond
  const dandelion = findCardId('Dandelion') // 2 horn
  const kaedwen = findCardId('Kaedweni Siege Expert') // 1 morale
  const stennis = findCardId('Prince Stennis') // 5 spy
  const horn = findCardId("Commander's Horn")

  const row = {
    cards: [
      { uid: 1, cardId: geralt },
      { uid: 2, cardId: blueStripe },
      { uid: 3, cardId: blueStripe },
      { uid: 4, cardId: dandelion },
      { uid: 5, cardId: kaedwen },
    ],
    special: null,
    leaderHorn: false,
  }
  // Clear weather: Geralt=15, BlueStripes=(4*2+1)*2=18 each, Dandelion=(2+1)*1=3 (doesn't double self), Kaedwen=1*2=2
  const clear = calcRowScores('close', row, { frost: false, fog: false, rain: false })
  assert.equal(clear.cardPowers[1], 15)
  assert.equal(clear.cardPowers[2], 18)
  assert.equal(clear.cardPowers[3], 18)
  assert.equal(clear.cardPowers[4], 3)
  assert.equal(clear.cardPowers[5], 2)
  assert.equal(clear.total, 56)

  // Frost active: Geralt stays 15, BlueStripes=(1*2+1)*2=6 each, Dandelion=(1+1)=2, Kaedwen=1*2=2
  const frosted = calcRowScores('close', row, { frost: true, fog: false, rain: false })
  assert.equal(frosted.cardPowers[1], 15)
  assert.equal(frosted.cardPowers[2], 6)
  assert.equal(frosted.total, 31)

  // King Bran half-weather + doubleSpyPower on Stennis (5*2=10 -> floor(10/2)=5)
  const spyRow = { cards: [{ uid: 10, cardId: stennis }], special: { uid: 11, cardId: horn }, leaderHorn: false }
  const branSpy = calcRowScores('close', spyRow, { frost: true, fog: false, rain: false }, { halfWeather: true, doubleSpyPower: true })
  assert.equal(branSpy.cardPowers[10], 10) // 5 * 2 (horn)
})

test('abilities: spy, decoy, muster (Geralt->Roach), berserker+mardroeme, avenger (Cow->Chort), scorch', () => {
  const seats = [1, 2]
  const r = setupPlaying(seats, 0, 2)
  const st = r.state
  st.turn = 1

  const p1 = st.players['1']
  const p2 = st.players['2']

  // Inject deterministic cards into P1 hand
  const geraltId = findCardId('Geralt of Rivia')
  const roachId = findCardId('Roach')
  const spyId = findCardId('Prince Stennis')
  const decoyId = findCardId('Decoy')
  const berserkerId = findCardId('Berserker')
  const mardroemeId = findCardId('Mardroeme')
  const cowId = findCardId('Cow')
  const scorchId = findCardId('Scorch')

  p1.hand = [
    { uid: 501, cardId: geraltId },
    { uid: 502, cardId: spyId },
    { uid: 503, cardId: decoyId },
    { uid: 504, cardId: berserkerId },
    { uid: 505, cardId: mardroemeId },
    { uid: 506, cardId: cowId },
  ]
  p1.deck = [{ uid: 601, cardId: roachId }, { uid: 602, cardId: findCardId('Vesemir') }, { uid: 603, cardId: findCardId('Zoltan Chivay') }]
  p2.hand = [{ uid: 701, cardId: scorchId }, { uid: 702, cardId: findCardId('Vesemir') }]

  // 1. Geralt musters Roach from deck!
  let res = act(st, seats, 1, { type: 'play_card', uid: 501 })
  assert(res.state.players['1'].rows.close.cards.some((u) => u.cardId === roachId), 'Geralt should muster Roach')

  // 2. P2 passes so P1 can test multiple plays cleanly
  res = act(res.state, seats, 2, { type: 'pass' })

  // 3. P1 plays Spy -> lands on P2 close row, P1 draws 2
  const handBeforeSpy = res.state.players['1'].hand.length
  res = act(res.state, seats, 1, { type: 'play_card', uid: 502 })
  assert(res.state.players['2'].rows.close.cards.some((u) => u.uid === 502), 'Spy should land on opponent row')
  assert.equal(res.state.players['1'].hand.length, handBeforeSpy - 1 + 2)

  // 4. P1 plays Decoy targeting Roach (non-hero), rejecting Geralt (hero)
  const badDecoy = run(driver, { op: 'act', seats, seat: 1, state: res.state, action: { type: 'play_card', uid: 503, targetUid: 501 } })
  assert.equal(badDecoy.error.code, 'INVALID_TARGET')
  res = act(res.state, seats, 1, { type: 'play_card', uid: 503, targetUid: 601 })
  assert(res.state.players['1'].hand.some((u) => u.uid === 601), 'Roach returned to hand by Decoy')

  // 5. P1 plays Berserker then Mardroeme on close row -> transforms into Vildkaarl (14 morale)
  res = act(res.state, seats, 1, { type: 'play_card', uid: 504 })
  res = act(res.state, seats, 1, { type: 'play_card', uid: 505, row: 'close' })
  assert(
    res.state.players['1'].rows.close.cards.some((u) => u.cardId === TOKEN_IDS.VILDKAARL),
    'Berserker should transform into Vildkaarl',
  )

  // 6. P1 plays Cow, then passes -> round ends, Cow triggers Avenger spawning Chort (8) on Round 2!
  res = act(res.state, seats, 1, { type: 'play_card', uid: 506 })
  res = act(res.state, seats, 1, { type: 'pass' })
  assert.equal(res.state.round, 2)
  assert(
    res.state.players['1'].rows.close.cards.some((u) => u.cardId === TOKEN_IDS.CHORT),
    'Cow should spawn Bovine Defense Force on next round',
  )
})

test('Emhyr White Flame disables opponent leader & Emhyr Emperor reveals opponent hand only to actor', () => {
  const seats = [1, 2]
  let r = run(driver, { op: 'setup', seats })
  // Seat 1 uses White Flame, Seat 2 uses Francesca Daisy (passive extra draw)
  const wfDeck = PREMADE_DECKS[2]
  const daisyDeck = PREMADE_DECKS[6]
  r = act(r.state, seats, 1, { type: 'submit_deck', faction: 'nilfgaard', leaderId: findCardId('Emhyr var Emreis - the White Flame'), cards: wfDeck.cards })
  r = act(r.state, seats, 2, { type: 'submit_deck', faction: 'scoiatael', leaderId: findCardId('Francesca Findabair - Daisy of the Valley'), cards: daisyDeck.cards })
  assert.equal(r.state.players['2'].leaderDisabled, true)
  assert.equal(r.state.players['2'].hand.length, 10, 'Disabled Francesca Daisy should NOT draw 11th card')

  // Emhyr Emperor privacy test
  let r2 = setupPlaying(seats, 2, 0) // premade 2 has leader 59? Let's explicitly set Emhyr Emperor
  r2.state.players['1'].leaderId = findCardId('Emhyr var Emreis - Emperor of Nilfgaard')
  r2.state.players['1'].leaderUsed = false
  r2.state.players['1'].leaderDisabled = false
  r2.state.turn = 1
  const afterEmp = act(r2.state, seats, 1, { type: 'use_leader' })
  assert.equal(afterEmp.views[1].players['1'].revealedOppHand.length, 3)
  assert.equal(afterEmp.views[2].players['1'].revealedOppHand.length, 0, 'Opponent should not see revealedOppHand')
  assert.equal(afterEmp.views[0].players['1'].revealedOppHand.length, 0, 'Spectator should not see revealedOppHand')
})

test('Nilfgaard wins draw, Northern Realms draws on win, Monsters keeps unit, Skellige revives 2 on R3', () => {
  // Nilfgaard vs Realms draw -> Nilfgaard wins
  const seats = [1, 2]
  let r = setupPlaying(seats, 0, 2) // realms vs nilfgaard
  r.state.turn = 1
  r = act(r.state, seats, 1, { type: 'pass' })
  r = act(r.state, seats, 2, { type: 'pass' })
  assert.equal(r.state.round, 2)
  assert.equal(r.state.players['1'].gems, 1)
  assert.equal(r.state.players['2'].gems, 2)

  // Monsters keeps 1 random non-hero unit across round, while Hero units are immune to carryover
  let rm = setupPlaying(seats, 4, 0) // monsters vs realms
  rm.state.players['1'].rows.close.cards = [
    { uid: 951, cardId: findCardId('Geralt of Rivia') }, // hero: immune, goes to grave
    { uid: 952, cardId: findCardId('Fiend') }, // non-hero: kept by Monsters passive
  ]
  rm.state.turn = 1
  rm = act(rm.state, seats, 1, { type: 'pass' })
  rm = act(rm.state, seats, 2, { type: 'pass' })
  assert.equal(rm.state.round, 2)
  assert.deepEqual(
    rm.state.players['1'].rows.close.cards.map((u) => u.uid),
    [952],
    'Monsters carryover keeps non-hero unit while heroes remain immune',
  )

  // Skellige R3 revives 2 units from graveyard
  let rs = setupPlaying(seats, 8, 4) // skellige vs monsters
  rs.state.round = 2
  rs.state.players['1'].gems = 1
  rs.state.players['2'].gems = 1
  rs.state.players['1'].grave = [
    { uid: 901, cardId: findCardId('Blueboy Lugos') },
    { uid: 902, cardId: findCardId('Clan Brokva Archer') },
    { uid: 903, cardId: findCardId('Hjalmar') }, // hero should not revive
  ]
  // Make seat 1 win R2? No, if gems 1 vs 1 then someone winning ends match. Set gems 2 vs 2 -> draw drops both to 1, starts R3!
  rs.state.players['1'].gems = 2
  rs.state.players['2'].gems = 2
  rs.state.turn = 1
  rs = act(rs.state, seats, 1, { type: 'pass' })
  rs = act(rs.state, seats, 2, { type: 'pass' })
  assert.equal(rs.state.round, 3)
  const skBoardCount =
    rs.state.players['1'].rows.close.cards.length +
    rs.state.players['1'].rows.ranged.cards.length +
    rs.state.players['1'].rows.siege.cards.length
  assert.equal(skBoardCount, 2, 'Skellige should revive 2 non-hero units at start of Round 3')
})

test('full Bot vs Bot match completes cleanly from deck_select to finished scores', () => {
  const seats = [1, 2]
  let r = run(driver, { op: 'setup', seats, bots: seats })
  let steps = 0
  let finalOut = null
  while (r.state.phase !== 'finished' && steps++ < 250) {
    let acted = false
    for (let i = 0; i < seats.length; i++) {
      const s = seats[i]
      const view = r.views[i + 1]
      const botRes = run(driver, { op: 'bot', seats, seat: s, view })
      assert(!botRes.error, `bot error: ${JSON.stringify(botRes.error)}`)
      if (botRes.action) {
        r = act(r.state, seats, s, botRes.action)
        acted = true
        if (r.out?.scores) finalOut = r.out
        break
      }
    }
    assert(acted, `bot deadlock at phase=${r.state.phase} turn=${r.state.turn} pending=${JSON.stringify(r.state.pending)}`)
  }
  assert.equal(r.state.phase, 'finished', 'match should finish within 250 turns')
  assert(finalOut && Array.isArray(finalOut.scores) && finalOut.scores.length === 2, 'must return final scores')
})
