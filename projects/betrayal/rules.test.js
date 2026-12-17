import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import game, { legal } from './rules.js'
import { run } from './runtime.js'
import { C, R, K, doors, tileURL, name } from './catalog/public.js'
import { chapters } from './catalog/chapters.js'
import { chart, reveal, selectTraitor, focus } from './engine/haunts.js'
import { begin, drain } from './engine/turn.js'
import { room, links, opposite, bring } from './engine/map.js'
import { adjust, hurt, roll, convert, lose } from './engine/core.js'
import { chance, nextStep } from './guide.js'
import { endHauntTurn, outcome } from './engine/haunts.js'
import { next } from './engine/turn.js'
import { draw, collapse, enter } from './engine/cards.js'

function apply(s, seat, where) {
  const act = legal(s, seat).find((a) => (typeof where === 'string' ? where === a.label : where(a)))
  assert.ok(act, '未提供操作 ' + where + ' ' + s.phase + ' ' + seat)
  return game.reduce(s, { seat, action: { type: 'choose', id: act.id, rev: s.serial } })
}
function open(seats = [1, 3, 6], bots = []) {
  const s = game.setup({ seats, bots })
  for (const i of seats) apply(s, i, (a) => !!a.hero)
  return s
}
function chapter(n, confirm = true) {
  const s = open()
  reveal(s, n, 1)
  if (confirm) for (const i of s.order) apply(s, i, () => true)
  return s
}
function lock(x) {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) {
    Object.freeze(x)
    Object.values(x).forEach(lock)
  }
  return x
}

