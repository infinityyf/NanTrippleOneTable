// Stable-DOM Option-1 Diegetic HUD & Skeuomorphic Setup Ledger for 《骗子酒馆》
import { CHAR_NAMES, CHAR_KEYS } from './scene.js'
import { asset, hasAsset } from './sdk/resources.js'

const QUICK_LINES = ['全是真货。', '你手在抖。', '敢掀就来。', '轮到你了。', '别躲眼神。', '别眨眼。']

export const MODE_META = {
  classic: { short: '经典', name: '经典', desc: 'Q / K / A + ★' },
  devil: { short: '恶魔', name: '恶魔', desc: '单出 · 全桌受罚' },
  chaos: { short: '混沌', name: '混沌', desc: '大师双发 · 混沌指人' },
}
const TABLE_NAMES = { Q: '皇后桌', K: '国王桌', A: '王牌桌' }
const SHORT_CARD = { Q: 'Q', K: 'K', A: 'A', J: '★', D: '魔', M: '师', C: '混' }
const EMOTE_TAGS = { lean: '前倾', nod: '点头', shake: '摇头', knock: '敲桌' }
let lastChatId = 0
let chatToastTimer = null

export const $ = (sel) => document.querySelector(sel)
export function el(tag, cls, text) {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text !== undefined) n.textContent = text
  return n
}

export function seatDisplayName(session, seat) {
  const p = session?.players?.find((x) => x.seat === seat)
  return p ? p.name : `${seat}号`
}

let rosterKey = ''
const rosterRows = new Map()
let plateKey = ''
const plateNodes = new Map()
let selfRefs = null
let actKey = ''
let actRefs = {}
let modalKey = ''
let setupRefs = {}

const SVG_NS = 'http://www.w3.org/2000/svg'
const CYL_PTS = [[10, 4.8], [14.5, 7.4], [14.5, 12.6], [10, 15.2], [5.5, 12.6], [5.5, 7.4]]
function svgEl(t, a) {
  const n = document.createElementNS(SVG_NS, t)
  for (const [k, v] of Object.entries(a)) n.setAttribute(k, String(v))
  return n
}
function makeCylinder() {
  const s = svgEl('svg', { class: 'cyl', viewBox: '0 0 20 20' })
  s.append(svgEl('circle', { class: 'cyl-body', cx: 10, cy: 10, r: 8.6 }), svgEl('circle', { class: 'cyl-pin', cx: 10, cy: 10, r: 1.5 }))
  const holes = CYL_PTS.map(([cx, cy]) => {
    const h = svgEl('circle', { class: 'cyl-h', cx, cy, r: 2.05 })
    s.append(h)
    return h
  })
  return { svg: s, holes }
}
function makeCardIcon() {
  const s = svgEl('svg', { class: 'card-ic', viewBox: '0 0 22 22', fill: 'none' })
  s.append(
    svgEl('rect', { x: 2.5, y: 4, width: 10, height: 14, rx: 1.5, fill: '#2a2117', stroke: '#b8904e', 'stroke-width': 1.1, transform: 'rotate(-10 7.5 11)' }),
    svgEl('rect', { x: 8.5, y: 3.5, width: 10.5, height: 14.5, rx: 1.5, fill: '#362a1c', stroke: '#e8c27a', 'stroke-width': 1.2, transform: 'rotate(7 13.5 10.5)' }),
    svgEl('circle', { cx: 13.7, cy: 10.8, r: 2.1, stroke: '#cfa35b', 'stroke-width': 0.9 }),
  )
  return s
}

