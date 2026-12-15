import test from 'node:test'
import assert from 'node:assert/strict'
import driver from './rules.js'
import { run } from './runtime.js'
import {
  CANVAS_H,
  CANVAS_W,
  canvasBytes,
  decodePoints,
  encodeDeltaSegment,
  encodePoints,
  isValidEncodedStroke,
  isValidEncodedTail,
  packOpsJson,
  simplifyPoints,
  whisperDrawingBudget,
} from './codec.js'
import {
  BUILTIN_WORDS,
  CATEGORIES,
  buildDeck,
  checkGuess,
  normalizeWord,
  parseImportedPack,
  sanitizeCustomWords,
} from './words.js'

const defaultCfg = {
  mode: 'stage',
  rounds: 1,
  drawSec: 60,
  guessSec: 30,
  promptMode: 'free',
  chainMode: 'full',
  difficulty: 'all',
  categories: ['daily', 'animal', 'food'],
  customLabel: '',
  customWords: [],
}

test('codec encodes/decodes strokes, deltas, jumps and rejects malformed data', () => {
  const pts = [
    [10, 20],
    [15, 24],
    [22, 18],
    [350, 210], // large jump -> escape
    [355, 215],
    [CANVAS_W, CANVAS_H],
  ]
  const encoded = encodePoints(pts)
  assert.equal(isValidEncodedStroke(encoded), true)
  const decoded = decodePoints(encoded)
  assert.deepEqual(decoded, pts)

  const seg = encodeDeltaSegment(decoded.at(-1)[0], decoded.at(-1)[1], [
    [620, 390],
    [100, 100],
  ])
  assert.equal(isValidEncodedTail(seg.tail), true)
  assert.deepEqual(decodePoints(encoded + seg.tail), [...pts, [620, 390], [100, 100]])

  const dense = Array.from({ length: 40 }, (_, i) => [10 + i * 5, 100])
  assert.equal(simplifyPoints(dense, 1.5).length, 2)

  assert.equal(isValidEncodedStroke('bad'), false)
  assert.equal(isValidEncodedStroke('AAAA$%'), false)
})

test('word bank matching, 4 mod packs, difficulty filter, pure-custom deck and TXT/JSON import parser', () => {
  assert.ok(BUILTIN_WORDS.length >= 620)
  for (const modId of ['meme', 'acg', 'movie', 'scene']) {
    assert.ok(CATEGORIES.some((c) => c.id === modId && c.group === 'mod'))
  }
  assert.equal(normalizeWord('  大 熊 猫！ '), '大熊猫')
  const entry = { w: '自行车', alias: ['单车', '脚踏车'] }
  assert.equal(checkGuess('自行车', entry), 'exact')
  assert.equal(checkGuess(' 单车! ', entry), 'exact')
  assert.equal(checkGuess('自性车', entry), 'close')
  assert.equal(checkGuess('火箭', entry), 'miss')

  const custom = sanitizeCustomWords([
    { w: ' 摸鱼大师 ', alias: ['划水', '摸鱼大师'] },
    { w: '摸鱼大师' },
    { w: '   ' },
  ])
  assert.equal(custom.length, 1)
  assert.deepEqual(custom[0].alias, ['划水'])

  // Difficulty filtering
  const easyDeck = buildDeck(['daily', 'animal'], [], 'easy')
  assert.ok(easyDeck.length >= 20)
  assert.ok(easyDeck.every((w) => w.diff === 1))

  // Pure custom pack mode (categories = []) draws ONLY from custom words
  const pureDeck = buildDeck([], [{ w: '自定义A' }, { w: '自定义B' }, { w: '自定义C' }], 'all')
  assert.equal(pureDeck.length, 3)
  assert.deepEqual(
    pureDeck.map((x) => x.w),
    ['自定义A', '自定义B', '自定义C'],
  )

  // TXT import (share header + pipe aliases + comma-separated)
  const txtParsed = parseImportedPack('# 画语接龙词包：车队整活\n摸鱼大师|划水|摆烂\n熊猫骑平衡车, 外星人买奶茶')
  assert.equal(txtParsed.name, '车队整活')
  assert.equal(txtParsed.words.length, 3)
  assert.deepEqual(txtParsed.words[0].alias, ['划水', '摆烂'])

  // JSON import (compatible schema)
  const jsonParsed = parseImportedPack(
    JSON.stringify({ categoryName: '二次元专场', words: [{ word: '皮卡丘', aliases: ['电老鼠'] }, '哆啦A梦'] }),
  )
  assert.equal(jsonParsed.name, '二次元专场')
  assert.equal(jsonParsed.words.length, 2)
  assert.deepEqual(jsonParsed.words[0].alias, ['电老鼠'])
})

