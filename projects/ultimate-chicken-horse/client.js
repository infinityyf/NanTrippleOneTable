import origin from '/config.js'
import { connect } from './sdk/client.js'
import { createGameLogger } from './sdk/log.js'
import { unpack } from './wire.js'
import { items, animals, maps, block, invalid, clamp } from './world.js'
import { compile } from './mechanisms.js'
import { suggestion } from './match.js'
import { render, resize, detail, skinURL, itemURL, mapURL, load } from './render.js'
import { meadow } from './meadow.js'
import { Timing } from './timing.js'
import { Playback } from './playback.js'
import { attachPad, bindNudges, bindTools, buildBar } from './touch.js'
import { activate, play, toggle } from './audio.js'
import {
  $,
  dialog,
  popup,
  toast,
  photo,
  icon,
  mini,
  help,
  lobby,
  settings,
  chooser,
  overlay,
  draftCards,
} from './ui.js'

const config = { map: 0, mode: 0, target: 5, rounds: 12, seconds: 45, gravity: 1, jumps: 0 }
const playback = new Playback()
let timing = new Timing(),
  nextStats = 0,
  connection = 0
function showTiming(now) {
  const panel = $('timing')
  nextStats = now + 400
  if (!panel.hidden) {
    const label = timing.text()
    if (panel.textContent !== label) panel.textContent = label
  }
}
function toggleTiming() {
  const panel = $('timing')
  panel.hidden = !panel.hidden
  $('signal').setAttribute('aria-pressed', String(!panel.hidden))
  showTiming(performance.now())
}
function streamInput(action, id, at = performance.now()) {
  const session = connection
  return sdk.input(action, id).then(() => {
    if (session !== connection || !online) return
    const elapsed = performance.now() - at
    if (action.type !== 'keys') playback.observe(elapsed)
    timing.receipt(elapsed)
  })
}
let s,
  p,
  v,
  level,
  online = true,
  can = false,
  host = false,
  busy = false,
  ghost,
  error = '',
  stamp = 0,
  seq = 0
let clock = '',
  hud = '',
  overlayKey = '',
  toolsKey = '',
  lastMask = 0,
  lastSent = 0,
  releaseSeq = 0,
  mask = 0,
  drawn = 0,
  lastPaint = 0,
  inputPaint = null,
  lastFrame = 0
const pressed = new Map(),
  names = new Map()
const coarse =
  matchMedia('(pointer:coarse)').matches ||
  (navigator.maxTouchPoints > 0 && !matchMedia('(hover:hover)').matches)
document.body.classList.toggle('mobile', coarse)
const touch = $('touch')
const resetPad = coarse ? attachPad(touch, keyChange) : null
let dragging = null,
  refreshDetail = false,
  detailVisible = false