export function renderRoster(session, view, onGlance) {
  if (!view) return
  const mySeat = session?.me?.seat
  const inGame = view.phase !== 'setup' && view.phase !== 'finished'
  const claim = view.lastPlay && (view.phase === 'turn' || view.phase === 'reveal') ? view.lastPlay : null

  // 1) Top-Left Minimal Self Status (Desktop)
  const sb = $('#self-badge')
  const me = mySeat ? view.players.find((p) => p.seat === mySeat) : null
  if (inGame && me) {
    sb.hidden = false
    if (!selfRefs) {
      sb.replaceChildren()
      const dot = el('i', 'self-dot')
      const txt = el('span', '', '你 ·')
      const cnt = el('span', 'self-cnt')
      const { svg: ch, holes: dots } = makeCylinder()
      sb.append(dot, txt, cnt, ch)
      selfRefs = { cnt, ch, dots }
    }
    sb.classList.toggle('active', view.phase === 'turn' && view.turnSeat === mySeat)
    sb.classList.toggle('dead', !me.alive)
    const cTxt = me.alive ? `${me.handCount}张` : '出局'
    if (selfRefs.cnt.textContent !== cTxt) selfRefs.cnt.textContent = cTxt
    selfRefs.ch.style.display = me.alive ? '' : 'none'
    if (me.alive) {
      selfRefs.ch.classList.toggle('risk', me.shotsFired >= 4)
      for (let i = 0; i < 6; i++) selfRefs.dots[i].classList.toggle('fired', i < me.shotsFired)
    }
  } else {
    sb.hidden = true
  }

  // 2) Desktop 3D Character-Anchored Diegetic Plates (#seat-plates)
  const pBox = $('#seat-plates')
  const oppList = inGame ? view.players.filter((p) => !mySeat || p.seat !== mySeat) : []
  const pKey = oppList.map((p) => p.seat).join(',')
  if (pKey !== plateKey) {
    plateKey = pKey
    plateNodes.clear()
    pBox.replaceChildren()
    for (const p of oppList) {
      const wrap = el('div', 'seat-plate')
      const nameEl = el('div', 'sp-name')
      const stats = el('div', 'sp-stats')
      const cardIc = makeCardIcon()
      const cntEl = el('span', 'sp-cnt')
      const { svg: ch, holes: dots } = makeCylinder()
      const deadEl = el('span', 'sp-dead', '出局')
      stats.append(cardIc, cntEl, ch, deadEl)
      const claimEl = el('div', 'sp-claim')
      claimEl.hidden = true
      wrap.append(nameEl, stats, claimEl)
      pBox.append(wrap)
      plateNodes.set(p.seat, { wrap, nameEl, cardIc, cntEl, ch, dots, deadEl, claimEl, lastSeq: 0 })
    }
  }
  for (const p of oppList) {
    const r = plateNodes.get(p.seat)
    if (!r) continue
    r.wrap.classList.toggle('active', view.phase === 'turn' && view.turnSeat === p.seat)
    r.wrap.classList.toggle('dead', !p.alive)
    const nm = seatDisplayName(session, p.seat) + (p.alive && p.emote && EMOTE_TAGS[p.emote] ? ` · ${EMOTE_TAGS[p.emote]}` : '')
    if (r.nameEl.textContent !== nm) r.nameEl.textContent = nm
    r.cardIc.style.display = p.alive ? '' : 'none'
    r.cntEl.hidden = !p.alive
    r.ch.style.display = p.alive ? '' : 'none'
    r.deadEl.hidden = p.alive
    if (p.alive) {
      const cTxt = String(p.handCount)
      if (r.cntEl.textContent !== cTxt) r.cntEl.textContent = cTxt
      r.ch.classList.toggle('risk', p.shotsFired >= 4)
      for (let i = 0; i < 6; i++) r.dots[i].classList.toggle('fired', i < p.shotsFired)
    }
    const isClaimer = Boolean(claim && claim.seat === p.seat)
    r.claimEl.hidden = !isClaimer
    if (isClaimer) {
      const ct = `宣称 ${claim.count}×${claim.claimedCard}`
      if (r.claimEl.textContent !== ct) r.claimEl.textContent = ct
      if (r.lastSeq !== claim.seq) {
        r.lastSeq = claim.seq
        r.claimEl.style.animation = 'none'
        void r.claimEl.offsetWidth
        r.claimEl.style.animation = ''
      }
    }
  }

  // 3) Mobile-Only 2x2 Compact Roster (#roster)
  const box = $('#roster')
  const key = view.players.map((p) => p.seat).join(',')
  if (key !== rosterKey) {
    rosterKey = key
    rosterRows.clear()
    box.replaceChildren()
    for (const p of view.players) {
      const row = el('div', 'seat-row')
      row.onclick = () => onGlance?.(p.seat)
      const nameEl = el('span', 'seat-name')
      const meta = el('span', 'seat-meta')
      const claimEl = el('span', 'mob-claim')
      claimEl.hidden = true
      const cntEl = el('span')
      const { svg: ch, holes: dots } = makeCylinder()
      const deadEl = el('span', 'dead-tag', '出局')
      meta.append(claimEl, cntEl, ch, deadEl)
      row.append(nameEl, meta)
      box.append(row)
      rosterRows.set(p.seat, { row, nameEl, claimEl, cntEl, ch, dots, deadEl })
    }
  }
  for (const p of view.players) {
    const r = rosterRows.get(p.seat)
    if (!r) continue
    r.row.classList.toggle('active', view.phase === 'turn' && view.turnSeat === p.seat)
    r.row.classList.toggle('dead', !p.alive)
    r.row.classList.toggle('me', mySeat === p.seat)
    const nm = seatDisplayName(session, p.seat) + (p.alive && p.emote && EMOTE_TAGS[p.emote] ? ` · ${EMOTE_TAGS[p.emote]}` : '')
    if (r.nameEl.textContent !== nm) r.nameEl.textContent = nm
    r.cntEl.hidden = !p.alive
    r.ch.style.display = p.alive ? '' : 'none'
    r.deadEl.hidden = p.alive
    if (p.alive) {
      const cTxt = `${p.handCount}张`
      if (r.cntEl.textContent !== cTxt) r.cntEl.textContent = cTxt
      r.ch.classList.toggle('risk', p.shotsFired >= 4)
      for (let i = 0; i < 6; i++) r.dots[i].classList.toggle('fired', i < p.shotsFired)
    }
    const isClaimer = Boolean(claim && claim.seat === p.seat)
    r.claimEl.hidden = !isClaimer
    if (isClaimer) {
      const ct = `${claim.count}×${claim.claimedCard}`
      if (r.claimEl.textContent !== ct) r.claimEl.textContent = ct
    }
  }
}