test('pure-custom launch succeeds with empty categories and rejects empty categories + empty customWords', () => {
  const seats = [1, 2]
  const s0 = run(driver, { op: 'setup', seats })
  const bad = run(driver, {
    op: 'act',
    seats,
    seat: 1,
    state: s0.state,
    action: { ...defaultCfg, type: 'launch', categories: [], customWords: [] },
  })
  assert.equal(bad.error.code, 'INVALID')

  const ok = run(driver, {
    op: 'act',
    seats,
    seat: 1,
    state: s0.state,
    action: {
      ...defaultCfg,
      type: 'launch',
      categories: [],
      customLabel: '纯自定义',
      customWords: [{ w: '测试甲' }, { w: '测试乙' }, { w: '测试丙' }],
    },
  })
  assert.equal(ok.out.running, true)
  assert.equal(ok.views[1].config, null)
  assert.equal(ok.views[1].stage.remainingMs % 500, 0)
  const choices = ok.views[1].stage.choices.map((c) => c.w).sort()
  assert.deepEqual(choices, ['测试丙', '测试乙', '测试甲'])
})

test('Stage projection slims config, caps chat at 12, and quantizes timer to 500ms steps', () => {
  const seats = [1, 2]
  let cur = run(driver, { op: 'setup', seats })
  assert.ok(cur.views[1].config !== null)
  cur = run(driver, {
    op: 'act',
    seats,
    seat: 1,
    state: cur.state,
    action: { ...defaultCfg, type: 'launch', mode: 'stage', categories: ['daily'] },
  })
  let now = 50000
  cur = run(driver, { op: 'frame', seats, state: cur.state, inputs: [], now })
  cur = run(driver, {
    op: 'frame',
    seats,
    state: cur.state,
    now: now + 50,
    inputs: [{ seat: 1, received: now + 50, action: { type: 'pickWord', index: 0 } }],
  })
  now += 100
  // Spam 20 non-matching guesses
  const inputs = Array.from({ length: 20 }, (_, i) => ({
    seat: 2,
    received: now + i,
    action: { type: 'guess', text: '无关猜测' + i },
  }))
  cur = run(driver, { op: 'frame', seats, state: cur.state, now, inputs })
  assert.equal(cur.views[1].config, null)
  assert.equal(cur.views[1].stage.chat.length, 12)
  assert.equal(cur.views[1].stage.remainingMs % 500, 0)
  // Two frames 50ms apart within the same 500ms bucket yield byte-identical views
  const f1 = run(driver, { op: 'frame', seats, state: cur.state, now: now + 50, inputs: [] })
  const f2 = run(driver, { op: 'frame', seats, state: f1.state, now: now + 100, inputs: [] })
  assert.equal(JSON.stringify(f1.views[2]), JSON.stringify(f2.views[2]))
})

