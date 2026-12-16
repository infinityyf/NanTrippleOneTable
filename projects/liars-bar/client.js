// Main browser client for 《骗子酒馆》 (projects/liars-bar):
// NanTrippleOne SDK v1 + realtime:1 + voice:1 + heavy-vintage WebGL2 3D tavern.
import { connect } from './sdk/client.js'
import host from '/config.js'
import { createRenderer } from './gl.js'
import { createSceneState, buildFrame, pickHandCard, mapSeatSlots } from './scene.js'
import { createSound } from './sound.js'
import {
  $,
  renderRoster,
  renderHeader,
  renderActionBar,
  renderVoiceButton,
  renderChat,
  renderSetupModal,
  renderHelpModal,
  renderVictoryModal,
  hideModal,
  positionSeatPlates,
} from './ui.js'

const canvas = $('#canvas')
const sound = createSound()
const sceneState = createSceneState()

let renderer = null
let session = null
let view = null
let online = true
let busyAction = false
let voiceState = { status: 'off', canSpeak: false, transmitting: false, receiving: false }
let showHelp = false
let selected = new Set()
let hoverCard = -1
let grainMode = 2 // 2=重胶片(默认), 1=标准, 0=轻
const GRAIN_VALS = [0.35, 0.70, 1.0]
const GRAIN_LABELS = ['胶片·轻', '胶片·标', '胶片·重']

// Personal profile saved via SDK personal save slot
let saveRev = 0
let profile = { schemaVersion: 1, character: 0, grainMode: 2, games: 0, wins: 0 }
let finishedSaved = false

// First-person camera look + eerie head tilt
let camYaw = 0, camPitch = 0, camTilt = 0
let targetYaw = 0, targetPitch = 0, targetTilt = 0
let dragging = false, dragMoved = false, downX = 0, downY = 0, dragX = 0, dragY = 0
let lastLookSentAt = -Infinity, lastSentYaw = 0, lastSentPitch = 0, lastSentTilt = 0
let lastManualAt = -Infinity, touchHintDone = false, touchHintTimer = null
let userInteracted = false, tiltResetTimer = null
let selfEmote = { kind: '', startT: -10 }
let lastEmoteSentAt = -Infinity
const seenEmoteAt = new Map()
const buzz = (p) => { if (userInteracted) try { navigator.vibrate?.(p) } catch {} }
const isCompactMobile = () => Math.min(window.innerWidth, window.innerHeight) <= 520

// Event sound tracking
let prevRound = 0, prevPlaySeq = 0, prevRevealSeq = 0, prevRouletteSeq = 0, lastHeartT = 0
let noticeText = '', noticeTimer = null

const canAct = () => Boolean(online && session?.canAct && session.status === 'active')
const isSpectator = () => Boolean(!session?.me?.seat)

function flash(msg) {
  noticeText = msg
  updateStatus()
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => {
    noticeText = ''
    updateStatus()
  }, 2600)
}

function updateStatus() {
  const pill = $('#status')
  const msg = !online
    ? '重连中…'
    : session?.status === 'aborted'
      ? '对局已中止'
      : noticeText ||
        (session?.status === 'active' && isSpectator()
          ? '旁观中'
          : session?.status === 'active' && !canAct()
            ? '只读视图'
            : '')
  pill.hidden = !msg
  pill.textContent = msg
}

const QUICK_TEXT = [
  '这手全是真货，信不信由你。',
  '你手在抖，别装了。',
  '敢掀我的牌？掂量好弹巢。',
  '这把很稳，轮到你表演了。',
  '眼神躲什么？看着我说话。',
  '赌命的时候，别眨眼。',
]

const chatLanded = (data, afterId, expectedText) => {
  const seat = session?.me?.seat
  if (!Array.isArray(data?.chat) || seat == null) return false
  return data.chat.some((c) => c.id > afterId && c.seat === seat && c.text === expectedText)
}

