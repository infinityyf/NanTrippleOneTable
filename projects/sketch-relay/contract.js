import { z } from 'zod'

const seat = z.int().min(1).max(12)
const i = z.int()
const b = z.boolean()
const s = z.string()
const tag = (k, fields = {}) => z.strictObject({ type: z.literal(k), ...fields })

const modeSchema = z.enum(['stage', 'whisper'])
const promptModeSchema = z.enum(['free', 'choice'])
const chainModeSchema = z.enum(['full', 'short'])
const difficultySchema = z.enum(['all', 'easy', 'medium', 'hard'])
const catIdSchema = z.enum([
  'daily',
  'animal',
  'food',
  'job',
  'action',
  'place',
  'fantasy',
  'idiom',
  'meme',
  'acg',
  'movie',
  'scene',
])

const customWordSchema = z.strictObject({
  w: s.min(1).max(20),
  alias: z.array(s.min(1).max(20)).max(4).optional(),
})

const configFields = {
  mode: modeSchema,
  rounds: i.min(1).max(3),
  drawSec: i.min(30).max(120),
  guessSec: i.min(20).max(60),
  promptMode: promptModeSchema,
  chainMode: chainModeSchema,
  difficulty: difficultySchema,
  categories: z.array(catIdSchema).min(0).max(12),
  customLabel: s.max(40),
}

export const action = z.discriminatedUnion('type', [
  tag('config', { ...configFields, customCount: i.min(0).max(260) }),
  tag('launch', { ...configFields, customWords: z.array(customWordSchema).max(260) }),
  tag('pickWord', { index: i.min(0).max(2) }),
  tag('rerollWords'),
  tag('draw', {
    opId: i.min(1).max(9999),
    k: z.enum(['p', 'e', 'l', 'r', 'o', 'b']),
    c: i.min(0).max(23),
    w: i.min(0).max(4),
    f: i.min(0).max(1).optional(),
    d: s.max(1200).optional(),
    x0: i.min(0).max(640).optional(),
    y0: i.min(0).max(400).optional(),
    x1: i.min(0).max(640).optional(),
    y1: i.min(0).max(400).optional(),
    append: b.optional(),
  }),
  tag('undo'),
  tag('clear'),
  tag('guess', { text: s.min(1).max(48) }),
  tag('whisperPrompt', {
    step: i.min(0).max(11),
    text: s.min(1).max(24),
  }),
  tag('whisperChunk', {
    step: i.min(1).max(11),
    rev: i.min(1).max(9999),
    index: i.min(0).max(15),
    total: i.min(1).max(16),
    data: s.max(1200),
  }),
  tag('whisperDone', {
    step: i.min(1).max(11),
    rev: i.min(0).max(9999),
    done: b,
  }),
  tag('whisperGuess', {
    step: i.min(1).max(11),
    text: s.min(1).max(28),
  }),
  tag('showcaseNav', {
    action: z.enum(['next', 'prev', 'nextBook', 'auto', 'finish']),
  }),
  tag('react', {
    book: i.min(0).max(11),
    page: i.min(0).max(11),
    kind: z.enum(['art', 'laugh', 'wow']),
  }),
  tag('vote', {
    bestArtBook: i.min(-1).max(11),
    bestArtPage: i.min(-1).max(11),
    bestTwistBook: i.min(-1).max(11),
    bestTwistPage: i.min(-1).max(11),
  }),
])

const drawOpView = z.strictObject({
  id: i,
  k: z.enum(['p', 'e', 'l', 'r', 'o', 'b']),
  c: i,
  w: i.optional(),
  f: i.optional(),
  d: s.optional(),
  x0: i.optional(),
  y0: i.optional(),
  x1: i.optional(),
  y1: i.optional(),
})

const canvasView = z.strictObject({
  rev: i,
  ops: z.array(drawOpView),
  bytes: i,
  maxBytes: i,
})