export function positionSeatPlates(anchors, vw, vh) {
  for (const [seat, r] of plateNodes) {
    const a = anchors?.get(seat)
    if (!a) {
      r.wrap.style.opacity = '0'
    } else {
      r.wrap.style.opacity = ''
      r.wrap.style.transform = `translate3d(${(a.x * vw).toFixed(1)}px,${(a.y * vh).toFixed(1)}px,0) translate(-50%,-50%)`
    }
  }
}

export function renderHeader(session, view) {
  if (!view) return
  const badge = $('#table-badge')
  const inGame = view.phase !== 'setup' && view.phase !== 'finished'
  badge.hidden = !inGame

  const m = MODE_META[view.mode] ?? MODE_META.classic
  const modeEl = $('#mode-tag')
  const showMode = view.mode && view.mode !== 'classic'
  modeEl.hidden = !showMode
  if (showMode && modeEl.textContent !== m.short) modeEl.textContent = m.short

  const ms = view.phase === 'turn' ? view.turnLeftMs : view.phaseLeftMs
  const sec = Math.ceil(ms / 1000)
  const rTxt = inGame ? `· ${sec}s` : ''
  const roundEl = $('#round-tag')
  if (roundEl.textContent !== rTxt) roundEl.textContent = rTxt

  const track = $('#turn-track')
  const bar = $('#turn-bar')
  if (bar && track) {
    const isTurn = view.phase === 'turn'
    const totalMs = Math.max(1000, (view.turnSec || 25) * 1000)
    const pct = isTurn ? Math.max(0, Math.min(100, (view.turnLeftMs / totalMs) * 100)) : 100
    bar.style.width = `${pct.toFixed(1)}%`
    bar.classList.toggle('urgent', isTurn && view.turnLeftMs < 5500)
    track.classList.toggle('idle', !isTurn)
  }

  const glyph = view.tableCard ?? '?'
  const gEl = $('#target-glyph')
  if (gEl.textContent !== glyph) gEl.textContent = glyph
  const tTxt = view.tableCard ? TABLE_NAMES[view.tableCard] : '等待开桌'
  const tEl = $('#target-title')
  if (tEl.textContent !== tTxt) tEl.textContent = tTxt

  // Contextual decision line above action buttons ("酒鬼阿猪 宣称 2×A · 桌心 4 张")
  const pcEl = $('#pile-count')
  let pTxt = ''
  let isClaim = false
  if (inGame && view.phase === 'turn') {
    if (view.lastPlay && view.pileCount > 0) {
      pTxt = `${seatDisplayName(session, view.lastPlay.seat)} 宣称 ${view.lastPlay.count}×${view.lastPlay.claimedCard} · 桌心 ${view.pileCount} 张`
      isClaim = true
    } else if (view.turnSeat === session?.me?.seat) {
      pTxt = '轮到你首出 · 点选 1–3 张手牌'
    } else if (view.turnSeat) {
      pTxt = `等待 ${seatDisplayName(session, view.turnSeat)} 出牌…`
    }
  }
  pcEl.hidden = !pTxt
  if (pTxt && pcEl.textContent !== pTxt) pcEl.textContent = pTxt
  pcEl.classList.toggle('claim', isClaim)

  const ban = $('#banner')
  let msg = ''
  let danger = false
  if (view.phase === 'deal') {
    msg = `第 ${view.round} 轮 · ${view.tableCard} ${TABLE_NAMES[view.tableCard]}`
  } else if (view.phase === 'reveal' && view.reveal) {
    const acc = seatDisplayName(session, view.reveal.accuserSeat)
    const def = seatDisplayName(session, view.reveal.accusedSeat)
    const cardsTxt = view.reveal.cards.map((c) => SHORT_CARD[c]).join(' ')
    danger = true
    if (view.reveal.outcome === 'devil') msg = '恶魔牌！全桌受罚'
    else if (view.reveal.outcome === 'chaos') msg = `混沌牌！${def} 指定目标`
    else if (view.reveal.outcome === 'master') msg = `大师牌！${acc} 连扣 2 发`
    else if (view.reveal.outcome === 'liar') msg = `撒谎 · [${cardsTxt}] · ${def} 受罚`
    else msg = `清白 · [${cardsTxt}] · ${acc} 误判`
  } else if (view.phase === 'roulette_aim' && view.roulette) {
    danger = true
    const r = view.roulette
    msg = r.needsTarget
      ? `${seatDisplayName(session, r.chooserSeat)} 指定目标…`
      : `${seatDisplayName(session, r.actorSeat)} · 第 ${r.chamber + 1}/6 发`
  } else if (view.phase === 'roulette_result' && view.roulette) {
    const actor = seatDisplayName(session, view.roulette.actorSeat)
    if (view.roulette.outcome === 'bang') {
      msg = `砰！${actor} 出局`
      danger = true
    } else {
      msg = `咔哒 · ${actor} 存活 (${view.roulette.chamber}/6)`
    }
  } else if (view.phase === 'turn' && view.mustCall && view.turnSeat === session?.me?.seat) {
    msg = '必须掀牌！'
    danger = true
  }
  ban.hidden = !msg
  if (ban.textContent !== msg) ban.textContent = msg
  ban.classList.toggle('danger', danger)
}

