import { randomInt } from 'node:crypto'
import { action, view, TABLE_CARDS, QUICK_LINES } from './contract.js'
import { ensure } from './runtime.js'
import { decideBot } from './bot.js'

const DEAL_MS = 1800
const REVEAL_MS = 2600
const AIM_MS = 3200
const CHAOS_CHOOSE_MS = 4500
const RESULT_MS = 2200
const MIN_AIM_PULL_MS = 450

function shuffle(list) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function buildDeck(mode, tableCard) {
  const deck = []
  if (mode === 'classic') {
    for (let i = 0; i < 6; i++) deck.push('Q', 'K', 'A')
    deck.push('J', 'J')
  } else if (mode === 'devil') {
    // 20 cards: replace 1 copy of tableCard with 1 Devil's Card ('D')
    for (const rank of TABLE_CARDS) {
      const cnt = rank === tableCard ? 5 : 6
      for (let i = 0; i < cnt; i++) deck.push(rank)
    }
    deck.push('J', 'J', 'D')
  } else {
    // chaos: replace 1 copy of two non-table ranks (or 1 table + 1 non-table) with Master ('M') & Chaos ('C')
    const others = TABLE_CARDS.filter((r) => r !== tableCard)
    for (const rank of TABLE_CARDS) {
      const cnt = rank === others[0] || rank === others[1] ? 5 : 6
      for (let i = 0; i < cnt; i++) deck.push(rank)
    }
    deck.push('J', 'J', 'M', 'C')
  }
  return shuffle(deck)
}

function playerBySeat(state, seat) {
  return state.players.find((p) => p.seat === seat)
}

function alivePlayers(state) {
  return state.players.filter((p) => p.alive)
}

function nextSeatMatching(state, fromSeat, pred) {
  const idx = state.players.findIndex((p) => p.seat === fromSeat)
  const n = state.players.length
  for (let step = 1; step <= n; step++) {
    const p = state.players[(idx + step) % n]
    if (pred(p)) return p.seat
  }
  return null
}

function computeMustCall(state) {
  if (state.phase !== 'turn' || !state.lastPlay) return false
  const withCards = state.players.filter((p) => p.alive && p.hand.length > 0)
  return withCards.length === 1 && withCards[0].seat === state.turnSeat
}

function scheduleBotThink(state) {
  state.botDelayMs = 1350 + randomInt(1650)
}

function startRound(state, starterSeat) {
  const alive = alivePlayers(state)
  if (alive.length <= 1) {
    finishMatch(state)
    return
  }
  state.round += 1
  const tc = TABLE_CARDS[randomInt(TABLE_CARDS.length)]
  state.tableCard = tc
  const deck = buildDeck(state.mode, tc)
  let ptr = 0
  for (const p of state.players) {
    if (p.alive) {
      p.hand = deck.slice(ptr, ptr + 5)
      ptr += 5
    } else {
      p.hand = []
    }
  }
  const starter = playerBySeat(state, starterSeat)
  state.turnSeat = starter && starter.alive ? starter.seat : alive[0].seat
  state.pileCount = 0
  state.lastPlay = null
  state.reveal = null
  state.roulette = null
  state.rouletteQueue = []
  state.phase = 'deal'
  state.phaseLeftMs = DEAL_MS
  state.turnLeftMs = state.turnSec * 1000
  state.eventSeq += 1
  scheduleBotThink(state)
}

function finishMatch(state) {
  const alive = alivePlayers(state)
  state.winnerSeat = alive[0]?.seat ?? state.seats[0]
  state.phase = 'finished'
  state.turnSeat = null
  state.turnLeftMs = 0
  state.phaseLeftMs = 0
  state.eventSeq += 1
}

function computeScores(state) {
  // Safe integers ordered by state.seats: survivor gets 100, eliminated ordered by survival duration
  return state.seats.map((seat) => {
    const p = playerBySeat(state, seat)
    if (p.alive) return 100
    return p.eliminatedOrder * 15
  })
}

