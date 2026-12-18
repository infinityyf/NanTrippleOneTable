import host from '/config.js'
import { connect } from './sdk/client.js'
import { createGameLogger } from './sdk/log.js'
import {
  CARD_BY_ID,
  CARDS,
  FACTIONS,
  PASSIVE_LEADERS,
  PREMADE_DECKS,
  ROWS,
  isDeckEligible,
  isHeroCard,
  isSpecialOrWeather,
  isUnitCard,
  leadersForFaction,
} from './engine/cards.js'
import { abilityMeta, cardTitle, factionMeta, t } from './engine/i18n.js'
import { isNonHeroUnit } from './engine/score.js'
import { cardImg, createAudioController, el, safeAsset, showToast } from './ui.js'

const app = document.getElementById('app')

let sdk
let log
let audio
let latestView = null
let online = true
let expired = false
let busy = false

// Pure UI state (never authoritative)
let lang = 'zh'
let selectedHandUid = null
let detailCardId = null
let graveModalSeat = null
let revealedModalOpen = false
let lastEventSig = ''

// Deck editor local draft
let draftFaction = 'realms'
let draftLeaderId = PREMADE_DECKS[0].leader
let draftCounts = new Map(PREMADE_DECKS[0].cards)
let draftFilter = 'all'
let prefsLoaded = false
const saveRevs = new Map()
const avatarUrls = new Map()

function loadPremadeForFaction(faction, variant = 0) {
  const list = PREMADE_DECKS.filter((d) => d.faction === faction)
  const pick = list[variant] || list[0]
  draftFaction = faction
  draftLeaderId = pick.leader
  draftCounts = new Map(pick.cards)
}

function deckStats(countsMap) {
  let units = 0
  let specials = 0
  let heroes = 0
  let power = 0
  let total = 0
  for (const [id, cnt] of countsMap.entries()) {
    const c = CARD_BY_ID[id]
    if (!c || cnt <= 0) continue
    total += cnt
    if (isUnitCard(c)) {
      units += cnt
      power += c.strength * cnt
      if (isHeroCard(c)) heroes += cnt
    } else if (isSpecialOrWeather(c)) {
      specials += cnt
    }
  }
  return { units, specials, heroes, power, total, valid: units >= 22 && specials <= 10 }
}

function playerMeta(view, seat) {
  return view.players.find((p) => p.seat === seat) || { seat, name: `#${seat}`, avatar: 0, id: '' }
}

function fetchAvatarsOnce(view) {
  if (!sdk || !view?.players) return
  for (const p of view.players) {
    if (!p.seat || p.bot || avatarUrls.has(p.seat)) continue
    avatarUrls.set(p.seat, null)
    sdk
      .getAvatar(p.seat)
      .then((res) => {
        if (res?.png && res.png.byteLength > 0) {
          const url = URL.createObjectURL(new Blob([res.png], { type: 'image/png' }))
          avatarUrls.set(p.seat, url)
          render()
        }
      })
      .catch(() => {})
  }
}

async function loadPrefsOnce(view) {
  if (prefsLoaded || !sdk || !view?.me?.seat) return
  prefsLoaded = true
  try {
    const saved = await sdk.read('prefs')
    saveRevs.set('prefs', saved.revision || 0)
    if (saved.data && typeof saved.data === 'object') {
      if (saved.data.lang === 'zh' || saved.data.lang === 'en') lang = saved.data.lang
      if (typeof saved.data.sfx === 'boolean') audio.setSfx(saved.data.sfx)
      render()
    }
  } catch {
    try {
      const local = JSON.parse(localStorage.getItem('gwent_classic_prefs') || 'null')
      if (local?.lang === 'zh' || local?.lang === 'en') lang = local.lang
    } catch {}
  }
}

async function persistPrefs() {
  const payload = { schemaVersion: 1, lang, sfx: audio.sfxEnabled }
  try {
    localStorage.setItem('gwent_classic_prefs', JSON.stringify(payload))
  } catch {}
  if (!sdk || !latestView?.canAct || !latestView?.me?.seat) return
  try {
    const rev = saveRevs.get('prefs') ?? (await sdk.read('prefs')).revision ?? 0
    const next = await sdk.write('prefs', rev, payload)
    saveRevs.set('prefs', next.revision)
  } catch {}
}

async function saveCurrentDeck() {
  const slot = `deck-${draftFaction}`
  const payload = {
    schemaVersion: 1,
    faction: draftFaction,
    leaderId: draftLeaderId,
    cards: [...draftCounts.entries()].filter(([, cnt]) => cnt > 0),
  }
  try {
    localStorage.setItem(`gwent_classic_${slot}`, JSON.stringify(payload))
  } catch {}
  if (sdk && latestView?.canAct && latestView?.me?.seat) {
    try {
      const cur = await sdk.read(slot)
      const next = await sdk.write(slot, cur.revision || 0, payload)
      saveRevs.set(slot, next.revision)
      showToast(t(lang, 'savedOk'))
      return
    } catch (err) {
      log?.warn('save_deck_fallback', err?.message || 'save failed', { code: err?.code || 'ERR' })
    }
  }
  showToast(t(lang, 'savedOk'))
}

async function loadSavedDeck(faction) {
  const slot = `deck-${faction}`
  let data = null
  if (sdk && latestView?.me?.seat) {
    try {
      const res = await sdk.read(slot)
      saveRevs.set(slot, res.revision || 0)
      if (res.data) data = res.data
    } catch {}
  }
  if (!data) {
    try {
      data = JSON.parse(localStorage.getItem(`gwent_classic_${slot}`) || 'null')
    } catch {}
  }
  if (data && data.faction === faction && Array.isArray(data.cards)) {
    draftFaction = faction
    draftLeaderId = Number.isInteger(data.leaderId) ? data.leaderId : leadersForFaction(faction)[0].id
    draftCounts = new Map(data.cards)
    audio.playSfx('ui_card_bank')
    render()
  } else {
    showToast(t(lang, 'noSaved'))
  }
}

