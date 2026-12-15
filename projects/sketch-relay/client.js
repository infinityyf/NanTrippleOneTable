import host from '/config.js'
import { connect } from './sdk/client.js'
import { packOpsJson } from './codec.js'
import { createFX } from './fx.js'
import { createUI } from './ui.js'

const PACK_SLOTS = Array.from({ length: 14 }, (_, i) => `pack-${i + 1}`)
const CHUNK_SIZE = 1000

const appRoot = document.getElementById('app')
const fxCanvas = document.getElementById('fx-layer')
const modalRoot = document.getElementById('modal-root')
const toastEl = document.getElementById('toast')
const fx = createFX(fxCanvas)

let latest = null
let online = true
let busy = false
let expired = false

// Cached personal word packs from SDK saves
let cachedPacks = []
let selectedPackSlots = []

// Throttled Whisper draft upload state
let draftTimer = null
let pendingDraft = null
let uploadingDraft = false

const ui = createUI(appRoot, modalRoot, toastEl, fx, {
  updateConfig(cfg) {
    submitAct({
      type: 'config',
      mode: cfg.mode,
      rounds: cfg.rounds,
      drawSec: cfg.drawSec,
      guessSec: cfg.guessSec,
      promptMode: cfg.promptMode,
      chainMode: cfg.chainMode,
      difficulty: cfg.difficulty,
      categories: cfg.categories,
      customCount: cfg.customCount,
      customLabel: cfg.customLabel,
    })
  },
  launch() {
    if (!latest || latest.data.phase !== 'setup') return
    const cfg = latest.data.config
    const { words, label } = collectSelectedCustomWords()
    submitAct({
      type: 'launch',
      mode: cfg.mode,
      rounds: cfg.rounds,
      drawSec: cfg.drawSec,
      guessSec: cfg.guessSec,
      promptMode: cfg.promptMode,
      chainMode: cfg.chainMode,
      difficulty: cfg.difficulty,
      categories: cfg.categories,
      customWords: words,
      customLabel: label,
    })
  },
  sendInput(action) {
    return submitInput(action)
  },
  whisperDraftChanged(step, rev, ops) {
    pendingDraft = { step, rev, ops }
    clearTimeout(draftTimer)
    draftTimer = setTimeout(() => flushWhisperDraft(), 1800)
  },
  whisperFlushNow(step, rev, ops) {
    pendingDraft = { step, rev, ops }
    clearTimeout(draftTimer)
    flushWhisperDraft()
  },
  async whisperToggleDone(step, rev, ops, done) {
    if (done) {
      pendingDraft = { step, rev, ops }
      clearTimeout(draftTimer)
      await flushWhisperDraft()
    }
    await submitInput({ type: 'whisperDone', step, rev, done })
  },
  openPacks() {
    openWordPackManager()
  },
  back() {
    sdk.back().catch(() => {})
  },
})

const sdk = connect({
  host,
  onView(view) {
    if (latest && latest.matchId === view.matchId && view.window < latest.window) return
    latest = view
    ui.render(view, { online, busy })
  },
  onStatus(state) {
    online = !!state
    if (latest) ui.render(latest, { online, busy })
  },
})

function handleError(err) {
  const code = err?.code
  if (code === 'ROOM_EXPIRED') {
    expired = true
    ui.showToast('房间已空闲过期，请返回大厅', 4000)
    return
  }
  if (code === 'CONTROL_LOST') {
    ui.showToast('此席位已被其他页面接管', 3200)
    return
  }
  if (code === 'STALE_WINDOW') {
    sdk.refresh().catch(() => {})
    return
  }
  if (err?.message) ui.showToast(err.message)
}

async function submitAct(action) {
  if (expired || busy || !latest?.canAct || latest.status !== 'active') return
  busy = true
  ui.render(latest, { online, busy })
  const id = crypto.randomUUID()
  const win = latest.window
  try {
    await sdk.act(action, win, id)
  } catch (err) {
    if (err?.code === 'NETWORK' || err?.code === 'TIMEOUT') {
      await sdk.receipt(id).catch(() => {})
    } else {
      handleError(err)
    }
  } finally {
    busy = false
    await sdk.refresh().catch(() => {})
    if (latest) ui.render(latest, { online, busy })
  }
}

async function submitInput(action) {
  if (expired || !latest?.canAct || latest.status !== 'active') return null
  const id = crypto.randomUUID()
  try {
    return await sdk.input(action, id)
  } catch (err) {
    if (err?.code === 'NETWORK' || err?.code === 'TIMEOUT') {
      // Avoid extra HTTP receipt round-trips for high-frequency draw packets on slow WAN.
      if (action.type === 'draw' || action.type === 'whisperChunk') return null
      return await sdk.receipt(id).catch(() => null)
    }
    handleError(err)
    return null
  }
}