function beginNextRoulette(state) {
  while (state.rouletteQueue.length > 0) {
    const item = state.rouletteQueue.shift()
    const actor = playerBySeat(state, item.actorSeat)
    if (item.needsTarget) {
      const chooser = playerBySeat(state, item.chooserSeat)
      const validTargets = state.players.filter((p) => p.alive && p.seat !== item.chooserSeat)
      if (!chooser || !chooser.alive || !validTargets.length) continue
      state.phase = 'roulette_aim'
      state.phaseLeftMs = CHAOS_CHOOSE_MS
      state.aimElapsedMs = 0
      state.roulette = {
        actorSeat: validTargets[0].seat,
        chooserSeat: item.chooserSeat,
        needsTarget: true,
        chamber: validTargets[0].shotsFired,
        outcome: 'aiming',
        reason: item.reason,
        remainingQueue: state.rouletteQueue.length,
        seq: ++state.eventSeq,
      }
      scheduleBotThink(state)
      return true
    }
    if (!actor || !actor.alive) continue
    state.phase = 'roulette_aim'
    state.phaseLeftMs = AIM_MS
    state.aimElapsedMs = 0
    state.roulette = {
      actorSeat: actor.seat,
      chooserSeat: null,
      needsTarget: false,
      chamber: actor.shotsFired,
      outcome: 'aiming',
      reason: item.reason,
      remainingQueue: state.rouletteQueue.length,
      seq: ++state.eventSeq,
    }
    scheduleBotThink(state)
    return true
  }
  return false
}

function resolveTriggerPull(state) {
  const r = state.roulette
  if (!r || state.phase !== 'roulette_aim') return
  const actor = playerBySeat(state, r.actorSeat)
  if (!actor || !actor.alive) {
    state.phase = 'roulette_result'
    state.phaseLeftMs = 600
    return
  }
  const chamber = actor.shotsFired
  const bang = chamber >= 5 || chamber === actor.bulletSlot
  actor.shotsFired = Math.min(6, actor.shotsFired + 1)
  if (bang) {
    actor.alive = false
    actor.hand = []
    state.elimCount += 1
    actor.eliminatedOrder = state.elimCount
  }
  state.lastRouletteActor = actor.seat
  state.roulette = {
    ...r,
    needsTarget: false,
    chamber: actor.shotsFired,
    outcome: bang ? 'bang' : 'click',
    remainingQueue: state.rouletteQueue.length,
    seq: ++state.eventSeq,
  }
  state.phase = 'roulette_result'
  state.phaseLeftMs = RESULT_MS
}

function applyPlay(state, seat, indices) {
  if (state.phase !== 'turn' || state.turnSeat !== seat) return false
  const p = playerBySeat(state, seat)
  if (!p || !p.alive) return false
  if (computeMustCall(state)) return false
  const uniq = [...new Set(indices)]
  if (uniq.length !== indices.length || uniq.length < 1 || uniq.length > 3) return false
  if (uniq.some((i) => i < 0 || i >= p.hand.length)) return false
  const chosenCards = uniq.map((i) => p.hand[i])
  const hasSpecial = chosenCards.some((c) => c === 'D' || c === 'M' || c === 'C')
  if (hasSpecial && chosenCards.length !== 1) return false

  const drop = new Set(uniq)
  p.hand = p.hand.filter((_, i) => !drop.has(i))
  state.pileCount += chosenCards.length
  state.lastPlay = {
    seat,
    cards: chosenCards,
    count: chosenCards.length,
    claimedCard: state.tableCard,
    seq: ++state.eventSeq,
  }

  // Advance turn to next alive player who still has cards; if somehow none, start new round
  const next = nextSeatMatching(state, seat, (pl) => pl.alive && pl.hand.length > 0)
  if (next === null) {
    startRound(state, seat)
    return true
  }
  state.turnSeat = next
  state.turnLeftMs = state.turnSec * 1000
  scheduleBotThink(state)
  return true
}