test('素材、牌堆与 13 × 13 作祟表完整，所有入口均能解析剧本', () => {
  const s = open()
  assert.deepEqual(
    [
      Object.keys(C).length,
      Object.keys(R).length,
      s.decks.room.length,
      s.decks.event.length,
      s.decks.item.length,
      s.decks.omen.length,
    ],
    [12, 47, 42, 45, 22, 13],
  )
  const triggered = new Set()
  assert.equal(Object.keys(chart).length, 13)
  for (const t of Object.values(R)) {
    const folder = t.is_starting_room ? 'boot' : 'play'
    assert.ok(existsSync('resources/' + folder + '/rooms/' + t.id + '.webp'))
    if (t.symbol !== 'omen') continue
    assert.equal(Object.keys(chart[t.id]).length, 13)
    for (const id of s.decks.omen) {
      const n = chart[t.id][id]
      assert.equal(chapters[n].number, n)
      triggered.add(n)
    }
  }
  assert.equal(triggered.size, 50)
  for (const id in C) assert.ok(existsSync('resources/boot/characters/' + id + '.webp'))
})
test('空席、观众、同色角色互斥、过期动作、伪造参数和非行动席拒绝', () => {
  const seats = [1, 4, 6]
  const req = { op: 'act', seats, hostSeat: 4 }
  const before = run(game, { op: 'setup', seats })
  const act = { type: 'choose', rev: 0, id: 0 }
  const after = run(game, { ...req, seat: 4, state: before.state, action: act })
  assert.equal(before.state.people[4].hero, null)
  assert.equal(after.views[0].actions.length, 0)
  assert.equal(after.views[2].actions.length, 0)
  assert.equal(after.views[1].actions.length, 10)
  assert.ok(after.views[1].actions.every((a) => C[a.hero].color !== C[after.state.people[4].hero].color))
  for (const [seat, action, code] of [
    [4, act, 'STALE'],
    [1, act, 'STALE'],
    [2, { ...act, rev: 1 }, 'INVALID'],
    [4, { ...act, rev: 1 }, 'INVALID'],
    [1, { ...act, rev: 1, dice: 12 }, 'INVALID'],
    [1, { type: 'chat', text: 'x'.repeat(121) }, 'INVALID'],
  ]) {
    assert.equal(run(game, { ...req, state: after.state, seat, action }).error.code, code)
  }
  const s = open(seats)
  assert.equal(
    legal(
      s,
      seats.find((i) => i !== s.turn),
    ).length,
    0,
  )
  const msg = run(game, { ...req, state: s, seat: 4, action: { type: 'chat', text: ' 在这里 ' } })
  assert.equal(msg.views[0].chat.at(-1).text, '在这里')
  assert.equal(msg.state.serial, s.serial)
})
test('探索仅提供相通门，摆放与重连快照一致，六骰总和低于阈值触发', () => {
  const s = open(),
    seat = s.turn,
    p = s.people[seat]
  assert.deepEqual(
    links(s, p.at).map((e) => e.to),
    ['foyer'],
  )
  const target = 'abandoned_room'
  s.decks.room = [target, ...s.decks.room.filter((i) => i !== target)]
  s.decks.omen = ['girl', ...s.decks.omen.filter((i) => i !== 'girl')]
  s.omens = 12
  const a = legal(s, seat).find((x) => x.group === '探索')
  apply(s, seat, (x) => x.id === a.id)
  const choices = legal(s, seat)
  assert.ok(
    choices.length && choices.every((o) => o.tile.id === target && doors(o.tile).includes(opposite(a.d))),
  )
  const restore = JSON.parse(JSON.stringify(s))
  assert.deepEqual(game.project(restore, seat), game.project(s, seat))
  apply(s, seat, (x) => !!x.tile)
  assert.equal(p.at, target)
  assert.equal(s.steps, 0)
  assert.equal(s.omens, 13)
  assert.equal(s.h, null)
  apply(s, seat, (x) => x.group === '回合')
  assert.equal(s.dice.faces.length, 6)
  assert.equal(s.h.n, 1)
  assert.equal(s.phase, 'brief')
  assert.equal(s.h.traitor, seat)
  assert.equal(s.decks.room.includes(target), false)
})
test('现有房间楼层、坠落目的地、受伤分配与死亡边界', () => {
  const s = open(),
    p = s.people[s.turn],
    q = s.people[s.order.find((i) => i !== p.seat)]
  assert.ok(links(s, 'grand_staircase').some((x) => x.to === 'upper_landing'))
  collapse(s, p)
  assert.equal(room(s, p.at).floor, 'basement')
  s.queue = []
  adjust(s, q, 'speed', -12)
  assert.equal(q.track.speed, 1)
  assert.ok(!q.dead)
  reveal(s, 41, p.seat)
  for (const i of s.order) apply(s, i, () => true)
  apply(s, p.seat, () => true)
  hurt(s, q, 2)
  assert.equal(legal(s, p.seat).length, 0)
  assert.equal(legal(s, q.seat).length, 3)
  apply(s, q.seat, (x) => x.label.startsWith('速度 −2'))
  assert.ok(q.dead)
})
test('所有 45 张事件在独立局面可抽取并处理首轮响应', () => {
  const cards = Object.values(K).filter((c) => c.type === 'event')
  for (const card of cards) {
    const s = open(),
      p = s.people[s.turn]
    draw(s, p, 'event', card.id)
    assert.ok(!s.decks.event.includes(card.id))
    drain(s)
    for (let k = 0; k < 100 && s.queue.length; k++) {
      const i = s.queue[0].seat
      const a = game.bot(game.project(s, i), i)
      assert.ok(a, card.id)
      game.reduce(s, { seat: i, action: a })
    }
    assert.equal(s.queue.length, 0, card.id)
  }
})
test('骰面、加成、属性与角色优先的叛徒选择', () => {
  const s = open(),
    winner = s.people[3]
  for (let i = 0; i < 20; i++) {
    const total = roll(s, 6, '测试', 2)
    assert.equal(
      total,
      s.dice.faces.reduce((a, b) => a + b, 2),
    )
    assert.ok(s.dice.faces.every((n) => [0, 1, 2].includes(n)))
  }
  assert.equal(selectTraitor(s, 6, { kind: 'left_of_revealer' }), 1)
  assert.equal(selectTraitor(s, 1, { kind: 'character_or_fallback', character_id: winner.hero }), 3)
  assert.equal(
    selectTraitor(s, 3, {
      kind: 'character_or_fallback',
      character_id: 'absent',
      fallback: { kind: 'revealer' },
    }),
    3,
  )
  const selector = { kind: 'trait_extreme', direction: 'max', trait: 'might', exclude_revealer: true }
  assert.notEqual(selectTraitor(s, 1, selector), 1)
})
test('3–6 人 × 50 章阵营手册隔离、只读投影、确认屏障与机器人合法响应', () => {
  for (let n = 1; n <= 50; n++)
    for (let size = 3; size <= 6; size++) {
      const seats = Array.from({ length: size }, (_, i) => i + 1)
      const s = open(seats, seats.slice(1))
      reveal(s, n, 1)
      const frozen = lock(structuredClone(s)),
        obs = game.project(frozen, null)
      assert.deepEqual(obs.scenario.rules, [])
      assert.deepEqual(obs.scenario.tokens, [])
      assert.ok(!JSON.stringify(obs).includes('traitor_selector'))
      assert.equal(obs.actions.length, 0)
      assert.equal(obs.scenario.manual, !focus.includes(n))
      for (const i of seats) {
        const view = game.view.parse(game.project(frozen, i))
        assert.ok(view.scenario.rules.length)
        assert.ok(!('decks' in view))
        const action = run(game, { op: 'bot', seat: i, view }).action
        assert.equal(action.id, 0)
        assert.equal(s.phase, 'brief')
        apply(s, i, (a) => a.group === '确认')
      }
      assert.notEqual(s.phase, 'brief')
      if (!s.result) assert.ok(legal(s, s.queue[0]?.seat ?? s.turn).length > 0, 'chapter ' + n)
    }
})
test('41 号隐身位置和手册不可从他人视图读出，明阵营在简报期分组语音', () => {
  const s = chapter(41, false)
  assert.deepEqual(game.voice(s, s.order).rows, [
    [0, 0, 0],
    [0, 0, 100],
    [0, 100, 0],
  ])
  assert.deepEqual(game.project(s, 1).scenario.rules, chapters[41].traitor_paragraphs)
  assert.deepEqual(game.project(s, 3).scenario.rules, chapters[41].survivor_paragraphs)
  for (const i of s.order) apply(s, i, () => true)
  apply(s, 1, name('upper_landing'))
  assert.equal(game.project(s, 1).players[0].at, 'upper_landing')
  const q = structuredClone(s)
  q.people[1].at = 'basement_landing'
  for (const i of [null, 3, 6]) {
    assert.equal(game.project(s, i).players[0].at, null)
    assert.deepEqual(game.project(s, i), game.project(q, i))
  }
  const res = run(game, {
    op: 'act',
    seats: s.order,
    state: { ...s, people: { ...s.people, 1: { ...s.people[1], dead: true } } },
    seat: s.turn,
    action: { type: 'choose', rev: s.serial, id: legal(s, s.turn).find((a) => a.group === '回合').id },
  })
  assert.deepEqual(res.out.scores, [0, 1, 1])
  assert.equal(res.views[0].actions.length, 0)
})
test('34、43 号暗标与隐藏身份隔离，交换、感染、接种不泄漏暗标', () => {
  for (const n of [34, 43]) {
    const s = chapter(n, false)
    assert.equal(Object.values(s.people).filter((p) => p.bad).length, 1)
    assert.deepEqual(game.voice(s, s.order).rows, [
      [0, 100, 100],
      [100, 0, 100],
      [100, 100, 0],
    ])
    const good = Object.values(s.people).find((p) => !p.bad),
      v = game.project(s, good.seat)
    assert.deepEqual(v.scenario.tokens, good.tokens)
    assert.ok(v.players.every((p) => !p.badge && !('tokens' in p)))
    if (n === 34) assert.ok(!v.scenario.rules.some((x) => x.text === chapters[n].survivor_paragraphs[2].text))
    else {
      for (const i of s.order) apply(s, i, () => true)
      assert.equal(s.queue[0].type, 'exchange')
      const actor = s.queue[0].seat
      apply(s, actor, () => true)
      const pool = Object.values(s.people)
        .flatMap((p) => p.tokens)
        .sort()
      assert.deepEqual(pool, [1, 2, 3, 4, 5, 6])
      assert.ok(s.h.converted.every((i) => s.people[i].bad))
      const target = Object.values(s.people).find((p) => p.bad)
      s.queue.push({ type: 'inject', seat: target.seat, title: '接种' })
      apply(s, target.seat, '同意接种')
      assert.ok(target.dead && target.vaccine && !target.transform)
    }
  }
})
test('辅助结局可否决，跨席确认后返回按座位排列的分数', () => {
  const s = chapter(2),
    actor = s.turn
  const propose = () => {
    apply(s, actor, '提议结算')
    apply(s, actor, '○ 3 号')
    apply(s, actor, '确认并发起投票')
  }
  const others = s.order.filter((i) => i !== actor)
  propose()
  apply(s, others[0], '继续游戏')
  assert.equal(s.proposal, null)
  propose()
  apply(s, others[0], '同意结局')
  assert.ok(!s.result)
  assert.equal(legal(s, others[0]).length, 0)
  const result = apply(s, others[1], '同意结局')
  assert.deepEqual(result.scores, [0, 1, 0])
  assert.equal(s.phase, 'end')
})
test('01 怪物回合、09 转化、22 深渊和 50 号单人宝藏结算', () => {
  let s = chapter(1)
  apply(s, 1, () => true)
  begin(s, s.people[1])
  apply(s, 1, '结束回合')
  assert.equal(s.phase, 'monster')
  assert.ok(legal(s, 1).length > 0)
  s = chapter(9, false)
  s.phase = 'haunt'
  adjust(s, s.people[1], 'sanity', -10)
  assert.ok(s.people[1].bad && !s.people[1].dead)
  s = chapter(22)
  apply(s, s.h.traitor, () => true)
  begin(s, s.people[s.h.traitor])
  apply(s, s.h.traitor, '结束回合')
  assert.equal(s.queue[0].type, 'sink')
  apply(s, s.h.traitor, () => true)
  assert.ok(s.board.some((t) => t.gone))
  s = open()
  const target = bring(s, 'abandoned_room')
  reveal(s, 50, 1)
  assert.ok(target.clue)
  assert.ok(!('clue' in game.project(s, 3).board.at(-1)))
  for (const i of s.order) apply(s, i, () => true)
  const p = s.people[s.turn]
  p.at = target.id
  p.clues = Array.from({ length: 16 }, (_, i) => i + 1)
  apply(s, p.seat, (a) => a.label.includes('搜索宝藏'))
  assert.deepEqual(s.result.seats, [p.seat])
})
test('无帧请求，成品隔离进程支持初始化、出手、观众和机器人', { skip: !existsSync('dist/release.json') }, () => {
  const packet = JSON.parse(readFileSync('dist/release.json'))
  assert.ok(!packet.contract.realtime)
  assert.equal(packet.contract.bot, 1)
  assert.equal(packet.contract.voice, 1)
  assert.ok(!packet.files['client.js'].includes(chapters[41].traitor_paragraphs[3].text))
  const job = (req) => {
    const result = spawnSync(
      process.execPath,
      ['--permission', '--max-old-space-size=64', '--input-type=module', '-'],
      {
        encoding: 'utf8',
        input: 'globalThis.nanInput=' + JSON.stringify(req) + ';\n' + packet.worker,
        timeout: 3500,
        maxBuffer: 2 * 1024 * 1024,
        env: { SystemRoot: process.env.SystemRoot || '' },
      },
    )
    assert.equal(result.status, 0, result.stderr?.slice(-500))
    return JSON.parse(result.stdout)
  }
  for (const length of [3, 6]) {
    const seats = Array.from({ length }, (_, i) => i + 1)
    const opening = job({ op: 'setup', seats, bots: [1], hostSeat: 2 })
    assert.deepEqual(job({ op: 'project', state: opening.state, seats }).views, opening.views)
    assert.ok(opening.voice.rows.every((row, i) => row.length === length && row[i] === 0))
    const decision = job({ op: 'bot', seats, seat: 1, view: opening.views[1] })
    const acted = job({ op: 'act', seats, seat: 1, hostSeat: 2, state: opening.state, action: decision.action })
    assert.deepEqual(job({ op: 'bot', seats, seat: 1, view: acted.views[1] }), { action: null })
  }
  const seats = [1, 2, 3, 4, 5, 6]
  const step = job({ op: 'setup', seats, bots: [3] })
  const { action } = job({ op: 'bot', seat: 3, view: step.views[3] })
  const next = job({ op: 'act', seats, seat: 3, state: step.state, action })
  assert.equal(next.views[0].actions.length, 0)
  assert.equal(next.views[1].actions.length, 10)
  const play = open(seats, [3])
  reveal(play, 41, 1)
  const output = job({
    op: 'act',
    seats,
    state: play,
    seat: 1,
    action: { type: 'choose', id: 0, rev: play.serial },
  })
  assert.deepEqual(output.views[1].scenario.rules, chapters[41].traitor_paragraphs)
  assert.deepEqual(output.views[0].scenario.rules, [])
})
test('09 强制向舞厅移动，在同室敌人使剩余步数不足时可结束回合', () => {
  const s = chapter(9, false)
  s.phase = 'haunt'
  s.turn = 3
  s.dance = true
  s.moved = true
  s.steps = 1
  s.people[1].bad = true
  for (const p of Object.values(s.people)) p.at = 'entrance_hall'
  const options = legal(s, 3)
  assert.ok(!options.some((a) => a.group === '移动'))
  assert.ok(options.some((a) => a.group === '回合'))
  s.steps = 2
  assert.ok(legal(s, 3).some((a) => a.group === '移动'))
  assert.ok(!legal(s, 3).some((a) => a.group === '回合'))
})
test('34 号公开倒计时不代替暗标，两把钥匙解绑，失败时奸徒公开', () => {
  const s = chapter(34)
  const p = s.people[s.turn]
  assert.deepEqual(
    Object.values(s.people)
      .map((q) => q.timer)
      .sort(),
    [1, 2, 3],
  )
  assert.ok(!s.h.manual)
  p.keys = 2
  apply(s, p.seat, '解开 ' + p.seat + ' 号的项圈')
  assert.equal(p.keys, 0)
  assert.equal(p.collar, false)
  const t = chapter(34)
  t.h.round = 6
  begin(t, t.people[t.h.revealer])
  apply(t, t.turn, (a) => a.group === '回合')
  for (const q of Object.values(t.people)) {
    if (q.bad) {
      assert.equal(q.dead, false)
      assert.equal(q.shown, true)
    } else assert.ok(q.dead)
  }
  assert.deepEqual(
    t.result.seats,
    Object.values(t.people)
      .filter((p) => p.bad)
      .map((p) => p.seat),
  )
})
test('生日首席跨过 1 号位时只在完整一轮后递增轮数', () => {
  const s = open()
  s.first = 6
  begin(s, s.people[6])
  for (const seat of [6, 1, 3]) {
    assert.equal(s.round, 1)
    apply(s, seat, (a) => a.group === '回合')
  }
  assert.equal(s.turn, 6)
  assert.equal(s.round, 2)
})

