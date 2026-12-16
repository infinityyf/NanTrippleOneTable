import { privateEncounter } from './encounters.js'
import { R, stats, value, name } from '../catalog/public.js'
import { room, links, bring, locations } from './map.js'
import { random } from './reroll.js'
import {
  blast,
  all,
  living,
  has,
  used,
  here,
  roll,
  check,
  shuffle,
  ask,
  mark,
  erase,
  lose,
  gain,
  take,
  arrive,
  log,
  adjust,
  hit,
  finish,
  victory,
} from './core.js'

export const seals = ['vault', 'crypt', 'research_laboratory', 'operating_laboratory', 'game_room']
export const exits31 = ['entrance_hall', 'balcony', 'tower', 'coal_chute', 'collapsed_room']
const cryptPlaces = (s) => s.board.filter((t) => t.floor === 'basement' && !t.gone)
export function setupQuest(s) {
  const h = s.h,
    bad = s.people[h.traitor],
    who = s.people[h.revealer]
  h.origin = who.at
  if (h.n === 31) {
    const lift = room(s, 'mystic_elevator') || bring(s, 'mystic_elevator', 'ground')
    if (lift?.floor === 'basement') {
      const newTile = locations({ ...s, board: s.board.filter((t) => t !== lift) }, lift.id, 'ground')[0]
      if (newTile) Object.assign(lift, { x: newTile.x, y: newTile.y, floor: 'ground', rot: newTile.rot })
    }
    for (const t of cryptPlaces(s)) t.gone = true
    for (const p of all(s)) if (room(s, p.at).gone) p.at = lift && !lift.gone ? lift.id : 'entrance_hall'
    s.decks.room = s.decks.room.filter((id) => R[id].allowed_floors.some((k) => k !== 'basement'))
    h.escaped = []
  }
  if (h.n === 37) h.seals = []
  if (h.n === 39) {
    bring(s, 'statuary_corridor', undefined, who.at)
    h.ambush = []
  }
  if (h.n === 40) {
    while (cryptPlaces(s).length < 5) {
      const id = s.decks.room.find(
        (id) => R[id].allowed_floors.includes('basement') && locations(s, id, 'basement').length,
      )
      if (!id) break
      bring(s, id, 'basement')
    }
    h.damage = 0
  }
  if (h.n === 45) {
    for (const p of all(s)) {
      if (!p.bad) p.bomb = true
      if (!p.bad && has(p, 'dynamite')) {
        lose(s, p, 'dynamite')
        gain(s, bad, 'dynamite')
      }
    }
    if (s.decks.item.includes('dynamite')) take(s, bad, 'item', 'dynamite')
  }
  if ([31, 39, 40].includes(h.n)) shuffle(s.decks.room)
}
export function beginQuest(s) {
  const h = s.h
  if (h.n === 37) ask(s, s.people[h.traitor], 'chess', '选择死神的落点')
  if (h.n === 39) deploy(s)
}
function hiding(s) {
  return s.board.filter(
    (t) =>
      !t.gone &&
      (s.h.round >= 3 || t.id !== 'statuary_corridor') &&
      !s.h.ambush.includes(t.id) &&
      !living(s).some((q) => q.at === t.id),
  )
}
function deploy(s, left = s.order.length) {
  if (left && hiding(s).length) ask(s, s.people[s.h.traitor], 'ambush', '秘密部署刺客 · 剩余 ' + left, { left })
}
function disarm(s, p, q) {
  const v = check(s, p, 'knowledge')
  if (v <= 2) blast(s, q.at, false)
  else if (v >= (has(p, 'madman') ? 5 : 7)) {
    q.bomb = false
    log(s, q.seat + ' 号的定时炸弹已解除')
  }
}
function uncover(s) {
  const h = s.h
  h.found = true
  mark(room(s, h.buried), '被埋者')
  for (const p of all(s)) lose(s, p, 'spirit_board')
  for (const t of s.board) t.drops = t.drops.filter((i) => i !== 'spirit_board')
  s.decks.omen = s.decks.omen.filter((i) => i !== 'spirit_board')
  log(s, '在' + name(h.buried) + '找到了被埋者')
}
function chess(s) {
  const h = s.h
  if (!h.chess) return
  const heroes = living(s).filter((q) => !q.bad)
  const champion = heroes
    .filter((q) => q.at === h.chess)
    .sort((a, b) => value(b, 'knowledge') - value(a, 'knowledge'))[0]
  if (!champion) return victory(s, true, '棋室无人应战')
  const power = Math.max(0, 8 - h.progress * (s.order.length <= 4 ? 2 : 1))
  let v = roll(s, power, '死神 · 知识')
  const blanks = s.dice.faces.filter((n) => !n).length
  if (blanks) v += roll(s, blanks, '死神重掷空白面')
  const d = v - check(s, champion, 'knowledge', Number(has(champion, 'book')))
  if (d < 0) return victory(s, false, '将死 · ' + champion.seat + ' 号战胜了死神')
  for (const q of heroes) {
    if (d > 0 && (d <= 2 || d >= 5)) adjust(s, q, 'sanity', -1)
    if (d >= 3) adjust(s, q, 'might', -1)
  }
}
export function lateQuest(s, p) {
  const h = s.h
  if (p.seat !== h.traitor || s.result) return
  if (h.n === 37) chess(s)
  if (h.n === 39 && [3, 6].includes(++h.round)) deploy(s)
  if (h.n === 40) {
    h.round++
    for (let i = 0; i < h.round; i++) h.damage += random(3)
    if (h.damage >= 12) victory(s, true, '被埋者没有等到救援')
  }
  if (h.n === 45 && !p.dead) {
    if (++h.round >= 12) return victory(s, true, '大型炸弹已完成')
    const heroes = living(s).filter((q) => !q.bad)
    const n = roll(s, Math.min(8, h.round + heroes.length), '炸弹倒计时')
    if (n >= 8) {
      const i = s.order.indexOf(p.seat)
      const q = [...s.order.slice(i + 1), ...s.order.slice(0, i)]
        .map((j) => s.people[j])
        .find((x) => x.bomb && !x.dead)
      if (q) blast(s, q.at, true)
    }
  }
}
export function questOutcome(s, good, bad) {
  const h = s.h
  if (h.n === 31) {
    for (const p of all(s))
      if (p.dead && p.chute) {
        p.chute = false
        room(s, p.at).parachutes = (room(s, p.at).parachutes || 0) + 1
      }
    if (h.escaped.length >= Math.floor(s.order.length / 2) || !good.length) finish(s, h.escaped, '跳伞逃脱结束')
  }
  if (h.n === 39 && h.heir) {
    const heir = s.people[h.heir]
    if (heir.dead) victory(s, true, '继承人已死')
    else if (heir.at === 'statuary_corridor' && has(heir, 'spear') && has(heir, 'ring'))
      victory(s, false, '继承人登上王座')
  }
  if (h.n === 45 && !bad.length && good.length) victory(s, false, '爆破专家已死')
  if ([37, 40, 45].includes(h.n) && !good.length) victory(s, true, '所有英雄已死')
}
export function questDecision(s, p, b, add) {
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
  const h = s.h
  if (b.type === 'chess')
    for (const q of living(s).filter((q) => !q.bad))
      opt(
        q.seat + ' 号 · ' + name(q.at),
        () => {
          h.chess = q.at
          mark(room(s, q.at), '死神')
        },
        10 - value(q, 'knowledge'),
      )
  if (b.type === 'ambush')
    for (const t of hiding(s))
      opt(name(t.id), () => {
        h.ambush.push(t.id)
        deploy(s, b.left - 1)
      })
  if (b.type === 'surprise') {
    opt(
      '发动偷袭',
      () => {
        h.ambush = h.ambush.filter((id) => id !== b.at)
        hit(s, s.people[b.victim], 2)
      },
      80,
    )
    opt('继续埋伏', () => {})
  }
  if (b.type === 'defuse') {
    opt('接受协助', () => disarm(s, s.people[b.from], p), 50)
    opt('拒绝', () => {})
  }
  if (b.type === 'spiritMove')
    for (const q of living(s))
      opt('移动 ' + q.seat + ' 号', () => ask(s, p, 'push', '选择目的地', { who: q.seat, n: 3 }))
  if (b.type === 'push') {
    const q = s.people[b.who]
    for (const { to } of links(s, q.at))
      opt(name(to), () => {
        arrive(s, q, room(s, to))
        if (b.n > 1 && !q.dead) s.queue.push({ ...b, n: b.n - 1 })
      })
    opt('结束移动', () => {})
  }
}