function applyCall(state, seat) {
  if (state.phase !== 'turn' || state.turnSeat !== seat || !state.lastPlay) return false
  const accuser = playerBySeat(state, seat)
  if (!accuser || !accuser.alive) return false

  const lp = state.lastPlay
  const cards = lp.cards
  let outcome = 'innocent'
  const queue = []

  if (cards.includes('D')) {
    outcome = 'devil'
    // All alive players EXCEPT the card player must face roulette in clockwise order!
    const idx = state.players.findIndex((p) => p.seat === lp.seat)
    for (let step = 1; step < state.players.length; step++) {
      const target = state.players[(idx + step) % state.players.length]
      if (target.alive && target.seat !== lp.seat) {
        queue.push({ actorSeat: target.seat, chooserSeat: null, needsTarget: false, reason: 'devil' })
      }
    }
  } else if (cards.includes('C')) {
    outcome = 'chaos'
    queue.push({ actorSeat: seat, chooserSeat: lp.seat, needsTarget: true, reason: 'chaos' })
  } else if (cards.includes('M')) {
    outcome = 'master'
    // Master card is valid & hits accuser with 2 consecutive pulls
    queue.push({ actorSeat: seat, chooserSeat: null, needsTarget: false, reason: 'master' })
    queue.push({ actorSeat: seat, chooserSeat: null, needsTarget: false, reason: 'master' })
  } else {
    const allValid = cards.every((c) => c === state.tableCard || c === 'J')
    if (allValid) {
      outcome = 'innocent'
      queue.push({ actorSeat: seat, chooserSeat: null, needsTarget: false, reason: 'innocent' })
    } else {
      outcome = 'liar'
      queue.push({ actorSeat: lp.seat, chooserSeat: null, needsTarget: false, reason: 'liar' })
    }
  }

  state.reveal = {
    accuserSeat: seat,
    accusedSeat: lp.seat,
    cards: [...cards],
    outcome,
    seq: ++state.eventSeq,
  }
  state.rouletteQueue = queue
  state.phase = 'reveal'
  state.phaseLeftMs = REVEAL_MS
  state.turnLeftMs = 0
  return true
}

function applyChat(state, seat, act) {
  const p = playerBySeat(state, seat)
  if (!p) return false
  const canSpeak = state.phase === 'setup' || state.phase === 'finished' || p.alive
  if (!canSpeak) return false
  if (state.elapsed - p.lastChatAt < 450 && state.phase !== 'setup' && state.phase !== 'finished') return false
  let text = ''
  if (act.quick !== undefined) text = QUICK_LINES[act.quick]
  else text = (act.text ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80)
  if (!text) return false
  p.lastChatAt = state.elapsed
  state.chatSeq += 1
  state.chat.push({ id: state.chatSeq, seat, text, at: state.elapsed })
  if (state.chat.length > 24) state.chat.splice(0, state.chat.length - 24)
  return true
}

function updateBotGaze(state) {
  // Give AI patrons subtle, eerie tavern head-tracking toward active speaker/turn or slight tilt
  const alive = alivePlayers(state)
  if (alive.length < 2) return
  for (const p of state.players) {
    if (!state.bots.includes(p.seat) || !p.alive) continue
    if (state.elapsed < p.nextGazeAt) continue
    p.nextGazeAt = state.elapsed + 1400 + randomInt(2200)
    const focusSeat =
      state.phase === 'roulette_aim' && state.roulette
        ? state.roulette.actorSeat
        : state.turnSeat ?? alive[0].seat
    if (focusSeat === p.seat) {
      p.yaw = (randomInt(120) - 60) / 100
      p.pitch = -0.14 + (randomInt(16) - 8) / 100
      p.tilt = (randomInt(30) - 15) / 100
    } else {
      const myIdx = state.players.findIndex((x) => x.seat === p.seat)
      const fIdx = state.players.findIndex((x) => x.seat === focusSeat)
      const rel = (fIdx - myIdx + state.players.length) % state.players.length
      let targetYaw = 0
      if (state.players.length === 2) targetYaw = 0
      else if (rel === 1) targetYaw = -0.78
      else if (rel === state.players.length - 1) targetYaw = 0.78
      else targetYaw = 0
      p.yaw = clamp(targetYaw + (randomInt(18) - 9) / 100, -1.25, 1.25)
      p.pitch = (randomInt(14) - 7) / 100
      p.tilt = randomInt(4) === 0 ? (randomInt(2) ? 0.24 : -0.24) : 0
    }
    if (state.phase === 'turn' && !p.emote && state.elapsed - p.emoteAt > 6500 && randomInt(7) === 0) {
      const kinds = ['lean', 'nod', 'shake', 'knock']
      p.emote = kinds[randomInt(kinds.length)]
      p.emoteAt = state.elapsed
    }
  }
}

