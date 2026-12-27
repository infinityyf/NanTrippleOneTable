import { tracks, along, dangerAreas, insideDanger } from './hazards.js'
import { stepClear, inHazard, slide, safeFooting } from './navigation.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { build } from 'esbuild'
import driver, { frame } from './rules.js'
import { run } from './runtime.js'
import { defaults, roles, eligible, modes, factions, colors, monsters, danger } from './catalog.js'
import { maps, distance, route, pos, floor, sight, nearest, area } from './maps.js'
import { launch, place, live, spawn } from './setup.js'
import { project, chat, gain, voice } from './view.js'
import { check, kill, meeting, tally, resume, guess } from './resolution.js'
import { actions, convert, vision } from './abilities.js'
import { trigger, solve, night, tickMap, at } from './events.js'
const round = (map = 4, rs = ['duck', 'goose', 'goose', 'goose', 'goose', 'goose']) => {
  const s = driver.setup({ seats: rs.map((_, i) => i + 1) })
  s.map = map
  s.mode = map === 9 ? 'corruption' : 'plus'
  s.last = 0
  for (let [i, r] of rs.entries()) Object.assign(s.ps[i], { role: r, team: factions[r] })
  launch(s)
  for (const p of s.ps) {
    p.cd = 0
    place(p, maps[map].nodes[0])
  }
  return s
}
function wait(s, ms = 0, ...commands) {
  return frame(s, {
    now: (s.last || 0) + ms,
    inputs: commands.map(([seat, action]) => ({ seat, action, received: (s.last || 0) + ms })),
  })
}
const targetKey = (s, p, prefix, seat) => {
  const a = project(s, p.id).field.actions.find(
    (a) => a.key.startsWith(prefix) && a.label.endsWith(' · ' + seat + '号'),
  )
  assert.ok(a, 'missing ' + prefix + ' target ' + seat)
  return a.key
}
const use = (s, p, key) => {
  const o = actions(s, p).find((a) => a.key.startsWith(key) && !a.wait)
  assert.ok(
    o,
    'missing ' +
      key +
      ' for ' +
      p.role +
      ' ' +
      actions(s, p)
        .map((a) => a.key)
        .join(','),
  )
  o.run()
}
function finish(s, p) {
  const a = p.puzzle
  assert.ok(a)
  if (a.kind === 5) {
    for (const k of [1, 2, 3, 4])
      a.tiles.forEach((v, i) => {
        if (v === k) solve(s, p, i + 1)
      })
  } else for (const n of a.sequence) solve(s, p, n)
  assert.ok(!p.puzzle)
}
const start = (n, mode = 'plus', map = 4, extra = {}) => {
  const seats = Array.from({ length: n }, (_, i) => i + 1)
  const s = driver.setup({ seats })
  driver.reduce(s, {
    seat: 1,
    hostSeat: 1,
    action: { type: 'start', config: { ...defaults(n), mode, map, ...extra } },
  })
  return s
}
test('主机权限由宿主每次传入，拒绝越权、缺席房主、未知字段和跳号空席', () => {
  const seats = [2, 4, 5, 9],
    s = driver.setup({ seats })
  const action = { type: 'start', config: defaults(4) }
  for (const hostSeat of [undefined, null, 4])
    assert.ok(run(driver, { op: 'act', state: s, seats, seat: 2, hostSeat, action }).error)
  const next = run(driver, { op: 'act', state: s, seats, seat: 2, hostSeat: 2, action })
  assert.ok(next.out.running)
  assert.equal(next.views.length, 5)
  assert.ok(!driver.action.safeParse({ ...action, seat: 2 }).success)
  assert.ok(!driver.action.safeParse({ type: 'move', x: 100, y: 0 }).success)
  assert.throws(() => start(4, 'draft'))
  assert.throws(() => start(6, 'corruption', 5))
  assert.throws(() => start(8, 'plus', 9))
  assert.throws(() => start(8, 'hoot', 3))
})
test('十二张地图和下水道共 215 个节点，逐点行走、跨区、切层', () => {
  let total = 0
  for (const m of Object.values(maps)) {
    for (const node of m.nodes) {
      const s = round(m.id === 13 ? 10 : m.id, ['duck', 'mimic', 'goose', 'adventurer', 'goose'])
      const start = m.id === 3 && node.i >= 11 && node.i <= 14 ? 11 : 0
      const p = s.ps[1]
      place(p, m.nodes[start])
      if (!start && m.id !== 13) spawn(s, p, 1)
      assert.ok(route(m, start, node.i).length)
      wait(s, 0, [p.id, { type: 'walk', i: node.i }])
      for (let i = 0; i < 200 && p.path.length; i++) {
        s.cycle = 0
        wait(s, 100)
      }
      assert.ok(distance(p, node) < 10, m.name + ' ' + node.title + ' ' + p.x + ' ' + p.y)
      total++
    }
  }
  assert.equal(total, 215)
  const s = round(3),
    p = s.ps[1]
  use(s, p, 'trip传送')
  assert.equal(distance(p, maps[3].nodes[11]), 0)
  use(s, p, 'trip传送')
  assert.equal(distance(p, maps[3].nodes[0]), 0)
  const t = round(10)
  use(t, t.ps[1], 'ladder')
  assert.equal(t.ps[1].z, 1)
  use(t, t.ps[1], 'ladder')
  assert.equal(t.ps[1].z, 0)
})
test('82 个职业及模式角色可投影，图标和所有地图存在，地图禁用生效', () => {
  assert.equal(Object.keys(factions).length, 82)
  for (const id of Object.keys(roles)) assert.ok(existsSync('resources/play/roles/' + id + '.png'), id)
  for (const col of colors) assert.ok(existsSync('resources/play/colors/' + col + '.png'))
  for (let i = 1; i <= 13; i++)
    assert.ok(existsSync('resources/detail/maps/' + i + (i >= 4 && i <= 9 ? '.png' : '.webp')))
  for (const [map, blocked] of [
    [3, 'birdwatcher sniper'],
    [6, 'morphling cannibal sniper'],
    [7, 'mimic morphling'],
    [12, 'vulture'],
    [2, 'lost_duckling'],
  ])
    for (const id of blocked.split(' ')) assert.ok(!eligible(map, 'plus').includes(id))
  for (const r of Object.keys(factions).slice(0, 78)) {
    const map = Object.values(maps).find(
      (m) => m.id <= 12 && eligible(m.id, m.id === 9 ? 'corruption' : 'plus').includes(r),
    ).id
    const mate = { dueling_dodos: 'dueling_dodos', carrier: 'parasite', parasite: 'carrier' }[r] || 'goose'
    const s = round(map, [r, mate, 'goose', 'duck', 'goose', 'goose', 'goose', 'goose'])
    assert.equal(driver.view.parse(project(s, 1)).self.role, r)
    assert.equal(project(s, null).self, undefined)
    assert.doesNotThrow(() => wait(s, 80))
  }
})
test('最少及最多席位进入所有模式，轮抽顺序私密，超时自动代选，可从序列化局面恢复', () => {
  for (const [mode, def] of Object.entries(modes))
    for (const n of [def[2] || 4, 12]) {
      let s = start(n, mode, mode === 'corruption' ? 9 : 4)
      if (mode === 'draft') {
        const view = project(s, null)
        assert.deepEqual(view.options, [])
        assert.equal(view.order, undefined)
        assert.equal(s.ps.filter((p) => project(s, p.id).options.length).length, 1)
        assert.equal(s.options.length, 3)
        wait(s, 0)
        for (let i = 0; i < n; i++) wait(s, 15000)
        assert.equal(s.taken.length, n)
      }
      assert.equal(s.phase, 'roam')
      wait(s, 50)
      const copy = JSON.parse(JSON.stringify(s))
      for (const seat of [null, ...s.ps.map((p) => p.id)])
        assert.deepEqual(project(copy, seat), project(s, seat))
      assert.ok(Buffer.byteLength(JSON.stringify(s)) < 512 * 1024)
    }
})
test('成对职业配套出现，禁用项不再抽出，保镖与雇佣杀手同目标', () => {
  const keep = ['carrier', 'parasite', 'goose', 'sheriff', 'detective', 'engineer', 'dueling_dodos']
  const s = start(8, 'plus', 4, {
    neutrals: 2,
    ducks: 2,
    ban: eligible(4, 'plus').filter((r) => !keep.includes(r)),
  })
  assert.equal(s.ps.filter((p) => p.rival).length, 2)
  assert.equal(s.ps.filter((p) => p.link).length, 2)
  const t = round(4, ['bodyguard', 'hitman', 'goose', 'goose', 'goose'])
  assert.equal(t.ps[0].mark, t.ps[1].mark)
  kill(
    s,
    s.ps.find((q) => q.link),
  )
  assert.equal(live(s).filter((p) => p.link).length, 0)
})
test('所有破坏需要逐项小游戏解锁，死鸭也能解锁与触发，非法跨图动作无效', () => {
  for (const m of Object.values(maps).slice(0, 12))
    for (const [name, i] of Object.entries(m.unlock)) {
      const s = round(m.id, ['duck', 'duck', 'goose', 'goose', 'goose', 'goose', 'goose']),
        p = s.ps[0]
      kill(s, p)
      s.next = 0
      p.corrupt = 6
      wait(s, 0, [p.id, { type: 'use', key: 'sab' + name }])
      assert.equal(s.event, undefined)
      place(p, m.nodes[i])
      use(s, p, 'unlock' + i + name)
      finish(s, p)
      use(s, p, 'sab' + name)
      assert.equal(s.event.name, name)
      assert.equal(s.event.critical, danger.includes(name))
      if (m.id === 10) assert.ok(!s.event.critical)
      if (s.event.critical) {
        wait(s, 60001)
        assert.equal(s.phase, 'end')
        assert.ok(s.winners.includes(p.id))
      }
    }
})
test('致命与半致命期间禁铃，遗体报警优先，持续停电跨会议保留', () => {
  for (const [map, ev] of [
    [4, '纵火'],
    [7, '牺牲铃'],
    [3, '穿梭机故障'],
    [11, '关灯'],
    [4, '关灯'],
  ]) {
    const s = round(map),
      [a, b, c] = s.ps
    s.bell = 0
    trigger(s, ev, maps[map].hazards[ev], a)
    kill(s, c, a)
    assert.equal(
      actions(s, b).some((o) => o.key === 'bell'),
      ev === '关灯',
    )
    use(s, b, 'report')
    assert.equal(s.phase, 'talk')
    assert.equal(!!s.event, ev === '关灯')
    resume(s)
    assert.equal(s.bodies.length, 0)
    assert.ok(b.cd > s.t)
  }
})
test('加拿大鹅延迟 1 秒；专业杀手、爆炸、环境除外，专业杀手遗体自动报告', () => {
  const s = round(4, ['duck', 'canadian', 'goose', 'goose', 'goose'])
  kill(s, s.ps[1], s.ps[0])
  wait(s, 999)
  assert.equal(s.phase, 'roam')
  wait(s, 1)
  assert.equal(s.phase, 'talk')
  for (const cause of ['环境', '爆炸']) {
    const a = round(4, ['duck', 'canadian', 'goose', 'goose'])
    kill(a, a.ps[1], a.ps[0], cause)
    assert.ok(!a.auto)
  }
  const a = round(4, ['professional', 'canadian', 'goose', 'goose'])
  kill(a, a.ps[1], a.ps[0])
  assert.ok(!a.auto)
  assert.deepEqual(project(a, 3).field.bodies, [])
  wait(a, 50)
  assert.equal(a.phase, 'talk')
})
test('警长误杀殉职，正义使者一次，保镖挡刀，肉汁有伴免疫，冒险家免环境', () => {
  const s = round(4, ['sheriff', 'goose', 'duck', 'vigilante', 'goose'])
  use(s, s.ps[0], 'attack')
  assert.equal(live(s).length, 3)
  use(s, s.ps[3], 'attack')
  assert.equal(s.ps[3].shots, 0)
  const t = round(4, ['duck', 'bodyguard', 'goose', 'gravy', 'adventurer'])
  const [d, g, q, r, a] = t.ps
  g.mark = q.id
  g.x += 15
  q.x += 31
  kill(t, q, d)
  assert.ok(g.dead && !q.dead)
  assert.equal(kill(t, r, d), false)
  assert.equal(kill(t, a, null, '环境'), false)
})
test('语音与文字按距离、死亡、吞食、会议禁言路由；旁观无私密字段', () => {
  const s = round(4, ['pelican', 'goose', 'goose', 'duck', 'goose', 'goose'])
  const [pel, b, c, d, e, f] = s.ps
  place(f, maps[4].nodes[1])
  assert.ok(gain(s, b, c) > 0)
  assert.equal(gain(s, b, f), 0)
  use(s, pel, 'attack')
  assert.equal(b.stomach, pel.id)
  assert.equal(gain(s, b, pel), 100)
  assert.equal(gain(s, b, c), 0)
  chat(s, b, '腹中')
  assert.equal(pel.chat.length, 1)
  assert.equal(c.chat.length, 0)
  kill(s, pel, d)
  assert.equal(b.stomach, 0)
  assert.equal(gain(s, pel, d), 0)
  kill(s, c, d)
  assert.equal(gain(s, pel, c), 100)
  e.muted = true
  meeting(s, d, '紧急会议')
  assert.equal(voice(s, [1, 2, 3, 4, 5, 6]).rows[4], null)
  chat(s, e, '禁言')
  assert.equal(d.chat.length, 0)
  assert.equal(gain(s, d, f), 100)
  assert.ok(!JSON.stringify(project(s, null)).includes('腹中'))
  const q = round(4, ['pelican', 'goose', 'goose', 'duck', 'goose'])
  use(q, q.ps[0], 'attack')
  meeting(q, q.ps[3], '开会')
  assert.ok(q.ps[1].dead)
})
test('跳过、政治家平票、单票间谍、告密关押、刺客及大祭司', () => {
  const s = round(1, ['spy', 'snitch', 'politician', 'goose', 'falcon', 'pelican', 'goose', 'goose'])
  meeting(s, s.ps[0], '开会')
  s.phase = 'vote'
  wait(s, 0, [5, { type: 'vote', id: 2 }], [6, { type: 'vote', id: 2 }])
  assert.equal(s.ps[4].ballot, null)
  assert.equal(s.ps[5].ballot, null)
  s.ps.forEach((p, i) => (p.ballot = [5, 4, 2, 3, 0, 0, 2, 3][i]))
  tally(s)
  assert.ok(!s.ps[2].dead)
  assert.ok(s.ps[3].jailed)
  assert.match(s.ps[0].note, /猎鹰/)
  const a = round(9, ['high_priest', 'goose', 'goose', 'goose'])
  meeting(a, a.ps[0], '开会')
  a.phase = 'vote'
  a.ps[0].corrupt = 6
  guess(a, a.ps[0], 2, 'sheriff')
  assert.ok(!a.ps[0].dead)
  assert.equal(a.ps[0].corrupt, 0)
  const b = round(4, ['assassin', 'goose', 'goose', 'goose'])
  meeting(b, b.ps[0], '开会')
  b.phase = 'vote'
  guess(b, b.ps[0], 2, 'goose')
  assert.ok(b.ps[1].dead)
  b.t += 500
  guess(b, b.ps[0], 3, 'sheriff')
  assert.ok(b.ps[0].dead)
})
test('中立即时、鹅任务、鸭破坏、最后三人按优先级结算', () => {
  const s = round(4, ['duck', 'pigeon', 'goose', 'goose'])
  s.ps[1].infected = [1, 3, 4]
  s.progress = s.total
  check(s)
  assert.deepEqual(s.winners, [2])
  const q = round(4, ['duck', 'dodo_bird', 'goose', 'goose'])
  meeting(q, q.ps[0], '开会')
  q.ps.forEach((p) => (p.ballot = 2))
  tally(q)
  assert.deepEqual(q.winners, [2])
  for (const done of [true, false]) {
    const t = round(4, ['duck', 'falcon', 'goose', 'goose'])
    kill(t, t.ps[2])
    check(t)
    assert.ok(t.finale)
    trigger(t, '纵火', 1, t.ps[0])
    t.t = t.event.end
    if (done) t.progress = t.total
    check(t)
    assert.deepEqual(t.winners, done ? [3, 4] : [1])
  }
  const a = round(4, ['duck', 'falcon', 'goose', 'goose'])
  kill(a, a.ps[2])
  kill(a, a.ps[3])
  check(a)
  assert.equal(a.phase, 'roam')
  wait(a, 45001)
  assert.deepEqual(a.winners, [2])
})
test('任务点按按宿主收包间隔判定，跨帧和积压同帧均保留有效输入', () => {
  const s = round(), p = s.ps[1]
  p.jobs = [1]
  place(p, maps[4].nodes[1])
  use(s, p, 'job')
  Object.assign(p.puzzle, { kind: 0, sequence: [1, 2, 3, 4] })
  const tap = (n, received) => ({ seat: 2, action: { type: 'tap', n }, received })
  frame(s, { now: 50, inputs: [tap(1, 10)] })
  frame(s, { now: 100, inputs: [tap(9, 69), tap(2, 90)] })
  assert.equal(p.puzzle.step, 2)
  frame(s, { now: 250, inputs: [tap(3, 150), tap(9, 151), tap(4, 220)] })
  assert.equal(p.puzzle, null)
  assert.equal(s.progress, 1)
})
test('幽灵鹅任务、错误输入不生效、六种小游戏服务端完成', () => {
  const s = round(),
    p = s.ps[1]
  kill(s, p)
  for (let i = 1; i <= 6; i++) {
    p.jobs = [i]
    place(p, maps[4].nodes[i])
    use(s, p, 'job')
    if (![2, 5].includes(p.puzzle.kind)) {
      solve(s, p, p.puzzle.sequence[0] === 9 ? 8 : 9)
      assert.equal(p.puzzle.step, 0)
    }
    finish(s, p)
    assert.equal(s.progress, i)
  }
  const before = pos(p)
  wait(s, 0, [2, { type: 'move', x: 999, y: 0 }], [2, { type: 'use', key: 'attack1' }])
  wait(s, 100)
  assert.deepEqual(pos(p), before)
  wait(s, 0, [2, { type: 'move', x: 1, y: 0 }])
  wait(s, 500)
  const stopped = pos(p)
  wait(s, 500)
  assert.deepEqual(pos(p), stopped)
})
test('血港夜晚 20 秒匿名禁铃；圣徒免疫，腐化猎手拾取充能', () => {
  const s = round(9, ['high_priest', 'saint', 'demon_hunter', 'goose', 'goose', 'goose'])
  s.bell = 0
  s.cycle = 60000
  assert.ok(night(s))
  assert.ok(
    project(s, 2)
      .field.units.filter((q) => !q.me)
      .every((q) => q.id === 0 && q.color === 'demon'),
  )
  assert.ok(project(s, 1).field.units.every((q) => q.id))
  assert.ok(!actions(s, s.ps[1]).some((a) => a.key === 'bell'))
  s.cycle += 20000
  s.ps[1].corrupt = 3
  s.ps[3].corrupt = 3
  assert.ok(actions(s, s.ps[1]).some((a) => a.key === 'bell'))
  assert.ok(!actions(s, s.ps[3]).some((a) => a.key === 'bell'))
  place(s.ps[2], maps[9].nodes[3])
  s.tokens = [pos(s.ps[2])]
  wait(s, 10)
  assert.equal(s.ps[2].shots, 1)
})
test('猎鹅减时、霸王餐起手、万圣节转化、小队和猫头鹰目标', () => {
  const s = round()
  s.mode = 'hunt'
  s.limit = 180000
  for (const p of [s.ps[1], s.ps[2]]) {
    if (p.id === 3) kill(s, p)
    const i = p.jobs[0]
    place(p, maps[4].nodes[i])
    use(s, p, 'job')
    finish(s, p)
  }
  assert.equal(s.limit, 175000)
  assert.ok(!actions(s, s.ps[0]).some((a) => a.key === 'bell' || a.group === 'sab'))
  const t = start(8, 'dine')
  assert.ok(t.ps.filter((p) => p.team === '红队').every((p) => p.cd === 45000))
  for (const monster of monsters) {
    const h = start(8, 'trick', 4, { monster })
    const villager = h.ps.find((p) => p.team === '村民')
    convert(h, villager)
    assert.equal(villager.role, 'thrall')
    kill(
      h,
      h.ps.find((p) => p.role === monster),
    )
    check(h)
    assert.equal(h.phase, 'end')
  }
  const a = start(8, 'chicken')
  for (const p of a.ps.slice()) if (p.team !== a.ps[0].team) kill(a, p)
  check(a)
  assert.ok(a.winners.includes(1))
  const o = start(6, 'hoot')
  o.progress = o.total
  check(o)
  assert.equal(o.winners.length, 4)
})
test('地图破坏取物、下水道修复、喂古神及嘉年华升级兔子', () => {
  for (const [id, name] of [
    [6, '喂古神'],
    [7, '喂古神'],
    [8, '纵火'],
    [10, '断电话'],
  ]) {
    const s = round(id),
      m = maps[id]
    trigger(s, name, m.hazards[name], s.ps[0])
    for (let a = 0; a < 3 && s.event; a++) {
      let p = s.ps[a + 1]
      if (id !== 10) {
        place(p, m.nodes[(m.tools.食物 || m.tools.取水)[0]])
        use(s, p, 'fix')
      }
      place(p, maps[id === 10 ? 13 : id].nodes[s.event.node])
      use(s, p, 'fix')
      finish(s, p)
    }
    assert.equal(s.event, null)
  }
  const s = round(11)
  s.ps[0].tickets = 6
  trigger(s, '抓兔子', 3, s.ps[0], true)
  const id = s.event.rabbit
  assert.ok(id)
  s.t = s.event.end
  check(s)
  assert.deepEqual(s.winners, [1, id])
})
test('打包 worker 的流式入口返回可恢复局面、全投影和独立语音矩阵', async () => {
  const result = await build({
    entryPoints: ['worker.js'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    minify: true,
  })
  globalThis.nanInput = { op: 'stream' }
  try {
    await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'))
    const seats = [1, 2, 3, 4],
      line = (state) => globalThis.nanFrame({ op: 'frame', seats, now: 200, inputs: [], state })
    const s = driver.setup({ seats })
    assert.deepEqual(line(s).out, {})
    const active = start(4)
    const a = line(active)
    assert.equal(a.views.length, 5)
    assert.equal(a.voice.rows.length, 4)
    assert.deepEqual(a.views, line(JSON.parse(JSON.stringify(a.state))).views)
    assert.ok(Buffer.byteLength(JSON.stringify(a)) < 2 * 1024 * 1024)
  } finally {
    delete globalThis.nanInput
    delete globalThis.nanFrame
  }
})
test('倒计时和残局，恋人、复仇、追踪、炸弹转手、吞食加拿大鹅', () => {
  const s = round(4, ['duck', 'pelican', 'canadian', 'goose', 'goose', 'goose'])
  use(s, s.ps[1], targetKey(s, s.ps[1], 'attack', 3))
  assert.ok(s.ps[2].stomach)
  wait(s, 1000)
  assert.equal(s.phase, 'talk')
  assert.ok(s.ps[2].dead)
  const t = round(4, ['demolitionist', 'goose', 'canadian', 'goose', 'goose', 'goose'])
  use(t, t.ps[0], 'attack')
  const end = t.ps[1].bomb
  use(t, t.ps[1], targetKey(t, t.ps[1], 'pass', 3))
  assert.equal(t.ps[2].bomb, end)
  wait(t, 12001)
  assert.ok(t.ps[2].dead)
  assert.ok(!t.auto)
  const a = round(4, ['duck', 'lover_goose', 'goose', 'goose', 'goose', 'falcon'])
  for (const p of a.ps) if (!p.love && p.role !== 'falcon') kill(a, p)
  check(a)
  assert.equal(a.winners.length, 2)
  const b = round(4, ['duck', 'avenger', 'goose', 'goose', 'goose'])
  kill(b, b.ps[3], b.ps[0])
  assert.ok(actions(b, b.ps[1]).some((a) => a.key.startsWith('attack')))
  wait(b, 10001)
  assert.ok(!actions(b, b.ps[1]).some((a) => a.key.startsWith('attack')))
})
test('共生和心灵单线私聊不可被附近玩家窃听，死亡撤权', () => {
  for (const rs of [
    ['carrier', 'parasite'],
    ['esper', 'goose'],
  ]) {
    const s = round(4, [...rs, 'goose', 'goose', 'goose', 'goose'])
    const [p, q, o] = s.ps
    if (p.role === 'esper') {
      use(s, p, 'attack')
      use(s, p, 'mind')
    } else use(s, p, 'private')
    chat(s, p, '单线')
    assert.equal(q.chat.length, 1)
    assert.equal(o.chat.length, 0)
    assert.equal(gain(s, p, o), 0)
    kill(s, p)
    assert.equal(gain(s, p, o), 0)
  }
})
test('延迟动作、错误席位、非法按钮、投票重放及无效输入不改变其他席位', () => {
  const s = round(),
    p = s.ps[1]
  const dest = pos(p)
  frame(s, {
    now: 5000,
    inputs: [
      null,
      { received: 0, seat: 2, action: { type: 'move', x: 1, y: 0 } },
      { received: 5000, seat: 99, action: { type: 'walk', i: 1 } },
      { seat: 2, received: 5000, action: { type: 'use', key: 'sab纵火' } },
    ],
  })
  assert.deepEqual(pos(p), dest)
  assert.equal(s.event, undefined)
  meeting(s, p, '会议')
  s.phase = 'vote'
  wait(s, 0, [2, { type: 'vote', id: 1 }], [2, { type: 'vote', id: 3 }])
  assert.equal(p.ballot, 1)
  assert.equal(project(s, 3).self.ballot, null)
  assert.equal(project(s, null).roster[1].ballot, undefined)
})
test('地图设施、隐身和特定角色动作在规则侧限制', () => {
  const s = round(4, ['silencer', 'mime', 'engineer', 'goose', 'goose', 'goose', 'goose'])
  const q = s.ps[2]
  place(q, maps[4].nodes[5])
  place(s.ps[4], q)
  use(s, q, 'hide')
  assert.ok(!project(s, 5).field.units.some((u) => u.id === q.id))
  use(s, s.ps[4], 'flush')
  assert.equal(distance(q, maps[4].nodes[7]), 0)
  const a = round(3, ['silencer', 'mime', 'engineer', 'goose', 'goose', 'goose', 'goose'])
  for (const p of a.ps.slice(0, 3)) place(p, maps[3].nodes[7])
  assert.deepEqual(
    a.ps.slice(0, 3).map((p) => actions(a, p).some((k) => k.key === 'vent')),
    [false, false, true],
  )
  const f = round(8)
  place(f.ps[2], maps[8].nodes[3])
  for (let i = 0; i < 21; i++) wait(f, 500)
  assert.equal(distance(f.ps[2], maps[8].nodes[4]), 0)
  const t = round(10)
  trigger(t, '感染', 4, t.ps[0])
  place(t.ps[0], maps[10].nodes[4])
  use(t, t.ps[0], 'toilet')
  assert.equal(t.ps[0].z, 1)
  const b = round(7)
  trigger(b, '牺牲铃', 4, b.ps[0])
  wait(b, 35000)
  assert.equal(b.phase, 'talk')
  b.ps.forEach((p) => (p.ballot = 0))
  tally(b)
  assert.equal(live(b).length, 5)
  assert.ok(!b.ps[0].dead)
})
test('权限与资源分级校验，兼容声明不依赖个人存档', () => {
  const c = JSON.parse(readFileSync('compatibility.json', 'utf8'))
  assert.equal(c.saveSchema, 1)
  assert.deepEqual(c.reads, [1])
  assert.equal(driver.min, 4)
  assert.equal(driver.max, 12)
  assert.equal(JSON.parse(readFileSync('game.json', 'utf8')).id, 'goose-goose-duck')
})
test('全部主图及下水道每一对地点互通，保留殖民地跨区隔离，行走路径不切墙或穿家具', () => {
  let total = 0
  for (const m of Object.values(maps)) {
    assert.ok(existsSync('resources/play/scenes/' + m.id + '.png'))
    assert.ok(m.solids.length > 0)
    for (const to of m.nodes) {
      assert.equal(nearest({ map: m.id }, to).i, to.i)
      assert.ok(floor(m, to, 6), m.name + to.title)
      for (const from of m.nodes) {
        if (from === to) continue
        const path = route(m, from, to.i)
        if (m.id === 3 && [11, 12, 13, 14].includes(from.i) !== [11, 12, 13, 14].includes(to.i)) {
          assert.deepEqual(path, [])
          continue
        }
        const key = m.name + ' ' + from.title + ' → ' + to.title
        assert.ok(path.length, key)
        let a = from
        for (const b of path) {
          assert.ok(stepClear(m, a, b), key)
          const d = distance(a, b)
          for (let u = 0; u < d; u += 0.5)
            assert.ok(floor(m, { x: a.x + ((b.x - a.x) * u) / d, y: a.y + ((b.y - a.y) * u) / d }, 6), key)
          a = b
        }
        assert.equal(distance(a, to), 0, key)
        total++
      }
    }
  }
  assert.equal(total, 3374)
})
test('十二席均落在地面且出生点各异，桌子挡路但不挡视线，实体墙挡交互', () => {
  for (let id = 1; id <= 12; id++) {
    const s = round(id, ['duck', ...Array(11).fill('goose')]),
      m = maps[id]
    const seen = new Set()
    for (const [i, p] of s.ps.entries()) {
      spawn(s, p, i)
      assert.ok(floor(m, p, 6) && route(m, p, 0).length, m.name)
      seen.add(p.x + ',' + p.y)
    }
    assert.equal(seen.size, 12, m.name)
  }
  const s = round(),
    p = s.ps[1],
    m = maps[4]
  place(p, { x: 658, y: 512, z: 0 })
  assert.ok(sight(m, p, m.nodes[0]))
  assert.equal(stepClear(m, p, m.nodes[0]), false)
  wait(s, 0, [2, { type: 'move', x: 0, y: -1 }])
  wait(s, 350)
  assert.ok(p.y > 496 && floor(m, p, 6))
  const below = { x: 658, y: 540, z: 0 }
  assert.ok(floor(m, below, 6))
  assert.ok(distance(below, p) < 49 && !sight(m, p, below))
  const wall = { x: 974, y: 210, z: 0 }
  assert.ok(floor(m, wall, 6) && distance(wall, m.nodes[5]) < 49)
  assert.equal(at(s, wall, 5), false)
  assert.ok(!floor(m, { x: 660, y: 470 }, 0))
  assert.ok(!floor(m, { x: 540, y: 300 }, 0) && !floor(m, { x: 1090, y: 345 }, 0))
})
test('投毒和纵火的解锁与修复地点独立，先排水再注水，修复后解除禁铃', () => {
  const s = round(),
    [duck, p] = s.ps,
    m = maps[4]
  s.next = 0
  s.bell = 0
  place(duck, m.nodes[16])
  use(s, duck, 'unlock16投毒')
  finish(s, duck)
  use(s, duck, 'sab投毒')
  assert.equal(s.event.node, 21)
  assert.equal(s.event.end - s.t, 60000)
  assert.ok(!actions(s, p).some((a) => a.key === 'bell'))
  place(p, m.nodes[21])
  use(s, p, 'fix21')
  assert.equal(p.puzzle.kind, 7)
  solve(s, p, 1)
  assert.equal(p.puzzle.step, 0)
  solve(s, p, 2)
  assert.ok(s.event)
  solve(s, p, 1)
  assert.equal(s.event, null)
  place(p, m.nodes[0])
  assert.ok(actions(s, p).some((a) => a.key === 'bell'))
  place(duck, m.nodes[15])
  use(s, duck, 'unlock15纵火')
  finish(s, duck)
  s.next = 0
  use(s, duck, 'sab纵火')
  assert.equal(s.event.node, 1)
  place(p, m.nodes[1])
  use(s, p, 'fix1')
  assert.equal(p.puzzle.key, '灭火')
  finish(s, p)
  assert.equal(s.event, null)
})
test('断桥与吊灯在警告结束才会伤人、封路，到次轮解除，冒险家免伤', () => {
  for (const [map, name] of [
    [4, '吊灯'],
    [6, '南桥坍塌'],
    [6, '中桥坍塌'],
    [6, '西桥坍塌'],
  ]) {
    const s = round(map, ['duck', 'goose', 'adventurer', 'goose', 'goose', 'goose'])
    const m = maps[map],
      i = m.hazards[name],
      q = m.nodes[i]
    assert.ok(inHazard(m, i, q))
    place(s.ps[1], q)
    place(s.ps[2], q)
    trigger(s, name, i, s.ps[0])
    s.t = s.event.end - 1
    tickMap(s, 1)
    assert.ok(!s.ps[1].dead)
    s.t++
    tickMap(s, 1)
    assert.ok(s.ps[1].dead && !s.ps[2].dead)
    assert.deepEqual(s.blocked, [i])
    assert.ok(floor(area(s), s.ps[2], 6), name + '幸存者可以离开')
    assert.ok(!floor(area(s), q), name + '不能手动穿过废墟')
    assert.equal(route(m, 0, i, s.blocked).length, 0)
    meeting(s, s.ps[3], '紧急会议')
    resume(s)
    assert.equal(s.blocked.length, 0)
  }
})
test('巨兽预警指向目标楼，苍鹰靠热线充能，地陷附近遗体不会残留', () => {
  const s = round(12, ['duck', 'goose', 'hawk', 'goose', 'goose', 'goose']),
    m = maps[12]
  s.cycle = 7090
  tickMap(s, 20)
  assert.equal(s.warning.i, 10)
  assert.equal(s.ray, null)
  const [duck, goose, hawk, victim] = s.ps
  place(goose, m.nodes[10])
  place(hawk, m.nodes[10])
  s.cycle = 12499
  const before = vision(s, hawk)
  wait(s, 100)
  assert.ok(s.ray && goose.dead && !hawk.dead && vision(s, hawk) > before)
  assert.equal(s.bodies.length, 0)
  place(victim, m.nodes[7])
  kill(s, victim, duck)
  assert.equal(s.bodies.length, 0)
})
test('声音快捷操作只改变自己的发话或收听权限，不会删除聊天内容', () => {
  const s = round(),
    seats = [1, 2, 3, 4, 5, 6]
  wait(
    s,
    50,
    [1, { type: 'sound', channel: 'mic', off: true }],
    [2, { type: 'sound', channel: 'phones', off: true }],
  )
  const mix = voice(s, seats).rows
  assert.equal(mix[0], null)
  assert.equal(mix[2][1], 0)
  assert.ok(mix[2][0] > 0)
  chat(s, s.ps[0], '测试')
  assert.equal(s.ps[1].chat.at(-1).text, '测试')
})

test('隔墙靠近隐藏遗体不能自动报警，同侧靠近才开始会议', () => {
  const s = round(4, ['professional', 'goose', 'goose', 'goose', 'goose', 'goose'])
  const [duck, victim, observer] = s.ps
  place(victim, { x: 658, y: 512, z: 0 })
  place(observer, { x: 658, y: 540, z: 0 })
  kill(s, victim, duck)
  wait(s, 120)
  assert.equal(s.phase, 'roam')
  place(observer, { x: 672, y: 511, z: 0 })
  wait(s, 120)
  assert.equal(s.phase, 'talk')
})
test('12席模拟延迟、反向、松键和停包，客户端短预测不穿墙、不改变裁定坐标', async () => {
  const { lead } = await import('./motion.js')
  const m = maps[4],
    s = round(4, ['duck', 'duck', 'duck', ...Array(9).fill('goose')])
  const p = s.ps[3]
  place(p, { x: 658, y: 512, z: 0 })
  const self = project(s, p.id).self
  const before = { ...self }
  const intent = { x: 1, y: 0, seen: 100, since: 100 }
  assert.ok(lead(m, self, intent, 116).x > self.x)
  assert.ok(lead(m, self, { ...intent, x: -1 }, 160).x < self.x)
  assert.equal(lead(m, self, null, 160), self)
  assert.equal(lead(m, self, intent, 290), self)
  assert.deepEqual(self, before)
  const byTable = { ...self, y: 505 }
  const q = lead(m, byTable, { ...intent, x: 0, y: -1 }, 200)
  assert.ok(floor(m, q, 6) && q.y > 496)
  const inputs = (x, received) =>
    s.ps.map((p) => ({ seat: p.id, received, action: { type: 'move', x, y: 0 } }))
  frame(s, { now: 140, inputs: inputs(1, 0) })
  frame(s, { now: 200, inputs: inputs(-1, 60) })
  const right = p.x
  frame(s, { now: 260, inputs: inputs(0, 120) })
  assert.ok(p.x < right)
  const stop = p.x
  frame(s, { now: 700, inputs: inputs(1, 100) })
  frame(s, { now: 750, inputs: [] })
  assert.equal(p.x, stop)
  frame(s, { now: 800, inputs: inputs(1, 760) })
  frame(s, { now: 1200, inputs: [] })
  const idle = p.x
  frame(s, { now: 1350, inputs: [] })
  assert.equal(p.x, idle)
})
test('鹈鹕按腹外人数进入残局，吞下最后一人立即结算，遇害则释放并解除倒计时', () => {
  const make = () => round(4, ['pelican', 'duck', 'goose', 'goose'])
  const eat = (s, i) => {
    s.ps[0].cd = 0
    use(s, s.ps[0], targetKey(s, s.ps[0], 'attack', i + 1))
    assert.equal(s.ps[i].stomach, 1)
    return wait(s, 50)
  }
  const a = make()
  eat(a, 1)
  assert.equal(a.finalist, 1)
  const end = a.finale
  assert.ok(end > a.t)
  eat(a, 2)
  assert.equal(a.finale, end)
  assert.deepEqual(eat(a, 3).scores, [1, 0, 0, 0])
  assert.equal(a.phase, 'end')
  assert.equal(live(a).length, 4)

  const b = make()
  eat(b, 2)
  kill(b, b.ps[0], b.ps[1])
  check(b)
  assert.equal(b.ps[2].stomach, 0)
  assert.ok(!b.ps[2].dead)
  assert.equal(b.finale, 0)
  assert.equal(b.phase, 'roam')

  const c = round(4, ['pelican', 'duck', 'goose', 'falcon', 'goose'])
  eat(c, 3)
  assert.ok(!c.finale)
  eat(c, 4)
  assert.equal(c.finalist, 1)
  assert.deepEqual(wait(c, 45001).scores, [1, 0, 0, 0, 0])
})
test('剑士和目标同点时仍斩中目标及近处玩家，范围边界与其他楼层安全', () => {
  const s = round(4, ['swordsman', 'goose', 'goose', 'goose', 'goose'])
  const [attacker, target, near, edge, below] = s.ps
  near.x += 22
  edge.x += 23
  below.z = 1
  assert.equal(distance(attacker, target), 0)
  use(s, attacker, targetKey(s, attacker, 'attack', target.id))
  assert.ok(target.dead && near.dead)
  assert.ok(!attacker.dead && !edge.dead && !below.dead)
  assert.equal(attacker.cd, s.t + s.kill * 2000)
})

test('规则书第 2 页 §1.3，鸭均势先于恋人，恋人先于猎鹰倒计时', () => {
  function endgame() {
    const s = round(4, ['lover_goose', 'duck', 'duck', 'falcon'])
    s.ps.forEach((p, i) => (p.love = [2, 1, 0, 0][i]))
    check(s)
    assert.equal(s.phase, 'roam')
    return s
  }
  const parity = endgame()
  kill(parity, parity.ps[3])
  check(parity)
  assert.deepEqual(parity.winners, [2, 3])
  assert.match(parity.reason, /均势/)

  const couple = endgame()
  kill(couple, couple.ps[2])
  check(couple)
  assert.deepEqual(couple.winners, [1, 2])
  assert.match(couple.reason, /恋人/)

  const tasks = endgame()
  kill(tasks, tasks.ps[3])
  tasks.progress = tasks.total
  check(tasks)
  assert.deepEqual(tasks.winners, [1])
})
test('复仇者需看见谋杀，隔墙或关灯时不会泄露，靠近新遗体仍能触发', () => {
  for (const wall of [true, false]) {
    const s = round(4, ['duck', 'goose', 'avenger', 'goose', 'goose'])
    const [duck, victim, avenger] = s.ps
    const a = { x: 56, y: 212, z: 0 }
    place(duck, a)
    place(victim, a)
    place(avenger, wall ? { x: 96, y: 312, z: 0 } : { x: 56, y: 120, z: 0 })
    if (!wall) trigger(s, '关灯', 1, duck)
    assert.ok(distance(avenger, victim) < 145)
    assert.ok(wall ? !sight(maps[4], avenger, victim) : distance(avenger, victim) > vision(s, avenger))
    avenger.cd = 5000
    kill(s, victim, duck)
    assert.equal(avenger.cd, 5000)
    assert.ok(!avenger.revenge)
    place(avenger, a)
    wait(s, 100)
    assert.ok(avenger.revenge > s.t)
    use(s, avenger, targetKey(s, avenger, 'attack', duck.id))
    assert.equal(avenger.revenge, 0)
    assert.ok(duck.dead)
  }
})

test('复仇者不会从自己的击杀或重复遇见的多具遗体恢复技能', () => {
  const s = round(4, ['duck', 'goose', 'avenger', 'goose', 'goose', 'goose', 'goose'])
  const [duck, a, avenger, b, c] = s.ps
  kill(s, a, duck)
  kill(s, b, duck)
  assert.ok(avenger.revenge)
  use(s, avenger, targetKey(s, avenger, 'attack', c.id))
  wait(s, 250)
  assert.ok(c.dead)
  assert.equal(avenger.revenge, 0)
  assert.ok(avenger.cd > s.t)
})
test('目标编号按观察者隔离，变装和匿名后旧攻击、技能和传弹失效', () => {
  const s = round(4, ['sheriff', 'morphling', 'goose', 'detective', 'sheriff', 'goose'])
  const [viewer, impostor, original, detective, other] = s.ps
  viewer.bomb = 10000
  place(original, maps[4].nodes[1])
  const aimed = () => [
    targetKey(s, viewer, 'attack', 2),
    targetKey(s, viewer, 'pass', 2),
    targetKey(s, detective, 'skill', 2),
  ]
  const [hit, pass, skill] = aimed()
  assert.notEqual(hit, targetKey(s, other, 'attack', 2))
  assert.ok(!JSON.stringify(project(s, 1)).includes(viewer.targetSeed))
  assert.equal(hit, targetKey(structuredClone(s), viewer, 'attack', 2))
  impostor.mask = original.id
  impostor.maskEnd = 5000
  const disguise = targetKey(s, viewer, 'attack', 3)
  assert.notEqual(hit, disguise)
  assert.notEqual(pass, targetKey(s, viewer, 'pass', 3))
  assert.notEqual(skill, targetKey(s, detective, 'skill', 3))
  wait(
    s,
    50,
    [1, { type: 'use', key: hit }],
    [1, { type: 'use', key: pass }],
    [4, { type: 'use', key: skill }],
  )
  assert.ok(!impostor.dead && !impostor.bomb && !detective.check)
  trigger(s, '浓雾', 1, impostor)
  const field = project(s, viewer.id).field
  assert.ok(field.units.filter((q) => !q.me).every((q) => q.id === 0 && q.color === 'light_gray'))
  assert.ok(field.actions.every((a) => a.key !== disguise))
  const attacks = field.actions.filter((a) => a.group === 'attack')
  assert.equal(new Set(attacks.map((a) => a.key)).size, attacks.length)
  assert.ok(attacks.length > 1 && attacks.every((a) => a.label.endsWith('匿名')))
  s.event = null
  wait(s, 50, [1, { type: 'use', key: targetKey(s, viewer, 'attack', 3) }])
  assert.ok(impostor.dead && !original.dead)
})

test('血港昼夜切换后匿名目标不会沿用白天或上个夜晚的操作编号', () => {
  const s = round(9, ['sheriff', 'duck', 'goose', 'goose'])
  const keys = () =>
    project(s, 1)
      .field.actions.filter((a) => a.group === 'attack')
      .map((a) => a.key)
  const day = keys()
  s.cycle = 60000
  const firstNight = keys()
  assert.equal(day.length, 3)
  assert.ok(firstNight.length === 3 && firstNight.every((k) => !day.includes(k)))
  s.cycle = 140000
  assert.ok(keys().every((k) => !firstNight.includes(k)))
})
test('逐个关门，门槛可脱离，随机锁门只隔离选中的建筑，井盖不受地面锁影响', () => {
  for (const id of [4, 5, 6, 7, 8, 10, 12]) {
    const base = maps[id]
    for (const node of id === 10 ? [1, 2, 3, 4, 5, 6, 7, 8] : [base.hazards.锁门]) {
      const state = { map: id, event: { name: id === 10 ? '随机锁门' : '锁门', node } }
      const m = area(state)
      assert.ok(m.doors.length)
      assert.equal(area(state, 1), maps[13])
      for (const [[x, y], [a, b]] of m.doors) {
        const p = { x: (x + a) / 2, y: (y + b) / 2, z: 0 }
        assert.ok(floor(base, p, 6) && !floor(m, p))
        const exit = safeFooting(base, m, p)
        assert.ok(exit && floor(m, exit, 6) && stepClear(base, p, exit))
      }
      if (id !== 8) {
        const reachable = base.nodes.filter((n) => route(m, node, n.i).length)
        assert.deepEqual(
          reachable.map((n) => n.i),
          [node],
          base.name,
        )
      }
      if (id === 10) assert.ok(route(m, 0, 9).length)
    }
  }
})
test('庄园关门时取消穿门路径，贴墙滑行，观察设施不能让攻击穿过锁门', () => {
  const s = round(),
    [duck, p, q] = s.ps
  const a = { x: 689, y: 584, z: 0 },
    b = { x: 689, y: 615, z: 0 }
  place(duck, a)
  place(p, b)
  place(q, { x: 689, y: 598, z: 0 })
  duck.path = route(maps[4], duck, 10)
  assert.ok(duck.path.length)
  trigger(s, '锁门', 10, duck)
  const level = area(s)
  assert.deepEqual(duck.path, [])
  assert.ok(floor(level, q, 6))
  assert.ok(!sight(level, a, b) && sight(maps[4], a, b))
  const next = slide(level, a, 6, 21)
  assert.equal(next.x, 695)
  assert.ok(next.y > a.y && next.y < 598 && floor(level, next, 6))
  assert.ok(!stepClear(level, a, { ...a, z: 1 }))
  duck.scope = s.t + 5000
  assert.ok(!actions(s, duck).some((o) => o.group === 'attack' && o.label.endsWith('2号')))
  s.t = s.event.end
  tickMap(s, 1)
  assert.equal(area(s), maps[4])
  assert.ok(actions(s, duck).some((o) => o.group === 'attack' && o.label.endsWith('2号')))
})
test('沙地禁忌通道和魔镜的通行权限，内外开锁只移除对应门', () => {
  const s = round(8, ['duck', 'goose', 'pigeon', 'mimic', 'street_urchin', 'goose'])
  const [duck, p, pigeon, mimic, urchin] = s.ps
  for (const q of [duck, p, pigeon, mimic, urchin]) {
    const m = area(s, 0, q)
    const cut = m.nodes.filter((n) => !route(m, 0, n.i).length).map((n) => n.i)
    assert.deepEqual(cut, [p, urchin].includes(q) ? [16, 17] : [])
  }
  trigger(s, '锁门', 7, duck)
  const start = area(s).doors.length
  const outside = { x: 236, y: 398, z: 0 },
    inside = { x: 236, y: 370, z: 0 }
  place(p, inside)
  assert.ok(!actions(s, p).some((o) => o.key === 'unbolt'))
  place(p, outside)
  use(s, p, 'unbolt')
  finish(s, p)
  assert.equal(area(s).doors.length, start - 1)
  assert.ok(sight(area(s), outside, inside))
  assert.deepEqual(area(project(s, p.id)).doors, area(s).doors)
  place(urchin, { x: 273, y: 323, z: 0 })
  assert.ok(floor(area(s), urchin, 6))
  use(s, urchin, 'lockpick')
  assert.equal(area(s).doors.length, start - 2)
})
test('沿移动机关实际路径逐段扫过，预警期、车后、地下层及冒险家安全', () => {
  for (const [id, key] of [
    [6, '滚石'],
    [10, '校车'],
    [11, '失控列车'],
  ]) {
    const s = round(id, ['duck', 'goose', 'adventurer', 'goose', 'goose', 'goose'])
    const [duck, victim, hero, late, lower, end] = s.ps
    const line = tracks[key],
      m = maps[id]
    for (let d = 0; d < line.length; d++) assert.ok(floor(m, along(line, d), 6), key)
    const spot = (u) => ({ ...along(line, line.length * u), z: 0 })
    for (const q of [victim, hero]) place(q, spot(0.21))
    if (id === 10) place(lower, { ...spot(0.21), z: 1 })
    place(late, m.nodes[2])
    place(end, spot(0.82))
    trigger(s, key, m.hazards[key], duck)
    const start = s.t,
      duration = s.event.end - start
    s.t = start + duration * 0.25
    tickMap(s, 1)
    assert.ok(!victim.dead)
    s.t = start + duration * 0.66
    tickMap(s, 1)
    assert.ok(victim.dead && !hero.dead && !end.dead, key)
    if (id === 10) assert.ok(!lower.dead)
    place(late, spot(0.21))
    s.t = s.event.end
    tickMap(s, 1)
    assert.ok(!late.dead && end.dead && !s.event, key)
  }
})
test('气闸、地陷与巨兽的预警和命中使用同一组边界', () => {
  for (const id of [1, 2, 12]) {
    const s = round(id),
      m = maps[id],
      key = id === 12 ? '地陷' : '气闸'
    const zones = dangerAreas(m, key, m.hazards[key])
    const targets = id === 12 ? m.tools.地陷 : [14]
    assert.equal(zones.length, targets.length)
    targets.forEach((n, k) => {
      assert.ok(insideDanger(zones, m.nodes[n]))
      place(s.ps[k + 1], m.nodes[n])
    })
    trigger(s, key, m.hazards[key], s.ps[0])
    s.t = s.event.end
    tickMap(s, 1)
    assert.ok(targets.every((_, k) => s.ps[k + 1].dead))
    assert.ok(!s.ps[0].dead && !s.bodies.length)
  }
  for (const i of [10, 8, 12, 13, 3]) {
    const zones = dangerAreas(maps[12], '热线', i)
    assert.ok(zones[0].vertices && insideDanger(zones, maps[12].nodes[i]))
  }
})
test('牺牲铃由鹅捡起，鸭触碰直接传走，中立不能解除', () => {
  for (const id of [7, 8, 9]) {
    const s = round(id, ['duck', 'goose', 'dodo', 'goose', 'goose', 'goose'])
    const [duck, goose, dodo] = s.ps
    trigger(s, '牺牲铃', 0, duck)
    const n = maps[id].nodes[s.event.node]
    for (const p of [duck, goose, dodo]) place(p, n)
    tickMap(s, 1)
    assert.ok(distance(n, duck) > 100 && s.event)
    assert.ok(!actions(s, dodo).some((o) => o.label === '拾取铃铛'))
    use(s, goose, 'fix')
    assert.equal(s.event, null)
  }
})
test('泉镇开会不会清除感染，修好地下对应点后才解锁', () => {
  const s = round(10),
    [duck, p] = s.ps
  trigger(s, '随机锁门', 3, duck)
  const node = s.event.node
  meeting(s, p, '紧急会议')
  resume(s)
  assert.ok(s.event?.lower && area(s).doors.length)
  place(p, maps[10].nodes[node])
  assert.ok(!actions(s, p).some((o) => o.key.startsWith('fix')))
  place(p, maps[13].nodes[node])
  use(s, p, 'fix')
  finish(s, p)
  assert.equal(area(s), maps[10])
})
test('忍者只在两条禁忌通道加速冷却，渡船不能点按跳过候船', () => {
  for (const [id, other, pass] of [
    [6, 16, 17],
    [8, 17, 16],
  ]) {
    const s = round(id, ['ninja', 'goose', 'goose', 'goose', 'goose', 'goose'])
    const p = s.ps[0]
    p.cd = 10000
    place(p, maps[id].nodes[other])
    wait(s, 200)
    assert.equal(p.cd, 10000)
    place(p, maps[id].nodes[pass])
    wait(s, 200)
    assert.equal(p.cd, 9600)
    if (id === 8) {
      place(p, maps[id].nodes[3])
      assert.ok(!actions(s, p).some((o) => o.key === 'trip渡船'))
      wait(s, 100)
      assert.ok(!p.ride && p.departure > s.t)
    }
  }
})

test('门锁和坍塌时短预测继续使用实际障碍，预测点不能落在门后', async () => {
  const { lead } = await import('./motion.js')
  const s = round(4),
    p = s.ps[1]
  place(p, { x: 689, y: 584, z: 0 })
  trigger(s, '锁门', 10, s.ps[0])
  const v = project(s, p.id),
    self = v.self
  assert.ok(self.steer)
  const future = lead(area(v, 0, self), self, { x: 0, y: 1, seen: 100, since: 100 }, 200)
  assert.ok(future.y > self.y && future.y < 598 && floor(area(s), future, 6))
  s.event = null
  s.blocked = [10]
  const v2 = project(s, p.id)
  assert.ok(v2.self.steer && !floor(area(v2), maps[4].nodes[10], 6))
  const town = round(8),
    g = project(town, 2)
  assert.ok(g.self.steer && !floor(area(g, 0, g.self), maps[8].nodes[16]))
})

test('殖民地穿梭机离站后不能在站台被刀，限时迷宫救出乘客或超时全舱遇难', () => {
  for (const repair of [true, false]) {
    const s = round(3),
      [duck, p, q, helper] = s.ps,
      m = maps[3]
    for (const a of [duck, p, q]) place(a, m.nodes[9])
    for (const a of [p, q]) {
      a.path = route(m, a, 0)
      use(s, a, 'trip穿梭机')
      assert.ok(a.ride && !a.path.length)
    }
    assert.ok(!actions(s, duck).some((o) => o.group === 'attack'))
    trigger(s, '穿梭机故障', 13, duck)
    wait(s, 4000)
    assert.ok(p.ride && q.ride)
    if (repair) {
      place(helper, m.nodes[13])
      use(s, helper, 'fix')
      assert.equal(helper.puzzle.kind, 6)
      finish(s, helper)
      wait(s, 50)
      assert.ok([p, q].every((a) => !a.ride && !a.dead && !distance(a, m.nodes[13])))
    } else {
      s.t = s.event.end
      tickMap(s, 1)
      assert.ok(p.dead && q.dead && !duck.dead && !s.bodies.length)
    }
  }
})
test('喂古神只携带一份，其他玩家修复后不将食物带入下一次破坏', () => {
  for (const id of [6, 7]) {
    const s = round(id),
      [duck, p] = s.ps,
      m = maps[id]
    trigger(s, '喂古神', m.hazards.喂古神, duck)
    place(p, m.nodes[m.tools.食物[0]])
    use(s, p, 'fix')
    assert.ok(p.food && !actions(s, p).some((o) => o.label === '拿取食物'))
    for (const q of s.ps.slice(2, 5)) {
      place(q, m.nodes[m.tools.食物[0]])
      use(s, q, 'fix')
      place(q, m.nodes[s.event.node])
      use(s, q, 'fix')
      finish(s, q)
    }
    assert.ok(!s.event && !p.food)
  }
})