async function sendAction(action) {
  if (!sdk || !latestView || busy || expired || !latestView.canAct || latestView.status !== 'active') return
  busy = true
  const commandId = crypto.randomUUID()
  const windowAtClick = latestView.window
  try {
    await sdk.act(action, windowAtClick, commandId)
    selectedHandUid = null
  } catch (err) {
    if (err?.code === 'ROOM_EXPIRED') {
      expired = true
      showToast(err.message || '房间已过期')
      return
    }
    if (err?.code === 'NETWORK' || err?.code === 'TIMEOUT') {
      try {
        await sdk.receipt(commandId)
      } catch {
        // Receipt unknown; refresh below
      }
    } else if (err?.code === 'STALE_WINDOW') {
      selectedHandUid = null
      showToast(err.message || '局面已更新，请重新确认')
    } else {
      showToast(err?.message || err?.code || '操作失败')
      log?.warn('act_rejected', err?.message || 'act error', { code: err?.code || 'ERR', type: action.type })
    }
  } finally {
    busy = false
    if (!expired) {
      try {
        await sdk.refresh()
      } catch {}
    }
  }
}

function playNewEventsSfx(view) {
  const evs = view?.data?.lastEvents || []
  if (!evs.length) return
  const tail = evs[evs.length - 1]
  const sig = `${view.window}:${evs.length}:${tail.kind}:${tail.seat || 0}:${tail.cardId ?? -1}`
  if (sig === lastEventSig) return
  const firstFrame = lastEventSig === ''
  lastEventSig = sig
  if (firstFrame) return
  if (tail.sfx) audio.playSfx(tail.sfx)
}

function avatarButton(player) {
  const customUrl = avatarUrls.get(player.seat)
  const content = customUrl
    ? el('img', { src: customUrl, alt: player.name })
    : el('span', { class: 'avatar-num', text: player.bot ? 'AI' : String(player.avatar ?? 0) })
  return el(
    'button',
    {
      class: 'avatar-btn',
      title: player.name,
      disabled: Boolean(player.bot || !player.seat),
      onClick: () => {
        if (!player.bot && player.seat) sdk?.openPlayer(player.seat).catch(() => {})
      },
    },
    content,
  )
}

function renderTopbar(view) {
  const d = view.data
  const mySeat = view.me.seat
  let statusText = t(lang, 'spectating')
  let turnClass = ''
  if (mySeat !== null) {
    if (d.phase === 'playing') {
      const pendingMine = d.pending && d.pending.seat === mySeat
      const isMyTurn = pendingMine || (!d.pending && d.turn === mySeat)
      statusText = isMyTurn ? t(lang, 'yourTurn') : t(lang, 'oppTurn')
      if (isMyTurn) turnClass = 'turn-me'
    } else if (d.phase === 'deck_select') {
      statusText = t(lang, 'deckSelectTitle')
    } else if (d.phase === 'mulligan') {
      statusText = t(lang, 'mulliganTitle')
    } else if (d.phase === 'coin_flip') {
      statusText = d.turn === mySeat ? t(lang, 'coinTitle') : t(lang, 'waitingCoin')
      if (d.turn === mySeat) turnClass = 'turn-me'
    } else if (d.phase === 'finished') {
      const meP = d.players[String(mySeat)]
      const oppSeat = d.seats[0] === mySeat ? d.seats[1] : d.seats[0]
      const oppP = d.players[String(oppSeat)]
      statusText = meP.gems > oppP.gems ? t(lang, 'victory') : meP.gems < oppP.gems ? t(lang, 'defeat') : t(lang, 'draw')
    }
  }

  return el(
    'header',
    { class: 'topbar' },
    el(
      'div',
      { class: 'topbar-left' },
      el('span', { class: 'brand', text: t(lang, 'title') }),
      el('span', { class: 'pill', text: t(lang, 'round', { n: d.round }) }),
      el('span', { class: `pill ${turnClass}`, text: statusText }),
      !online ? el('span', { class: 'pill offline', text: t(lang, 'offline') }) : null,
      mySeat !== null && !view.canAct && view.status === 'active'
        ? el('span', { class: 'pill offline', text: t(lang, 'readOnly') })
        : null,
    ),
    el(
      'div',
      { class: 'topbar-right' },
      el('button', {
        text: t(lang, 'langBtn'),
        onClick: () => {
          lang = lang === 'zh' ? 'en' : 'zh'
          persistPrefs()
          render()
        },
      }),
      el('button', {
        class: audio.sfxEnabled ? 'active' : '',
        text: audio.sfxEnabled ? t(lang, 'sfxOn') : t(lang, 'sfxOff'),
        onClick: () => {
          audio.setSfx(!audio.sfxEnabled)
          persistPrefs()
          render()
        },
      }),
      audio.hasBgm
        ? el('button', {
            class: audio.bgmEnabled ? 'active' : '',
            text: audio.bgmEnabled ? t(lang, 'bgmOn') : t(lang, 'bgmOff'),
            onClick: () => {
              audio.setBgm(!audio.bgmEnabled)
              render()
            },
          })
        : null,
      el('button', {
        text: t(lang, 'backRoom'),
        onClick: () => {
          audio.stopAll()
          sdk?.back().catch(() => {})
        },
      }),
    ),
  )
}

function renderRosterBar(view) {
  const [s1, s2] = view.data.seats
  const p1 = playerMeta(view, s1)
  const p2 = playerMeta(view, s2)
  return el(
    'div',
    { class: 'roster-bar' },
    el('div', { class: 'roster-player' }, avatarButton(p1), el('strong', { text: p1.name })),
    el('span', { class: 'pill', text: 'VS' }),
    el('div', { class: 'roster-player' }, el('strong', { text: p2.name }), avatarButton(p2)),
  )
}

function abilitySummary(card) {
  if (!card) return ''
  const parts = card.abilities.filter((a) => a !== 'vildkarrl').map((a) => abilityMeta(a, lang)[0])
  return parts.join(' · ')
}

