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
import { adjust, hurt, roll } from './engine/core.js'
import { draw, collapse } from './engine/cards.js'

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
    assert.ok(existsSync('resources/' + tileURL(t.id)))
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