async function sendAction(act, silent = false, showErr = false) {
  if (!canAct()) {
    if (showErr) flash('当前无法操作')
    return false
  }
  if (!silent) {
    if (busyAction) return false
    busyAction = true
    syncUi()
  }
  const cmdId = crypto.randomUUID()
  const useAct = view?.phase === 'setup' || view?.phase === 'finished' || act.type === 'launch' || session.game.realtime !== 1
  const prevChatId = act.type === 'chat' && view?.chat?.length ? view.chat[view.chat.length - 1].id : 0
  const expectedChatText = act.type === 'chat'
    ? (act.quick !== undefined ? QUICK_TEXT[act.quick] : (act.text ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80))
    : ''
  try {
    if (useAct) {
      await sdk.act(act, session.window, cmdId)
    } else {
      await sdk.input(act, cmdId)
    }
    return true
  } catch (err) {
    if (err.code === 'ROOM_EXPIRED') {
      flash('房间已空闲过期，正在返回大厅')
      return false
    }
    if (err.code === 'NETWORK' || err.code === 'TIMEOUT') {
      let confirmed = false
      if (!silent || showErr) {
        try {
          const rc = await sdk.receipt(cmdId)
          confirmed = rc?.commandId === cmdId
        } catch {}
      }
      if (confirmed) {
        let refreshed = null
        try {
          refreshed = await sdk.refresh()
          acceptView(refreshed)
        } catch {}
        if (act.type === 'chat') {
          if (chatLanded(refreshed?.data ?? view, prevChatId, expectedChatText)) return true
          if (showErr) flash(refreshed ? '发言过于频繁或未送达，请重试' : '网络波动，请重试')
          return false
        }
        return true
      }
      if (showErr) flash('网络波动，请重试')
    } else if (!silent || showErr) {
      flash(err.message || '操作未生效')
    }
    if (!silent) {
      try { acceptView(await sdk.refresh()) } catch {}
    }
    return false
  } finally {
    if (!silent) {
      busyAction = false
      syncUi()
    }
  }
}

let lastChatSentAt = -Infinity
async function sendChat(payload) {
  sound.unlock()
  if (!view?.canChat) {
    flash('已出局，本局仅可旁听')
    return false
  }
  const now = performance.now()
  const mySeat = session?.me?.seat
  const lastMine = Array.isArray(view.chat)
    ? [...view.chat].reverse().find((c) => c.seat === mySeat)
    : null
  const serverCool = lastMine && lastMine.at <= view.elapsed && view.elapsed - lastMine.at < 450
  if ((now - lastChatSentAt < 480 || serverCool) && view.phase !== 'setup' && view.phase !== 'finished') {
    flash('发言稍快，请稍候再试')
    return false
  }
  lastChatSentAt = now
  return sendAction({ type: 'chat', ...payload }, true, true)
}

async function loadProfile() {
  try {
    const res = await sdk.read('profile')
    saveRev = res.revision
    if (res.data && typeof res.data === 'object' && res.data.schemaVersion === 1) {
      profile = { ...profile, ...res.data }
      if ([0, 1, 2].includes(profile.grainMode)) {
        grainMode = profile.grainMode
        $('#grain-label').textContent = GRAIN_LABELS[grainMode]
      }
    }
  } catch {}
}

async function persistProfile() {
  if (!canAct() || isSpectator()) return
  try {
    const res = await sdk.write('profile', saveRev, profile)
    saveRev = res.revision
  } catch (err) {
    if (err.code === 'SAVE_CHANGED') {
      try {
        const latest = await sdk.read('profile')
        saveRev = latest.revision
        const res = await sdk.write('profile', saveRev, profile)
        saveRev = res.revision
      } catch {}
    }
  }
}

function toggleCard(idx) {
  if (!view || !canAct() || isSpectator() || view.phase === 'setup' || view.phase === 'finished') return
  const me = view.players.find((p) => p.seat === session?.me?.seat)
  if (!me?.alive) return
  if (view.phase === 'turn' && view.turnSeat === session?.me?.seat && view.mustCall) return
  if (idx < 0 || idx >= view.myHand.length) return
  sound.unlock()
  const card = view.myHand[idx]
  const isSpecial = card === 'D' || card === 'M' || card === 'C'
  if (selected.has(idx)) {
    selected.delete(idx)
  } else {
    if (isSpecial) {
      selected.clear()
      selected.add(idx)
    } else {
      for (const s of [...selected]) {
        const sc = view.myHand[s]
        if (sc === 'D' || sc === 'M' || sc === 'C') selected.delete(s)
      }
      if (selected.size >= 3) {
        flash('最多选 3 张')
        return
      }
      selected.add(idx)
    }
  }
  sound.cardSelect()
  buzz(12)
  syncUi()
}

