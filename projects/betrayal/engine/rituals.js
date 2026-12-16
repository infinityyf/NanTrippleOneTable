import { weapons, escapes, sanctuaries } from './sites.js'
import { K, R, C, name, value, stats } from '../catalog/public.js'
import {
  all,
  living,
  here,
  used,
  ask,
  has,
  lose,
  take,
  restore,
  convert,
  traits,
  adjust,
  check,
  roll,
  hit,
  die,
  log,
  mark,
  erase,
  finish,
  victory,
  shuffle,
} from './core.js'
import { room, bring, distances } from './map.js'
import { spawn, nearby } from './creatures.js'

const supplies = [
  'attic',
  'abandoned_room',
  'collapsed_room',
  'patio',
  'statuary_corridor',
  'storeroom',
  'wine_cellar',
]
const flasks = ['kitchen', 'larder', 'junk_room', 'storeroom', 'research_laboratory', 'attic']

function drop(s, p, companions = false) {
  for (const a of [...p.bag]) {
    if (K[a].transfer.drop || (companions && ['girl', 'madman'].includes(a))) room(s, p.at).drops.push(a)
    lose(s, p, a)
  }
}
function turnWolf(s, p) {
  convert(s, p)
  drop(s, p, true)
  restore(p)
  p.wolf = true
  if (p.silver) {
    p.silver = false
    mark(room(s, p.at), '银弹')
  }
  log(s, p.seat + ' 号成为狼人')
}
function age(s, p, n) {
  for (let i = 0; i < n && !p.dead; i++) {
    p.age = (p.age || C[p.hero].age) + 10
    const d = Math.floor(p.age / 10)
    if (d === 2) {
      adjust(s, p, 'might', 1)
      adjust(s, p, 'speed', 1)
    }
    if (d === 3 || d === 4) {
      adjust(s, p, d === 3 ? 'knowledge' : 'speed', d === 3 ? 1 : -1)
      adjust(s, p, 'sanity', 1)
    }
    if (d === 5) ask(s, p, 'trait', '衰老 · 选择身体属性', { keys: ['might', 'speed'], by: -1 })
    if (d === 6) {
      adjust(s, p, 'might', -1)
      adjust(s, p, 'speed', -1)
    }
    if (d === 5 || d === 6) ask(s, p, 'trait', '衰老 · 选择精神属性', { keys: ['sanity', 'knowledge'], by: -1 })
    if (d >= 7) for (const k of traits) adjust(s, p, k, -1)
  }
}
export function extraSetup(s) {
  const h = s.h,
    n = h.n,
    b = s.people[h.traitor],
    N = s.order.length
  switch (n) {
    case 5:
      turnWolf(s, b)
      spawn(s, '狗', b.at)
      break
    case 10: {
      const m = spawn(s, '疯汉', b.at)
      m.speed = 3
      m.might = m.sanity = 5
      die(s, b)
      const tiles = s.board.filter((t) => R[t.id].symbol === 'omen')
      const backups = s.board.filter((t) => R[t.id].symbol === 'none')
      for (let i = 0; i < N; i++)
        spawn(s, '僵尸', tiles[i]?.id || backups[(i - tiles.length) % backups.length]?.id || h.origin)
      break
    }
    case 12:
      h.units = []
      for (const p of all(s)) {
        const m = spawn(s, '镜像', 'entrance_hall')
        m.target = p.seat
        m.label = p.seat + ' 号的镜像'
        for (const k of traits) m[k] = value(p, k)
      }
      break
    case 13: {
      drop(s, b)
      b.out = true
      mark(room(s, b.at), '沉睡者')
      h.dream = b.at
      for (let i = 0; i < N; i++) spawn(s, '梦魇', b.at)
      const total = () => s.board.filter((t) => escapes.includes(t.id)).length
      for (const id of escapes) if (total() < N && !room(s, id)) bring(s, id)
      h.limit = total()
      h.escaped = 0
      shuffle(s.decks.room)
      break
    }
    case 14: {
      const t = bring(s, 'pentagram_chamber', 'basement')
      if (t) for (let i = 1; i < N; i++) spawn(s, '邪教徒', t.id)
      const targets = flasks.map((id) => room(s, id)).filter(Boolean)
      if (!targets.length) targets.push(bring(s, 'kitchen') || room(s, h.origin))
      for (let i = 0; i < N; i++) {
        const pos = targets[i % targets.length]
        pos.paint = (pos.paint || 0) + 1
        mark(pos, '颜料')
      }
      shuffle(s.decks.room)
      break
    }
    case 17:
      spawn(s, '吵闹鬼', h.origin).bag = []
      break
    case 19: {
      restore(b)
      const dist = all(s).map((p) => distances(s, p.at))
      const score = (t) => Math.min(...dist.map((d) => d[t.id] ?? 99))
      h.paintLeft = N + 1
      for (const t of s.board.filter((t) => supplies.includes(t.id)).sort((a, b) => score(b) - score(a)))
        putPaint(h, t)
      break
    }
    case 21: {
      die(s, b)
      spawn(s, '僵尸领主', b.at)
      const ids = [
        'crypt',
        'graveyard',
        'entrance_hall',
        'underground_lake',
        'gardens',
        'chapel',
        'conservatory',
        'pentagram_chamber',
      ].filter((id) => room(s, id))
      for (let i = 0; i < N + Math.min(ids.length, N); i++) spawn(s, '僵尸', ids[i % ids.length])
      break
    }
    case 32:
      h.tunes = []
      break
    case 33:
      if (!room(s, 'chapel') && !room(s, 'pentagram_chamber')) {
        bring(s, 'chapel')
        shuffle(s.decks.room)
      }
      break
    case 47:
      drop(s, b)
      b.out = true
      for (let i = 0; i < 2; i++) spawn(s, '蛇头', h.origin).hits = 0
      break
    case 48:
      spawn(s, '猩红杰克', 'entrance_hall')
      break
  }
}
function putPaint(h, t) {
  if (!h.paintLeft || !supplies.includes(t.id) || h.placed.includes(t.id)) return
  h.placed.push(t.id)
  mark(t, '颜料')
  t.paint = 1
  h.paintLeft--
}
export function beginExtra(s) {
  const h = s.h
  if (h.n === 44) for (const q of living(s)) if (!q.bad) age(s, q, 1)
  if (h.n === 48)
    ask(
      s,
      living(s).find((q) => !q.bad),
      'curse',
      '为英雄选择诅咒武器',
    )
}
export function firstExtra(s, p) {
  const h = s.h,
    n = h.n
  if (n === 5) {
    if (p.cursed && !p.bad && check(s, p, 'sanity') < 4) turnWolf(s, p)
    if (p.bad) ask(s, p, 'trait', '狼人 · 强化属性', { keys: ['speed', 'might'], by: 1 })
  }
  if (n === 19 && p.bad && p.at === 'gallery' && check(s, p, 'sanity') < 4) hit(s, p, 1, true)
  if (n === 32 && !p.bad) {
    const n = roll(s, 2, '异界大气', 0, p)
    for (let i = 0; i < n; i++) ask(s, p, 'trait', '有毒大气 · 降低一格', { keys: traits, by: -1 })
  }
  if (n === 48) {
    if (p.bad && h.returning) {
      const m = spawn(s, '猩红杰克', 'entrance_hall')
      for (const k of ['speed', 'might', 'sanity']) m[k] += h.returns
      h.returning = false
    }
    if (!p.bad && h.units.some((u) => u.kind === '猩红杰克' && u.at === p.at) && check(s, p, 'sanity') < 3) {
      for (const keys of [
        ['knowledge', 'sanity'],
        ['speed', 'might'],
      ])
        ask(s, p, 'trait', '猩红杰克 · 降低属性', { keys, by: -1 })
    }
  }
}
export function lateExtra(s, p) {
  const h = s.h
  if (h.n === 44 && p.bad)
    for (const q of living(s).filter((q) => !q.bad))
      age(s, q, Math.max(0, roll(s, 1, '衰老', 0, q) - Number(has(q, 'medallion'))))
}
export function resolveExtra(s, good, bad) {
  const h = s.h,
    n = h.n
  if (n === 5) {
    if (!good.length)
      finish(
        s,
        all(s)
          .filter((q) => q.seat === h.traitor || q.kill)
          .map((q) => q.seat),
        '狼人占领古宅',
      )
    else if (!bad.length) victory(s, false, '狼人已全部消灭')
  }
  if (n === 10 && !h.units.some((u) => u.kind === '僵尸' && !u.stationary))
    victory(s, false, '所有僵尸已被困住')
  if (n === 12 && !h.units.some((u) => u.kind === '镜像'))
    finish(
      s,
      good.map((q) => q.seat),
      '幸存者消灭了所有邪恶双胞胎',
    )
  if (n === 19) {
    for (const t of s.board) putPaint(h, t)
    if (!bad.length) victory(s, false, '肖像的主人已死')
  }
  if (n === 21) {
    for (const q of all(s))
      if (!q.bad && q.dead && !q.zombie) {
        q.zombie = true
        spawn(s, '僵尸', q.at)
      }
    if (!h.units.some((u) => u.kind === '僵尸')) victory(s, false, '消灭了全部僵尸')
  }
  if (n === 33 && !bad.length && !h.summoned) victory(s, false, '召唤仪式被打断')
  if (n === 44) {
    for (const q of all(s))
      if (q.dead && !q.bad && !q.aged) {
        q.aged = true
        for (const m of good) if (has(m, 'medallion')) age(s, m, 1)
        if (bad.length)
          for (let i = roll(s, 3, '汲取生命'); i > 0; i--)
            ask(s, bad[0], 'trait', '分配生命力', { keys: traits, by: 1 })
      }
  }
  if (n === 47 && !h.units.some((m) => m.kind === '蛇头')) victory(s, false, '两个蛇头均已摧毁')
  if ([10, 14, 17, 19, 21, 32, 33, 44, 48].includes(n) && !good.length) victory(s, true, '所有英雄死亡')
}
export function chooseExtra(s, p, b, add) {
  if (b.type === 'curse')
    for (const id of weapons)
      add(
        name(id),
        () => {
          s.queue.shift()
          s.h.weapon = id
          log(s, '诅咒武器 · ' + name(id))
        },
        '选择',
        { rank: living(s).some((q) => !q.bad && has(q, id)) ? 83 : 0 },
      )
}