function setup({ seats, bots = [] }) {
  ensure(seats.length >= 2 && seats.length <= 4, 'PLAYER_COUNT', '骗子酒馆支持 2–4 人开局')
  const sorted = [...seats].sort((a, b) => a - b)
  const leader = sorted.find((s) => !bots.includes(s)) ?? sorted[0]
  return {
    seats: sorted,
    bots: [...bots],
    leader,
    phase: 'setup',
    mode: 'classic',
    turnSec: 25,
    clock: null,
    elapsed: 0,
    round: 0,
    tableCard: null,
    turnSeat: null,
    turnLeftMs: 0,
    phaseLeftMs: 0,
    aimElapsedMs: 0,
    botDelayMs: 1500,
    pileCount: 0,
    lastPlay: null,
    reveal: null,
    roulette: null,
    rouletteQueue: [],
    lastRouletteActor: null,
    elimCount: 0,
    winnerSeat: null,
    eventSeq: 0,
    chatSeq: 0,
    chat: [],
    players: sorted.map((seat, idx) => ({
      seat,
      character: idx % 4,
      alive: true,
      hand: [],
      bulletSlot: 0,
      shotsFired: 0,
      eliminatedOrder: 0,
      yaw: 0,
      pitch: 0,
      tilt: 0,
      emote: '',
      emoteAt: -1000,
      lastChatAt: -1000,
      nextGazeAt: 800 + idx * 350,
    })),
  }
}

function reduce(state, { seat, action: act }) {
  const p = playerBySeat(state, seat)
  ensure(p, 'NO_PLAYER', '当前席位不在牌桌中')

  if (act.type === 'chat') {
    const canSpeak = state.phase === 'setup' || state.phase === 'finished' || p.alive
    ensure(canSpeak, 'MUTED', '已淘汰玩家在对局中仅可旁听，无法公屏发言')
    const ok = applyChat(state, seat, act)
    ensure(ok, 'INVALID_CHAT', '发言内容为空或过于频繁')
    return {}
  }

  ensure(state.phase === 'setup', 'ALREADY_RUNNING', '对局已进入实时牌桌阶段')

  if (act.type === 'configure') {
    ensure(seat === state.leader, 'HOST_ONLY', '只有首座房主可以更改玩法模式')
    state.mode = act.mode
    if (act.turnSec !== undefined) state.turnSec = act.turnSec
    state.eventSeq += 1
    return {}
  }
  if (act.type === 'avatar') {
    p.character = act.character
    state.eventSeq += 1
    return {}
  }
  if (act.type === 'launch') {
    ensure(seat === state.leader, 'HOST_ONLY', '只有首座房主可以开桌发牌')
    for (const pl of state.players) {
      pl.bulletSlot = randomInt(6)
      pl.shotsFired = 0
      pl.alive = true
      pl.eliminatedOrder = 0
    }
    const firstSeat = state.seats[randomInt(state.seats.length)]
    startRound(state, firstSeat)
    return { running: true }
  }
  ensure(false, 'INVALID_PHASE', '请先等待房主开桌')
}