const keys = {
  ArrowLeft: 1,
  KeyA: 1,
  ArrowRight: 2,
  KeyD: 2,
  Space: 4,
  KeyZ: 4,
  ShiftLeft: 8,
  ShiftRight: 8,
  KeyX: 8,
  ArrowDown: 16,
  KeyS: 16,
  ArrowUp: 32,
  KeyW: 32,
  KeyR: 64,
}
function resetInput() {
  clearTimeout(inputPaint)
  inputPaint = null
  pressed.clear()
  mask = 0
  dragging = null
  resetPad?.()
}
function message(e) {
  if (e.code === 'CONTROL_LOST' || e.code === 'STALE_WINDOW') sdk.refresh().catch(() => {})
  toast(e.message || '暂时无法确认操作')
}
async function send(action, stream = true) {
  if (!can || (!stream && busy)) return
  const id = crypto.randomUUID(),
    win = v.window
  // A contested slot may be shown as taken before our own rejection arrives.
  // Realtime intents have phase and seat guards and must not queue behind that receipt.
  if (!stream) busy = true
  try {
    if (stream) await streamInput({ ...action, epoch: s.epoch }, id)
    else await sdk.act(action, win, id)
  } catch (e) {
    if (['NETWORK', 'TIMEOUT'].includes(e.code)) {
      await sdk.receipt(id).catch(() => toast('未能确认，请核对最新画面'))
      await sdk.refresh().catch(() => {})
    } else message(e)
  } finally {
    if (!stream) busy = false
  }
}
function updateStyle(fields) {
  if (p) send({ type: 'style', skin: p.skin, hand: p.hand / 10, vote: p.vote, ...fields }, false)
}
function pickMap(i) {
  config.map = (i + maps.length) % maps.length
  updateStyle({ vote: config.map })
}
function showRules() {
  if (!p) return
  settings(config, p, host)
  $('save').onclick = () => {
    for (const el of dialog.querySelectorAll('select'))
      if (el.name !== 'hand') config[el.name] = Number(el.value)
    const hand = Number(dialog.querySelector('[name=hand]').value)
    dialog.close()
    if (hand !== p.hand) updateStyle({ hand: hand / 10 })
    refreshUI()
  }
}
function redrawControls() {
  if (!s) return
  const placeable = s.phase === 'build' && can && !p.placed
  const key = [s.phase, placeable, p?.pick, p?.out, !!p?.dead, p?.finish, can, s.sudden].join('/')
  if (toolsKey === key) return
  toolsKey = key
  if (coarse) {
    const playable = can && (s.phase === 'count' || s.phase === 'run') && !p.out && !p.dead
    const racing = playable && !p.finish
    if (!touch.hidden && !racing) {
      resetInput()
      sendMask()
    }
    touch.hidden = !playable
    touch.classList.toggle('celebrate', !!p?.finish)
    $('game').classList.toggle('building', placeable)
    $('game').classList.toggle('racing', racing)
    $('game').dataset.phase = s.phase
    dragging = null
    size()
  }
  let tools = ''
  if (placeable) {
    const k = s.box[p.pick]
    tools = coarse
      ? buildBar(itemURL(k), items[k].name, s.mode === 3)
      : photo(itemURL(k)) +
        items[k].name +
        mini('rotate', '右转 E') +
        mini('flip', '左转 Q') +
        (s.mode === 3 ? mini('swap', '重选') : '') +
        mini('skip', '跳过') +
        '<button class="mini place" id="place">确认放置</button>'
  } else if (s.phase === 'build') tools = can ? '已确认，等待其他玩家…' : '建造中'
  else if (s.phase === 'run' || s.phase === 'count') {
    if (!can) tools = '旁观中'
    else if (p.finish) tools = coarse ? '成功触旗！按住音符跳舞' : '成功触旗！用 R 跳舞庆祝'
    else if (p.out || p.dead) tools = '本轮出局 · 观战中'
    else if (!coarse)
      tools =
        '<kbd>A D</kbd> 移动　<kbd>Shift</kbd> 冲刺　<kbd>空格</kbd> 跳跃　<kbd>↓</kbd> 蹲下　<kbd>R</kbd> 跳舞'
  }
  $('tools').innerHTML = tools ? '<div>' + tools + '</div>' : ''
  if (placeable) {
    if (coarse) bindNudges(move)
    $('rotate').onclick = () => rotate(1)
    $('flip').onclick = () => rotate(3)
    $('place').onclick = commit
    $('skip').onclick = () => send({ type: 'skip' })
    if ($('swap')) $('swap').onclick = () => popup('重选道具', draftCards(s, p, can, true))
    if (coarse) bindTools($('tools'))
    updatePlacement()
  }
}
function refreshUI() {
  if (!v) return
  can = online && v.canAct && !!p && v.status === 'active' && v.game.realtime === 1
  host = can && v.hostSeat === p.seat
  const home = s.phase === 'lobby'
  $('status').classList.toggle('off', !online)
  $('status').textContent = !online
    ? '连接恢复中…'
    : v.game.realtime !== 1
      ? '宿主未开启实时输入'
      : v.status === 'aborted'
        ? '房主已中止对局'
        : !can && v.status === 'active'
          ? '旁观中'
          : home
            ? s.players.length + ' 人派对 · ' + s.players.filter((x) => !x.bot).length + ' 位玩家'
            : ''
  $('loading').hidden = true
  $('lobby').hidden = !home
  $('meadow').hidden = !home
  $('game').hidden = home
  if (home) {
    lobby(s, p, v, config, can, host)
    return
  }
  const head = s.round + ':' + s.sudden + ':' + s.players.map((q) => q.score).join(',')
  if (head !== hud) {
    hud = head
    $('round').textContent = s.sudden ? '突然死亡' : maps[s.map].name + ' · ' + s.round + '/' + s.rounds
    $('scores').innerHTML = s.players
      .map((q) => '<span>' + photo(skinURL(q.skin), animals[q.skin]) + q.score / 100 + '</span>')
      .join('')
  }
  const key = [s.epoch, can, p?.ready, ...s.players.map((q) => q.pick)].join(',')
  if (key !== overlayKey) {
    const samePhase = overlayKey.split(',')[0] === String(s.epoch)
    overlayKey = key
    const center = $('center'),
      scroll = center.querySelector('.cards')?.scrollTop
    center.classList.toggle('dim', ['draft', 'score', 'end'].includes(s.phase))
    if (samePhase && s.phase === 'draft' && center.querySelector('.cards')) {
      const old = center.querySelector('.sheet')
      const fresh = document.createElement('div')
      fresh.innerHTML = overlay(s, p, can, names)
      // Keep other players' picks from interrupting a pointer held on a different slot.
      old.querySelector('p').textContent = fresh.querySelector('p').textContent
      $('info').textContent = fresh.querySelector('#info').textContent
      const buttons = old.querySelectorAll('.card')
      fresh.querySelectorAll('.card').forEach((choice, index) => {
        const button = buttons[index]
        button.disabled = choice.disabled
        button.className = choice.className
        const badge = choice.querySelector('b')
        if (badge && !button.querySelector('b')) button.append(badge)
      })
    } else center.innerHTML = overlay(s, p, can, names)
    if (scroll && center.querySelector('.cards')) center.querySelector('.cards').scrollTop = scroll
    if ($('ready')) $('ready').onclick = () => send({ type: 'next' })
    if ($('return')) $('return').onclick = () => sdk.back()
  }
  redrawControls()
}
function onView(view) {
  if (v && v.matchId === view.matchId && view.window < v.window) return
  const old = s,
    me = p,
    previous = v
  if (previous && previous.matchId === view.matchId && view.data.tick < old.tick) return
  v = view
  s = unpack(view.data, old)
  p = s.players.find((q) => q.seat === v.me.seat)
  stamp = performance.now()
  const changed = old?.epoch !== s.epoch || previous?.matchId !== v.matchId
  const control = previous?.canAct !== v.canAct || me?.seat !== p?.seat || previous?.status !== v.status
  if (changed || control) {
    if (dialog.open && changed) dialog.close()
    if (s.phase !== 'run' || control) resetInput()
    ghost = null
    if (control || previous?.matchId !== v.matchId) connection++
    if (previous?.matchId !== v.matchId || me?.seat !== p?.seat || (control && v.status === 'active'))
      timing = new Timing()
    timing.clearPhase()
    playback.reset(!control && previous?.matchId === v.matchId)
    seq = 0
    lastMask = releaseSeq = 0
    if (changed) play(s.phase)
  }
  if (
    changed ||
    old.blocks !== s.blocks ||
    Object.keys(s.damage).some((id) => s.damage[id] >= 3 && !(old.damage[id] >= 3))
  ) {
    level = compile(s.map, s.blocks, s.damage)
  }
  if (changed || s.phase === 'lobby') {
    for (const q of s.players) {
      names.set(
        q.seat,
        q.bot
          ? '电脑 · ' + animals[q.skin]
          : (v.players.find((x) => x.seat === q.seat)?.name ?? animals[q.skin]),
      )
      load(skinURL(q.skin))
    }
    if (s.phase !== 'lobby') load(mapURL(s.map))
    if (s.phase === 'count') for (const b of level.list) if (b.k !== 'floor') load(itemURL(b.k))
  }
  if (s.phase === 'build' && p && v.canAct && !p.placed && (!ghost || me?.pick !== p.pick)) {
    ghost = suggestion({ ...s, nextId: 99 }, p, s.box[p.pick])
    error = invalid(s.map, s.blocks, ghost, s.damage)
  }
  if (ghost && s.phase === 'build' && old?.blocks !== s.blocks)
    error = invalid(s.map, s.blocks, ghost, s.damage)
  if (coarse && s.phase === 'build' && old?.blocks !== s.blocks) updatePlacement()
  if (p?.reason && me?.reason !== p.reason) toast(p.reason)
  if (!changed && p && me) {
    if (p.placed && !me.placed) play('place')
    if (p.finish && !me.finish) play('finish')
    if (p.dead && !me.dead) play('death')
    if (p.gold > me.gold) play('coin')
  }
  seq = Math.max(seq, p?.seq || 0)
  const uiChanged =
    changed ||
    control ||
    s.phase === 'lobby' ||
    p?.ready !== me?.ready ||
    p?.placed !== me?.placed ||
    !!p?.dead !== !!me?.dead ||
    p?.finish !== me?.finish ||
    p?.out !== me?.out ||
    s.players.some((q, i) => q.pick !== old.players[i].pick) ||
    can !== (online && v.canAct && !!p && v.status === 'active' && v.game.realtime === 1)
  if (uiChanged) refreshUI()
  if (p && p.seq >= releaseSeq) releaseSeq = 0
  if (can && s.phase === 'run' && !document.hidden) timing.view(p.seq, stamp)
  playback.receive(s, can ? p.seat : null, stamp)
  if (changed) {
    if (old?.phase === 'lobby' || !old) resize()
    drawn = 0
    clock = ''
    if (can && s.phase === 'run') window.focus()
  }
  if (can && s.phase === 'run') {
    if (!lastMask && !mask && p.keys && !releaseSeq) {
      lastMask = p.keys
    }
    sendMask()
    // A visible embedded frame can have a throttled animation clock even
    // while the host keeps delivering snapshots. Reuse those wakeups.
    if (!document.hidden && stamp - lastPaint >= 40) paint(stamp)
  }
}
function commit() {
  if (!ghost || p?.placed || !can || s.phase !== 'build') return
  if (error) return toast(error)
  send({ type: 'place', x: ghost.x, y: ghost.y, r: ghost.r })
}
function updatePlacement() {
  if (!coarse || !$('place')) return
  refreshDetail = true
  $('place').disabled = !!error
  $('place').title = error || '放置'
  const label = $('tools').querySelector('.pieceName')
  if (label && ghost) {
    label.lastChild.textContent = error || items[ghost.k].name
    label.classList.toggle('bad', !!error)
  }
}
function rotate(delta) {
  if (!ghost || p?.placed) return
  const b = ghost
  ghost = block(
    b.k,
    Math.round(b.x + (b.w - b.h) / 2),
    Math.round(b.y + (b.h - b.w) / 2),
    (b.r + delta) % 4,
    p.seat,
  )
  move(0, 0)
}
function move(dx, dy) {
  if (!ghost) return
  ghost.x = clamp(ghost.x + dx, 0, 36 - ghost.w)
  ghost.y = clamp(ghost.y + dy, 1, 20 - ghost.h)
  error = invalid(s.map, s.blocks, ghost, s.damage)
  updatePlacement()
}
function pointer(e, r) {
  const x = Math.round(((e.clientX - r.left) / r.width) * 36 - ghost.w / 2)
  const y = Math.round(((e.clientY - r.top) / r.height) * 20 - ghost.h / 2)
  if (x === ghost.x && y === ghost.y) return
  ghost.x = x
  ghost.y = y
  move(0, 0)
}
const stage = $('stage')
const building = () => can && s.phase === 'build' && !p.placed && ghost
stage.onpointermove = (e) => {
  if (!building()) return
  if (dragging?.id === e.pointerId) pointer(e, dragging.rect)
  else if (!dragging && e.pointerType === 'mouse') pointer(e, stage.getBoundingClientRect())
}
stage.onpointerdown = (e) => {
  if (!building() || e.button !== 0 || dragging) return
  const rect = stage.getBoundingClientRect()
  if (e.pointerType !== 'mouse') {
    e.preventDefault()
    stage.setPointerCapture(e.pointerId)
    dragging = { id: e.pointerId, rect }
  }
  pointer(e, rect)
  if (e.pointerType === 'mouse') commit()
}
stage.onpointerup =
  stage.onpointercancel =
  stage.onlostpointercapture =
    (e) => {
      if (dragging?.id === e.pointerId) dragging = null
    }
