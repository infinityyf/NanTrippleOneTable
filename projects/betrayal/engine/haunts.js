import {
  setupEncounter,
  beginEncounter,
  firstEncounter,
  lateEncounter,
  encounterOutcome,
  encounterActions,
  encounterDecision,
} from './encounters.js'
import {
  extraSetup,
  beginExtra,
  firstExtra,
  lateExtra,
  resolveExtra,
  chooseExtra,
  ritualActions,
} from './rituals.js'
import { placeCreatures, updateTiles, hauntClock, startGroup, groupActions, distracted } from './creatures.js'
import { morningMission, missionDecision, missionResults, missionActions, chooseRats } from './missions.js'
import {
  setupQuest,
  beginQuest,
  lateQuest,
  questActions,
  questOutcome,
  questTiles,
  questDecision,
} from './quests.js'
import { clue, clueBonus } from './treasure.js'
import { setupCollars, countdown, collarActions, collarDecision, putKey } from './collars.js'
import table from '../catalog/haunt_chart.json' with { type: 'json' }
import { chapters } from '../catalog/chapters.js'
import { C, R, K, stats, name, value, labels, doors } from '../catalog/public.js'
import {
  all,
  living,
  separated,
  has,
  here,
  used,
  roll,
  check,
  shuffle,
  choice,
  convert,
  traits,
  restore,
  die,
  adjust,
  log,
  finish,
  victory,
  ask,
  gain,
  lose,
  hit,
  hurt,
  mark,
} from './core.js'
import { room, links, distances, bring, nextTo, opposite } from './map.js'
export const chart = Object.fromEntries(table.rows.map((x) => [x.room_id, x.haunts_by_omen]))
export const focus = [1, 9, 22, 34, 41, 43, 50]
export function selectTraitor(s, seat, r) {
  const i = s.order.indexOf(seat)
  const players = [...s.order.slice(i), ...s.order.slice(0, i)].map((j) => s.people[j])
  switch (r.kind) {
    case 'revealer':
      return seat
    case 'left_of_revealer':
      return players[1].seat
    case 'character_or_fallback':
      return players.find((x) => x.hero === r.character_id)?.seat ?? selectTraitor(s, seat, r.fallback)
    case 'trait_extreme':
    case 'age_extreme': {
      const score = (p) => (r.trait ? value(p, r.trait) : C[p.hero].age)
      return players
        .slice(r.exclude_revealer ? 1 : 0)
        .sort((x, y) => (score(x) - score(y)) * (r.direction === 'min' ? 1 : -1))[0].seat
    }
    default:
      return null
  }
}
export const at = (s, id, card) =>
  room(s, id)?.drops.includes(card) || living(s).some((q) => q.at === id && has(q, card))
