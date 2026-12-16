import { connect } from './sdk/client.js'
import host from '/config.js'
import { C, K, R, labels, name, delta, tileURL } from './catalog/public.js'
import {
  $,
  div,
  btn,
  img,
  portrait,
  human,
  player,
  el,
  shortName,
  traitsBox,
  icon,
  modal,
  toast,
  sound,
  chime,
} from './ui.js'
const root = $('main'),
  sheet = $('#sheet')
let v,
  d,
  me,
  choice,
  phase,
  selectedGroup = '',
  enabled = false,
  pending = false,
  online = true,
  floor = null,
  zoom = 1,
  pan = [0, 0],
  follow = '',
  openPanel = '',
  lastChat = 0
const stage = {
  draft: '集结',
  explore: '探索',
  brief: '作祟揭示',
  haunt: '作祟',
  monster: '怪物行动',
  end: '终局',
}
const pill = (txt, cls = '') => el('span', 'pill ' + cls, txt)
function show(title, body, id = '') {
  openPanel = id
  modal(title, body)
}
sheet.onclose = () => (openPanel = '')
sheet.onclick = (e) => {
  if (e.target === sheet) {
    const b = sheet.getBoundingClientRect()
    if (e.clientX < b.left || e.clientY < b.top || e.clientX > b.right || e.clientY > b.bottom) sheet.close()
  }
}
function submit(a) {
  if (!v?.canAct || pending || !online || v.status !== 'active') return
  const id = crypto.randomUUID()
  pending = true
  root.classList.add('pending')
  if (enabled) chime(a.type === 'chat' ? 200 : 340)
  sdk
    .act(a, v.window, id)
    .catch(async (err) => {
      try {
        const receipt = await sdk.receipt(id)
        if (!receipt) throw err
      } catch {
        toast(err.message || '未确认操作，请查看最新局面')
      }
      await sdk.refresh().catch(() => {})
    })
    .finally(() => {
      pending = false
      root.classList.remove('pending')
    })
}
function choose(a) {
  if (!a || !v.canAct || !online || pending) return
  if (sheet.open) sheet.close()
  selectedGroup = ''
  submit({ type: 'choose', rev: d.rev, id: a.id })
}
function toolbar() {
  const media = btn(
    icon(enabled ? 'sound' : 'mute'),
    () => {
      enabled = !enabled
      sound(enabled, d.scenario)
      if (enabled) chime()
      render()
    },
    'tool',
    '音乐与音效' + (enabled ? '已开启' : '已关闭'),
  )
  return div(
    'toolbar',
    btn([icon('book'), '玩法'], guide, 'tool guide'),
    media,
    btn(icon('mic'), () => sdk.openVoice().catch(() => toast('请在平台内开启语音')), 'tool', '对局语音'),
    btn(
      [icon('chat'), d.chat.length > lastChat ? el('i', 'dot') : null].filter(Boolean),
      chat,
      'tool',
      '全桌聊天',
    ),
    btn(icon('leave'), () => sdk.back().catch((e) => toast(e.message)), 'tool', '返回好友房'),
  )
}
function guide() {
  show(
    '古宅手册',
    div(
      'copy',
      ...[
        [
          '选择探索者',
          '同色两人共用一块角色板，一局只能出场一位。最后一人选好后，生日即将到来的探索者先行动。',
        ],
        [
          '穿过房门',
          '点亮起的门探索，选择房间朝向，再确认摆放。点相邻的可达房间可以移动。滚轮缩放，拖动地图查看其他区域。跨楼层可用右侧行动栏。',
        ],
        [
          '属性与物品',
          '亮格表示当前刻度，金点代表初始刻度。点人物查看状态，点背包阅读卡牌。受到伤害时由受影响的玩家分配。',
        ],
        ['揭开预兆', '探索新房间时按标志抽牌。抽到预兆后结束回合，掷六骰总和低于已揭示预兆数才会触发作祟。'],
        [
          '阅读自己的剧本',
          '请勿向其他阵营展示手册。本版有 7 个重点剧本提供专项自动步骤，其余按手册与桌面工具协作处理。辅助剧本的结算需全桌真人同意。',
        ],
        ['对话与离席', '聊天面向全桌。作祟简报中的公开阵营分组语音由宿主提供。离席后请在房间有效期内返回。'],
      ].map(([a, b]) => div('paragraph', el('h3', '', a), el('p', '', b))),
    ),
  )
}
function chat() {
  lastChat = d.chat.length
  const list = div(
    'chat-list',
    ...d.chat.map((m) => el('p', '', el('strong', '', human(v, m.seat) + '　'), m.text)),
  )
  const box = el('input', '')
  box.placeholder = '全桌可见，请勿发送秘密'
  box.maxLength = 120
  const send = () => {
    if (box.value.trim() && !pending) {
      submit({ type: 'chat', text: box.value.trim() })
      box.value = ''
    }
  }
  box.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) send()
  }
  show('全桌聊天', div('', list, v.canAct ? div('send', box, btn('发送', send, 'gold')) : null), 'chat')
  list.scrollTop = list.scrollHeight
  box.focus()
}
function draft() {
  const available = d.actions.filter((a) => a.hero)
  const myId = me?.hero
  if (myId) choice = myId
  if (!choice || !C[choice] || (available.length && !available.some((a) => a.hero === choice)))
    choice =
      available.find((a) => a.hero === 'heather_granville')?.hero || available[0]?.hero || Object.keys(C)[0]
  const hero = C[choice],
    pick = available.find((a) => a.hero === choice)
  const selected = d.players.filter((p) => p.hero)
  const options = Object.values(C).map((c) => {
    const taken = d.players.find((p) => p.hero && C[p.hero].color === c.color)
    const b = btn(
      [
        portrait(c.id),
        el('span', '', shortName(c.id)),
        ...(taken ? [el('small', '', taken.hero === c.id ? human(v, taken.seat) : '同色已选')] : []),
      ],
      !myId && !taken
        ? () => {
            choice = c.id
            if (enabled) chime(260)
            render()
          }
        : null,
      'candidate ' + (choice === c.id ? 'chosen ' : '') + (taken ? 'taken' : ''),
      c.name_zh,
    )
    return b
  })
  const roster = div(
    'roster',
    v.players.map((x) =>
      div(
        'seat',
        player(v, x.seat)?.hero ? portrait(player(v, x.seat).hero) : el('i', 'empty', String(x.seat)),
        el('span', '', x.name + (x.seat === v.me.seat ? ' · 我' : '')),
      ),
    ),
  )
  const title = div(
    'title-art',
    div('kicker', el('i', 'rule'), 'BETRAYAL AT HOUSE ON THE HILL', el('i', 'rule')),
    el('h1', '', '山中小屋'),
    div('subtitle', '探索古宅　◆　揭开预兆　◆　逃出生天'),
  )
  const details = div(
    'character-info',
    div(
      'person',
      portrait(hero.id),
      div(
        'who',
        el('h2', '', hero.name_zh),
        el('small', '', hero.name_en),
        div('age', hero.age + ' 岁　·　' + hero.birthday + '　·　' + hero.hobbies_zh.join(' / ')),
      ),
    ),
    traitsBox(choice),
  )
  const panel = div(
    'dossier',
    div(
      'heading',
      div('', div('eyebrow', 'EXPLORERS  /  01'), el('h2', '', '选择探索者')),
      pill(selected.length + ' / ' + d.players.length + ' 已选'),
    ),
    div('candidates', options),
    details,
    btn(
      [
        myId
          ? '等待其他探索者'
          : !me
            ? '正在旁观'
            : !v.canAct
              ? '等待控制权'
              : '以' + shortName(choice) + '的身份进入',
        icon('arrow'),
      ],
      me && v.canAct && pick ? () => choose(pick) : null,
      'gold lock',
    ),
  )
  return div(
    'draft',
    div('story', title, div('at-table', div('eyebrow', '同桌玩家　/　' + v.players.length + ' 人'), roster)),
    panel,
  )
}
function handbook() {
  const h = d.scenario
  if (!h) return
  show(
    '第 ' + h.number + ' 夜 · ' + h.title,
    div(
      'copy',
      div('flags', pill(h.role, 'red'), pill(h.manual ? '手册辅助' : '专项裁定')),
      h.special ? div('secret', h.special) : null,
      h.tokens.length ? div('secret', '你的暗标　' + h.tokens.join('　')) : null,
      h.rules.length
        ? h.rules.map((r) => el(r.kind === 'heading' ? 'h3' : 'p', r.kind === 'stats' ? 'secret' : '', r.text))
        : el('p', '', '旁观者无法阅读阵营手册。'),
    ),
    'handbook',
  )
}
function card(id) {
  const c = K[id]
  if (!c) return
  show(
    c.name_zh,
    div(
      'card-view',
      img('boot/cards_backs/card_back_' + c.type + '.webp'),
      div(
        'copy',
        pill(labels[c.type]),
        el('h3', '', c.name_en),
        ...c.rules_zh.map((t) => el('p', '', t)),
        el(
          'small',
          '',
          [
            c.transfer.trade ? '可交易' : '不可交易',
            c.transfer.drop ? '可放下' : '不可放下',
            c.transfer.steal ? '可夺取' : '不可夺取',
          ].join('　'),
        ),
      ),
    ),
  )
}
function details(p) {
  const x = v.players.find((y) => y.seat === p.seat)
  show(
    human(v, p.seat) + ' · ' + name(p.hero),
    div(
      'copy',
      div(
        'person',
        portrait(p.hero),
        div(
          'who',
          el('strong', '', String(x.seat) + ' 号位　' + (x.bot ? '机器人' : '探索者')),
          el('p', '', p.at ? name(p.at) : '位置未知'),
          el('small', '', '局内 ID　' + x.id),
        ),
      ),
      traitsBox(p.hero, p),
      el('h3', '', '物品与预兆'),
      div('chips', p.bag.length ? p.bag.map((id) => btn(name(id), () => card(id), 'chip')) : '暂未持有'),
      el(
        'p',
        '',
        p.status.join(' · '),
        p.herbs ? ' 草药 ×' + p.herbs : '',
        p.keys ? ' 钥匙 ×' + p.keys : '',
        p.clues.length ? ' 线索 ' + p.clues.join('、') : '',
      ),
    ),
  )
}
function inspect(t) {
  const r = R[t.id]
  show(
    name(t.id),
    div(
      'copy',
      img(tileURL(t.id), 'detail-tile'),
      div('flags', pill(labels[t.floor]), pill(labels[r.symbol])),
      ...r.rules_zh.map((x) => el('p', '', x)),
      el('p', '', t.marks.join(' · ')),
      ...t.drops.map((id) => btn(name(id), () => card(id), 'chip')),
    ),
  )
}
function seatList() {
  return div(
    'players',
    d.players.map((p) => {
      const x = v.players.find((x) => x.seat === p.seat)
      return btn(
        [
          portrait(p.hero),
          div(
            'id',
            el('b', '', human(v, p.seat) + (p.seat === v.me.seat ? ' · 我' : '')),
            el(
              'small',
              '',
              p.dead
                ? '已倒下'
                : (p.at ? name(p.at) : '隐形') +
                    (p.timer ? ' · 项圈 ' + p.timer : p.badge ? ' · ' + p.badge : ''),
            ),
          ),
          el('span', 'seatno', x.bot ? 'AI' : p.seat + ''),
        ],
        () => details(p),
        'player ' + (d.turn === p.seat ? 'playing ' : '') + (p.dead ? 'dead' : ''),
      )
    }),
  )
}
function brief() {
  const h = d.scenario
  return div(
    'brief',
    div('eyebrow', 'HAUNT　/　' + String(h.number).padStart(2, '0')),
    el('h1', '', h.title),
    div('flags', pill('你的身份 · ' + h.role, 'red'), pill(h.manual ? '手册辅助' : '专项裁定')),
    el('p', '', h.rules[0]?.text || '请等待探索者阅读各自的秘密手册。'),
    h.tokens.length ? div('secret', '暗标　' + h.tokens.join('　')) : null,
    div(
      'flags',
      btn([icon('book'), '阅读个人手册'], handbook, 'outlined'),
      d.actions.length && v.canAct
        ? btn('已读，进入作祟', () => choose(d.actions[0]), 'gold')
        : el('span', 'muted', '已读 ' + d.players.filter((p) => p.read).length + ' / ' + d.players.length),
    ),
  )
}
let rotateIndex = 0,
  rotateRev = -1
