import { BRUSH_SIZES, PALETTE, STAGE_MAX_BYTES, STAGE_MAX_OPS, WHISPER_MAX_OPS } from './codec.js'
import { createSketchBoard, exportOpsAsPng, renderOpsToCanvas } from './canvas.js'
import { CATEGORIES, CATEGORY_COUNTS, getCategoryWords, parseImportedPack } from './words.js'
import { asset, hasAsset } from './sdk/resources.js'
import { sfx } from './sfx.js'

const BASE_CATEGORIES = CATEGORIES.filter((c) => c.group === 'base')
const MOD_CATEGORIES = CATEGORIES.filter((c) => c.group === 'mod')
const DIFFICULTIES = [
  ['all', '全部难度'],
  ['easy', '轻松'],
  ['medium', '适中'],
  ['hard', '烧脑'],
]

const TOOLS = [
  { id: 'p', label: '画笔', key: 'B' },
  { id: 'e', label: '橡皮', key: 'E' },
  { id: 'b', label: '油漆桶', key: 'G' },
  { id: 'l', label: '直线', key: 'L' },
  { id: 'r', label: '矩形', key: 'R' },
  { id: 'o', label: '椭圆', key: 'O' },
]

const h = (tag, cls = '', text = '') => {
  const el = document.createElement(tag)
  if (cls) el.className = cls
  if (text !== '') el.textContent = text
  return el
}

const fmtSec = (ms) => Math.max(0, Math.ceil((ms ?? 0) / 1000)) + 's'

function playerBySeat(players, seat) {
  return players.find((p) => p.seat === seat)
}

function playerName(players, seat) {
  const p = playerBySeat(players, seat)
  return p ? p.name : `${seat} 号位`
}

function makeAvatarImg(players, seat, large = false) {
  const p = playerBySeat(players, seat)
  const idx = ((p?.avatar ?? Math.max(0, (seat ?? 1) - 1)) % 8 + 8) % 8
  const path = `play/avatar-${idx}.webp`
  if (!hasAsset(path)) return null
  const img = h('img', 'avatar-img' + (large ? ' lg' : ''))
  img.src = asset(path)
  img.alt = ''
  img.decoding = 'async'
  return img
}

function makeMuteButton() {
  const btn = h('button', 'btn btn-sm btn-icon', sfx.isMuted() ? '🔇' : '🔊')
  btn.type = 'button'
  btn.title = '切换音效开关'
  btn.addEventListener('click', () => {
    const muted = sfx.toggleMute()
    btn.textContent = muted ? '🔇' : '🔊'
  })
  return btn
}