function makeActionBtn(cls, label, onClick) {
  const b = el('button', cls)
  b.type = 'button'
  const span = el('span', '', label)
  b.append(span)
  b.onclick = onClick
  return { btn: b, span }
}

export function renderActionBar({ session, view, canAct, busy, selected, onPlay, onCall, onPull }) {
  const btns = $('#action-btns')
  const mySeat = session?.me?.seat
  const me = view?.players?.find((p) => p.seat === mySeat)
  const activePlay = Boolean(view && session && mySeat && me?.alive && canAct && view.phase !== 'setup' && view.phase !== 'finished')

  let nextActKey = 'none'
  let targets = null
  if (activePlay) {
    if (view.phase === 'roulette_aim' && view.roulette?.needsTarget && view.roulette.chooserSeat === mySeat) {
      targets = view.players.filter((p) => p.alive && p.seat !== mySeat)
      nextActKey = 'chaos:' + targets.map((t) => `${t.seat}:${t.shotsFired}`).join(',')
    } else if (view.phase === 'roulette_aim' && !view.roulette?.needsTarget && view.roulette?.actorSeat === mySeat) {
      nextActKey = 'pull'
    } else if (view.phase === 'turn' && view.turnSeat === mySeat) {
      nextActKey = `turn:${view.mustCall ? 1 : 0}:${view.lastPlay ? 1 : 0}`
    } else if (view.phase === 'turn') {
      nextActKey = 'wait'
    }
  }

  if (nextActKey !== actKey) {
    actKey = nextActKey
    actRefs = {}
    btns.replaceChildren()
    if (nextActKey.startsWith('chaos:')) {
      actRefs.chaosBtns = []
      for (const t of targets) {
        const { btn } = makeActionBtn('btn btn-crimson btn-pulse', `指 ${seatDisplayName(session, t.seat)} (${t.shotsFired}/6)`, () => onPull(t.seat))
        btns.append(btn)
        actRefs.chaosBtns.push(btn)
      }
    } else if (nextActKey === 'pull') {
      actRefs.pull = makeActionBtn('btn btn-crimson btn-pulse', '扣扳机', () => onPull())
      btns.append(actRefs.pull.btn)
    } else if (nextActKey.startsWith('turn:')) {
      if (!view.mustCall) {
        actRefs.play = makeActionBtn('btn btn-gold', '选牌', onPlay)
        btns.append(actRefs.play.btn)
      }
      if (view.lastPlay) {
        actRefs.liar = makeActionBtn(`btn btn-crimson${view.mustCall ? ' btn-pulse' : ''}`, '骗子！', onCall)
        btns.append(actRefs.liar.btn)
      }
    } else if (nextActKey === 'wait') {
      actRefs.wait = el('div', 'turn-hint')
      actRefs.wait.hidden = true
      btns.append(actRefs.wait)
    }
  }

  if (actRefs.chaosBtns) {
    for (const b of actRefs.chaosBtns) b.disabled = busy
  } else if (actRefs.pull) {
    const txt = `扣扳机 ${(view.roulette?.chamber ?? 0) + 1}/6`
    if (actRefs.pull.span.textContent !== txt) actRefs.pull.span.textContent = txt
    actRefs.pull.btn.disabled = busy
  } else if (actRefs.play || actRefs.liar) {
    if (actRefs.play) {
      const n = selected.size
      const txt = n > 0 ? `出 ${n}×${view.tableCard}` : '选牌'
      if (actRefs.play.span.textContent !== txt) actRefs.play.span.textContent = txt
      actRefs.play.btn.disabled = n === 0 || busy
    }
    if (actRefs.liar) actRefs.liar.btn.disabled = busy
  } else if (actRefs.wait) {
    const txt = selected.size > 0
      ? `已预选 ${selected.size} 张`
      : view.lastPlay && view.turnSeat
        ? `等待 ${seatDisplayName(session, view.turnSeat)}…`
        : ''
    actRefs.wait.hidden = !txt
    if (txt && actRefs.wait.textContent !== txt) actRefs.wait.textContent = txt
  }
}

