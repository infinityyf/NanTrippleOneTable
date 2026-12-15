import { jobCode, mechanism, missionTitle } from './missions.js'
export const $ = (selector) => document.querySelector(selector)
export function el(tag, cls, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}
export function add(p, ...items) {
  p.append(...items.filter((x) => x != null))
  return p
}
export function btn(text, cls, fn) {
  const b = el('button', cls, text)
  b.type = 'button'
  b.onclick = fn
  return b
}
const icons = {
  help: '<circle cx="12" cy="12" r="9"/><path d="M9 9q0-3 3-3t3 3c0 3-3 2-3 5m0 3v.2"/>',
  leave: '<path d="M10 4H4v16h6m4-13 5 5-5 5m-6-5h11"/>',
  radio: '<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0014 0v-2M12 19v3m-4 0h8"/>',
  sound: '<path d="M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8m3-11q7 7 0 14"/>',
  mute: '<path d="M3 9h4l5-5v16l-5-5H3zM16 10l5 5m0-5-5 5"/>',
  arrow: '<path d="M3 12h17m-7-7 7 7-7 7"/>',
  map: '<path d="M2 6l7-3 6 3 7-3v15l-7 3-6-3-7 3zM9 3v15m6-12v15"/>',
  crew: '<circle cx="9" cy="8" r="3"/><path d="M2 20v-2q0-5 7-5t7 5v2M16 5a3 3 0 010 6m2 3q4 1 4 6"/>',
  planet: '<circle cx="12" cy="12" r="8"/><path d="M4 12c-10 12 24-4 16-6M7 17c6-1 12-5 15-8"/>',
  close: '<path d="M5 5l14 14M19 5 5 19"/>',
  check: '<path d="M4 12l5 5L20 6"/>',
  task: `<g stroke="#10213d" stroke-width="1.4">
    <path fill="#ebf8ff" d="M16.8 2a6.2 6.2 0 0 0-7 8L2.9 16.9a3 3 0 0 0 4.2 4.2l6.9-6.9a6.2 6.2 0 0 0 8-7l-4.5 4.2-4.8-4.8Z"/>
    <path stroke="#83b8dc" d="m8 16 4-4"/><circle cx="5.1" cy="18.9" r="1" fill="#243e58" stroke="none"/>
  </g>`,
  repair: `<path d="m12 2 10 18H2Z" stroke="#2a1830" fill="#ffc042" stroke-width="1.6"/>
    <path d="m13 6-5 8h4l-1 5 5-9h-4Z" fill="#4c1b24" stroke="#4c1b24" stroke-width=".7"/>`,
  report: `<path d="M2 5l2 2m8-6v2m10 2-2 2" stroke="#ffde84"/>
    <path d="M5 18v-5a7 7 0 0 1 14 0v5" fill="#ff4258" stroke="#37162b" stroke-width="1.5"/>
    <path d="M8 14q0-4 3-5" stroke="#fff4dd"/><path d="M3 18h18v3H3Z" fill="#e4f5ff" stroke="#331832" stroke-width="1.5"/>`,
  call: `<g stroke="#251d36" stroke-width="1.4">
    <path d="m5 13 2 8h4l-2.4-8" fill="#ff7663"/>
    <path d="M5 8h3l8-4v13l-8-4H5a2.5 2.5 0 0 1 0-5Z" fill="#ffcb4b"/>
    <path d="M8 8v5H4a2.5 2.5 0 0 1 0-5Z" fill="#fff5d9"/>
    <path d="M16 3.5v14" stroke="#ff604d" stroke-width="2.5"/>
    <path d="M19 8q2 2.5 0 5m2-8q4 5.5 0 11" stroke="#fff8cf" stroke-width="1.6"/>
  </g>`,
  bridge: '<path d="M2 16h20M5 4v16M19 4v16M2 9l3-4q7 13 14 0l3 4M9 10v6m6-6v6"/>',
  device: '<path d="M4 21V3h12v18M2 21h16M12 12v1M18 8l2 2 3-4"/>',
  heat: '<path d="M12 22C2 22 3 13 7 9c-1 5 4 3 4-7 10 7 13 20 1 20Z" fill="#ff8357"/><path d="M12 20q-4-1 1-8 4 7-1 8" fill="#ffdf72" stroke="none"/>',
  leaf: '<path d="M5 18C0 8 10 6 21 3q-1 21-16 15Zm-2 3 13-12"/>',
  tunnel: '<path d="M3 20v-9a9 9 0 1 1 18 0v9zM7 20v-9a5 5 0 1 1 10 0v9M10 14l2 2 2-2m-2 2v-6"/>',
  scan: '<circle cx="12" cy="12" r="9"/><path d="M12 12l7-7m-2 7a5 5 0 11-5-5"/>',
  jump: '<path d="M3 12h16m-5-5 5 5-5 5M6 7a8 8 0 100 10"/>',
  ride: '<path d="M5 15V7q0-5 7-5t7 5v8q0 3-3 3H8q-3 0-3-3ZM5 11h14M5 6h14m-10 8h.1m6 0h.1M8 18l-3 4m11-4 3 4"/>',
  jam: '<path d="M3 4l18 16M2 8q3-3 5-3m5-1q5 0 10 4M5 12q3-3 6-3m5 1 3 2M9 16q3-3 6 0m-3 3h.1"/>',
  disable: `<g stroke="#260e23" stroke-width="1.5">
    <path fill="#f6fbff" d="M2 22q1-6 5-10l6-6 5 5-6 6q-4 4-10 5Z"/>
    <path fill="#9fd6eb" stroke="none" d="m3.6 20.5 11-11 2.2 1.6-5.6 5.5q-3.1 3-7.6 3.9Z"/>
    <path fill="#482039" d="m13.4 7 5.4-5.4q.8-.8 1.6 0l2 2q.8.8 0 1.6L17 10.6Z"/>
    <path stroke="#ff806c" stroke-width="1.1" d="m18.7 4.5.9.8m-3 1.3.9.9"/>
    <path fill="#ffba58" d="m11.2 6.2 1.9-1.9 6.6 6.6-1.9 1.9Z"/>
  </g>`,
  locate: '<path d="M4 11l16-7-7 16-2-7z"/>',
}
export function icon(key) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  s.setAttribute('viewBox', '0 0 24 24')
  s.setAttribute('aria-hidden', 'true')
  s.innerHTML = icons[key]
  return s
}
export function iconBtn(key, title, fn) {
  const b = btn('', 'icon', fn)
  b.title = title
  b.setAttribute('aria-label', title)
  return add(b, icon(key))
}
export function badge(id) {
  const b = el('b', 'badge c' + id, id)
  return b
}
export function dialog(title, close) {
  const mask = $('#modal'),
    box = el('section', 'panel')
  add(box, add(el('header'), el('h2', '', title), iconBtn('close', '关闭', close)))
  mask.replaceChildren(box)
  mask.hidden = false
  return box
}
export function instructions(close) {
  const box = dialog('航行手册', close)
  const rows = [
    [
      '巡航组',
      '点任务查看位置，手动前往标记舱室。靠近终端完成 4 项检修。全队完成任务或投出所有潜伏者即胜利。',
    ],
    [
      '潜伏者',
      '4–7 人有 1 名，8–12 人有 2 名。靠近目标，刀键亮起后确认座号，点刀键或按 Q 击杀。伪装检修不增加进度。引发故障后 35 秒内无人修复、人数持平或 7 分钟航行时间耗尽即获胜。',
    ],
    [
      '语音与文字',
      '点右上角麦克风，选「加入收听」，再选「启用按住说话」或「持续发言」。探索时靠近才能听清，墙壁和暗道隔音。会议中可全员收听和使用文字。出局后只能收听和阅读，结算后恢复。换频道或重连后需重新开麦。',
    ],
    [
      '现场与会议',
      '靠近面罩显示双叉的倒地角色后，点警灯报告尸体。每人还可在中央台点扩音喇叭召集一次会议。先讨论 12 秒，再匿名投票 35 秒。平票、跳过票最多时无人出局，超时算跳过。报告会中断故障。',
    ],
    [
      '设备和证据',
      '公共任务是所有巡航员共同分到、各自完成的工序。长程任务在第一台设备启动后需等待 12 秒，期间可做其他任务。可见任务开启时，附近会看到巡航员专属的认证特效，模拟检修不能触发。',
    ],
    [
      '路线与抢修',
      '图上的虚线是活动桥。到任一端展开 22 秒捷径。故障时须修复两座红色节点，可以分头抢修或由一人依次完成。门禁、暖炉、雨水塔等提供额外交互。',
    ],
    [
      '专长与回声',
      '货箱和设备会挡路，躲到背面也能避开视线。活人可进入紫色暗道，隐蔽穿行 2 秒，离开后冷却 16 秒。跃迁师和潜伏者还能在跃迁井间跳转。观测员能扫描各舱人数。失联后化为回声，继续完成检修，无法发言、投票或使用技能。',
    ],
    [
      '操作',
      'WASD、方向键或左下摇杆移动。右下角的圆形按钮位置固定，灰色表示暂不可用。点扳手检修，点警示三角抢修。M 打开地图，E 执行标有 E 的操作，R 报告尸体，Q 出刀。Esc 关闭弹窗。'
    ],
  ]
  for (const [title, body] of rows) add(box, el('h3', '', title), el('p', '', body))
}
export function puzzle(map, job, submit, close, visual = true) {
  const box = dialog(missionTitle(map, job, visual), close)
  box.dataset.kind = String(job.kind)
  add(box, el('b', 'procedure', mechanism[job.kind] + (job.next >= 0 ? ' · 启动后可离开，12 秒后继续' : '')))
  const hint = el('p'),
    board = el('div', 'puzzle'),
    code = jobCode(job)
  add(box, hint, board)
  const keys = [],
    names = ['月', '日', '星', '云']
  if (job.kind === 4) {
    hint.textContent = '依次点选两端相同的符号，接通四路信号。'
    const wires = el('canvas', 'wires')
    wires.width = 440
    wires.height = 244
    const left = el('div', 'jack'),
      right = el('div', 'jack')
    board.classList.add('sockets')
    add(board, wires, left, right)
    const shapes = ['▲', '◆', '●', '✚'],
      palette = ['#ff8c81', '#60e0ff', '#ffd258', '#8bedb4']
    const ctx = wires.getContext('2d')
    let active = -1
    for (let i = 0; i < 4; i++) {
      const pin = btn(shapes[i], 'plug c' + [3, 2, 1, 5][i], () => {
        if (active >= 0) left.children[active].classList.remove('lit')
        active = i
        pin.classList.add('lit')
      })
      const j = code.indexOf(i)
      const plug = btn(shapes[j], 'plug c' + [3, 2, 1, 5][j], () => {
        if (active !== j) {
          hint.textContent = '信号不匹配，请先点左侧相同的符号。'
          return
        }
        ctx.strokeStyle = palette[j]
        ctx.lineWidth = 6
        ctx.beginPath()
        ctx.moveTo(35, 31 + 61 * j)
        ctx.bezierCurveTo(215, 31 + 61 * j, 225, 31 + 61 * i, 405, 31 + 61 * i)
        ctx.stroke()
        left.children[j].disabled = true
        plug.disabled = true
        active = -1
        keys[j] = i
        hint.textContent = '已接通 ' + keys.filter(Number.isInteger).length + ' / 4'
        if (keys.filter(Number.isInteger).length === 4) submit(keys)
      })
      add(left, pin)
      add(right, plug)
    }
    return
  }
  if (job.kind === 5) {
    hint.textContent = '滑过或轻触五处堵塞物，清理滤网。'
    board.classList.add('filter')
    const clean = (b) => {
      if (b.disabled) return
      b.disabled = true
      keys.push(keys.length)
      if (keys.length === 5) submit(keys)
    }
    for (let i = 0; i < 5; i++) {
      const b = btn(['✦', '✱', '✷', '✹', '✤'][i], 'dust', () => clean(b))
      b.style.left = 8 + ((job.code + i * 33) % 72) + '%'
      b.style.top = 8 + ((job.code * 3 + i * 26) % 66) + '%'
      board.append(b)
    }
    board.onpointermove = (e) => {
      if (!e.buttons) return
      const b = document.elementFromPoint(e.clientX, e.clientY)
      if (b?.classList.contains('dust')) clean(b)
    }
    return
  }
  if (job.kind === 6) {
    hint.textContent = '锁定移动的亮点，连续捕获 3 次信号。'
    board.classList.add('scope')
    const star = btn('✦', 'target', () => {
      keys.push(code[keys.length])
      if (keys.length === 3) submit(keys)
      else locate()
    })
    const locate = () => {
      const i = code[keys.length]
      star.style.left = 13 + ((i * 43) % 66) + '%'
      star.style.top = 12 + ((i * 23) % 58) + '%'
      star.textContent = '✦ ' + (keys.length + 1)
    }
    locate()
    board.append(star)
    return
  }
  if (job.kind === 7) {
    hint.textContent = '按住蓄能，在绿色区间内松开。也可用空格键。'
    board.classList.add('press')
    const bar = el('div', 'tank'),
      fill = el('div', 'fill'),
      zone = el('div', 'zone')
    const target = code[0] * 12 + 13
    zone.style.left = target - 10 + '%'
    add(bar, fill, zone)
    let t = 0,
      level = 0,
      raf
    const tick = () => {
      if (!bar.isConnected) return
      level = Math.min(100, (performance.now() - t) / 23)
      fill.style.width = level + '%'
      if (level < 100) raf = requestAnimationFrame(tick)
    }
    const start = () => {
      if (t) return
      t = performance.now()
      tick()
    }
    const release = () => {
      if (!t) return
      t = 0
      cancelAnimationFrame(raf)
      if (Math.abs(level - target) <= 10) submit(code)
      else hint.textContent = level > target ? '注入过量，请重试。' : '蓄能不足，请重试。'
    }
    const valve = btn('按住蓄能', 'primary hold')
    valve.onpointerdown = (e) => {
      valve.setPointerCapture(e.pointerId)
      start()
    }
    valve.onpointerup = release
    valve.onpointercancel = () => {
      cancelAnimationFrame(raf)
      t = 0
    }
    valve.onkeydown = (e) => {
      if (e.code === 'Space') start()
    }
    valve.onkeyup = (e) => {
      if (e.code === 'Space') release()
    }
    add(board, bar, valve)
    return
  }
  if (job.kind === 8) {
    hint.textContent = '分离和其余五个图案不同的样本。'
    board.classList.add('samples')
    const shapes = ['⠿', '⠯', '⠷', '⠾']
    for (let i = 0; i < 6; i++) {
      const b = btn(shapes[(job.code + (code[0] === i ? 1 : 0)) % 4], 'sample', () => {
        if (i === code[0]) submit([i])
        else {
          hint.textContent = '这是正常样本，继续辨认。'
          b.disabled = true
        }
      })
      board.append(b)
    }
    return
  }
  if (job.kind === 9) {
    hint.textContent = '分别调整两组阀门，将读数对准目标。'
    board.classList.add('valves')
    for (const [i, value] of code.entries()) {
      const readout = el('b'),
        dial = el('div', 'dial')
      keys[i] = 0
      const turn = (n) => {
        keys[i] = Math.max(0, Math.min(7, keys[i] + n))
        readout.textContent = keys[i] + ' / ' + value
        dial.style.transform = 'rotate(' + (-120 + keys[i] * 34) + 'deg)'
        readout.classList.toggle('good', keys[i] === value)
      }
      turn(0)
      add(
        board,
        add(
          el('div', 'valve'),
          dial,
          readout,
          add(
            el('div', 'pair'),
            btn('−', '', () => turn(-1)),
            btn('+', '', () => turn(1)),
          ),
        ),
      )
    }
    add(
      box,
      btn('锁定阀门', 'primary', () => {
        if (keys.join() === code.join()) submit(keys)
        else hint.textContent = '请让两组读数都变为绿色。'
      }),
    )
    return
  }
  if (job.kind === 0 || job.kind === 2) {
    const memory = job.kind === 2
    const reset = () => {
      keys.length = 0
      hint.textContent = memory
        ? '依次输入  ' + code.map((n) => names[n]).join('  ·  ')
        : '按 1 至 5 的顺序激活脉冲'
    }
    reset()
    for (const k of memory ? [0, 1, 2, 3] : [3, 1, 5, 2, 4].map((i) => 1 + ((i + job.code) % 5))) {
      const b = btn(memory ? names[k] : k, 'pad', () => {
        if (k !== code[keys.length]) {
          reset()
          hint.textContent = '顺序有误，' + hint.textContent
          for (const child of board.children) child.disabled = false
          return
        }
        keys.push(k)
        if (!memory) b.disabled = true
        hint.textContent = memory
          ? code.map((n, i) => (i < keys.length ? '✓' : names[n])).join('  ·  ')
          : '已激活 ' + keys.length + ' / 5'
        if (keys.length === code.length) submit(keys)
      })
      add(board, b)
    }
  } else {
    const phase = job.kind === 3,
      n = phase ? 4 : 8
    const display = (i) => (phase ? ['↑', '→', '↓', '←'][i] : i)
    hint.textContent = '点击调整至  ' + code.map(display).join('   /   ')
    code.forEach((k, i) => {
      keys.push((k + 1 + i) % n)
      const b = btn(display(keys[i]), 'pad', () => {
        keys[i] = (keys[i] + 1) % n
        b.textContent = display(keys[i])
        b.classList.toggle('ok', keys[i] === k)
      })
      add(board, b)
    })
    add(
      box,
      btn('确认同步', 'primary', () => {
        if (keys.join() === code.join()) submit(keys)
        else hint.textContent = '尚未对齐，目标为  ' + code.map(display).join('   /   ')
      }),
    )
  }
}
export function soundFx() {
  let ctx,
    bus,
    quiet = false,
    on = true
  function arm() {
    if (!on || !window.AudioContext) return
    try {
      if (!ctx) {
        ctx = new AudioContext()
        bus = ctx.createGain()
        bus.gain.value = quiet ? 0.2 : 1
        bus.connect(ctx.destination)
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    } catch {}
  }
  window.addEventListener('pointerdown', arm)
  window.addEventListener('keydown', arm)
  function play(notes = [540]) {
    if (!on || !ctx) return
    notes.forEach((f, i) => {
      const a = ctx.currentTime + i * 0.115,
        o = ctx.createOscillator(),
        g = ctx.createGain()
      o.type = 'sine'
      o.frequency.value = f
      g.gain.setValueAtTime(0.075, a)
      g.gain.exponentialRampToValueAtTime(0.0001, a + 0.29)
      o.connect(g)
      g.connect(bus)
      o.start(a)
      o.stop(a + 0.32)
    })
  }
  return {
    play,
    duck(active) {
      if (quiet === active) return
      quiet = active
      if (bus) bus.gain.setTargetAtTime(active ? 0.2 : 1, ctx.currentTime, active ? 0.018 : 0.16)
    },
    toggle() {
      on = !on
      arm()
      play()
      return on
    },
  }
}