function renderDeckSelect(view) {
  const mySeat = view.me.seat
  const myState = mySeat !== null ? view.data.players[String(mySeat)] : null

  if (mySeat === null) {
    return el(
      'main',
      { class: 'center-stage' },
      el('div', { class: 'panel-box' }, el('h3', { text: t(lang, 'deckSelectTitle') }), el('p', { text: t(lang, 'spectatorDeckWait') })),
    )
  }

  if (myState.ready) {
    const fm = factionMeta(myState.faction, lang)
    const leader = CARD_BY_ID[myState.leaderId]
    return el(
      'main',
      { class: 'center-stage' },
      el(
        'div',
        { class: 'panel-box' },
        el('h3', { text: t(lang, 'waitingOppDeck') }),
        el('p', { text: `${fm.name} · ${cardTitle(leader, lang)} (${myState.deckCount} ${t(lang, 'totalCards')})` }),
      ),
    )
  }

  const stats = deckStats(draftCounts)
  const leaders = leadersForFaction(draftFaction)
  if (!leaders.some((l) => l.id === draftLeaderId)) draftLeaderId = leaders[0].id
  const fm = factionMeta(draftFaction, lang)
  const canSubmit = view.canAct && view.status === 'active' && stats.valid && !busy

  // Eligible collection cards
  const eligible = CARDS.filter((c) => isDeckEligible(c, draftFaction)).filter((c) => {
    if (draftFilter === 'faction') return c.deck === draftFaction
    if (draftFilter === 'neutral') return c.deck === 'neutral'
    if (draftFilter === 'special') return c.row === 'special' || c.row === 'weather'
    return true
  })

  const inDeckCards = [...draftCounts.entries()]
    .filter(([, cnt]) => cnt > 0)
    .map(([id, cnt]) => ({ card: CARD_BY_ID[id], cnt }))
    .filter((x) => x.card)
    .sort((a, b) => b.card.strength - a.card.strength || a.card.id - b.card.id)

  return el(
    'main',
    { class: 'deck-stage' },
    el(
      'div',
      { class: 'panel-box' },
      el(
        'div',
        { class: 'faction-tabs' },
        FACTIONS.map((fac) =>
          el(
            'button',
            {
              class: `faction-tab ${draftFaction === fac ? 'active' : ''}`,
              onClick: () => {
                loadPremadeForFaction(fac, 0)
                audio.playSfx('ui_card')
                render()
              },
            },
            el('img', { src: safeAsset(`boot/deck_shield_${fac}.webp`), alt: fac }),
            el('span', { text: factionMeta(fac, lang).name }),
          ),
        ),
      ),
      el(
        'div',
        { class: 'deck-toolbar', style: 'margin-top:10px' },
        el('div', { class: 'deck-perk', text: `${fm.name}：${fm.perk}` }),
        el(
          'div',
          { class: 'deck-actions' },
          el('button', {
            text: t(lang, 'premade1'),
            onClick: () => {
              loadPremadeForFaction(draftFaction, 0)
              audio.playSfx('ui_card_bank')
              render()
            },
          }),
          el('button', {
            text: t(lang, 'premade2'),
            onClick: () => {
              loadPremadeForFaction(draftFaction, 1)
              audio.playSfx('ui_card_bank')
              render()
            },
          }),
          el('button', { text: t(lang, 'loadSaved'), onClick: () => loadSavedDeck(draftFaction) }),
          el('button', { text: t(lang, 'saveDeck'), disabled: !stats.valid, onClick: saveCurrentDeck }),
          el('button', {
            class: 'primary',
            disabled: !canSubmit,
            text: t(lang, 'confirmDeck'),
            onClick: () =>
              sendAction({
                type: 'submit_deck',
                faction: draftFaction,
                leaderId: draftLeaderId,
                cards: [...draftCounts.entries()].filter(([, cnt]) => cnt > 0),
              }),
          }),
        ),
      ),
      el(
        'div',
        { class: 'leader-strip', style: 'margin-top:10px' },
        leaders.map((ld) => {
          const ab = ld.abilities[0]
          const [, desc] = abilityMeta(ab, lang)
          return el(
            'button',
            {
              class: `leader-opt ${draftLeaderId === ld.id ? 'active' : ''}`,
              onClick: () => {
                draftLeaderId = ld.id
                audio.playSfx('ui_card')
                render()
              },
            },
            el('img', { src: cardImg(ld), loading: 'lazy', alt: cardTitle(ld, lang) }),
            el(
              'div',
              { class: 'leader-opt-info' },
              el('div', { class: 'leader-opt-name', text: cardTitle(ld, lang) }),
              el('div', { text: desc }),
            ),
          )
        }),
      ),
      el(
        'div',
        { class: 'deck-stats', style: 'margin-top:10px' },
        el('span', { text: `${t(lang, 'totalCards')}: ${stats.total}` }),
        el('span', {
          class: stats.units >= 22 ? 'stat-ok' : 'stat-bad',
          text: `${t(lang, 'unitCount')}: ${stats.units}/22+`,
        }),
        el('span', {
          class: stats.specials <= 10 ? 'stat-ok' : 'stat-bad',
          text: `${t(lang, 'specialCount')}: ${stats.specials}/10`,
        }),
        el('span', { text: `${t(lang, 'heroes')}: ${stats.heroes}` }),
        el('span', { text: `${t(lang, 'totalPower')}: ${stats.power}` }),
        !stats.valid
          ? el('span', {
              class: 'stat-bad',
              text: stats.units < 22 ? t(lang, 'deckInvalidUnit') : t(lang, 'deckInvalidSpecial'),
            })
          : null,
      ),
    ),
    el(
      'div',
      { class: 'deck-columns' },
      // Collection column
      el(
        'div',
        { class: 'panel-box deck-col' },
        el(
          'div',
          { class: 'col-head' },
          el('strong', { text: `${t(lang, 'collection')} (${eligible.length})` }),
          el(
            'div',
            { class: 'filter-bar' },
            [
              ['all', 'filterAll'],
              ['faction', 'filterFaction'],
              ['neutral', 'filterNeutral'],
              ['special', 'filterSpecial'],
            ].map(([fk, label]) =>
              el('button', {
                class: draftFilter === fk ? 'active' : '',
                text: t(lang, label),
                onClick: () => {
                  draftFilter = fk
                  render()
                },
              }),
            ),
          ),
        ),
        el(
          'div',
          { class: 'card-grid' },
          eligible.map((card) => {
            const cur = draftCounts.get(card.id) || 0
            const avail = card.count - cur
            if (avail <= 0) return null
            return el(
              'div',
              {
                class: `mini-card ${isHeroCard(card) ? 'hero' : ''}`,
                onClick: () => {
                  draftCounts.set(card.id, cur + 1)
                  audio.playSfx('ui_card')
                  render()
                },
              },
              el('img', { class: 'art', src: cardImg(card), loading: 'lazy', alt: cardTitle(card, lang) }),
              isUnitCard(card) ? el('span', { class: `badge-pow ${isHeroCard(card) ? 'hero' : ''}`, text: card.strength }) : null,
              el('span', { class: 'badge-cnt', text: `×${avail}` }),
              el('button', {
                class: 'zoom-btn',
                text: '?',
                onClick: (ev) => {
                  ev.stopPropagation()
                  detailCardId = card.id
                  render()
                },
              }),
              el(
                'div',
                { class: 'mini-card-meta' },
                el('div', { class: 'mini-card-name', text: cardTitle(card, lang) }),
                el('div', { class: 'mini-card-sub', text: `${t(lang, card.row)} ${abilitySummary(card)}` }),
              ),
            )
          }),
        ),
      ),
      // Current Deck column
      el(
        'div',
        { class: 'panel-box deck-col' },
        el('div', { class: 'col-head' }, el('strong', { text: `${t(lang, 'inDeck')} (${stats.total})` })),
        el(
          'div',
          { class: 'card-grid' },
          inDeckCards.map(({ card, cnt }) =>
            el(
              'div',
              {
                class: `mini-card ${isHeroCard(card) ? 'hero' : ''}`,
                onClick: () => {
                  if (cnt <= 1) draftCounts.delete(card.id)
                  else draftCounts.set(card.id, cnt - 1)
                  audio.playSfx('ui_card')
                  render()
                },
              },
              el('img', { class: 'art', src: cardImg(card), loading: 'lazy', alt: cardTitle(card, lang) }),
              isUnitCard(card) ? el('span', { class: `badge-pow ${isHeroCard(card) ? 'hero' : ''}`, text: card.strength }) : null,
              el('span', { class: 'badge-cnt', text: `×${cnt}` }),
              el('button', {
                class: 'zoom-btn',
                text: '?',
                onClick: (ev) => {
                  ev.stopPropagation()
                  detailCardId = card.id
                  render()
                },
              }),
              el(
                'div',
                { class: 'mini-card-meta' },
                el('div', { class: 'mini-card-name', text: cardTitle(card, lang) }),
                el('div', { class: 'mini-card-sub', text: `${t(lang, card.row)} ${abilitySummary(card)}` }),
              ),
            ),
          ),
        ),
      ),
    ),
  )
}

