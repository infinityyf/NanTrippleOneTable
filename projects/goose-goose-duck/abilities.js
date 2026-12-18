import { dangerAreas, insideDanger } from './hazards.js'
import { createHmac } from 'node:crypto'
import { area, distance, nearest, pos, segment, sight, maps } from './maps.js'
import { by, place, live, pick, tell, announce } from './setup.js'
import { vision, visible, bodyPos, anonymous } from './perception.js'
import { night, at, trigger, interactions, outdoor } from './events.js'
import { kill, meeting } from './resolution.js'
import { social, roleName } from './catalog.js'

export { vision, visible, bodyPos, anonymous } from './perception.js'
export function allied(s, p, q) {
  if (p === q || p.role === 'lost_duckling' || p.team === '红队') return false
  if (p.team === '鸭') return q.team === '鸭' || q.role === 'mimic'
  return ['猎人', '蓝队', '怪物'].includes(p.team) || p.team.startsWith('小队') ? p.team === q.team : false
}
export function display(s, p, q) {
  if (q === p) return p.id
  if (anonymous(s, p, q)) return 0
  return q.mask || q.id
}
export const corpseVisible = (s, p, b) =>
  !(b.invisible && p.team === '鹅' && !p.dead) &&
  distance(p, b) < vision(s, p) &&
  (p.dead || sight(area(s, p.z), p, b))
