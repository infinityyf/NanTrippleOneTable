import { randomInt } from 'node:crypto'
import { action, view } from './contract.js'
import { ensure } from './runtime.js'
import {
  STAGE_MAX_BYTES,
  STAGE_MAX_OPS,
  WHISPER_MAX_OPS,
  canvasBytes,
  isValidEncodedTail,
  opBytes,
  sanitizeOp,
  unpackOpsJson,
  whisperDrawingBudget,
} from './codec.js'
import {
  CATEGORIES,
  buildDeck,
  buildHint,
  categoryLabel,
  checkGuess,
  cleanText,
  normalizeWord,
  sanitizeCustomWords,
  shuffle,
} from './words.js'

const PICK_MS = 15000
const ROUND_END_MS = 6000
const VOTE_MS = 25000
const SHOWCASE_AUTO_MS = 3800
const SHOWCASE_MAX_MS = 300000

const DEFAULT_CATEGORIES = CATEGORIES.filter((c) => c.group === 'base').map((c) => c.id)

function defaultConfig() {
  return {
    mode: 'stage',
    rounds: 2,
    drawSec: 80,
    guessSec: 35,
    promptMode: 'free',
    chainMode: 'full',
    difficulty: 'all',
    categories: DEFAULT_CATEGORIES.slice(),
    customCount: 0,
    customLabel: '',
  }
}

function drawWords(state, count) {
  if (!state.deck.length) state.deck = shuffle(buildDeck(state.config.categories))
  const picked = []
  const used = new Set()
  let guard = 0
  while (picked.length < count && guard < state.deck.length * 2 + 12) {
    guard++
    if (state.deckCursor >= state.deck.length) {
      state.deck = shuffle(state.deck)
      state.deckCursor = 0
    }
    const item = state.deck[state.deckCursor++]
    const key = normalizeWord(item.w)
    if (used.has(key) && state.deck.length >= count) continue
    used.add(key)
    picked.push(item)
  }
  while (picked.length < count) picked.push(state.deck[picked.length % state.deck.length])
  return picked
}

function buildTurnOrder(seats, rounds) {
  const order = []
  for (let r = 0; r < rounds; r++) {
    let chunk = r === 0 ? seats.slice() : shuffle(seats)
    if (order.length && chunk.length > 1 && chunk[0] === order[order.length - 1]) {
      ;[chunk[0], chunk[1]] = [chunk[1], chunk[0]]
    }
    order.push(...chunk)
  }
  return order
}

function computeWhisperSteps(seatCount, chainMode) {
  if (seatCount <= 3) return 3
  if (chainMode === 'short') return seatCount <= 4 ? 3 : 5
  if (seatCount <= 5) return 5
  if (seatCount <= 7) return 7
  if (seatCount <= 9) return 9
  return 11
}

function startStageTurn(state, turnIndex, now) {
  const st = state.stage
  st.turnIndex = turnIndex
  st.drawer = st.turnOrder[turnIndex]
  st.round = Math.floor(turnIndex / state.seats.length) + 1
  st.subphase = 'pick'
  st.choices = drawWords(state, 3)
  st.rerolled = false
  st.word = null
  st.revealIdx = 0
  st.canvas = { rev: 1, ops: [], bytes: 2 }
  st.guessed = []
  st.roundDeltas = {}
  st.chat = st.chat.filter((m) => m.scope === 'public')
  st.durationMs = PICK_MS
  st.deadline = now ? now + PICK_MS : 0
}

function startStageDraw(state, entry, now) {
  const st = state.stage
  const chars = [...entry.w]
  st.subphase = 'draw'
  st.word = entry
  st.revealIdx = chars.length > 0 ? randomInt(chars.length) : 0
  st.choices = null
  st.canvas = { rev: 1, ops: [], bytes: 2 }
  st.guessed = []
  st.roundDeltas = {}
  st.durationMs = state.config.drawSec * 1000
  st.deadline = now ? now + st.durationMs : 0
  pushStageChat(st, {
    seat: null,
    text: `第 ${st.turnIndex + 1}/${st.turnOrder.length} 轮开始，请开始抢答！`,
    kind: 'system',
    scope: 'public',
  })
}

function pushStageChat(st, msg) {
  st.chat.push({ id: ++st.chatSeq, ...msg })
  if (st.chat.length > 60) st.chat.splice(0, st.chat.length - 60)
}

function finishStageTurn(state, now) {
  const st = state.stage
  st.subphase = 'roundEnd'
  st.durationMs = ROUND_END_MS
  st.deadline = now ? now + ROUND_END_MS : 0
  if (st.word && st.canvas.ops.length > 0) {
    const scoreWeight = st.guessed.length * 100 + Math.min(99, st.canvas.ops.length)
    st.highlights.push({
      weight: scoreWeight,
      label: st.word.w,
      author: st.drawer,
      ops: st.canvas.ops.slice(),
    })
    st.highlights.sort((a, b) => b.weight - a.weight)
    if (st.highlights.length > 4) st.highlights.length = 4
  }
  pushStageChat(st, {
    seat: null,
    text: `本轮结束，答案是「${st.word?.w ?? ''}」`,
    kind: 'system',
    scope: 'public',
  })
}