// Expansion regression fixtures use the same legal actions as the SDK. Serialise
// between choices so an accidental closure or server-only object cannot mask a bug.
import { gain, arrive } from './engine/core.js'
import { dogRange } from './engine/items.js'
import { art } from './catalog/art.js'
import { startMonster } from './engine/haunts.js'
const copy = (x) => JSON.parse(JSON.stringify(x))
const first = (s, type) => {
  assert.equal(s.queue[0]?.type, type)
  return apply(s, s.queue[0].seat, () => true)
}
test('80 张插画逐卡映射且没有重复占用，五张图集可离线加载', () => {
  assert.deepEqual(Object.keys(art).sort(), Object.keys(K).sort())
  assert.equal(new Set(Object.values(art).map((a) => a.join('/'))).size, 80)
  for (const [file, index] of [...Object.values(art), ['monsters', 24]]) {
    assert.ok(Number.isInteger(index) && index >= 0 && index < (file === 'omens' ? 16 : 25))
    assert.equal(readFileSync('resources/detail/' + file + '.webp').toString('ascii', 8, 12), 'WEBP')
  }
})
test('重掷保持骰面，聊天、重连接续，旁观者不获取随机记录', () => {
  let s = chapter(2),
    i = s.turn
  gain(s, s.people[i], 'rabbits_foot')
  gain(s, s.people[i], 'lucky_stone')
  apply(s, i, '知识检定')
  const faces = copy(s.queue[0].faces)
  assert.ok(faces.length > 1)
  assert.equal(game.project(s, null).prompt, '')
  assert.ok(!JSON.stringify(game.project(s, null)).includes('trace'))
  for (const seat of s.order) if (seat !== i) assert.equal(legal(s, seat).length, 0)
  game.reduce(s, { seat: i, action: { type: 'chat', text: '等一下' } })
  s = copy(s)
  apply(s, i, (a) => a.label.startsWith('兔脚'))
  assert.deepEqual(s.dice.faces.slice(1), faces.slice(1))
  assert.equal(s.chat[0].text, '等一下')
  assert.equal(s.people[i].rabbit, s.turnNo)
  apply(s, i, '知识检定')
  assert.ok(!legal(s, i).some((a) => a.label.includes('兔脚')))
  const second = copy(s.queue[0].faces)
  apply(s, i, (a) => a.label.startsWith('○ 幸运石'))
  apply(s, i, (a) => a.label.startsWith('○ 幸运石'))
  s = copy(s)
  apply(s, i, '弃幸运石，重掷 2 枚')
  assert.deepEqual(s.dice.faces.slice(2), second.slice(2))
  assert.ok(!s.people[i].bag.includes('lucky_stone'))
  assert.equal(s.queue.length, 0)
})
test('狗沿门与楼梯送取物品，不走秘密通道，接收者确认后才移交', () => {
  const s = open(),
    p = s.people[s.turn],
    q = Object.values(s.people).find((q) => q !== p)
  q.at = 'foyer'
  gain(s, p, 'dog')
  gain(s, p, 'axe')
  s.tunnels.push(['entrance_hall', 'basement_landing'])
  assert.ok(!dogRange(s, p.at).includes('basement_landing'))
  apply(s, p.seat, '狗 · 送出物品')
  first(s, 'dogItem')
  apply(s, p.seat, '送给 ' + q.seat + ' 号')
  assert.ok(p.bag.includes('axe'))
  assert.equal(s.queue[0].seat, q.seat)
  first(s, 'trade')
  assert.ok(q.bag.includes('axe') && !p.bag.includes('axe'))
  assert.ok(!legal(s, p.seat).some((a) => a.label === '狗 · 送出物品'))
})
test('铃铛只向持有者靠近一间，不能引导自己穿墙', () => {
  const s = chapter(2),
    p = s.people[s.turn]
  const q = Object.values(s.people).find((q) => !q.bad && q !== p)
  q.at = 'grand_staircase'
  gain(s, p, 'bell')
  p.fixed = 6
  apply(s, p.seat, (a) => a.label.includes('摇响铃铛'))
  assert.equal(s.queue[0].seat, p.seat)
  first(s, 'bell')
  assert.equal(q.at, 'foyer')
  assert.ok(!legal(s, p.seat).some((a) => a.label.includes('摇响铃铛')))
})
test('02 召唤前不能战斗，英雄安葬路线可以自动结算', () => {
  const s = chapter(2),
    p = s.people[s.turn]
  assert.ok(!legal(s, p.seat).some((a) => a.group === '战斗'))
  for (const [id, key] of [
    ['pentagram_chamber', '降神会'],
    ['attic', '寻找骸骨'],
    ['crypt', '埋葬骸骨'],
  ]) {
    p.at = bring(s, id).id
    begin(s, p)
    p.fixed = 6
    apply(s, p.seat, (a) => a.label.startsWith(key))
  }
  assert.deepEqual(s.result.seats, [3, 6])
})
test('04 三人蜘蛛玩家离场后继续控制怪物，被困者受保护', () => {
  const s = chapter(4),
    bad = s.people[s.h.traitor],
    victim = s.people[1]
  assert.ok(bad.dead)
  adjust(s, victim, 'speed', -10)
  assert.ok(!victim.dead && victim.track.speed === 1)
  s.turn = bad.seat
  assert.ok(startMonster(s, bad))
  const a = legal(s, bad.seat)
  assert.ok(a.length > 0 && !a.some((a) => a.label.endsWith('攻击 1 号')))
  assert.ok(legal(s, victim.seat).length === 0)
})
test('06 受控者回合由外星人选择路径，抵达下一轮才登船', () => {
  const s = chapter(6),
    q = Object.values(s.people).find((q) => !q.bad)
  q.at = 'foyer'
  q.controlled = true
  begin(s, q)
  assert.equal(s.queue[0].seat, s.h.traitor)
  first(s, 'control')
  assert.equal(q.at, 'entrance_hall')
  assert.ok(!q.out)
  begin(s, q)
  drain(s)
  assert.ok(q.out)
})
test('08、11、38 全桌驱魔目标不能重复计数', () => {
  for (const n of [8, 11, 38]) {
    const s = chapter(n),
      p = s.people[s.turn]
    for (const id of ['chapel', 'library', 'research_laboratory']) {
      p.at = bring(s, id).id
      begin(s, p)
      p.fixed = 8
      apply(s, p.seat, (a) => a.label.startsWith('驱魔'))
      if (!s.result) {
        begin(s, p)
        assert.ok(!legal(s, p.seat).some((a) => a.label.includes('驱魔') && a.label.includes(name(id))))
      }
    }
    assert.equal(s.h.progress, 3)
    assert.ok(s.result.seats.includes(p.seat))
  }
})
test('25 娃娃位置仅向布置者显示，英雄只收到自己的提示', () => {
  let s = chapter(25)
  while (s.queue.length) first(s, 'doll')
  s = copy(s)
  const i = s.h.traitor,
    secret = game.project(s, i).scenario.special
  assert.ok(secret.includes(name(s.h.dolls[0].at)))
  assert.equal(game.project(s, null).scenario.special, '')
  for (const d of s.h.dolls) {
    const view = game.project(s, d.who)
    assert.ok(view.scenario.special && !view.scenario.special.includes(name(d.at)))
    const p = s.people[d.who]
    p.at = bring(s, d.at).id
    begin(s, p)
    p.fixed = 5
    apply(s, d.who, (a) => a.label.includes('搜索娃娃'))
    apply(s, d.who, '摧毁自己的娃娃')
  }
  assert.ok(!s.result.seats.includes(i))
})
test('31 收伞停止移动，跳伞只记录已逃脱的座位', () => {
  const s = chapter(31),
    p = s.people[s.turn]
  p.at = bring(
    s,
    Object.keys(R).find((id) => R[id].symbol === 'omen' && R[id].allowed_floors.includes('upper')),
    'upper',
  ).id
  assert.equal(R[p.at].symbol, 'omen')
  p.fixed = 6
  apply(s, p.seat, (a) => a.label.startsWith('寻找降落伞'))
  assert.ok(p.chute && s.steps === 0)
  p.at = 'entrance_hall'
  begin(s, p)
  p.fixed = 6
  apply(s, p.seat, (a) => a.label.startsWith('跳伞'))
  assert.deepEqual(s.result.seats, [p.seat])
})
test('37、39、40 对弈、秘密继承、掩埋与挖掘', () => {
  const a = chapter(37)
  first(a, 'chess')
  for (const q of Object.values(a.people)) if (!q.bad) q.at = 'foyer'
  begin(a, a.people[a.h.traitor])
  apply(a, a.h.traitor, '结束回合')
  assert.deepEqual(a.result.seats, [a.h.traitor])
  const s = chapter(39)
  first(s, 'heir')
  while (s.queue.length) first(s, 'ambush')
  const person = s.people[s.h.heir]
  assert.ok(!person.bad)
  assert.ok(!game.project(s, s.h.traitor).scenario.special.includes('继承人'))
  assert.ok(game.project(s, person.seat).scenario.special.includes('继承人'))
  person.at = 'statuary_corridor'
  gain(s, person, 'spear')
  gain(s, person, 'ring')
  drain(s)
  assert.ok(s.result.seats.includes(person.seat))
  const b = chapter(40)
  first(b, 'bury')
  assert.equal(b.board.filter((t) => t.floor === 'basement').length, 5)
  const p = b.people[b.turn]
  assert.ok(!p.bad)
  assert.equal(game.project(b, p.seat).scenario.special, '')
  p.at = b.h.buried
  p.fixed = 6
  apply(b, p.seat, (a) => a.label.startsWith('搜索被埋者'))
  for (let i = 0; i < 3; i++) {
    begin(b, p)
    p.fixed = 6
    apply(b, p.seat, (a) => a.label.startsWith('挖掘'))
  }
  assert.ok(b.result.seats.includes(p.seat))
})
test('45 跨席协助需要同意，解除后不触发近距爆炸', () => {
  const s = chapter(45),
    p = s.people[s.turn],
    q = Object.values(s.people).find((q) => !q.bad && q !== p)
  p.track.knowledge = 8
  p.fixed = 8
  apply(s, p.seat, (a) => a.label.startsWith('协助'))
  assert.equal(s.queue[0].seat, q.seat)
  assert.ok(q.bomb)
  apply(s, q.seat, '接受协助')
  assert.ok(!q.bomb)
  s.h.round = 1
  q.at = 'upper_landing'
  p.at = 'upper_landing'
  arrive(s, q, room(s, 'foyer'))
  assert.ok(!q.dead)
  arrive(s, p, room(s, 'entrance_hall'))
  assert.ok(p.dead && !s.people[s.h.traitor].dead)
})