function animateScoreNumber(el, target) {
  const endVal = Math.max(0, Number(target) || 0)
  if (endVal === 0 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    el.textContent = `${endVal} 分`
    return
  }
  const start = performance.now()
  const dur = 760
  function step(now) {
    const t = Math.min(1, (now - start) / dur)
    const eased = 1 - Math.pow(1 - t, 3)
    el.textContent = `${Math.round(endVal * eased)} 分`
    if (t < 1) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

function buildToolbar({ onTool, onColor, onSize, onFill, onUndo, onClear }) {
  const wrap = h('section', 'card toolbar')
  const row1 = h('div', 'toolbar-row')
  const toolGroup = h('div', 'tool-group')
  const toolBtns = new Map()
  for (const t of TOOLS) {
    const btn = h('button', 'tool-btn', t.label)
    btn.type = 'button'
    btn.title = `${t.label} (${t.key})`
    btn.addEventListener('click', () => {
      sfx.pop()
      onTool(t.id)
    })
    toolGroup.appendChild(btn)
    toolBtns.set(t.id, btn)
  }
  const fillBtn = h('button', 'tool-btn', '空心')
  fillBtn.type = 'button'
  fillBtn.title = '切换图形空心/实心'
  fillBtn.addEventListener('click', () => {
    sfx.pop()
    onFill()
  })
  toolGroup.appendChild(fillBtn)

  const sizeGroup = h('div', 'tool-group')
  const sizeBtns = BRUSH_SIZES.map((px, idx) => {
    const btn = h('button', 'size-btn')
    btn.type = 'button'
    btn.title = `粗细 ${px}px`
    const dot = h('span', 'size-dot')
    const d = Math.min(20, Math.max(4, Math.round(px * 0.72)))
    dot.style.width = d + 'px'
    dot.style.height = d + 'px'
    btn.appendChild(dot)
    btn.addEventListener('click', () => {
      sfx.pop()
      onSize(idx)
    })
    sizeGroup.appendChild(btn)
    return btn
  })

  const actionGroup = h('div', 'tool-group')
  const undoBtn = h('button', 'btn btn-sm', '撤销')
  undoBtn.type = 'button'
  undoBtn.addEventListener('click', () => {
    sfx.pop()
    onUndo()
  })
  const clearBtn = h('button', 'btn btn-sm', '清空')
  clearBtn.type = 'button'
  clearBtn.addEventListener('click', () => {
    sfx.flip()
    onClear()
  })
  actionGroup.append(undoBtn, clearBtn)

  row1.append(toolGroup, sizeGroup, actionGroup)

  const paletteRow = h('div', 'palette-row')
  const swatches = PALETTE.map((hex, idx) => {
    const btn = h('button', 'swatch')
    btn.type = 'button'
    btn.style.backgroundColor = hex
    btn.title = hex
    btn.addEventListener('click', () => {
      sfx.pop()
      onColor(idx)
    })
    paletteRow.appendChild(btn)
    return btn
  })

  const inkRow = h('div', 'ink-meter')
  const inkLabel = h('span', '', '画布墨水')
  const inkTrack = h('div', 'ink-track')
  const inkFill = h('div', 'ink-fill')
  inkTrack.appendChild(inkFill)
  const inkText = h('span', '', '0%')
  inkRow.append(inkLabel, inkTrack, inkText)

  wrap.append(row1, paletteRow, inkRow)

  let lastInkPct = -1
  let lastEnabled = null

  return {
    el: wrap,
    syncState(st) {
      for (const [id, btn] of toolBtns) btn.classList.toggle('active', st.tool === id)
      fillBtn.classList.toggle('active', !!st.fillShape)
      fillBtn.textContent = st.fillShape ? '实心' : '空心'
      fillBtn.hidden = !['r', 'o'].includes(st.tool)
      sizeBtns.forEach((btn, idx) => btn.classList.toggle('active', st.size === idx))
      swatches.forEach((btn, idx) => btn.classList.toggle('active', st.color === idx))
    },
    setInk(bytes, maxBytes) {
      const pct = maxBytes > 0 ? Math.min(100, Math.round((bytes / maxBytes) * 100)) : 0
      if (pct === lastInkPct) return
      lastInkPct = pct
      inkFill.style.width = pct + '%'
      inkFill.classList.toggle('warn', pct >= 70 && pct < 92)
      inkFill.classList.toggle('full', pct >= 92)
      inkText.textContent = `${pct}%`
    },
    setEnabled(enabled) {
      if (enabled === lastEnabled) return
      lastEnabled = enabled
      for (const btn of wrap.querySelectorAll('button')) btn.disabled = !enabled
    },
  }
}

export function createUI(root, modalRoot, toastEl, fx, actions) {
  let screenKey = ''
  let current = null
  let board = null
  let toastTimer = null

  function showToast(msg, ms = 2400) {
    toastEl.textContent = msg
    toastEl.hidden = false
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      toastEl.hidden = true
    }, ms)
  }

  function clearBoard() {
    if (board) {
      board.destroy()
      board = null
    }
  }

  function mountScreen(key, builder) {
    if (screenKey === key && current) return current
    clearBoard()
    root.innerHTML = ''
    screenKey = key
    current = builder()
    current.el.classList.add('screen-enter')
    root.appendChild(current.el)
    window.scrollTo(0, 0)
    return current
  }

  // ---------------- Setup Screen ----------------
  function buildSetupScreen() {
    const shell = h('div', 'setup-shell')

    const hero = h('section', 'setup-hero')
    const heroTop = h('div', 'hero-top')
    const titleBox = h('div')
    titleBox.append(
      h('h1', 'hero-title', '画语接龙'),
      h('p', 'hero-sub', '软萌绘本绘画派对 · 舞台实时抢答 × 爆笑传画接龙，2–12 人一起脑洞大开。'),
    )
    const heroActions = h('div', 'hero-actions')
    const onlineBadge = h('span', 'badge badge-live', '在线')
    const muteBtn = makeMuteButton()
    const packsBtn = h('button', 'btn btn-sm', '📚 我的词包')
    packsBtn.type = 'button'
    packsBtn.addEventListener('click', () => {
      sfx.pop()
      actions.openPacks()
    })
    const backBtn = h('button', 'btn btn-sm', '返回房间')
    backBtn.type = 'button'
    backBtn.addEventListener('click', () => actions.back())
    heroActions.append(onlineBadge, muteBtn, packsBtn, backBtn)
    heroTop.append(titleBox, heroActions)
    hero.appendChild(heroTop)

    const grid = h('div', 'setup-grid')
    const left = h('section', 'card setup-panel')
    const leftHead = h('h2', 'panel-title')
    const leftTitleText = h('span', '', '玩法与节奏设置')
    const hostHint = h('span', 'badge', '')
    leftHead.append(leftTitleText, hostHint)

    const modeCards = h('div', 'mode-cards')
    const stageBtn = h('button', 'mode-card')
    stageBtn.type = 'button'
    if (hasAsset('play/mode-stage.webp')) {
      const img = h('img', 'mode-art')
      img.src = asset('play/mode-stage.webp')
      img.alt = ''
      stageBtn.appendChild(img)
    }
    const stageBody = h('div', 'mode-card-body')
    stageBody.append(
      h('div', 'mode-card-title', '🎨 舞台抢答 (Stage)'),
      h('div', 'mode-card-desc', '轮流直播作画、全员实时抢答，渐进线索与速度计分。2–12 人畅玩。'),
    )
    stageBtn.appendChild(stageBody)

    const whisperBtn = h('button', 'mode-card')
    whisperBtn.type = 'button'
    if (hasAsset('play/mode-whisper.webp')) {
      const img = h('img', 'mode-art')
      img.src = asset('play/mode-whisper.webp')
      img.alt = ''
      whisperBtn.appendChild(img)
    }
    const whisperBody = h('div', 'mode-card-body')
    whisperBody.append(
      h('div', 'mode-card-title', '📖 传画接龙 (Whisper)'),
      h('div', 'mode-card-desc', '全员同步画画与猜词交替传递，放映厅揭晓爆笑演变并颁奖！推荐 4–12 人。'),
    )
    whisperBtn.appendChild(whisperBody)
    modeCards.append(stageBtn, whisperBtn)

    const roundsRow = h('div', 'field-row')
    roundsRow.append(h('span', 'field-label', '每人作画轮数'))
    const roundsSeg = h('div', 'seg-group')
    const roundBtns = [1, 2, 3].map((n) => {
      const b = h('button', 'seg-btn', `${n} 轮`)
      b.type = 'button'
      b.dataset.val = String(n)
      roundsSeg.appendChild(b)
      return b
    })
    roundsRow.appendChild(roundsSeg)

    const promptRow = h('div', 'field-row')
    promptRow.append(h('span', 'field-label', '首轮出题方式'))
    const promptSeg = h('div', 'seg-group')
    const promptBtns = [
      ['free', '自由出题 + 灵感'],
      ['choice', '三选一抽词'],
    ].map(([val, label]) => {
      const b = h('button', 'seg-btn', label)
      b.type = 'button'
      b.dataset.val = val
      promptSeg.appendChild(b)
      return b
    })
    promptRow.appendChild(promptSeg)

    const chainRow = h('div', 'field-row')
    chainRow.append(h('span', 'field-label', '接龙链长'))
    const chainSeg = h('div', 'seg-group')
    const chainBtns = [
      ['full', '标准全员传递'],
      ['short', '轻快短链'],
    ].map(([val, label]) => {
      const b = h('button', 'seg-btn', label)
      b.type = 'button'
      b.dataset.val = val
      chainSeg.appendChild(b)
      return b
    })
    chainRow.appendChild(chainSeg)

    const drawRow = h('div', 'field-row')
    drawRow.append(h('span', 'field-label', '作画时长'))
    const drawSeg = h('div', 'seg-group')
    const drawBtns = [45, 60, 80, 100].map((sec) => {
      const b = h('button', 'seg-btn', `${sec} 秒`)
      b.type = 'button'
      b.dataset.val = String(sec)
      drawSeg.appendChild(b)
      return b
    })
    drawRow.appendChild(drawSeg)

    const guessRow = h('div', 'field-row')
    guessRow.append(h('span', 'field-label', '出题/猜词时长'))
    const guessSeg = h('div', 'seg-group')
    const guessBtns = [25, 35, 50].map((sec) => {
      const b = h('button', 'seg-btn', `${sec} 秒`)
      b.type = 'button'
      b.dataset.val = String(sec)
      guessSeg.appendChild(b)
      return b
    })
    guessRow.appendChild(guessSeg)

    const diffRow = h('div', 'field-row')
    diffRow.append(h('span', 'field-label', '词库难度偏好'))
    const diffSeg = h('div', 'seg-group')
    const diffBtns = DIFFICULTIES.map(([val, label]) => {
      const b = h('button', 'seg-btn', label)
      b.type = 'button'
      b.dataset.val = val
      diffSeg.appendChild(b)
      return b
    })
    diffRow.appendChild(diffSeg)

    const right = h('section', 'card setup-panel')
    const rightHead = h('div', 'field-row')
    rightHead.appendChild(h('h2', 'panel-title', '词库与主题模组'))
    const quickBar = h('div', 'quick-bar')
    const qBase = h('button', 'btn btn-sm btn-ghost', '基础全选')
    const qMod = h('button', 'btn btn-sm btn-ghost', '仅主题模组')
    const qAll = h('button', 'btn btn-sm btn-ghost', '全部启用')
    const qPure = h('button', 'btn btn-sm btn-ghost', '仅用自定义')
    for (const b of [qBase, qMod, qAll, qPure]) b.type = 'button'
    quickBar.append(qBase, qMod, qAll, qPure)
    rightHead.appendChild(quickBar)

    const modTitle = h('div', 'field-label', '✨ 热门主题模组（可与基础词库叠拼）')
    const modGrid = h('div', 'mod-grid')
    const modBtns = MOD_CATEGORIES.map((c) => {
      const b = h('button', 'mod-card')
      b.type = 'button'
      b.dataset.val = c.id
      const artPath = `play/mod-${c.id}.webp`
      if (hasAsset(artPath)) {
        const img = h('img', 'mod-art')
        img.src = asset(artPath)
        img.alt = ''
        img.loading = 'lazy'
        b.appendChild(img)
      }
      const inner = h('div', 'mod-card-inner')
      const head = h('div', 'mod-card-head')
      head.append(h('span', '', `${c.icon} ${c.name}`), h('span', 'mod-card-count', `${CATEGORY_COUNTS[c.id]} 词`))
      inner.append(head, h('div', 'mod-card-desc', c.desc))
      b.appendChild(inner)
      modGrid.appendChild(b)
      return b
    })

    const baseTitle = h('div', 'field-label', '📚 基础通用词库')
    const catGrid = h('div', 'cat-grid')
    const catBtns = BASE_CATEGORIES.map((c) => {
      const b = h('button', 'cat-chip', `${c.icon} ${c.name} (${CATEGORY_COUNTS[c.id]})`)
      b.type = 'button'
      b.dataset.val = c.id
      catGrid.appendChild(b)
      return b
    })

    const packBox = h('div', 'pack-box')
    const packInfo = h('div', 'field-label', '未附加自定义词包')
    const packManageBtn = h('button', 'btn btn-sm', '管理 / 导入词包')
    packManageBtn.type = 'button'
    packManageBtn.addEventListener('click', () => {
      sfx.pop()
      actions.openPacks()
    })
    packBox.append(packInfo, packManageBtn)

    const seatLabel = h('div', 'field-label', '入座玩家')
    const seatList = h('div', 'seat-list')

    const launchBar = h('div', 'launch-bar')
    const launchNote = h('span', 'field-label', '')
    const launchBtn = h('button', 'btn btn-primary', '🚀 开始游戏')
    launchBtn.type = 'button'
    launchBar.append(launchNote, launchBtn)

    left.append(leftHead, modeCards, roundsRow, promptRow, chainRow, drawRow, guessRow, diffRow)
    right.append(rightHead, modTitle, modGrid, baseTitle, catGrid, packBox, seatLabel, seatList, launchBar)
    grid.append(left, right)
    shell.append(hero, grid)

    let cfg = null
    let lastSeatSig = ''
    const pushCfg = (patch) => {
      if (!cfg) return
      sfx.pop()
      actions.updateConfig({ ...cfg, ...patch })
    }
    stageBtn.addEventListener('click', () => pushCfg({ mode: 'stage' }))
    whisperBtn.addEventListener('click', () => pushCfg({ mode: 'whisper' }))
    roundBtns.forEach((b) => b.addEventListener('click', () => pushCfg({ rounds: Number(b.dataset.val) })))
    promptBtns.forEach((b) => b.addEventListener('click', () => pushCfg({ promptMode: b.dataset.val })))
    chainBtns.forEach((b) => b.addEventListener('click', () => pushCfg({ chainMode: b.dataset.val })))
    drawBtns.forEach((b) => b.addEventListener('click', () => pushCfg({ drawSec: Number(b.dataset.val) })))
    guessBtns.forEach((b) => b.addEventListener('click', () => pushCfg({ guessSec: Number(b.dataset.val) })))
    diffBtns.forEach((b) => b.addEventListener('click', () => pushCfg({ difficulty: b.dataset.val })))

    const toggleCategory = (id) => {
      if (!cfg) return
      const set = new Set(cfg.categories)
      if (set.has(id)) {
        if (set.size <= 1 && cfg.customCount === 0) return showToast('未附加自定义词包时，至少保留一个内置词库')
        set.delete(id)
      } else {
        set.add(id)
      }
      pushCfg({ categories: [...set] })
    }
    catBtns.forEach((b) => b.addEventListener('click', () => toggleCategory(b.dataset.val)))
    modBtns.forEach((b) => b.addEventListener('click', () => toggleCategory(b.dataset.val)))

    qBase.addEventListener('click', () => pushCfg({ categories: BASE_CATEGORIES.map((c) => c.id) }))
    qMod.addEventListener('click', () => pushCfg({ categories: MOD_CATEGORIES.map((c) => c.id) }))
    qAll.addEventListener('click', () => pushCfg({ categories: CATEGORIES.map((c) => c.id) }))
    qPure.addEventListener('click', () => {
      if (!cfg) return
      if (cfg.customCount <= 0) return showToast('请先在「管理 / 导入词包」中选用自定义词包')
      pushCfg({ categories: [] })
    })
    launchBtn.addEventListener('click', () => {
      sfx.flip()
      actions.launch()
    })

    return {
      el: shell,
      update(view, meta) {
        const d = view.data
        if (!d.config) return
        cfg = d.config
        const isHost = view.me.seat === d.leader && view.canAct && view.status === 'active'
        onlineBadge.textContent = meta.online ? '在线' : '重连中…'
        onlineBadge.className = 'badge ' + (meta.online ? 'badge-live' : 'badge-warn')
        hostHint.textContent = isHost ? '你是房主 · 可调整配置' : `等待 ${playerName(view.players, d.leader)} 开始`

        stageBtn.classList.toggle('active', cfg.mode === 'stage')
        whisperBtn.classList.toggle('active', cfg.mode === 'whisper')
        stageBtn.disabled = !isHost
        whisperBtn.disabled = !isHost

        roundsRow.hidden = cfg.mode !== 'stage'
        promptRow.hidden = cfg.mode !== 'whisper'
        chainRow.hidden = cfg.mode !== 'whisper'
        guessRow.hidden = cfg.mode !== 'whisper'

        roundBtns.forEach((b) => {
          b.classList.toggle('active', Number(b.dataset.val) === cfg.rounds)
          b.disabled = !isHost
        })
        promptBtns.forEach((b) => {
          b.classList.toggle('active', b.dataset.val === cfg.promptMode)
          b.disabled = !isHost
        })
        chainBtns.forEach((b) => {
          b.classList.toggle('active', b.dataset.val === cfg.chainMode)
          b.disabled = !isHost
        })
        drawBtns.forEach((b) => {
          b.classList.toggle('active', Number(b.dataset.val) === cfg.drawSec)
          b.disabled = !isHost
        })
        guessBtns.forEach((b) => {
          b.classList.toggle('active', Number(b.dataset.val) === cfg.guessSec)
          b.disabled = !isHost
        })
        diffBtns.forEach((b) => {
          b.classList.toggle('active', b.dataset.val === cfg.difficulty)
          b.disabled = !isHost
        })
        catBtns.forEach((b) => {
          b.classList.toggle('active', cfg.categories.includes(b.dataset.val))
          b.disabled = !isHost
        })
        modBtns.forEach((b) => {
          b.classList.toggle('active', cfg.categories.includes(b.dataset.val))
          b.disabled = !isHost
        })
        for (const b of [qBase, qMod, qAll]) b.disabled = !isHost
        qPure.disabled = !isHost || cfg.customCount <= 0
        qPure.classList.toggle('btn-mint', cfg.categories.length === 0 && cfg.customCount > 0)

        const pureCustom = cfg.categories.length === 0 && cfg.customCount > 0
        const customText =
          cfg.customCount > 0
            ? pureCustom
              ? `🎯 纯自定义词包模式：${cfg.customLabel || '我的词包'}（${cfg.customCount} 词，已关闭内置库）`
              : `已附加自定义词包：${cfg.customLabel || '我的词包'}（${cfg.customCount} 词，与内置词库混抽）`
            : '支持导入 TXT/JSON、克隆内置模组，或新建专属车队词包'
        packInfo.textContent = customText
        packsBtn.disabled = view.me.seat === null
        packManageBtn.disabled = view.me.seat === null

        const seatSig = d.seats
          .map((s) => `${s}:${playerName(view.players, s)}:${s === d.leader ? 1 : 0}:${s === view.me.seat ? 1 : 0}`)
          .join('|')
        if (seatSig !== lastSeatSig) {
          lastSeatSig = seatSig
          seatList.innerHTML = ''
          for (const s of d.seats) {
            const p = playerBySeat(view.players, s)
            const chip = h('span', 'seat-chip' + (s === view.me.seat ? ' me' : ''))
            const av = makeAvatarImg(view.players, s)
            if (av) chip.appendChild(av)
            chip.appendChild(document.createTextNode((s === d.leader ? '👑 ' : '') + (p ? p.name : `${s} 号位`)))
            seatList.appendChild(chip)
          }
        }

        const builtinCount = cfg.categories.reduce((sum, id) => sum + (CATEGORY_COUNTS[id] ?? 0), 0)
        const poolTotal = builtinCount + cfg.customCount
        launchNote.textContent =
          cfg.mode === 'whisper' && d.seats.length < 4
            ? `已就绪 ${d.seats.length} 人 · 词池约 ${poolTotal} 词（4 人以上更欢乐）`
            : `已就绪 ${d.seats.length} 位画手 · 当前词池约 ${poolTotal} 词`
        launchBtn.disabled = !isHost || meta.busy || poolTotal <= 0
        launchBtn.textContent = meta.busy ? '启动中…' : '🚀 开始游戏'
      },
    }
  }

  // ---------------- Stage Screen ----------------
  function buildStageScreen() {
    const wrap = h('div', 'app')
    const topbar = h('header', 'topbar')
    const topLeft = h('div', 'topbar-left')
    const roundBadge = h('span', 'badge', '')
    const drawerBadge = h('span', 'badge', '')
    topLeft.append(roundBadge, drawerBadge)

    const topCenter = h('div', 'topbar-center')
    const wordBanner = h('div', 'word-banner', '')
    topCenter.appendChild(wordBanner)

    const topRight = h('div', 'topbar-right')
    const timerPill = h('span', 'timer-pill', '0s')
    const muteBtn = makeMuteButton()
    const onlineBadge = h('span', 'badge badge-live', '在线')
    const backBtn = h('button', 'btn btn-sm', '返回')
    backBtn.type = 'button'
    backBtn.addEventListener('click', () => actions.back())
    topRight.append(timerPill, muteBtn, onlineBadge, backBtn)
    topbar.append(topLeft, topCenter, topRight)

    const barWrap = h('div', 'timer-bar-wrap')
    const timerBar = h('div', 'timer-bar')
    barWrap.appendChild(timerBar)

    const ws = h('main', 'workspace')
    const boardCol = h('div', 'board-column')
    const frame = h('div', 'canvas-frame')
    const canvas = h('canvas', 'sketch-canvas')
    const overlay = h('div', 'canvas-overlay')
    overlay.hidden = true
    frame.append(canvas, overlay)

    const toolbar = buildToolbar({
      onTool(t) {
        board?.setTool(t)
        toolbar.syncState(board.getState())
      },
      onColor(idx) {
        board?.setColor(idx)
        toolbar.syncState(board.getState())
      },
      onSize(idx) {
        board?.setSize(idx)
        toolbar.syncState(board.getState())
      },
      onFill() {
        const st = board.getState()
        board?.setFill(!st.fillShape)
        toolbar.syncState(board.getState())
      },
      onUndo() {
        actions.sendInput({ type: 'undo' })
      },
      onClear() {
        board?.triggerClearFx()
        actions.sendInput({ type: 'clear' })
      },
    })

    board = createSketchBoard({
      canvas,
      onStageOp(opAction) {
        actions.sendInput(opAction)
      },
      onSplash(info) {
        sfx.splash()
        fx.paintSplash(info)
      },
      onClearFx(rect) {
        fx.clearSparkle(rect)
      },
    })
    toolbar.syncState(board.getState())
    boardCol.append(frame, toolbar.el)

    // Sidebar
    const sidebar = h('aside', 'sidebar')
    const scoreCard = h('section', 'card side-card')
    scoreCard.appendChild(h('div', 'panel-title', '积分榜'))
    const playerList = h('div', 'player-list')
    scoreCard.appendChild(playerList)

    const chatCard = h('section', 'card side-card chat-box')
    chatCard.appendChild(h('div', 'panel-title', '抢答弹幕'))
    const chatLog = h('div', 'chat-log')
    const chatForm = h('form', 'chat-form')
    const guessInput = h('input', 'text-input')
    guessInput.type = 'text'
    guessInput.maxLength = 48
    guessInput.autocomplete = 'off'
    guessInput.placeholder = '输入你的猜测，回车抢答…'
    const guessBtn = h('button', 'btn btn-primary btn-sm', '发送')
    guessBtn.type = 'submit'
    chatForm.append(guessInput, guessBtn)
    chatForm.addEventListener('submit', (e) => {
      e.preventDefault()
      const text = guessInput.value.trim()
      if (!text) return
      guessInput.value = ''
      actions.sendInput({ type: 'guess', text })
    })
    chatCard.append(chatLog, chatForm)
    sidebar.append(scoreCard, chatCard)
    ws.append(boardCol, sidebar)
    wrap.append(topbar, barWrap, ws)

    let lastChatIds = ''
    let lastOverlayKey = ''
    let lastScoreSig = ''
    let lastTimerText = ''
    let prevGuessedCount = 0
    let prevCloseId = 0
    let prevTickSec = -1
    let prevTurn = -1
    let prevScoreMap = new Map()

    return {
      el: wrap,
      update(view, meta) {
        const d = view.data
        const st = d.stage
        if (!st) return
        const isDrawer = view.me.seat === st.drawer
        const canAct = view.canAct && view.status === 'active'
        const hasGuessed = view.me.seat !== null && st.guessedSeats.includes(view.me.seat)

        if (st.turnIndex !== prevTurn) {
          prevTurn = st.turnIndex
          prevGuessedCount = 0
          prevTickSec = -1
          sfx.flip()
        }

        // Trigger FX & SFX on newly guessed seats
        if (st.guessedSeats.length > prevGuessedCount) {
          prevGuessedCount = st.guessedSeats.length
          const rect = frame.getBoundingClientRect()
          sfx.correct()
          fx.burstConfetti({ x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.35, count: 38 })
          if (view.me.seat !== null) {
            const myIdx = d.seats.indexOf(view.me.seat)
            const prevScore = prevScoreMap.get(view.me.seat) ?? d.scores[myIdx]
            const delta = (d.scores[myIdx] ?? 0) - prevScore
            if (delta > 0) {
              fx.floatText({
                x: rect.left + rect.width * 0.5,
                y: rect.top + rect.height * 0.42,
                text: `🎉 +${delta} 分!`,
                color: '#FF5E78',
                size: 28,
              })
            }
          }
        }
        d.seats.forEach((s, idx) => prevScoreMap.set(s, d.scores[idx]))

        // Tick SFX in final 5 seconds of draw
        const sec = Math.max(0, Math.ceil(st.remainingMs / 1000))
        if (st.subphase === 'draw' && sec <= 5 && sec >= 1 && sec !== prevTickSec) {
          prevTickSec = sec
          sfx.tick()
        }

        roundBadge.textContent = `第 ${st.round}/${st.totalRounds} 轮 · ${st.turnIndex + 1}/${st.totalTurns}`
        drawerBadge.textContent = `画师：${playerName(view.players, st.drawer)}`
        onlineBadge.textContent = meta.online ? '在线' : '重连中…'
        onlineBadge.className = 'badge ' + (meta.online ? 'badge-live' : 'badge-warn')

        const nextTimerText = fmtSec(st.remainingMs)
        if (nextTimerText !== lastTimerText) {
          lastTimerText = nextTimerText
          timerPill.textContent = nextTimerText
        }
        timerPill.classList.toggle('urgent', st.remainingMs <= 10000)
        const ratio = st.durationMs > 0 ? Math.max(0, Math.min(1, st.remainingMs / st.durationMs)) : 0
        timerBar.style.transform = `scaleX(${ratio.toFixed(4)})`

        if (st.subphase === 'pick') {
          wordBanner.className = 'word-banner'
          wordBanner.textContent = isDrawer ? '请选择本轮要画的词语' : `${playerName(view.players, st.drawer)} 正在选词…`
        } else if (st.subphase === 'draw') {
          if (st.secretWord) {
            wordBanner.className = 'word-banner secret'
            wordBanner.textContent = isDrawer ? `题目：${st.secretWord}` : `已猜中：${st.secretWord}`
          } else if (st.hint) {
            wordBanner.className = 'word-banner'
            const cat = st.hint.cat ? ` · ${st.hint.cat}` : ''
            wordBanner.textContent = `${st.hint.pattern}（${st.hint.len} 字${cat}）`
          }
        } else {
          wordBanner.className = 'word-banner secret'
          wordBanner.textContent = `答案揭晓：${st.revealWord ?? ''}`
        }

        const drawable = st.subphase === 'draw' && isDrawer && canAct
        board.setMode(drawable ? 'stage' : 'readonly', { maxBytes: STAGE_MAX_BYTES, maxOps: STAGE_MAX_OPS })
        board.syncRemote(st.canvas.rev, st.canvas.ops, `stage:${st.turnIndex}`)
        toolbar.el.hidden = !(st.subphase === 'draw' && isDrawer)
        toolbar.setEnabled(drawable)
        toolbar.setInk(st.canvas.bytes, st.canvas.maxBytes)

        const ovKey =
          st.subphase === 'pick'
            ? `pick:${st.turnIndex}:${isDrawer}:${st.rerolled}:${(st.choices ?? []).map((c) => c.w).join(',')}`
            : st.subphase === 'roundEnd'
              ? `end:${st.turnIndex}:${st.revealWord}:${st.roundDeltas.map((r) => r.delta).join(',')}`
              : 'none'
        if (ovKey !== lastOverlayKey) {
          lastOverlayKey = ovKey
          overlay.innerHTML = ''
          if (st.subphase === 'pick') {
            overlay.hidden = false
            const card = h('div', 'overlay-card')
            if (isDrawer && st.choices) {
              card.appendChild(h('h3', 'panel-title', '✨ 轮到你当画师！选一个词开画'))
              const grid = h('div', 'word-choices')
              st.choices.forEach((ch, idx) => {
                const btn = h('button', 'choice-btn stagger-' + idx)
                btn.type = 'button'
                btn.disabled = !canAct
                btn.append(h('span', '', ch.w), h('span', 'choice-meta', `${ch.cat} · ${'★'.repeat(ch.diff)}`))
                btn.addEventListener('click', () => {
                  sfx.pop()
                  actions.sendInput({ type: 'pickWord', index: idx })
                })
                grid.appendChild(btn)
              })
              card.appendChild(grid)
              if (!st.rerolled) {
                const reroll = h('button', 'btn btn-sm', '🎲 换一批词语（每轮限 1 次）')
                reroll.type = 'button'
                reroll.disabled = !canAct
                reroll.addEventListener('click', () => {
                  sfx.flip()
                  actions.sendInput({ type: 'rerollWords' })
                })
                card.appendChild(reroll)
              }
            } else {
              card.append(
                h('h3', 'panel-title', `等待 ${playerName(view.players, st.drawer)} 选词`),
                h('p', 'mode-card-desc', '画师选好题目后将立即进入实时作画与抢答！'),
              )
            }
            overlay.appendChild(card)
          } else if (st.subphase === 'roundEnd') {
            overlay.hidden = false
            sfx.fanfare()
            const card = h('div', 'overlay-card')
            card.append(
              h('div', 'badge badge-gold', st.revealCat || '本轮揭晓'),
              h('h2', 'panel-title', `答案是：${st.revealWord ?? ''}`),
            )
            const list = h('div', 'player-list')
            for (const row of st.roundDeltas) {
              if (row.delta <= 0) continue
              const item = h('div', 'player-row guessed')
              const metaBox = h('div', 'player-meta')
              const av = makeAvatarImg(view.players, row.seat)
              if (av) metaBox.appendChild(av)
              metaBox.appendChild(h('span', 'player-name', playerName(view.players, row.seat)))
              item.append(metaBox, h('span', 'player-score', `+${row.delta}`))
              list.appendChild(item)
            }
            if (!list.childElementCount) {
              list.appendChild(h('div', 'mode-card-desc', '本轮无人猜中，下轮加油！'))
            }
            const savePng = h('button', 'btn btn-sm', '💾 保存本轮画作 PNG')
            savePng.type = 'button'
            savePng.addEventListener('click', () => exportOpsAsPng(st.canvas.ops, `stage-${st.revealWord || 'art'}.png`))
            card.append(list, savePng)
            overlay.appendChild(card)
          } else {
            overlay.hidden = true
          }
        }

        // Scoreboard with storybook avatars (diffed so 50ms ticks never rebuild DOM or blink avatars)
        const ranked = d.seats
          .map((seat, idx) => ({ seat, score: d.scores[idx] }))
          .sort((a, b) => b.score - a.score || a.seat - b.seat)
        const scoreSig = ranked
          .map(
            (r) =>
              `${r.seat}:${r.score}:${r.seat === st.drawer ? 1 : 0}:${st.guessedSeats.includes(r.seat) ? 1 : 0}:${playerName(view.players, r.seat)}`,
          )
          .join('|')
        if (scoreSig !== lastScoreSig) {
          lastScoreSig = scoreSig
          playerList.innerHTML = ''
          for (const r of ranked) {
            const row = h(
              'div',
              'player-row' +
                (r.seat === st.drawer ? ' drawing' : st.guessedSeats.includes(r.seat) ? ' guessed' : ''),
            )
            const metaBox = h('div', 'player-meta')
            const av = makeAvatarImg(view.players, r.seat)
            if (av) metaBox.appendChild(av)
            const tag = r.seat === st.drawer ? '🎨 ' : st.guessedSeats.includes(r.seat) ? '✅ ' : ''
            metaBox.appendChild(h('span', 'player-name', tag + playerName(view.players, r.seat)))
            row.append(metaBox, h('span', 'player-score', String(r.score)))
            playerList.appendChild(row)
          }
        }

        // Chat log + close-guess shake feedback
        const chatSig = st.chat.map((m) => m.id).join(',')
        if (chatSig !== lastChatIds) {
          lastChatIds = chatSig
          chatLog.innerHTML = ''
          for (const m of st.chat) {
            const line = h('div', 'chat-msg ' + m.kind)
            const prefix = m.seat !== null ? `${playerName(view.players, m.seat)}：` : ''
            line.textContent = (m.kind === 'cheer' ? '🔒[已猜中] ' : '') + prefix + m.text
            chatLog.appendChild(line)
            if (m.kind === 'close' && m.id > prevCloseId) {
              prevCloseId = m.id
              sfx.close()
              chatForm.classList.remove('shake')
              void chatForm.offsetWidth
              chatForm.classList.add('shake')
            }
          }
          chatLog.scrollTop = chatLog.scrollHeight
        }

        const canGuess = st.subphase === 'draw' && !isDrawer && canAct && view.me.seat !== null
        guessInput.disabled = !canGuess
        guessBtn.disabled = !canGuess
        guessInput.placeholder =
          view.me.seat === null
            ? '旁观中，不可发送猜测'
            : isDrawer
              ? '你是当前画师，专心画画吧！'
              : hasGuessed
                ? '你已猜中！发消息仅画师和已猜中者可见…'
                : '输入你的猜测，回车抢答…'
      },
    }
  }

  // ---------------- Whisper Screen ----------------
  function buildWhisperScreen() {
    const wrap = h('div', 'app')
    const topbar = h('header', 'topbar')
    const topLeft = h('div', 'topbar-left')
    const stepBadge = h('span', 'badge', '')
    const readyBadge = h('span', 'badge', '')
    topLeft.append(stepBadge, readyBadge)

    const topCenter = h('div', 'topbar-center')
    const banner = h('div', 'word-banner', '')
    topCenter.appendChild(banner)

    const topRight = h('div', 'topbar-right')
    const timerPill = h('span', 'timer-pill', '0s')
    const muteBtn = makeMuteButton()
    const onlineBadge = h('span', 'badge badge-live', '在线')
    const backBtn = h('button', 'btn btn-sm', '返回')
    backBtn.type = 'button'
    backBtn.addEventListener('click', () => actions.back())
    topRight.append(timerPill, muteBtn, onlineBadge, backBtn)
    topbar.append(topLeft, topCenter, topRight)

    const barWrap = h('div', 'timer-bar-wrap')
    const timerBar = h('div', 'timer-bar')
    barWrap.appendChild(timerBar)

    const body = h('main', 'workspace solo')
    wrap.append(topbar, barWrap, body)

    let subKey = ''
    let subCtrl = null
    let prevTickSec = -1

    function mountSub(key, factory) {
      if (subKey === key && subCtrl) return subCtrl
      clearBoard()
      body.innerHTML = ''
      subKey = key
      prevTickSec = -1
      sfx.flip()
      subCtrl = factory()
      subCtrl.el.classList.add('screen-enter')
      body.appendChild(subCtrl.el)
      window.scrollTo(0, 0)
      return subCtrl
    }

    function buildPromptSub() {
      const card = h('section', 'card whisper-card')
      const head = h('h2', 'panel-title', '第 1 棒：写下你的脑洞题目！')
      const sub = h('p', 'mode-card-desc', '写一个画面感十足的词或搞笑短句（1–20 字），下一位玩家要把它画出来。')
      const form = h('form', 'chat-form')
      const input = h('input', 'text-input')
      input.type = 'text'
      input.maxLength = 20
      input.autocomplete = 'off'
      input.placeholder = '输入题目，或点下方灵感词…'
      const submitBtn = h('button', 'btn btn-primary', '确认提交')
      submitBtn.type = 'submit'
      form.append(input, submitBtn)

      const choiceTitle = h('div', 'field-label', '灵感推荐（点击直接使用）')
      const choiceGrid = h('div', 'word-choices')
      const statusText = h('div', 'badge badge-live', '')
      statusText.hidden = true

      let curStep = 0
      form.addEventListener('submit', (e) => {
        e.preventDefault()
        const text = input.value.trim()
        if (!text) return showToast('请先输入一个题目')
        sfx.pop()
        actions.sendInput({ type: 'whisperPrompt', step: curStep, text })
      })

      card.append(head, sub, form, choiceTitle, choiceGrid, statusText)
      let choicesSig = ''
      return {
        el: card,
        update(view) {
          const wh = view.data.whisper
          const task = wh.task
          curStep = wh.step
          const canAct = view.canAct && view.status === 'active'
          if (!task) {
            head.textContent = '旁观中：玩家们正在秘密出题…'
            form.hidden = true
            choiceTitle.hidden = true
            choiceGrid.hidden = true
            return
          }
          const choiceOnly = task.freePrompt === false
          form.hidden = choiceOnly
          choiceTitle.textContent = choiceOnly ? '请三选一作为你的开篇题目' : '灵感推荐（点击可直接提交）'
          input.disabled = !canAct
          submitBtn.disabled = !canAct
          submitBtn.textContent = task.submitted ? '修改题目' : '确认提交'
          if (task.submitted && task.submittedText) {
            statusText.hidden = false
            statusText.textContent = `✅ 已提交「${task.submittedText}」，等待其他玩家…`
          } else {
            statusText.hidden = true
          }
          const sig = (task.choices ?? []).map((c) => c.w).join('|') + ':' + canAct
          if (sig !== choicesSig) {
            choicesSig = sig
            choiceGrid.innerHTML = ''
            ;(task.choices ?? []).forEach((c, idx) => {
              const b = h('button', 'choice-btn stagger-' + idx)
              b.type = 'button'
              b.disabled = !canAct
              b.append(h('span', '', c.w), h('span', 'choice-meta', c.cat))
              b.addEventListener('click', () => {
                sfx.pop()
                input.value = c.w
                actions.sendInput({ type: 'whisperPrompt', step: curStep, text: c.w })
              })
              choiceGrid.appendChild(b)
            })
          }
        },
      }
    }

    function buildDrawSub(step, budgetBytes) {
      const col = h('div', 'board-column')
      const promptBar = h('div', 'prompt-banner')
      const promptLeft = h('div')
      promptLeft.append(h('div', 'field-label', '请把下面这个词画出来：'))
      const promptWord = h('div', 'prompt-word', '')
      promptLeft.appendChild(promptWord)

      const rightControls = h('div', 'tool-group')
      const draftBadge = h('span', 'badge', '草稿未绘制')
      const doneBtn = h('button', 'btn btn-mint', '✅ 画好了')
      doneBtn.type = 'button'
      rightControls.append(draftBadge, doneBtn)
      promptBar.append(promptLeft, rightControls)

      const frame = h('div', 'canvas-frame')
      const canvas = h('canvas', 'sketch-canvas')
      frame.appendChild(canvas)

      let localRev = 0
      let isSubmitted = false
      const toolbar = buildToolbar({
        onTool(t) {
          board?.setTool(t)
          toolbar.syncState(board.getState())
        },
        onColor(idx) {
          board?.setColor(idx)
          toolbar.syncState(board.getState())
        },
        onSize(idx) {
          board?.setSize(idx)
          toolbar.syncState(board.getState())
        },
        onFill() {
          const st = board.getState()
          board?.setFill(!st.fillShape)
          toolbar.syncState(board.getState())
        },
        onUndo() {
          board?.localUndo()
        },
        onClear() {
          board?.localClear()
        },
      })

      board = createSketchBoard({
        canvas,
        onLocalOpsChange(ops, bytes) {
          localRev++
          toolbar.setInk(bytes, budgetBytes)
          draftBadge.textContent = `同步草稿 #${localRev}…`
          actions.whisperDraftChanged(step, localRev, ops)
        },
        onSplash(info) {
          sfx.splash()
          fx.paintSplash(info)
        },
        onClearFx(rect) {
          fx.clearSparkle(rect)
        },
      })
      board.setMode('whisper', { maxBytes: budgetBytes, maxOps: WHISPER_MAX_OPS })
      toolbar.syncState(board.getState())
      toolbar.setInk(0, budgetBytes)

      doneBtn.addEventListener('click', () => {
        sfx.pop()
        actions.whisperToggleDone(step, localRev, board.getLocalOps(), !isSubmitted)
      })

      col.append(promptBar, frame, toolbar.el)
      return {
        el: col,
        update(view) {
          const wh = view.data.whisper
          const task = wh.task
          const canAct = view.canAct && view.status === 'active'
          if (!task) {
            promptWord.textContent = '旁观中：玩家们正在秘密创作画作…'
            toolbar.el.hidden = true
            doneBtn.hidden = true
            board.setMode('readonly')
            return
          }
          promptWord.textContent = task.promptText || '自由发挥'
          isSubmitted = task.submitted
          const editable = canAct && !isSubmitted
          board.setMode(editable ? 'whisper' : 'readonly', { maxBytes: wh.budgetBytes, maxOps: WHISPER_MAX_OPS })
          toolbar.setEnabled(editable)
          doneBtn.disabled = !canAct
          doneBtn.className = isSubmitted ? 'btn btn-amber' : 'btn btn-mint'
          doneBtn.textContent = isSubmitted ? '✏️ 取消锁定继续画' : '✅ 画好了'
          draftBadge.textContent =
            task.draftRev > 0
              ? task.draftRev >= localRev
                ? `☁️ 已保存 #${task.draftRev}`
                : `同步中…`
              : '本地画布就绪'
          if (wh.remainingMs <= 3000 && localRev > task.draftRev && canAct) {
            actions.whisperFlushNow(step, localRev, board.getLocalOps())
          }
        },
      }
    }

    function buildGuessSub(step) {
      const card = h('section', 'card whisper-card')
      const head = h('h2', 'panel-title', '看图猜词：上一棒画的是什么？')
      const frame = h('div', 'canvas-frame')
      const canvas = h('canvas', 'sketch-canvas')
      frame.appendChild(canvas)

      const form = h('form', 'chat-form')
      const input = h('input', 'text-input')
      input.type = 'text'
      input.maxLength = 24
      input.autocomplete = 'off'
      input.placeholder = '输入你猜到的词语或短句…'
      const submitBtn = h('button', 'btn btn-primary', '提交猜测')
      submitBtn.type = 'submit'
      form.append(input, submitBtn)

      const status = h('div', 'badge badge-live', '')
      status.hidden = true

      form.addEventListener('submit', (e) => {
        e.preventDefault()
        const text = input.value.trim()
        if (!text) return showToast('请输入你的猜测')
        sfx.pop()
        actions.sendInput({ type: 'whisperGuess', step, text })
      })

      card.append(head, frame, form, status)
      let painted = false
      return {
        el: card,
        update(view) {
          const task = view.data.whisper.task
          const canAct = view.canAct && view.status === 'active'
          if (!task) {
            head.textContent = '旁观中：玩家们正在绞尽脑汁猜画…'
            frame.hidden = true
            form.hidden = true
            return
          }
          if (!painted) {
            painted = true
            renderOpsToCanvas(canvas, task.sourceOps ?? [])
          }
          input.disabled = !canAct
          submitBtn.disabled = !canAct
          submitBtn.textContent = task.submitted ? '修改猜测' : '提交猜测'
          if (task.submitted && task.submittedText) {
            status.hidden = false
            status.textContent = `✅ 已提交「${task.submittedText}」，等待其他玩家…`
          } else {
            status.hidden = true
          }
        },
      }
    }

    function buildShowcaseSub() {
      const card = h('section', 'card whisper-card')
      const head = h('div', 'field-row')
      const title = h('h2', 'panel-title', '🎬 画册放映厅')
      const matchBadge = h('span', 'badge badge-gold', '✨ 首尾完美还原！全链 +50 分')
      matchBadge.hidden = true
      head.append(title, matchBadge)

      const strip = h('div', 'showcase-strip')

      const controls = h('div', 'launch-bar')
      const ctrlLeft = h('div', 'tool-group')
      const prevBtn = h('button', 'btn btn-sm', '上一页')
      const nextBtn = h('button', 'btn btn-primary btn-sm', '下一页 ▶')
      const nextBookBtn = h('button', 'btn btn-sm', '下一本')
      const autoBtn = h('button', 'btn btn-sm', '自动播放：关')
      const finishBtn = h('button', 'btn btn-amber btn-sm', '进入颁奖投票 →')
      for (const b of [prevBtn, nextBtn, nextBookBtn, autoBtn, finishBtn]) b.type = 'button'
      prevBtn.addEventListener('click', () => {
        sfx.flip()
        actions.sendInput({ type: 'showcaseNav', action: 'prev' })
      })
      nextBtn.addEventListener('click', () => {
        sfx.flip()
        actions.sendInput({ type: 'showcaseNav', action: 'next' })
      })
      nextBookBtn.addEventListener('click', () => {
        sfx.flip()
        actions.sendInput({ type: 'showcaseNav', action: 'nextBook' })
      })
      autoBtn.addEventListener('click', () => {
        sfx.pop()
        actions.sendInput({ type: 'showcaseNav', action: 'auto' })
      })
      finishBtn.addEventListener('click', () => {
        sfx.flip()
        actions.sendInput({ type: 'showcaseNav', action: 'finish' })
      })
      ctrlLeft.append(prevBtn, nextBtn, nextBookBtn, autoBtn)
      controls.append(ctrlLeft, finishBtn)

      card.append(head, strip, controls)

      let lastSig = ''
      let prevPageKey = ''
      let celebratedBook = -1
      return {
        el: card,
        update(view) {
          const sc = view.data.whisper.showcase
          if (!sc) return
          const canControl =
            view.canAct &&
            view.status === 'active' &&
            (view.me.seat === view.data.leader || view.me.seat === sc.owner)
          title.textContent = `🎬 第 ${sc.bookIndex + 1}/${sc.totalBooks} 本 · ${playerName(view.players, sc.owner)} 的接龙画册（${sc.pageIndex + 1}/${sc.totalPages}）`
          matchBadge.hidden = !sc.matched
          if (sc.matched && celebratedBook !== sc.bookIndex) {
            celebratedBook = sc.bookIndex
            sfx.fanfare()
            fx.celebrateShower()
          }
          autoBtn.textContent = sc.autoPlay ? '⏸ 自动播放：开' : '▶ 自动播放：关'
          for (const b of [prevBtn, nextBtn, nextBookBtn, autoBtn, finishBtn]) b.disabled = !canControl

          const pageKey = `${sc.bookIndex}:${sc.pageIndex}`
          const sig = `${pageKey}:${sc.pages
            .map((p) => `${p.reactions.art},${p.reactions.laugh},${p.reactions.wow},${p.myReaction}`)
            .join('|')}`
          if (sig === lastSig) return
          const isNewReveal = pageKey !== prevPageKey
          prevPageKey = pageKey
          lastSig = sig

          strip.innerHTML = ''
          sc.pages.forEach((pg, idx) => {
            const isNewest = isNewReveal && idx === sc.pages.length - 1
            const box = h('article', 'showcase-page ' + pg.kind + (isNewest ? ' fresh' : ''))
            const pgHead = h('div', 'page-head')
            const authorMeta = h('div', 'player-meta')
            const av = makeAvatarImg(view.players, pg.author)
            if (av) authorMeta.appendChild(av)
            const roleLabel = pg.kind === 'prompt' ? '初始题目' : pg.kind === 'draw' ? '灵魂作画' : '看图猜词'
            authorMeta.appendChild(h('strong', '', `${roleLabel} · ${playerName(view.players, pg.author)}`))
            pgHead.append(authorMeta, h('span', 'badge', `第 ${pg.step + 1} 棒`))
            box.appendChild(pgHead)

            if (pg.kind === 'draw') {
              const cvs = h('canvas', 'page-canvas')
              renderOpsToCanvas(cvs, pg.ops ?? [])
              box.appendChild(cvs)
            } else {
              box.appendChild(h('div', 'page-text', `「${pg.text}」`))
            }

            const reactBar = h('div', 'react-bar')
            const kinds = [
              ['art', '🎨 绝妙', '🎨'],
              ['laugh', '😂 爆笑', '😂'],
              ['wow', '😮 离谱', '😮'],
            ]
            for (const [k, lbl, em] of kinds) {
              const rb = h('button', 'react-btn' + (pg.myReaction === k ? ' active' : ''), `${lbl} ${pg.reactions[k]}`)
              rb.type = 'button'
              rb.disabled = !view.canAct || view.me.seat === null
              rb.addEventListener('click', (ev) => {
                sfx.react()
                const r = ev.currentTarget.getBoundingClientRect()
                fx.floatEmoji({ x: r.left + r.width / 2, y: r.top, emoji: em, count: 4 })
                actions.sendInput({ type: 'react', book: sc.bookIndex, page: pg.step, kind: k })
              })
              reactBar.appendChild(rb)
            }
            if (pg.kind === 'draw') {
              const dl = h('button', 'react-btn', '💾 保存 PNG')
              dl.type = 'button'
              dl.addEventListener('click', () =>
                exportOpsAsPng(pg.ops ?? [], `whisper-book${sc.bookIndex + 1}-p${pg.step + 1}.png`),
              )
              reactBar.appendChild(dl)
            }
            box.appendChild(reactBar)
            strip.appendChild(box)
          })
          if (isNewReveal) strip.scrollTop = strip.scrollHeight
        },
      }
    }

    function buildVoteSub() {
      const card = h('section', 'card whisper-card')
      card.append(
        h('h2', 'panel-title', '🏆 颁奖投票（不可投给自己）'),
        h('p', 'mode-card-desc', '选出你心中的「最佳画手」与「神来之笔/爆笑翻车」，全员投完立即结算！'),
      )
      const artTitle = h('h3', 'field-label', '🎨 最佳画手候选')
      const artGrid = h('div', 'vote-grid')
      const twistTitle = h('h3', 'field-label', '😂 神来之笔候选')
      const twistGrid = h('div', 'vote-grid')
      const submitBar = h('div', 'launch-bar')
      const voteInfo = h('span', 'field-label', '')
      const submitBtn = h('button', 'btn btn-primary', '提交选票')
      submitBtn.type = 'button'
      submitBar.append(voteInfo, submitBtn)
      card.append(artTitle, artGrid, twistTitle, twistGrid, submitBar)

      let selArt = null
      let selTwist = null
      let rendered = false

      submitBtn.addEventListener('click', () => {
        if (!selArt && !selTwist) return showToast('请至少选择一个奖项的候选')
        sfx.correct()
        actions.sendInput({
          type: 'vote',
          bestArtBook: selArt ? selArt.book : -1,
          bestArtPage: selArt ? selArt.page : -1,
          bestTwistBook: selTwist ? selTwist.book : -1,
          bestTwistPage: selTwist ? selTwist.page : -1,
        })
      })

      return {
        el: card,
        update(view) {
          const vt = view.data.whisper.vote
          if (!vt) return
          const canAct = view.canAct && view.status === 'active' && view.me.seat !== null
          if (!rendered) {
            rendered = true
            if (vt.myArt) selArt = { ...vt.myArt }
            if (vt.myTwist) selTwist = { ...vt.myTwist }
            artGrid.innerHTML = ''
            for (const c of vt.artChoices) {
              const btn = h('button', 'vote-item')
              btn.type = 'button'
              btn.dataset.key = `${c.book}:${c.page}`
              btn.disabled = !canAct || c.author === view.me.seat
              const thumb = h('canvas', 'vote-thumb')
              renderOpsToCanvas(thumb, c.ops ?? [])
              const metaRow = h('div', 'player-meta')
              const av = makeAvatarImg(view.players, c.author)
              if (av) metaRow.appendChild(av)
              metaRow.appendChild(
                h('strong', '', `${playerName(view.players, c.author)}${c.author === view.me.seat ? '（自己）' : ''}`),
              )
              btn.append(thumb, metaRow, h('span', 'mode-card-desc', c.label))
              btn.addEventListener('click', () => {
                sfx.pop()
                selArt = { book: c.book, page: c.page }
                for (const el of artGrid.children) el.classList.toggle('selected', el.dataset.key === `${c.book}:${c.page}`)
              })
              artGrid.appendChild(btn)
            }
            twistGrid.innerHTML = ''
            for (const c of vt.twistChoices) {
              const btn = h('button', 'vote-item')
              btn.type = 'button'
              btn.dataset.key = `${c.book}:${c.page}`
              btn.disabled = !canAct || c.author === view.me.seat
              const metaRow = h('div', 'player-meta')
              const av = makeAvatarImg(view.players, c.author)
              if (av) metaRow.appendChild(av)
              metaRow.appendChild(
                h('strong', '', `${playerName(view.players, c.author)}${c.author === view.me.seat ? '（自己）' : ''}`),
              )
              btn.append(metaRow, h('span', '', c.label))
              btn.addEventListener('click', () => {
                sfx.pop()
                selTwist = { book: c.book, page: c.page }
                for (const el of twistGrid.children)
                  el.classList.toggle('selected', el.dataset.key === `${c.book}:${c.page}`)
              })
              twistGrid.appendChild(btn)
            }
          }
          const already = view.me.seat !== null && vt.votedSeats.includes(view.me.seat)
          voteInfo.textContent = `已投票 ${vt.votedSeats.length}/${view.data.seats.length} 人` + (already ? ' · 你已完成投票' : '')
          submitBtn.disabled = !canAct
          submitBtn.textContent = already ? '更新选票' : '提交选票'
        },
      }
    }

    return {
      el: wrap,
      update(view, meta) {
        const d = view.data
        const wh = d.whisper
        if (!wh) return
        onlineBadge.textContent = meta.online ? '在线' : '重连中…'
        onlineBadge.className = 'badge ' + (meta.online ? 'badge-live' : 'badge-warn')
        timerPill.textContent = wh.subphase === 'showcase' ? '放映中' : fmtSec(wh.remainingMs)
        timerPill.classList.toggle('urgent', wh.subphase !== 'showcase' && wh.remainingMs <= 8000)
        const sec = Math.max(0, Math.ceil(wh.remainingMs / 1000))
        if (wh.subphase !== 'showcase' && sec <= 5 && sec >= 1 && sec !== prevTickSec) {
          prevTickSec = sec
          sfx.tick()
        }

        const ratio =
          wh.subphase === 'showcase'
            ? 1
            : wh.durationMs > 0
              ? Math.max(0, Math.min(1, wh.remainingMs / wh.durationMs))
              : 0
        timerBar.style.transform = `scaleX(${ratio.toFixed(4)})`

        if (wh.subphase === 'prompt' || wh.subphase === 'draw' || wh.subphase === 'guess') {
          stepBadge.textContent = `步骤 ${wh.step + 1}/${wh.totalSteps}`
          readyBadge.textContent = `已提交 ${wh.readySeats.length}/${d.seats.length}`
          banner.textContent =
            wh.subphase === 'prompt'
              ? '全员秘密出题'
              : wh.subphase === 'draw'
                ? '全员同步秘密作画'
                : '全员看图猜词'
        } else if (wh.subphase === 'showcase') {
          stepBadge.textContent = '画册放映厅'
          readyBadge.textContent = `${d.seats.length} 本画册`
          banner.textContent = '共同见证灵魂翻车现场！'
        } else {
          stepBadge.textContent = '颁奖投票'
          readyBadge.textContent = `${wh.vote?.votedSeats.length ?? 0}/${d.seats.length} 已投`
          banner.textContent = '投出最佳画手与神来之笔'
        }

        const key = `${wh.subphase}:${wh.step}`
        const ctrl = mountSub(key, () => {
          if (wh.subphase === 'prompt') return buildPromptSub()
          if (wh.subphase === 'draw') return buildDrawSub(wh.step, wh.budgetBytes)
          if (wh.subphase === 'guess') return buildGuessSub(wh.step)
          if (wh.subphase === 'showcase') return buildShowcaseSub()
          return buildVoteSub()
        })
        ctrl.update(view)
      },
    }
  }

  // ---------------- End Screen ----------------
  function buildEndScreen() {
    const shell = h('div', 'end-shell')
    let rendered = false
    return {
      el: shell,
      update(view) {
        if (rendered) return
        const end = view.data.end
        if (!end) return
        rendered = true
        shell.innerHTML = ''
        sfx.fanfare()
        fx.celebrateShower()

        const trophyHero = h('section', 'trophy-hero')
        if (hasAsset('play/trophy-banner.webp')) {
          trophyHero.style.backgroundImage = `url("${asset('play/trophy-banner.webp')}")`
        }
        trophyHero.appendChild(h('div', 'trophy-hero-overlay'))
        const titleCol = h('div')
        titleCol.append(
          h('div', 'badge badge-gold', end.mode === 'stage' ? '✨ 舞台抢答 · 终局结算' : '✨ 传画接龙 · 派对颁奖台'),
          h('h1', 'panel-title', end.mode === 'stage' ? '🏆 舞台抢答 · 终局结算' : '🏆 传画接龙 · 派对颁奖台'),
        )
        const rightBtns = h('div', 'tool-group')
        rightBtns.appendChild(makeMuteButton())
        const backBtn = h('button', 'btn btn-primary', '返回好友房')
        backBtn.type = 'button'
        backBtn.addEventListener('click', () => actions.back())
        rightBtns.appendChild(backBtn)
        trophyHero.append(titleCol, rightBtns)
        shell.appendChild(trophyHero)

        const header = h('section', 'card whisper-card')
        if (end.awards.length) {
          const awardsGrid = h('div', 'podium-grid')
          end.awards.forEach((a, idx) => {
            const c = h('div', 'award-card stagger-' + Math.min(3, idx))
            const metaRow = h('div', 'player-meta')
            const av = makeAvatarImg(view.players, a.seat, true)
            if (av) metaRow.appendChild(av)
            metaRow.appendChild(h('h3', 'panel-title', playerName(view.players, a.seat)))
            c.append(h('div', 'badge badge-warn', a.title), metaRow, h('div', 'mode-card-desc', a.detail))
            awardsGrid.appendChild(c)
          })
          header.appendChild(awardsGrid)
        }

        const boardList = h('div', 'player-list')
        for (const row of end.standings) {
          const item = h('div', 'player-row' + (row.rank === 1 ? ' drawing' : ''))
          const metaRow = h('div', 'player-meta')
          const av = makeAvatarImg(view.players, row.seat)
          if (av) metaRow.appendChild(av)
          metaRow.appendChild(h('span', 'player-name', `#${row.rank} ${playerName(view.players, row.seat)}`))
          const scoreEl = h('span', 'player-score', '0 分')
          animateScoreNumber(scoreEl, row.score)
          item.append(metaRow, scoreEl)
          boardList.appendChild(item)
        }
        header.appendChild(boardList)
        shell.appendChild(header)

        if (end.highlights.length) {
          const galCard = h('section', 'card whisper-card')
          galCard.appendChild(h('h2', 'panel-title', '🖼 本局名画精选'))
          const grid = h('div', 'gallery-grid')
          end.highlights.forEach((item, idx) => {
            const c = h('div', 'card gallery-card')
            const cvs = h('canvas', 'vote-thumb')
            renderOpsToCanvas(cvs, item.ops)
            const foot = h('div', 'field-row')
            const metaRow = h('div', 'player-meta')
            const av = makeAvatarImg(view.players, item.author)
            if (av) metaRow.appendChild(av)
            metaRow.appendChild(h('strong', '', `${item.label} · ${playerName(view.players, item.author)}`))
            const dl = h('button', 'btn btn-sm', '保存 PNG')
            dl.type = 'button'
            dl.addEventListener('click', () => exportOpsAsPng(item.ops, `highlight-${idx + 1}.png`))
            foot.append(metaRow, dl)
            c.append(cvs, foot)
            grid.appendChild(c)
          })
          galCard.appendChild(grid)
          shell.appendChild(galCard)
        }
      },
    }
  }

  // ---------------- Custom Word Packs Modal ----------------
  function openPacksModal({ packs, selectedSlots, canAttach, onSave, onDelete, onApplySelection }) {
    modalRoot.innerHTML = ''
    modalRoot.hidden = false
    const card = h('div', 'modal-card')
    const head = h('div', 'field-row')
    head.appendChild(h('h2', 'panel-title', '📚 我的自定义词包（个人存档）'))
    const closeBtn = h('button', 'btn btn-sm', '关闭')
    closeBtn.type = 'button'
    closeBtn.addEventListener('click', () => {
      modalRoot.hidden = true
      modalRoot.innerHTML = ''
    })
    head.appendChild(closeBtn)

    const desc = h(
      'p',
      'mode-card-desc',
      '词包保存在你的平台个人存档中（最多 14 个槽位，每包最多 200 词，跨局复用）。支持导入导出 TXT/JSON、克隆内置模组魔改，以及群聊文本粘贴分享。',
    )

    const listEl = h('div', 'pack-list')
    const selected = new Set(selectedSlots)

    const nameInput = h('input', 'text-input')
    nameInput.type = 'text'
    nameInput.maxLength = 24
    nameInput.placeholder = '词包名称（例如：宿舍黑话 / 二次元专场）'

    const wordsArea = h('textarea', 'pack-textarea')
    wordsArea.placeholder =
      '每行一个词，支持用 | 写别名、逗号分隔，或直接粘贴群友分享的 TXT/JSON 词包：\n摸鱼大师|划水\n熊猫骑平衡车送外卖\n赛博猫'

    let editingSlot = null

    const downloadText = (filename, mime, content) => {
      const a = document.createElement('a')
      a.href = `data:${mime};charset=utf-8,` + encodeURIComponent(content)
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
    }

    const formatShareTxt = (pk) =>
      `# 画语接龙词包：${pk.name}\n` + pk.words.map((w) => [w.w, ...(w.alias ?? [])].join('|')).join('\n')

    function renderList() {
      listEl.innerHTML = ''
      if (!packs.length) {
        listEl.appendChild(h('div', 'mode-card-desc', '你还没有保存过自定义词包，可在下方新建、导入文件或克隆内置模组。'))
        return
      }
      for (const pk of packs) {
        const row = h('div', 'pack-row')
        const left = h('div')
        left.append(
          h('strong', '', pk.name || pk.slot),
          h('div', 'mode-card-desc', `${pk.words.length} 个词 · 槽位 ${pk.slot}`),
        )
        const right = h('div', 'tool-group')
        if (canAttach) {
          const useBtn = h(
            'button',
            'btn btn-sm' + (selected.has(pk.slot) ? ' btn-mint' : ''),
            selected.has(pk.slot) ? '已选用' : '本局选用',
          )
          useBtn.type = 'button'
          useBtn.addEventListener('click', () => {
            sfx.pop()
            if (selected.has(pk.slot)) selected.delete(pk.slot)
            else selected.add(pk.slot)
            renderList()
            onApplySelection([...selected])
          })
          right.appendChild(useBtn)
        }
        const copyBtn = h('button', 'btn btn-sm', '复制分享')
        copyBtn.type = 'button'
        copyBtn.addEventListener('click', async () => {
          sfx.pop()
          const txt = formatShareTxt(pk)
          try {
            await navigator.clipboard.writeText(txt)
            showToast('已复制词包分享文本，发到群里好友粘贴即可导入！')
          } catch {
            downloadText(`${pk.name || pk.slot}.txt`, 'text/plain', txt)
            showToast('已导出分享 TXT 文件')
          }
        })
        const jsonBtn = h('button', 'btn btn-sm', '导出 JSON')
        jsonBtn.type = 'button'
        jsonBtn.addEventListener('click', () => {
          const payload = { version: 1, name: pk.name, words: pk.words }
          downloadText(`${pk.name || pk.slot}.json`, 'application/json', JSON.stringify(payload, null, 2))
        })
        const txtBtn = h('button', 'btn btn-sm', '导出 TXT')
        txtBtn.type = 'button'
        txtBtn.addEventListener('click', () => {
          downloadText(`${pk.name || pk.slot}.txt`, 'text/plain', formatShareTxt(pk))
        })
        const editBtn = h('button', 'btn btn-sm', '编辑')
        editBtn.type = 'button'
        editBtn.addEventListener('click', () => {
          editingSlot = pk.slot
          nameInput.value = pk.name
          wordsArea.value = pk.words.map((w) => [w.w, ...(w.alias ?? [])].join('|')).join('\n')
          saveBtn.textContent = `保存更新（${pk.slot}）`
        })
        const delBtn = h('button', 'btn btn-sm', '删除')
        delBtn.type = 'button'
        delBtn.addEventListener('click', async () => {
          await onDelete(pk.slot)
          selected.delete(pk.slot)
          onApplySelection([...selected])
        })
        right.append(copyBtn, jsonBtn, txtBtn, editBtn, delBtn)
        row.append(left, right)
        listEl.appendChild(row)
      }
    }

    const importBar = h('div', 'import-bar')
    const fileInput = document.createElement('input')
    fileInput.type = 'file'
    fileInput.accept = '.txt,.json,text/plain,application/json'
    fileInput.hidden = true
    const importBtn = h('button', 'btn btn-sm', '📂 导入 TXT / JSON 文件')
    importBtn.type = 'button'
    importBtn.addEventListener('click', () => fileInput.click())
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0]
      if (!file) return
      if (file.size > 512 * 1024) return showToast('词库文件过大（上限 512 KB）')
      const baseName = file.name.replace(/\.(txt|json)$/i, '').slice(0, 24) || '导入词包'
      const reader = new FileReader()
      reader.onload = () => {
        const parsed = parseImportedPack(String(reader.result ?? ''), baseName)
        if (!parsed.words.length) return showToast('未在文件中解析出有效词条')
        editingSlot = null
        nameInput.value = parsed.name
        wordsArea.value = parsed.words.map((w) => [w.w, ...(w.alias ?? [])].join('|')).join('\n')
        saveBtn.textContent = '保存到个人存档'
        sfx.flip()
        showToast(`已载入「${parsed.name}」共 ${parsed.words.length} 词，点击保存即可存档`)
      }
      reader.readAsText(file, 'utf-8')
      fileInput.value = ''
    })

    const cloneSel = h('select', 'select-input')
    for (const c of CATEGORIES) {
      const opt = document.createElement('option')
      opt.value = c.id
      opt.textContent = `${c.icon} ${c.name} (${CATEGORY_COUNTS[c.id]} 词)`
      cloneSel.appendChild(opt)
    }
    const cloneBtn = h('button', 'btn btn-sm', '📋 克隆内置模组到编辑器')
    cloneBtn.type = 'button'
    cloneBtn.addEventListener('click', () => {
      const cat = CATEGORIES.find((c) => c.id === cloneSel.value)
      if (!cat) return
      const list = getCategoryWords(cat.id)
      editingSlot = null
      nameInput.value = `${cat.name}·魔改版`.slice(0, 24)
      wordsArea.value = list.map((w) => [w.w, ...(w.alias ?? [])].join('|')).join('\n')
      saveBtn.textContent = '保存到个人存档'
      sfx.flip()
      showToast(`已克隆「${cat.name}」${list.length} 词，自由增删后保存即可`)
    })
    importBar.append(fileInput, importBtn, cloneSel, cloneBtn)

    const editorHead = h('div', 'field-row')
    editorHead.appendChild(h('strong', '', '新建 / 编辑词包'))
    const resetNewBtn = h('button', 'btn btn-sm btn-ghost', '+ 新建空白词包')
    resetNewBtn.type = 'button'
    resetNewBtn.addEventListener('click', () => {
      editingSlot = null
      nameInput.value = ''
      wordsArea.value = ''
      saveBtn.textContent = '保存到个人存档'
    })
    editorHead.appendChild(resetNewBtn)

    const saveBtn = h('button', 'btn btn-primary', '保存到个人存档')
    saveBtn.type = 'button'
    saveBtn.addEventListener('click', async () => {
      const parsed = parseImportedPack(wordsArea.value, nameInput.value.trim() || '我的词包')
      const finalName = (nameInput.value.trim() || parsed.name || '我的词包').slice(0, 24)
      const words = parsed.words.slice(0, 200).map((x) => ({
        w: x.w,
        ...(x.alias?.length ? { alias: x.alias } : {}),
      }))
      if (!words.length) return showToast('请至少输入 1 个词语')
      sfx.correct()
      await onSave(editingSlot, finalName, words)
    })

    renderList()
    card.append(head, desc, listEl, importBar, editorHead, nameInput, wordsArea, saveBtn)
    modalRoot.appendChild(card)
  }

  return {
    showToast,
    openPacksModal,
    closeModal() {
      modalRoot.hidden = true
      modalRoot.innerHTML = ''
    },
    render(view, meta) {
      const phase = view.data.phase
      const screen = mountScreen(phase, () => {
        if (phase === 'setup') return buildSetupScreen()
        if (phase === 'stage') return buildStageScreen()
        if (phase === 'whisper') return buildWhisperScreen()
        return buildEndScreen()
      })
      screen.update(view, meta)
    },
    getBoard() {
      return board
    },
  }
}
