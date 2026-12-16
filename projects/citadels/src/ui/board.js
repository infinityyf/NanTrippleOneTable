import { asset, hasAsset } from '../../sdk/resources.js'
import { CHARACTERS, CHARACTER_MAP, COLORS, COLOR_META, DISTRICT_TEMPLATES, cardInfo } from '../data.js'

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue
    if (k === 'class') node.className = v
    else if (k === 'onclick') node.onclick = v
    else if (k === 'disabled') node.disabled = Boolean(v)
    else node.setAttribute(k, String(v))
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue
    node.append(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child)
  }
  return node
}

function isBotSeat(view, seat) {
  return Boolean(view.players.find((row) => row.seat === seat)?.bot)
}

function seatName(view, seat) {
  const p = view.players.find((row) => row.seat === seat)
  return p ? p.name : `${seat} 号位`
}

function renderBotBadge(view, seat) {
  return isBotSeat(view, seat) ? h('span', { class: 'bot-badge', title: '平台 AI 机器人' }, '🤖 AI') : null
}

function renderAiThinking(label) {
  return h(
    'div',
    { class: 'ai-thinking' },
    h('span', {}, label),
    h('span', { class: 'thinking-dots', 'aria-hidden': 'true' }, h('i', {}), h('i', {}), h('i', {})),
  )
}

function hasKey(city, key) {
  return city.some((b) => cardInfo(b.cardId).key === key)
}

function effectiveBuildCost(city, cardId) {
  const info = cardInfo(cardId)
  let cost = info.cost
  if (info.color === 'purple' && info.key !== 'factory' && hasKey(city, 'factory')) {
    cost = Math.max(0, cost - 1)
  }
  return cost
}

function calcTax(city, rank) {
  const ch = CHARACTER_MAP[rank]
  if (!ch?.color) return 0
  return city.filter((b) => {
    const info = cardInfo(b.cardId)
    return info.color === ch.color || info.key === 'school_of_magic'
  }).length
}

/** Pure objective color counts & built unique purple names (no score or leader inference). */
function summarizeCityColors(city) {
  const counts = { yellow: 0, blue: 0, green: 0, red: 0, purple: 0 }
  const uniques = []
  for (const b of city) {
    const info = cardInfo(b.cardId)
    counts[info.color] += 1
    if (info.color === 'purple') uniques.push(info.name)
  }
  return { counts, uniques }
}

function renderColorPips(city) {
  const { counts } = summarizeCityColors(city)
  return h(
    'div',
    { class: 'color-pips', title: COLORS.map((c) => `${COLOR_META[c].name} ${counts[c]}`).join(' · ') },
    COLORS.map((c) => {
      const n = counts[c]
      return h(
        'span',
        { class: `pip pip-${c} ${n === 0 ? 'zero' : ''}`, title: `${COLOR_META[c].name}：${n} 座` },
        n > 0 ? n : '',
      )
    }),
  )
}

function renderCharImg(rank) {
  const ch = CHARACTER_MAP[rank]
  if (hasAsset(ch.asset)) {
    return h('img', { src: asset(ch.asset), alt: ch.name, loading: 'lazy' })
  }
  return h('span', {}, ch.roman)
}

function renderDistrictImg(color, alt, lazy = false) {
  const meta = COLOR_META[color]
  if (meta?.asset && hasAsset(meta.asset)) {
    return h('img', { src: asset(meta.asset), alt, ...(lazy ? { loading: 'lazy' } : {}) })
  }
  return null
}

function fanClassFor(index, total) {
  if (total <= 1) return ''
  if (total <= 6) return `fan-c${total} fan-i${index}`
  return 'fan-many'
}