test(
  '成品在隔离进程处理每章作祟确认，确认前后与源码的可见内容一致',
  { skip: !existsSync('dist/release.json') },
  () => {
    const packet = JSON.parse(readFileSync('dist/release.json'))
    const job = (req) => {
      const r = spawnSync(
        process.execPath,
        ['--permission', '--max-old-space-size=64', '--input-type=module', '-'],
        {
          input: 'globalThis.nanInput=' + JSON.stringify(req) + ';\n' + packet.worker,
          timeout: 3500,
          maxBuffer: 2 * 1024 * 1024,
          env: { SystemRoot: process.env.SystemRoot || '' },
          encoding: 'utf8',
        },
      )
      assert.equal(r.status, 0, r.stderr?.slice(-500))
      return JSON.parse(r.stdout)
    }
    for (let n = 1; n <= 50; n++) {
      const s = open([1, 2, 4, 6])
      const id = Object.keys(chart).find((i) => Object.values(chart[i]).includes(n))
      const card = Object.keys(chart[id]).find((k) => chart[id][k] === n)
      s.people[1].at = bring(s, id).id
      s.decks.omen.splice(s.decks.omen.indexOf(card), 1)
      gain(s, s.people[1], card)
      reveal(s, n, 1)
      for (const i of s.order.slice(0, -1)) apply(s, i, () => true)
      const req = {
        op: 'act',
        seat: 6,
        hostSeat: 1,
        seats: s.order,
        state: s,
        action: { type: 'choose', rev: s.serial, id: 0 },
      }
      const packed = job(req)
      assert.ok(!packed.error && packed.state.phase !== 'brief', 'chapter ' + n)
      const expected = run(game, { ...req, op: 'project', state: packed.state })
      assert.deepEqual(packed.views, copy(expected.views), 'views #' + n)
      assert.deepEqual(packed.voice, expected.voice, 'voice #' + n)
      assert.deepEqual(packed.views[0].scenario.rules, [])
      if (!packed.state.result)
        assert.ok(packed.views.filter((v) => v.actions.length > 0).length >= 1, 'playable #' + n)
    }
  },
)
test('14、17、19、20、29、32、33、36、44 的目标结算不依赖手工投票', () => {
  for (const n of [14, 17, 19, 20, 29, 32, 33, 36, 44]) {
    const s = chapter(n),
      p = Object.values(s.people).find((q) => !q.bad)
    const to = (id) => {
      p.at = bring(s, id).id
    }
    const play = (label) => {
      begin(s, p)
      while (s.queue[0]?.type === 'trait') {
        const i = s.queue[0].seat
        apply(s, i, (a) => a.label.startsWith('力量'))
      }
      p.fixed = 8
      apply(s, p.seat, (a) => a.label.startsWith(label))
    }
    for (const q of Object.values(s.people)) {
      q.track.knowledge = 8
      q.track.sanity = 8
      q.track.might = 8
    }
    if (n === 14) {
      p.at = links(s, 'pentagram_chamber')[0].to
      s.h.progress = 2
      p.paint = true
      play('投掷颜料')
    }
    if (n === 17) {
      p.wax = 1
      s.h.progress = 1
      play('点亮蜡烛')
    }
    if (n === 19) {
      to('gallery')
      s.h.progress = 1
      p.paint = true
      play('重绘肖像')
    }
    if (n === 20) {
      p.at = 'chapel'
      gain(s, p, 'ring')
      p.corpse = true
      drain(s)
    }
    if (n === 29) {
      to('tower')
      s.h.units[0].at = p.at
      play('推落怪物')
    }
    if (n === 32) {
      while (s.queue.length) first(s, 'trait')
      to('organ_room')
      gain(s, p, 'book')
      gain(s, p, 'madman')
      s.h.tunes = ['library', 'game_room', 'tower']
      play('弹奏')
    }
    if (n === 33) {
      to('chasm')
      gain(s, p, 'book')
      play('摧毁书')
    }
    if (n === 36) {
      to('tower')
      for (const q of Object.values(s.people)) if (!q.bad) q.at = p.at
      p.boat = true
      drain(s)
    }
    if (n === 44) {
      to('gallery')
      s.h.progress = 2
      play('回春仪式')
    }
    assert.ok(s.result?.seats.includes(p.seat), 'hero wins #' + n)
  }
})
test('46 受害者移动、47 蛇头探索与 49 号灵魂限制', () => {
  const s = chapter(46),
    p = s.people[s.turn]
  p.at = s.h.units.find((m) => m.kind === '受害者').at
  apply(s, p.seat, (a) => a.label.startsWith('带领受害者'))
  assert.equal(s.queue[0].type, 'carryToken')
  first(s, 'carryToken')
  const r = chapter(47),
    q = r.people[r.h.traitor]
  r.turn = q.seat
  startMonster(r, q)
  const m = r.h.units[0]
  m.steps = 1
  const prior = r.board.length
  apply(r, q.seat, (a) => a.group === '探索')
  assert.equal(r.board.length, prior + 1)
  assert.equal(r.h.progress, 1)
  assert.equal(r.queue.length, 0)
  const z = chapter(49)
  assert.ok(!legal(z, z.turn).some((a) => a.group === '探索' || a.label.includes('力量攻击')))
  assert.ok(legal(z, z.turn).some((a) => a.label.startsWith('攻击星界灵体')))
})