test('preflight contract: setup, deterministic project, and empty initial frame', () => {
  for (const n of [driver.min, driver.max]) {
    const seats = Array.from({ length: n }, (_, i) => i + 1)
    const s0 = run(driver, { op: 'setup', seats })
    const p0 = run(driver, { op: 'project', seats, state: s0.state })
    assert.deepEqual(p0.views, s0.views)
    const f0 = run(driver, { op: 'frame', seats, state: s0.state, inputs: [], now: 10000 })
    assert.deepEqual(f0.out, {})
    assert.ok(Buffer.byteLength(JSON.stringify(s0.state)) <= 512 * 1024)
  }
})

test('Stage mode end-to-end with non-contiguous seats, privacy, close guess, incremental strokes and scoring', () => {
  const seats = [2, 5, 9]
  let cur = run(driver, { op: 'setup', seats })

  // Non-leader cannot launch
  const denied = run(driver, {
    op: 'act',
    seats,
    seat: 5,
    state: cur.state,
    action: { type: 'launch', ...defaultCfg },
  })
  assert.equal(denied.error.code, 'HOST_ONLY')

  // Leader launches with custom word pack
  cur = run(driver, {
    op: 'act',
    seats,
    seat: 2,
    state: cur.state,
    action: {
      type: 'launch',
      ...defaultCfg,
      rounds: 1,
      categories: ['daily'],
      customLabel: '测试包',
      customWords: [
        { w: '长颈鹿', alias: ['大长脖子'] },
        { w: '热气球' },
        { w: '宇航员' },
        { w: '咖啡机' },
      ],
    },
  })
  assert.equal(cur.out.running, true)

  let now = 100000
  cur = run(driver, { op: 'frame', seats, state: cur.state, inputs: [], now })

  // Run all 3 turns
  for (let turn = 0; turn < seats.length; turn++) {
    const drawer = cur.state.stage.drawer
    const drawerIdx = seats.indexOf(drawer) + 1
    const otherSeats = seats.filter((s) => s !== drawer)

    // Verify spectator & other players CANNOT see drawer's word choices
    assert.equal(cur.views[0].stage.choices, null)
    assert.equal(cur.views[drawerIdx].stage.choices.length, 3)
    for (const s of otherSeats) {
      assert.equal(cur.views[seats.indexOf(s) + 1].stage.choices, null)
    }

    // Drawer rerolls once and picks choice 0
    now += 100
    cur = run(driver, {
      op: 'frame',
      seats,
      state: cur.state,
      now,
      inputs: [{ seat: drawer, received: now, action: { type: 'rerollWords' } }],
    })
    assert.equal(cur.views[drawerIdx].stage.rerolled, true)

    const pickedWord = cur.views[drawerIdx].stage.choices[0].w
    now += 100
    cur = run(driver, {
      op: 'frame',
      seats,
      state: cur.state,
      now,
      inputs: [{ seat: drawer, received: now, action: { type: 'pickWord', index: 0 } }],
    })
    assert.equal(cur.state.stage.subphase, 'draw')

    // Privacy: secretWord visible ONLY to drawer, NOT to spectator or unguessed players
    assert.equal(cur.views[drawerIdx].stage.secretWord, pickedWord)
    assert.equal(cur.views[0].stage.secretWord, null)
    for (const s of otherSeats) {
      assert.equal(cur.views[seats.indexOf(s) + 1].stage.secretWord, null)
    }

    // Drawer sends stroke + incremental delta + bucket fill; non-drawer draw is ignored
    const strokeStart = encodePoints([
      [50, 50],
      [70, 60],
    ])
    const seg = encodeDeltaSegment(70, 60, [
      [85, 72],
      [95, 80],
    ])
    now += 150
    cur = run(driver, {
      op: 'frame',
      seats,
      state: cur.state,
      now,
      inputs: [
        {
          seat: otherSeats[0],
          received: now,
          action: { type: 'draw', opId: 99, k: 'p', c: 0, w: 1, d: strokeStart },
        },
        {
          seat: drawer,
          received: now,
          action: { type: 'draw', opId: 1, k: 'p', c: 4, w: 2, d: strokeStart, append: false },
        },
        {
          seat: drawer,
          received: now,
          action: { type: 'draw', opId: 1, k: 'p', c: 4, w: 2, d: seg.tail, append: true },
        },
        {
          seat: drawer,
          received: now,
          action: { type: 'draw', opId: 2, k: 'b', c: 8, w: 0, x0: 10, y0: 10 },
        },
      ],
    })
    assert.equal(cur.state.stage.canvas.ops.length, 2)
    assert.equal(decodePoints(cur.state.stage.canvas.ops[0].d).length, 4)

    // Close guess privacy check (mutate 1 char when length >= 2)
    const chars = [...pickedWord]
    if (chars.length >= 2) {
      const closeGuess = chars[0] + '测' + chars.slice(2).join('')
      now += 200
      cur = run(driver, {
        op: 'frame',
        seats,
        state: cur.state,
        now,
        inputs: [{ seat: otherSeats[0], received: now, action: { type: 'guess', text: closeGuess } }],
      })
      const g0View = cur.views[seats.indexOf(otherSeats[0]) + 1]
      const g1View = cur.views[seats.indexOf(otherSeats[1]) + 1]
      const specView = cur.views[0]
      assert.ok(g0View.stage.chat.some((m) => m.kind === 'close'))
      assert.equal(
        g1View.stage.chat.some((m) => m.kind === 'close'),
        false,
      )
      assert.equal(
        specView.stage.chat.some((m) => m.kind === 'close'),
        false,
      )
    }

    // First guesser guesses exact word -> gets secretWord, public chat hides exact word
    now += 500
    cur = run(driver, {
      op: 'frame',
      seats,
      state: cur.state,
      now,
      inputs: [{ seat: otherSeats[0], received: now, action: { type: 'guess', text: pickedWord } }],
    })
    assert.equal(cur.views[seats.indexOf(otherSeats[0]) + 1].stage.secretWord, pickedWord)
    assert.equal(cur.views[seats.indexOf(otherSeats[1]) + 1].stage.secretWord, null)
    // Already-guessed cheer is invisible to unguessed player & spectator
    now += 100
    cur = run(driver, {
      op: 'frame',
      seats,
      state: cur.state,
      now,
      inputs: [{ seat: otherSeats[0], received: now, action: { type: 'guess', text: '画得太传神啦' } }],
    })
    assert.ok(cur.views[drawerIdx].stage.chat.some((m) => m.kind === 'cheer'))
    assert.equal(
      cur.views[seats.indexOf(otherSeats[1]) + 1].stage.chat.some((m) => m.kind === 'cheer'),
      false,
    )

    // Second guesser guesses exact word -> immediate roundEnd + full-house bonus
    now += 500
    cur = run(driver, {
      op: 'frame',
      seats,
      state: cur.state,
      now,
      inputs: [{ seat: otherSeats[1], received: now, action: { type: 'guess', text: pickedWord } }],
    })
    assert.equal(cur.state.stage.subphase, 'roundEnd')
    assert.equal(cur.views[0].stage.revealWord, pickedWord)

    // Advance past roundEnd (6s)
    now += 6500
    cur = run(driver, { op: 'frame', seats, state: cur.state, inputs: [], now })
  }

  assert.equal(cur.state.phase, 'end')
  assert.equal(cur.out.scores.length, seats.length)
  assert.ok(cur.out.scores.every((s) => Number.isSafeInteger(s) && s > 0))
})