export function renderVoiceButton(voiceState) {
  const btn = $('#btn-voice')
  const lbl = $('#voice-label')
  btn.className = 'btn btn-etched btn-voice'
  if (voiceState.status === 'unavailable') {
    btn.classList.add('unavail')
    lbl.textContent = '无语音'
  } else if (voiceState.transmitting) {
    btn.classList.add('ready', 'tx')
    lbl.textContent = '开麦'
  } else if (voiceState.status === 'ready') {
    btn.classList.add('ready')
    if (voiceState.receiving) btn.classList.add('rx')
    lbl.textContent = voiceState.canSpeak ? '语音' : '旁听'
  } else if (voiceState.status === 'connecting' || voiceState.status === 'retry') {
    lbl.textContent = '连接…'
  } else {
    lbl.textContent = '语音'
  }
}

export function renderChat(session, view, onQuick) {
  const log = $('#chat-log')
  const latest = view.chat.at(-1)
  const latestId = latest?.id ?? 0
  const tTxt = view.chat.length ? `暗语 ${view.chat.length}` : '暗语'
  const tBtn = $('#btn-chat-toggle')
  if (tBtn.textContent !== tTxt) tBtn.textContent = tTxt
  const permTxt = view.canChat ? '可发言' : '仅旁听'
  const permEl = $('#chat-perm')
  if (permEl.textContent !== permTxt) permEl.textContent = permTxt
  const inp = $('#chat-input')
  const sendBtn = $('#chat-send')
  const dis = !view.canChat
  if (inp.disabled !== dis) inp.disabled = dis
  if (sendBtn.disabled !== dis) sendBtn.disabled = dis

  if (latestId !== lastChatId || (latestId === 0 && log.childElementCount > 0)) {
    const prevId = lastChatId
    lastChatId = latestId
    log.replaceChildren()
    for (const m of view.chat) {
      const row = el('div', 'chat-item')
      row.append(el('b', '', `${seatDisplayName(session, m.seat)}:`), document.createTextNode(m.text))
      log.append(row)
    }
    log.scrollTop = log.scrollHeight
    if (latest && latestId > prevId && view.phase !== 'setup') {
      const toast = $('#chat-toast')
      if (toast) {
        toast.textContent = `${seatDisplayName(session, latest.seat)}：「${latest.text}」`
        toast.hidden = false
        clearTimeout(chatToastTimer)
        chatToastTimer = setTimeout(() => { toast.hidden = true }, 3400)
      }
    }
  }
  const qBox = $('#quick-lines')
  if (!qBox.childElementCount) {
    QUICK_LINES.forEach((line, idx) => {
      const b = el('button', 'quick-btn', line)
      b.type = 'button'
      b.onclick = () => onQuick(idx)
      qBox.append(b)
    })
  }
  for (const b of qBox.children) if (b.disabled !== dis) b.disabled = dis
}