test('最后一人确认手册触发他人重掷时，重连后本人仍能决定', () => {
  const s = chapter(32, false)
  for (const q of Object.values(s.people)) gain(s, q, 'rabbits_foot')
  for (const i of s.order) apply(s, i, (a) => a.group === '确认')
  const b = s.queue[0]
  assert.equal(b.type, 'reroll')
  const restored = copy(s)
  assert.ok(legal(restored, b.seat).some((a) => a.label === '接受原点数'))
  for (const i of restored.order) if (i !== b.seat) assert.equal(legal(restored, i).length, 0)
  apply(restored, b.seat, '接受原点数')
  assert.equal(restored.phase, 'haunt')
  assert.equal(restored.h.setup.length, s.order.length)
})

import { execute } from './engine/reroll.js'
test('巨龙咬击的伤害按差值计算，仅持有古董盔甲时额外减五', () => {
  for (const mail of [false, true]) {
    const s = chapter(15),
      b = s.people[s.h.traitor],
      p = Object.values(s.people).find((p) => !p.bad)
    if (mail) p.mail = true
    s.turn = b.seat
    startMonster(s, b)
    const strike = legal(s, b.seat).find((a) => a.label.includes('攻击 ' + p.seat + ' 号'))
    assert.ok(strike)
    const trace = [...Array.from({ length: 8 }, () => [3, 2]), ...Array.from({ length: 8 }, () => [3, 0])]
    execute(s, b.seat, strike.id, strike.run, { trace, choices: [] })
    assert.equal(s.queue[0]?.type, 'hurt')
    assert.equal(s.queue[0].seat, p.seat)
    assert.equal(s.queue[0].n, mail ? 11 : 16)
  }
})