function renderCoinFlip(view) {
  const d = view.data
  const mySeat = view.me.seat
  const isChooser = mySeat !== null && d.turn === mySeat
  const oppSeat = d.seats[0] === mySeat ? d.seats[1] : d.seats[0]
  return el(
    'main',
    { class: 'center-stage' },
    el(
      'div',
      { class: 'panel-box', style: 'max-width:520px;margin:0 auto;text-align:center' },
      el('h3', { text: t(lang, 'coinTitle') }),
      el('p', { text: isChooser ? t(lang, 'coinSub') : t(lang, 'waitingCoin') }),
      isChooser && view.canAct
        ? el(
            'div',
            { class: 'deck-actions', style: 'justify-content:center;margin-top:12px' },
            el('button', {
              class: 'primary',
              text: t(lang, 'goFirst'),
              onClick: () => sendAction({ type: 'choose_first', firstSeat: mySeat }),
            }),
            el('button', {
              text: t(lang, 'letOppStart'),
              onClick: () => sendAction({ type: 'choose_first', firstSeat: oppSeat }),
            }),
          )
        : null,
    ),
  )
}

function renderMulligan(view) {
  const d = view.data
  const mySeat = view.me.seat
  if (mySeat === null) {
    return el(
      'main',
      { class: 'center-stage' },
      el('div', { class: 'panel-box' }, el('h3', { text: t(lang, 'mulliganTitle') }), el('p', { text: t(lang, 'spectatorMulliganWait') })),
    )
  }
  const me = d.players[String(mySeat)]
  if (me.ready) {
    return el(
      'main',
      { class: 'center-stage' },
      el('div', { class: 'panel-box', style: 'text-align:center' }, el('h3', { text: t(lang, 'waitingMulligan') })),
    )
  }
  return el(
    'main',
    { class: 'center-stage' },
    el(
      'div',
      { class: 'panel-box' },
      el(
        'div',
        { class: 'deck-toolbar' },
        el(
          'div',
          {},
          el('strong', { text: t(lang, 'mulliganTitle') }),
          el('div', { class: 'deck-perk', text: t(lang, 'mulliganSub', { n: me.mulligansLeft }) }),
        ),
        el('button', {
          class: 'primary',
          disabled: !view.canAct || busy,
          text: t(lang, 'mulliganDone'),
          onClick: () => sendAction({ type: 'mulligan_done' }),
        }),
      ),
      el(
        'div',
        { class: 'mulligan-hand', style: 'margin-top:12px' },
        me.hand.map((inst) => {
          const card = CARD_BY_ID[inst.cardId]
          return el(
            'div',
            {
              class: `mini-card ${isHeroCard(card) ? 'hero' : ''}`,
              onClick: () => {
                if (!view.canAct || me.mulligansLeft <= 0 || me.deckCount <= 0) return
                audio.playSfx('redraw')
                sendAction({ type: 'mulligan_swap', uid: inst.uid })
              },
            },
            el('img', { class: 'art', src: cardImg(card), loading: 'lazy', alt: cardTitle(card, lang) }),
            isUnitCard(card) ? el('span', { class: `badge-pow ${isHeroCard(card) ? 'hero' : ''}`, text: card.strength }) : null,
            el('button', {
              class: 'zoom-btn',
              text: '?',
              onClick: (ev) => {
                ev.stopPropagation()
                detailCardId = card.id
                render()
              },
            }),
            el(
              'div',
              { class: 'mini-card-meta' },
              el('div', { class: 'mini-card-name', text: cardTitle(card, lang) }),
              el('div', { class: 'mini-card-sub', text: `${t(lang, card.row)} ${abilitySummary(card)}` }),
            ),
          )
        }),
      ),
    ),
  )
}

