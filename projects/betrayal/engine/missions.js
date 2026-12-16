import { R, C, name, stats, value } from '../catalog/public.js'
import { room, links, nextTo, distances } from './map.js'
import { spawn, releaseShade, nearby, spells } from './creatures.js'
import {
  here,
  living,
  log,
  has,
  check,
  roll,
  ask,
  mark,
  erase,
  die,
  hurt,
  lose,
  used,
  take,
  victory,
  arrive,
} from './core.js'
import { draw } from './cards.js'
const rats = (s) => s.h.units.filter((u) => u.kind === '老鼠')
const ratSites = (s) =>
  s.board.filter(
    (t) =>
      t.id !== 'pentagram_chamber' &&
      !t.gone &&
      !living(s).some((p) => p.at === t.id) &&
      ['omen', 'event'].includes(R[t.id].symbol),
  )
export function chooseRats(s, count) {
  const list = ratSites(s)
  const allowed = list.length ? list : s.board.filter((t) => t.id !== 'pentagram_chamber' && !t.gone)
  const empty = allowed.filter((t) => !rats(s).some((q) => q.at === t.id))
  if (count && allowed.length)
    ask(s, s.people[s.h.traitor], 'rats', '布置老鼠 · 剩余 ' + count, {
      ids: (empty.length ? empty : allowed).map((t) => t.id),
      count,
    })
}
function cast(s, p, k) {
  const h = s.h
  if (check(s, p, k) < 5) return
  if (p.bad) h.summons.push(k)
  else h.progress++
  mark(room(s, h.origin), stats[k] + ' · ' + p.seat + ' 号')
  if (p.bad ? h.summons.length === 2 : h.progress >= Math.floor(s.order.length / 2)) {
    h.summoned = true
    h.resting = !p.bad
    h.priest = p.seat
    if (!p.bad) h.round = 1
    spawn(s, '幽灵', p.at, !p.bad)
    log(s, p.bad ? '幽灵向活人复仇' : '请埋葬我的骸骨')
  }
}
export function missionActions(s, p, add, task, end) {
  const h = s.h,
    n = h.n,
    t = room(s, p.at),
    m = h.units.find((u) => u.kind),
    N = s.order.length
  const once = (key, label, fn, rank = 91) => {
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
  if (n === 2) {
    if (!h.summoned && (p.bad ? has(p, 'spirit_board') : p.at === 'pentagram_chamber'))
      for (const k of ['knowledge', 'sanity'])
        if (!p.bad || !h.summons.includes(k))
          task('降神会 · ' + stats[k] + ' 5+', () => cast(s, p, k), 90 + value(p, k))
    if (h.resting && !p.bad) {
      if (!h.bones && ['attic', 'bedroom', 'master_bedroom'].includes(p.at))
        task('寻找骸骨 · 知识 5+', () => {
          if (check(s, p, 'knowledge') >= 5) h.bones = p.seat
        })
      if (h.bones === p.seat && ['crypt', 'graveyard'].includes(p.at))
        task('埋葬骸骨 · 知识 5+', () => {
          if (check(s, p, 'knowledge') >= 5) victory(s, false, '幽灵已安息')
        })
    }
  }
  if (n === 3) {
    if (p.bad && has(p, 'book') && !used(s, 'spell')) spells(s, p, add, false)
    if (!p.bad && !p.frog) {
      if (t.marks.includes('曼德拉草根') && !p.root)
        task('挖掘曼德拉草根 · 知识 4+', () => {
          if (check(s, p, 'knowledge') >= 4) {
            p.root = true
            erase(t, '曼德拉草根')
          }
        })
      if (p.root && has(p, 'book') && m.at === p.at && !h.mortal)
        task('凡人形态 · 知识 6+', () => {
          if (check(s, p, 'knowledge') >= 6) {
            h.mortal = true
            log(s, '女巫已失去保护')
          }
        })
      for (const q of here(s, p).filter((q) => q.frog)) {
        if (has(p, 'book'))
          task('解除 ' + q.seat + ' 号的蛙咒 · 知识 4+', () => {
            if (check(s, p, 'knowledge') >= 4) {
              q.frog = false
              q.carried = null
              for (const k of Object.keys(q.track)) q.track[k] = C[q.hero].traits[k].start_index
            }
          })
        if (!q.carried || q.carried === p.seat)
          once(
            'frog' + q.seat,
            (q.carried ? '放下' : '携带') + q.seat + ' 号青蛙',
            () => {
              q.carried = q.carried ? null : p.seat
            },
            q.carried ? 0 : 78,
          )
      }
    }
  }
  if (n === 4 && !p.bad) {
    const victim = s.people[h.revealer]
    if (t.id === h.origin && !h.freed && !s.attack)
      once('web', '撕开蛛网 · 力量对抗', () => {
        s.attack = true
        if (check(s, p, 'might') > roll(s, 4, '蛛网防御') && ++h.progress >= N) {
          h.freed = true
          erase(t, '蛛网')
        }
      })
    if (!h.eggs && victim.at === p.at) {
      if (has(p, 'medical_kit'))
        task('清除虫卵 · 知识 4+', () => {
          if (check(s, p, 'knowledge') >= 4) h.eggs = true
        })
      if (has(p, 'healing_salve'))
        task(
          '使用疗伤药膏清除虫卵',
          () => {
            lose(s, p, 'healing_salve')
            h.eggs = true
          },
          100,
        )
    }
    if (h.freed && h.eggs && p.at === 'entrance_hall') {
      if (!h.unlocked)
        for (const k of ['knowledge', 'might'])
          task(
            '打开大门 · ' + stats[k] + ' 6+',
            () => {
              if (check(s, p, k) >= 6) {
                h.unlocked = true
                draw(s, p, 'event')
                end()
              }
            },
            90 + value(p, k),
          )
      else if (s.steps)
        task(
          '逃离房屋',
          () => {
            s.steps--
            victory(s, false, '受困者获救，英雄成功逃生')
          },
          101,
        )
    }
  }
  if (n === 6 && !p.bad) {
    if (p.at === h.origin)
      task('破坏飞船 · 力量 5+', () => {
        if (check(s, p, 'might') >= 5 && ++h.progress >= N) victory(s, false, '飞船失去动力')
      })
    if (!s.attack)
      for (const q of here(s, p).filter((q) => q.controlled))
        for (const k of has(p, 'ring') ? ['might', 'sanity'] : ['might'])
          once('save', '解除 ' + q.seat + ' 号控制 · ' + stats[k], () => {
            s.attack = true
            const diff = check(s, p, k) - check(s, q, k)
            if (diff > 0) {
              q.controlled = false
              q.saved = true
              hurt(s, q, Math.floor(diff / 2), k === 'sanity')
            } else hurt(s, p, -diff, k === 'sanity')
          })
  }
  if (n === 11 && p.bad && s.steps && h.units.some((m) => m.at === p.at && m.kind === '幽影' && m.stationary))
    once('shade' + p.at, '开启门窗 · 放行幽影', () => {
      s.steps--
      releaseShade(s, p)
    })
  if (n === 15 && !p.bad) {
    if (t.marks.includes('盾牌'))
      once('shield', '拾起盾牌', () => {
        erase(t, '盾牌')
        p.shield = true
        s.steps = Math.max(0, s.steps - 1)
      })
    if (!s.moved && !s.used.length && !s.attack) {
      if (t.marks.includes('古董盔甲') && !has(p, 'armor'))
        once('mail', '穿古董盔甲 · 占用整回合', () => {
          erase(t, '古董盔甲')
          p.mail = true
          end()
        })
      if (p.mail)
        for (const q of here(s, p).filter((q) => !q.bad && q !== p && !has(q, 'armor')))
          once(
            'mail',
            '把古董盔甲交给 ' + q.seat + ' 号',
            () => {
              p.mail = false
              q.mail = true
              end()
            },
            0,
          )
    }
  }
  if (n === 26 && p.bad && p.at === 'pentagram_chamber')
    task('鼠群仪式 · 理智 3+', () => {
      if (check(s, p, 'sanity') < 3) return
      if (++h.progress >= (N <= 4 ? 5 : 4)) return victory(s, true, '吹笛人完成了仪式')
      const ids = [0, 1, 2, 3]
        .map((d) => nextTo(s, t, d))
        .filter((u) => u && !u.gone)
        .map((u) => u.id)
      if (ids.length && rats(s).length < 2 * N) ask(s, p, 'newRat', '放置老鼠', { ids })
    })
  if (n === 29 && !p.bad) {
    if (!p.torch && ['charred_room', 'furnace_room', 'kitchen', 'pentagram_chamber'].includes(t.id))
      once('light', '点燃火把', () => {
        p.torch = true
      })
    if (nearby(s, p.at, m.at) && p.torch && !s.attack)
      once(
        'throw',
        '投掷火把 · 速度对抗',
        () => {
          s.attack = true
          const d = check(s, p, 'speed') - roll(s, m.speed, '怪物闪避')
          if (d) p.torch = false
          if (d > 0 && ++h.progress >= N) victory(s, false, '火把消灭了怪物')
        },
        98,
      )
    if (p.at === m.at && ['tower', 'chasm'].includes(p.at))
      task(
        '推落怪物 · 力量 6+',
        () => {
          if (check(s, p, 'might') >= 6) victory(s, false, '怪物坠落')
        },
        99,
      )
  }
}
export function morningMission(s, p) {
  const h = s.h
  if (h.n === 4 && p.seat === h.revealer && !h.freed) s.steps = 0
  if (h.n === 6 && p.controlled) {
    if (p.at === h.origin) {
      p.out = true
      s.ending = 'next'
      log(s, p.seat + ' 号登上飞船')
    } else ask(s, s.people[h.traitor], 'control', '将 ' + p.seat + ' 号移向飞船', { who: p.seat })
  }
  if (h.n === 15) s.steps = Math.max(1, s.steps - Number(!!p.mail) - Number(!!p.shield))
}
export function missionDecision(s, p, b, add) {
  const opt = (label, fn, rank = 0) =>
    add(
      label,
      () => {
        s.queue.shift()
        fn()
      },
      '选择',
      { rank },
    )
  if (b.type === 'medkit') {
    opt('寻找医疗包', () => take(s, p, 'item', 'medical_kit'), 99)
    opt('照常抽牌', () => take(s, p, 'item'))
  }
  if (b.type === 'control') {
    const q = s.people[b.who],
      dist = distances(s, s.h.origin)
    const options = links(s, q.at).filter((e) => dist[e.to] < dist[q.at])
    for (const { to } of options)
      opt('靠近飞船 · ' + name(to), () => {
        arrive(s, q, room(s, to))
        if (--s.steps > 0 && to !== s.h.origin) s.queue.unshift(b)
        else s.ending = 'next'
      })
    if (!options.length)
      opt('无法靠近，结束回合', () => {
        s.ending = 'next'
      })
  }
  if (b.type === 'rats' || b.type === 'newRat')
    for (const id of b.ids)
      opt(name(id), () => {
        spawn(s, '老鼠', id)
        if (b.count > 1) chooseRats(s, b.count - 1)
      })
  if (b.type === 'crumble')
    for (const id of b.ids)
      opt(
        name(id),
        () => {
          room(s, id).gone = true
          for (const q of living(s)) if (q.at === id) die(s, q)
          log(s, name(id) + ' 崩塌')
        },
        living(s).filter((q) => q.at === id && !q.bad).length * 10,
      )
}
export function missionResults(s, good, bad) {
  const h = s.h
  if (![2, 3, 4, 6, 8, 11, 15, 26, 29, 38].includes(h.n)) return
  if (!good.length) return victory(s, true, '已无可行动的英雄')
  if (h.n === 3) {
    for (const q of good.filter((q) => q.carried)) {
      const p = s.people[q.carried]
      q.at = p.at
      if (p.dead || p.frog) q.carried = null
    }
    if (good.every((q) => q.frog)) victory(s, true, '幸存者都变成了青蛙')
  }
  if (h.n === 11 && !h.units.some((q) => q.kind === '幽影')) victory(s, false, '所有幽影已放逐')
  if (h.n === 26 && (!bad.length || !rats(s).length)) victory(s, false, '鼠群仪式被阻止')
}