test('Whisper mode full lifecycle (4 players): prompts, chunked drafts, privacy, showcase, reactions, voting and scoring', () => {
  const seats = [1, 3, 6, 8]
  let cur = run(driver, { op: 'setup', seats })
  cur = run(driver, {
    op: 'act',
    seats,
    seat: 1,
    state: cur.state,
    action: { ...defaultCfg, type: 'launch', mode: 'whisper', chainMode: 'full' },
  })
  assert.equal(cur.out.running, true)
  assert.equal(cur.state.whisper.totalSteps, 5)

  let now = 200000
  cur = run(driver, { op: 'frame', seats, state: cur.state, inputs: [], now })

  // Step 0: all submit prompts
  now += 500
  cur = run(driver, {
    op: 'frame',
    seats,
    state: cur.state,
    now,
    inputs: seats.map((s, idx) => ({
      seat: s,
      received: now,
      action: { type: 'whisperPrompt', step: 0, text: ['赛博猫', '热火锅', '飞天猪', '打工人'][idx] },
    })),
  })
  assert.equal(cur.state.whisper.step, 1)
  assert.equal(cur.state.whisper.subphase, 'draw')

  // Alternate draw and guess steps
  while (cur.state.whisper.subphase === 'draw' || cur.state.whisper.subphase === 'guess') {
    const step = cur.state.whisper.step
    if (cur.state.whisper.subphase === 'draw') {
      // Spectator cannot see any private task
      assert.equal(cur.views[0].whisper.task, null)
      const ops = [{ id: 1, k: 'p', c: 4, w: 2, d: encodePoints([[40, 40], [180, 140], [320, 90]]) }]
      const raw = packOpsJson(ops)
      const mid = Math.ceil(raw.length / 2)
      now += 500
      const inputs = []
      for (const s of seats) {
        inputs.push(
          { seat: s, received: now, action: { type: 'whisperChunk', step, rev: 1, index: 0, total: 2, data: raw.slice(0, mid) } },
          { seat: s, received: now, action: { type: 'whisperChunk', step, rev: 1, index: 1, total: 2, data: raw.slice(mid) } },
          { seat: s, received: now, action: { type: 'whisperDone', step, rev: 1, done: true } },
        )
      }
      cur = run(driver, { op: 'frame', seats, state: cur.state, now, inputs })
    } else {
      assert.equal(cur.views[0].whisper.task, null)
      for (let i = 0; i < seats.length; i++) {
        assert.ok(cur.views[i + 1].whisper.task.sourceOps.length === 1)
      }
      now += 500
      cur = run(driver, {
        op: 'frame',
        seats,
        state: cur.state,
        now,
        inputs: seats.map((s) => ({
          seat: s,
          received: now,
          action: { type: 'whisperGuess', step, text: '赛博猫' },
        })),
      })
    }
  }

  assert.equal(cur.state.whisper.subphase, 'showcase')
  // React to page 0 and navigate to finish -> vote
  now += 500
  cur = run(driver, {
    op: 'frame',
    seats,
    state: cur.state,
    now,
    inputs: [
      { seat: 3, received: now, action: { type: 'react', book: 0, page: 0, kind: 'laugh' } },
      { seat: 1, received: now, action: { type: 'showcaseNav', action: 'finish' } },
    ],
  })
  assert.equal(cur.state.whisper.subphase, 'vote')

  // All seats vote for another player (self-vote ignored)
  const vt = cur.views[1].whisper.vote
  assert.ok(vt.artChoices.length >= 2)
  assert.ok(vt.twistChoices.length >= 2)
  now += 500
  const voteInputs = seats.map((s) => {
    const art = vt.artChoices.find((c) => c.author !== s)
    const twist = vt.twistChoices.find((c) => c.author !== s)
    return {
      seat: s,
      received: now,
      action: {
        type: 'vote',
        bestArtBook: art.book,
        bestArtPage: art.page,
        bestTwistBook: twist.book,
        bestTwistPage: twist.page,
      },
    }
  })
  cur = run(driver, { op: 'frame', seats, state: cur.state, now, inputs: voteInputs })
  assert.equal(cur.state.phase, 'end')
  assert.equal(cur.out.scores.length, 4)
  assert.ok(cur.out.scores.every((v) => Number.isSafeInteger(v) && v >= 160))
})