function renderPlayerPanel(view, pState, oppState, isBottom) {
  const d = view.data
  const meta = playerMeta(view, pState.seat)
  const fm = factionMeta(pState.faction, lang)
  const leader = CARD_BY_ID[pState.leaderId]
  const leaderAb = leader?.abilities[0]
  const isPassive = leaderAb && PASSIVE_LEADERS.has(leaderAb)
  const isMySeat = view.me.seat === pState.seat
  const canUseLeader =
    isMySeat &&
    view.canAct &&
    view.status === 'active' &&
    d.phase === 'playing' &&
    !d.pending &&
    d.turn === pState.seat &&
    !pState.passed &&
    !pState.leaderUsed &&
    !pState.leaderDisabled &&
    !isPassive

  let leaderStatus = ''
  if (pState.leaderDisabled) leaderStatus = t(lang, 'leaderDisabled')
  else if (isPassive) leaderStatus = t(lang, 'leaderPassive')
  else if (pState.leaderUsed) leaderStatus = t(lang, 'leaderUsed')
  else if (canUseLeader) leaderStatus = t(lang, 'useLeader')

  return el(
    'div',
    { class: `player-card ${d.phase === 'playing' && d.turn === pState.seat ? 'active-turn' : ''}` },
    el(
      'div',
      { class: 'player-head' },
      avatarButton(meta),
      el(
        'div',
        { class: 'player-ident' },
        el('div', { class: 'player-name', text: meta.name }),
        el(
          'div',
          { class: 'player-faction' },
          pState.faction ? el('img', { src: safeAsset(`boot/deck_shield_${pState.faction}.webp`), alt: '' }) : null,
          el('span', { text: fm.name }),
        ),
      ),
      el('div', { class: `total-score ${pState.total > oppState.total ? 'leading' : ''}`, text: pState.total }),
    ),
    el(
      'div',
      { class: 'player-metrics' },
      el(
        'div',
        { class: 'gems' },
        [0, 1].map((i) =>
          el('img', {
            src: safeAsset(i < pState.gems ? 'boot/icon_gem_on.webp' : 'boot/icon_gem_off.webp'),
            alt: 'gem',
          }),
        ),
      ),
      el('span', { class: 'pill', text: `${t(lang, 'hand')}: ${pState.handCount}` }),
      pState.passed ? el('span', { class: 'pill offline', text: t(lang, 'passed') }) : null,
    ),
    leader
      ? el(
          'div',
          {
            class: `leader-box ${canUseLeader ? 'usable' : ''} ${pState.leaderUsed || pState.leaderDisabled ? 'used' : ''}`,
            onClick: () => {
              if (canUseLeader) sendAction({ type: 'use_leader' })
              else {
                detailCardId = leader.id
                render()
              }
            },
          },
          el('img', { src: cardImg(leader), alt: cardTitle(leader, lang) }),
          el(
            'div',
            { class: 'leader-box-text' },
            el('div', { class: 'leader-box-title', text: cardTitle(leader, lang) }),
            el('div', { style: 'color:var(--muted)', text: leaderStatus || abilityMeta(leaderAb, lang)[1] }),
          ),
        )
      : null,
    isBottom && isMySeat && d.phase === 'playing'
      ? el(
          'div',
          { style: 'display:flex;gap:6px;flex-wrap:wrap' },
          el('button', {
            class: 'danger',
            style: 'flex:1',
            disabled: !view.canAct || busy || Boolean(d.pending) || d.turn !== pState.seat || pState.passed,
            text: t(lang, 'passBtn'),
            onClick: () => sendAction({ type: 'pass' }),
          }),
          pState.revealedOppHand?.length > 0
            ? el('button', {
                text: `${t(lang, 'revealedTitle')} (${pState.revealedOppHand.length})`,
                onClick: () => {
                  revealedModalOpen = true
                  render()
                },
              })
            : null,
        )
      : null,
  )
}

function renderBoardRow(view, ownerState, rowName, isMine, selectedCard) {
  const d = view.data
  const rowState = ownerState.rows[rowName]
  const weathered =
    (rowName === 'close' && d.weatherFlags.frost) ||
    (rowName === 'ranged' && d.weatherFlags.fog) ||
    (rowName === 'siege' && d.weatherFlags.rain)

  const canInteract =
    isMine &&
    view.me.seat === ownerState.seat &&
    view.canAct &&
    view.status === 'active' &&
    d.phase === 'playing' &&
    !d.pending &&
    d.turn === ownerState.seat &&
    !ownerState.passed

  const needsAgileTarget = canInteract && selectedCard && selectedCard.row === 'agile' && (rowName === 'close' || rowName === 'ranged')
  const needsSpecialRowTarget =
    canInteract &&
    selectedCard &&
    selectedCard.row === 'special' &&
    (selectedCard.abilities.includes('horn') || selectedCard.abilities.includes('mardroeme')) &&
    !rowState.special
  const isDecoyMode = canInteract && selectedCard && selectedCard.abilities.includes('decoy')
  const rowTargetable = Boolean(needsAgileTarget || needsSpecialRowTarget)

  const specialEl = rowState.special
    ? el(
        'div',
        {
          class: 'row-special horned',
          onClick: (ev) => {
            ev.stopPropagation()
            detailCardId = rowState.special.cardId
            render()
          },
        },
        el('img', { src: cardImg(CARD_BY_ID[rowState.special.cardId]), alt: '' }),
      )
    : el('div', {
        class: `row-special ${rowState.leaderHorn ? 'horned' : ''}`,
        text: rowState.leaderHorn ? '×2' : t(lang, rowName),
      })

  return el(
    'div',
    {
      class: `board-row ${weathered ? `weathered-${rowName}` : ''} ${rowTargetable ? 'targetable' : ''}`,
      onClick: () => {
        if (rowTargetable && selectedHandUid !== null) {
          sendAction({ type: 'play_card', uid: selectedHandUid, row: rowName })
        }
      },
    },
    el(
      'div',
      { class: 'row-score' },
      el('div', { class: 'row-score-num', text: rowState.total }),
      el('img', { src: safeAsset(`boot/card_row_${rowName}.webp`), alt: rowName }),
    ),
    specialEl,
    el(
      'div',
      { class: 'row-cards' },
      rowState.cards.map((inst) => {
        const card = CARD_BY_ID[inst.cardId]
        const hero = isHeroCard(card)
        const base = card?.strength ?? 0
        const cur = inst.power ?? base
        const powClass = hero ? 'hero' : cur > base ? 'buff' : cur < base ? 'debuff' : ''
        const decoyValid = isDecoyMode && isNonHeroUnit(card)
        return el(
          'div',
          {
            class: `board-card ${hero ? 'hero' : ''} ${decoyValid ? 'decoy-target' : ''}`,
            title: `${cardTitle(card, lang)} (${cur})`,
            onClick: (ev) => {
              ev.stopPropagation()
              if (decoyValid && selectedHandUid !== null) {
                sendAction({ type: 'play_card', uid: selectedHandUid, targetUid: inst.uid })
              } else {
                detailCardId = inst.cardId
                render()
              }
            },
          },
          el('img', { src: cardImg(card), loading: 'lazy', alt: cardTitle(card, lang) }),
          el('span', { class: `badge-pow ${powClass}`, text: cur }),
        )
      }),
    ),
  )
}