export function createBoardRenderer({ root, onAct, onBack }) {
  const mobileMq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(max-width: 768px)') : null

  const ui = {
    lastKey: '',
    error: '',
    online: true,
    pending: false,
    isMobile: mobileMq ? mobileMq.matches : false,
    oppDensity: 'auto', // 'auto' | 'compact' | 'expanded'
    activeModal: null, // null | 'overview' | 'guide' | 'log' | 'characters' | 'opponent' | 'card'
    inspectSeat: null,
    inspectCardId: null,
    mobileTab: 'hand', // 'hand' | 'city'
    focusedHandCardId: null,
    lastSeenLogId: 0,
    panelMode: null, // 'quick_build' | 'magician' | 'warlord' | 'lab' | 'thieves_den' | null
    redrawSelection: new Set(),
    thievesDenCardId: null,
    thievesDenDiscards: new Set(),
  }

  const fx = {
    prevData: null,
    goldDelta: new Map(),
    newBuiltIds: new Set(),
    newHandIds: new Set(),
    shake: false,
    banner: null,
    bannerSeq: 0,
    clearTimer: null,
  }

  let currentView = null

  if (mobileMq) {
    const onMediaChange = (e) => {
      ui.isMobile = e.matches
      if (currentView) render(currentView, false)
    }
    if (mobileMq.addEventListener) mobileMq.addEventListener('change', onMediaChange)
    else if (mobileMq.addListener) mobileMq.addListener(onMediaChange)
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && ui.activeModal) {
        closeModal()
        if (currentView) render(currentView, false)
      }
    })
  }

  function closeModal() {
    ui.activeModal = null
    ui.inspectSeat = null
    ui.inspectCardId = null
  }

  function openModal(kind, extra = {}) {
    ui.activeModal = kind
    ui.inspectSeat = extra.seat ?? null
    ui.inspectCardId = extra.cardId ?? null
    if (kind === 'log' && currentView?.data?.log?.length) {
      ui.lastSeenLogId = currentView.data.log.at(-1).id
    }
    if (currentView) render(currentView, false)
  }

  function resetTransient() {
    ui.panelMode = null
    ui.redrawSelection.clear()
    ui.thievesDenCardId = null
    ui.thievesDenDiscards.clear()
    ui.focusedHandCardId = null
  }

  function computeDiffFx(view) {
    const data = view.data
    const prev = fx.prevData
    fx.prevData = data
    if (!prev) {
      ui.lastSeenLogId = data.log.at(-1)?.id ?? 0
      return
    }

    const goldDelta = new Map()
    const newBuiltIds = new Set()
    const newHandIds = new Set()
    let destroyed = false

    for (const p of data.players) {
      const oldP = prev.players.find((x) => x.seat === p.seat)
      if (!oldP) continue
      const diffG = p.gold - oldP.gold
      if (diffG !== 0) goldDelta.set(p.seat, diffG)

      const oldBuilt = new Set(oldP.city.map((b) => b.cardId))
      for (const b of p.city) {
        if (!oldBuilt.has(b.cardId)) newBuiltIds.add(b.cardId)
      }
      if (p.city.length < oldP.city.length) destroyed = true
    }

    if (data.me && prev.me && data.me.seat === prev.me.seat) {
      const oldHand = new Set(prev.me.hand)
      for (const id of data.me.hand) {
        if (!oldHand.has(id)) newHandIds.add(id)
      }
    }

    let banner = null
    if (data.phase === 'finished' && prev.phase !== 'finished') {
      banner = { text: '👑 城邦竣工 · 进入终局计分！', danger: false }
    } else if (destroyed) {
      banner = { text: '⚔️ 军阀攻城！一座地区化为废墟！', danger: true }
    } else if (data.assassinated && data.assassinated !== prev.assassinated) {
      banner = { text: `🗡️ 刺客宣告刺杀 ${data.assassinated} 号 · ${CHARACTER_MAP[data.assassinated].name}！`, danger: true }
    } else if (data.robbed && data.robbed !== prev.robbed) {
      banner = { text: `💰 盗贼盯上了 ${data.robbed} 号 · ${CHARACTER_MAP[data.robbed].name}！`, danger: false }
    } else if (data.firstCompleter && !prev.firstCompleter) {
      banner = { text: `🏛 ${seatName(view, data.firstCompleter)} 率先建满 ${data.targetDistricts} 座！本轮终局！`, danger: false }
    } else if (data.currentCharacter && data.currentCharacter !== prev.currentCharacter) {
      const ch = CHARACTER_MAP[data.currentCharacter]
      banner = { text: `📯 叫号 ${ch.rank} 号 · ${ch.name}（${seatName(view, data.activeSeat)}）`, danger: false }
    } else if (data.round !== prev.round) {
      banner = { text: `♛ 第 ${data.round} 轮选角开始 · 皇冠归属 ${seatName(view, data.crownSeat)}`, danger: false }
    }

    fx.goldDelta = goldDelta
    fx.newBuiltIds = newBuiltIds
    fx.newHandIds = newHandIds
    fx.shake = destroyed
    if (banner) {
      fx.bannerSeq += 1
      fx.banner = { id: fx.bannerSeq, ...banner }
    }

    if (fx.clearTimer) clearTimeout(fx.clearTimer)
    if (goldDelta.size || newBuiltIds.size || newHandIds.size || destroyed || banner) {
      fx.clearTimer = setTimeout(() => {
        fx.goldDelta.clear()
        fx.newBuiltIds.clear()
        fx.newHandIds.clear()
        fx.shake = false
        fx.banner = null
      }, 2400)
    }
  }

  function setStatus({ online, pending, error }) {
    if (online !== undefined) ui.online = online
    if (pending !== undefined) ui.pending = pending
    if (error !== undefined) ui.error = error
    if (currentView) render(currentView, false)
  }

  function submit(action) {
    if (!currentView || ui.pending || !ui.online || !currentView.canAct || currentView.status !== 'active') return
    onAct(action)
  }

  function resolveOpponentCompact(data, oppCount) {
    if (ui.isMobile) return true
    if (ui.oppDensity === 'compact') return true
    if (ui.oppDensity === 'expanded') return false
    return oppCount >= 4
  }

  /* ==================== 1. Top Rail (Desktop Medallion Rail + Mobile Mini Bar) ==================== */
  function renderTopRail(view, data, oppCount, isCompact) {
    const latestLogId = data.log.at(-1)?.id ?? 0
    const hasUnreadLog = latestLogId > ui.lastSeenLogId

    if (ui.isMobile) {
      const curRank = data.currentCharacter
      const roleTrigger = h(
        'button',
        {
          type: 'button',
          class: 'm-role-trigger',
          onclick: () => openModal('characters'),
          title: '查看 1–8 角色叫号进度',
        },
        curRank
          ? h('span', { class: 'm-role-avatar' }, renderCharImg(curRank))
          : h('span', { class: 'm-role-avatar empty' }, '1-8'),
        h(
          'span',
          { class: 'm-role-text' },
          curRank ? `${curRank}·${CHARACTER_MAP[curRank].name}` : data.phase === 'finished' ? '终局' : '选角中',
        ),
      )

      return h(
        'header',
        { class: 'mobile-top-bar' },
        h(
          'div',
          { class: 'm-top-left' },
          h('span', { class: 'meta-pill gold' }, `R${data.round}`),
          h('span', { class: 'meta-pill' }, `${data.targetDistricts}座`),
          h('span', { class: 'meta-pill' }, `牌${data.deckCount}`),
          data.finalRound ? h('span', { class: 'meta-pill warn' }, '终局') : null,
          !ui.online ? h('span', { class: 'meta-pill warn' }, '离线') : null,
          roleTrigger,
        ),
        h(
          'div',
          { class: 'm-top-right' },
          h('button', { type: 'button', class: 'btn-rail', onclick: () => openModal('overview') }, '🗺 总览'),
          h(
            'button',
            {
              type: 'button',
              class: `btn-rail ${hasUnreadLog ? 'has-dot' : ''}`,
              onclick: () => openModal('log'),
            },
            '📜',
          ),
          h('button', { type: 'button', class: 'btn-rail', onclick: () => openModal('guide') }, '📖'),
          h('button', { type: 'button', class: 'btn-rail', onclick: () => onBack() }, '退出'),
        ),
      )
    }

    const myChars = new Set(data.me?.characters ?? [])
    const revealedByRank = new Map(data.revealedCharacters.map((r) => [r.character, r]))
    const faceupSet = new Set(data.faceupDiscards)
    const calledSet = new Set(data.calledCharacters)

    const leftPills = [
      h('span', { class: 'meta-pill gold' }, `第 ${data.round} 轮`),
      h('span', { class: 'meta-pill' }, `目标 ${data.targetDistricts} 座`),
      h('span', { class: 'meta-pill' }, `牌库 ${data.deckCount}`),
    ]
    if (data.finalRound) leftPills.push(h('span', { class: 'meta-pill warn' }, '终局轮'))
    if (!ui.online) leftPills.push(h('span', { class: 'meta-pill warn' }, '离线'))
    if (view.me.seat === null) leftPills.push(h('span', { class: 'meta-pill' }, '旁观席'))

    const medallions = h(
      'div',
      { class: 'medallion-track' },
      CHARACTERS.map((ch) => {
        const rev = revealedByRank.get(ch.rank)
        const isCurrent = data.currentCharacter === ch.rank
        const isDead = data.assassinated === ch.rank
        const isRobbed = data.robbed === ch.rank
        const isFaceup = faceupSet.has(ch.rank)
        const isDone = !isCurrent && calledSet.has(ch.rank)
        const isMine = myChars.has(ch.rank)

        let tagNode = null
        if (isFaceup) tagNode = h('span', { class: 'medallion-tag' }, '弃')
        else if (isDead) tagNode = h('span', { class: 'medallion-tag dead-mark' }, '亡')
        else if (isRobbed) tagNode = h('span', { class: 'medallion-tag rob' }, '盗')
        else if (rev) tagNode = h('span', { class: 'medallion-tag' }, `${rev.seat}号`)
        else if (isMine) tagNode = h('span', { class: 'medallion-tag' }, '我')

        const cls = [
          'medallion',
          isCurrent ? 'active' : '',
          isDone ? 'done' : '',
          isFaceup ? 'faceup' : '',
          isDead ? 'dead' : '',
          isMine ? 'mine' : '',
        ]
          .filter(Boolean)
          .join(' ')

        return h(
          'div',
          { class: cls, title: `${ch.rank}号 ${ch.name}：${ch.summary}` },
          h('span', { class: 'medallion-num' }, ch.rank),
          tagNode,
          h(
            'div',
            { class: 'medallion-ring' },
            renderCharImg(ch.rank),
            isDead ? h('span', { class: 'medallion-dead-x' }, '✕') : null,
          ),
          h('span', { class: 'medallion-name' }, ch.name),
        )
      }),
    )

    const rightTools = h(
      'div',
      { class: 'rail-right' },
      h('button', { type: 'button', class: 'btn-rail', onclick: () => openModal('overview') }, '🗺 战局总览'),
      oppCount >= 2
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn-rail',
              title: isCompact ? '切换为完整建筑槽视图' : '切换为单排紧凑战术卡',
              onclick: () => {
                ui.oppDensity = isCompact ? 'expanded' : 'compact'
                render(view, false)
              },
            },
            isCompact ? '展开对手' : '紧凑对手',
          )
        : null,
      h('button', { type: 'button', class: 'btn-rail', onclick: () => openModal('guide') }, '📜 图鉴'),
      h('button', { type: 'button', class: 'btn-rail', onclick: () => onBack() }, '返回'),
    )

    return h('header', { class: 'top-rail' }, h('div', { class: 'rail-left' }, ...leftPills), medallions, rightTools)
  }

  /* ==================== 2. Upper Row: Adaptive Opponent Boards ==================== */
  function renderOpponentRoles(p, data) {
    const roles = []
    for (const r of p.revealedCharacters) {
      const dead = data.assassinated === r
      roles.push(h('span', { class: 'mini-role-pill' }, `${r}·${CHARACTER_MAP[r].name}${dead ? '(亡)' : ''}`))
    }
    const hiddenCount = Math.max(0, p.characterCount - p.revealedCharacters.length)
    for (let i = 0; i < hiddenCount; i++) {
      roles.push(h('span', { class: 'mini-role-pill hidden' }, '暗选'))
    }
    return roles
  }

  function renderOpponentsRow(view, data, list, isCompact) {
    if (isCompact) {
      return h(
        'section',
        { class: `opponents-row is-compact ${ui.isMobile ? 'is-mobile-strip' : ''}` },
        list.map((p) => {
          const isActive = data.activeSeat === p.seat && data.phase !== 'finished'
          const isCrown = data.crownSeat === p.seat
          const isBot = isBotSeat(view, p.seat)
          const deltaG = fx.goldDelta.get(p.seat) ?? 0
          const roles = renderOpponentRoles(p, data)
          const hasFreshCity = p.city.some((b) => fx.newBuiltIds.has(b.cardId))

          return h(
            'button',
            {
              type: 'button',
              class: `opp-compact-card ${isActive ? 'is-active' : ''} ${isBot ? 'is-bot' : ''} ${hasFreshCity ? 'fx-built-glow' : ''}`,
              title: '点击查看该玩家完整城邦详情',
              onclick: () => openModal('opponent', { seat: p.seat }),
            },
            h(
              'div',
              { class: 'oc-top' },
              h(
                'div',
                { class: 'oc-id' },
                h('span', { class: 'seat-crest sm' }, p.seat),
                h('span', { class: 'oc-name' }, seatName(view, p.seat)),
                renderBotBadge(view, p.seat),
                isCrown ? h('span', { class: 'oc-crown', title: '皇冠持有者' }, '♛') : null,
              ),
              h('span', { class: 'oc-hand', title: `手牌 ${p.handCount} 张` }, `🃏${p.handCount}`),
            ),
            h(
              'div',
              { class: 'oc-mid' },
              h(
                'span',
                { class: `oc-gold ${deltaG !== 0 ? 'fx-pop' : ''}` },
                deltaG !== 0
                  ? h('span', { class: `fx-delta ${deltaG > 0 ? 'plus' : 'minus'}` }, `${deltaG > 0 ? '+' : ''}${deltaG}g`)
                  : null,
                `🪙 ${p.gold}g`,
              ),
              h('span', { class: 'oc-city-cnt' }, `🏛 ${p.city.length}/${data.targetDistricts}`),
              roles.length ? h('div', { class: 'oc-roles' }, ...roles) : null,
            ),
            h('div', { class: 'oc-bot' }, renderColorPips(p.city), h('span', { class: 'oc-more' }, '详情 ›')),
          )
        }),
      )
    }

    // Full concept-art wooden 7/8-slot boards (default for 2–4 players on desktop)
    return h(
      'section',
      { class: 'opponents-row' },
      list.map((p) => {
        const isActive = data.activeSeat === p.seat && data.phase !== 'finished'
        const isCrown = data.crownSeat === p.seat
        const isBot = isBotSeat(view, p.seat)
        const deltaG = fx.goldDelta.get(p.seat) ?? 0
        const roles = renderOpponentRoles(p, data)

        const slotCount = Math.max(data.targetDistricts, p.city.length)
        const slots = []
        for (let i = 0; i < slotCount; i++) {
          const built = p.city[i]
          if (!built) {
            slots.push(h('div', { class: 'opp-slot' }))
          } else {
            const info = cardInfo(built.cardId)
            const isFresh = fx.newBuiltIds.has(built.cardId)
            slots.push(
              h(
                'button',
                {
                  type: 'button',
                  class: `opp-mini-card ${isFresh ? 'fx-built' : ''}`,
                  title: `${info.name}（${info.cost}金 · ${COLOR_META[info.color].name}）${info.text ? '：' + info.text : ''}`,
                  onclick: () => openModal('card', { cardId: built.cardId }),
                },
                h('div', { class: 'opp-mini-art' }, renderDistrictImg(info.color, info.name)),
                h('span', { class: 'opp-mini-cost' }, info.cost),
                h('div', { class: `opp-mini-label band-${info.color}` }, info.name),
              ),
            )
          }
        }

        return h(
          'article',
          { class: `opp-board ${isActive ? 'is-active' : ''} ${isBot ? 'is-bot' : ''}` },
          isCrown ? h('div', { class: 'crown-float', title: '皇冠持有者' }, '♛') : null,
          h(
            'div',
            { class: 'opp-head' },
            h(
              'div',
              { class: 'opp-identity' },
              h('div', { class: 'seat-crest' }, p.seat),
              h(
                'div',
                { class: 'opp-name-wrap' },
                h('div', { class: 'oc-id' }, h('span', { class: 'opp-name' }, seatName(view, p.seat)), renderBotBadge(view, p.seat)),
                roles.length ? h('div', { class: 'opp-role-row' }, ...roles) : null,
              ),
            ),
            h(
              'div',
              { class: 'opp-head-right' },
              renderColorPips(p.city),
              h('div', { class: 'hand-back-counter', title: `手牌 ${p.handCount} 张` }, p.handCount),
            ),
          ),
          h(
            'div',
            { class: 'opp-body' },
            h(
              'div',
              { class: `gold-stack ${deltaG !== 0 ? 'fx-pop' : ''}` },
              deltaG !== 0
                ? h('span', { class: `fx-delta ${deltaG > 0 ? 'plus' : 'minus'}` }, `${deltaG > 0 ? '+' : ''}${deltaG}g`)
                : null,
              h('div', { class: 'coin-emblem' }, '¤'),
              h('span', { class: 'gold-num' }, `${p.gold}g`),
            ),
            h('div', { class: 'opp-slots' }, ...slots),
          ),
        )
      }),
    )
  }

  /* ==================== Mobile 1-line Latest Log Ticker ==================== */
  function renderMobileTicker(data) {
    if (!ui.isMobile) return null
    const latest = data.log.at(-1)
    return h(
      'button',
      { type: 'button', class: 'mobile-ticker', onclick: () => openModal('log') },
      h('span', { class: 'ticker-badge' }, '战报'),
      h('span', { class: 'ticker-text' }, latest ? latest.text : '议会刚刚开幕…'),
      h('span', { class: 'ticker-more' }, '全部 ›'),
    )
  }

  /* ==================== Right Column inside Center Stage: Rolled Scroll Log ==================== */
  function renderScrollLog(data) {
    if (ui.isMobile) return null
    const entries = [...data.log].reverse()
    return h(
      'aside',
      { class: 'parchment-scroll' },
      h('div', { class: 'scroll-head' }, `第 ${data.round} 轮 · 议会战报`),
      h(
        'div',
        { class: 'scroll-body' },
        entries.map((item, idx) =>
          h('div', { class: `scroll-item ${idx === 0 ? 'is-newest' : ''}` }, item.text),
        ),
      ),
    )
  }

  /* ==================== 3. Center Stage: Ornate Parchment Frame ==================== */
  function renderCenterStage(view, data, canSubmit) {
    if (view.status !== 'active' || data.phase === 'finished') {
      return renderFinishedCenter(view, data)
    }
    if (data.phase === 'draft_pick' || data.phase === 'draft_discard') {
      return renderDraftCenter(view, data, canSubmit)
    }
    return renderTurnCenter(view, data, canSubmit)
  }

  function renderDraftCenter(view, data, canSubmit) {
    const isMyTurn = view.me.seat !== null && data.activeSeat === view.me.seat
    const isDiscard = data.phase === 'draft_discard'
    const step = data.draftStep
    const heading = isDiscard ? '双人局秘密暗弃' : '秘密挑选角色'
    const sub = `进度 ${step.index + 1}/${step.total} · 明弃 ${data.faceupDiscards.length} · 暗弃 ${data.facedownCount}`

    let leftBody
    if (!isMyTurn) {
      const waitingBot = isBotSeat(view, data.activeSeat)
      leftBody = h(
        'div',
        { class: 'stage-actions-col' },
        h('div', { class: 'stage-title-bar' }, h('h2', {}, heading), h('span', {}, sub)),
        h(
          'div',
          { class: 'sub-panel' },
          waitingBot
            ? renderAiThinking(`🤖 ${seatName(view, data.activeSeat)} 正在权衡${isDiscard ? '暗弃角色' : '本轮身份'}`)
            : h(
                'div',
                { class: 'sub-panel-title' },
                `等待 ${seatName(view, data.activeSeat)} ${isDiscard ? '秘密弃置 1 张角色' : '秘密选择角色'}…`,
              ),
          data.faceupDiscards.length
            ? h(
                'div',
                { class: 'sub-hint' },
                `本轮明弃：${data.faceupDiscards.map((r) => `${r}号 ${CHARACTER_MAP[r].name}`).join('、')}`,
              )
            : h('div', { class: 'sub-hint' }, '本轮无明弃角色，敬请推测对手身份。'),
        ),
      )
    } else {
      const denseCls = step.options.length >= 6 && !ui.isMobile ? 'draft-dense' : ''
      leftBody = h(
        'div',
        { class: 'stage-actions-col' },
        h('div', { class: 'stage-title-bar' }, h('h2', {}, heading), h('span', {}, sub)),
        h(
          'div',
          { class: 'sub-hint' },
          isDiscard
            ? '从剩余角色中秘密挑选 1 张面朝下弃置（对手不可见）：'
            : '从候选角色中秘密挑选 1 张留作本轮身份：',
        ),
        h(
          'div',
          { class: `draft-cards ${denseCls}` },
          step.options.map((rank, idx) => {
            const ch = CHARACTER_MAP[rank]
            return h(
              'button',
              {
                type: 'button',
                class: `draft-tarot stagger-${Math.min(idx, 7)} ${isDiscard ? 'discard-mode' : ''}`,
                disabled: !canSubmit,
                onclick: () => submit({ type: isDiscard ? 'draft_discard' : 'draft_pick', character: rank }),
              },
              h('div', { class: 'draft-art' }, renderCharImg(rank), h('span', { class: 'draft-num' }, rank)),
              h(
                'div',
                { class: 'draft-info' },
                h('strong', {}, `${ch.name}${isDiscard ? '（弃）' : ''}`),
                h('span', {}, ch.summary),
              ),
            )
          }),
        ),
      )
    }

    return h(
      'section',
      { class: 'center-wrap' },
      h(
        'div',
        { class: 'center-stage' },
        h('div', { class: ui.isMobile ? 'stage-mobile-col' : 'stage-draft-layout' }, leftBody, renderScrollLog(data)),
      ),
    )
  }

  function renderTurnCenter(view, data, canSubmit) {
    const turn = data.turn
    const ch = CHARACTER_MAP[turn.character]
    const isMyTurn = view.me.seat !== null && turn.seat === view.me.seat
    const activePlayer = data.players.find((p) => p.seat === turn.seat)

    const tarotCol = ui.isMobile
      ? h(
          'div',
          { class: 'mobile-role-strip' },
          h('div', { class: 'mrs-art' }, renderCharImg(ch.rank)),
          h(
            'div',
            { class: 'mrs-info' },
            h('strong', {}, `${ch.rank} · ${ch.name}（${seatName(view, turn.seat)}${isMyTurn ? ' · 你' : ''}）`),
            h('span', {}, ch.summary),
          ),
        )
      : h(
          'div',
          { class: 'tarot-card' },
          h('div', { class: 'tarot-art' }, renderCharImg(ch.rank)),
          h('div', { class: 'tarot-caption' }, h('strong', {}, `${ch.rank} · ${ch.name}`), h('small', {}, ch.en)),
        )

    const midNodes = []

    if (!isMyTurn) {
      const waitingBot = isBotSeat(view, turn.seat)
      const stateMsg =
        data.phase === 'turn_resource'
          ? '正在选择基础资源（领金币或摸牌）'
          : data.phase === 'turn_pick_card'
            ? '正在挑选保留 1 张摸取的地区牌'
            : `正在执行城邦行动（剩余建造次数：${turn.buildsLeft}）`
      midNodes.push(
        h('div', { class: 'stage-title-bar' }, h('h2', {}, `${seatName(view, turn.seat)} 的回合`), h('span', {}, stateMsg)),
        waitingBot ? renderAiThinking(`🤖 ${seatName(view, turn.seat)} 正在权衡局势`) : null,
        !ui.isMobile
          ? h('div', { class: 'sub-panel' }, h('div', { class: 'sub-panel-title' }, `${ch.rank}号 ${ch.name} 能力`), h('div', { class: 'sub-hint' }, ch.summary))
          : null,
      )
    } else if (data.phase === 'turn_resource') {
      const hasLib = hasKey(activePlayer.city, 'library')
      midNodes.push(
        h('div', { class: 'stage-title-bar' }, h('h2', {}, '选择基础资源'), h('span', {}, '回合第一步')),
        h(
          'div',
          { class: 'gilded-stack' },
          h(
            'button',
            { type: 'button', class: 'gilded-btn', disabled: !canSubmit, onclick: () => submit({ type: 'take_gold' }) },
            '🪙 领取 2 枚金币',
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'gilded-btn',
              disabled: !canSubmit || data.deckCount === 0,
              onclick: () => submit({ type: 'draw_cards' }),
            },
            hasLib ? '🃏 摸 2 张地区牌（图书馆全留）' : '🃏 摸 2 张牌并保留 1 张',
          ),
        ),
        !ui.isMobile ? h('div', { class: 'sub-hint' }, ch.summary) : null,
      )
    } else if (data.phase === 'turn_pick_card') {
      midNodes.push(
        h('div', { class: 'stage-title-bar' }, h('h2', {}, '挑选保留 1 张地区牌'), h('span', {}, '另 1 张放回牌库底')),
        h(
          'div',
          { class: 'pick-cards-row' },
          turn.drawnOptions.map((cardId) => {
            const info = cardInfo(cardId)
            return h(
              'div',
              { class: 'hand-card pick-card buildable' },
              h('div', { class: 'hc-art' }, renderDistrictImg(info.color, info.name), h('span', { class: 'hc-cost' }, info.cost)),
              h('div', { class: `hc-banner band-${info.color}` }, info.name),
              h(
                'div',
                { class: 'hc-body' },
                h('div', { class: 'hc-desc' }, info.text || `${COLOR_META[info.color].name}地区 · 造价 ${info.cost}`),
                h(
                  'button',
                  { type: 'button', class: 'hc-btn', disabled: !canSubmit, onclick: () => submit({ type: 'keep_card', cardId }) },
                  '保留此牌',
                ),
              ),
            )
          }),
        ),
      )
    } else if (data.phase === 'turn_actions') {
      midNodes.push(
        h(
          'div',
          { class: 'stage-title-bar' },
          h('h2', {}, `自由行动 · 可建 ${turn.buildsLeft} 座`),
          h('span', {}, ui.isMobile ? '点击底部手牌建造' : '悬停右下手牌或点下方建造'),
        ),
      )

      const stackBtns = []

      // Quick Build button
      if (turn.buildsLeft > 0 && (data.me?.hand.length ?? 0) > 0) {
        const hasQuarry = hasKey(activePlayer.city, 'quarry')
        const builtKeys = new Set(activePlayer.city.map((b) => cardInfo(b.cardId).key))
        const buildableHand = data.me.hand.filter((id) => {
          const info = cardInfo(id)
          if (builtKeys.has(info.key) && !hasQuarry) return false
          const eff = effectiveBuildCost(activePlayer.city, id)
          if (info.key === 'thieves_den') return activePlayer.gold + (data.me.hand.length - 1) >= eff
          return activePlayer.gold >= eff
        })
        if (buildableHand.length > 0) {
          stackBtns.push(
            h(
              'button',
              {
                type: 'button',
                class: 'gilded-btn',
                disabled: !canSubmit,
                onclick: () => {
                  ui.panelMode = ui.panelMode === 'quick_build' ? null : 'quick_build'
                  render(view, false)
                },
              },
              `🏛 建造地区（可建 ${buildableHand.length} 项）`,
            ),
          )
        }
      }

      if (ch.color && !turn.taxCollected) {
        const taxAmt = calcTax(activePlayer.city, ch.rank)
        stackBtns.push(
          h(
            'button',
            { type: 'button', class: 'gilded-btn', disabled: !canSubmit, onclick: () => submit({ type: 'collect_tax' }) },
            `💰 征收${COLOR_META[ch.color].name}税 (+${taxAmt} 金)`,
          ),
        )
      }

      if (ch.rank === 3 && !turn.abilityUsed) {
        stackBtns.push(
          h(
            'button',
            {
              type: 'button',
              class: 'gilded-btn secondary',
              disabled: !canSubmit,
              onclick: () => {
                ui.panelMode = ui.panelMode === 'magician' ? null : 'magician'
                ui.redrawSelection.clear()
                render(view, false)
              },
            },
            '✨ 发动魔术师技能（换牌 / 重抽）',
          ),
        )
      }

      if (ch.rank === 8 && !turn.abilityUsed) {
        stackBtns.push(
          h(
            'button',
            {
              type: 'button',
              class: 'gilded-btn danger',
              disabled: !canSubmit,
              onclick: () => {
                ui.panelMode = ui.panelMode === 'warlord' ? null : 'warlord'
                render(view, false)
              },
            },
            '⚔️ 军阀摧毁建筑',
          ),
        )
      }

      if (hasKey(activePlayer.city, 'laboratory') && !turn.labUsed && (data.me?.hand.length ?? 0) > 0) {
        stackBtns.push(
          h(
            'button',
            {
              type: 'button',
              class: 'gilded-btn secondary',
              disabled: !canSubmit,
              onclick: () => {
                ui.panelMode = ui.panelMode === 'lab' ? null : 'lab'
                ui.mobileTab = 'hand'
                render(view, false)
              },
            },
            '⚗️ 实验室（弃 1 手牌得 2 金）',
          ),
        )
      }

      if (hasKey(activePlayer.city, 'smithy') && !turn.smithyUsed) {
        stackBtns.push(
          h(
            'button',
            {
              type: 'button',
              class: 'gilded-btn secondary',
              disabled: !canSubmit || activePlayer.gold < 2 || data.deckCount === 0,
              onclick: () => submit({ type: 'use_smithy' }),
            },
            '🔨 铁匠铺（花 2 金摸 3 牌）',
          ),
        )
      }

      const warnAbility = [1, 2].includes(ch.rank) && !turn.abilityUsed
      stackBtns.push(
        h(
          'button',
          {
            type: 'button',
            class: warnAbility ? 'gilded-btn secondary' : 'gilded-btn',
            disabled: !canSubmit,
            onclick: () => submit({ type: 'end_turn' }),
          },
          warnAbility ? '跳过技能 · 结束回合' : '✓ 结束回合',
        ),
      )

      if (ch.rank === 1 && !turn.abilityUsed) {
        const faceup = new Set(data.faceupDiscards)
        const myChars = new Set(data.me?.characters ?? [])
        midNodes.push(
          h(
            'div',
            { class: 'sub-panel' },
            h('div', { class: 'sub-panel-title' }, '🗡️ 刺客技能：选择刺杀目标（2–8 号）'),
            h(
              'div',
              { class: 'action-inline' },
              [2, 3, 4, 5, 6, 7, 8].map((r) => {
                const hint = faceup.has(r) ? '(弃)' : myChars.has(r) ? '(我)' : ''
                return h(
                  'button',
                  {
                    type: 'button',
                    class: 'gilded-btn danger compact',
                    disabled: !canSubmit,
                    onclick: () => submit({ type: 'assassin_kill', targetCharacter: r }),
                  },
                  `${r}·${CHARACTER_MAP[r].name}${hint}`,
                )
              }),
            ),
          ),
        )
      }

      if (ch.rank === 2 && !turn.abilityUsed) {
        const faceup = new Set(data.faceupDiscards)
        const myChars = new Set(data.me?.characters ?? [])
        midNodes.push(
          h(
            'div',
            { class: 'sub-panel' },
            h('div', { class: 'sub-panel-title' }, '💰 盗贼技能：选择偷窃目标（禁选刺客与死者）'),
            h(
              'div',
              { class: 'action-inline' },
              [3, 4, 5, 6, 7, 8].map((r) => {
                const dead = data.assassinated === r
                const hint = dead ? '(亡)' : faceup.has(r) ? '(弃)' : myChars.has(r) ? '(我)' : ''
                return h(
                  'button',
                  {
                    type: 'button',
                    class: 'gilded-btn compact',
                    disabled: !canSubmit || dead,
                    onclick: () => submit({ type: 'thief_steal', targetCharacter: r }),
                  },
                  `${r}·${CHARACTER_MAP[r].name}${hint}`,
                )
              }),
            ),
          ),
        )
      }

      if (ui.panelMode === 'magician' && ch.rank === 3 && !turn.abilityUsed) {
        const opponents = data.players.filter((p) => p.seat !== turn.seat)
        midNodes.push(
          h(
            'div',
            { class: 'sub-panel' },
            h('div', { class: 'sub-panel-title' }, '✨ 魔术师：与对手换手牌，或在下方勾选手牌重抽'),
            h(
              'div',
              { class: 'action-inline' },
              opponents.map((opp) =>
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'gilded-btn secondary compact',
                    disabled: !canSubmit,
                    onclick: () => submit({ type: 'magician_swap', targetSeat: opp.seat }),
                  },
                  `换 ${seatName(view, opp.seat)}(${opp.handCount}张)`,
                ),
              ),
            ),
            h(
              'div',
              { class: 'action-inline' },
              h(
                'button',
                {
                  type: 'button',
                  class: 'gilded-btn compact',
                  disabled: !canSubmit || ui.redrawSelection.size === 0,
                  onclick: () => submit({ type: 'magician_redraw', cardIds: [...ui.redrawSelection] }),
                },
                `确认重抽（已选 ${ui.redrawSelection.size} 张）`,
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'gilded-btn secondary compact',
                  onclick: () => {
                    ui.panelMode = null
                    ui.redrawSelection.clear()
                    render(view, false)
                  },
                },
                '取消',
              ),
            ),
          ),
        )
      }

      if (ui.panelMode === 'warlord' && ch.rank === 8 && !turn.abilityUsed) {
        const bishopSeat = data.revealedCharacters.find((r) => r.character === 5 && !r.dead)?.seat ?? null
        const rows = []
        for (const p of data.players) {
          if (p.city.length === 0 || p.city.length >= data.targetDistricts || p.seat === bishopSeat) continue
          const btns = p.city
            .filter((b) => cardInfo(b.cardId).key !== 'keep')
            .map((b) => {
              const info = cardInfo(b.cardId)
              const cost = Math.max(0, info.cost - 1)
              return h(
                'button',
                {
                  type: 'button',
                  class: 'gilded-btn danger compact',
                  disabled: !canSubmit || activePlayer.gold < cost,
                  onclick: () => submit({ type: 'warlord_destroy', targetSeat: p.seat, cardId: b.cardId }),
                },
                `${info.name}(${cost}金)`,
              )
            })
          if (btns.length) rows.push(h('div', { class: 'action-inline' }, h('strong', {}, `${seatName(view, p.seat)}：`), ...btns))
        }
        midNodes.push(
          h(
            'div',
            { class: 'sub-panel' },
            h('div', { class: 'sub-panel-title' }, '⚔️ 选择要摧毁的建筑（已排除满城、存活主教与堡垒）'),
            ...(rows.length ? rows : [h('div', { class: 'sub-hint' }, '当前无可摧毁目标。')]),
          ),
        )
      }

      if (ui.panelMode === 'quick_build' && turn.buildsLeft > 0 && data.me) {
        const hasQuarry = hasKey(activePlayer.city, 'quarry')
        const builtKeys = new Set(activePlayer.city.map((b) => cardInfo(b.cardId).key))
        const buildableHand = data.me.hand.filter((id) => {
          const info = cardInfo(id)
          if (builtKeys.has(info.key) && !hasQuarry) return false
          const eff = effectiveBuildCost(activePlayer.city, id)
          if (info.key === 'thieves_den') return activePlayer.gold + (data.me.hand.length - 1) >= eff
          return activePlayer.gold >= eff
        })
        midNodes.push(
          h(
            'div',
            { class: 'sub-panel' },
            h('div', { class: 'sub-panel-title' }, '🏛 选择要建造的地区'),
            h(
              'div',
              { class: 'action-inline' },
              buildableHand.map((id) => {
                const info = cardInfo(id)
                const eff = effectiveBuildCost(activePlayer.city, id)
                const isDen = info.key === 'thieves_den'
                return h(
                  'button',
                  {
                    type: 'button',
                    class: 'gilded-btn secondary compact',
                    disabled: !canSubmit,
                    onclick: () => {
                      if (isDen) {
                        ui.panelMode = 'thieves_den'
                        ui.thievesDenCardId = id
                        ui.thievesDenDiscards.clear()
                        ui.mobileTab = 'hand'
                        render(view, false)
                      } else {
                        submit({ type: 'build', cardId: id })
                      }
                    },
                  },
                  `${info.name}（${isDen ? `${eff}·抵` : `${eff}金`}）`,
                )
              }),
            ),
          ),
        )
      }

      if (ui.panelMode === 'lab') {
        midNodes.push(
          h(
            'div',
            { class: 'sub-panel' },
            h('div', { class: 'sub-panel-title' }, '⚗️ 实验室：点击下方任意手牌弃置换取 2 枚金币'),
            h(
              'button',
              {
                type: 'button',
                class: 'gilded-btn secondary compact',
                onclick: () => {
                  ui.panelMode = null
                  render(view, false)
                },
              },
              '取消',
            ),
          ),
        )
      }

      if (ui.panelMode === 'thieves_den' && ui.thievesDenCardId) {
        const effCost = effectiveBuildCost(activePlayer.city, ui.thievesDenCardId)
        const dCount = ui.thievesDenDiscards.size
        const goldNeed = Math.max(0, effCost - dCount)
        const ok = activePlayer.gold >= goldNeed && dCount <= effCost
        midNodes.push(
          h(
            'div',
            { class: 'sub-panel' },
            h('div', { class: 'sub-panel-title' }, `🏴 盗贼窝点：总费 ${effCost}（弃 ${dCount} 牌 + 付 ${goldNeed} 金）`),
            h('div', { class: 'sub-hint' }, '点击下方其他手牌勾选抵费（每张抵 1 金）'),
            h(
              'div',
              { class: 'action-inline' },
              h(
                'button',
                {
                  type: 'button',
                  class: 'gilded-btn compact',
                  disabled: !canSubmit || !ok,
                  onclick: () =>
                    submit({ type: 'build', cardId: ui.thievesDenCardId, discardIds: [...ui.thievesDenDiscards] }),
                },
                ok ? `确认建造（${goldNeed}金 + ${dCount}牌）` : `缺 ${goldNeed - activePlayer.gold} 金`,
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'gilded-btn secondary compact',
                  onclick: () => {
                    resetTransient()
                    render(view, false)
                  },
                },
                '取消',
              ),
            ),
          ),
        )
      }

      midNodes.push(h('div', { class: 'gilded-stack' }, ...stackBtns))
    }

    return h(
      'section',
      { class: 'center-wrap' },
      h(
        'div',
        { class: 'center-stage' },
        h(
          'div',
          { class: ui.isMobile ? 'stage-mobile-col' : 'stage-three-col' },
          tarotCol,
          h('div', { class: 'stage-actions-col' }, ...midNodes),
          renderScrollLog(data),
        ),
      ),
    )
  }

  function renderFinishedCenter(view, data) {
    const scoring = data.scoring
    const winnersText = scoring ? scoring.winnerSeats.map((s) => seatName(view, s)).join('、') : ''
    return h(
      'section',
      { class: 'center-wrap' },
      h(
        'div',
        { class: 'center-stage' },
        h(
          'div',
          { class: 'stage-title-bar' },
          h('h2', {}, view.status === 'aborted' ? '对局已由房主中止' : `👑 终局结算 · 胜者：${winnersText}`),
          scoring?.tiebreakUsed ? h('span', {}, '最高分平手：终局轮最高角色编号胜出') : null,
        ),
        scoring
          ? h(
              'div',
              { class: 'table-scroll' },
              h(
                'table',
                { class: 'score-table mt-12' },
                h(
                  'thead',
                  {},
                  h(
                    'tr',
                    {},
                    h('th', {}, '玩家'),
                    h('th', {}, '建筑分'),
                    h('th', {}, '五色奖'),
                    h('th', {}, '建满奖'),
                    h('th', {}, '紫卡加分'),
                    h('th', {}, '终局角色'),
                    h('th', {}, '总分'),
                  ),
                ),
                h(
                  'tbody',
                  {},
                  [...scoring.rows]
                    .sort((a, b) => Number(b.isWinner) - Number(a.isWinner) || b.total - a.total || b.highestRank - a.highestRank)
                    .map((row) =>
                      h(
                        'tr',
                        { class: row.isWinner ? 'winner-row' : '' },
                        h('td', {}, `${row.isWinner ? '👑 ' : ''}${seatName(view, row.seat)}`),
                        h('td', {}, `${row.basePoints}（${row.cityCount}座）`),
                        h('td', {}, row.allColorsBonus ? `+${row.allColorsBonus}` : '—'),
                        h('td', {}, row.completionBonus ? `+${row.completionBonus}` : '—'),
                        h(
                          'td',
                          {},
                          row.uniqueDetails.length ? row.uniqueDetails.map((d) => `${d.name}+${d.points}`).join('、') : '—',
                        ),
                        h('td', {}, row.highestRank ? `${row.highestRank}·${CHARACTER_MAP[row.highestRank].name}` : '—'),
                        h('td', {}, `${row.total} 分`),
                      ),
                    ),
                ),
              ),
            )
          : null,
        h(
          'div',
          { class: 'action-inline mt-12' },
          h('button', { type: 'button', class: 'gilded-btn compact', onclick: () => onBack() }, '返回房间'),
        ),
      ),
    )
  }

  /* ==================== 4. Bottom Dock: Desktop Split vs Mobile Tabbed Dock ==================== */
  function evaluateCardAction(cardId, mePlayer, data, isMyActionStep) {
    const info = cardInfo(cardId)
    const effCost = effectiveBuildCost(mePlayer.city, cardId)
    const hasQuarry = hasKey(mePlayer.city, 'quarry')
    const builtKeys = new Set(mePlayer.city.map((b) => cardInfo(b.cardId).key))
    const isDup = builtKeys.has(info.key) && !hasQuarry
    const isThievesDen = info.key === 'thieves_den'
    const total = data.me.hand.length

    let canBuild = false
    let reason = ''
    if (isMyActionStep) {
      if (data.turn.buildsLeft <= 0) reason = '建造上限'
      else if (isDup) reason = '已有同名'
      else if (isThievesDen) {
        if (mePlayer.gold + (total - 1) < effCost) reason = `需 ${effCost}`
        else canBuild = true
      } else if (mePlayer.gold < effCost) {
        reason = `需 ${effCost} 金`
      } else {
        canBuild = true
      }
    }
    return { info, effCost, isThievesDen, canBuild, reason }
  }

  function renderMyCityTray(view, data, mePlayer, deltaG) {
    const slotTotal = ui.isMobile
      ? Math.max(data.targetDistricts, mePlayer.city.length)
      : Math.max(4, Math.min(data.targetDistricts, Math.max(mePlayer.city.length + 1, 5)))
    const cityNodes = []
    for (let i = 0; i < Math.max(slotTotal, mePlayer.city.length); i++) {
      const built = mePlayer.city[i]
      if (!built) {
        cityNodes.push(h('div', { class: 'city-empty-slot' }, `${i + 1}/${data.targetDistricts}`))
      } else {
        const info = cardInfo(built.cardId)
        const isFresh = fx.newBuiltIds.has(built.cardId)
        cityNodes.push(
          h(
            'button',
            {
              type: 'button',
              class: `city-card ${isFresh ? 'fx-built' : ''}`,
              title: `${info.name}（${info.cost}金 · ${COLOR_META[info.color].name}）${info.text ? '：' + info.text : ''}`,
              onclick: () => openModal('card', { cardId: built.cardId }),
            },
            h('div', { class: 'city-card-art' }, renderDistrictImg(info.color, info.name)),
            h('span', { class: 'city-card-cost' }, info.cost),
            h(
              'div',
              { class: `city-card-band band-${info.color}` },
              h('strong', {}, info.name),
              h('small', {}, COLOR_META[info.color].name),
            ),
          ),
        )
      }
    }

    if (ui.isMobile) {
      return h(
        'div',
        { class: 'mobile-city-pane' },
        h('div', { class: 'mobile-city-meta' }, h('span', {}, '五色构成：'), renderColorPips(mePlayer.city)),
        h('div', { class: 'mobile-city-strip' }, ...cityNodes),
      )
    }

    const vaultBox = h(
      'div',
      { class: 'my-vault' },
      h('div', { class: 'vault-title' }, `金币: ${mePlayer.gold}`),
      h(
        'div',
        { class: `gold-stack ${deltaG !== 0 ? 'fx-pop' : ''}` },
        deltaG !== 0
          ? h('span', { class: `fx-delta ${deltaG > 0 ? 'plus' : 'minus'}` }, `${deltaG > 0 ? '+' : ''}${deltaG}g`)
          : null,
        h('div', { class: 'coin-emblem' }, '¤'),
      ),
      data.crownSeat === mePlayer.seat ? h('div', { class: 'vault-crown', title: '你持有皇冠' }, '♛') : null,
      h(
        'div',
        { class: 'vault-roles' },
        ...data.me.characters.map((r) => h('span', { class: 'mini-role-pill' }, `${r}·${CHARACTER_MAP[r].name}`)),
      ),
    )

    return h('div', { class: 'my-city-tray' }, h('div', { class: 'my-city-slots' }, ...cityNodes), vaultBox)
  }

  function renderMobileFocusedBar(view, data, mePlayer, isMyActionStep, canSubmit) {
    if (!ui.isMobile || !ui.focusedHandCardId || !data.me.hand.includes(ui.focusedHandCardId)) return null
    const cardId = ui.focusedHandCardId
    const { info, effCost, isThievesDen, canBuild, reason } = evaluateCardAction(cardId, mePlayer, data, isMyActionStep)

    let primaryBtn = null
    if (ui.panelMode === 'magician' && isMyActionStep) {
      const sel = ui.redrawSelection.has(cardId)
      primaryBtn = h(
        'button',
        {
          type: 'button',
          class: `gilded-btn compact ${sel ? '' : 'secondary'}`,
          disabled: !canSubmit,
          onclick: () => {
            if (sel) ui.redrawSelection.delete(cardId)
            else ui.redrawSelection.add(cardId)
            render(view, false)
          },
        },
        sel ? '取消重抽' : '加入重抽列表',
      )
    } else if (ui.panelMode === 'lab' && isMyActionStep) {
      primaryBtn = h(
        'button',
        {
          type: 'button',
          class: 'gilded-btn compact',
          disabled: !canSubmit,
          onclick: () => submit({ type: 'use_laboratory', cardId }),
        },
        '⚗️ 弃置此牌得 2 金',
      )
    } else if (ui.panelMode === 'thieves_den' && isMyActionStep) {
      if (cardId !== ui.thievesDenCardId) {
        const sel = ui.thievesDenDiscards.has(cardId)
        const maxD = effectiveBuildCost(mePlayer.city, ui.thievesDenCardId)
        primaryBtn = h(
          'button',
          {
            type: 'button',
            class: `gilded-btn compact ${sel ? '' : 'secondary'}`,
            disabled: !canSubmit || (!sel && ui.thievesDenDiscards.size >= maxD),
            onclick: () => {
              if (sel) ui.thievesDenDiscards.delete(cardId)
              else ui.thievesDenDiscards.add(cardId)
              render(view, false)
            },
          },
          sel ? '取消抵费' : '选作抵费 (-1 金)',
        )
      }
    } else if (isMyActionStep) {
      primaryBtn = canBuild
        ? h(
            'button',
            {
              type: 'button',
              class: 'gilded-btn compact',
              disabled: !canSubmit,
              onclick: () => {
                if (isThievesDen) {
                  ui.panelMode = 'thieves_den'
                  ui.thievesDenCardId = cardId
                  ui.thievesDenDiscards.clear()
                  render(view, false)
                } else {
                  submit({ type: 'build', cardId })
                }
              },
            },
            isThievesDen ? `🏴 建造（${effCost}费·可抵）` : `🏛 建造（${effCost} 金）`,
          )
        : h('span', { class: 'm-focus-reason' }, reason)
    }

    return h(
      'div',
      { class: 'mobile-focus-bar' },
      h(
        'div',
        { class: 'm-focus-info' },
        h('strong', {}, `${info.name}（${COLOR_META[info.color].name} · ${effCost}金）`),
        h('span', {}, info.text || '基础地区建筑'),
      ),
      h(
        'div',
        { class: 'm-focus-actions' },
        primaryBtn,
        h(
          'button',
          {
            type: 'button',
            class: 'gilded-btn secondary compact',
            onclick: () => {
              ui.focusedHandCardId = null
              render(view, false)
            },
          },
          '收起',
        ),
      ),
    )
  }

  function renderBottomDock(view, data, canSubmit) {
    if (!data.me) return null
    const mePlayer = data.players.find((p) => p.seat === data.me.seat)
    const isMyActionStep = data.phase === 'turn_actions' && data.turn?.seat === data.me.seat
    const deltaG = fx.goldDelta.get(mePlayer.seat) ?? 0
    const handList = data.me.hand
    const total = handList.length

    const renderHandCards = () =>
      total === 0
        ? [h('div', { class: 'hand-caption' }, '当前手牌为空')]
        : handList.map((cardId, idx) => {
            const { info, effCost, isThievesDen, canBuild, reason } = evaluateCardAction(
              cardId,
              mePlayer,
              data,
              isMyActionStep,
            )
            const isNew = fx.newHandIds.has(cardId)
            const isFocused = ui.isMobile && ui.focusedHandCardId === cardId

            let actionNode = null
            let selected = false

            if (ui.panelMode === 'magician' && isMyActionStep) {
              selected = ui.redrawSelection.has(cardId)
              actionNode = h(
                'button',
                {
                  type: 'button',
                  class: `hc-btn ${selected ? '' : 'alt'}`,
                  disabled: !canSubmit,
                  onclick: (e) => {
                    e.stopPropagation()
                    if (ui.redrawSelection.has(cardId)) ui.redrawSelection.delete(cardId)
                    else ui.redrawSelection.add(cardId)
                    render(view, false)
                  },
                },
                selected ? '✓ 重抽' : '选重抽',
              )
            } else if (ui.panelMode === 'lab' && isMyActionStep) {
              actionNode = h(
                'button',
                {
                  type: 'button',
                  class: 'hc-btn',
                  disabled: !canSubmit,
                  onclick: (e) => {
                    e.stopPropagation()
                    submit({ type: 'use_laboratory', cardId })
                  },
                },
                '弃换 2 金',
              )
            } else if (ui.panelMode === 'thieves_den' && isMyActionStep) {
              if (cardId === ui.thievesDenCardId) {
                selected = true
                actionNode = h('div', { class: 'hc-reason' }, '建造中')
              } else {
                selected = ui.thievesDenDiscards.has(cardId)
                const maxD = effectiveBuildCost(mePlayer.city, ui.thievesDenCardId)
                actionNode = h(
                  'button',
                  {
                    type: 'button',
                    class: `hc-btn ${selected ? '' : 'alt'}`,
                    disabled: !canSubmit || (!selected && ui.thievesDenDiscards.size >= maxD),
                    onclick: (e) => {
                      e.stopPropagation()
                      if (ui.thievesDenDiscards.has(cardId)) ui.thievesDenDiscards.delete(cardId)
                      else ui.thievesDenDiscards.add(cardId)
                      render(view, false)
                    },
                  },
                  selected ? '✓ 抵 1 金' : '选作抵费',
                )
              }
            } else if (isMyActionStep) {
              actionNode = canBuild
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'hc-btn',
                      disabled: !canSubmit,
                      onclick: (e) => {
                        e.stopPropagation()
                        if (isThievesDen) {
                          ui.panelMode = 'thieves_den'
                          ui.thievesDenCardId = cardId
                          ui.thievesDenDiscards.clear()
                          render(view, false)
                        } else {
                          submit({ type: 'build', cardId })
                        }
                      },
                    },
                    isThievesDen ? `建造(${effCost}·抵)` : effCost < info.cost ? `建造(${effCost}↓)` : `建造(${effCost}金)`,
                  )
                : h('div', { class: 'hc-reason' }, reason)
            }

            const cls = [
              'hand-card',
              ui.isMobile ? 'mobile-card' : fanClassFor(idx, total),
              canBuild ? 'buildable' : '',
              selected ? 'selected' : '',
              isFocused ? 'is-focused' : '',
              isNew ? 'fx-dealt' : '',
            ]
              .filter(Boolean)
              .join(' ')

            return h(
              'article',
              {
                class: cls,
                title: `${info.name}（${info.cost}金）${info.text ? '：' + info.text : ''}`,
                onclick: ui.isMobile
                  ? () => {
                      ui.focusedHandCardId = ui.focusedHandCardId === cardId ? null : cardId
                      render(view, false)
                    }
                  : undefined,
              },
              h(
                'div',
                { class: 'hc-art' },
                renderDistrictImg(info.color, info.name),
                h('span', { class: 'hc-cost' }, effCost < info.cost ? `${effCost}↓` : info.cost),
                canBuild && !ui.panelMode ? h('span', { class: 'hc-ready-dot' }, '可建') : null,
              ),
              h('div', { class: `hc-banner band-${info.color}` }, info.name),
              h(
                'div',
                { class: 'hc-body' },
                h('div', { class: 'hc-desc' }, info.text || `${COLOR_META[info.color].name}地区 · 造价 ${info.cost}`),
                actionNode,
              ),
            )
          })

    if (ui.isMobile) {
      return h(
        'section',
        { class: 'mobile-dock' },
        h(
          'div',
          { class: 'mobile-dock-bar' },
          h(
            'div',
            { class: 'dock-tabs' },
            h(
              'button',
              {
                type: 'button',
                class: `dock-tab ${ui.mobileTab === 'hand' ? 'active' : ''}`,
                onclick: () => {
                  ui.mobileTab = 'hand'
                  render(view, false)
                },
              },
              `🃏 手牌 (${total})`,
            ),
            h(
              'button',
              {
                type: 'button',
                class: `dock-tab ${ui.mobileTab === 'city' ? 'active' : ''}`,
                onclick: () => {
                  ui.mobileTab = 'city'
                  render(view, false)
                },
              },
              `🏛 城邦 (${mePlayer.city.length}/${data.targetDistricts})`,
            ),
          ),
          h(
            'div',
            { class: 'dock-my-stats' },
            h(
              'span',
              { class: `oc-gold ${deltaG !== 0 ? 'fx-pop' : ''}` },
              deltaG !== 0
                ? h('span', { class: `fx-delta ${deltaG > 0 ? 'plus' : 'minus'}` }, `${deltaG > 0 ? '+' : ''}${deltaG}g`)
                : null,
              `🪙${mePlayer.gold}g`,
            ),
            data.crownSeat === mePlayer.seat ? h('span', { class: 'oc-crown' }, '♛') : null,
            ...data.me.characters.map((r) => h('span', { class: 'mini-role-pill' }, `${r}·${CHARACTER_MAP[r].name}`)),
          ),
        ),
        ui.mobileTab === 'hand'
          ? [
              renderMobileFocusedBar(view, data, mePlayer, isMyActionStep, canSubmit),
              h('div', { class: 'mobile-hand-strip' }, ...renderHandCards()),
            ]
          : renderMyCityTray(view, data, mePlayer, deltaG),
      )
    }

    const handZone = h(
      'div',
      { class: 'hand-zone' },
      h('div', { class: 'fanned-hand' }, ...renderHandCards()),
      h(
        'div',
        { class: 'hand-caption' },
        `我的手牌（${total} 张） · 城邦进度 ${mePlayer.city.length}/${data.targetDistricts}`,
      ),
    )

    return h('section', { class: 'bottom-dock' }, renderMyCityTray(view, data, mePlayer, deltaG), handZone)
  }

  /* ==================== 5. Unified Modals & Mobile Bottom Sheets ==================== */
  function wrapModal(title, bodyNodes, extraHeader = null) {
    return h(
      'div',
      {
        class: 'modal-backdrop',
        onclick: (e) => {
          if (e.target === e.currentTarget) {
            closeModal()
            render(currentView, false)
          }
        },
      },
      h(
        'div',
        { class: 'modal-card' },
        h('div', { class: 'sheet-handle' }),
        h(
          'div',
          { class: 'modal-head' },
          h('h3', {}, title),
          h(
            'div',
            { class: 'action-inline' },
            extraHeader,
            h(
              'button',
              {
                type: 'button',
                class: 'gilded-btn secondary compact',
                onclick: () => {
                  closeModal()
                  render(currentView, false)
                },
              },
              '关闭',
            ),
          ),
        ),
        ...bodyNodes,
      ),
    )
  }

  function renderModals(view) {
    const data = view.data
    if (!ui.activeModal) return null

    // 1. Single district card inspector
    if (ui.activeModal === 'card' && ui.inspectCardId) {
      const info = cardInfo(ui.inspectCardId)
      return wrapModal(`${info.name}（${info.en}）`, [
        h(
          'div',
          { class: 'inspect-hero' },
          renderDistrictImg(info.color, info.name),
          h(
            'div',
            {},
            h('div', { class: 'sub-panel-title' }, `${COLOR_META[info.color].name}地区 · 造价 ${info.cost} 金`),
            h('p', {}, info.text || '基础地区建筑，终局提供等同于造价的基础分，并对应同色角色的税收收益。'),
          ),
        ),
      ])
    }

    // 2. Opponent full city inspector (objective facts only)
    if (ui.activeModal === 'opponent' && ui.inspectSeat !== null) {
      const p = data.players.find((row) => row.seat === ui.inspectSeat)
      if (!p) return null
      const roles = renderOpponentRoles(p, data)
      const isCrown = data.crownSeat === p.seat
      const summaryRow = h(
        'div',
        { class: 'opp-modal-summary' },
        h('span', { class: 'meta-pill gold' }, `🪙 金币 ${p.gold}`),
        h('span', { class: 'meta-pill' }, `🃏 手牌 ${p.handCount} 张`),
        h('span', { class: 'meta-pill' }, `🏛 已建 ${p.city.length}/${data.targetDistricts}`),
        isCrown ? h('span', { class: 'meta-pill gold' }, '♛ 持有皇冠') : null,
        ...roles,
      )
      const cityGrid =
        p.city.length === 0
          ? h('p', { class: 'sub-hint' }, '该玩家尚未建造任何地区。')
          : h(
              'div',
              { class: 'opponent-city-grid' },
              p.city.map((b) => {
                const info = cardInfo(b.cardId)
                return h(
                  'div',
                  { class: 'detail-district-card' },
                  h(
                    'div',
                    { class: 'ddc-top' },
                    h('div', { class: 'ddc-art' }, renderDistrictImg(info.color, info.name)),
                    h(
                      'div',
                      { class: 'ddc-meta' },
                      h('div', { class: `ddc-title band-${info.color}` }, `${info.name} · ${info.cost}金`),
                      h('div', { class: 'sub-hint' }, `${COLOR_META[info.color].name} · 第 ${b.builtRound} 轮建成`),
                    ),
                  ),
                  info.text ? h('div', { class: 'ddc-text' }, info.text) : null,
                )
              }),
            )

      return wrapModal(
        `${seatName(view, p.seat)} · 城邦详情`,
        [summaryRow, h('div', { class: 'opp-modal-pips' }, h('span', {}, '五色分布：'), renderColorPips(p.city)), cityGrid],
        h(
          'button',
          { type: 'button', class: 'gilded-btn secondary compact', onclick: () => openModal('overview') },
          '← 返回总览',
        ),
      )
    }

    // 3. Battlefield Overview (strictly objective public info; no score or leader badges)
    if (ui.activeModal === 'overview') {
      const contentNode = ui.isMobile
        ? h(
            'div',
            { class: 'ov-mobile-list mt-12' },
            data.players.map((p) => {
              const isMe = view.me.seat === p.seat
              const isCrown = data.crownSeat === p.seat
              const { uniques } = summarizeCityColors(p.city)
              const roleNodes = isMe && data.me
                ? data.me.characters.map((r) => h('span', { class: 'mini-role-pill' }, `${r}·${CHARACTER_MAP[r].name}`))
                : renderOpponentRoles(p, data)

              return h(
                'button',
                {
                  type: 'button',
                  class: `ov-mobile-card ${data.activeSeat === p.seat ? 'is-active' : ''}`,
                  onclick: () => openModal('opponent', { seat: p.seat }),
                },
                h(
                  'div',
                  { class: 'ovm-top' },
                  h(
                    'div',
                    { class: 'oc-id' },
                    h('strong', {}, `${isCrown ? '♛ ' : ''}${seatName(view, p.seat)}${isMe ? '（你）' : ''}`),
                    renderBotBadge(view, p.seat),
                  ),
                  h('span', { class: 'ovm-stats' }, `🪙${p.gold}g · 🃏${p.handCount} · 🏛${p.city.length}/${data.targetDistricts}`),
                ),
                h(
                  'div',
                  { class: 'ovm-bot' },
                  renderColorPips(p.city),
                  h('div', { class: 'action-inline' }, ...roleNodes, ...uniques.map((u) => h('span', { class: 'purple-tag' }, u))),
                ),
              )
            }),
          )
        : h(
            'div',
            { class: 'table-scroll mt-12' },
            h(
              'table',
              { class: 'overview-table' },
              h(
                'thead',
                {},
                h(
                  'tr',
                  {},
                  h('th', {}, '玩家'),
                  h('th', {}, '身份'),
                  h('th', {}, '金币'),
                  h('th', {}, '手牌'),
                  h('th', {}, '城邦'),
                  h('th', {}, '五色分布'),
                  h('th', {}, '已建独特紫卡'),
                ),
              ),
              h(
                'tbody',
                {},
                data.players.map((p) => {
                  const isMe = view.me.seat === p.seat
                  const isCrown = data.crownSeat === p.seat
                  const { uniques } = summarizeCityColors(p.city)
                  const roleNodes = isMe && data.me
                    ? data.me.characters.map((r) => h('span', { class: 'mini-role-pill' }, `${r}·${CHARACTER_MAP[r].name}`))
                    : renderOpponentRoles(p, data)

                  return h(
                    'tr',
                    {
                      class: `ov-row ${data.activeSeat === p.seat ? 'is-active' : ''}`,
                      onclick: () => openModal('opponent', { seat: p.seat }),
                    },
                    h(
                      'td',
                      {},
                      h(
                        'div',
                        { class: 'oc-id' },
                        h('span', {}, `${isCrown ? '♛ ' : ''}${seatName(view, p.seat)}${isMe ? '（你）' : ''}`),
                        renderBotBadge(view, p.seat),
                      ),
                    ),
                    h('td', {}, roleNodes.length ? h('div', { class: 'action-inline' }, ...roleNodes) : '—'),
                    h('td', {}, `${p.gold}g`),
                    h('td', {}, `${p.handCount}`),
                    h('td', {}, `${p.city.length}/${data.targetDistricts}`),
                    h('td', {}, renderColorPips(p.city)),
                    h(
                      'td',
                      {},
                      uniques.length
                        ? h('div', { class: 'action-inline' }, uniques.map((u) => h('span', { class: 'purple-tag' }, u)))
                        : '—',
                    ),
                  )
                }),
              ),
            ),
          )

      return wrapModal(`战局总览 · 第 ${data.round} 轮（目标 ${data.targetDistricts} 座）`, [
        h('div', { class: 'sub-hint' }, '以下仅展示公开战局事实，点击任意玩家可查看其完整已建地区卡面。'),
        contentNode,
      ])
    }

    // 4. Mobile 1-8 Characters Status Drawer
    if (ui.activeModal === 'characters') {
      const revealedByRank = new Map(data.revealedCharacters.map((r) => [r.character, r]))
      const faceupSet = new Set(data.faceupDiscards)
      const calledSet = new Set(data.calledCharacters)
      const myChars = new Set(data.me?.characters ?? [])
      return wrapModal(`第 ${data.round} 轮 · 角色叫号进度`, [
        h(
          'div',
          { class: 'sub-hint' },
          `皇冠：${seatName(view, data.crownSeat)} · 明弃 ${data.faceupDiscards.length} 张 · 暗弃 ${data.facedownCount} 张`,
        ),
        h(
          'div',
          { class: 'char-drawer-list mt-12' },
          CHARACTERS.map((ch) => {
            const rev = revealedByRank.get(ch.rank)
            const isCurrent = data.currentCharacter === ch.rank
            const isDead = data.assassinated === ch.rank
            const isRobbed = data.robbed === ch.rank
            const isFaceup = faceupSet.has(ch.rank)
            const isDone = !isCurrent && calledSet.has(ch.rank)
            const isMine = myChars.has(ch.rank)

            let statusText = '待叫号'
            if (isFaceup) statusText = '本轮明弃'
            else if (isDead) statusText = rev ? `被刺杀（${seatName(view, rev.seat)}）` : '已被刺杀'
            else if (isCurrent) statusText = `行动中（${seatName(view, rev?.seat ?? data.activeSeat)}）`
            else if (rev) statusText = `已行动（${seatName(view, rev.seat)}）`
            else if (isDone) statusText = '无人应答'

            return h(
              'div',
              { class: `char-drawer-row ${isCurrent ? 'active' : ''} ${isDead ? 'dead' : ''} ${isFaceup ? 'faceup' : ''}` },
              h('div', { class: 'cd-avatar' }, renderCharImg(ch.rank)),
              h(
                'div',
                { class: 'cd-info' },
                h(
                  'div',
                  { class: 'cd-head' },
                  h('strong', {}, `${ch.rank} · ${ch.name}`),
                  h('span', { class: 'cd-status' }, statusText),
                  isRobbed ? h('span', { class: 'medallion-tag rob' }, '被盗贼盯上') : null,
                  isMine ? h('span', { class: 'mini-role-pill' }, '我的角色') : null,
                ),
                h('div', { class: 'sub-hint' }, ch.summary),
              ),
            )
          }),
        ),
      ])
    }

    // 5. Full Event Log Drawer
    if (ui.activeModal === 'log') {
      const entries = [...data.log].reverse()
      return wrapModal(`议会战报（共 ${entries.length} 条）`, [
        h(
          'div',
          { class: 'log-drawer-list mt-12' },
          entries.map((item, idx) =>
            h(
              'div',
              { class: `scroll-item ${idx === 0 ? 'is-newest' : ''}` },
              h('strong', {}, `[R${item.round}] `),
              item.text,
            ),
          ),
        ),
      ])
    }

    // 6. Rules & Unique District Compendium
    if (ui.activeModal === 'guide') {
      const purples = DISTRICT_TEMPLATES.filter((t) => t.color === 'purple')
      return wrapModal('富饶之城（FFG 2016 标准版）规则速查', [
        h(
          'p',
          {},
          '每轮分【秘密选角】与【1–8 叫号行动】两阶段。2–3 人局每人控制 2 个角色（8 座触发终局），4–7 人局每人 1 个角色（7 座触发终局）。终局总分 = 建筑造价和 + 五色集齐(+3) + 首位建满(+4)/同轮建满(+2) + 独特紫卡加分；同分时终局轮角色编号最高者胜出。',
        ),
        h('h4', {}, '八大经典角色'),
        h(
          'div',
          { class: 'guide-grid' },
          CHARACTERS.map((c) => h('div', { class: 'guide-item' }, h('strong', {}, `${c.rank}·${c.name}`), `：${c.summary}`)),
        ),
        h('h4', { class: 'mt-12' }, '十四张标准独特建筑（紫卡）'),
        h(
          'div',
          { class: 'guide-grid' },
          purples.map((p) => h('div', { class: 'guide-item' }, h('strong', {}, `${p.name}（${p.cost}金）`), `：${p.text}`)),
        ),
      ])
    }

    return null
  }

  function render(view, fromServer = true) {
    if (fromServer) computeDiffFx(view)
    currentView = view
    const data = view.data
    const stateKey = `${view.window}:${data.phase}:${data.activeSeat}:${data.currentCharacter}`
    if (stateKey !== ui.lastKey) {
      ui.lastKey = stateKey
      resetTransient()
    }

    const canSubmit = view.status === 'active' && view.canAct && ui.online && !ui.pending
    const oppList =
      view.me.seat === null ? data.players : data.players.filter((p) => p.seat !== view.me.seat)
    const isCompact = resolveOpponentCompact(data, oppList.length)

    const frame = h(
      'div',
      { class: `table-frame ${fx.shake ? 'fx-shake' : ''} ${ui.isMobile ? 'is-mobile' : ''}` },
      h('span', { class: 'corner-ornament tl' }),
      h('span', { class: 'corner-ornament tr' }),
      h('span', { class: 'corner-ornament bl' }),
      h('span', { class: 'corner-ornament br' }),
      renderTopRail(view, data, oppList.length, isCompact),
      ui.error ? h('div', { class: 'error-bar' }, ui.error) : null,
      renderOpponentsRow(view, data, oppList, isCompact),
      renderMobileTicker(data),
      renderCenterStage(view, data, canSubmit),
      renderBottomDock(view, data, canSubmit),
    )

    const bannerNode = fx.banner
      ? h(
          'div',
          { class: 'fx-banner-wrap', 'data-seq': fx.banner.id },
          h('div', { class: `fx-banner ${fx.banner.danger ? 'danger' : ''}` }, fx.banner.text),
        )
      : null

    root.replaceChildren(...[frame, bannerNode, renderModals(view)].filter(Boolean))
  }

  return { render, setStatus }
}