async function flushWhisperDraft() {
  if (uploadingDraft || !pendingDraft) return
  if (!latest || latest.data.phase !== 'whisper' || latest.data.whisper?.subphase !== 'draw') {
    pendingDraft = null
    return
  }
  const job = pendingDraft
  pendingDraft = null
  uploadingDraft = true
  try {
    const raw = packOpsJson(job.ops)
    const total = Math.max(1, Math.ceil(raw.length / CHUNK_SIZE))
    if (total > 16) {
      ui.showToast('画作已接近上限，请适当精简笔触')
      return
    }
    for (let index = 0; index < total; index++) {
      const data = raw.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE)
      await submitInput({
        type: 'whisperChunk',
        step: job.step,
        rev: job.rev,
        index,
        total,
        data,
      })
    }
  } finally {
    uploadingDraft = false
    if (pendingDraft) flushWhisperDraft()
  }
}

function collectSelectedCustomWords() {
  const chosen = cachedPacks.filter((p) => selectedPackSlots.includes(p.slot))
  const words = []
  for (const p of chosen) {
    for (const w of p.words) {
      if (words.length >= 260) break
      words.push({ w: w.w, ...(w.alias?.length ? { alias: w.alias } : {}) })
    }
  }
  const label = chosen.map((p) => p.name).join(' / ').slice(0, 40)
  return { words, label }
}

async function loadSavedPacks() {
  try {
    const { slots } = await sdk.list()
    const valid = slots.filter((s) => PACK_SLOTS.includes(s.slot))
    const loaded = []
    for (const item of valid) {
      const res = await sdk.read(item.slot)
      const d = res?.data
      if (d && d.schemaVersion === 1 && Array.isArray(d.words)) {
        loaded.push({
          slot: item.slot,
          revision: res.revision,
          name: String(d.name || item.slot).slice(0, 24),
          words: d.words
            .filter((x) => x && typeof x.w === 'string' && x.w.trim())
            .map((x) => ({
              w: x.w.trim().slice(0, 20),
              alias: Array.isArray(x.alias) ? x.alias.map((a) => String(a).trim().slice(0, 20)).filter(Boolean) : [],
            })),
        })
      }
    }
    cachedPacks = loaded
    selectedPackSlots = selectedPackSlots.filter((s) => cachedPacks.some((p) => p.slot === s))
  } catch (err) {
    handleError(err)
  }
}

async function openWordPackManager() {
  if (!latest || latest.me.seat === null) return ui.showToast('观众无法访问个人存档词包')
  await loadSavedPacks()
  const canAttach = latest.data.phase === 'setup' && latest.me.seat === latest.data.leader && latest.canAct

  const reopen = () =>
    ui.openPacksModal({
      packs: cachedPacks,
      selectedSlots: selectedPackSlots,
      canAttach,
      async onSave(slot, name, words) {
        let targetSlot = slot
        if (!targetSlot) {
          targetSlot = PACK_SLOTS.find((s) => !cachedPacks.some((p) => p.slot === s))
          if (!targetSlot) return ui.showToast('最多保存 14 个词包，请先删除旧词包')
        }
        const payload = { schemaVersion: 1, name, updatedAt: Date.now(), words }
        try {
          const current = await sdk.read(targetSlot)
          await sdk.write(targetSlot, current.revision, payload)
          ui.showToast('词包已保存到个人存档')
          await loadSavedPacks()
          reopen()
        } catch (err) {
          if (err?.code === 'SAVE_CHANGED') {
            ui.showToast('存档已在其他窗口更新，请重新查看后保存')
            await loadSavedPacks()
            reopen()
          } else {
            handleError(err)
          }
        }
      },
      async onDelete(slot) {
        try {
          const current = await sdk.read(slot)
          if (current.revision > 0) await sdk.remove(slot, current.revision)
          ui.showToast('已删除词包')
          await loadSavedPacks()
          reopen()
        } catch (err) {
          handleError(err)
        }
      },
      onApplySelection(nextSlots) {
        selectedPackSlots = nextSlots
        if (latest?.data.phase === 'setup' && latest.me.seat === latest.data.leader) {
          const { words, label } = collectSelectedCustomWords()
          const cfg = latest.data.config
          const categories =
            words.length === 0 && cfg.categories.length === 0
              ? ['daily', 'animal', 'food', 'job', 'action', 'place', 'fantasy', 'idiom']
              : cfg.categories
          submitAct({
            type: 'config',
            mode: cfg.mode,
            rounds: cfg.rounds,
            drawSec: cfg.drawSec,
            guessSec: cfg.guessSec,
            promptMode: cfg.promptMode,
            chainMode: cfg.chainMode,
            difficulty: cfg.difficulty,
            categories,
            customCount: words.length,
            customLabel: label,
          })
        }
      },
    })

  reopen()
}

// Keyboard shortcuts when drawing
window.addEventListener('keydown', (e) => {
  if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return
  const b = ui.getBoard()
  if (!b || !latest?.canAct) return
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault()
    if (latest.data.phase === 'stage') submitInput({ type: 'undo' })
    else if (latest.data.phase === 'whisper') b.localUndo()
    return
  }
  const map = { b: 'p', e: 'e', g: 'b', l: 'l', r: 'r', o: 'o' }
  const tool = map[e.key.toLowerCase()]
  if (tool) b.setTool(tool)
})

window.addEventListener('beforeunload', () => {
  clearTimeout(draftTimer)
  fx.destroy()
  sdk.close()
})