test('39 号机器人把戒指交给同阵营继承人，叛徒和观众的投影均无继承人字段', () => {
  const s = chapter(39)
  while (s.queue.length) apply(s, s.queue[0].seat, () => true)
  const other = Object.values(s.people).find((p) => !p.bad && p.seat !== s.h.heir)
  s.bots = s.order
  const heir = s.people[s.h.heir]
  gain(s, other, 'ring')
  begin(s, other)
  const play = (i) => {
    const view = game.project(lock(structuredClone(s)), i)
    game.reduce(s, { seat: i, action: game.bot(view, i) })
  }
  for (const i of [null, s.h.traitor]) assert.equal(game.project(s, i).scenario.heir, undefined)
  play(other.seat)
  assert.equal(s.queue[0].seat, heir.seat)
  play(heir.seat)
  assert.ok(heir.bag.includes('ring'))
  assert.ok(!other.bag.includes('ring'))
})

import { value } from './catalog/public.js'
import { tile } from './engine/map.js'

test('50 号超过 20 间候选房时将线索均匀分配各层，观众只能看见标记', () => {
  const s = open()
  const floors = ['basement', 'ground', 'upper']
  const available = Object.values(R)
    .filter((t) => t.symbol !== 'none')
    .sort((a, b) => a.allowed_floors.length - b.allowed_floors.length)
  for (const floor of floors) {
    for (let i = 0; i < 7; i++) {
      const index = available.findIndex((r) => r.allowed_floors.includes(floor))
      assert.ok(index >= 0)
      const [r] = available.splice(index, 1)
      s.board.push(tile(r.id, floor, i + 3, 0))
    }
  }
  reveal(s, 50, 1)
  const marked = s.board.filter((r) => r.clue)
  assert.equal(new Set(marked.map((r) => r.clue)).size, 20)
  assert.deepEqual(floors.map((floor) => marked.filter((t) => t.floor === floor).length).sort(), [6, 7, 7])
  assert.equal(game.project(s, null).board.filter((t) => t.marks.includes('线索')).length, 20)
  assert.ok(game.project(s, null).board.every((t) => !('clue' in t)))
})
test('50 号空手玩家可被夺取线索，改选战斗伤害或转换伤害时属性至少为一', () => {
  const s = chapter(50),
    p = s.people[1],
    q = s.people[3]
  q.clues = [3]
  q.track.speed = q.track.might = 1
  begin(s, p)
  const a = legal(s, 1).find((a) => a.label === '力量攻击 · 3 号')
  assert.ok(a)
  const trace = [
    ...Array.from({ length: value(p, 'might') }, () => [3, 2]),
    ...Array.from({ length: value(q, 'might') }, () => [3, 0]),
  ]
  execute(s, 1, a.id, a.run, { trace, choices: [] })
  assert.equal(s.queue[0].type, 'steal')
  const alt = copy(s)
  apply(s, 1, '夺取线索 3')
  assert.deepEqual(s.people[3].clues, [])
  assert.deepEqual(s.people[1].clues, [3])
  apply(alt, 1, (a) => a.label.startsWith('造成 '))
  first(alt, 'hurt')
  assert.equal(alt.people[3].dead, false)
  gain(alt, alt.people[3], 'skull')
  hurt(alt, alt.people[3], 3, true, '战斗')
  apply(alt, 3, '头骨 · 改为身体伤害')
  first(alt, 'hurt')
  assert.equal(alt.people[3].dead, false)
  hurt(alt, alt.people[3], 2)
  first(alt, 'hurt')
  assert.equal(alt.people[3].dead, true)
})
test('50 号机关盒成功时只拿取剩余线索，不等待不存在的选择', () => {
  for (const count of [0, 1]) {
    const s = chapter(50),
      p = s.people[s.turn]
    if (count) s.board[0].clue = 4
    p.track.knowledge = 8
    p.fixed = 5
    s.queue.push({ type: 'box', seat: p.seat, id: p.at })
    apply(s, p.seat, '尝试解开')
    if (count) first(s, 'more')
    assert.equal(s.queue.length, 0)
    assert.equal(s.people[p.seat].clues.length, count)
  }
})
test('50 号机器人依据已获得的书签前往图书馆，即使该房间标记已被拿走', () => {
  const s = chapter(50),
    p = s.people[1]
  const t = bring(s, 'library', 'ground')
  t.searched = true
  p.at = links(s, t.id)[0].to
  p.track.knowledge = 8
  p.clues = [3, 9]
  for (const q of Object.values(s.people)) if (q !== p) q.at = 'basement_landing'
  s.bots = s.order
  begin(s, p)
  const move = game.bot(game.project(lock(copy(s)), 1), 1)
  assert.equal(legal(s, 1).find((a) => a.id === move.id).to, t.id)
  game.reduce(s, { seat: 1, action: move })
  const search = game.bot(game.project(lock(copy(s)), 1), 1)
  assert.ok(
    legal(s, 1)
      .find((a) => a.id === search.id)
      .label.includes('搜索宝藏'),
  )
})