export function reveal(s, n, seat) {
  const doc = chapters[n],
    r = doc.traitor_selector
  const traitor = selectTraitor(s, seat, r)
  const hidden = r.kind === 'hidden_token_deal'
  const anchor = traitor ?? seat
  const h = (s.h = {
    n,
    traitor,
    hidden,
    revealer: seat,
    anchor,
    round: 0,
    progress: 0,
    sequence: 0,
    converted: [],
    setup: [],
    units: [],
    used: [],
    counters: {},
    notes: [],
    manual: !focus.includes(n),
    traitorSeen: false,
  })
  s.phase = 'brief'
  s.steps = 0
  s.pendingOmen = null
  s.queue = []
  if (traitor) {
    const p = s.people[traitor]
    convert(s, p)
    p.bad = true
  }
  if (hidden) {
    const pool = shuffle(Array.from({ length: r.pool_size_multiplier * s.order.length }, (_, i) => i + 1))
    for (const p of all(s)) {
      p.tokens = pool.splice(0, r.tokens_per_player)
      if (p.tokens.includes(1)) convert(s, p)
    }
  }
  log(s, '作祟 #' + n + ' · ' + doc.title_zh)
  if (n === 1) {
    const p = s.people[seat]
    h.tomb = p.at
    mark(room(s, p.at), '石棺')
    lose(s, p, 'girl')
    h.mummy = { at: p.at, bag: [], stun: false, sanity: 5, label: '木乃伊' }
  }
  if (n === 9) {
    bring(s, 'stairs_from_basement', 'basement')
    bring(s, 'pentagram_chamber', 'basement', s.people[seat].at)
    bring(s, 'ballroom', 'ground')
    shuffle(s.decks.room)
  }
  if (
    n === 22 &&
    !s.board.some(
      (t) => t.floor === 'basement' && R[t.id].symbol !== 'none' && !living(s).some((q) => q.at === t.id),
    )
  ) {
    const id = s.decks.room.find((id) => R[id].allowed_floors.includes('basement'))
    if (id) {
      bring(s, id, 'basement')
      shuffle(s.decks.room)
    }
  }
  if (n === 43) {
    bring(s, 'research_laboratory')
    shuffle(s.decks.room)
    h.round = 1
    h.herbs = 0
  }
  if (n === 50) {
    h.clues = shuffle(Array.from({ length: 20 }, (_, i) => i + 1))
    const groups = shuffle(['upper', 'ground', 'basement']).map((floor) =>
      shuffle(s.board.filter((t) => !t.gone && t.floor === floor && R[t.id].symbol !== 'none')),
    )
    // Deal one per available floor each pass, leaving unused tokens for later exploration.
    while (h.clues.length && groups.some((group) => group.length)) {
      for (const group of groups) if (group.length) clue(s, group.pop())
    }
  }
  if (n === 34) {
    setupCollars(s)
    for (const t of s.board) putKey(t)
  }
  if (n === 31) {
    h.counters['降落伞'] = Math.floor(s.order.length / 2)
  }
  if (n === 33) h.extra = true
  setupQuest(s)
  placeCreatures(s)
  extraSetup(s)
  setupEncounter(s)
  questTiles(s)
}
export function beginHaunt(s) {
  const h = s.h
  s.phase = 'haunt'
  beginExtra(s)
  beginEncounter(s)
  if (h.n === 26) chooseRats(s, s.order.length * 2)
  if (h.n === 41) ask(s, s.people[h.traitor], 'hide', '秘密选择藏身处')
  if (h.n === 1) ask(s, s.people[h.revealer], 'girl', '在同层安置女孩')
  if (h.n === 22) ask(s, s.people[h.traitor], 'abyss', '选择深渊起点')
  if (h.n === 39) ask(s, s.people[h.revealer], 'heir', '秘密指定另一位英雄为继承人')
  beginQuest(s)
  if (h.n === 40) ask(s, s.people[h.traitor], 'bury', '暗中埋藏被困者')
}
export function newTurn(s, p) {
  const h = s.h
  if (!h) return
  morningMission(s, p)
  firstExtra(s, p)
  firstEncounter(s, p)
  if (h.n === 9) {
    if (p.bad) {
      if (check(s, p, 'might') < 3) {
        s.steps = 0
        adjust(s, p, 'might', -1)
      }
    } else if (!has(p, 'holy_symbol') && check(s, p, 'sanity') < 4) {
      if (p.at === 'ballroom') convert(s, p)
      else {
        adjust(s, p, 'sanity', -1)
        if (!p.bad) s.dance = true
      }
    }
  }
  if (h.n === 43) {
    s.exchanged = false
    contact(s, p)
  }
  if (h.n === 50 && p.poison) ask(s, p, 'trait', '毒镖 · 扣除一格属性', { by: -1, keys: traits })
}
export function contact(s, p) {
  const h = s.h
  if (h?.n !== 43 || p.vaccine || p.alien || s.exchanged || p.dead) return
  const possible = here(s, p).filter((q) => q !== p && !q.vaccine && !q.alien)
  const fresh = possible.filter((q) => !p.met.includes(q.seat))
  const group = fresh.length ? fresh : possible
  if (group.length) {
    s.exchanged = true
    if (group.length === 1) exchange(s, p, group[0])
    else ask(s, p, 'exchange', '选择交换标记的对象', { ids: group.map((q) => q.seat) })
  }
}
function exchange(s, p, q) {
  const i = choice([0, 1]),
    j = choice([0, 1])
  ;[p.tokens[i], q.tokens[j]] = [q.tokens[j], p.tokens[i]]
  for (const [x, y] of [
    [p, q],
    [q, p],
  ]) {
    if (x.tokens.includes(1)) convert(s, x)
    if (!x.met.includes(y.seat)) x.met.push(y.seat)
  }
  log(s, p.seat + ' 号与 ' + q.seat + ' 号交换了暗标')
}
function inject(s, p) {
  p.vaccine = true
  restore(p)
  if (p.bad) {
    p.shown = true
    die(s, p)
    delete p.transform
    return
  }
  log(s, p.seat + ' 号接种了血清')
}
function serum(s, p) {
  const h = s.h
  if (h.n !== 43 || p.at !== 'research_laboratory' || h.serum) return
  if (p.herbs) {
    h.herbs += p.herbs
    p.herbs = 0
  }
  if (h.herbs > 0 && h.progress > 0 && h.herbs + h.progress >= s.order.length) {
    h.serum = p.seat
    log(s, '血清制成')
  }
}
export function endHauntTurn(s, p) {
  const h = s.h
  lateQuest(s, p)
  lateExtra(s, p)
  lateEncounter(s, p)
  hauntClock(s, p)
  if (h.n === 34) countdown(s, p)
  if (
    h.n === 9 &&
    p.bad &&
    has(p, 'holy_symbol') &&
    ['chasm', 'furnace_room', 'underground_lake'].includes(p.at)
  )
    victory(s, true, '圣徽被毁')
  if (h.n === 22) {
    if (p.bad) h.round++
    if (h.pauseSink) {
      if (p.seat === h.pauseSink || s.people[h.pauseSink].dead) delete h.pauseSink
      return
    }
    if (p.bad || (!p.dead && h.round >= 2)) {
      const count = h.round <= 2 ? 1 : roll(s, Math.min(4, h.round - 1), '深渊扩张')
      if (count) ask(s, p, 'sink', '选择坍塌房间', { count })
    }
  }
  if (h.n === 43) {
    if (!p.dead) serum(s, p)
    if (p.seat === h.revealer) {
      h.round++
      const power = roll(s, h.round, '疾病蔓延')
      for (const q of living(s))
        if (!q.vaccine && !q.alien) hurt(s, q, power - roll(s, value(q, 'might'), '力量防御'))
    }
  }
  if (h.n === 41 && p.bad && s.victim) {
    const q = s.people[s.victim]
    if (!q.dead) {
      const v = check(s, q, 'knowledge')
      q.hint =
        v >= 5
          ? '追踪到' + name(p.at)
          : v >= 3
            ? p.at === q.at
              ? '对方仍在同室'
              : '对方离开了房间'
            : '追踪失败'
    }
  }
}
export function outcome(s) {
  const h = s.h
  if (!h || s.result || s.phase === 'brief') return
  const alive = living(s),
    good = alive.filter((p) => !p.bad),
    bad = alive.filter((p) => p.bad)
  questTiles(s)
  updateTiles(s)
  questOutcome(s, good, bad)
  missionResults(s, good, bad)
  resolveExtra(s, good, bad)
  encounterOutcome(s, good, bad)
  if (h.n === 43) {
    if (alive.length && alive.every((p) => p.vaccine) && h.serum) victory(s, false, '所有生者已接种')
    else if (!good.length)
      finish(s, h.converted.slice(0, -1), h.converted.length === 1
        ? '感染扩散 · 唯一感染者也是末位转化者，无人获胜'
        : '感染扩散 · 最后转化者落败')
    else if (h.serum && s.people[h.serum].dead) {
      const pos = room(s, s.people[h.serum].at)
      mark(pos, '血清')
      h.serum = null
    }
    return
  }
  if (h.n === 1) {
    if (
      h.mummy.at === h.tomb &&
      h.mummy.bag.includes('girl') &&
      h.mummy.bag.some((i) => ['ring', 'holy_symbol'].includes(i))
    )
      victory(s, true, '木乃伊在石棺前成婚')
    if (!good.length) victory(s, true, '所有英雄死亡')
  }
  if ([9, 22, 41].includes(h.n) && !good.length) victory(s, true, '已无幸存的英雄')
  if (h.n === 41 && !bad.length) victory(s, false, '隐形奸徒被击败')
  if (h.n === 34) {
    const heroes = all(s).filter((q) => !q.bad)
    if (good.length < Math.ceil(heroes.length / 2)) victory(s, true, '死亡人数超过半数')
    else if (alive.every((q) => !q.collar || q.shown)) victory(s, false, '项圈已全部解除')
  }
  // The controller has left the board but the monsters still have their own win condition.
  if (h.n === 13 && h.units.some((u) => u.kind === '梦魇')) return
  if (h.n === 47 && h.units.some((u) => u.kind === '蛇头')) return
  if (!alive.length && !s.result) finish(s, [], '古宅吞噬了所有人')
}
function sinkOptions(s) {
  const h = s.h
  const order = h.n === 50 ? ['upper', 'ground'] : ['basement', 'ground', 'upper']
  for (const floor of order) {
    const remaining = s.board.filter((r) => !r.gone && r.floor === floor)
    if (!remaining.length) continue
    if (h.n === 22 && h.source && room(s, h.source) && !room(s, h.source).gone) return [room(s, h.source)]
    if (h.n === 50 && floor === 'ground' && !room(s, 'grand_staircase').gone)
      return [room(s, 'grand_staircase')]
    const adjacent = remaining.filter((t) => [0, 1, 2, 3].some((d) => nextTo(s, t, d)?.gone))
    if (adjacent.length) return adjacent
    const free = remaining.filter((t) => !living(s).some((q) => q.at === t.id))
    return free.length ? free : remaining
  }
  return []
}
function sink(s, b, t) {
  const safe = links(s, t.id)
    .filter((l) => l.d >= 0)
    .map((l) => l.to)
  t.gone = true
  log(s, name(t.id) + ' 被深渊吞没')
  for (const q of living(s))
    if (q.at === t.id) {
      if (s.h.n === 22 && safe.length && check(s, q, 'speed') >= 4)
        ask(s, q, 'go', '跳往安全房间', { ids: safe })
      else die(s, q)
    }
  if (s.h.n === 50 && !s.board.some((r) => !r.gone && r.floor !== 'basement'))
    for (const q of living(s)) die(s, q)
  if (b.count > 1 && sinkOptions(s).length) s.queue.push({ ...b, count: b.count - 1, started: true })
}
function gainClue(s, p, r) {
  const n = r.clue
  delete r.clue
  r.marks = r.marks.filter((v) => v !== '线索')
  log(s, p.seat + ' 号获得 ' + n + ' 号线索')
  if (n < 17) p.clues.push(n)
  if (n === 17) p.poison = true
  if (n === 18) ask(s, p, 'ceiling', '天花板下降 · 选择检定')
  if (n === 19)
    for (const q of living(s))
      if (room(s, q.at).floor === room(s, p.at).floor && check(s, q, 'might') < 3) anyDamage(s, q, 3)
  if (n === 20) ask(s, p, 'box', '是否打开机关盒？', { id: r.id })
}
function anyDamage(s, p, n) {
  for (let i = roll(s, n, '陷阱伤害'); i > 0; i--) ask(s, p, 'trait', '分配陷阱伤害', { keys: traits, by: -1 })
}
function search(s, p, t, risk) {
  s.steps--
  const extra = clueBonus(p, t)
  const v = check(s, p, 'knowledge') + extra + risk
  log(s, '搜寻总计 ' + v + ' 点')
  if (risk && v < 13) return die(s, p)
  if (v >= 16) return finish(s, [p.seat], '找到了隐藏的宝藏')
  if (v >= 13) return ask(s, p, 'sink', '选择坍塌房间', { count: 1 })
  if (v >= 4 && t.clue) gainClue(s, p, t)
  if (!v) hit(s, p, 2)
}
export function promptHaunt(s, p, b, add) {
  const h = s.h
  const option = (label, fn, meta = {}) =>
    add(
      label,
      () => {
        s.queue.shift()
        fn()
      },
      '选择',
      meta,
    )
  const open = s.board.filter((r) => !r.gone)
  missionDecision(s, p, b, add)
  chooseExtra(s, p, b, add)
  encounterDecision(s, p, b, add)
  questDecision(s, p, b, add)
  if (h?.n === 34) collarDecision(s, p, b, add)
  if (b.type === 'exchange') for (const i of b.ids) option(i + ' 号', () => exchange(s, p, s.people[i]))
  if (b.type === 'inject') {
    option('同意接种', () => inject(s, p))
    option('拒绝接种', () => {}, { rank: p.bad ? 10 : -10 })
  }
  if (b.type === 'hide')
    for (const t of open)
      option(name(t.id), () => {
        p.at = t.id
        log(s, '奸徒已隐形')
      })
  if (b.type === 'heir')
    for (const q of living(s))
      if (q !== p && !q.bad)
        option(q.seat + ' 号', () => {
          h.heir = q.seat
        })
  if (b.type === 'bury')
    for (const r of open.filter((t) => t.floor === 'basement'))
      option(name(r.id), () => {
        h.buried = r.id
      })
  if (b.type === 'abyss') {
    const list = open.filter((r) => r.floor === 'basement'),
      free = list.filter(
        (r) => !living(s).some((q) => q.at === r.id) && ['event', 'omen'].includes(R[r.id].symbol),
      )
    for (const t of free.length ? free : list)
      option(name(t.id), () => {
        h.source = t.id
        mark(t, '深渊起点')
      })
  }
  if (b.type === 'girl') {
    const d = distances(s, p.at),
      list = open.filter((r) => r.floor === room(s, p.at).floor && d[r.id] != null)
    const threshold = Math.min(5, Math.max(...list.map((r) => d[r.id])))
    for (const t of list.filter((r) => d[r.id] >= threshold)) option(name(t.id), () => t.drops.push('girl'))
  }
  if (b.type === 'sink') {
    if (h.n === 22 && !p.bad && !p.dead && !b.started && has(p, 'holy_symbol')) {
      const tile = room(s, p.at)
      // links() intentionally omits collapsed tiles. This check needs both original doors.
      if (doors(tile).some((d) => {
        const other = nextTo(s, tile, d)
        return other?.gone && doors(other).includes(opposite(d))
      }))
        option('献祭圣徽 · 暂停坍塌至下回合结束', () => {
          lose(s, p, 'holy_symbol')
          h.pauseSink = p.seat
          log(s, p.seat + ' 号献祭圣徽，坍塌暂停，计时继续')
        }, { rank: 85 })
    }
    for (const t of sinkOptions(s)) option(name(t.id), () => sink(s, b, t), { rank: t.id === p.at ? -10 : 0 })
  }
  if (b.type === 'ceiling')
    for (const k of ['speed', 'might'])
      option(
        stats[k],
        () => {
          if (check(s, p, k) < 4) hit(s, p, 3)
        },
        { rank: value(p, k) },
      )
  if (b.type === 'box') {
    option('尝试解开', () => {
      if (check(s, p, 'knowledge') >= 5) {
        const count = Math.min(2, open.filter((r) => r.clue).length)
        if (count) ask(s, p, 'more', '拿取线索', { count })
      } else anyDamage(s, p, 4)
    })
    option('放回此处', () => {
      const r = room(s, b.id)
      r.clue = 20
      mark(r, '线索')
    })
  }
  if (b.type === 'more')
    for (const r of open.filter((r) => r.clue))
      option(name(r.id), () => {
        gainClue(s, p, r)
        if (b.count > 1 && open.some((t) => t.clue)) s.queue.push({ ...b, count: 1 })
      })
  if (b.type === 'mummyHit') {
    const q = s.people[b.target]
    const damage = Math.max(0, b.n - Number(has(q, 'armor')))
    option('造成 ' + damage + ' 点伤害' + (damage < b.n ? ' · 护甲减免 1 点' : ''), () => {
      const v = Math.min(q.track.speed - 1, damage)
      adjust(s, q, 'speed', -v)
      adjust(s, q, 'might', v - damage)
    })
    for (const id of q.bag)
      if (b.n >= 2 && (K[id].transfer.steal || id === 'girl'))
        option(
          '夺走' + name(id),
          () => {
            lose(s, q, id)
            h.mummy.bag.push(id)
          },
          { rank: ['ring', 'holy_symbol', 'girl'].includes(id) ? 100 : 0 },
        )
  }
}