async function submitPlay() {
  if (!selected.size || busyAction) return
  if (!view || view.phase !== 'turn' || view.turnSeat !== session?.me?.seat || view.mustCall) return
  sound.unlock()
  const indices = [...selected].sort((a, b) => a - b)
  const ok = await sendAction({ type: 'play', indices })
  if (ok) { selected.clear(); syncUi() }
}

async function submitCall() {
  if (busyAction || !view || view.phase !== 'turn' || view.turnSeat !== session?.me?.seat || !view.lastPlay) return
  sound.unlock()
  const ok = await sendAction({ type: 'call' })
  if (ok) { selected.clear(); syncUi() }
}

async function submitPull(targetSeat) {
  if (busyAction || !view || view.phase !== 'roulette_aim') return
  sound.unlock()
  await sendAction(targetSeat ? { type: 'pull', targetSeat } : { type: 'pull' })
}

function triggerEventSounds(v) {
  if (v.round > prevRound) {
    prevRound = v.round
    selected.clear()
    sound.deal()
  }
  if (v.lastPlay && v.lastPlay.seq !== prevPlaySeq) {
    prevPlaySeq = v.lastPlay.seq
    sound.cardPlay(v.lastPlay.count)
  }
  if (v.reveal && v.reveal.seq !== prevRevealSeq) {
    prevRevealSeq = v.reveal.seq
    if (v.reveal.outcome === 'devil') sound.devilCurse()
    else sound.callLiar()
  }
  if (v.roulette && v.roulette.seq !== prevRouletteSeq) {
    prevRouletteSeq = v.roulette.seq
    if (v.roulette.outcome === 'aiming' && !v.roulette.needsTarget) sound.spinCylinder()
    else if (v.roulette.outcome === 'click') { sound.dryClick(); buzz(35) }
    else if (v.roulette.outcome === 'bang') { sound.gunshot(); buzz([55, 30, 100]) }
  }
  if (v.phase === 'setup') { seenEmoteAt.clear(); lastEmoteSentAt = -Infinity; lastChatSentAt = -Infinity }
  for (const p of v.players ?? []) {
    if (p.emote && p.emoteAt > (seenEmoteAt.get(p.seat) ?? -1)) {
      seenEmoteAt.set(p.seat, p.emoteAt)
      if (p.seat === session?.me?.seat) {
        selfEmote = { kind: p.emote, startT: performance.now() / 1000 }
        if (p.emote === 'knock') { sound.knock(); buzz([18, 80, 18]) } else buzz(10)
      } else if (p.emote === 'knock') {
        sound.knock()
      }
    }
  }
}

function glanceAtSeat(seat) {
  if (!view || isSpectator()) return
  const slot = mapSeatSlots(view.players, session?.me?.seat).get(seat)
  targetYaw = slot === 1 ? -0.76 : slot === 3 ? 0.76 : 0
  targetPitch = 0
  lastManualAt = performance.now()
}

function dismissTouchHint() {
  const h = $('#touch-hint')
  if (!h || h.hidden) return
  clearTimeout(touchHintTimer)
  h.classList.add('fade')
  touchHintTimer = setTimeout(() => { h.hidden = true }, 450)
}

function maybeShowTouchHint() {
  if (touchHintDone || !isCompactMobile() || !view || view.phase !== 'turn') return
  touchHintDone = true
  const h = $('#touch-hint')
  if (!h) return
  h.classList.remove('fade')
  h.hidden = false
  clearTimeout(touchHintTimer)
  touchHintTimer = setTimeout(dismissTouchHint, 4500)
}

