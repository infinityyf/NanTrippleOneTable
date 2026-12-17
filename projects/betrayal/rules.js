import { activeUnit } from './engine/creatures.js'
import { special } from './engine/quests.js'
import { execute, offer } from './engine/reroll.js'
import { z } from 'zod'
import { bot } from './engine/bot.js'
import { ensure } from './runtime.js'
import { K, R, C, name } from './catalog/public.js'
import { chapters } from './catalog/chapters.js'
import { initial, room } from './engine/map.js'
import { all, log, ask, shuffle, invisible, traits } from './engine/core.js'
import { decide } from './engine/cards.js'
import { promptHaunt, handbook, monsterActions, contact } from './engine/haunts.js'
import { tableDecision, vote } from './engine/table.js'
import { chapterGuide, objectiveText } from './engine/guide.js'
import { begin, drain, normal, placement, startHaunt, next } from './engine/turn.js'

const setup = ({ seats, bots = [] }) => {
  const people = Object.fromEntries(
    seats.map((seat) => [
      seat,
      {
        seat,
        hero: null,
        at: 'entrance_hall',
        track: {},
        bag: [],
        status: [],
        dead: false,
        entry: -1,
        bonus: [],
        bad: false,
        clues: [],
        met: [],
        keys: 0,
        herbs: 0,
      },
    ]),
  )
  const decks = { room: shuffle(Object.keys(R).filter((id) => R[id].in_exploration_deck)) }
  for (const key of ['event', 'item', 'omen'])
    decks[key] = shuffle(Object.keys(K).filter((id) => K[id].type === key))
  return {
    order: seats,
    bots,
    people,
    decks,
    board: initial(),
    phase: 'draft',
    turn: null,
    round: 1,
    serial: 0,
    history: [],
    queue: [],
    tunnels: [],
    switches: [],
    omens: 0,
    steps: 0,
    used: [],
    h: null,
    chat: [],
  }
}
function draft(s, p, id) {
  p.hero = id
  p.track = Object.fromEntries(traits.map((k) => [k, C[id].traits[k].start_index]))
  log(s, p.seat + ' 号选择了' + name(id))
  if (all(s).every((q) => q.hero)) {
    const now = new Date(Date.now() + 8 * 3600000),
      today = (now.getUTCMonth() + 1) * 100 + now.getUTCDate()
    const birthday = (q) => {
      const [m, d] = C[q.hero].birthday.match(/\d+/g).map(Number)
      return (m * 100 + d - today + 1300) % 1300
    }
    const first = all(s).sort((a, b) => birthday(a) - birthday(b))[0]
    s.first = first.seat
    begin(s, first)
  }
}
export function legal(s, seat) {
  const p = s.people[seat],
    actions = []
  if (!p || s.result) return actions
  const add = (label, run, group = '行动', meta = {}) =>
    actions.push({ id: actions.length, label, group, ...meta, run })
  if (s.phase === 'draft') {
    if (!p.hero)
      for (const c of Object.values(C))
        if (!all(s).some((q) => C[q.hero]?.color === c.color))
          add(c.name_zh, () => draft(s, p, c.id), '选角', {
            hero: c.id,
            rank: c.traits.speed.start_value + c.traits.knowledge.start_value,
          })
    return actions
  }
  const h = s.h
  if (s.phase === 'brief' && s.queue[0]?.type !== 'reroll') {
    if (!h.setup.includes(seat))
      add(
        '已读，进入作祟',
        () => {
          h.setup.push(seat)
          if (h.setup.length === s.order.length) startHaunt(s)
        },
        '确认',
      )
    return actions
  }
  if (s.proposal) {
    if (s.proposal.by === seat)
      add(
        '撤回结算',
        () => {
          s.proposal = null
        },
        '结局',
      )
    else vote(s, p, add)
    return actions
  }
  const b = s.queue[0]
  if (b) {
    if (b.seat !== seat) return actions
    if (b.type === 'reroll') offer(s, b, add, (tx) => dispatch(s, tx.seat, tx.id, tx))
    else if (b.type === 'place') placement(s, p, b, add)
    else {
      decide(s, p, b, add)
      promptHaunt(s, p, b, add)
      tableDecision(s, p, b, add)
    }
    if (!actions.length) add('无合法目标，继续', () => s.queue.shift(), '选择')
  } else if (seat === s.turn) {
    if (s.phase === 'monster')
      monsterActions(s, p, add, () => {
        s.phase = 'haunt'
        next(s)
      })
    else normal(s, p, add)
  }
  return actions
}
function reduce(s, { seat, action }) {
  const p = s.people[seat]
  ensure(p && !s.result, 'INVALID', '当前席位没有操作权')
  if (action.type === 'chat') {
    ensure(!s.bots.includes(seat), 'INVALID', '仅真人可以发言')
    s.chat.push({ seat, text: action.text })
    s.chat = s.chat.slice(-24)
    return {}
  }
  ensure(action.rev === s.serial, 'STALE', '局面已更新，请重新选择')
  const opt = legal(s, seat)[action.id]
  ensure(opt, 'INVALID', '请按当前步骤操作')
  s.serial++
  dispatch(s, seat, action.id, undefined, opt)
  return s.result ? { scores: s.order.map((i) => Number(s.result.seats.includes(i))) } : {}
}
function dispatch(s, seat, id, tx, opt = legal(s, seat)[id]) {
  ensure(opt, 'INVALID', '请按当前步骤操作')
  if (s.queue[0]?.type === 'reroll') return opt.run()
  execute(
    s,
    seat,
    id,
    () => {
      opt.run()
      if (s.phase === 'haunt' && !s.queue.length && !s.proposal && s.people[s.turn] && !s.people[s.turn].dead)
        contact(s, s.people[s.turn])
      drain(s)
    },
    tx,
  )
}
function project(s, seat) {
  const p = s.people[seat],
    h = s.h,
    b = s.queue[0]
  const actions = legal(s, seat).map(({ run, rank, ...show }) =>
    s.bots.includes(seat) ? { ...show, rank: rank ?? 0 } : show,
  )
  const players = all(s).map((q) => {
    const { hero, seat, bag, track, dead, status, trap, at, herbs, keys, shown, clues } = q
    return {
      hero,
      seat,
      bag,
      track,
      dead,
      at: q.out ? null : invisible(s, q) && q !== p && !s.result ? null : at,
      status: [
        ...status,
        ...(q.grab ? ['被抓住'] : []),
        ...(q.corpse ? ['遗体'] : []),
        ...(q.outside ? ['屋外'] : []),
        ...(q.slime ? ['黏液人'] : []),
        ...(q.plane ? ['已登机'] : []),
        ...(q.boat ? ['划艇'] : []),
        ...(q.spray ? ['除草喷剂'] : []),
        ...(q.material ? ['原料 ×' + q.material] : []),
        ...(q.age ? [q.age + ' 岁'] : []),
        ...(q.paint ? ['颜料'] : []),
        ...(q.wax ? ['蜡烛 ×' + q.wax] : []),
        ...(q.silver ? ['银弹'] : []),
        ...(q.wolf ? ['狼人'] : q.cursed ? ['被咬伤'] : []),
        ...(q.frog ? ['青蛙'] : []),
        ...(q.carried ? ['由 ' + q.carried + ' 号携带'] : []),
        ...(q.root ? ['曼德拉草根'] : []),
        ...(q.controlled ? ['受控'] : []),
        ...(q.saved ? ['免疫控制'] : []),
        ...(q.shield ? ['盾牌'] : []),
        ...(q.mail ? ['古董盔甲'] : []),
        ...(q.torch ? ['火把'] : []),
        ...(h?.bones === q.seat ? ['骸骨'] : []),
        ...(h?.n === 4 && h.revealer === q.seat
          ? [...(!h.freed ? ['蛛网'] : []), ...(!h.eggs ? ['蜘蛛卵'] : [])]
          : []),
        ...(q.out ? ['已离场'] : []),
        ...(q.chute ? ['降落伞'] : []),
        ...(q.seals ? ['圣印 ×' + q.seals] : []),
        ...(q.bomb ? ['定时炸弹'] : []),
        ...(q.timer ? [q.collar && !q.dead ? '项圈 ' + q.timer + ' 号' : '已解除项圈'] : []),
        ...(trap ? [trap.name] : []),
        ...(q.vaccine ? ['已接种'] : []),
        ...(q.alien ? ['外星人'] : []),
      ],
      herbs,
      keys,
      clues,
      timer: q.collar && !dead ? q.timer : null,
      badge: h && (s.result || !h.hidden || q.shown) ? (q.bad ? '叛徒' : '英雄') : '',
      read: h?.setup.includes(seat) ?? false,
    }
  })
  const chapter = h && chapters[h.n]
  const scenario = h
    ? {
        number: h.n,
        title: chapter.title_zh,
        manual: h.manual,
        round: h.round,
        progress: h.progress,
        units: h.units,
        active: s.phase === 'monster' ? (activeUnit(h) ?? null) : null,
        origin: h.origin,
        ...(p && s.bots.includes(p.seat) ? { passages: s.tunnels } : {}),
        ...(p && !p.bad && h.n === 39 && h.heir ? { heir: h.heir } : {}),
        used: h.used,
        mummy: h.mummy || null,
        counters: {
          ...h.counters,
          ...(h.pauseSink ? { 坍塌暂停至回合结束的席位: h.pauseSink } : {}),
          ...(h.offering ? { 祭品: h.offering } : {}),
          ...(h.noise ? { 干扰: h.noise } : {}),
          ...(h.ruined ? { 已毁颜料: h.ruined } : {}),
        },
        ...(h.n === 18 ? { furnaceLit: !!(h.fuse || h.burning) } : {}),
        weapon: h.weapon,
        ...(h.groom ? { groom: h.groom } : {}),
        herbs: h.herbs || 0,
        serum: h.serum || null,
        role: p ? (p.bad ? '叛徒' : '英雄') : '观众',
        tokens: p?.tokens || [],
        rules: handbook(s, p),
        special: special(s, p),
      }
    : null
  if (scenario) {
    scenario.goal = objectiveText(scenario)
    scenario.guide = chapterGuide(scenario, players.find((q) => q.seat === seat), players)
  }
  return {
    phase: s.phase,
    turn: s.turn,
    round: s.round,
    rev: s.serial,
    steps: s.steps,
    omens: s.omens,
    pendingOmen: !!s.pendingOmen,
    counts: Object.fromEntries(Object.entries(s.decks).map(([k, v]) => [k, v.length])),
    players,
    actions,
    scenario,
    board: s.board.map(({ clue, ...r }) => r),
    history: s.history,
    chat: s.chat,
    ask: b?.seat ?? null,
    prompt: b?.seat === seat ? b.title : '',
    hint: p?.hint || '',
    dice: s.dice ?? null,
    last: s.last ?? null,
    result: s.result ?? null,
    proposal: s.proposal ?? null,
  }
}
function voice(s, seats) {
  return {
    channel: s.phase === 'brief' && !s.h.hidden && s.h.traitor ? 'brief' : 'hall',
    rows: seats.map((a) =>
      seats.map((b) =>
        a === b || (s.phase === 'brief' && !s.h.hidden && s.h.traitor && s.people[a].bad !== s.people[b].bad)
          ? 0
          : 100,
      ),
    ),
  }
}
const natural = z.int().min(0),
  seatId = z.int().min(1),
  list = z.array(z.string()),
  data = z.record(z.string(), z.unknown())
const view = z.strictObject({
  phase: z.enum(['draft', 'explore', 'brief', 'haunt', 'monster', 'end']),
  turn: seatId.nullable(),
  round: natural,
  rev: natural,
  steps: natural,
  omens: natural,
  pendingOmen: z.boolean(),
  counts: z.record(z.string(), natural),
  players: z.array(data).min(3).max(6),
  actions: z.array(z.looseObject({ id: natural, label: z.string(), group: z.string() })),
  scenario: data.nullable(),
  board: z.array(data).max(47),
  history: list,
  chat: z.array(data),
  ask: seatId.nullable(),
  prompt: z.string(),
  hint: z.string(),
  dice: data.nullable(),
  last: data.nullable(),
  result: data.nullable(),
  proposal: data.nullable(),
})
const action = z.union([
  z.strictObject({ type: z.literal('choose'), rev: natural, id: natural }),
  z.strictObject({ type: z.literal('chat'), text: z.string().trim().min(1).max(120) }),
])
export default { min: 3, max: 6, setup, reduce, project, action, view, bot, voice }