function mapView() {
  const pos = d.phase === 'monster' ? d.scenario?.mummy?.at : player(v, d.turn)?.at || me?.at
  const opts = v.canAct ? d.actions.filter((a) => a.tile) : []
  if (rotateRev !== d.rev || rotateIndex >= opts.length) {
    rotateIndex = 0
    rotateRev = d.rev
  }
  const preview = opts[rotateIndex]?.tile
  const point = preview || d.board.find((t) => t.id === pos) || d.board[0]
  if (follow !== [pos, point.floor, d.turn].join() || !floor) {
    floor = point.floor
    pan = [0, 0]
    follow = [pos, point.floor, d.turn].join()
  }
  const canvas = div('canvas'),
    viewport = div('viewport', canvas)
  const tiles = d.board.filter((t) => t.floor === floor && (!preview || preview.id !== t.id))
  const center = point.floor === floor ? point : tiles[0] || point
  function put(node, x, y) {
    node.style.left = (x - center.x) * 100 + '%'
    node.style.top = (y - center.y) * 100 + '%'
    canvas.append(node)
  }
  const entries = preview && preview.floor === floor ? [...tiles, preview] : tiles
  for (const t of entries) {
    const isGhost = preview === t,
      r = R[t.id],
      go = d.actions.find((a) => a.group === '移动' && a.to === t.id)
    const art = img(tileURL(t.id), 'room-art')
    art.style.transform = 'rotate(' + t.rot * 90 + 'deg)' + (t.id === 'underground_lake' ? ' scaleX(-1)' : '')
    const occupants = d.players.filter((q) => !q.dead && q.at === t.id)
    const tokens = div(
      'pawns',
      occupants.map((p) =>
        div(
          'pawn ' + (me?.seat === p.seat ? 'self ' : '') + (d.turn === p.seat ? 'current' : ''),
          portrait(p.hero),
          el('b', '', String(p.seat)),
        ),
      ),
    )
    const notes = [
      ...t.marks,
      ...t.drops.map(name),
      ...(d.scenario?.units || []).filter((m) => m.at === t.id).map((m) => m.label + (m.stun ? '·晕' : '')),
    ]
    if (d.scenario?.mummy?.at === t.id) notes.push('木乃伊')
    const node = btn(
      [
        art,
        el('span', 'roomname', t.gone ? '已坍塌' : name(t.id)),
        el('span', 'symbol ' + r.symbol, { item: '物', omen: '兆', event: '事' }[r.symbol] || ''),
        tokens,
        el('small', 'marks', notes.join(' · ')),
      ],
      () => {
        if (go && v.canAct) choose(go)
        else if (isGhost && v.canAct) choose(opts[rotateIndex])
        else inspect(t)
      },
      'tile ' + (t.gone ? 'gone ' : isGhost ? 'ghost ' : go ? 'reachable ' : '') + (t.id === pos ? 'here' : ''),
      name(t.id),
    )
    put(node, t.x, t.y)
    if (t.id === pos && v.canAct)
      for (const a of d.actions.filter((a) => a.group === '探索')) {
        const [dx, dy] = delta[a.d]
        put(
          btn([el('b', '', '＋'), el('small', '', a.label)], () => choose(a), 'door'),
          t.x + dx,
          t.y + dy,
        )
      }
  }
  function transform() {
    canvas.style.transform = 'translate(' + pan[0] + 'px,' + pan[1] + 'px) scale(' + zoom + ')'
  }
  const scale = (n) => {
    zoom = Math.min(1.7, Math.max(0.35, zoom + n))
    transform()
  }
  transform()
  viewport.onwheel = (e) => {
    e.preventDefault()
    scale(e.deltaY < 0 ? 0.1 : -0.1)
  }
  let drag = null,
    moved = false
  viewport.onpointerdown = (e) => {
    drag = [e.clientX, e.clientY, ...pan]
    moved = false
  }
  viewport.onpointermove = (e) => {
    if (!drag) return
    const x = e.clientX - drag[0],
      y = e.clientY - drag[1]
    if (x * x + y * y < 36) return
    moved = true
    viewport.setPointerCapture(e.pointerId)
    pan = [drag[2] + x, drag[3] + y]
    transform()
  }
  viewport.onpointerup = viewport.onpointercancel = () => (drag = null)
  viewport.addEventListener(
    'click',
    (e) => {
      if (moved) {
        e.stopPropagation()
        moved = false
      }
    },
    true,
  )
  const tabs = div(
    'floors',
    ['upper', 'ground', 'basement'].map((k) =>
      btn(
        labels[k],
        () => {
          floor = k
          pan = [0, 0]
          render()
        },
        k === floor ? 'active' : '',
      ),
    ),
  )
  const ctrls = div(
    'zoom',
    btn('−', () => scale(-0.15)),
    btn(
      icon('pin'),
      () => {
        pan = [0, 0]
        zoom = 1
        floor = point.floor
        render()
      },
      '',
      '回到当前房间',
    ),
    btn('＋', () => scale(0.15)),
  )
  return div(
    'map',
    div('rose', el('i', ''), el('b', '', 'N')),
    viewport,
    tabs,
    ctrls,
    div('floor-name', labels[floor] + '　·　' + tiles.length + ' 间'),
    opts.length
      ? div(
          'rotation',
          btn('‹', () => {
            rotateIndex = (rotateIndex + opts.length - 1) % opts.length
            floor = opts[rotateIndex].tile.floor
            render()
          }),
          btn(opts[rotateIndex].label, () => choose(opts[rotateIndex]), 'gold'),
          btn('›', () => {
            rotateIndex = (rotateIndex + 1) % opts.length
            floor = opts[rotateIndex].tile.floor
            render()
          }),
        )
      : null,
  )
}