function syncUi() {
  if (!view || !session) return
  renderRoster(session, view, glanceAtSeat)
  renderHeader(session, view)
  renderActionBar({
    session,
    view,
    canAct: canAct(),
    busy: busyAction,
    selected,
    onPlay: submitPlay,
    onCall: submitCall,
    onPull: submitPull,
  })
  maybeShowTouchHint()
  renderVoiceButton(voiceState)
  renderChat(session, view, (quickIdx) => {
    sendChat({ quick: quickIdx })
  })
  updateStatus()

  if (showHelp) {
    renderHelpModal(() => {
      showHelp = false
      hideModal()
      syncUi()
    })
  } else if (view.phase === 'setup') {
    renderSetupModal({
      session,
      view,
      canAct: canAct(),
      busy: busyAction,
      onConfigure: (mode) => {
        sound.unlock()
        sendAction({ type: 'configure', mode, turnSec: view.turnSec })
      },
      onAvatar: (character) => {
        sound.unlock()
        profile.character = character
        persistProfile()
        sendAction({ type: 'avatar', character })
      },
      onLaunch: () => {
        sound.unlock()
        sendAction({ type: 'launch' })
      },
    })
  } else if (view.phase === 'finished') {
    if (!finishedSaved && !isSpectator()) {
      finishedSaved = true
      profile.games += 1
      if (view.winnerSeat === session.me.seat) {
        profile.wins += 1
        sound.victory()
      }
      persistProfile()
    }
    renderVictoryModal(session, view, profile, () => sdk.back().catch(() => {}))
  } else {
    hideModal()
  }
}

function acceptView(next) {
  session = next
  view = next.data
  // Prune invalid selected card indices on snapshot replacement
  for (const idx of [...selected]) {
    if (idx >= (view?.myHand?.length ?? 0)) selected.delete(idx)
  }
  if (view.phase === 'setup') finishedSaved = false
  triggerEventSounds(view)
  syncUi()
}

// --- SDK Connection (v1 + Voice) ---
const sdk = connect({
  host,
  onView: acceptView,
  onVoice(vs) {
    voiceState = vs
    sound.setVoiceDucking(vs.receiving)
    renderVoiceButton(vs)
  },
  onStatus(ok) {
    online = ok
    updateStatus()
    syncUi()
  },
})

sdk.connected.then(() => {
  loadProfile()
}).catch(() => {
  flash('无法连接宿主，请刷新重试')
})

// --- Button & Keyboard Bindings ---
$('#btn-voice').onclick = async () => {
  sound.unlock()
  if (session?.game?.voice !== 1) {
    flash('语音未启用，请使用暗语')
    return
  }
  try {
    const res = await sdk.openVoice()
    if (!res?.ok) flash('语音面板暂不可用')
  } catch {
    flash('语音面板暂不可用')
  }
}

$('#btn-grain').onclick = () => {
  grainMode = (grainMode + 1) % 3
  $('#grain-label').textContent = GRAIN_LABELS[grainMode]
  profile.grainMode = grainMode
  persistProfile()
}

$('#btn-mute').onclick = () => {
  const next = !sound.isMuted()
  sound.setMuted(next)
  $('#btn-mute').classList.toggle('is-muted', next)
}

$('#btn-help').onclick = () => {
  closePopovers()
  showHelp = !showHelp
  if (!showHelp) hideModal()
  syncUi()
}

$('#btn-back').onclick = () => { closePopovers(); sdk.back().catch(() => {}) }

const closePopovers = () => {
  $('#chat-drawer').hidden = true
  $('#tilt-pad').classList.remove('open')
  $('#btn-emote-toggle').setAttribute('aria-expanded', 'false')
  $('#hud-tools').classList.remove('open')
  $('#btn-menu').setAttribute('aria-expanded', 'false')
}

$('#btn-menu').onclick = () => {
  const m = $('#hud-tools')
  const open = !m.classList.contains('open')
  closePopovers()
  m.classList.toggle('open', open)
  $('#btn-menu').setAttribute('aria-expanded', String(open))
}