export function questActions(s, p, add, end) {
  const h = s.h,
    t = room(s, p.at)
  const option = (key, label, fn, rank = 94) => {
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
  if (h.n === 31) {
    if (!p.chute) {
      if (t.parachutes)
        option(
          'chute',
          '拾起降落伞',
          () => {
            p.chute = true
            t.parachutes--
          },
          100,
        )
      if (h.counters['降落伞'] && R[t.id].symbol === 'omen' && !t.marks.includes('已搜出降落伞'))
        for (const k of ['knowledge', 'speed'])
          option(
            'chute',
            '寻找降落伞 · ' + stats[k] + ' 4+',
            () => {
              if (check(s, p, k) >= 4) {
                p.chute = true
                mark(t, '已搜出降落伞')
                h.counters['降落伞']--
                s.steps = 0
              }
            },
            90 + value(p, k),
          )
      if (!s.attack)
        for (const q of here(s, p).filter((q) => q.chute))
          for (const k of ['might', 'knowledge'])
            option(
              'chute',
              '夺取 ' + q.seat + ' 号的降落伞 · ' + stats[k],
              () => {
                s.attack = true
                if (check(s, p, k) > check(s, q, k)) {
                  p.chute = true
                  q.chute = false
                }
                end()
              },
              92 + value(p, k) - value(q, k),
            )
    } else if (s.steps > 0 && exits31.includes(p.at))
      for (const k of ['knowledge', 'sanity'])
        add(
          '跳伞 · ' + stats[k] + ' 4+',
          () => {
            s.steps--
            if (check(s, p, k) >= 4) {
              h.escaped.push(p.seat)
              p.out = true
              p.chute = false
              s.ending = 'next'
              log(s, p.seat + ' 号安全跳伞')
            }
          },
          '任务',
          { rank: 100 + value(p, k) },
        )
  }
  if (p.bad) return
  if (h.n === 37) {
    if (t.marks.includes('圣印'))
      option('collect' + t.id, '拾起圣印', () => {
        erase(t, '圣印')
        p.seals = (p.seals || 0) + 1
      })
    if (p.seals)
      option('break', '破除圣印 · 理智 4+', () => {
        if (check(s, p, 'sanity') >= 4) {
          p.seals--
          h.progress++
        }
      })
  }
  if (h.n === 40) {
    if (h.found && h.buried === p.at)
      option('dig', '挖掘 · 力量 4+', () => {
        if (check(s, p, 'might') >= 4 && ++h.progress >= s.order.length) victory(s, false, '被埋者获救')
      })
    if (!h.found && t.floor === 'basement' && !t.marks.includes('已排除'))
      option('search' + t.id, '搜索被埋者 · 知识 3+', () => {
        if (check(s, p, 'knowledge') >= 3) {
          if (h.buried === p.at) uncover(s)
          else mark(t, '已排除')
        }
      })
    if (!h.found && has(p, 'spirit_board') && !s.moved && !s.used.length && !s.attack)
      option(
        'board',
        '通灵定位 · 占用整回合',
        () => {
          const v = check(s, p, 'sanity')
          if (v >= 7) uncover(s)
          else if (v >= 5) h.damage = Math.max(0, h.damage - roll(s, 2, '救助被埋者', 0, p))
          else if (v >= 3) ask(s, p, 'spiritMove', '选择被移动的探索者')
          end()
        },
        80,
      )
  }
  if (h.n === 45)
    for (const q of here(s, p).filter((q) => q.bomb)) {
      option(
        'defuse',
        (q === p ? '自行拆弹' : '协助 ' + q.seat + ' 号拆弹') + ' · 知识 ' + (has(p, 'madman') ? 5 : 7) + '+',
        () => {
          if (q === p) disarm(s, p, p)
          else ask(s, q, 'defuse', p.seat + ' 号希望帮你拆弹', { from: p.seat })
        },
        q === p ? 97 : 82,
      )
    }
}
export function questTiles(s) {
  if (s.h?.n !== 37) return
  for (const t of s.board)
    if (seals.includes(t.id) && !s.h.seals.includes(t.id)) {
      s.h.seals.push(t.id)
      mark(t, '圣印')
    }
}
export function special(s, p) {
  if (!p) return ''
  const h = s.h
  if (h.n === 39) {
    if (p.bad) return '刺客 · ' + (h.ambush.map(name).join('、') || '暂无埋伏')
    return h.heir ? '继承人 · ' + h.heir + ' 号' : ''
  }
  if (h.n === 40 && p.bad && h.buried) return '埋藏点 · ' + name(h.buried) + '　累计伤害 ' + h.damage + ' / 12'
  if (h.n === 25) return privateEncounter(s, p)
  if (h.n === 13 && p.bad) return '梦魇已逃出 ' + h.escaped + ' / ' + h.limit
  if (h.n === 15 && p.bad) return '巨龙已受伤害 ' + (h.wounds || 0) + ' / ' + s.order.length
  return ''
}