function journal() {
  show(
    '长夜记录',
    div(
      'copy',
      div(
        'flags',
        Object.entries(d.counts).map(([k, n]) => pill((labels[k] || '房间') + '余 ' + n)),
      ),
      ...d.history.map((t) => el('p', 'entry', t)),
    ),
  )
}
function controls() {
  if (d.phase === 'brief')
    return div(
      'controls',
      el('h2', '', '等待同桌阅读'),
      div(
        'chips',
        d.players.map((p) => pill(human(v, p.seat) + (p.read ? ' · 已读' : ' · 阅读中'))),
      ),
    )
  const h = d.scenario,
    actor = d.ask ?? d.turn,
    active = d.actions.length > 0 && v.canAct && online
  const winner = (seats) => seats.map((i) => human(v, i)).join('、') || '无人'
  if (d.result)
    return div(
      'controls',
      div('eyebrow', 'EPILOGUE'),
      el('h2', '', '长夜终局'),
      el('p', '', d.result.reason),
      el('p', '', '获胜者　' + winner(d.result.seats)),
      btn('返回房间', () => sdk.back(), 'gold lock'),
    )
  const end = d.actions.find((a) => a.group === '回合')
  const options = d.actions.filter((a) => a !== end)
  const groups = [...new Set(options.map((a) => a.group))]
  if (!groups.includes(selectedGroup))
    selectedGroup = groups.find((g) => !['移动', '探索', '桌面'].includes(g)) || groups[0]
  const last = d.last,
    roll = d.dice
  const status = !online
    ? '重新连接中…'
    : !me
      ? '旁观中'
      : !v.canAct
        ? '等待接管'
        : active
          ? '轮到你了'
          : '等待 ' + human(v, actor)
  const prompt = d.proposal
    ? '提议胜者 · ' + winner(d.proposal.w)
    : d.prompt || (d.phase === 'monster' ? '怪物行动' : human(v, actor) + ' 的回合')
  const line = h
    ? [
        h.round ? '轮次 ' + h.round : '',
        h.progress ? '进度 ' + h.progress : '',
        h.herbs ? '草药 ' + h.herbs : '',
        ...Object.entries(h.counters).map(([k, n]) => k + ' ' + n),
      ]
        .filter(Boolean)
        .join('　')
    : ''
  return div(
    'controls',
    div('heading', div('eyebrow', status), pill('剩余 ' + d.steps + ' 步')),
    el('h2', '', prompt),
    d.hint ? div('secret', d.hint) : null,
    h
      ? btn(
          [icon('book'), '#' + h.number + ' ' + h.title + ' · ' + (h.manual ? '手册辅助' : h.role)],
          handbook,
          'chapter',
        )
      : null,
    line ? el('p', 'muted', line) : null,
    !last && d.phase === 'explore'
      ? el(
          'p',
          'tips',
          active
            ? '点击亮起的门探索新房间，或进入相邻房间。探索到有标志的房间后自动抽牌。'
            : '等待同伴行动时，可切换楼层或点选人物查看物品和属性。',
        )
      : null,
    last
      ? btn(
          [
            img('boot/cards_backs/card_back_' + K[last.id].type + '.webp'),
            div(
              'id',
              el('small', '', human(v, last.seat) + ' · ' + labels[K[last.id].type]),
              el('b', '', name(last.id)),
            ),
            icon('arrow'),
          ],
          () => card(last.id),
          'card-link',
        )
      : null,
    roll
      ? div(
          'dice',
          el('small', '', roll.why),
          div(
            'faces',
            roll.faces.map((n) => img('boot/tokens/die_face_' + n + '.webp')),
            el('b', '', ' ' + roll.total + ' 点'),
          ),
        )
      : null,
    active && groups.length > 1
      ? div(
          'groups',
          groups.map((g) =>
            btn(
              g,
              () => {
                selectedGroup = g
                render()
              },
              g === selectedGroup ? 'active' : '',
            ),
          ),
        )
      : null,
    active
      ? div(
          'choices',
          options
            .filter((a) => a.group === selectedGroup)
            .map((a) => btn(a.label, () => choose(a), 'outlined')),
        )
      : null,
    active && end ? btn([end.label, icon('arrow')], () => choose(end), 'gold lock') : null,
  )
}
function board() {
  const aside = el(
    'aside',
    'console',
    seatList(),
    controls(),
    btn([icon('log'), el('span', '', d.history[0] || '长夜记录'), icon('arrow')], journal, 'journal'),
  )
  return div('table', d.phase === 'brief' ? brief() : mapView(), aside)
}
function render() {
  const intro = d.phase === 'draft'
  const header = el(
    'header',
    '',
    intro ? null : div('brand', icon('house'), '山中小屋'),
    intro
      ? null
      : div('meters', pill(stage[d.phase] + ' · ' + d.round + ' 轮'), pill('预兆 ' + d.omens + ' / 13', 'red')),
    !intro && me ? btn([icon('bag'), '背包 ' + me.bag.length], () => details(me), 'tool bag') : null,
    toolbar(),
  )
  root.className = (intro ? 'intro' : 'game') + (pending ? ' pending' : '')
  root.replaceChildren(header, intro ? draft() : board())
  if (!online) root.append(div('offline', '连接中断，正在等待平台同步…'))
}
const sdk = connect({
  host,
  onView(next) {
    if (next.status === 'aborted') {
      if (sheet.open) sheet.close()
      root.className = 'loading'
      root.replaceChildren(btn('本局已中止 · 返回房间', () => sdk.back(), 'gold'))
      v = null
      return
    }
    const change = v?.matchId !== next.matchId || v.me.seat !== next.me.seat || v.canAct !== next.canAct
    const updated = phase !== next.data.phase
    if (change || updated) {
      if (sheet.open) sheet.close()
      openPanel = ''
      selectedGroup = ''
      floor = null
      choice = null
      lastChat = 0
      zoom = 1
    }
    const old = d
    v = next
    d = v.data
    me = player(v, v.me.seat)
    phase = d.phase
    if (enabled && updated) sound(true, d.scenario)
    if (enabled && old?.rev !== d.rev && d.actions.length) chime(d.phase === 'brief' ? 123 : 396)
    render()
    if (sheet.open && openPanel === 'chat') {
      const input = $('.send input'),
        value = input?.value || ''
      chat()
      if (input) $('.send input').value = value
    } else if (sheet.open && openPanel === 'handbook' && old?.rev !== d.rev) handbook()
    else if (sheet.open && !openPanel && old?.rev !== d.rev && d.actions.length && !old?.actions.length)
      sheet.close()
  },
  onStatus(ok) {
    online = ok
    if (v) render()
    if (ok) sdk.refresh().catch(() => {})
  },
})
sdk.connected.catch(() => toast('连接超时，请从好友房重新进入'))