export function hideModal() {
  const modal = $('#modal')
  if (!modal.hidden) modal.hidden = true
  modalKey = ''
  setupRefs = {}
}

function makeModeEmblem(mKey) {
  const s = svgEl('svg', { class: 'mode-ic', viewBox: '0 0 28 28', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })
  if (mKey === 'classic') {
    s.append(svgEl('path', { d: 'M4 20h20l-2-10-4.5 4.2L14 7l-3.5 7.2L6 10zM6 23h16' }))
  } else if (mKey === 'devil') {
    s.append(svgEl('path', { d: 'M7 11C5 6.5 7.5 4 9.5 6.5c1 1.2 1.2 2.5 1.5 3.5h6c.3-1 .5-2.3 1.5-3.5C20.5 4 23 6.5 21 11c1.2 2.2 1 6.5-1.5 9.5-1.6 1.9-3.6 3-5.5 3s-3.9-1.1-5.5-3C6 17.5 5.8 13.2 7 11z' }),
      svgEl('path', { d: 'M10.5 15l2 1.2M17.5 15l-2 1.2' }))
  } else {
    s.append(svgEl('circle', { cx: 14, cy: 14, r: 9.5 }), svgEl('circle', { cx: 14, cy: 14, r: 2 }),
      svgEl('path', { d: 'M14 4.5v4M14 19.5v4M4.5 14h4M19.5 14h4M7.3 7.3l2.8 2.8M17.9 17.9l2.8 2.8M20.7 7.3l-2.8 2.8M10.1 17.9l-2.8 2.8' }))
  }
  return s
}