function renderPileGroup(pState) {
  const backImg = pState.faction ? safeAsset(`boot/deck_back_${pState.faction}.webp`) : ''
  const topGrave = pState.grave.length > 0 ? CARD_BY_ID[pState.grave[pState.grave.length - 1].cardId] : null
  return el(
    'div',
    { class: 'pile-group' },
    el(
      'div',
      { class: 'pile-box' },
      el('div', { class: 'pile-thumb' }, backImg ? el('img', { src: backImg, alt: 'deck' }) : null, el('span', { class: 'pile-num', text: pState.deckCount })),
      el('span', { text: t(lang, 'deck') }),
    ),
    el(
      'div',
      {
        class: 'pile-box clickable',
        onClick: () => {
          graveModalSeat = pState.seat
          render()
        },
      },
      el(
        'div',
        { class: 'pile-thumb' },
        topGrave ? el('img', { src: cardImg(topGrave), alt: 'grave' }) : el('span', { text: '0' }),
        el('span', { class: 'pile-num', text: pState.grave.length }),
      ),
      el('span', { text: t(lang, 'grave') }),
    ),
  )
}

function renderPlayingBoard(view) {
  const d = view.data
  const mySeat = view.me.seat
  const bottomSeat = mySeat !== null ? mySeat : d.seats[0]
  const topSeat = d.seats[0] === bottomSeat ? d.seats[1] : d.seats[0]
  const bottomP = d.players[String(bottomSeat)]
  const topP = d.players[String(topSeat)]

  const selectedInst = mySeat === bottomSeat ? bottomP.hand.find((u) => u.uid === selectedHandUid) || null : null
  const selectedCard = selectedInst ? CARD_BY_ID[selectedInst.cardId] : null
  const canPlayNow =
    mySeat !== null &&
    view.canAct &&
    view.status === 'active' &&
    d.phase === 'playing' &&
    !d.pending &&
    d.turn === mySeat &&
    !bottomP.passed

  const needsRowPick =
    selectedCard &&
    (selectedCard.row === 'agile' ||
      (selectedCard.row === 'special' && (selectedCard.abilities.includes('horn') || selectedCard.abilities.includes('mardroeme'))))
  const needsDecoyTarget = selectedCard && selectedCard.abilities.includes('decoy')

  const boardMain = el(
    'main',
    { class: 'board-layout' },
    // Left column
    el(
      'aside',
      { class: 'side-left' },
      renderPlayerPanel(view, topP, bottomP, false),
      el(
        'div',
        { class: 'weather-box' },
        el('div', { style: 'font-size:11px;color:var(--gold-bright);font-weight:700', text: t(lang, 'weather') }),
        el(
          'div',
          { class: 'weather-cards' },
          d.weather.length > 0
            ? d.weather.map((w) =>
                el('img', {
                  class: 'weather-mini',
                  src: cardImg(CARD_BY_ID[w.cardId]),
                  title: cardTitle(CARD_BY_ID[w.cardId], lang),
                  onClick: () => {
                    detailCardId = w.cardId
                    render()
                  },
                }),
              )
            : el('span', { class: 'weather-empty', text: t(lang, 'clear') }),
        ),
      ),
      renderPlayerPanel(view, bottomP, topP, true),
    ),
    // Center 6 rows
    el(
      'section',
      { class: 'battlefield' },
      renderBoardRow(view, topP, 'siege', false, null),
      renderBoardRow(view, topP, 'ranged', false, null),
      renderBoardRow(view, topP, 'close', false, null),
      el('div', { class: 'divider' }),
      renderBoardRow(view, bottomP, 'close', true, selectedCard),
      renderBoardRow(view, bottomP, 'ranged', true, selectedCard),
      renderBoardRow(view, bottomP, 'siege', true, selectedCard),
    ),
    // Right piles
    el('aside', { class: 'side-right' }, renderPileGroup(topP), renderPileGroup(bottomP)),
  )

  if (mySeat === null) return [boardMain]

  let hintText = ''
  if (selectedCard) {
    if (needsDecoyTarget) hintText = t(lang, 'chooseDecoyTarget')
    else if (needsRowPick) hintText = t(lang, 'chooseRow')
    else hintText = abilitySummary(selectedCard)
  }

  const handDock = el(
    'section',
    { class: 'hand-dock' },
    el(
      'div',
      { class: 'action-bar' },
      selectedCard
        ? el(
            'div',
            { class: 'sel-info' },
            el('strong', { text: `${cardTitle(selectedCard, lang)}${isUnitCard(selectedCard) ? ` (${selectedCard.strength})` : ''}` }),
            el('span', { class: 'sel-desc', text: hintText }),
          )
        : el('div', { class: 'sel-desc', text: `${t(lang, 'hand')} (${bottomP.hand.length})` }),
      selectedCard
        ? el(
            'div',
            { style: 'display:flex;gap:6px;flex-wrap:wrap' },
            !needsRowPick && !needsDecoyTarget && canPlayNow
              ? el('button', {
                  class: 'primary',
                  disabled: busy,
                  text: lang === 'zh' ? '打出此牌' : 'Play Card',
                  onClick: () => sendAction({ type: 'play_card', uid: selectedInst.uid }),
                })
              : null,
            el('button', {
              text: lang === 'zh' ? '大图详情' : 'Inspect',
              onClick: () => {
                detailCardId = selectedCard.id
                render()
              },
            }),
            el('button', {
              text: t(lang, 'cancel'),
              onClick: () => {
                selectedHandUid = null
                render()
              },
            }),
          )
        : null,
    ),
    el(
      'div',
      { class: 'hand-strip' },
      bottomP.hand.map((inst) => {
        const card = CARD_BY_ID[inst.cardId]
        const selected = inst.uid === selectedHandUid
        return el(
          'div',
          {
            class: `hand-card ${selected ? 'selected' : ''} ${isHeroCard(card) ? 'hero' : ''}`,
            onClick: () => {
              audio.playSfx('ui_card')
              if (selected && canPlayNow && !needsRowPick && !needsDecoyTarget) {
                sendAction({ type: 'play_card', uid: inst.uid })
              } else {
                selectedHandUid = selected ? null : inst.uid
                render()
              }
            },
          },
          el('img', { src: cardImg(card), loading: 'lazy', alt: cardTitle(card, lang) }),
          isUnitCard(card) ? el('span', { class: `badge-pow ${isHeroCard(card) ? 'hero' : ''}`, text: card.strength }) : null,
          el('div', { class: 'hand-card-label', text: cardTitle(card, lang) }),
        )
      }),
    ),
  )

  return [boardMain, handDock]
}