$('#btn-chat-toggle').onclick = () => {
  const d = $('#chat-drawer')
  const open = d.hidden
  closePopovers()
  d.hidden = !open
}

$('#btn-emote-toggle').onclick = () => {
  const pad = $('#tilt-pad')
  const open = !pad.classList.contains('open')
  closePopovers()
  pad.classList.toggle('open', open)
  $('#btn-emote-toggle').setAttribute('aria-expanded', String(open))
}

$('#chat-drawer').addEventListener('pointerdown', (e) => e.stopPropagation())
$('#chat-form').onsubmit = async (e) => {
  e.preventDefault()
  const inp = $('#chat-input')
  const raw = inp.value
  const txt = raw.trim()
  if (!txt) return
  const ok = await sendChat({ text: txt })
  if (ok && inp.value === raw) inp.value = ''
}

const triggerEmote = (kind) => {
  userInteracted = true
  sound.unlock()
  closePopovers()
  if (!view || view.phase === 'setup' || view.phase === 'finished') return
  const me = view.players.find((p) => p.seat === session?.me?.seat)
  if (!me?.alive) { flash('已出局，无法做姿态'); return }
  const now = performance.now()
  if (now - lastEmoteSentAt < 950 || (me.emote && view.elapsed - me.emoteAt < 900)) return
  lastEmoteSentAt = now
  sendAction({ type: 'emote', kind }, true, true)
}

const holdTilt = (btn, val) => {
  let downAt = 0
  const clearAll = () => {
    clearTimeout(tiltResetTimer)
    targetTilt = 0
    $('#btn-tilt-l').classList.remove('pressed')
    $('#btn-tilt-r').classList.remove('pressed')
  }
  btn.onpointerdown = (e) => {
    userInteracted = true
    sound.unlock()
    downAt = performance.now()
    clearTimeout(tiltResetTimer)
    if (isCompactMobile() && Math.abs(targetTilt - val) < 0.05) {
      clearAll()
      closePopovers()
      return
    }
    $('#btn-tilt-l').classList.toggle('pressed', val < 0)
    $('#btn-tilt-r').classList.toggle('pressed', val > 0)
    targetTilt = val
    try { btn.setPointerCapture(e.pointerId) } catch {}
  }
  btn.onpointerup = () => {
    if (isCompactMobile() && performance.now() - downAt < 380 && Math.abs(targetTilt - val) < 0.05) {
      closePopovers()
      tiltResetTimer = setTimeout(clearAll, 2400)
    } else {
      clearAll()
    }
  }
  btn.onpointercancel = clearAll
}
holdTilt($('#btn-tilt-l'), -0.40)
holdTilt($('#btn-tilt-r'), 0.40)
$('#btn-emote-lean').onclick = () => triggerEmote('lean')
$('#btn-emote-nod').onclick = () => triggerEmote('nod')
$('#btn-emote-shake').onclick = () => triggerEmote('shake')
$('#btn-emote-knock').onclick = () => triggerEmote('knock')

