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

const ROLE_ICON = { 1: '🗡️', 2: '💰', 3: '✨', 4: '👑', 5: '⛪', 6: '⚖️', 7: '📐', 8: '⚔️' }

function renderUiImg(file, alt, cls = '') {
  const path = `play/ui/${file}`
  if (hasAsset(path)) return h('img', { src: asset(path), alt, class: cls || undefined })
  return null
}

function renderSeatAvatar(seat) {
  const idx = ((Math.max(1, Number(seat) || 1) - 1) % 4) + 1
  return renderUiImg(`avatar-${idx}.webp`, `${seat}号位头像`, 'seat-avatar-img')
}

function renderColorPips(city, variant = 'gem') {
  const { counts } = summarizeCityColors(city)
  return h(
    'div',
    {
      class: `color-pips is-${variant}`,
      title: COLORS.map((c) => `${COLOR_META[c].name} ${counts[c]}`).join(' · '),
    },
    COLORS.map((c) => {
      const n = counts[c]
      if (variant === 'vault') {
        return h(
          'div',
          { class: `vault-gem-row ${n === 0 ? 'zero' : ''}`, title: `${COLOR_META[c].name}：${n} 座` },
          h('span', { class: `gem-diamond gem-${c}` }),
          h('span', { class: 'vault-gem-num' }, n),
        )
      }
      return h(
        'span',
        { class: `pip gem-pip pip-${c} ${n === 0 ? 'zero' : ''}`, title: `${COLOR_META[c].name}：${n} 座` },
        variant === 'mini' ? '' : n > 0 ? n : '',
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

function logToneOf(text) {
  if (!text) return 'muted'
  if (text.includes('刺杀') || text.includes('摧毁')) return 'danger'
  if (text.includes('皇冠') || text.includes('盗贼') || text.includes('征收') || text.includes('终局') || text.includes('获胜') || text.includes('金币')) {
    return 'gold'
  }
  if (text.includes('建造了')) return 'build'
  if (text.includes('无人应答') || text.includes('选角')) return 'muted'
  return 'normal'
}

function logCrestIcon(tone, text) {
  if (tone === 'danger') return text.includes('摧毁') ? '⚔️' : '🗡️'
  if (tone === 'gold') return text.includes('皇冠') ? '👑' : '🪙'
  if (tone === 'build') return '🏛'
  if (tone === 'muted') return '📜'
  return '📯'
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
    errorTimer: null,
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
    panelMode: null, // 'magician' | 'warlord' | 'lab' | 'thieves_den' | null
    redrawSelection: new Set(),
    thievesDenCardId: null,
    thievesDenDiscards: new Set(),
    confirmSkipAbility: false,
    confirmSelfTarget: null, // { kind: 'assassin' | 'thief', rank }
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
    ui.confirmSkipAbility = false
    ui.confirmSelfTarget = null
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

    const killedSkippedNow =
      data.round === prev.round &&
      data.assassinated !== null &&
      data.calledCharacters.includes(data.assassinated) &&
      !prev.calledCharacters.includes(data.assassinated)

    const killedSkippedAtRoundEnd =
      data.round !== prev.round &&
      prev.assassinated !== null &&
      !prev.calledCharacters.includes(prev.assassinated) &&
      data.log.some((l) => l.round === prev.round && l.text.startsWith(`${prev.assassinated} 号`) && l.text.includes('已被刺杀'))

    let banner = null
    if (data.phase === 'finished' && prev.phase !== 'finished') {
      banner = { text: '👑 城邦竣工 · 进入终局计分！', danger: false }
    } else if (destroyed) {
      banner = { text: '⚔️ 军阀攻城！一座地区化为废墟！', danger: true }
    } else if (data.assassinated && data.assassinated !== prev.assassinated) {
      banner = { text: `🗡️ 刺客宣告刺杀 ${data.assassinated} 号 · ${CHARACTER_MAP[data.assassinated].name}！`, danger: true }
    } else if (killedSkippedNow) {
      banner = {
        text: `💀 刺杀生效！${data.assassinated} 号 · ${CHARACTER_MAP[data.assassinated].name} 跳过本轮回合！`,
        danger: true,
      }
    } else if (killedSkippedAtRoundEnd) {
      banner = {
        text: `💀 ${prev.assassinated} 号 · ${CHARACTER_MAP[prev.assassinated].name} 被刺杀跳过 · 第 ${data.round} 轮开始！`,
        danger: true,
      }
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

  function clearErrorToast() {
    if (ui.errorTimer) {
      clearTimeout(ui.errorTimer)
      ui.errorTimer = null
    }
    ui.error = ''
  }

  function setStatus({ online, pending, error }, silent = false) {
    if (online !== undefined) ui.online = online
    if (pending !== undefined) ui.pending = pending
    if (error !== undefined) {
      if (ui.errorTimer) {
        clearTimeout(ui.errorTimer)
        ui.errorTimer = null
      }
      ui.error = error
      if (error) {
        ui.errorTimer = setTimeout(() => {
          ui.errorTimer = null
          ui.error = ''
          if (currentView) render(currentView, false)
        }, 4800)
      }
    }
    if (!silent && currentView) render(currentView, false)
  }

  function submit(action) {
    if (!currentView || ui.pending || !ui.online || !currentView.canAct || currentView.status !== 'active') return
    onAct(action)
  }

  function resolveOpponentCompact() {
    if (ui.isMobile) return true
    if (ui.oppDensity === 'expanded') return false
    return true
  }

  /* ==================== 1. Top Rail (Desktop Carved Medallion Rail + Mobile Mini Bar) ==================== */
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
          curRank ? `#${curRank} ${CHARACTER_MAP[curRank].name}` : data.phase === 'finished' ? '终局' : '选角中',
        ),
      )

      return h(
        'header',
        { class: 'mobile-top-bar' },
        h(
          'div',
          { class: 'm-top-meta' },
          h('strong', {}, `第${data.round}轮`),
          h('span', {}, `${data.targetDistricts}座·牌${data.deckCount}${data.finalRound ? '·终' : ''}`),
        ),
        roleTrigger,
        h(
          'div',
          { class: 'm-top-right' },
          h('button', { type: 'button', class: 'btn-rail m-icon-btn', onclick: () => openModal('overview') }, '👁总览'),
          h(
            'button',
            {
              type: 'button',
              class: `btn-rail m-icon-btn ${hasUnreadLog ? 'has-dot' : ''}`,
              onclick: () => openModal('log'),
            },
            '📜战报',
          ),
          h('button', { type: 'button', class: 'btn-rail m-icon-btn', onclick: () => onBack() }, '退出'),
        ),
      )
    }

    const myChars = new Set(data.me?.characters ?? [])
    const revealedByRank = new Map(data.revealedCharacters.map((r) => [r.character, r]))
    const faceupSet = new Set(data.faceupDiscards)
    const calledSet = new Set(data.calledCharacters)
    const mePlayer = data.me ? data.players.find((p) => p.seat === data.me.seat) : null

    const leftBrand = h(
      'div',
      { class: 'rail-left' },
      h(
        'div',
        { class: 'brand-crest' },
        h('span', { class: 'brand-title' }, '富饶之城'),
        h(
          'span',
          { class: 'brand-sub' },
          `第 ${data.round} 轮 · 目标 ${data.targetDistricts} 座 · 牌库 ${data.deckCount}${data.finalRound ? ' · 终局' : ''}${!ui.online ? ' · 离线' : ''}`,
        ),
      ),
    )

    const medallions = h(
      'div',
      { class: 'medallion-arch' },
      h(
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

          let subPill = null
          if (isCurrent) subPill = h('span', { class: 'med-sub active' }, '● 行动中')
          else if (isDead) subPill = h('span', { class: 'med-sub dead' }, '✕ 已刺杀')
          else if (isFaceup) subPill = h('span', { class: 'med-sub faceup' }, '🔒 已明弃')
          else if (isRobbed) subPill = h('span', { class: 'med-sub rob' }, '💰 被盯上')
          else if (rev) subPill = h('span', { class: 'med-sub rev' }, `${rev.seat}号`)
          else if (isMine) subPill = h('span', { class: 'med-sub mine' }, '★ 我方')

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
            h(
              'div',
              { class: 'medallion-ring' },
              isDead
                ? renderUiImg('wax-seal.webp', '已刺杀', 'med-wax-seal') || h('span', { class: 'medallion-dead-x' }, '✕')
                : renderCharImg(ch.rank),
            ),
            h('span', { class: 'medallion-name' }, `${ch.rank}·${ch.name}`),
            subPill,
          )
        }),
      ),
    )

    const rightTools = h(
      'div',
      { class: 'rail-right' },
      h('button', { type: 'button', class: 'btn-rail', onclick: () => openModal('overview'), title: '战局总览' }, '🗺 总览'),
      oppCount >= 2
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn-rail',
              title: isCompact ? '展开对手建筑缩略图' : '切换为紧凑贵族肖像卡',
              onclick: () => {
                ui.oppDensity = isCompact ? 'expanded' : 'compact'
                render(view, false)
              },
            },
            isCompact ? '展开建筑' : '紧凑卡',
          )
        : null,
      h('button', { type: 'button', class: 'btn-rail', onclick: () => openModal('guide'), title: '规则与图鉴' }, '📖 图鉴'),
      mePlayer
        ? h(
            'div',
            { class: 'rail-me-pill', title: seatName(view, mePlayer.seat) },
            h('span', { class: 'rail-me-gold' }, `🪙 ${mePlayer.gold}`),
            h('span', { class: 'rail-me-avatar' }, renderSeatAvatar(mePlayer.seat)),
          )
        : null,
      h('button', { type: 'button', class: 'btn-rail', onclick: () => onBack() }, '退出'),
    )

    return h('header', { class: 'top-rail' }, leftBrand, medallions, rightTools)
  }

  /* ==================== 2. Upper Row: Concept Portrait Cards (PC & Mobile) ==================== */
  function renderOpponentRoles(p, data) {
    const roles = []
    for (const r of p.revealedCharacters) {
      const dead = data.assassinated === r
      roles.push(h('span', { class: `mini-role-pill ${dead ? 'is-dead' : ''}` }, `${r}·${CHARACTER_MAP[r].name}${dead ? '(亡)' : ''}`))
    }
    const hiddenCount = Math.max(0, p.characterCount - p.revealedCharacters.length)
    for (let i = 0; i < hiddenCount; i++) {
      roles.push(h('span', { class: 'mini-role-pill hidden' }, '暗选'))
    }
    return roles
  }

  function renderOpponentsRow(view, data, list, isCompact) {
    if (ui.isMobile) {
      return h(
        'section',
        { class: 'opponents-row is-compact is-mobile-strip' },
        list.map((p) => {
          const isActive = data.activeSeat === p.seat && data.phase !== 'finished'
          const isCrown = data.crownSeat === p.seat
          const isBot = isBotSeat(view, p.seat)
          const deltaG = fx.goldDelta.get(p.seat) ?? 0
          const hasFreshCity = p.city.some((b) => fx.newBuiltIds.has(b.cardId))

          return h(
            'button',
            {
              type: 'button',
              class: `m-opp-tile ${isActive ? 'is-active' : ''} ${isBot ? 'is-bot' : ''} ${hasFreshCity ? 'fx-built-glow' : ''}`,
              title: `${seatName(view, p.seat)} · 点击查看详情`,
              onclick: () => openModal('opponent', { seat: p.seat }),
            },
            h(
              'div',
              { class: 'mot-top' },
              h(
                'div',
                { class: 'mot-avatar' },
                renderSeatAvatar(p.seat),
                isBot ? h('span', { class: 'mot-ai-tag' }, 'AI') : null,
                isCrown ? h('span', { class: 'mot-crown' }, '♛') : null,
              ),
              h(
                'div',
                { class: 'mot-stats' },
                h(
                  'span',
                  { class: `mot-gold ${deltaG !== 0 ? 'fx-pop' : ''}` },
                  `🪙${p.gold}`,
                ),
                h('span', { class: 'mot-cards' }, `🃏${p.handCount}`),
                h('span', { class: 'mot-city' }, `🏛${p.city.length}`),
              ),
            ),
            renderColorPips(p.city, 'mini'),
          )
        }),
      )
    }

    if (isCompact) {
      return h(
        'section',
        { class: 'opponents-row is-compact' },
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
              class: `opp-portrait-card ${isActive ? 'is-active' : ''} ${isBot ? 'is-bot' : ''} ${hasFreshCity ? 'fx-built-glow' : ''}`,
              title: '点击查看该玩家完整城邦详情',
              onclick: () => openModal('opponent', { seat: p.seat }),
            },
            h(
              'div',
              { class: 'opc-avatar' },
              renderSeatAvatar(p.seat),
              isCrown ? h('span', { class: 'opc-crown', title: '皇冠持有者' }, '♛') : null,
            ),
            h(
              'div',
              { class: 'opc-main' },
              h(
                'div',
                { class: 'opc-top' },
                h(
                  'div',
                  { class: 'oc-id' },
                  renderBotBadge(view, p.seat),
                  h('span', { class: 'oc-name' }, seatName(view, p.seat)),
                  ...roles,
                ),
                h(
                  'span',
                  { class: `oc-gold ${deltaG !== 0 ? 'fx-pop' : ''}` },
                  deltaG !== 0
                    ? h('span', { class: `fx-delta ${deltaG > 0 ? 'plus' : 'minus'}` }, `${deltaG > 0 ? '+' : ''}${deltaG}g`)
                    : null,
                  `🪙 ${p.gold}`,
                ),
              ),
              h(
                'div',
                { class: 'opc-bot' },
                renderColorPips(p.city, 'gem'),
                h('span', { class: 'opc-counts' }, `🃏${p.handCount} · 🏛${p.city.length}/${data.targetDistricts}`),
              ),
            ),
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

  function renderStageCorners() {
    return [
      h('span', { class: 'stage-filigree tl', 'aria-hidden': 'true' }),
      h('span', { class: 'stage-filigree tr', 'aria-hidden': 'true' }),
      h('span', { class: 'stage-filigree bl', 'aria-hidden': 'true' }),
      h('span', { class: 'stage-filigree br', 'aria-hidden': 'true' }),
    ]
  }

  /* ==================== Mobile 1-line Contextual Tip Ribbon ==================== */
  function renderMobileTicker(view, data) {
    if (!ui.isMobile) return null
    const isMyTurn = data.turn && view.me.seat === data.turn.seat
    let tipText = data.log.at(-1)?.text || '议会刚刚开幕…'
    if (isMyTurn && data.turn?.character === 1 && !data.turn.abilityUsed) {
      tipText = `第 ${data.round} 轮 · 刺客可在拿金币前或后随时发动刺杀`
    } else if (isMyTurn && data.turn?.character === 2 && !data.turn.abilityUsed) {
      tipText = `第 ${data.round} 轮 · 盗贼可在拿资源前或后随时指定偷窃目标`
    } else if (isMyTurn && data.turn?.character === 8 && !data.turn.abilityUsed) {
      tipText = `第 ${data.round} 轮 · 军阀可巡视城邦并支付造价 -1 金摧毁地区`
    }
    return h(
      'button',
      { type: 'button', class: 'mobile-ticker', onclick: () => openModal('log') },
      h('span', { class: 'ticker-text' }, tipText),
      h('span', { class: 'ticker-more' }, '战报 ›'),
    )
  }

  /* ==================== Right Column inside Center Stage: Rolled Scroll Log ==================== */
  function renderScrollLog(data) {
    if (ui.isMobile) return null
    const entries = [...data.log].reverse()
    return h(
      'aside',
      { class: 'parchment-scroll' },
      h('div', { class: 'scroll-head' }, '议会战报'),
      h(
        'div',
        { class: 'scroll-body' },
        entries.map((item, idx) => {
          const tone = logToneOf(item.text)
          return h(
            'div',
            { class: `scroll-item tone-${tone} ${idx === 0 ? 'is-newest' : ''}` },
            h('span', { class: `log-crest crest-${tone}`, 'aria-hidden': 'true' }, logCrestIcon(tone, item.text)),
            h(
              'div',
              { class: 'log-text-wrap' },
              h('span', { class: 'log-round' }, `R${item.round}`),
              h('span', { class: 'log-msg' }, item.text),
            ),
          )
        }),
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
    const mePlayer = data.me ? data.players.find((p) => p.seat === data.me.seat) : null
    const selfRefBar = mePlayer
      ? h(
          'div',
          { class: 'draft-self-bar' },
          h('span', { class: 'dsb-label' }, '我的城邦'),
          renderColorPips(mePlayer.city),
          h('span', { class: 'dsb-stat' }, `🪙${mePlayer.gold}g · 🃏${mePlayer.handCount} · 🏛${mePlayer.city.length}/${data.targetDistricts}`),
          data.me.characters.length
            ? h(
                'span',
                { class: 'dsb-picked' },
                '已选：',
                ...data.me.characters.map((r) => h('span', { class: 'mini-role-pill' }, `${r}·${CHARACTER_MAP[r].name}`)),
              )
            : null,
        )
      : null

    let leftBody
    if (!isMyTurn) {
      const waitingBot = isBotSeat(view, data.activeSeat)
      leftBody = h(
        'div',
        { class: 'stage-actions-col' },
        h('div', { class: 'stage-title-bar' }, h('h2', {}, heading), h('span', {}, sub)),
        selfRefBar,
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
        selfRefBar,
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
        ...renderStageCorners(),
        h('div', { class: ui.isMobile ? 'stage-mobile-col' : 'stage-draft-layout' }, leftBody, renderScrollLog(data)),
      ),
    )
  }

  function renderRoundStatusSeals(data) {
    const seals = []
    if (data.assassinated !== null) {
      const deadCh = CHARACTER_MAP[data.assassinated]
      seals.push(
        h(
          'div',
          { class: 'wax-ribbon seal-dead', title: `本轮 ${deadCh.rank} 号 ${deadCh.name} 已被刺杀，叫号时将自动跳过` },
          h('span', { class: 'wax-medallion' }, renderUiImg('wax-seal.webp', '刺杀火漆') || '🗡️'),
          h(
            'div',
            { class: 'wax-ribbon-text' },
            h('small', {}, '本轮已刺杀'),
            h('strong', {}, `#${deadCh.rank} ${deadCh.name}`),
          ),
        ),
      )
    }
    if (data.robbed !== null) {
      const robCh = CHARACTER_MAP[data.robbed]
      seals.push(
        h(
          'div',
          { class: 'wax-ribbon seal-rob', title: `本轮 ${robCh.rank} 号 ${robCh.name} 已被盗贼盯上` },
          h('span', { class: 'wax-medallion gold' }, '💰'),
          h(
            'div',
            { class: 'wax-ribbon-text' },
            h('small', {}, '已锁定偷窃'),
            h('strong', {}, `#${robCh.rank} ${robCh.name}`),
          ),
        ),
      )
    }
    if (!seals.length) return null
    return h('div', { class: 'wax-seal-row' }, ...seals)
  }

  function renderStepTracker(data, turn, ch) {
    const step1Done = data.phase === 'turn_actions'
    const step1Active = data.phase === 'turn_resource' || data.phase === 'turn_pick_card'
    const hasSkillReady =
      ([1, 2, 3, 8].includes(ch.rank) && !turn.abilityUsed) || (Boolean(ch.color) && !turn.taxCollected)
    const step2Done = step1Done && !hasSkillReady && turn.buildsLeft === 0

    if (ui.isMobile) {
      return h(
        'div',
        { class: 'm-step-slider' },
        h(
          'div',
          { class: 'm-step-labels' },
          h('span', { class: step1Done ? 'is-done' : step1Active ? 'is-active' : '' }, step1Done ? '✓ 1. 资源' : '1. 资源'),
          h('span', { class: step2Done ? 'is-done' : step1Done || hasSkillReady ? 'is-active' : '' }, '2. 技能/建造'),
          h('span', { class: step2Done ? 'is-active' : '' }, '3. 结束'),
        ),
        h(
          'div',
          { class: 'm-step-rail' },
          h('span', { class: `m-dot ${step1Done ? 'done' : 'active'}` }),
          h('span', { class: `m-line ${step1Done ? 'done' : ''}` }),
          h('span', { class: `m-dot ${step2Done ? 'done' : step1Done ? 'active' : hasSkillReady ? 'hint' : ''}` }),
          h('span', { class: `m-line ${step2Done ? 'done' : ''}` }),
          h('span', { class: `m-dot ${step2Done ? 'active' : ''}` }),
        ),
      )
    }

    return h(
      'div',
      { class: 'chevron-track' },
      h(
        'div',
        { class: `chev-step s1 ${step1Done ? 'is-done' : step1Active ? 'is-active' : ''}` },
        step1Done ? '① 基础资源 ✓' : data.phase === 'turn_pick_card' ? '① 选留摸牌' : '① 基础资源',
      ),
      h(
        'div',
        { class: `chev-step s2 ${step2Done ? 'is-done' : step1Done ? 'is-active' : hasSkillReady ? 'is-hint' : ''}` },
        step2Done ? '② 技能与建造 ✓' : step1Active && hasSkillReady ? '② 技能可先放' : '② 技能与建造',
      ),
      h(
        'div',
        { class: `chev-step s3 ${step2Done ? 'is-active' : step1Done ? 'is-ready' : ''}` },
        '③ 结束回合',
      ),
    )
  }

  function renderPortraitTargetPanel(view, data, ch, canSubmit, lockedRank = null) {
    const isAssassin = ch.rank === 1
    const ranks = isAssassin ? [2, 3, 4, 5, 6, 7, 8] : [3, 4, 5, 6, 7, 8]
    const faceup = new Set(data.faceupDiscards)
    const myChars = new Set(data.me?.characters ?? [])
    const kind = isAssassin ? 'assassin' : 'thief'
    const pendingSelf = ui.confirmSelfTarget?.kind === kind ? ui.confirmSelfTarget.rank : null

    const confirmBar = pendingSelf
      ? h(
          'div',
          { class: 'confirm-guard' },
          h(
            'span',
            {},
            `🛡️ #${pendingSelf} ${CHARACTER_MAP[pendingSelf].name} 是你本轮的另一张身份，确认${isAssassin ? '刺杀自己' : '偷窃自己'}？`,
          ),
          h(
            'div',
            { class: 'action-inline' },
            h(
              'button',
              {
                type: 'button',
                class: 'gilded-btn danger compact',
                disabled: !canSubmit,
                onclick: () => {
                  const r = pendingSelf
                  ui.confirmSelfTarget = null
                  submit(
                    isAssassin
                      ? { type: 'assassin_kill', targetCharacter: r }
                      : { type: 'thief_steal', targetCharacter: r },
                  )
                },
              },
              '仍要指定',
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'gilded-btn secondary compact',
                onclick: () => {
                  ui.confirmSelfTarget = null
                  render(view, false)
                },
              },
              '取消',
            ),
          ),
        )
      : null

    // Mobile: 3-column Portrait Card Grid matching Left Phone concept!
    if (ui.isMobile) {
      return h(
        'div',
        { class: `target-frame is-mobile ${isAssassin ? 'is-assassin' : 'is-thief'}` },
        h(
          'div',
          { class: 'tf-header' },
          h('span', { class: 'tf-line' }),
          h('span', { class: 'tf-title' }, isAssassin ? '刺客目标选择' : '盗贼目标选择'),
          h('span', { class: 'tf-line' }),
        ),
        h(
          'div',
          { class: 'm-target-grid' },
          ranks.map((r) => {
            const isLocked = lockedRank === r
            const isDead = !isAssassin && data.assassinated === r
            const isFaceup = faceup.has(r)
            const isMine = myChars.has(r)
            const blocked = lockedRank !== null || isDead || isFaceup
            const cls = [
              'm-target-card',
              isLocked ? 'is-locked' : '',
              isDead ? 'is-dead' : '',
              isFaceup ? 'is-faceup' : '',
              isMine && !isLocked ? 'is-mine' : '',
              pendingSelf === r ? 'is-selected' : '',
              lockedRank !== null && !isLocked ? 'is-dimmed' : '',
            ]
              .filter(Boolean)
              .join(' ')

            return h(
              'button',
              {
                type: 'button',
                class: cls,
                disabled: !canSubmit || blocked,
                onclick: () => {
                  if (isMine) {
                    ui.confirmSelfTarget = { kind, rank: r }
                    render(view, false)
                    return
                  }
                  ui.confirmSelfTarget = null
                  submit(
                    isAssassin
                      ? { type: 'assassin_kill', targetCharacter: r }
                      : { type: 'thief_steal', targetCharacter: r },
                  )
                },
              },
              h(
                'div',
                { class: 'mtc-art' },
                isFaceup
                  ? h('span', { class: 'mtc-ban' }, '⊘')
                  : renderCharImg(r),
                isDead ? h('span', { class: 'tt-dead-x' }, '✕') : null,
                isMine && !isLocked ? h('span', { class: 'mtc-shield', title: '己方角色' }, '🛡️') : null,
              ),
              isLocked
                ? h('div', { class: `mtc-lock-pill ${isAssassin ? 'dead' : 'rob'}` }, `${isAssassin ? '已杀' : '已盗'} #${r}${CHARACTER_MAP[r].name}`)
                : h('div', { class: 'mtc-name' }, `#${r} ${CHARACTER_MAP[r].name}${isFaceup ? ' (弃)' : ''}`),
            )
          }),
        ),
        confirmBar,
      )
    }

    // PC Desktop: 3-column Embossed Metallic Crimson/Gold Plaques matching PC Concept Art!
    return h(
      'div',
      { class: `target-frame ${isAssassin ? 'is-assassin' : 'is-thief'}` },
      h(
        'div',
        { class: 'tf-header' },
        h('span', { class: 'tf-line' }),
        h('span', { class: 'tf-title' }, isAssassin ? '刺客目标选择' : '盗贼目标选择'),
        h('span', { class: 'tf-line' }),
      ),
      h(
        'div',
        { class: 'plaque-grid' },
        ranks.map((r) => {
          const isDead = !isAssassin && data.assassinated === r
          const isFaceup = faceup.has(r)
          const isMine = myChars.has(r)
          const blocked = isDead || isFaceup
          const cls = [
            'target-plaque',
            isAssassin ? 'tone-assassin' : 'tone-thief',
            blocked ? 'is-locked-out' : '',
            isMine ? 'is-mine' : '',
            pendingSelf === r ? 'is-selected' : '',
          ]
            .filter(Boolean)
            .join(' ')

          return h(
            'button',
            {
              type: 'button',
              class: cls,
              disabled: !canSubmit || blocked,
              title: isDead
                ? '已被刺杀，无法偷窃'
                : isFaceup
                  ? '本轮已明弃，场上无人持有'
                  : isMine
                    ? '你自己的另一张身份（点击需二次确认）'
                    : `${isAssassin ? '刺杀' : '偷窃'} #${r} ${CHARACTER_MAP[r].name}`,
              onclick: () => {
                if (isMine) {
                  ui.confirmSelfTarget = { kind, rank: r }
                  render(view, false)
                  return
                }
                ui.confirmSelfTarget = null
                submit(
                  isAssassin
                    ? { type: 'assassin_kill', targetCharacter: r }
                    : { type: 'thief_steal', targetCharacter: r },
                )
              },
            },
            h('span', { class: 'tp-icon' }, ROLE_ICON[r]),
            h('span', { class: 'tp-label' }, `#${r} ${CHARACTER_MAP[r].name}`),
            isFaceup ? h('span', { class: 'tp-lock', title: '本轮明弃' }, '🔒') : null,
            isDead ? h('span', { class: 'tp-dead' }, '✕') : null,
            isMine ? h('span', { class: 'tp-shield', title: '己方另一角色' }, '🛡️') : null,
          )
        }),
      ),
      confirmBar,
    )
  }

  function renderWarlordPanel(view, data, activePlayer, canSubmit) {
    const bishopSeat = data.revealedCharacters.find((r) => r.character === 5 && !r.dead)?.seat ?? null
    const targets = [...data.players].sort((a, b) => Number(a.seat === activePlayer.seat) - Number(b.seat === activePlayer.seat))

    const cards = targets.map((p) => {
      const isMe = p.seat === activePlayer.seat
      const isBishop = p.seat === bishopSeat
      const isFull = p.city.length >= data.targetDistricts
      const isEmpty = p.city.length === 0
      const latestBuilt = p.city.at(-1)
      const latestInfo = latestBuilt ? cardInfo(latestBuilt.cardId) : null
      const revRole = p.revealedCharacters[0]

      let badges = []
      let destroyBtns = []

      if (isBishop) {
        badges.push(h('span', { class: 'wl-badge protected' }, '🛡️ 主教庇护'))
      } else if (isFull) {
        badges.push(h('span', { class: 'wl-badge full' }, `🔒 已建满 ${p.city.length}/${data.targetDistricts}`))
      } else if (isEmpty) {
        badges.push(h('span', { class: 'wl-badge muted' }, '尚无建筑'))
      } else {
        for (const b of p.city) {
          const info = cardInfo(b.cardId)
          const cost = Math.max(0, info.cost - 1)
          if (info.key === 'keep') {
            badges.push(h('span', { class: 'wl-badge immune' }, '🧱 堡垒免疫'))
            continue
          }
          const canAfford = activePlayer.gold >= cost
          destroyBtns.push(
            h(
              'button',
              {
                type: 'button',
                class: `wl-destroy-btn ${canAfford ? '' : 'is-poor'}`,
                disabled: !canSubmit || !canAfford,
                title: canAfford ? `支付 ${cost} 金摧毁【${info.name}】` : `需要 ${cost} 金（当前 ${activePlayer.gold} 金）`,
                onclick: () => submit({ type: 'warlord_destroy', targetSeat: p.seat, cardId: b.cardId }),
              },
              h('span', { class: `wl-dot dot-${info.color}` }),
              h('span', {}, info.name),
              h('strong', {}, canAfford ? `摧毁 ${cost}g` : `缺${cost - activePlayer.gold}g`),
            ),
          )
        }
      }

      return h(
        'div',
        { class: `wl-player-row ${isBishop || isFull ? 'is-immune' : ''}` },
        h(
          'div',
          { class: 'wl-avatar' },
          revRole ? renderCharImg(revRole) : renderSeatAvatar(p.seat),
        ),
        h(
          'div',
          { class: 'wl-main' },
          h(
            'div',
            { class: 'wl-row-head' },
            h(
              'strong',
              {},
              `${isBotSeat(view, p.seat) ? 'AI · ' : ''}${seatName(view, p.seat)}${isMe ? '（自己）' : ''}`,
            ),
            h('span', { class: 'wl-city-prog' }, `🏛${p.city.length}/${data.targetDistricts}`),
          ),
          badges.length || destroyBtns.length
            ? h('div', { class: 'wl-districts' }, ...badges, ...destroyBtns)
            : null,
        ),
        latestInfo
          ? h(
              'div',
              { class: `wl-preview band-${latestInfo.color}`, title: `${latestInfo.name} (${latestInfo.cost}g)` },
              renderDistrictImg(latestInfo.color, latestInfo.name),
              h('span', {}, latestInfo.name),
            )
          : null,
      )
    })

    return h(
      'div',
      { class: 'target-frame warlord-panel' },
      h(
        'div',
        { class: 'wl-head-bar' },
        h('div', { class: 'tf-title' }, `⚔️ 军阀摧毁目标 · 持有 🪙${activePlayer.gold}g`),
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
          '收起',
        ),
      ),
      h('div', { class: 'warlord-list' }, ...cards),
    )
  }

  function renderTurnCenter(view, data, canSubmit) {
    const turn = data.turn
    const ch = CHARACTER_MAP[turn.character]
    const isMyTurn = view.me.seat !== null && turn.seat === view.me.seat
    const activePlayer = data.players.find((p) => p.seat === turn.seat)
    const roundSeals = renderRoundStatusSeals(data)

    const tarotCol = ui.isMobile
      ? h(
          'div',
          { class: 'mobile-role-box' },
          h(
            'div',
            { class: 'mobile-role-strip' },
            h('div', { class: 'mrs-art' }, renderCharImg(ch.rank)),
            h(
              'div',
              { class: 'mrs-info' },
              h('strong', {}, `${ch.rank} · ${ch.name}（${seatName(view, turn.seat)}${isMyTurn ? ' · 你' : ''}）`),
              h('span', {}, ch.summary),
            ),
          ),
          roundSeals,
        )
      : h(
          'div',
          { class: 'tarot-col' },
          h(
            'div',
            { class: 'tarot-card' },
            h('div', { class: 'tarot-art' }, renderCharImg(ch.rank)),
            h('div', { class: 'tarot-caption' }, h('strong', {}, `${ch.rank} · ${ch.name}`), h('small', {}, ch.en)),
          ),
          roundSeals,
        )

    const midNodes = []
    let pcEndTurnPlaque = null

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
    } else if (data.phase === 'turn_pick_card') {
      midNodes.push(
        renderStepTracker(data, turn, ch),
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
    } else {
      // Both turn_resource and turn_actions: FFG 2016 allows character/purple abilities before OR after resource step!
      const isResourcePhase = data.phase === 'turn_resource'
      const hasLib = hasKey(activePlayer.city, 'library')

      midNodes.push(renderStepTracker(data, turn, ch))

      if (isResourcePhase) {
        midNodes.push(
          h(
            'div',
            { class: 'resource-row' },
            h(
              'button',
              { type: 'button', class: 'gilded-btn', disabled: !canSubmit, onclick: () => submit({ type: 'take_gold' }) },
              '🪙 领 2 金币',
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'gilded-btn',
                disabled: !canSubmit || data.deckCount === 0,
                onclick: () => submit({ type: 'draw_cards' }),
              },
              hasLib ? '🃏 摸 2 全留（图书馆）' : '🃏 摸 2 留 1',
            ),
          ),
        )
      }

      // Assassin / Thief target panel (PC: 3-col metallic plaques; Mobile: 3-col portrait grid, persisting locked state!)
      if ((ch.rank === 1 || ch.rank === 2) && !turn.abilityUsed) {
        midNodes.push(renderPortraitTargetPanel(view, data, ch, canSubmit, null))
      } else if (ui.isMobile && ch.rank === 1 && turn.abilityUsed && data.assassinated !== null) {
        midNodes.push(renderPortraitTargetPanel(view, data, ch, canSubmit, data.assassinated))
      } else if (ui.isMobile && ch.rank === 2 && turn.abilityUsed && data.robbed !== null) {
        midNodes.push(renderPortraitTargetPanel(view, data, ch, canSubmit, data.robbed))
      } else if (ch.rank === 1 && turn.abilityUsed && data.assassinated !== null) {
        midNodes.push(
          h(
            'div',
            { class: 'ability-done-bar is-assassin' },
            `🗡️ 刺杀已锁定：#${data.assassinated} ${CHARACTER_MAP[data.assassinated].name}（叫号时将自动跳过）`,
          ),
        )
      } else if (ch.rank === 2 && turn.abilityUsed && data.robbed !== null) {
        midNodes.push(
          h(
            'div',
            { class: 'ability-done-bar is-thief' },
            `💰 偷窃已锁定：#${data.robbed} ${CHARACTER_MAP[data.robbed].name}（其翻开时自动夺取全部金币）`,
          ),
        )
      }

      // Compact single-line Build Quick-Bar (during turn_actions — never pushes bottom hand offscreen!)
      if (!isResourcePhase && data.me) {
        const hasQuarry = hasKey(activePlayer.city, 'quarry')
        const builtKeys = new Set(activePlayer.city.map((b) => cardInfo(b.cardId).key))
        const buildableHand =
          turn.buildsLeft > 0
            ? data.me.hand.filter((id) => {
                const info = cardInfo(id)
                if (builtKeys.has(info.key) && !hasQuarry) return false
                const eff = effectiveBuildCost(activePlayer.city, id)
                if (info.key === 'thieves_den') return activePlayer.gold + (data.me.hand.length - 1) >= eff
                return activePlayer.gold >= eff
              })
            : []

        midNodes.push(
          h(
            'div',
            { class: 'build-hint-bar' },
            h(
              'span',
              { class: 'bhb-status' },
              turn.buildsLeft > 0
                ? buildableHand.length > 0
                  ? `🏛 还可建 ${turn.buildsLeft} 座 · 可建 ${buildableHand.length} 项`
                  : `🏛 还可建 ${turn.buildsLeft} 座 · 当前无可建手牌`
                : '✓ 本回合建造次数已用完',
            ),
            buildableHand.length > 0 && !ui.isMobile
              ? h(
                  'div',
                  { class: 'bhb-chips' },
                  buildableHand.slice(0, 4).map((id) => {
                    const info = cardInfo(id)
                    const eff = effectiveBuildCost(activePlayer.city, id)
                    const isDen = info.key === 'thieves_den'
                    return h(
                      'button',
                      {
                        type: 'button',
                        class: 'bhb-chip',
                        disabled: !canSubmit,
                        onclick: () => {
                          if (isDen) {
                            ui.panelMode = 'thieves_den'
                            ui.thievesDenCardId = id
                            ui.thievesDenDiscards.clear()
                            render(view, false)
                          } else {
                            submit({ type: 'build', cardId: id })
                          }
                        },
                      },
                      h('span', { class: `wl-dot dot-${info.color}` }),
                      `${info.name} ${isDen ? `${eff}·抵` : `${eff}g`}`,
                    )
                  }),
                )
              : null,
          ),
        )
      }

      // Utility & Character Ability action row (Tax, Magician, Warlord, Laboratory, Smithy)
      const utilBtns = []
      if (ch.color && !turn.taxCollected) {
        const taxAmt = calcTax(activePlayer.city, ch.rank)
        utilBtns.push(
          h(
            'button',
            { type: 'button', class: 'gilded-btn compact', disabled: !canSubmit, onclick: () => submit({ type: 'collect_tax' }) },
            `💰 征${COLOR_META[ch.color].name}税 (+${taxAmt}g)`,
          ),
        )
      }
      if (ch.rank === 3 && !turn.abilityUsed) {
        utilBtns.push(
          h(
            'button',
            {
              type: 'button',
              class: `gilded-btn compact ${ui.panelMode === 'magician' ? '' : 'secondary'}`,
              disabled: !canSubmit,
              onclick: () => {
                ui.panelMode = ui.panelMode === 'magician' ? null : 'magician'
                ui.redrawSelection.clear()
                render(view, false)
              },
            },
            '✨ 魔术师技能',
          ),
        )
      }
      if (ch.rank === 8 && !turn.abilityUsed) {
        utilBtns.push(
          h(
            'button',
            {
              type: 'button',
              class: 'gilded-btn danger compact',
              disabled: !canSubmit,
              onclick: () => {
                ui.panelMode = ui.panelMode === 'warlord' ? null : 'warlord'
                render(view, false)
              },
            },
            ui.panelMode === 'warlord' ? '收起摧毁面板' : '⚔️ 军阀摧毁建筑',
          ),
        )
      }
      if (hasKey(activePlayer.city, 'laboratory') && !turn.labUsed && (data.me?.hand.length ?? 0) > 0) {
        utilBtns.push(
          h(
            'button',
            {
              type: 'button',
              class: `gilded-btn compact ${ui.panelMode === 'lab' ? '' : 'secondary'}`,
              disabled: !canSubmit,
              onclick: () => {
                ui.panelMode = ui.panelMode === 'lab' ? null : 'lab'
                ui.mobileTab = 'hand'
                render(view, false)
              },
            },
            '⚗️ 实验室 (+2g)',
          ),
        )
      }
      if (hasKey(activePlayer.city, 'smithy') && !turn.smithyUsed) {
        utilBtns.push(
          h(
            'button',
            {
              type: 'button',
              class: 'gilded-btn secondary compact',
              disabled: !canSubmit || activePlayer.gold < 2 || data.deckCount === 0,
              onclick: () => submit({ type: 'use_smithy' }),
            },
            '🔨 铁匠铺 (2g→3牌)',
          ),
        )
      }

      if (utilBtns.length) {
        midNodes.push(h('div', { class: 'action-inline util-action-row' }, ...utilBtns))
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
        midNodes.push(renderWarlordPanel(view, data, activePlayer, canSubmit))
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

      if (!isResourcePhase && ui.panelMode === 'thieves_den' && ui.thievesDenCardId) {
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

      // End Turn with confirmation guard if Assassin/Thief hasn't used their ability!
      if (!isResourcePhase) {
        const warnAbility = [1, 2].includes(ch.rank) && !turn.abilityUsed
        if (warnAbility && ui.confirmSkipAbility) {
          midNodes.push(
            h(
              'div',
              { class: 'confirm-guard' },
              h('span', {}, `⚠️ 尚未发动${ch.name}技能，确认直接跳过并结束回合？`),
              h(
                'div',
                { class: 'action-inline' },
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'gilded-btn danger compact',
                    disabled: !canSubmit,
                    onclick: () => {
                      ui.confirmSkipAbility = false
                      submit({ type: 'end_turn' })
                    },
                  },
                  '确认放弃技能并结束',
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'gilded-btn secondary compact',
                    onclick: () => {
                      ui.confirmSkipAbility = false
                      render(view, false)
                    },
                  },
                  '返回释放技能',
                ),
              ),
            ),
          )
        } else {
          const endBtn = h(
            'button',
            {
              type: 'button',
              class: ui.isMobile
                ? warnAbility
                  ? 'gilded-btn secondary'
                  : 'gilded-btn'
                : `end-turn-plaque ${warnAbility ? 'warn' : ''}`,
              disabled: !canSubmit,
              onclick: () => {
                if (warnAbility) {
                  ui.confirmSkipAbility = true
                  render(view, false)
                  return
                }
                submit({ type: 'end_turn' })
              },
            },
            warnAbility ? '跳过技能 · 结束回合' : '✓ 结束回合',
          )
          if (ui.isMobile) midNodes.push(endBtn)
          else pcEndTurnPlaque = endBtn
        }
      }
    }

    return h(
      'section',
      { class: 'center-wrap' },
      h(
        'div',
        { class: `center-stage ${pcEndTurnPlaque ? 'has-end-plaque' : ''}` },
        ...renderStageCorners(),
        h(
          'div',
          { class: ui.isMobile ? 'stage-mobile-col' : 'stage-three-col' },
          tarotCol,
          h('div', { class: 'stage-actions-col' }, ...midNodes),
          renderScrollLog(data),
        ),
        pcEndTurnPlaque,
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
        ...renderStageCorners(),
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
      renderColorPips(mePlayer.city, 'vault'),
      h(
        'div',
        { class: 'vault-coins-col' },
        h(
          'div',
          { class: `gold-stack ${deltaG !== 0 ? 'fx-pop' : ''}` },
          deltaG !== 0
            ? h('span', { class: `fx-delta ${deltaG > 0 ? 'plus' : 'minus'}` }, `${deltaG > 0 ? '+' : ''}${deltaG}g`)
            : null,
          renderUiImg('coins.webp', '金币', 'vault-coins-img') || h('div', { class: 'coin-emblem' }, '¤'),
        ),
        h('div', { class: 'vault-title' }, `${mePlayer.gold} 金币`),
        data.crownSeat === mePlayer.seat ? h('div', { class: 'vault-crown', title: '你持有皇冠' }, '♛') : null,
        h(
          'div',
          { class: 'vault-roles' },
          ...data.me.characters.map((r) => {
            const dead = data.assassinated === r
            return h(
              'span',
              { class: `mini-role-pill ${dead ? 'is-dead' : ''}` },
              `${r}·${CHARACTER_MAP[r].name}${dead ? '(亡)' : ''}`,
            )
          }),
        ),
      ),
    )

    return h(
      'div',
      { class: 'my-city-tray' },
      h('div', { class: 'dock-ribbon' }, `我的城邦 (${mePlayer.city.length}/${data.targetDistricts})`),
      h('div', { class: 'my-city-slots' }, ...cityNodes),
      vaultBox,
    )
  }

  function renderMobileFocusedBar(view, data, mePlayer, isMyBuildStep, isMyAbilityStep, canSubmit) {
    if (!ui.isMobile || !ui.focusedHandCardId || !data.me.hand.includes(ui.focusedHandCardId)) return null
    const cardId = ui.focusedHandCardId
    const { info, effCost, isThievesDen, canBuild, reason } = evaluateCardAction(cardId, mePlayer, data, isMyBuildStep)

    let primaryBtn = null
    if (ui.panelMode === 'magician' && isMyAbilityStep) {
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
    } else if (ui.panelMode === 'lab' && isMyAbilityStep) {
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
    } else if (ui.panelMode === 'thieves_den' && isMyBuildStep) {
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
    } else if (isMyBuildStep) {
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
            isThievesDen ? `🏴 建造（${effCost}·抵）` : `🏛 建造 ${effCost}g`,
          )
        : h('span', { class: 'm-focus-reason' }, reason)
    }

    return h(
      'div',
      { class: 'mobile-focus-bar' },
      h(
        'div',
        { class: 'm-focus-info' },
        h('strong', {}, `${info.name} · ${effCost}g`),
        h('span', {}, `${COLOR_META[info.color].name} · ${info.text || '基础建筑'}`),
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
            onclick: () => openModal('card', { cardId }),
          },
          '详情',
        ),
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
    const isMyBuildStep = data.phase === 'turn_actions' && data.turn?.seat === data.me.seat
    const isMyAbilityStep =
      (data.phase === 'turn_resource' || data.phase === 'turn_actions') && data.turn?.seat === data.me.seat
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
              isMyBuildStep,
            )
            const isNew = fx.newHandIds.has(cardId)
            const isFocused = ui.isMobile && ui.focusedHandCardId === cardId

            let actionNode = null
            let selected = false

            if (ui.panelMode === 'magician' && isMyAbilityStep) {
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
            } else if (ui.panelMode === 'lab' && isMyAbilityStep) {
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
            } else if (ui.panelMode === 'thieves_den' && isMyBuildStep) {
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
            } else if (isMyBuildStep) {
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
            ...data.me.characters.map((r) => {
              const dead = data.assassinated === r
              return h(
                'span',
                { class: `mini-role-pill ${dead ? 'is-dead' : ''}` },
                `${r}·${CHARACTER_MAP[r].name}${dead ? '(亡)' : ''}`,
              )
            }),
          ),
        ),
        ui.mobileTab === 'hand'
          ? [
              renderMobileFocusedBar(view, data, mePlayer, isMyBuildStep, isMyAbilityStep, canSubmit),
              h('div', { class: 'mobile-hand-strip' }, ...renderHandCards()),
            ]
          : renderMyCityTray(view, data, mePlayer, deltaG),
      )
    }

    const handZone = h(
      'div',
      { class: 'hand-zone' },
      h('div', { class: 'dock-ribbon' }, `我的手牌 (${total} 张)`),
      h('div', { class: 'fanned-hand' }, ...renderHandCards()),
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
                ? data.me.characters.map((r) => {
                    const dead = data.assassinated === r
                    return h(
                      'span',
                      { class: `mini-role-pill ${dead ? 'is-dead' : ''}` },
                      `${r}·${CHARACTER_MAP[r].name}${dead ? '(亡)' : ''}`,
                    )
                  })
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
                    ? data.me.characters.map((r) => {
                        const dead = data.assassinated === r
                        return h(
                          'span',
                          { class: `mini-role-pill ${dead ? 'is-dead' : ''}` },
                          `${r}·${CHARACTER_MAP[r].name}${dead ? '(亡)' : ''}`,
                        )
                      })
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
              { class: `scroll-item tone-${logToneOf(item.text)} ${idx === 0 ? 'is-newest' : ''}` },
              h('span', { class: 'log-round' }, `R${item.round}`),
              h('span', { class: 'log-msg' }, item.text),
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
      renderOpponentsRow(view, data, oppList, isCompact),
      renderMobileTicker(view, data),
      renderCenterStage(view, data, canSubmit),
      renderBottomDock(view, data, canSubmit),
    )

    const toastNode = ui.error
      ? h(
          'div',
          { class: 'toast-error', role: 'alert' },
          h('span', {}, `⚠️ ${ui.error}`),
          h(
            'button',
            {
              type: 'button',
              class: 'toast-close',
              'aria-label': '关闭提示',
              onclick: () => {
                clearErrorToast()
                render(view, false)
              },
            },
            '✕',
          ),
        )
      : null

    const bannerNode = fx.banner
      ? h(
          'div',
          { class: 'fx-banner-wrap', 'data-seq': fx.banner.id },
          h('div', { class: `fx-banner ${fx.banner.danger ? 'danger' : ''}` }, fx.banner.text),
        )
      : null

    root.replaceChildren(...[frame, toastNode, bannerNode, renderModals(view)].filter(Boolean))
  }

  return { render, setStatus }
}