export function objectives(s, p, add, end) {
  questActions(s, p, add, end)
  const h = s.h,
    t = room(s, p.at),
    n = h.n
  const task = (label, fn, rank = 89) => {
    if (!used(s, 'mission'))
      add(
        label,
        () => {
          s.used.push('mission')
          fn()
        },
        '任务',
        { rank },
      )
  }
  missionActions(s, p, add, task, end)
  ritualActions(s, p, add, task)
  encounterActions(s, p, add, task, end)
  if (n === 1) {
    const m = h.mummy
    if (!p.bad) {
      if (h.progress === 0 && [h.tomb, 'research_laboratory', 'library'].includes(t.id))
        task('研究真名 · 知识 6+', () => {
          if (check(s, p, 'knowledge') >= 6) h.progress++
        })
      if (h.progress === 1 && has(p, 'book'))
        task('研读放逐咒 · 知识 6+', () => {
          if (check(s, p, 'knowledge') >= 6) h.progress++
        })
      if (h.progress === 2 && p.at === m.at && at(s, p.at, 'book') && !s.attack)
        task('念咒放逐木乃伊', () => {
          s.attack = true
          const diff = roll(s, value(p, 'sanity'), '放逐咒') - roll(s, 5, '木乃伊理智')
          if (diff > 0) victory(s, false, '木乃伊已被放逐')
          else hurt(s, p, -diff, true)
        })
      if (p.at === m.at && !s.attack)
        add(
          '击晕木乃伊',
          () => {
            s.attack = true
            const d = roll(s, value(p, 'might'), '力量攻击') - roll(s, 8, '木乃伊防御')
            if (d > 0) m.stun = true
            else hurt(s, p, -d)
          },
          '战斗',
          { rank: 3 },
        )
    } else if (m.at === p.at) {
      for (const id of p.bag)
        if (id === 'girl' || K[id].transfer.trade)
          add(
            '交给木乃伊 · ' + name(id),
            () => {
              lose(s, p, id)
              m.bag.push(id)
            },
            '任务',
            { rank: ['ring', 'holy_symbol', 'girl'].includes(id) ? 96 : -5 },
          )
    }
  }
  if (n === 9 && !p.bad && p.at === 'pentagram_chamber' && at(s, p.at, 'holy_symbol'))
    task('对抗琴声 · 理智 5+', () => {
      if (check(s, p, 'sanity') >= 5 && ++h.progress >= s.order.length) victory(s, false, '放逐黑暗提琴手')
    })
  if ([8, 11, 22, 38].includes(n) && !p.bad) {
    for (const [k, ids] of [
      ['sanity', ['chapel', 'crypt', 'pentagram_chamber', 'holy_symbol', n === 8 ? 'spirit_board' : 'ring']],
      ['knowledge', ['library', 'research_laboratory', 'book', 'crystal_ball']],
    ]) {
      for (const id of ids)
        if ((p.at === id || has(p, id)) && !h.used.includes(id))
          task('驱魔 · ' + name(id) + ' · ' + stats[k] + ' 5+', () => {
            if (check(s, p, k) >= 5) {
              h.used.push(id)
              h.progress++
              if (h.progress >= s.order.length) victory(s, false, '驱魔完成 · ' + chapters[n].title_zh)
            }
          })
    }
  }
  if (n === 41 && !p.bad && !s.moved) {
    for (const [id, k] of [
      ['skull', 'sanity'],
      ['spirit_board', 'knowledge'],
    ])
      if (has(p, id))
        task('追踪奸徒 · ' + name(id), () => {
          const u = room(s, s.people[h.traitor].at)
          p.hint =
            check(s, p, k) >= 4
              ? '线索 · ' + (id === 'skull' ? labels[u.floor] : labels[R[u.id].symbol])
              : '未找到线索'
        })
  }
  if (n === 41 && p.bad && !used(s, 'swipe'))
    for (const q of here(s, p))
      if (!q.bad)
        for (const i of q.bag)
          if (K[i].type === 'item')
            add(
              '隐身窃取 · ' + name(i),
              () => {
                s.used.push('swipe')
                s.steps = 0
                if (check(s, p, 'speed') >= 4) {
                  lose(s, q, i)
                  gain(s, p, i)
                }
              },
              '任务',
            )
  if (n === 43 && !p.alien) {
    if (['gardens', 'conservatory'].includes(t.id))
      task('采集草药 · 知识 3+', () => {
        if (check(s, p, 'knowledge') >= 3) p.herbs++
        s.steps = 0
      })
    if (t.id === 'research_laboratory') {
      task('研制血清 · 知识 5+', () => {
        if (check(s, p, 'knowledge', here(s, p).length - 1 + Number(at(s, p.at, 'book'))) >= 5) h.progress++
        serum(s, p)
      })
      if (p.herbs) add('交付草药', () => serum(s, p), '任务', { rank: 99 })
    }
    if (t.marks.includes('血清'))
      add(
        '拾起血清',
        () => {
          h.serum = p.seat
          t.marks = t.marks.filter((a) => a !== '血清')
        },
        '任务',
        { rank: 96 },
      )
    if (h.serum === p.seat && s.steps > 0)
      for (const q of all(s)) {
        if (q.at !== p.at || separated(p, q) || q.vaccine || (q.dead && !q.transform)) continue
        if (!q.alien)
          add(
            '给 ' + q.seat + ' 号接种',
            () => {
              s.steps--
              if (q === p || q.transform) inject(s, q)
              else ask(s, q, 'inject', '是否接受血清？')
            },
            '任务',
            { rank: q === p && p.bad ? -30 : 92 },
          )
        if (q !== p && !q.dead && !s.attack)
          add(
            '强制接种 · ' + q.seat + ' 号',
            () => {
              s.attack = true
              const diff = roll(s, value(p, 'speed'), '注射攻击') - roll(s, value(q, 'speed'), '速度防御')
              if (diff > 0) inject(s, q)
              else if (diff < 0) hurt(s, p, -diff)
            },
            '战斗',
            { rank: q.alien ? 93 : 1 },
          )
      }
  }
  if (n === 50) {
    if (t.searched && s.steps > 0) {
      add('搜索宝藏 · 知识检定', () => search(s, p, t, 0), '任务', {
        rank: t.clue || clueBonus(p, t) + value(p, 'knowledge') >= 13 ? 83 : 19,
      })
      if (p.clues.includes(15) && (['tower', 'balcony'].includes(t.id) || R[t.id].has_windows))
        add('冒险搜寻 +6 · 不足 13 即死', () => search(s, p, t, 6), '任务')
      if (p.clues.includes(16) && t.id === 'chasm')
        for (const k of ['might', 'sanity'])
          add('冒险搜寻 +' + stats[k] + ' · 不足 13 即死', () => search(s, p, t, value(p, k)), '任务')
    }
    for (const q of here(s, p))
      if (q !== p)
        for (const c of p.clues)
          if (!used(s, 'clue' + c))
            add(
              '将线索 ' + c + ' 交给 ' + q.seat + ' 号',
              () => {
                s.used.push('clue' + c)
                q.clues.push(c)
                p.clues.splice(p.clues.indexOf(c), 1)
              },
              '物品',
            )
  }
  if (n === 34) collarActions(s, p, add)
}
export function monsterActions(s, p, add, end) {
  if (s.h.n !== 1) return groupActions(s, p, add, end)
  const m = s.h.mummy
  const targets = living(s).filter((q) => !q.bad && q.at === m.at)
  if (m.steps > 0 && !m.hit) {
    const tiles = m.any
      ? s.board.filter((x) => !x.gone && x.id !== m.at).map((x) => x.id)
      : links(s, m.at).map((x) => x.to)
    for (const id of tiles)
      add(
        '木乃伊 → ' + name(id),
        () => {
          m.at = id
          m.steps = m.any ? 0 : m.steps - 1
          if (distracted(s, m)) return
          const t = room(s, id)
          if (t.drops.includes('girl')) {
            m.bag.push('girl')
            t.drops.splice(t.drops.indexOf('girl'), 1)
          }
        },
        '移动',
        { to: id, rank: targets.length ? 1 : 35 },
      )
  }
  if (!m.hit)
    for (const q of targets)
      add(
        '木乃伊攻击 ' + q.seat + ' 号',
        () => {
          const diff = roll(s, 8, '木乃伊') - roll(s, value(q, 'might'), '防御')
          m.hit = true
          if (diff > 0) ask(s, p, 'mummyHit', '选择伤害或夺取物品', { target: q.seat, n: diff })
          if (diff < 0) m.stun = true
        },
        '战斗',
        { rank: 97 },
      )
  if (!targets.length || m.hit) add('结束怪物回合', end, '回合', { rank: 10 })
}
export function startMonster(s, p) {
  if ((!p.bad && s.h.n !== 12) || s.result) return false
  if (s.h?.n !== 1) return startGroup(s, p)
  const m = s.h.mummy
  if (m.stun) {
    m.stun = false
    log(s, '木乃伊结束眩晕')
    return false
  }
  if (distracted(s, m)) return false
  m.steps = roll(s, 3, '木乃伊移动')
  m.any = m.steps <= 1
  if (m.any) m.steps = 1
  m.hit = false
  s.phase = 'monster'
  return true
}
export function handbook(s, p) {
  const h = s.h
  if (!h || !p) return []
  const doc = chapters[h.n]
  const side = p.bad && (!h.hidden || h.n === 9) && doc.traitor_paragraphs.length > 1 ? 'traitor' : 'survivor'
  const paragraphs = doc[side + '_paragraphs']
  return h.n === 34 && !p.bad ? paragraphs.filter((_, i) => ![1, 2].includes(i)) : paragraphs
}