// Pointer look-around (8px deadzone prevents camera wobble when clicking 3D hand cards!)
function canvasNdc(e) {
  const r = canvas.getBoundingClientRect()
  return [((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1)]
}

window.addEventListener('pointerdown', () => { userInteracted = true }, { passive: true })
window.addEventListener('keydown', () => { userInteracted = true }, { passive: true })

canvas.addEventListener('pointerdown', (e) => {
  sound.unlock()
  closePopovers()
  dismissTouchHint()
  dragging = true
  dragMoved = false
  downX = dragX = e.clientX
  downY = dragY = e.clientY
  try { canvas.setPointerCapture(e.pointerId) } catch {}
})

canvas.addEventListener('pointermove', (e) => {
  if (dragging) {
    if (!dragMoved && Math.hypot(e.clientX - downX, e.clientY - downY) > 8) {
      dragMoved = true
      dragX = e.clientX
      dragY = e.clientY
      canvas.classList.add('dragging')
    }
    if (dragMoved) {
      const dx = e.clientX - dragX
      const dy = e.clientY - dragY
      dragX = e.clientX
      dragY = e.clientY
      targetYaw = Math.max(-1.25, Math.min(1.25, targetYaw + dx * 0.0055))
      targetPitch = Math.max(-0.48, Math.min(0.38, targetPitch - dy * 0.0045))
      lastManualAt = performance.now()
    }
  } else {
    const [nx, ny] = canvasNdc(e)
    hoverCard = pickHandCard(sceneState, nx, ny)
    canvas.classList.toggle('pointing', hoverCard >= 0)
  }
})

const endCanvasDrag = (e, allowClick) => {
  canvas.classList.remove('dragging')
  if (allowClick && dragging && !dragMoved) {
    const [nx, ny] = canvasNdc(e)
    const hit = pickHandCard(sceneState, nx, ny)
    if (hit >= 0) toggleCard(hit)
  }
  dragging = false
}
canvas.addEventListener('pointerup', (e) => endCanvasDrag(e, true))
canvas.addEventListener('pointercancel', (e) => endCanvasDrag(e, false))

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (showHelp) { showHelp = false; hideModal(); syncUi() }
    else closePopovers()
    return
  }
  if (document.activeElement?.tagName === 'INPUT') return
  const k = e.key.toLowerCase()
  if (k === 'q') targetTilt = -0.40
  else if (k === 'e') targetTilt = 0.40
  else if (k >= '1' && k <= '5') toggleCard(Number(k) - 1)
  else if (k === ' ') { e.preventDefault(); submitPlay() }
  else if (k === 'l') submitCall()
  else if (k === 'r') submitPull()
})
window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase()
  if (k === 'q' || k === 'e') targetTilt = 0
})

window.addEventListener('beforeunload', () => sdk.close())

// --- Main 60fps WebGL2 Render & Throttled Look-Sync Loop ---
createRenderer(canvas).then((r) => {
  renderer = r
  let lastT = performance.now()
  function loop(now) {
    const dt = Math.min(0.05, (now - lastT) / 1000)
    lastT = now
    const time = now / 1000

    const smooth = Math.min(1, dt * 11)
    camYaw += (targetYaw - camYaw) * smooth
    camPitch += (targetPitch - camPitch) * smooth
    camTilt += (targetTilt - camTilt) * smooth

    // Throttled live head-gaze & eerie tilt sync to server (realtime:1)
    if (view && view.phase !== 'setup' && view.phase !== 'finished' && canAct() && !isSpectator()) {
      const me = view.players.find((p) => p.seat === session.me.seat)
      if (me?.alive && now - lastLookSentAt > 140) {
        if (
          Math.abs(camYaw - lastSentYaw) > 0.04 ||
          Math.abs(camPitch - lastSentPitch) > 0.04 ||
          Math.abs(camTilt - lastSentTilt) > 0.04
        ) {
          lastLookSentAt = now
          lastSentYaw = camYaw
          lastSentPitch = camPitch
          lastSentTilt = camTilt
          sendAction({ type: 'look', yaw: camYaw, pitch: camPitch, tilt: camTilt }, true)
        }
      }
      // Subtle heartbeat audio when aiming revolver at self
      if (view.phase === 'roulette_aim' && view.roulette?.actorSeat === session.me.seat && now - lastHeartT > 850) {
        lastHeartT = now
        sound.heartbeat()
      }
    }

    const frame = buildFrame({
      scene: sceneState,
      rigs: renderer.rigs,
      view,
      mySeat: session?.me?.seat ?? null,
      time,
      dt,
      aspect: Math.max(0.4, canvas.clientWidth / Math.max(1, canvas.clientHeight)),
      viewH: canvas.clientHeight,
      camYaw,
      camPitch,
      camTilt,
      selfEmote,
      userIdle: !dragging && now - lastManualAt > 4000,
      selectedCards: selected,
      hoverCard,
      grainLevel: GRAIN_VALS[grainMode],
      isSpectator: isSpectator(),
    })
    renderer.renderFrame(frame)
    positionSeatPlates(sceneState.seatAnchors, canvas.clientWidth, canvas.clientHeight)
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
}).catch((err) => {
  flash('WebGL2 初始化失败：' + err.message)
})
