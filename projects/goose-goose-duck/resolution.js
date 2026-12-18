import { dangerAreas, insideDanger } from './hazards.js'
import { visible } from './perception.js'
import { social, roleName } from './catalog.js'
import { live, by, announce, tell, spawn, place, pick, mix, assignTasks } from './setup.js'
import { maps, pos, distance, segment, area, sight } from './maps.js'

export function win(s, why, group) {
  if (s.phase === 'end') return
  for (const p of s.ps) {
    if (p.role === 'gravy' && p.dead) p.bounty = 0
    if (p.role === 'bodyguard' && p.mark && !by(s, p.mark).dead) p.bounty = 5
  }
  s.phase = 'end'
  s.reason = why
  s.winners = s.ps
    .filter((p) => (Array.isArray(group) ? group.includes(p.id) : p.team === group))
    .map((p) => p.id)
}
const solo = (s, p, why) => win(s, roleName(p.role) + ' · ' + why, [p.id])
export function check(s) {
  if (!['roam', 'talk', 'vote'].includes(s.phase)) return
  const alive = live(s),
    all = alive.length,
    has = (t) => alive.some((p) => p.team === t),
    timeout = s.limit && s.t >= s.limit
  const tasks = s.total > 0 && s.progress >= s.total
  if (s.mode === 'hunt' || s.mode === 'hoot') {
    const hunt = s.mode === 'hunt',
      prey = hunt ? '鹅' : '猫头鹰',
      hunter = hunt ? '鸭' : '猎人'
    if (!has(prey)) win(s, '追猎成功', hunter)
    else if (timeout || !has(hunter) || (!hunt && tasks)) win(s, '成功逃脱', prey)
    return
  }
  if (s.mode === 'dine') {
    if (!has('蓝队')) win(s, '红队清场', '红队')
    else if (timeout || !has('红队')) win(s, '蓝队成功拖延', '蓝队')
    return
  }
  if (s.mode === 'trick') {
    if (!alive.some((p) => p.role === s.monster) || timeout) win(s, '村民守住了小镇', '村民')
    else if (!has('村民')) win(s, '村民全部转化', '怪物')
    else if (tasks && s.phase === 'roam') meeting(s, null, '村民任务完成')
    return
  }
  if (s.mode === 'chicken') {
    const teams = [...new Set(alive.map((p) => p.team))]
    if (teams.length < 2 || timeout) {
      const health = teams.map((t) => alive.reduce((n, p) => n + (p.team === t ? p.hp : 0), 0))
      const best = teams.filter((_, i) => health[i] === Math.max(...health))
      win(
        s,
        '小队生存赛结束',
        s.ps.filter((p) => best.includes(p.team)).map((p) => p.id),
      )
    }
    return
  }
  const ducks = alive.filter((p) => p.team === '鸭').length
  const role = (r) => alive.find((p) => p.role === r)
  // A swallowed seat remains alive until a meeting and can still be rescued.
  // Only the pelican's own survival conditions count players outside its stomach.
  const pelican = role('pelican')
  const outside = pelican ? alive.filter((p) => p.stomach !== pelican.id).length : all
  if (pelican && outside === 1) return solo(s, pelican, '最后幸存者')
  for (const p of alive) {
    const allInfected = alive.every((q) => q === p || p.infected.includes(q.id))
    if (p.role === 'pigeon' && allInfected) return solo(s, p, '全员感染')
    if (p.role === 'vulture' && p.eaten >= Math.floor(s.ps.length / 3)) return solo(s, p, '进食达标')
    if (p.role === 'magpie' && p.hits >= 3) return solo(s, p, '本次会议猜中三人')
    if (p.role === 'cuckoo' && p.eggs.filter((e) => e.at <= s.t).length >= 3)
      return solo(s, p, '三枚鸟蛋已孵化')
    if (p.role === 'crow' && allInfected && !p.reaper) {
      p.reaper = s.t + 30000
      p.cd = s.t
      announce(s, '死神乌鸦降临')
    }
    if (all === 1 && ['crow', 'hawk', 'raven', 'falcon'].includes(p.role)) return solo(s, p, '最后幸存者')
  }
  if (tasks) return win(s, '鹅阵营完成了全部任务', '鹅')
  if (!ducks && !alive.some((p) => ['falcon', 'pelican', 'raven', 'hawk', 'crow'].includes(p.role)))
    return win(s, '威胁已全部清除', '鹅')
  if (s.event?.critical && s.event.end <= s.t) {
    return win(
      s,
      s.event.name + '未及时修复',
      s.ps.filter((p) => p.team === '鸭' || (p.rabbit && !p.dead)).map((p) => p.id),
    )
  }
  // Rulebook p. 2, §1.3. P3 duck parity precedes P4 lovers. If the last
  // falcon dies leaving a couple and another duck, the two ducks win.
  if (ducks && ducks * 2 >= all && !role('falcon')) return win(s, '鸭阵营达到人数均势', '鸭')
  if (all <= 3) {
    const couple = alive.find((p) => p.love && !by(s, p.love).dead)
    if (couple) return win(s, '恋人携手生还', [couple.id, couple.love])
  }
  const falcon = role('falcon')
  const last =
    all <= 3 && falcon && !falcon.stomach ? falcon : outside <= 3 && (pelican || role('survivalist'))
  if (last) {
    if (s.finalist !== last.id) {
      s.finalist = last.id
      s.finale = s.t + 45000
    }
    if (s.t >= s.finale) win(s, '最后三人倒计时结束', last.role === 'survivalist' ? '鹅' : [last.id])
    return
  }
  s.finale = 0
  s.finalist = 0
}
export function grantRevenge(s, avenger, victim, killer) {
  if (avenger.role !== 'avenger' || !killer || killer === avenger.id || victim === avenger.id) return
  // A victim may be seen dying, then discovered repeatedly or dragged past us.
  const seen = (avenger.witnessed ??= [])
  if (seen.includes(victim)) return
  seen.push(victim)
  avenger.revenge = s.t + 10000
  avenger.cd = s.t
}
export function kill(s, p, killer = null, cause = '刀击', erase = false) {
  if (!p || p.dead || p.reaper > s.t || (cause === '环境' && p.role === 'adventurer')) return false
  if (cause === '刀击' && killer) {
    if (
      p.role === 'gravy' &&
      live(s).some(
        (q) => q !== p && q !== killer && !q.stomach && distance(q, p) < 92 && sight(area(s, p.z), p, q),
      )
    )
      return false
    const guard = live(s).find(
      (q) =>
        q.role === 'bodyguard' &&
        q.mark === p.id &&
        !q.stomach &&
        segment(q, killer, p) < 20 &&
        sight(area(s, p.z), q, p) &&
        sight(area(s, p.z), q, killer) &&
        distance(q, killer) < distance(killer, p) &&
        distance(q, p) < distance(killer, p),
    )
    if (guard) p = guard
  }
  if (p.anchor) place(p, p.anchor)
  if (killer && s.phase === 'roam')
    for (const q of live(s)) {
      if (q.role === 'avenger' && distance(q, p) < 145 && visible(s, q, p) && visible(s, q, killer))
        grantRevenge(s, q, p.id, killer.id)
    }
  p.dead = true
  p.hidden = false
  p.jailed = false
  p.stomach = 0
  p.puzzle = null
  p.anchor = null
  p.path = []
  p.drag = 0
  p.bomb = 0
  p.ride = null
  p.revenge = 0
  const sinkhole = s.map === 12 && insideDanger(dangerAreas(maps[12], '地陷'), p)
  if (!erase && !sinkhole)
    s.bodies.push({
      ...pos(p),
      id: p.id,
      killer: killer?.id || 0,
      t: s.t,
      invisible: killer?.role === 'professional',
      standing: killer?.role === 'swordsman' && cause === '斩击',
    })
  for (const q of s.ps) {
    if (q.stomach === p.id) {
      q.stomach = 0
      place(q, p)
    }
    if (q.team === '鹅' && p.role === 'celebrity') tell(s, q, '网红 ' + p.id + ' 号已遇害')
  }
  if (killer) {
    killer.kills++
    if (killer.role === 'identity_thief') killer.mask = p.id
    if (killer.role === 'hitman' && killer.mark === p.id) killer.bounty += 5
    if (p.role === 'canadian' && ['刀击', '斩击'].includes(cause) && killer.role !== 'professional')
      s.auto = { at: s.t + 1000, id: killer.id, victim: p.id }
    if (killer.role === 'sheriff' && p.team === '鹅') kill(s, killer, null, '殉职')
  }
  for (const id of [p.love, p.link, p.cupid]) if (id) kill(s, by(s, id), null, '连带', erase)
  return true
}
export function meeting(s, p, why, victim = 0) {
  if (s.phase !== 'roam' || (!social(s.mode) && s.mode !== 'trick')) return
  for (const q of s.ps) if (q.stomach) kill(s, q, null, '消化', true)
  s.phase = 'talk'
  s.end = s.t + s.talk * 1000
  s.auto = null
  s.report = why
  s.reporter = p?.id || 0
  s.victim = victim
  s.sacrifice = why === '献祭会议'
  if (s.event && !s.event.lower && !(s.event.name === '关灯' && [4, 11].includes(s.map))) s.event = null
  const body = s.bodies.find((b) => b.id === victim)
  s.trail = s.bodies.map((b) => ({ ...pos(b), id: b.id }))
  for (const q of s.ps) {
    if (q.anchor) place(q, q.anchor)
    Object.assign(q, {
      path: [],
      anchor: null,
      puzzle: null,
      hidden: false,
      mask: 0,
      drag: 0,
      rabbit: false,
      infected: [],
      hits: 0,
      ballot: null,
      bonus: 0,
      suspects: [],
      bomb: 0,
      dx: 0,
      dy: 0,
      ride: null,
      departure: null,
      food: false,
      water: false,
      radio: 0,
      phone: 0,
      private: false,
      mind: false,
      scoped: false,
      scope: 0,
    })
    if (q.exam.length)
      tell(s, q, '验尸结果　' + q.exam.map((id) => id + '号 ' + roleName(by(s, id).role)).join(' · '))
  }
  if (p && victim && p.role === 'coroner') p.bonus = 1
  if (p && body && p.role === 'fortune_teller') {
    const others = mix(
      live(s)
        .filter((q) => q !== p)
        .map((q) => q.id),
    )
    p.suspects = mix([...new Set([body.killer, ...others].filter(Boolean))].slice(0, 3))
  }
  s.bodies = []
}
export function guess(s, p, target, r) {
  const q = by(s, target)
  if (!q || p === q || q.dead || p.dead || s.phase !== 'vote' || p.guessEnd > s.t) return
  switch (p.role) {
    case 'assassin':
      if (p.guesses >= 2) return
      p.guesses++
      break
    case 'high_priest':
      if (p.corrupt < 6) return
      p.corrupt -= 6
      break
    case 'magpie':
      break
    case 'raven':
      if (!p.away || distance(p, q) > 65 || p.tried) return
      p.tried = true
      break
    default:
      return
  }
  p.guessEnd = s.t + 500
  if (q.role === r) {
    kill(s, q, null, '猜中', true)
    p.hits++
    announce(s, q.id + ' 号在会议中遇害')
  } else if (p.role === 'high_priest') announce(s, '大祭司猜测失误')
  else if (p.role === 'raven') tell(s, p, '职业判断错误')
  else kill(s, p, null, '猜错', true)
}
export function tally(s) {
  const voters = live(s),
    count = {},
    who = {}
  for (const p of voters) {
    let id = p.ballot || 0
    if (id && by(s, id)?.dead) continue
    count[id] = (count[id] || 0) + 1 + p.bonus + (p.preached ? 3 : 0)
    ;(who[id] ??= []).push(p)
  }
  let max = Math.max(...Object.values(count))
  let leaders = Object.keys(count)
    .map(Number)
    .filter((id) => count[id] === max)
  if (leaders.length > 1) leaders = leaders.filter((id) => by(s, id)?.role !== 'politician')
  let out = leaders.length === 1 ? by(s, leaders[0]) : null
  if (out?.role === 'turduckens_monster') out = null
  for (const p of voters) {
    const votes = who[p.id] || []
    p.votes += count[p.id] || 0
    if (p.role === 'lobbyist' && p.votes >= 3 && !p.earned) {
      p.earned = true
      p.shots++
    }
    if (votes.length === 1) {
      if (votes[0].role === 'spy') tell(s, votes[0], p.id + ' 号是' + roleName(p.role))
      if (votes[0].role === 'snitch' && p.role !== 'politician') p.jailed = true
    }
  }
  const voted = !!out
  if (s.sacrifice && !out) out = pick(voters.filter((p) => p.team !== '鸭' && !p.role.includes('dodo')))
  s.result = out ? out.id + ' 号被' + (voted ? '放逐' : '献祭') : '本次无人出局'
  s.count = count
  if (out) {
    const dodo =
      voted && (out.role === 'dodo_bird' || (out.role === 'dueling_dodos' && by(s, out.rival).dead))
    kill(s, out, null, '放逐', true)
    if (dodo) return solo(s, out, '被投票放逐')
  }
  s.phase = 'result'
  s.end = s.t + 4500
}
export function resume(s) {
  s.phase = 'roam'
  s.round++
  s.end = 0
  s.bell = s.t + 13000
  s.blocked = []
  s.trail = []
  s.bodies = []
  for (const [i, p] of s.ps.entries()) {
    spawn(s, p, i)
    if (p.jailed) place(p, maps[s.map].nodes[maps[s.map].tools.监狱[0]])
    Object.assign(p, {
      cd: s.t + s.kill * 1000,
      ballot: null,
      muted: false,
      party: false,
      preached: false,
      mask: 0,
      kills: 0,
      exam: [],
      tried: false,
      away: false,
      scoped: false,
      invisible: 0,
      mirror: 0,
      curse: 0,
      check: 0,
      first: 0,
      marked: 0,
      food: false,
      water: false,
      freeze: 0,
      track: 0,
    })
    if (s.mode === 'trick') assignTasks(s, p)
  }
  if (s.mode === 'trick') {
    s.total = live(s)
      .filter((q) => q.team === '村民')
      .reduce((a, q) => a + q.jobs.length, 0)
    s.progress = 0
  }
  check(s)
}