test('12-player max-capacity Whisper stress test stays well below 512 KiB state and 2 MiB output limits', () => {
  const seats = Array.from({ length: 12 }, (_, i) => i + 1)
  let cur = run(driver, { op: 'setup', seats })
  cur = run(driver, {
    op: 'act',
    seats,
    seat: 1,
    state: cur.state,
    action: { ...defaultCfg, type: 'launch', mode: 'whisper', chainMode: 'full' },
  })
  const totalSteps = cur.state.whisper.totalSteps
  const budget = whisperDrawingBudget(12, totalSteps)
  assert.equal(totalSteps, 11)
  assert.ok(budget >= 3600 && budget <= 6000)

  // Build a dense drawing right near the per-drawing byte budget
  const bigOps = []
  let id = 1
  const strokePts = Array.from({ length: 80 }, (_, idx) => [20 + (idx * 7) % 600, 30 + ((idx * 19) % 340)])
  const encoded = encodePoints(strokePts)
  while (canvasBytes(bigOps) + encoded.length + 60 < budget) {
    bigOps.push({ id: id++, k: 'p', c: id % 24, w: id % 5, d: encoded })
  }
  const rawJson = packOpsJson(bigOps)

  let now = 300000
  cur = run(driver, { op: 'frame', seats, state: cur.state, inputs: [], now })
  // Step 0 prompts
  now += 200
  cur = run(driver, {
    op: 'frame',
    seats,
    state: cur.state,
    now,
    inputs: seats.map((s) => ({ seat: s, received: now, action: { type: 'whisperPrompt', step: 0, text: '题目' + s } })),
  })

  // Fill all 5 draw steps × 12 players = 60 max-budget drawings
  while (cur.state.whisper.subphase === 'draw' || cur.state.whisper.subphase === 'guess') {
    const step = cur.state.whisper.step
    if (cur.state.whisper.subphase === 'draw') {
      const chunks = []
      for (let i = 0; i < rawJson.length; i += 1000) chunks.push(rawJson.slice(i, i + 1000))
      for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
        now += 60
        cur = run(driver, {
          op: 'frame',
          seats,
          state: cur.state,
          now,
          inputs: seats.map((s) => ({
            seat: s,
            received: now,
            action: { type: 'whisperChunk', step, rev: 1, index: cIdx, total: chunks.length, data: chunks[cIdx] },
          })),
        })
      }
      now += 60
      cur = run(driver, {
        op: 'frame',
        seats,
        state: cur.state,
        now,
        inputs: seats.map((s) => ({
          seat: s,
          received: now,
          action: { type: 'whisperDone', step, rev: 1, done: true },
        })),
      })
    } else {
      now += 60
      cur = run(driver, {
        op: 'frame',
        seats,
        state: cur.state,
        now,
        inputs: seats.map((s) => ({
          seat: s,
          received: now,
          action: { type: 'whisperGuess', step, text: '猜测' + s },
        })),
      })
    }
    const stateBytes = Buffer.byteLength(JSON.stringify(cur.state))
    const respBytes = Buffer.byteLength(JSON.stringify(cur))
    assert.ok(stateBytes <= 450 * 1024, `state too large: ${stateBytes}`)
    assert.ok(respBytes <= 1800 * 1024, `full response too large: ${respBytes}`)
  }

  // Enter vote and verify vote payload across 13 views stays safely under 2 MiB
  now += 100
  cur = run(driver, {
    op: 'frame',
    seats,
    state: cur.state,
    now,
    inputs: [{ seat: 1, received: now, action: { type: 'showcaseNav', action: 'finish' } }],
  })
  assert.equal(cur.state.whisper.subphase, 'vote')
  const voteRespBytes = Buffer.byteLength(JSON.stringify(cur))
  assert.ok(voteRespBytes <= 1800 * 1024, `vote response too large: ${voteRespBytes}`)
})