function buildStandings(seats, scores) {
  const rows = seats.map((s, idx) => ({ seat: s, score: scores[idx] }))
  rows.sort((a, b) => b.score - a.score || a.seat - b.seat)
  let rank = 1
  return rows.map((row, idx) => {
    if (idx > 0 && row.score < rows[idx - 1].score) rank = idx + 1
    return { ...row, rank }
  })
}

function finalizeStage(state) {
  const st = state.stage
  const standings = buildStandings(state.seats, state.scores)
  const awards = []
  if (standings.length) {
    awards.push({
      title: '全场冠军',
      seat: standings[0].seat,
      detail: `${standings[0].score} 分登顶`,
    })
  }
  let topFirstSeat = null
  let topFirstCount = 0
  for (const s of state.seats) {
    const c = st.firstCounts[s] ?? 0
    if (c > topFirstCount) {
      topFirstCount = c
      topFirstSeat = s
    }
  }
  if (topFirstSeat && topFirstCount > 0) {
    awards.push({
      title: '闪电抢答王',
      seat: topFirstSeat,
      detail: `拿下 ${topFirstCount} 次首杀`,
    })
  }
  let topDrawerSeat = null
  let topDrawerGuesses = 0
  for (const s of state.seats) {
    const c = st.drawerHits[s] ?? 0
    if (c > topDrawerGuesses) {
      topDrawerGuesses = c
      topDrawerSeat = s
    }
  }
  if (topDrawerSeat && topDrawerGuesses > 0) {
    awards.push({
      title: '灵魂画手',
      seat: topDrawerSeat,
      detail: `画作累计被猜中 ${topDrawerGuesses} 次`,
    })
  }
  state.phase = 'end'
  state.end = {
    mode: 'stage',
    standings,
    awards,
    highlights: st.highlights.slice(0, 4).map(({ label, author, ops }) => ({ label, author, ops })),
  }
  state.stage = null
  return { scores: state.scores.slice() }
}

function initWhisper(state, now) {
  const n = state.seats.length
  const totalSteps = computeWhisperSteps(n, state.config.chainMode)
  const budgetBytes = whisperDrawingBudget(n, totalSteps)
  const books = state.seats.map((owner) => ({
    owner,
    pages: [],
  }))
  const promptChoices = {}
  for (const s of state.seats) {
    promptChoices[s] = drawWords(state, 3)
  }
  const durationMs = state.config.guessSec * 1000
  state.phase = 'whisper'
  state.whisper = {
    subphase: 'prompt',
    step: 0,
    totalSteps,
    budgetBytes,
    durationMs,
    deadline: now ? now + durationMs : 0,
    ready: [],
    promptChoices,
    books,
    incoming: {},
    showcase: null,
    vote: null,
  }
}

function whisperBookForSeat(seats, seat, step) {
  const n = seats.length
  const idx = seats.indexOf(seat)
  if (idx < 0) return -1
  return (((idx - (step % n)) % n) + n) % n
}

function advanceWhisperStep(state, now) {
  const wh = state.whisper
  const n = state.seats.length
  // Commit defaults for seats that haven't submitted in the current step
  if (wh.step === 0) {
    for (let i = 0; i < n; i++) {
      const seat = state.seats[i]
      const bookIdx = whisperBookForSeat(state.seats, seat, 0)
      const book = wh.books[bookIdx]
      if (!book.pages[0]) {
        const fallback = wh.promptChoices[seat]?.[0]?.w ?? '神秘画作'
        book.pages[0] = { step: 0, kind: 'prompt', author: seat, text: fallback, reactions: {} }
      } else {
        // award completion
        state.scores[i] += 40
      }
    }
  } else if (wh.step % 2 === 1) {
    for (let i = 0; i < n; i++) {
      const seat = state.seats[i]
      const bookIdx = whisperBookForSeat(state.seats, seat, wh.step)
      const book = wh.books[bookIdx]
      const page = book.pages[wh.step]
      if (!page) {
        book.pages[wh.step] = { step: wh.step, kind: 'draw', author: seat, ops: [], draftRev: 0, reactions: {} }
      } else if (page.ops.length > 0 || wh.ready.includes(seat)) {
        state.scores[i] += 40
      }
    }
    wh.incoming = {}
  } else {
    for (let i = 0; i < n; i++) {
      const seat = state.seats[i]
      const bookIdx = whisperBookForSeat(state.seats, seat, wh.step)
      const book = wh.books[bookIdx]
      if (!book.pages[wh.step]) {
        book.pages[wh.step] = {
          step: wh.step,
          kind: 'guess',
          author: seat,
          text: '（沉默是金）',
          reactions: {},
        }
      } else {
        state.scores[i] += 40
      }
    }
  }

  wh.ready = []
  const nextStep = wh.step + 1
  if (nextStep >= wh.totalSteps) {
    wh.subphase = 'showcase'
    wh.step = wh.totalSteps
    wh.durationMs = SHOWCASE_MAX_MS
    wh.deadline = now ? now + SHOWCASE_MAX_MS : 0
    wh.showcase = {
      bookIndex: 0,
      pageIndex: 0,
      autoPlay: false,
      autoDue: 0,
    }
    return
  }
  wh.step = nextStep
  if (nextStep % 2 === 1) {
    wh.subphase = 'draw'
    wh.durationMs = state.config.drawSec * 1000
    wh.deadline = now ? now + wh.durationMs : 0
    for (let i = 0; i < n; i++) {
      const seat = state.seats[i]
      const bookIdx = whisperBookForSeat(state.seats, seat, nextStep)
      wh.books[bookIdx].pages[nextStep] = {
        step: nextStep,
        kind: 'draw',
        author: seat,
        ops: [],
        draftRev: 0,
        reactions: {},
      }
    }
  } else {
    wh.subphase = 'guess'
    wh.durationMs = state.config.guessSec * 1000
    wh.deadline = now ? now + wh.durationMs : 0
  }
}