export function ritualActions(s, p, add, task) {
  const h = s.h,
    n = h.n,
    t = room(s, p.at),
    N = s.order.length
  const inRoom = (k) => here(s, p).some((q) => has(q, k)) || t.drops.includes(k)
  const option = (key, label, fn, rank = 91) => {
    if (!used(s, key))
      add(
        label,
        () => {
          s.used.push(key)
          fn()
        },
        '任务',
        { rank },
      )
  }
  const test = (title, k, v, fn) =>
    task(
      title + ' · ' + stats[k] + ' ' + v + '+',
      () => {
        if (check(s, p, k) >= v) fn()
      },
      93 + value(p, k),
    )
  const success = (title, need = N) => {
    if (++h.progress >= need) victory(s, false, title)
  }
  const kTest = (label, n, fn) => test(label, 'knowledge', n, fn)
  if (n === 5 && !p.bad) {
    if (!h.forged && ['research_laboratory', 'furnace_room'].includes(t.id))
      kTest('铸造银弹', 5, () => {
        p.silver = true
        h.forged = true
      })
    if (t.marks.includes('银弹'))
      option('silver', '拾起银弹', () => {
        erase(t, '银弹')
        p.silver = true
      })
    if (p.silver)
      for (const q of here(s, p).filter((q) => q !== p && !q.bad))
        option(
          'silver',
          '银弹交给 ' + q.seat + ' 号',
          () => {
            q.silver = true
            p.silver = false
          },
          has(q, 'revolver') ? 100 : 1,
        )
    if (
      ['attic', 'game_room', 'junk_room', 'master_bedroom', 'vault'].includes(t.id) &&
      s.decks.item.includes('revolver')
    )
      kTest('寻找左轮手枪', 5, () => take(s, p, 'item', 'revolver'))
  }
  if (n === 13 && p.at === h.dream && inRoom('holy_symbol'))
    for (const k of ['sanity', 'might']) test('唤醒沉睡者', k, 5, () => success('沉睡者醒来了'))
  if (n === 19 || (n === 14 && !p.bad)) {
    if (t.paint && !p.paint)
      option('paint', '拾取颜料', () => {
        p.paint = true
        if (!--t.paint) erase(t, '颜料')
      })
    if (p.paint) {
      if (n === 19) {
        if (p.bad && !s.attack)
          option('destroy', '摧毁颜料', () => {
            s.attack = true
            p.paint = false
            if ((h.ruined = (h.ruined || 0) + 1) >= 3) victory(s, true, '三罐颜料已毁')
          })
        if (!p.bad && p.at === 'gallery')
          kTest('重绘肖像', 4, () => {
            p.paint = false
            success('重绘肖像，打破魔法', N - 1)
          })
      } else if (s.steps && p.at !== 'pentagram_chamber' && nearby(s, p.at, 'pentagram_chamber'))
        option('throw', '投掷颜料 · 1 步', () => {
          s.steps--
          p.paint = false
          success('法阵已被污损')
        })
    }
  }
  if (n === 14 && p.bad && p.at === 'pentagram_chamber') {
    const sacrifice = (amount) => {
      h.offering = (h.offering || 0) + amount
      if (h.offering >= 13) victory(s, true, '邪神降临')
    }
    for (const id of p.bag) {
      const friend = ['dog', 'girl', 'madman'].includes(id)
      if (friend || K[id].transfer.trade)
        option('offer' + id, '献祭' + name(id), () => {
          lose(s, p, id)
          sacrifice(friend ? 2 : 1)
        })
    }
    for (const q of all(s))
      if (q.dead && !q.offered && q.at === p.at)
        option('body' + q.seat, '献祭 ' + q.seat + ' 号遗体', () => {
          q.offered = true
          sacrifice(4)
        })
  }
  if (n === 17 && !p.bad) {
    if (['kitchen', 'dining_room', 'chapel', 'gallery'].includes(t.id))
      option(
        'wax',
        '寻找蜡烛 · 速度 3+',
        () => {
          if (check(s, p, 'speed') >= 3) p.wax = (p.wax || 0) + 1
        },
        86,
      )
    if ((p.wax || has(p, 'candle')) && t.floor === room(s, h.origin).floor && !t.marks.includes('仪式蜡烛'))
      option('ritual', '点亮蜡烛 · 知识 5+', () => {
        if (p.wax) p.wax--
        else lose(s, p, 'candle')
        if (check(s, p, 'knowledge') >= 5) {
          mark(t, '仪式蜡烛')
          success('吵闹鬼已驱除', N - 1)
        }
      })
  }
  if (n === 32) {
    if (p.bad) {
      if (
        ['chapel', 'game_room', 'operating_laboratory', 'research_laboratory', 'pentagram_chamber'].includes(
          t.id,
        ) &&
        !t.marks.includes('干扰')
      )
        kTest('干扰传送器', 4, () => {
          mark(t, '干扰')
          h.noise = (h.noise || 0) + 3
        })
    } else {
      if (['library', 'game_room', 'tower'].includes(p.at) && !h.tunes.includes(p.at))
        test(
          { library: '找乐谱', game_room: '辨认维度', tower: '观星' }[p.at],
          p.at === 'game_room' ? 'sanity' : 'knowledge',
          5,
          () => {
            h.tunes.push(p.at)
            mark(t, '已调查')
          },
        )
      if (p.at === 'organ_room') {
        const extra =
          s.board.filter((t) => R[t.id].symbol === 'omen').length +
          2 *
            (Number(String(C[p.hero].hobbies_zh).includes('音乐')) +
              h.tunes.length +
              Number(inRoom('book')) +
              Number(inRoom('madman'))) -
          (h.noise || 0)
        const need = [15, 16, 18, 20][N - 3]
        task('弹奏 · 知识 ' + (extra >= 0 ? '+' : '') + extra + ' ≥ ' + need, () => {
          if (check(s, p, 'knowledge') + extra >= need) victory(s, false, '房屋回到了原来的维度')
        })
      }
    }
  }
  if (n === 33 && s.steps > 0) {
    if (!p.bad && has(p, 'book') && ['furnace_room', 'chasm'].includes(p.at))
      option(
        'destroy',
        '摧毁书 · 1 步',
        () => {
          s.steps--
          lose(s, p, 'book')
          victory(s, false, '书被摧毁')
        },
        102,
      )
    if (p.bad && ['pentagram_chamber', 'chapel'].includes(p.at) && (has(p, 'book') || h.chant))
      add(
        '召唤古神 · 知识 5+ · 1 步',
        () => {
          s.steps--
          h.chant = true
          if (check(s, p, 'knowledge') >= 5 && ++h.progress >= 5) {
            h.summoned = true
            spawn(s, '古神', p.at).speed = N
            die(s, p)
            s.ending = 'next'
          }
        },
        '任务',
        { rank: 99 },
      )
  }
  if (n === 44 && !p.bad && sanctuaries.includes(p.at) && !t.marks.includes('回春仪式'))
    for (const k of ['knowledge', 'sanity'])
      test('回春仪式', k, 5, () => {
        mark(t, '回春仪式')
        success('衰老停止了')
      })
  if (n === 47 && has(p, 'skull'))
    for (const m of h.units.filter((m) => m.kind === '蛇头' && m.at === p.at && !m.weak))
      test('削弱' + m.label, 'sanity', 5, () => {
        m.weak = true
        m.might = 5
      })
  if (n === 48 && !p.bad && h.weapon) {
    const id = h.weapon
    if (
      (['library', 'chapel', 'attic'].includes(t.id) || (s.vault && t.id === 'vault')) &&
      s.decks[K[id].type].includes(id)
    )
      kTest('寻找' + name(id), 3, () => take(s, p, K[id].type, id))
    if (inRoom(id) && h.progress < N)
      for (const k of ['knowledge', 'might']) test('研究' + name(id), k, 5, () => h.progress++)
  }
}