export function convert(s, p) {
  if (p.dead || p.team !== '村民') return
  s.total -= p.jobs.length
  p.jobs = []
  p.role = 'thrall'
  p.team = '怪物'
  p.cd = s.t + 6000
  p.bite = 0
  p.puzzle = null
  tell(s, p, '你已成为鬼仆，追击剩余村民')
}
function strike(s, p, q) {
  const t = s.t,
    role = p.role
  if (s.mode === 'trick') {
    if (p.team === '村民') kill(s, q, p)
    else if (role === 'vampire') q.bite = t + 5000
    else if (role === 'turduckens_monster') p.charging = { id: q.id, at: t + 1200 }
    else convert(s, q)
    p.cd =
      t +
      (role === 'wereduck'
        ? Math.max(3, 12 - live(s).filter((v) => v.role === 'thrall').length * 2)
        : p.boost > t
          ? 5
          : 12) *
        1000
    return
  }
  if (s.mode === 'chicken') {
    if (--q.hp <= 0) kill(s, q, p)
    p.cd = t + 1600
    return
  }
  if (role === 'pelican') {
    q.stomach = p.id
    q.path = []
    q.puzzle = null
    if (q.role === 'canadian') s.auto = { at: t + 1000, id: p.id, victim: q.id }
  } else if (role === 'demolitionist') {
    q.bomb = t + 12000
  } else if (role === 'esper') {
    q.curse = t + 9000
    q.source = p.id
  } else if (role === 'carrier') {
    const mate = by(s, p.link)
    if (q.id === p.link) return
    if (kill(s, q, mate)) {
      mate.mask = q.id
      place(mate, q)
    }
  } else if (role === 'swordsman') {
    const a = pos(p),
      b = pos(bodyPos(q))
    for (const v of live(s))
      if (
        v !== p &&
        !v.ride &&
        !v.stomach &&
        v.z === a.z &&
        segment(bodyPos(v), a, b) < 23 &&
        sight(area(s, a.z), a, bodyPos(v))
      )
        kill(s, v, p, '斩击')
    place(p, b)
  } else {
    if (!kill(s, q, p)) return tell(s, p, '目标受到保护')
    if (role === 'ninja') {
      const another = live(s).find(
        (v) =>
          v !== p && distance(p, bodyPos(v)) < 60 && visible(s, p, v) && sight(area(s, p.z), p, bodyPos(v)),
      )
      if (another) kill(s, another, p)
    }
  }
  if (p.shots) p.shots--
  if (role === 'avenger') p.revenge = 0
  if (role === 'hawk') p.charge = 0
  let cd = s.kill
  if (role === 'serial_killer') {
    cd *= q.id === p.mark ? 0.5 : 1.6
    if (q.id === p.mark) p.mark = pick(live(s).filter((v) => v.team !== '鸭'))?.id || 0
  }
  if (role === 'ninja') cd *= 3
  if (role === 'swordsman') cd *= 2
  if (role === 'crow') cd = 3
  if (p.team === '蓝队') cd = 6
  if (role === 'looter') cd = Math.max(3, cd - p.eaten * 3)
  p.cd = t + cd * 1000
}
function mayStrike(s, p, q) {
  const r = p.role
  if (s.mode === 'trick') return p.team === '村民' ? q.role === 'thrall' : q.team === '村民' && !q.bite
  if (s.mode === 'chicken') return p.team !== q.team
  if (s.mode === 'hoot') return r === 'sniper' && q.team === '猫头鹰'
  if (s.mode === 'dine') return p.team === '红队' || (r === 'falcon' && q.team === '红队')
  if (p.team === '鸭')
    return (
      r !== 'parasite' &&
      (q.team !== '鸭' || r === 'lost_duckling' || s.ps.some((v) => v.role === 'mimic')) &&
      !(r === 'carrier' && p.link === q.id)
    )
  return (
    p.shots > 0 ||
    p.revenge > s.t ||
    r === 'sheriff' ||
    r === 'falcon' ||
    r === 'pelican' ||
    (r === 'hawk' && p.charge >= 100) ||
    (r === 'crow' && p.reaper > s.t) ||
    (r === 'raven' && !live(s).some((v) => v.team === '鸭')) ||
    (r === 'dueling_dodos' && !p.jobs.length && q.id === p.rival)
  )
}
// Opaque, viewer-specific handles. Only the server knows the per-seat seed.
// Recompute at use time so an old button cannot hit a newly disguised player.
function targetToken(s, p, q, shown) {
  const period = s.map === 9 ? Math.floor((s.cycle + 20000) / 80000) : 0
  const look = shown ? q.maskEnd || 0 : s.event?.id || 0
  return createHmac('sha256', p.targetSeed)
    .update([s.round, period, q.id, shown, look, Number(!!q.rabbit)].join('/'))
    .digest('base64url')
    .slice(0, 16)
}
export function actions(s, p) {
  const list = [],
    t = s.t,
    r = p.role
  const add = (key, label, run, cd = 0, group = 'use') =>
    list.push({ key, label, run, wait: Math.max(0, Math.ceil((cd - t) / 1000)), group })
  if (s.phase !== 'roam' || p.stomach || p.freeze > t || p.jailed || (p.anchor && p.dead)) return list
  if (p.ride) {
    if (p.ride.key === '过山车')
      add('boost', '过山车加速', () => {
        p.ride.end = t
      })
    return list
  }
  if (p.anchor) {
    add('return', '返回本体', () => {
      place(p, p.anchor)
      p.anchor = null
    })
    return list
  }
  if (p.puzzle) return list
  interactions(s, p, add)
  if (p.dead || p.hidden) return list
  if (p.link)
    add('private', p.private ? '恢复附近交流' : '共生私聊', () => {
      p.private = !p.private
    })
  if (p.curse > t || live(s).some((q) => q.source === p.id && q.curse > t))
    add('mind', p.mind ? '恢复附近交流' : '心灵私聊', () => {
      p.mind = !p.mind
    })
  const handles = new Map()
  const token = (q, shown) => {
    if (!handles.has(q)) handles.set(q, targetToken(s, p, q, shown))
    return handles.get(q)
  }
  const nearby = live(s)
    .filter(
      (q) =>
        q !== p && visible(s, p, q) && (!(p.scoped || p.scope > t) || sight(area(s, p.z), p, bodyPos(q))),
    )
    .sort((a, b) => {
      const delta = distance(p, bodyPos(a)) - distance(p, bodyPos(b))
      if (delta) return delta
      const x = display(s, p, a),
        y = display(s, p, b)
      if (x !== y) return x - y
      const first = token(a, x),
        second = token(b, y)
      return first < second ? -1 : first > second ? 1 : 0
    })
  const bodies = s.bodies.filter((b) => !b.standing && distance(p, b) < 59 && corpseVisible(s, p, b))
  const b = bodies[0]
  if (b) {
    if (social(s.mode) && r !== 'professional')
      add('report' + b.id, '报警', () => meeting(s, p, '发现遗体', b.id), 0, 'urgent')
    if (r === 'mortician' && !p.exam.includes(b.id))
      add('inspect', '验尸', () => {
        p.exam.push(b.id)
        tell(s, p, '已采样，会议公布结果')
      })
    if (r === 'vulture' || (r === 'cannibal' && !p.eaten))
      add('eat' + b.id, '吞食遗体', () => {
        s.bodies.splice(s.bodies.indexOf(b), 1)
        p.eaten++
        if (s.mode === 'dine') s.limit -= 12000
      })
    if (['undertaker', 'looter'].includes(r) && !p.drag)
      add('drag', '拖动', () => {
        p.drag = b.id
      })
    if (r === 'initiate' && !night(s) && !b.used)
      add('ritual', '腐化仪式', () => {
        b.used = true
        for (let i = 0; i < 6; i++) s.tokens.push({ ...pos(b), x: b.x + 6 * i })
      })
  }
  if (p.drag) {
    add('drop', '放下遗体', () => {
      p.drag = 0
    })
    const tools = area(s, p.z).tools
    if (
      (s.map === 12 && insideDanger(dangerAreas(maps[12], '地陷'), p)) ||
      ['丢尸井', '悬崖', '虎笼'].some((k) => tools[k]?.some((i) => at(s, p, i, p.z)))
    )
      add('destroy', '销毁遗体', () => {
        s.bodies = s.bodies.filter((v) => v.id !== p.drag)
        p.eaten++
        if (r === 'looter') p.cd = Math.max(s.t, p.cd - 3000)
        p.drag = 0
      })
  }
  const skill = (key, label, fn, sec = 12) =>
    add(
      key,
      label,
      () => {
        p.skill = t + sec * 1000
        fn()
      },
      p.skill,
      'skill',
    )
  if (['sniper', 'birdwatcher'].includes(r))
    add('scope', p.scoped ? '收镜' : '开镜', () => {
      p.scoped = !p.scoped
    })
  if (r === 'medium')
    skill('seance', '通灵', () => tell(s, p, '幽灵总数 ' + (s.ps.length - live(s).length)), 2)
  if (r === 'astral')
    skill(
      'spirit',
      '灵魂出窍',
      () => {
        p.anchor = pos(p)
        p.spirit = t + 12000
      },
      22,
    )
  if (r === 'sensor')
    skill(
      'radar',
      '全图雷达',
      () => {
        p.radar = t + 6000
      },
      25,
    )
  if (r === 'scientist' && p.scans > 5)
    add('scan', p.scanning ? '关闭扫描' : '扫描遗体', () => {
      p.scanning = !p.scanning
    })
  if (r === 'invisibility' || r === 'camo')
    skill(
      'vanish',
      '隐身',
      () => {
        p.invisible = t + 6000
      },
      20,
    )
  if (r === 'drone')
    skill(
      'transform',
      p.drone ? '恢复原形' : '异形变身',
      () => {
        p.drone = !p.drone
      },
      2,
    )
  if (r === 'morphling' && p.sample)
    skill(
      'morph',
      '变形',
      () => {
        p.mask = p.sample
        p.maskEnd = t + 15000
        p.sample = 0
      },
      18,
    )
  if (r === 'warlock' && !s.event)
    for (const n of maps[8].nodes)
      skill('locust' + n.i, '蝗虫 · ' + n.title, () => trigger(s, '蝗虫群', n.i, p), 32)
  if (r === 'cuckoo' && p.eggs.length < 3) {
    const room = nearest(s, p)
    if (!p.eggs.some((e) => !e.host && e.i === room.i && e.z === p.z))
      skill(
        'egg',
        '在此产蛋',
        () => {
          p.eggs.push({ ...pos(p), i: room.i, at: t + 20000 })
        },
        16,
      )
  }
  if (r === 'spotter')
    skill(
      'ping',
      '侦察',
      () => {
        const q = live(s)
          .filter((v) => v.role === 'owl')
          .sort((a, b) => distance(p, a) - distance(p, b))[0]
        for (const v of live(s).filter((v) => v.team === '猎人')) {
          v.ping = t + 6000
          v.hot = !!q && distance(q, p) < 270
          v.center = pos(p)
        }
      },
      7,
    )
  if (['mummy', 'wereduck', 'dr_turducken'].includes(r))
    skill(
      'powerup',
      '强化',
      () => {
        for (const v of live(s))
          if (v.team === '怪物') {
            v.boost = t + 10000
            v.cd = Math.min(t + 2000, v.cd)
          }
      },
      25,
    )
  if (r === 'sin_eater') add('burst', '引爆', () => explode(s, p))
  for (const q of nearby) {
    const d = distance(p, bodyPos(q)),
      num = display(s, p, q),
      who = num ? ' · ' + num + '号' : ' · 匿名'
    if (
      d <= (r === 'sniper' && p.scoped ? 870 : r === 'swordsman' ? 260 : 58) &&
      mayStrike(s, p, q) &&
      !q.reaper
    ) {
      const label =
        {
          demolitionist: '安放炸弹',
          pelican: '吞下',
          esper: '诅咒',
          swordsman: '冲刺斩',
          carrier: '植入',
          sniper: '狙击',
          turduckens_monster: '蓄力',
        }[r] || (p.team === '怪物' ? '转化' : '击杀')
      add('attack' + token(q, num), label + who, () => strike(s, p, q), p.cd, 'attack')
    }
    if (d > 65) continue
    const on = (label, fn, sec) => skill('skill' + token(q, num), label + who, fn, sec)
    if (p.bomb && !q.bomb)
      add(
        'pass' + token(q, num),
        '传炸弹' + who,
        () => {
          q.bomb = p.bomb
          p.bomb = 0
        },
        0,
        'urgent',
      )
    if (p.cupid === q.id && p.slaps > t)
      add('slap', '扇耳光', () => {
        p.slap = true
        if (q.slap) {
          p.cupid = q.cupid = 0
          p.slap = q.slap = false
        }
      })
    switch (r) {
      case 'cuckoo':
        if (p.eggs.length < 3 && !p.eggs.some((e) => e.host === q.id))
          on('寄生鸟蛋', () => p.eggs.push({ host: q.id, at: t + 20000 }), 16)
        break
      case 'detective':
        if (!p.check)
          on('查验', () => {
            p.check = 1
            tell(s, p, q.kills ? '本轮杀过人' : '本轮没有杀人')
          })
        break
      case 'stalker':
        on('追踪', () => {
          p.track = q.id
        })
        break
      case 'silencer':
        on('禁言', () => {
          q.muted = true
        })
        break
      case 'party':
        on('变声', () => {
          q.party = true
        })
        break
      case 'morphling':
        on(
          '采样',
          () => {
            p.sample = q.mask || q.id
          },
          0,
        )
        break
      case 'preacher':
        if (q.team !== '鸭')
          on('赐票', () => {
            q.preached = true
          })
        break
      case 'cupid':
        if (!q.cupid && p.first !== q.id)
          on(
            p.first ? '配对' : '选定一人',
            () => {
              const first = by(s, p.first)
              if (!first || first.dead) {
                p.first = q.id
                return
              }
              first.cupid = q.id
              q.cupid = first.id
              first.slaps = q.slaps = t + 20000
              p.first = 0
              p.skill = t + 30000
            },
            1,
          )
        break
      case 'mime':
        on('镜像', () => {
          q.mirror = t + 7000
          q.lead = p.id
        })
        break
      case 'clown':
        on(
          '吹气球',
          () => {
            q.party = true
            if (++q.balloons >= 3) kill(s, q, p, '爆裂')
          },
          5,
        )
        break
      case 'witch_doctor':
        on('注视诅咒', () => {
          p.marked = q.id
          p.gaze = 0
        })
        break
      case 'pigeon':
      case 'crow':
        if (!p.infected.includes(q.id))
          on(
            r === 'pigeon' ? '感染' : '腐化',
            () => {
              p.infected.push(q.id)
            },
            3,
          )
        break
      case 'inquisitor':
        on('查腐化', () => tell(s, p, q.corrupt || q.team === '鸭' ? '已腐化' : '纯净'))
        break
      case 'seamstress':
        if (!p.check && p.first !== q.id)
          on(
            p.first ? '比较' : '选第一人',
            () => {
              if (!p.first) {
                p.first = q.id
                return
              }
              p.check = 1
              tell(s, p, p.first + ' 号腐化 ' + by(s, p.first).corrupt + ' / ' + num + ' 号腐化 ' + q.corrupt)
            },
            1,
          )
        break
      case 'chicken':
        if (q.team === p.team && q.hp < 3) on('治疗', () => q.hp++, 5)
        break
    }
  }
  return list
}
export function explode(s, p) {
  let count = 0
  for (const q of live(s)) if (q !== p && distance(q, p) < 132 && kill(s, q, p, '爆炸')) count++
  if (count < 2) kill(s, p, null, '爆炸')
  p.fuse = s.t + 60000
}