function frame(state, batch) {
  const now = typeof batch?.now === 'number' ? batch.now : 0
  const dt = state.clock === null ? 0 : Math.max(0, Math.min(250, now - state.clock))
  state.clock = now
  if (state.phase === 'setup' || state.phase === 'finished') return {}
  state.elapsed += dt

  // 1) Process live player inputs independently (invalid items never block batch)
  for (const item of batch?.inputs ?? []) {
    const parsed = action.safeParse(item.action)
    if (!parsed.success) continue
    const act = parsed.data
    const p = playerBySeat(state, item.seat)
    if (!p) continue

    if (act.type === 'look') {
      if (!p.alive) continue
      p.yaw = Math.round(clamp(act.yaw, -1.35, 1.35) * 100) / 100
      p.pitch = Math.round(clamp(act.pitch, -0.55, 0.45) * 100) / 100
      p.tilt = Math.round(clamp(act.tilt, -0.45, 0.45) * 100) / 100
    } else if (act.type === 'emote') {
      if (!p.alive || state.elapsed - p.emoteAt < 900) continue
      p.emote = act.kind
      p.emoteAt = state.elapsed
    } else if (act.type === 'chat') {
      applyChat(state, item.seat, act)
    } else if (act.type === 'play') {
      applyPlay(state, item.seat, act.indices)
    } else if (act.type === 'call') {
      applyCall(state, item.seat)
    } else if (act.type === 'pull' && state.phase === 'roulette_aim' && state.roulette) {
      const r = state.roulette
      if (r.needsTarget && r.chooserSeat === item.seat) {
        const tgt = playerBySeat(state, act.targetSeat)
        if (tgt && tgt.alive && tgt.seat !== item.seat) {
          r.actorSeat = tgt.seat
          r.needsTarget = false
          r.chamber = tgt.shotsFired
          r.seq = ++state.eventSeq
          state.phaseLeftMs = AIM_MS
          state.aimElapsedMs = 0
        }
      } else if (!r.needsTarget && r.actorSeat === item.seat && state.aimElapsedMs >= MIN_AIM_PULL_MS) {
        resolveTriggerPull(state)
      }
    }
  }

  // Clear expired emotes after 2.2s
  for (const p of state.players) {
    if (p.emote && state.elapsed - p.emoteAt > 2200) p.emote = ''
  }

  updateBotGaze(state)

  // 2) Advance authoritative phase & turn timers
  if (state.phase === 'deal') {
    state.phaseLeftMs = Math.max(0, state.phaseLeftMs - dt)
    if (state.phaseLeftMs === 0) {
      state.phase = 'turn'
      state.turnLeftMs = state.turnSec * 1000
      scheduleBotThink(state)
    }
  } else if (state.phase === 'turn') {
    state.turnLeftMs = Math.max(0, state.turnLeftMs - dt)
    // Bot autonomous decision inside realtime clock
    if (state.turnSeat !== null && state.bots.includes(state.turnSeat)) {
      state.botDelayMs -= dt
      if (state.botDelayMs <= 0) {
        const botView = project(state, state.turnSeat)
        const act = decideBot(botView, state.turnSeat)
        if (act?.type === 'play') applyPlay(state, state.turnSeat, act.indices)
        else if (act?.type === 'call') applyCall(state, state.turnSeat)
      }
    }
    // Turn timeout fallback (prevents AFK stall)
    if (state.phase === 'turn' && state.turnLeftMs === 0 && state.turnSeat !== null) {
      if (computeMustCall(state)) {
        applyCall(state, state.turnSeat)
      } else {
        const tp = playerBySeat(state, state.turnSeat)
        if (tp && tp.hand.length > 0) applyPlay(state, state.turnSeat, [0])
        else if (state.lastPlay) applyCall(state, state.turnSeat)
      }
    }
  } else if (state.phase === 'reveal') {
    state.phaseLeftMs = Math.max(0, state.phaseLeftMs - dt)
    if (state.phaseLeftMs === 0) {
      if (!beginNextRoulette(state)) {
        startRound(state, state.reveal?.accusedSeat ?? state.seats[0])
      }
    }
  } else if (state.phase === 'roulette_aim') {
    state.aimElapsedMs += dt
    state.phaseLeftMs = Math.max(0, state.phaseLeftMs - dt)
    const r = state.roulette
    if (r) {
      if (r.needsTarget && r.chooserSeat !== null && state.bots.includes(r.chooserSeat)) {
        state.botDelayMs -= dt
        if (state.botDelayMs <= 0) {
          const act = decideBot(project(state, r.chooserSeat), r.chooserSeat)
          if (act?.type === 'pull' && act.targetSeat) {
            const tgt = playerBySeat(state, act.targetSeat)
            if (tgt && tgt.alive && tgt.seat !== r.chooserSeat) {
              r.actorSeat = tgt.seat
              r.needsTarget = false
              r.chamber = tgt.shotsFired
              r.seq = ++state.eventSeq
              state.phaseLeftMs = AIM_MS
              state.aimElapsedMs = 0
            }
          }
        }
      } else if (!r.needsTarget && state.bots.includes(r.actorSeat) && state.aimElapsedMs >= 1650) {
        resolveTriggerPull(state)
      }
    }
    if (state.phase === 'roulette_aim' && state.phaseLeftMs === 0 && state.roulette) {
      if (state.roulette.needsTarget) {
        // Timeout auto-picks an alive opponent
        const cand = state.players.filter((p) => p.alive && p.seat !== state.roulette.chooserSeat)
        if (cand.length) {
          const pick = cand[randomInt(cand.length)]
          state.roulette.actorSeat = pick.seat
          state.roulette.needsTarget = false
          state.roulette.chamber = pick.shotsFired
          state.roulette.seq = ++state.eventSeq
          state.phaseLeftMs = AIM_MS
          state.aimElapsedMs = 0
        } else {
          resolveTriggerPull(state)
        }
      } else {
        resolveTriggerPull(state)
      }
    }
  } else if (state.phase === 'roulette_result') {
    state.phaseLeftMs = Math.max(0, state.phaseLeftMs - dt)
    if (state.phaseLeftMs === 0) {
      const alive = alivePlayers(state)
      if (alive.length <= 1) {
        finishMatch(state)
        return { scores: computeScores(state) }
      }
      if (!beginNextRoulette(state)) {
        const nextStarter =
          nextSeatMatching(state, state.lastRouletteActor ?? state.seats[0], (p) => p.alive) ?? alive[0].seat
        const lastActor = playerBySeat(state, state.lastRouletteActor)
        startRound(state, lastActor && lastActor.alive ? lastActor.seat : nextStarter)
      }
    }
  }

  return {}
}

