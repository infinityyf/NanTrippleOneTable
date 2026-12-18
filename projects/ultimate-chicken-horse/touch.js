import { icon, mini, photo } from './ui.js'
import { LEFT, RIGHT, JUMP, DOWN, UP, DANCE, RUN } from './physics.js'

const arrows = [
  ['left', '左', -1, 0],
  ['up', '上', 0, -1],
  ['down', '下', 0, 1],
  ['right', '右', 1, 0],
]
const tool = (id, art, name) =>
  '<button class="mini" id="' + id + '" aria-label="' + name + '">' + icon(art) + '</button>'
export function buildBar(src, name, creative) {
  return (
    '<span class="pieceName">' +
    photo(src) +
    name +
    '</span>' +
    '<div class="nudges">' +
    arrows.map(([art, label]) => tool('step-' + art, art, '向' + label + '一格')).join('') +
    '</div><div class="turns">' +
    tool('flip', 'turnLeft', '向左旋转') +
    tool('rotate', 'turnRight', '向右旋转') +
    '</div><div class="actions">' +
    (creative ? mini('swap', '重选') : '') +
    mini('skip', '跳过') +
    '<button class="mini place" id="place">' +
    icon('check') +
    '放置</button></div>'
  )
}
export function bindNudges(move) {
  for (const [id, , x, y] of arrows) document.getElementById('step-' + id).onclick = () => move(x, y)
}
// Chromium can omit the first synthetic click after dragging on the board.
// Require a press and release inside the same tool, and keep keyboard clicks.
export function bindTools(root) {
  for (const button of root.querySelectorAll('button')) {
    const handler = button.onclick
    let contact = null,
      handled = false
    button.onpointerdown = (e) => {
      if (contact !== null || e.button !== 0) return
      handled = e.pointerType !== 'mouse'
      if (!handled) return
      contact = e.pointerId
      button.setPointerCapture(contact)
    }
    button.onpointerup = (e) => {
      if (e.pointerId !== contact) return
      contact = null
      const { left, right, top, bottom } = button.getBoundingClientRect()
      if (
        !button.disabled &&
        e.clientX >= left &&
        e.clientX <= right &&
        e.clientY >= top &&
        e.clientY <= bottom
      )
        handler()
    }
    button.onpointercancel = button.onlostpointercapture = (e) => {
      if (e.pointerId === contact) contact = null
    }
    button.onclick = (e) => {
      if (!handled || e.detail === 0) handler()
    }
  }
}

// The split pad is one continuous surface. Use a little hysteresis near the
// seam and at the vertical thresholds so thumb tremor doesn't spam the host.
export function direction(x, dy, width, previous) {
  const offset = x - width / 2
  if (Math.abs(offset) > width / 2 + 48 || Math.abs(dy) > 112) return 0
  const horizontal =
    offset < (previous & LEFT ? -3 : -8) ? LEFT : offset > (previous & RIGHT ? 3 : 8) ? RIGHT : 0
  const vertical = dy < (previous & UP ? -20 : -30) ? UP : dy > (previous & DOWN ? 20 : 30) ? DOWN : 0
  return horizontal | vertical
}
const keyButton = (key, art, name, label = '') =>
  '<button data-key="' + key + '" aria-label="' + name + '">' + icon(art) + label + '</button>'

export function attachPad(root, change) {
  root.innerHTML =
    '<div id="steer">' +
    keyButton(LEFT, 'left', '向左') +
    keyButton(RIGHT, 'right', '向右') +
    '</div>' +
    '<button id="sprint" aria-label="冲刺开关" aria-pressed="false">' +
    icon('dash') +
    '<span>冲刺</span><i></i></button>' +
    keyButton(DANCE, 'note', '跳舞') +
    keyButton(DOWN, 'crouch', '下蹲', '下蹲') +
    keyButton(JUMP, 'jump', '跳跃', '跳跃')
  const steer = root.querySelector('#steer')
  const sprint = root.querySelector('#sprint')
  const buttons = [...root.querySelectorAll('[data-key]')]
  const fingers = new Map()
  let running = false,
    last = 0
  function feedback(mask) {
    for (const b of buttons) b.classList.toggle('held', !!(mask & +b.dataset.key))
    steer.classList.toggle('up', !!(mask & UP))
    steer.classList.toggle('down', !!(mask & DOWN))
    sprint.setAttribute('aria-pressed', String(running))
  }
  function emit(at) {
    let mask = 0
    for (const finger of fingers.values()) mask |= finger.mask
    if (running && mask & (LEFT | RIGHT)) mask |= RUN
    if (mask === last) return
    last = mask
    feedback(mask)
    change('touch', mask, at)
  }
  function toggle(e) {
    if (root.hidden) return
    running = !running
    sprint.setAttribute('aria-pressed', String(running))
    emit(e.timeStamp)
  }
  // Secondary touches don't reliably synthesize clicks. Toggle even when
  // another thumb is already steering, without toggling twice on release.
  sprint.onpointerdown = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    toggle(e)
  }
  sprint.onclick = (e) => {
    if (e.detail === 0) toggle(e)
  }
  root.onpointerdown = (e) => {
    const b = e.target.closest('[data-key]')
    if (!b || e.button !== 0 || root.hidden) return
    e.preventDefault()
    const pad = b.parentElement === steer
    const rect = (pad ? steer : b).getBoundingClientRect()
    b.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId, { pad, rect, y: e.clientY, mask: +b.dataset.key })
    emit(e.timeStamp)
  }
  root.onpointermove = (e) => {
    const finger = fingers.get(e.pointerId)
    if (!finger) return
    const { rect, mask } = finger
    if (finger.pad) {
      finger.mask = direction(e.clientX - rect.left, e.clientY - finger.y, rect.width, mask)
    } else if (
      e.clientX < rect.left - 30 ||
      e.clientX > rect.right + 30 ||
      e.clientY < rect.top - 30 ||
      e.clientY > rect.bottom + 30
    ) {
      // Sliding off a jump cancels it. Returning without lifting must not
      // manufacture another rising edge for a second jump.
      fingers.delete(e.pointerId)
    } else return
    emit(e.timeStamp)
  }
  root.onpointerup =
    root.onpointercancel =
    root.onlostpointercapture =
      (e) => {
        if (fingers.delete(e.pointerId)) emit(e.timeStamp)
      }
  return () => {
    fingers.clear()
    running = false
    last = 0
    feedback(0)
  }
}