export function renderSetupModal({ session, view, canAct, busy, onConfigure, onAvatar, onLaunch }) {
  const modal = $('#modal')
  const isLeader = session?.me?.seat === view.leader && canAct
  const myPlayer = view.players.find((p) => p.seat === session?.me?.seat)
  const key = `setup:${isLeader ? 1 : 0}:${myPlayer && canAct ? 1 : 0}`
  modal.hidden = false
  modal.onclick = null

  if (key !== modalKey) {
    modalKey = key
    setupRefs = { modes: new Map(), chars: new Map() }
    modal.replaceChildren()
    const card = el('div', 'dossier modal-card setup-ledger')
    const leftCol = el('div', 'ledger-main')
    const head = el('div', 'ledger-head')
    head.append(el('div', 'ledger-sub', 'LIAR’S TAVERN · 入席契约'), el('h2', '', '骗子酒馆'))
    leftCol.append(head, el('div', 'sec-label', '牌桌规则'))

    const mGrid = el('div', 'opt-grid mode-grid')
    for (const mKey of ['classic', 'devil', 'chaos']) {
      const oc = el('button', `opt-card mode-card mode-${mKey}`)
      oc.type = 'button'
      oc.append(
        makeModeEmblem(mKey),
        el('strong', '', MODE_META[mKey].name),
        el('span', '', MODE_META[mKey].desc),
        el('i', 'wax-seal', '印'),
      )
      oc.onclick = () => onConfigure(mKey)
      mGrid.append(oc)
      setupRefs.modes.set(mKey, oc)
    }
    leftCol.append(mGrid)

    const rightCol = el('div', 'ledger-side')
    if (myPlayer && canAct) {
      rightCol.append(el('div', 'sec-label', '选择面孔'))
      const cGrid = el('div', 'opt-grid opt-grid-4 char-grid')
      CHAR_NAMES.forEach((nm, idx) => {
        const oc = el('button', 'opt-card char-card')
        oc.type = 'button'
        const frame = el('div', 'char-frame')
        const pPath = `boot/port_${CHAR_KEYS[idx]}.webp`
        if (hasAsset(pPath)) {
          const img = el('img', 'char-img')
          img.src = asset(pPath)
          img.alt = nm
          img.draggable = false
          frame.append(img)
        }
        frame.append(el('i', 'char-pin'))
        const plate = el('div', 'char-plate')
        plate.append(el('strong', '', nm))
        oc.append(frame, plate)
        oc.onclick = () => onAvatar(idx)
        cGrid.append(oc)
        setupRefs.chars.set(idx, oc)
      })
      rightCol.append(cGrid)
    }

    const actions = el('div', 'modal-actions ledger-foot')
    if (isLeader) {
      const startBtn = el('button', 'btn btn-wax-launch', '点燃孤灯 · 开桌')
      startBtn.type = 'button'
      startBtn.onclick = onLaunch
      actions.append(startBtn)
      setupRefs.startBtn = startBtn
    } else {
      const waitEl = el('span', 'muted')
      actions.append(waitEl)
      setupRefs.waitEl = waitEl
    }
    card.append(leftCol, rightCol, actions)
    modal.append(card)
  }

  for (const [mKey, oc] of setupRefs.modes) {
    oc.classList.toggle('sel', view.mode === mKey)
    oc.disabled = !isLeader || busy
  }
  if (myPlayer) {
    for (const [idx, oc] of setupRefs.chars) {
      oc.classList.toggle('sel', myPlayer.character === idx)
      oc.disabled = busy
    }
  }
  if (setupRefs.startBtn) setupRefs.startBtn.disabled = busy
  if (setupRefs.waitEl) {
    const wTxt = `等待 ${seatDisplayName(session, view.leader)} 开桌`
    if (setupRefs.waitEl.textContent !== wTxt) setupRefs.waitEl.textContent = wTxt
  }
}

export function renderHelpModal(onClose) {
  const modal = $('#modal')
  modal.hidden = false
  modal.onclick = (e) => { if (e.target === modal) onClose() }
  if (modalKey === 'help') return
  modalKey = 'help'
  setupRefs = {}
  modal.replaceChildren()
  const card = el('div', 'dossier modal-card')
  card.append(el('h2', '', '桌规'))
  const ul = el('ul', 'help-list')
  for (const t of [
    '每轮指定 Q / K / A 目标牌，小丑 ★ 通用。',
    '选 1–3 张扣出，或喊「骗子！」翻验上家。',
    '撒谎或误判须扣动 6 发左轮，空膛递增致命率。',
    '恶魔单出罚全桌 · 大师罚两发 · 混沌指对手。',
  ]) ul.append(el('li', '', t))
  card.append(ul, el('div', 'help-keys', '划屏环顾 · 点牌出牌 · 1–5 选牌 · Space 出牌 · L 骗子 · R 扳机'))
  const act = el('div', 'modal-actions')
  const ok = el('button', 'btn btn-gold', '知道了')
  ok.type = 'button'
  ok.onclick = onClose
  act.append(ok)
  card.append(act)
  modal.append(card)
}

export function renderVictoryModal(session, view, profile, onBack) {
  const modal = $('#modal')
  modal.hidden = false
  modal.onclick = null
  const key = `victory:${view.winnerSeat}:${profile.wins}:${profile.games}`
  if (modalKey === key) return
  modalKey = key
  setupRefs = {}
  modal.replaceChildren()
  const card = el('div', 'dossier modal-card')
  const winName = seatDisplayName(session, view.winnerSeat)
  const isMe = session?.me?.seat === view.winnerSeat
  card.append(
    el('h2', '', isMe ? '你赢了' : `${winName} 胜出`),
    el('p', '', `共 ${view.round} 轮 · 战绩 ${profile.wins} 胜 / ${profile.games} 局`),
  )
  const act = el('div', 'modal-actions')
  const back = el('button', 'btn btn-gold', '回房')
  back.type = 'button'
  back.onclick = onBack
  act.append(back)
  card.append(act)
  modal.append(card)
}