stage.oncontextmenu = (e) => {
  e.preventDefault()
  if (building() && (e.pointerType === 'mouse' || (!coarse && !e.pointerType))) rotate(1)
}
function sendMask(eventTime) {
  if (!can || s.phase !== 'run' || p.out || !online) return
  const now = performance.now()
  if (
    mask === lastMask &&
    (mask ? now - lastSent < 132 : !releaseSeq || now - lastSent < Math.max(165, playback.latency + 92))
  )
    return
  if (mask & 4 && !(lastMask & 4)) play('jump')
  const at = eventTime > 0 && eventTime <= now && now - eventTime < 1000 ? eventTime : now
  timing.key(++seq, mask, lastMask, at)
  lastMask = mask
  lastSent = now
  playback.mark(seq, mask, now)
  // A delayed acknowledgement of the first release must stop later retries.
  releaseSeq = mask ? 0 : releaseSeq || seq
  streamInput({ type: 'keys', seq, mask, epoch: s.epoch }, crypto.randomUUID(), now).catch((e) => {
    if (e.code === 'CONTROL_LOST') sdk.refresh().catch(() => {})
  })
}
function keyChange(id, k, eventTime) {
  const previous = mask
  if (k) pressed.set(id, k)
  else pressed.delete(id)
  mask = 0
  for (const m of pressed.values()) mask |= m
  sendMask(eventTime)
  // Give the normal animation callback the first opportunity. If it stalls,
  // submit one frame for all pending edges without waiting for a round trip.
  if (previous !== mask && can && s.phase === 'run' && !p.out && !p.finish && inputPaint == null) {
    inputPaint = setTimeout(() => {
      inputPaint = null
      if (can && online && s.phase === 'run' && !p.out && !p.finish) paint(performance.now())
    }, 20)
  }
}
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyI' && !dialog.open && !e.ctrlKey && !e.altKey && !e.metaKey) {
    if (!e.repeat) toggleTiming()
    return
  }
  activate()
  if (!can || dialog.open || e.ctrlKey || e.metaKey || e.altKey) return
  const k = keys[e.code]
  if (s.phase === 'build' && ghost && !p.placed) {
    if (e.code === 'KeyE') rotate(1)
    else if (e.code === 'KeyQ') rotate(3)
    else if (['Enter', 'Space'].includes(e.code)) {
      if (!e.repeat) commit()
    } else if (k) move(k === 1 ? -1 : k === 2 ? 1 : 0, k === 32 ? -1 : k === 16 ? 1 : 0)
    else return
    e.preventDefault()
  } else if (['count', 'run'].includes(s.phase) && k) {
    e.preventDefault()
    if (!e.repeat) keyChange(e.code, k, e.timeStamp)
  } else if (s.phase === 'draft' && p.pick < 0 && /^Digit[1-9]$/.test(e.code)) {
    const slot = Number(e.code.slice(-1)) - 1
    if (slot < s.box.length) send({ type: 'pick', slot })
  }
})
window.addEventListener('keyup', (e) => {
  if (pressed.has(e.code)) keyChange(e.code, 0, e.timeStamp)
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    resetInput()
    sendMask()
    timing.clearPhase()
    connection++
    playback.reset()
  } else {
    drawn = 0
    sdk.refresh().catch(() => {})
  }
})
window.addEventListener('blur', () => {
  resetInput()
  sendMask()
})
document.addEventListener('pointerdown', activate, { passive: true })
document.addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b || b.disabled || b.dataset.key) return
  play('click')
  const { skin, map, slot } = b.dataset
  if (skin !== undefined) {
    dialog.close()
    updateStyle({ skin: +skin })
  }
  if (map !== undefined) {
    dialog.close()
    pickMap(+map)
  }
  if (slot !== undefined) {
    dialog.close()
    send({ type: s.phase === 'draft' ? 'pick' : 'swap', slot: +slot })
  }
  if (b.id === 'more') chooser('skin', p.skin)
})
$('center').onpointerover = (e) => {
  const b = e.target.closest('[data-slot]')
  if (b && $('info')) $('info').textContent = b.title
}
$('go').onclick = () => {
  if (host) send({ type: 'start', ...config }, false)
}
$('rules').onclick = showRules
$('map').onclick = () => chooser('map', p.vote >= 0 ? p.vote : config.map)
$('prev').onclick = () => pickMap((p.vote >= 0 ? p.vote : config.map) - 1)
$('next').onclick = () => pickMap((p.vote >= 0 ? p.vote : config.map) + 1)
$('signal').innerHTML = icon('signal')
$('signal').onclick = toggleTiming
$('sound').innerHTML = icon('sound')
$('sound').onclick = () => ($('sound').innerHTML = icon(toggle() ? 'sound' : 'silent'))
$('help').onclick = () => {
  resetInput()
  sendMask()
  help(coarse)
}
$('back').innerHTML = icon('exit')
$('back').onclick = () => {
  resetInput()
  sendMask()
  popup(
    '返回房间？',
    '<p>离开画面后，其他玩家仍可继续比赛。</p><button class="primary" id="exit">返回房间</button>',
  )
  $('exit').onclick = () => sdk.back().catch(message)
}
function draw(now) {
  requestAnimationFrame(draw)
  if (can && online && s?.phase === 'run' && !document.hidden) timing.animation(performance.now())
  paint(now, true)
}
function paint(now, frame = false) {
  if (now >= nextStats) showTiming(now)
  if (!s || s.phase === 'lobby' || document.hidden) return
  if (frame) sendMask()
  const live = s.phase === 'run'
  if (!live && s.phase !== 'build' && now - lastFrame < 28) return
  lastFrame = now
  const ahead = online ? clamp((now - stamp) * 0.06, 0, 6) : 0
  const seconds = Math.max(1, Math.ceil((s.limit - s.age - ahead) / 60))
  if (seconds !== clock) {
    $('clock').textContent = seconds + ' s'
    $('clock').hidden = s.phase === 'end'
    if ($('digit')) {
      $('digit').textContent = seconds
      play('count')
    }
    clock = seconds
  }
  if ((s.phase === 'draft' || s.phase === 'end' || s.phase === 'score' || !online) && drawn++ > 1) return
  lastPaint = performance.now()
  if (inputPaint != null) {
    clearTimeout(inputPaint)
    inputPaint = null
  }
  const poses = playback.sample(s, level, mask, lastPaint)
  if (travel > 0) track(poses[s.players.indexOf(p)]?.x)
  render(playback.renderState, level, poses, p?.seat, p?.placed ? null : ghost, error, now / 1000)
  if (detailVisible && refreshDetail && ghost) {
    detail($('detail'), ghost)
    refreshDetail = false
  }
  if (live && can && online) timing.rendered(poses[s.players.indexOf(p)], performance.now(), !frame)
}
// Portrait mode keeps a little more of the course ahead of the runner.
// Translate both canvases together. Read dimensions only on layout changes.
const arena = $('arena'),
  camera = $('camera')