test('间接发现新房间照常抽预兆，回访和其他人的回合不补抽', () => {
  for (const event of ['mystic_slide', 'revolving_wall', null]) {
    const s = open(), p = s.people[s.turn]
    s.decks.omen = ['book']
    s.decks.room = ['catacombs']
    p.fixed = 0
    if (event === 'revolving_wall') p.at = 'basement_landing'
    if (event) draw(s, p, 'event', event)
    else collapse(s, p)
    assert.equal(p.at, 'catacombs')
    assert.deepEqual(s.pendingOmen, { seat: p.seat, card: 'book', room: p.at })
    assert.equal(s.omens, 1)
    assert.equal(s.steps, 0)
    assert.equal(game.project(s, p.seat).pendingOmen, true)
    s.decks.omen = ['dog']
    enter(s, p, room(s, p.at), false)
    assert.equal(s.omens, 1)
    assert.deepEqual(s.decks.omen, ['dog'])
  }
  const s = open(), q = Object.values(s.people).find((p) => p.seat !== s.turn)
  const steps = s.steps
  s.decks.room = ['catacombs']
  collapse(s, q)
  assert.equal(s.omens, 0)
  assert.equal(s.steps, steps)
})

test('探索坍塌房间失败后抽落点牌，主动跳向旧落点不收费', () => {
  const s = open(), p = s.people[s.turn]
  s.decks.room = ['collapsed_room', 'catacombs']
  s.decks.omen = ['book']
  p.fixed = 0
  apply(s, p.seat, (a) => a.group === '探索')
  apply(s, p.seat, (a) => a.tile)
  assert.equal(p.at, 'catacombs')
  assert.equal(s.omens, 1)
  assert.equal(s.steps, 0)
  const other = open(), q = other.people[other.turn]
  q.at = bring(other, 'collapsed_room').id
  other.below = 'basement_landing'
  const steps = other.steps
  apply(other, q.seat, '跳向地下室')
  assert.equal(q.at, other.below)
  assert.equal(other.steps, steps)
})

test('谜题盒两次抽牌结束移动，属性封顶只撤回实际加成', () => {
  const s = open(), p = s.people[s.turn]
  p.track.knowledge = 7
  gain(s, p, 'book')
  assert.equal(p.track.knowledge, 8)
  lose(s, p, 'book')
  assert.equal(p.track.knowledge, 7)
  gain(s, p, 'puzzle_box')
  s.decks.item = ['axe', 'revolver']
  p.fixed = 8
  apply(s, p.seat, '谜题盒')
  assert.deepEqual(p.bag, ['axe', 'revolver'])
  assert.equal(s.steps, 0)
  assert.ok(!legal(s, p.seat).some((a) => a.group === '移动'))
})

test('障碍两侧不能赠物，跨越不耗步，成功交易后同回合不能再送', () => {
  const s = open(), p = s.people[s.turn], q = Object.values(s.people).find((x) => x !== p)
  const t = bring(s, 'chasm')
  p.at = q.at = t.id
  ;[p.entry, q.entry] = doors(t)
  gain(s, p, 'axe')
  gain(s, p, 'revolver')
  const offers = () => legal(s, p.seat).filter((a) => a.label.startsWith('交给'))
  assert.equal(offers().length, 0)
  p.fixed = 5
  const steps = s.steps
  apply(s, p.seat, (a) => a.label.startsWith('跨越障碍'))
  assert.equal(s.steps, steps)
  assert.equal(p.entry, q.entry)
  assert.equal(offers().length, 2)
  apply(s, p.seat, offers()[0].label)
  apply(s, q.seat, (a) => a.label.startsWith('收下'))
  assert.equal(offers().length, 0)
})

test('音乐盒检定失败会掉落并保持打开，下一位在此开始也须检定', () => {
  const s = open(), p = s.people[s.turn], i = s.order.indexOf(p.seat)
  for (const q of Object.values(s.people)) q.fixed = 0
  gain(s, p, 'music_box')
  gain(s, p, 'axe')
  s.people[s.order[(i + 2) % 3]].at = 'foyer'
  apply(s, p.seat, '打开音乐盒')
  assert.equal(s.turn, s.order[(i + 2) % 3])
  assert.deepEqual(p.bag, ['axe'])
  assert.ok(room(s, p.at).drops.includes('music_box') && s.musicOpen)
})

test('01 号死去的控制者能结算木乃伊攻击，护甲先减伤再扣速度', () => {
  const s = chapter(1), p = Object.values(s.people).find((q) => !q.bad)
  gain(s, p, 'armor')
  s.phase = 'monster'
  s.turn = s.h.traitor
  s.people[s.turn].dead = true
  s.h.mummy.at = p.at
  p.track.speed = 2
  p.track.might = 5
  for (const amount of [1, 3]) {
    s.queue = [{ type: 'mummyHit', title: '伤害', target: p.seat, seat: s.turn, n: amount }]
    drain(s)
    apply(s, s.turn, (a) => a.label.startsWith('造成'))
    assert.equal(p.track.speed, amount === 1 ? 2 : 1)
    assert.equal(p.track.might, amount === 1 ? 5 : 4)
  }
})