function renderFinished(view) {
  const d = view.data
  const [s1, s2] = d.seats
  const p1 = d.players[String(s1)]
  const p2 = d.players[String(s2)]
  const m1 = playerMeta(view, s1)
  const m2 = playerMeta(view, s2)
  const mySeat = view.me.seat

  let banner = 'play/icons/end_draw.webp'
  let headline = t(lang, 'draw')
  if (mySeat !== null) {
    const me = d.players[String(mySeat)]
    const opp = d.players[String(s1 === mySeat ? s2 : s1)]
    if (me.gems > opp.gems) {
      banner = 'play/icons/end_win.webp'
      headline = t(lang, 'victory')
    } else if (me.gems < opp.gems) {
      banner = 'play/icons/end_lose.webp'
      headline = t(lang, 'defeat')
    }
  } else if (p1.gems !== p2.gems) {
    headline = `${p1.gems > p2.gems ? m1.name : m2.name} · ${t(lang, 'victory')}`
    banner = 'play/icons/end_win.webp'
  }

  return el(
    'main',
    { class: 'center-stage' },
    el(
      'div',
      { class: 'panel-box', style: 'max-width:600px;margin:0 auto;text-align:center' },
      safeAsset(banner) ? el('img', { class: 'finish-banner', src: safeAsset(banner), alt: headline }) : null,
      el('h2', { style: 'color:var(--gold-bright);margin:8px 0', text: headline }),
      el(
        'table',
        { class: 'score-table' },
        el(
          'thead',
          {},
          el('tr', {}, el('th', { text: '' }), el('th', { text: m1.name }), el('th', { text: m2.name })),
        ),
        el(
          'tbody',
          {},
          d.roundHistory.map((h) =>
            el(
              'tr',
              {},
              el('td', { text: t(lang, 'roundScore', { n: h.round }) }),
              el('td', { style: h.winner === s1 ? 'color:var(--gold-bright);font-weight:800' : '', text: h.scores[String(s1)] }),
              el('td', { style: h.winner === s2 ? 'color:var(--gold-bright);font-weight:800' : '', text: h.scores[String(s2)] }),
            ),
          ),
        ),
      ),
      el(
        'div',
        { style: 'margin-top:14px' },
        el('button', {
          class: 'primary',
          text: t(lang, 'backRoom'),
          onClick: () => {
            audio.stopAll()
            sdk?.back().catch(() => {})
          },
        }),
      ),
    ),
  )
}

function renderPendingModal(view) {
  const pend = view.data.pending
  if (!pend || view.me.seat !== pend.seat || view.data.phase !== 'playing') return null

  if (pend.kind === 'agile_row') {
    const card = CARD_BY_ID[pend.card.cardId]
    return el(
      'div',
      { class: 'modal-backdrop' },
      el(
        'div',
        { class: 'modal-box', style: 'max-width:440px;text-align:center' },
        el('div', { class: 'modal-title', text: t(lang, 'chooseAgileRow') }),
        el('p', { text: cardTitle(card, lang) }),
        el(
          'div',
          { style: 'display:flex;gap:10px;justify-content:center' },
          el('button', {
            class: 'primary',
            disabled: !view.canAct || busy,
            text: t(lang, 'close'),
            onClick: () => sendAction({ type: 'resolve_choice', row: 'close' }),
          }),
          el('button', {
            class: 'primary',
            disabled: !view.canAct || busy,
            text: t(lang, 'ranged'),
            onClick: () => sendAction({ type: 'resolve_choice', row: 'ranged' }),
          }),
        ),
      ),
    )
  }

  const titleKey = {
    medic: 'chooseMedicTarget',
    enemy_grave_hand: 'chooseEnemyGraveTarget',
    own_grave_hand: 'chooseOwnGraveHand',
    discard_for_deck: 'chooseDiscard',
    pick_from_deck: 'chooseDeckCard',
    pick_weather_from_deck: 'chooseWeatherCard',
  }[pend.kind]

  return el(
    'div',
    { class: 'modal-backdrop' },
    el(
      'div',
      { class: 'modal-box' },
      el('div', { class: 'modal-title', text: t(lang, titleKey, { n: pend.remaining ?? 1 }) }),
      el(
        'div',
        { class: 'card-grid' },
        pend.options.map((inst) => {
          const card = CARD_BY_ID[inst.cardId]
          return el(
            'div',
            {
              class: `mini-card ${isHeroCard(card) ? 'hero' : ''}`,
              onClick: () => {
                if (!view.canAct || busy) return
                sendAction({ type: 'resolve_choice', uid: inst.uid })
              },
            },
            el('img', { class: 'art', src: cardImg(card), alt: cardTitle(card, lang) }),
            isUnitCard(card) ? el('span', { class: `badge-pow ${isHeroCard(card) ? 'hero' : ''}`, text: card.strength }) : null,
            el(
              'div',
              { class: 'mini-card-meta' },
              el('div', { class: 'mini-card-name', text: cardTitle(card, lang) }),
              el('div', { class: 'mini-card-sub', text: `${t(lang, card.row)} ${abilitySummary(card)}` }),
            ),
          )
        }),
      ),
    ),
  )
}