const wordChoiceView = z.strictObject({
  w: s,
  cat: s,
  diff: i,
})

const chatItemView = z.strictObject({
  id: i,
  seat: i.nullable(),
  text: s,
  kind: z.enum(['guess', 'system', 'correct', 'close', 'cheer']),
})

const stageView = z.strictObject({
  subphase: z.enum(['pick', 'draw', 'roundEnd']),
  round: i,
  totalRounds: i,
  turnIndex: i,
  totalTurns: i,
  drawer: seat,
  remainingMs: i,
  durationMs: i,
  hint: z
    .strictObject({
      len: i,
      cat: s.nullable(),
      pattern: s,
    })
    .nullable(),
  secretWord: s.nullable(),
  choices: z.array(wordChoiceView).nullable(),
  rerolled: b,
  canvas: canvasView,
  guessedSeats: z.array(seat),
  roundDeltas: z.array(z.strictObject({ seat, delta: i })),
  revealWord: s.nullable(),
  revealCat: s.nullable(),
  chat: z.array(chatItemView),
})

const showcasePageView = z.strictObject({
  step: i,
  kind: z.enum(['prompt', 'draw', 'guess']),
  author: seat,
  text: s.nullable(),
  ops: z.array(drawOpView).nullable(),
  reactions: z.strictObject({ art: i, laugh: i, wow: i }),
  myReaction: z.enum(['art', 'laugh', 'wow']).nullable(),
})

const voteCandidateView = z.strictObject({
  book: i,
  page: i,
  author: seat,
  label: s,
  ops: z.array(drawOpView).nullable(),
})

const whisperView = z.strictObject({
  subphase: z.enum(['prompt', 'draw', 'guess', 'showcase', 'vote']),
  step: i,
  totalSteps: i,
  remainingMs: i,
  durationMs: i,
  readySeats: z.array(seat),
  budgetBytes: i,
  task: z
    .strictObject({
      kind: z.enum(['prompt', 'draw', 'guess']),
      freePrompt: b.optional(),
      promptText: s.nullable(),
      choices: z.array(wordChoiceView).nullable(),
      sourceOps: z.array(drawOpView).nullable(),
      draftRev: i,
      submitted: b,
      submittedText: s.nullable(),
    })
    .nullable(),
  showcase: z
    .strictObject({
      bookIndex: i,
      totalBooks: i,
      owner: seat,
      pageIndex: i,
      totalPages: i,
      autoPlay: b,
      matched: b,
      pages: z.array(showcasePageView),
    })
    .nullable(),
  vote: z
    .strictObject({
      artChoices: z.array(voteCandidateView),
      twistChoices: z.array(voteCandidateView),
      myArt: z.strictObject({ book: i, page: i }).nullable(),
      myTwist: z.strictObject({ book: i, page: i }).nullable(),
      votedSeats: z.array(seat),
    })
    .nullable(),
})

const summaryAwardView = z.strictObject({
  title: s,
  seat,
  detail: s,
})

const endView = z.strictObject({
  mode: modeSchema,
  standings: z.array(z.strictObject({ seat, score: i, rank: i })),
  awards: z.array(summaryAwardView),
  highlights: z.array(
    z.strictObject({
      label: s,
      author: seat,
      ops: z.array(drawOpView),
    }),
  ),
})

export const view = z.strictObject({
  phase: z.enum(['setup', 'stage', 'whisper', 'end']),
  leader: seat,
  seats: z.array(seat),
  scores: z.array(i),
  config: z
    .strictObject({
      mode: modeSchema,
      rounds: i,
      drawSec: i,
      guessSec: i,
      promptMode: promptModeSchema,
      chainMode: chainModeSchema,
      difficulty: difficultySchema,
      categories: z.array(catIdSchema),
      customCount: i,
      customLabel: s,
    })
    .nullable(),
  stage: stageView.nullable(),
  whisper: whisperView.nullable(),
  end: endView.nullable(),
})