test('15 号喷火可连续弃物，每件减免两点，不能弃预兆', () => {
  const s = chapter(15), p = s.people[s.turn]
  for (const id of ['axe', 'revolver', 'book']) gain(s, p, id)
  s.queue = [{ type: 'dragonFire', seat: p.seat, n: 4, title: '喷火' }]
  assert.ok(!legal(s, p.seat).some((a) => a.label.startsWith('弃掉书')))
  for (const id of ['axe', 'revolver']) apply(s, p.seat, (a) => a.label.startsWith('弃掉' + name(id)))
  assert.deepEqual(p.bag, ['book'])
  assert.equal(s.queue.length, 0)
})

test('22 号圣徽仅在两门相通且尚未翻板时可献祭，暂停期间照常计时', () => {
  const s = chapter(22)
  apply(s, s.queue[0].seat, () => true)
  const p = s.people[s.turn], bad = s.people[s.h.traitor]
  p.at = 'foyer'
  gain(s, p, 'holy_symbol')
  s.h.round = 2
  const t = room(s, 'entrance_hall')
  const canOffer = () => legal(s, p.seat).some((a) => a.label.startsWith('献祭圣徽'))
  endHauntTurn(s, p)
  assert.ok(!canOffer())
  t.gone = true
  s.queue[0].started = true
  assert.ok(!canOffer())
  s.queue[0].started = false
  assert.ok(canOffer())
  apply(s, p.seat, (a) => a.label.startsWith('献祭圣徽'))
  assert.ok(!p.bag.includes('holy_symbol'))
  assert.equal(s.h.pauseSink, p.seat)
  endHauntTurn(s, bad)
  assert.equal(s.h.round, 3)
  endHauntTurn(s, p)
  assert.equal(s.queue.length, 0)
  assert.ok(!s.h.pauseSink)
  s.h.round = 2
  endHauntTurn(s, p)
  assert.equal(s.queue[0].type, 'sink')
})

test('30 号只奖励原叛徒和亲自击杀英雄的转化者，伤害来源可跨选择恢复', () => {
  for (const killed of [true, false]) {
    const s = chapter(30)
    const [p, q] = Object.values(s.people).filter((x) => !x.bad)
    convert(s, p)
    if (killed) {
      q.track.might = q.track.speed = 1
      hurt(s, q, 2, false, '战斗', p.seat)
      const resumed = copy(s)
      apply(resumed, q.seat, () => true)
      assert.deepEqual(resumed.result.seats.sort(), [s.h.traitor, p.seat].sort())
    } else {
      convert(s, q)
      outcome(s)
      assert.deepEqual(s.result.seats, [s.h.traitor])
    }
  }
})

test('25 和 44 号跳过死亡席位时先判胜，13 和 47 号控制者离场后怪物仍行动', () => {
  for (const n of [25, 44, 13, 47]) {
    const s = chapter(n)
    s.queue = []
    for (const p of Object.values(s.people)) if (!p.out) p.dead = true
    s.turn = s.order[(s.order.indexOf(s.h.traitor) + s.order.length - 1) % s.order.length]
    next(s)
    if (n === 13 || n === 47) {
      outcome(s)
      assert.ok(!s.result)
      assert.equal(s.phase, 'monster')
      assert.ok(legal(s, s.turn).length)
    } else assert.deepEqual(s.result.seats, [s.h.traitor])
  }
})

test('43 号按当前身份显示目标，观众无手册、提示和暗标，末位转化者落败', () => {
  const s = chapter(43, false)
  const hero = Object.values(s.people).find((q) => !q.bad)
  const bad = s.h.converted[0]
  assert.match(game.project(s, hero.seat).scenario.goal, /制作出血清/)
  assert.match(game.project(s, bad).scenario.goal, /最后一个成为奸徒/)
  const watcher = game.project(s, null).scenario
  assert.deepEqual([watcher.rules, watcher.tokens, watcher.goal, watcher.guide], [[], [], '', ''])
  convert(s, hero)
  assert.match(game.project(s, hero.seat).scenario.goal, /最后一个成为奸徒/)
  s.phase = 'haunt'
  for (const p of Object.values(s.people)) if (!p.bad) p.dead = true
  outcome(s)
  assert.deepEqual(s.result.seats, [bad])
})

test('六骰严格低于预兆数，50 章均有个人目标，未知对局不会提前显示剧本', () => {
  assert.equal(chance(1), 1 / 729)
  assert.equal(chance(6), 294 / 729)
  assert.equal(chance(13), 1)
  const state = open()
  assert.equal(game.project(state, state.turn).scenario, null)
  assert.match(nextStep(game.project(state, state.turn), true), /探索/)
  for (let n = 1; n <= 50; n++) {
    const s = chapter(n, false)
    for (const seat of s.order) {
      const h = game.project(s, seat).scenario
      assert.ok(h.goal && h.guide, '章节 ' + n + ' 角色 ' + h.role)
      if (n === 15 && h.role === '英雄') assert.match(h.guide, /巨龙在入口大厅/)
    }
  }
})

test('18 号布置地下室楼梯，怪物不会因普通降属性退场，火灾仍能杀死它', () => {
  const s = chapter(18), p = s.people[s.h.traitor]
  assert.ok(room(s, 'stairs_from_basement'))
  adjust(s, p, 'knowledge', -10)
  assert.equal(p.track.knowledge, 1)
  assert.ok(!p.dead)
  p.burned = p.dead = true
  outcome(s)
  assert.ok(s.result.seats.length && !s.result.seats.includes(p.seat))
})

test('47 号蛇头跳过不能进入的神秘电梯，仍可合法探索且不抽牌', () => {
  const s = chapter(47)
  s.turn = s.h.traitor
  s.phase = 'monster'
  const m = s.h.units.find((u) => u.kind === '蛇头')
  m.at = 'entrance_hall'
  m.steps = 1
  s.h.current = m.id
  s.decks.room = ['mystic_elevator', 'kitchen']
  apply(s, s.turn, (a) => a.group === '探索')
  assert.equal(m.at, 'kitchen')
  assert.deepEqual(s.decks.room, ['mystic_elevator'])
  assert.equal(s.omens, 0)
})

test('发布清单只预载封面和角色，对局图片按逻辑路径可用',
  { skip: !existsSync('dist/release.json') }, () => {
    const { resources } = JSON.parse(readFileSync('dist/release.json'))
    const paths = new Set(resources.entries.map((entry) => entry.path))
    assert.deepEqual(
      [...paths].filter((k) => k.startsWith('boot/')).sort(),
      ['boot/cover.webp', ...Object.keys(C).map((id) => 'boot/characters/' + id + '.webp')].sort(),
    )
    for (const id of Object.keys(R)) assert.ok(paths.has(tileURL(id)), id)
    for (const face of [0, 1, 2]) assert.ok(paths.has('play/tokens/die_face_' + face + '.webp'))
    for (const type of ['event', 'item', 'omen'])
      assert.ok(paths.has('play/cards_backs/card_back_' + type + '.webp'))
  })