function renderAuxModals(view) {
  const modals = []

  if (detailCardId !== null) {
    const card = CARD_BY_ID[detailCardId]
    if (card) {
      modals.push(
        el(
          'div',
          {
            class: 'modal-backdrop',
            onClick: (ev) => {
              if (ev.target === ev.currentTarget) {
                detailCardId = null
                render()
              }
            },
          },
          el(
            'div',
            { class: 'modal-box' },
            el(
              'div',
              { class: 'modal-head' },
              el('div', { class: 'modal-title', text: cardTitle(card, lang) }),
              el('button', {
                text: t(lang, 'closeModal'),
                onClick: () => {
                  detailCardId = null
                  render()
                },
              }),
            ),
            el(
              'div',
              { class: 'detail-body' },
              el('img', { class: 'detail-img', src: cardImg(card, true), alt: cardTitle(card, lang) }),
              el(
                'div',
                { class: 'detail-meta' },
                el('div', { text: `${lang === 'zh' ? '英文名' : 'Chinese'}: ${lang === 'zh' ? card.name : cardTitle(card, 'zh')}` }),
                el('div', { text: `${t(lang, card.row)}${isUnitCard(card) ? ` · ${t(lang, 'totalPower')}: ${card.strength}` : ''}` }),
                card.abilities
                  .filter((a) => a !== 'vildkarrl')
                  .map((a) => {
                    const [aname, adesc] = abilityMeta(a, lang)
                    return el('div', { style: 'padding:6px 8px;background:rgba(255,255,255,0.04);border-radius:6px' }, el('strong', { text: aname }), el('div', { style: 'color:var(--muted);margin-top:2px', text: adesc }))
                  }),
              ),
            ),
          ),
        ),
      )
    }
  }

  if (graveModalSeat !== null && view?.data?.players?.[String(graveModalSeat)]) {
    const pl = view.data.players[String(graveModalSeat)]
    const meta = playerMeta(view, graveModalSeat)
    modals.push(
      el(
        'div',
        {
          class: 'modal-backdrop',
          onClick: (ev) => {
            if (ev.target === ev.currentTarget) {
              graveModalSeat = null
              render()
            }
          },
        },
        el(
          'div',
          { class: 'modal-box' },
          el(
            'div',
            { class: 'modal-head' },
            el('div', { class: 'modal-title', text: `${meta.name} · ${t(lang, 'grave')} (${pl.grave.length})` }),
            el('button', {
              text: t(lang, 'closeModal'),
              onClick: () => {
                graveModalSeat = null
                render()
              },
            }),
          ),
          pl.grave.length === 0
            ? el('p', { text: t(lang, 'emptyGrave') })
            : el(
                'div',
                { class: 'card-grid' },
                pl.grave.map((inst) => {
                  const card = CARD_BY_ID[inst.cardId]
                  return el(
                    'div',
                    {
                      class: `mini-card ${isHeroCard(card) ? 'hero' : ''}`,
                      onClick: () => {
                        graveModalSeat = null
                        detailCardId = card.id
                        render()
                      },
                    },
                    el('img', { class: 'art', src: cardImg(card), loading: 'lazy', alt: cardTitle(card, lang) }),
                    isUnitCard(card) ? el('span', { class: `badge-pow ${isHeroCard(card) ? 'hero' : ''}`, text: card.strength }) : null,
                    el('div', { class: 'mini-card-meta' }, el('div', { class: 'mini-card-name', text: cardTitle(card, lang) })),
                  )
                }),
              ),
        ),
      ),
    )
  }

  if (revealedModalOpen && view?.me?.seat !== null) {
    const rev = view.data.players[String(view.me.seat)]?.revealedOppHand || []
    modals.push(
      el(
        'div',
        {
          class: 'modal-backdrop',
          onClick: (ev) => {
            if (ev.target === ev.currentTarget) {
              revealedModalOpen = false
              render()
            }
          },
        },
        el(
          'div',
          { class: 'modal-box' },
          el(
            'div',
            { class: 'modal-head' },
            el('div', { class: 'modal-title', text: t(lang, 'revealedTitle') }),
            el('button', {
              text: t(lang, 'closeModal'),
              onClick: () => {
                revealedModalOpen = false
                render()
              },
            }),
          ),
          el(
            'div',
            { class: 'card-grid' },
            rev.map((cid) => {
              const card = CARD_BY_ID[cid]
              return el(
                'div',
                { class: `mini-card ${isHeroCard(card) ? 'hero' : ''}` },
                el('img', { class: 'art', src: cardImg(card), alt: cardTitle(card, lang) }),
                el('div', { class: 'mini-card-meta' }, el('div', { class: 'mini-card-name', text: cardTitle(card, lang) })),
              )
            }),
          ),
        ),
      ),
    )
  }

  return modals
}

function render() {
  if (!latestView) return
  const view = latestView
  const phase = view.data.phase
  const nodes = [renderTopbar(view)]

  if (phase !== 'playing') {
    nodes.push(renderRosterBar(view))
  }

  if (phase === 'deck_select') nodes.push(renderDeckSelect(view))
  else if (phase === 'coin_flip') nodes.push(renderCoinFlip(view))
  else if (phase === 'mulligan') nodes.push(renderMulligan(view))
  else if (phase === 'playing') nodes.push(...renderPlayingBoard(view))
  else if (phase === 'finished') nodes.push(renderFinished(view))

  const pendModal = renderPendingModal(view)
  if (pendModal) nodes.push(pendModal)
  nodes.push(...renderAuxModals(view))

  app.replaceChildren(...nodes)
}

sdk = connect({
  host,
  onView(view) {
    latestView = view
    if (!view.canAct || view.status !== 'active') selectedHandUid = null
    fetchAvatarsOnce(view)
    loadPrefsOnce(view)
    playNewEventsSfx(view)
    render()
  },
  onStatus(isOnline) {
    online = isOnline
    render()
  },
})

log = createGameLogger({ sdk, captureGlobal: true })
audio = createAudioController(log)

addEventListener('beforeunload', () => {
  audio?.stopAll()
  for (const url of avatarUrls.values()) {
    if (url) URL.revokeObjectURL(url)
  }
  sdk?.close()
})