function project(state, seat) {
  const me = seat === null ? null : playerBySeat(state, seat)
  const canChat = Boolean(me && (state.phase === 'setup' || state.phase === 'finished' || me.alive))
  return {
    phase: state.phase,
    mode: state.mode,
    turnSec: state.turnSec,
    leader: state.leader,
    round: state.round,
    elapsed: Math.floor(state.elapsed),
    tableCard: state.tableCard,
    turnSeat: state.turnSeat,
    turnLeftMs: Math.ceil(state.turnLeftMs),
    phaseLeftMs: Math.ceil(state.phaseLeftMs),
    mustCall: computeMustCall(state),
    pileCount: state.pileCount,
    lastPlay: state.lastPlay
      ? {
          seat: state.lastPlay.seat,
          count: state.lastPlay.count,
          claimedCard: state.lastPlay.claimedCard,
          seq: state.lastPlay.seq,
        }
      : null,
    reveal: state.reveal ? { ...state.reveal, cards: [...state.reveal.cards] } : null,
    roulette: state.roulette ? { ...state.roulette } : null,
    players: state.players.map((p) => ({
      seat: p.seat,
      character: p.character,
      alive: p.alive,
      handCount: p.hand.length,
      shotsFired: p.shotsFired,
      yaw: p.yaw,
      pitch: p.pitch,
      tilt: p.tilt,
      emote: p.emote,
      emoteAt: Math.max(0, Math.floor(p.emoteAt)),
    })),
    // Strictly private: only current alive seat sees own hand; spectators & others see []
    myHand: me && me.alive ? [...me.hand] : [],
    canChat,
    chat: state.chat.map((m) => ({ ...m })),
    winnerSeat: state.winnerSeat,
    eventSeq: state.eventSeq,
  }
}

function voice(state, seats) {
  // Stable single channel 'tavern' avoids mic reconnect glitches.
  // Setup & Finished: all seated players speak freely (100).
  // Active match: alive players speak around the table (neighbor 100 / opposite 88),
  // eliminated players are immediately revoked (row = null) to prevent ghosting, while still listening!
  const openAll = state.phase === 'setup' || state.phase === 'finished'
  const n = seats.length
  return {
    channel: 'tavern',
    rows: seats.map((from, i) => {
      if (!openAll) {
        const p = playerBySeat(state, from)
        if (!p || !p.alive) return null
      }
      return seats.map((to, j) => {
        if (from === to) return 0
        if (openAll) return 100
        const d = Math.min((j - i + n) % n, (i - j + n) % n)
        return d <= 1 ? 100 : 88
      })
    }),
  }
}

export default {
  min: 2,
  max: 4,
  action,
  view,
  setup,
  reduce,
  frame,
  project,
  voice,
  bot: decideBot,
}