let wide = false,
  travel = 0,
  arenaWidth = 0,
  lastOffset = 0
function track(x) {
  const offset = clamp(arenaWidth * (0.42 - (x ?? 5) / 36), -travel, travel)
  if (offset !== lastOffset) {
    arena.style.transform = 'translateX(' + offset + 'px)'
    lastOffset = offset
  }
}
camera.onclick = () => {
  wide = !wide
  size()
}
function size() {
  if (!s || s.phase === 'lobby') meadow($('meadow'))
  else {
    if (coarse) {
      const portrait = innerWidth <= innerHeight && $('game').classList.contains('racing')
      camera.hidden = !portrait
      if (portrait) camera.innerHTML = wide ? icon('follow') + '跟随' : icon('wide') + '全景'
      arena.classList.toggle('zoom', portrait && !wide)
      arenaWidth = arena.clientWidth
      detailVisible = !!$('detail').clientWidth
      refreshDetail = true
      travel = Math.max(0, (arenaWidth - innerWidth) / 2)
      track(p?.x)
    }
    resize()
    drawn = 0
  }
}
size()
window.addEventListener('resize', () => {
  if (coarse && (pressed.has('touch') || dragging)) {
    resetInput()
    sendMask()
  }
  size()
})
window.addEventListener('art-ready', () => {
  drawn = 0
  refreshDetail = true
})
const sdk = connect({
  host: origin,
  onView,
  onStatus: (ok) => {
    online = ok
    if (!ok) {
      drawn = 0
      resetInput()
      connection++
      timing.clearPhase()
      playback.reset()
      lastMask = releaseSeq = 0
    }
    refreshUI()
  },
})
createGameLogger({ sdk, captureGlobal: true })
sdk.connected.catch(message)
window.addEventListener('pagehide', () => sdk.close(), { once: true })
requestAnimationFrame(draw)