function enterWhisperVote(state, now) {
  const wh = state.whisper
  // Pick at most 1 best drawing per author (capped to <= 34 KB total ops so 13 views stay tiny!)
  const bestByAuthor = new Map()
  for (let b = 0; b < wh.books.length; b++) {
    const book = wh.books[b]
    for (let p = 0; p < book.pages.length; p++) {
      const page = book.pages[p]
      if (page.kind !== 'draw') continue
      const reactCount = Object.keys(page.reactions).length
      const score = reactCount * 1000 + page.ops.length * 10 + canvasBytes(page.ops) * 0.01
      const prev = bestByAuthor.get(page.author)
      if (!prev || score > prev.score) {
        const prompt = book.pages[p - 1]?.text ?? ''
        bestByAuthor.set(page.author, {
          book: b,
          page: p,
          author: page.author,
          label: prompt ? `题目「${prompt}」` : '神秘画作',
          ops: page.ops,
          bytes: canvasBytes(page.ops),
          score,
        })
      }
    }
  }
  const artPool = [...bestByAuthor.values()].sort((a, b) => b.score - a.score)
  const artChoices = []
  let artBytes = 0
  for (const item of artPool) {
    if (artChoices.length >= 10) break
    if (artChoices.length >= 2 && artBytes + item.bytes > 34000) continue
    artBytes += item.bytes
    artChoices.push({
      book: item.book,
      page: item.page,
      author: item.author,
      label: item.label,
      ops: item.ops,
    })
  }

  // Pick up to 12 funny guesses (1 best per author, preferring highest laugh/wow reactions)
  const twistByAuthor = new Map()
  for (let b = 0; b < wh.books.length; b++) {
    const book = wh.books[b]
    const origin = book.pages[0]?.text ?? ''
    for (let p = 0; p < book.pages.length; p++) {
      const page = book.pages[p]
      if (page.kind !== 'guess') continue
      const reactCount = Object.keys(page.reactions).length
      const prevWord = book.pages[p - 2]?.text ?? origin
      const changed = normalizeWord(prevWord) !== normalizeWord(page.text) ? 50 : 0
      const score = reactCount * 1000 + changed + (page.text !== '（沉默是金）' ? 10 : 0)
      const prev = twistByAuthor.get(page.author)
      if (!prev || score > prev.score) {
        twistByAuthor.set(page.author, {
          book: b,
          page: p,
          author: page.author,
          label: `${prevWord} → ${page.text}`,
          ops: null,
          score,
        })
      }
    }
  }
  const twistChoices = [...twistByAuthor.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map(({ book, page, author, label }) => ({ book, page, author, label, ops: null }))

  wh.subphase = 'vote'
  wh.durationMs = VOTE_MS
  wh.deadline = now ? now + VOTE_MS : 0
  wh.vote = {
    artChoices,
    twistChoices,
    ballots: {},
  }
}

function finalizeWhisper(state) {
  const wh = state.whisper
  const seatIndex = new Map(state.seats.map((s, i) => [s, i]))
  const artVotes = {}
  const twistVotes = {}
  const reactTotal = {}

  // Tally reactions and chain match bonus
  for (const book of wh.books) {
    const first = book.pages[0]?.text ?? ''
    const last = book.pages[book.pages.length - 1]?.text ?? ''
    const matched = normalizeWord(first) !== '' && normalizeWord(first) === normalizeWord(last)
    if (matched) {
      const seen = new Set()
      for (const page of book.pages) {
        if (seen.has(page.author)) continue
        seen.add(page.author)
        const idx = seatIndex.get(page.author)
        if (idx !== undefined) state.scores[idx] += 50
      }
    }
    for (const page of book.pages) {
      const cnt = Object.keys(page.reactions).length
      if (cnt > 0) {
        const idx = seatIndex.get(page.author)
        if (idx !== undefined) state.scores[idx] += cnt * 10
        reactTotal[page.author] = (reactTotal[page.author] ?? 0) + cnt
      }
    }
  }

  // Tally ballots
  if (wh.vote) {
    for (const ballot of Object.values(wh.vote.ballots)) {
      if (ballot.art) {
        const target = wh.books[ballot.art.book]?.pages[ballot.art.page]
        if (target) {
          const idx = seatIndex.get(target.author)
          if (idx !== undefined) state.scores[idx] += 60
          artVotes[target.author] = (artVotes[target.author] ?? 0) + 1
        }
      }
      if (ballot.twist) {
        const target = wh.books[ballot.twist.book]?.pages[ballot.twist.page]
        if (target) {
          const idx = seatIndex.get(target.author)
          if (idx !== undefined) state.scores[idx] += 60
          twistVotes[target.author] = (twistVotes[target.author] ?? 0) + 1
        }
      }
    }
  }

  const standings = buildStandings(state.seats, state.scores)
  const awards = []
  if (standings.length) {
    awards.push({ title: '派对之星', seat: standings[0].seat, detail: `${standings[0].score} 分领先` })
  }
  const topBy = (map) => {
    let bestSeat = null
    let bestVal = 0
    for (const s of state.seats) {
      const v = map[s] ?? 0
      if (v > bestVal) {
        bestVal = v
        bestSeat = s
      }
    }
    return bestSeat ? { seat: bestSeat, count: bestVal } : null
  }
  const bestArt = topBy(artVotes)
  if (bestArt) awards.push({ title: '最佳画手', seat: bestArt.seat, detail: `获得 ${bestArt.count} 票画技认可` })
  const bestTwist = topBy(twistVotes)
  if (bestTwist) {
    awards.push({ title: '神来之笔', seat: bestTwist.seat, detail: `获得 ${bestTwist.count} 票爆笑金句` })
  }
  const bestReact = topBy(reactTotal)
  if (bestReact && !awards.some((a) => a.title === '人气焦点')) {
    awards.push({ title: '人气焦点', seat: bestReact.seat, detail: `放映厅收获 ${bestReact.count} 次点赞` })
  }

  const highlights = (wh.vote?.artChoices ?? []).slice(0, 4).map(({ label, author, ops }) => ({
    label,
    author,
    ops,
  }))
  state.phase = 'end'
  state.end = {
    mode: 'whisper',
    standings,
    awards,
    highlights,
  }
  state.whisper = null
  return { scores: state.scores.slice() }
}

function handleStageInput(state, seat, a, now) {
  const st = state.stage
  if (!st) return
  if (st.subphase === 'pick') {
    if (seat !== st.drawer) return
    if (a.type === 'rerollWords' && !st.rerolled) {
      st.choices = drawWords(state, 3)
      st.rerolled = true
      return
    }
    if (a.type === 'pickWord') {
      const entry = st.choices?.[a.index]
      if (entry) startStageDraw(state, entry, now)
    }
    return
  }
  if (st.subphase !== 'draw') return

  if (seat === st.drawer) {
    if (a.type === 'draw') {
      if (a.append && (a.k === 'p' || a.k === 'e')) {
        const last = st.canvas.ops[st.canvas.ops.length - 1]
        if (!last || last.id !== a.opId || last.k !== a.k) return
        if (!isValidEncodedTail(a.d)) return
        if (last.d.length + a.d.length > 4096) return
        if (st.canvas.bytes + a.d.length > STAGE_MAX_BYTES) return
        last.d += a.d
        st.canvas.bytes += a.d.length
        st.canvas.rev++
        return
      }
      if (st.canvas.ops.length >= STAGE_MAX_OPS) return
      if (st.canvas.ops.some((op) => op.id === a.opId)) return
      const clean = sanitizeOp({
        id: a.opId,
        k: a.k,
        c: a.c,
        w: a.w,
        f: a.f,
        d: a.d,
        x0: a.x0,
        y0: a.y0,
        x1: a.x1,
        y1: a.y1,
      })
      if (!clean) return
      const add = opBytes(clean) + 1
      if (st.canvas.bytes + add > STAGE_MAX_BYTES) return
      st.canvas.ops.push(clean)
      st.canvas.bytes += add
      st.canvas.rev++
      return
    }
    if (a.type === 'undo') {
      if (!st.canvas.ops.length) return
      st.canvas.ops.pop()
      st.canvas.bytes = canvasBytes(st.canvas.ops)
      st.canvas.rev++
      return
    }
    if (a.type === 'clear') {
      if (!st.canvas.ops.length) return
      st.canvas.ops = []
      st.canvas.bytes = 2
      st.canvas.rev++
      return
    }
    return
  }

  if (a.type === 'guess') {
    const text = cleanText(a.text, 48)
    if (!text) return
    if (st.guessed.includes(seat)) {
      pushStageChat(st, { seat, text, kind: 'cheer', scope: 'guessed' })
      return
    }
    const verdict = checkGuess(text, st.word)
    if (verdict === 'exact') {
      const remainRatio = st.durationMs > 0 ? Math.max(0, Math.min(1, (st.deadline - now) / st.durationMs)) : 0
      const isFirst = st.guessed.length === 0
      const pts = 100 + Math.round(100 * remainRatio) + (isFirst ? 30 : 0)
      const seatIdx = state.seats.indexOf(seat)
      const drawerIdx = state.seats.indexOf(st.drawer)
      if (seatIdx >= 0) state.scores[seatIdx] += pts
      st.roundDeltas[seat] = (st.roundDeltas[seat] ?? 0) + pts
      if (isFirst) st.firstCounts[seat] = (st.firstCounts[seat] ?? 0) + 1

      const drawerStep = Math.round(120 / Math.max(1, state.seats.length - 1))
      if (drawerIdx >= 0) state.scores[drawerIdx] += drawerStep
      st.roundDeltas[st.drawer] = (st.roundDeltas[st.drawer] ?? 0) + drawerStep
      st.drawerHits[st.drawer] = (st.drawerHits[st.drawer] ?? 0) + 1

      st.guessed.push(seat)
      pushStageChat(st, {
        seat,
        text: isFirst ? `率先猜中！+${pts} 分` : `猜中了！+${pts} 分`,
        kind: 'correct',
        scope: 'public',
      })
      if (st.guessed.length >= state.seats.length - 1) {
        if (drawerIdx >= 0) state.scores[drawerIdx] += 25
        st.roundDeltas[st.drawer] = (st.roundDeltas[st.drawer] ?? 0) + 25
        finishStageTurn(state, now)
      }
      return
    }
    if (verdict === 'close') {
      pushStageChat(st, {
        seat,
        text: `「${text}」非常接近答案了！`,
        kind: 'close',
        scope: seat,
      })
      return
    }
    pushStageChat(st, { seat, text, kind: 'guess', scope: 'public' })
  }
}

function handleWhisperInput(state, seat, a, now) {
  const wh = state.whisper
  if (!wh) return
  const n = state.seats.length

  if (wh.subphase === 'prompt' && a.type === 'whisperPrompt' && a.step === 0) {
    const text = cleanText(a.text, 20)
    if (!text) return
    const bookIdx = whisperBookForSeat(state.seats, seat, 0)
    if (bookIdx < 0) return
    wh.books[bookIdx].pages[0] = { step: 0, kind: 'prompt', author: seat, text, reactions: {} }
    if (!wh.ready.includes(seat)) wh.ready.push(seat)
    if (wh.ready.length >= n) advanceWhisperStep(state, now)
    return
  }

  if (wh.subphase === 'draw') {
    if (a.type === 'whisperChunk' && a.step === wh.step) {
      const bookIdx = whisperBookForSeat(state.seats, seat, wh.step)
      if (bookIdx < 0) return
      const page = wh.books[bookIdx].pages[wh.step]
      if (!page || a.rev < page.draftRev) return
      if (a.index >= a.total) return
      let buf = wh.incoming[seat]
      if (!buf || buf.rev !== a.rev || buf.total !== a.total) {
        buf = { rev: a.rev, total: a.total, parts: {} }
        wh.incoming[seat] = buf
      }
      buf.parts[a.index] = a.data
      if (Object.keys(buf.parts).length === buf.total) {
        let joined = ''
        for (let idx = 0; idx < buf.total; idx++) {
          if (typeof buf.parts[idx] !== 'string') return
          joined += buf.parts[idx]
        }
        delete wh.incoming[seat]
        const ops = unpackOpsJson(joined, wh.budgetBytes, WHISPER_MAX_OPS)
        if (ops) {
          page.ops = ops
          page.draftRev = a.rev
        }
      }
      return
    }
    if (a.type === 'whisperDone' && a.step === wh.step) {
      if (a.done) {
        if (!wh.ready.includes(seat)) wh.ready.push(seat)
        if (wh.ready.length >= n) advanceWhisperStep(state, now)
      } else {
        wh.ready = wh.ready.filter((s) => s !== seat)
      }
      return
    }
    return
  }

  if (wh.subphase === 'guess' && a.type === 'whisperGuess' && a.step === wh.step) {
    const text = cleanText(a.text, 24)
    if (!text) return
    const bookIdx = whisperBookForSeat(state.seats, seat, wh.step)
    if (bookIdx < 0) return
    wh.books[bookIdx].pages[wh.step] = { step: wh.step, kind: 'guess', author: seat, text, reactions: {} }
    if (!wh.ready.includes(seat)) wh.ready.push(seat)
    if (wh.ready.length >= n) advanceWhisperStep(state, now)
    return
  }

  if (wh.subphase === 'showcase') {
    const sc = wh.showcase
    if (a.type === 'react') {
      const book = wh.books[a.book]
      const page = book?.pages[a.page]
      if (!page) return
      if (a.book > sc.bookIndex || (a.book === sc.bookIndex && a.page > sc.pageIndex)) return
      if (page.reactions[seat] === a.kind) delete page.reactions[seat]
      else page.reactions[seat] = a.kind
      return
    }
    if (a.type === 'showcaseNav') {
      const owner = wh.books[sc.bookIndex]?.owner
      if (seat !== state.leader && seat !== owner) return
      if (a.action === 'auto') {
        sc.autoPlay = !sc.autoPlay
        sc.autoDue = sc.autoPlay ? now + SHOWCASE_AUTO_MS : 0
        return
      }
      if (a.action === 'finish') {
        enterWhisperVote(state, now)
        return
      }
      const totalPages = wh.books[sc.bookIndex].pages.length
      if (a.action === 'next') {
        if (sc.pageIndex + 1 < totalPages) sc.pageIndex++
        else if (sc.bookIndex + 1 < wh.books.length) {
          sc.bookIndex++
          sc.pageIndex = 0
        } else {
          enterWhisperVote(state, now)
          return
        }
        if (sc.autoPlay) sc.autoDue = now + SHOWCASE_AUTO_MS
        return
      }
      if (a.action === 'prev') {
        if (sc.pageIndex > 0) sc.pageIndex--
        else if (sc.bookIndex > 0) {
          sc.bookIndex--
          sc.pageIndex = wh.books[sc.bookIndex].pages.length - 1
        }
        return
      }
      if (a.action === 'nextBook') {
        if (sc.bookIndex + 1 < wh.books.length) {
          sc.bookIndex++
          sc.pageIndex = 0
          if (sc.autoPlay) sc.autoDue = now + SHOWCASE_AUTO_MS
        } else {
          enterWhisperVote(state, now)
        }
      }
    }
    return
  }

  if (wh.subphase === 'vote' && a.type === 'vote') {
    const vt = wh.vote
    const ballot = { art: null, twist: null }
    if (a.bestArtBook >= 0 && a.bestArtPage >= 0) {
      const hit = vt.artChoices.find((c) => c.book === a.bestArtBook && c.page === a.bestArtPage)
      if (hit && hit.author !== seat) ballot.art = { book: hit.book, page: hit.page }
    }
    if (a.bestTwistBook >= 0 && a.bestTwistPage >= 0) {
      const hit = vt.twistChoices.find((c) => c.book === a.bestTwistBook && c.page === a.bestTwistPage)
      if (hit && hit.author !== seat) ballot.twist = { book: hit.book, page: hit.page }
    }
    if (!ballot.art && !ballot.twist) return
    vt.ballots[seat] = ballot
    if (Object.keys(vt.ballots).length >= n) return finalizeWhisper(state)
  }
}

function quantizeRemaining(deadline, clock, durationMs) {
  const raw = deadline ? Math.max(0, deadline - clock) : durationMs
  return Math.min(durationMs, Math.ceil(raw / 500) * 500)
}

function projectStage(state, seat) {
  const st = state.stage
  if (!st) return null
  const isDrawer = seat === st.drawer
  const hasGuessed = seat !== null && st.guessed.includes(seat)
  const canSeeWord = isDrawer || hasGuessed || st.subphase === 'roundEnd'
  const remainingMs = quantizeRemaining(st.deadline, state.clock, st.durationMs)
  const remainRatio = st.durationMs > 0 ? remainingMs / st.durationMs : 1

  const hint =
    st.subphase === 'draw' && st.word
      ? buildHint(st.word, remainRatio, st.revealIdx, state.config.customLabel)
      : null

  const chat = st.chat
    .filter((m) => {
      if (m.scope === 'public') return true
      if (m.scope === 'guessed') return isDrawer || hasGuessed
      return seat !== null && m.scope === seat
    })
    .slice(-12)
    .map(({ id, seat: s, text, kind }) => ({ id, seat: s, text, kind }))

  const roundDeltas =
    st.subphase === 'roundEnd'
      ? state.seats.map((s) => ({ seat: s, delta: st.roundDeltas[s] ?? 0 }))
      : []

  return {
    subphase: st.subphase,
    round: st.round,
    totalRounds: state.config.rounds,
    turnIndex: st.turnIndex,
    totalTurns: st.turnOrder.length,
    drawer: st.drawer,
    remainingMs,
    durationMs: st.durationMs,
    hint,
    secretWord: canSeeWord && st.word ? st.word.w : null,
    choices:
      st.subphase === 'pick' && isDrawer && st.choices
        ? st.choices.map((c) => ({
            w: c.w,
            cat: categoryLabel(c.cat, state.config.customLabel),
            diff: c.diff,
          }))
        : null,
    rerolled: st.rerolled,
    canvas: {
      rev: st.canvas.rev,
      ops: st.canvas.ops,
      bytes: st.canvas.bytes,
      maxBytes: STAGE_MAX_BYTES,
    },
    guessedSeats: st.guessed,
    roundDeltas,
    revealWord: st.subphase === 'roundEnd' && st.word ? st.word.w : null,
    revealCat: st.subphase === 'roundEnd' && st.word ? categoryLabel(st.word.cat, state.config.customLabel) : null,
    chat,
  }
}

function countReactions(map) {
  const out = { art: 0, laugh: 0, wow: 0 }
  for (const kind of Object.values(map)) if (Object.hasOwn(out, kind)) out[kind]++
  return out
}

function projectWhisper(state, seat) {
  const wh = state.whisper
  if (!wh) return null
  const remainingMs = quantizeRemaining(wh.deadline, state.clock, wh.durationMs)

  let task = null
  if (seat !== null && (wh.subphase === 'prompt' || wh.subphase === 'draw' || wh.subphase === 'guess')) {
    const bookIdx = whisperBookForSeat(state.seats, seat, wh.step)
    const book = wh.books[bookIdx]
    const submitted = wh.ready.includes(seat)
    if (wh.subphase === 'prompt') {
      task = {
        kind: 'prompt',
        freePrompt: state.config.promptMode === 'free',
        promptText: null,
        choices: (wh.promptChoices[seat] ?? []).map((c) => ({
          w: c.w,
          cat: categoryLabel(c.cat, state.config.customLabel),
          diff: c.diff,
        })),
        sourceOps: null,
        draftRev: 0,
        submitted,
        submittedText: book?.pages[0]?.text ?? null,
      }
    } else if (wh.subphase === 'draw') {
      const prev = book?.pages[wh.step - 1]
      const curr = book?.pages[wh.step]
      task = {
        kind: 'draw',
        promptText: prev?.text ?? '',
        choices: null,
        sourceOps: null,
        draftRev: curr?.draftRev ?? 0,
        submitted,
        submittedText: null,
      }
    } else {
      const prev = book?.pages[wh.step - 1]
      const curr = book?.pages[wh.step]
      task = {
        kind: 'guess',
        promptText: null,
        choices: null,
        sourceOps: prev?.ops ?? [],
        draftRev: 0,
        submitted,
        submittedText: curr?.text ?? null,
      }
    }
  }

  let showcase = null
  if (wh.subphase === 'showcase' && wh.showcase) {
    const sc = wh.showcase
    const book = wh.books[sc.bookIndex]
    const first = book.pages[0]?.text ?? ''
    const last = book.pages[book.pages.length - 1]?.text ?? ''
    const allShown = sc.pageIndex >= book.pages.length - 1
    showcase = {
      bookIndex: sc.bookIndex,
      totalBooks: wh.books.length,
      owner: book.owner,
      pageIndex: sc.pageIndex,
      totalPages: book.pages.length,
      autoPlay: sc.autoPlay,
      matched: allShown && normalizeWord(first) !== '' && normalizeWord(first) === normalizeWord(last),
      pages: book.pages.slice(0, sc.pageIndex + 1).map((pg) => ({
        step: pg.step,
        kind: pg.kind,
        author: pg.author,
        text: pg.kind === 'draw' ? null : (pg.text ?? ''),
        ops: pg.kind === 'draw' ? pg.ops : null,
        reactions: countReactions(pg.reactions),
        myReaction: seat !== null ? (pg.reactions[seat] ?? null) : null,
      })),
    }
  }

  let vote = null
  if (wh.subphase === 'vote' && wh.vote) {
    const vt = wh.vote
    const mine = seat !== null ? vt.ballots[seat] : null
    vote = {
      artChoices: vt.artChoices,
      twistChoices: vt.twistChoices,
      myArt: mine?.art ?? null,
      myTwist: mine?.twist ?? null,
      votedSeats: Object.keys(vt.ballots).map(Number),
    }
  }

  return {
    subphase: wh.subphase,
    step: wh.step,
    totalSteps: wh.totalSteps,
    remainingMs,
    durationMs: wh.durationMs,
    readySeats: wh.ready,
    budgetBytes: wh.budgetBytes,
    task,
    showcase,
    vote,
  }
}

export default {
  min: 2,
  max: 12,
  action,
  view,
  setup({ seats }) {
    const sorted = seats.slice().sort((a, b) => a - b)
    return {
      seats: sorted,
      leader: sorted[0],
      scores: sorted.map(() => 0),
      phase: 'setup',
      clock: 0,
      config: defaultConfig(),
      deck: [],
      deckCursor: 0,
      stage: null,
      whisper: null,
      end: null,
    }
  },
  reduce(state, { seat, action: a }) {
    ensure(state.phase === 'setup', 'PLAYING', '对局已经开始')
    ensure(seat === state.leader, 'HOST_ONLY', '仅 1 号房主席位可调整配置并开局')
    if (a.type === 'config') {
      ensure(a.categories.length > 0 || a.customCount > 0, 'INVALID', '请至少选择一个内置词库或自定义词包')
      state.config = {
        mode: a.mode,
        rounds: a.rounds,
        drawSec: a.drawSec,
        guessSec: a.guessSec,
        promptMode: a.promptMode,
        chainMode: a.chainMode,
        difficulty: a.difficulty,
        categories: a.categories.slice(),
        customCount: a.customCount,
        customLabel: cleanText(a.customLabel, 40),
      }
      return {}
    }
    ensure(a.type === 'launch', 'INVALID', '请先配置并启动对局')
    const customWords = sanitizeCustomWords(a.customWords, 260)
    ensure(a.categories.length > 0 || customWords.length > 0, 'INVALID', '请至少选择一个内置词库或自定义词包')
    state.config = {
      mode: a.mode,
      rounds: a.rounds,
      drawSec: a.drawSec,
      guessSec: a.guessSec,
      promptMode: a.promptMode,
      chainMode: a.chainMode,
      difficulty: a.difficulty,
      categories: a.categories.slice(),
      customCount: customWords.length,
      customLabel: cleanText(a.customLabel, 40),
    }
    state.deck = shuffle(buildDeck(state.config.categories, customWords, state.config.difficulty))
    state.deckCursor = 0
    if (state.config.mode === 'stage') {
      const turnOrder = buildTurnOrder(state.seats, state.config.rounds)
      state.phase = 'stage'
      state.stage = {
        subphase: 'pick',
        round: 1,
        turnIndex: 0,
        turnOrder,
        drawer: turnOrder[0],
        durationMs: PICK_MS,
        deadline: 0,
        choices: null,
        rerolled: false,
        word: null,
        revealIdx: 0,
        canvas: { rev: 1, ops: [], bytes: 2 },
        guessed: [],
        roundDeltas: {},
        firstCounts: {},
        drawerHits: {},
        highlights: [],
        chatSeq: 0,
        chat: [],
      }
      startStageTurn(state, 0, 0)
    } else {
      initWhisper(state, 0)
    }
    return { running: true }
  },
  frame(state, { now, inputs }) {
    state.clock = now
    if (state.phase === 'setup' || state.phase === 'end') return {}

    // Initialize deadline on first server clock tick
    if (state.phase === 'stage' && state.stage && state.stage.deadline === 0) {
      state.stage.deadline = now + state.stage.durationMs
    }
    if (state.phase === 'whisper' && state.whisper && state.whisper.deadline === 0) {
      state.whisper.deadline = now + state.whisper.durationMs
    }

    for (const item of inputs ?? []) {
      if (!state.seats.includes(item.seat)) continue
      const parsed = action.safeParse(item.action)
      if (!parsed.success) continue
      if (state.phase === 'stage') {
        handleStageInput(state, item.seat, parsed.data, now)
      } else if (state.phase === 'whisper') {
        const res = handleWhisperInput(state, item.seat, parsed.data, now)
        if (res?.scores) return res
      }
    }

    // Advance phase clocks
    if (state.phase === 'stage' && state.stage) {
      const st = state.stage
      if (st.deadline && now >= st.deadline) {
        if (st.subphase === 'pick') {
          startStageDraw(state, st.choices?.[0] ?? drawWords(state, 1)[0], now)
        } else if (st.subphase === 'draw') {
          finishStageTurn(state, now)
        } else if (st.subphase === 'roundEnd') {
          if (st.turnIndex + 1 >= st.turnOrder.length) return finalizeStage(state)
          startStageTurn(state, st.turnIndex + 1, now)
        }
      }
    } else if (state.phase === 'whisper' && state.whisper) {
      const wh = state.whisper
      if (wh.subphase === 'showcase' && wh.showcase) {
        const sc = wh.showcase
        if (sc.autoPlay && sc.autoDue && now >= sc.autoDue) {
          const totalPages = wh.books[sc.bookIndex].pages.length
          if (sc.pageIndex + 1 < totalPages) {
            sc.pageIndex++
            sc.autoDue = now + SHOWCASE_AUTO_MS
          } else if (sc.bookIndex + 1 < wh.books.length) {
            sc.bookIndex++
            sc.pageIndex = 0
            sc.autoDue = now + SHOWCASE_AUTO_MS
          } else {
            enterWhisperVote(state, now)
          }
        } else if (wh.deadline && now >= wh.deadline) {
          enterWhisperVote(state, now)
        }
      } else if (wh.subphase === 'vote') {
        if (wh.deadline && now >= wh.deadline) return finalizeWhisper(state)
      } else if (wh.deadline && now >= wh.deadline) {
        advanceWhisperStep(state, now)
      }
    }

    return {}
  },
  project(state, seat) {
    return {
      phase: state.phase,
      leader: state.leader,
      seats: state.seats,
      scores: state.scores,
      config: state.phase === 'setup' ? state.config : null,
      stage: projectStage(state, seat),
      whisper: projectWhisper(state, seat),
      end: state.end,
    }
  },
}
