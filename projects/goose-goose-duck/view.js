import { area, nearest, maps, pos, distance, sight, segment } from './maps.js'
import { live, by, remain } from './setup.js'
import { social, secrets, roleName } from './catalog.js'
import { actions, anonymous, display, visible, vision, corpseVisible, allied, bodyPos } from './abilities.js'
import { objectives, storm, night, outdoor } from './events.js'
export const discussing = (s) => ['talk', 'vote', 'result'].includes(s.phase)
export const muted = (s, p) => p.away || (!p.dead && discussing(s) && p.muted)
export function gain(s, p, q) {
  if (p === q || muted(s, p)) return 0
  if (s.phase === 'end' || s.phase === 'lobby') return 100
  if (s.phase === 'draft') return 0
  if (p.dead || q.dead) return p.dead && q.dead ? 100 : 0
  if (q.away) return 0
  if (p.stomach || q.stomach)
    return p.stomach === q.id || q.stomach === p.id || p.stomach === q.stomach ? 100 : 0
  if (p.private && p.link) return p.link === q.id ? 100 : 0
  if (discussing(s)) return 100
  if (p.mind && (p.curse > s.t || s.ps.some((v) => v.source === p.id && v.curse > s.t && !v.dead)))
    return (p.source === q.id && p.curse > s.t) || (q.source === p.id && q.curse > s.t) ? 95 : 0
  if (
    p.radio > s.t ||
    (p.phone > s.t && q.phone > s.t && s.event?.name !== '断电话') ||
    (p.team === '鸭' && q.team === '鸭' && s.event?.name === '心灵感应')
  )
    return 100

  if (q.listen > s.t) return 60
  const a = bodyPos(p),
    b = bodyPos(q),
    d = distance(a, b)
  if (d >= 245) return 0
  return Math.max(1, Math.round((1 - d / 245) * (sight(area(s, a.z), a, b) ? 100 : 24)))
}
export function voice(s, seats) {
  return {
    channel: discussing(s) ? 'meeting' : s.phase,
    rows: seats.map((id) => {
      const p = by(s, id)
      return p.bot || p.micOff || muted(s, p) || s.phase === 'draft'
        ? null
        : seats.map((to) => (by(s, to).deaf ? 0 : gain(s, p, by(s, to))))
    }),
  }
}
export function chat(s, p, line) {
  if (p.bot || muted(s, p) || p.said > s.t || s.phase === 'draft' || s.phase === 'lobby') return
  p.said = s.t + 850
  for (const q of s.ps)
    if (p === q || gain(s, p, q)) {
      const sender = s.phase === 'roam' && !p.dead ? display(s, q, p) : p.id
      q.chat.push({ id: sender, text: ((p.party && discussing(s)) || p.balloons ? '♫ 啾啾 · ' : '') + line })
      q.chat = q.chat.slice(-16)
    }
}
function privateStatus(s, p) {
  const info = []
  if (p.dead) info.push('幽灵')
  if (p.jailed) info.push('被关押，等待开门')
  if (p.hidden) info.push('已隐藏')
  if (p.stomach) info.push('鹈鹕腹中')
  if (p.departure > s.t) info.push('渡船即将启航 · ' + remain(s, p.departure))
  if (p.ride) info.push(p.ride.key + '途中')
  if (p.rabbit) info.push('兔子 · 撑到超时')
  if (p.anchor) info.push('灵魂出窍')
  if (p.food || p.water) info.push(p.food ? '已取食物' : '已装水')
  if (p.love) info.push('恋人 ' + p.love + ' 号')
  if (p.private) info.push('共生私聊中')
  if (p.mind && (p.curse > s.t || s.ps.some((v) => v.source === p.id && v.curse > s.t && !v.dead)))
    info.push('心灵私聊中')
  if (p.link) info.push('共生 ' + p.link + ' 号')
  if (p.cupid) info.push('连线 ' + p.cupid + ' 号')
  if (p.mark) info.push('目标 ' + p.mark + ' 号')
  if (p.bounty) info.push('赏金 ' + p.bounty)
  if (s.map === 9) info.push('腐化 ' + p.corrupt)
  if (s.map === 11) info.push('票券 ' + p.tickets)
  if (s.mode === 'chicken') info.push('生命 ' + p.hp)
  if (p.invisible > s.t) info.push('视野已隐藏')
  if (p.role === 'scientist') info.push('电量 ' + Math.round(p.scans))
  if (p.role === 'hawk') info.push('充能 ' + Math.floor(p.charge) + '%')
  if (p.role === 'vulture') info.push('进食 ' + p.eaten + '/' + Math.floor(s.ps.length / 3))
  if (p.role === 'cuckoo') info.push('已孵化 ' + p.eggs.filter((e) => e.at <= s.t).length + '/3')
  if (p.infected.length) info.push('感染 ' + p.infected.length)
  if (p.shots) info.push('刀数 ' + p.shots)
  if (p.charging) info.push('蓄力中')
  if (p.first) info.push('已选 ' + p.first + ' 号')
  if (p.preached && discussing(s)) info.push('票权提升')
  if (p.bonus && discussing(s)) info.push('法医加票')
  if (p.role === 'engineer' && p.signalEnd > s.t) info.push('破坏信号 · ' + p.signal.title)
  if (p.mask) info.push('外观 ' + p.mask + ' 号')
  if (p.balloons) info.push('气球 ' + p.balloons)
  for (const [key, label] of Object.entries({
    bomb: '炸弹',
    boost: '加速',
    curse: '诅咒',
    freeze: '冻结',
    fuse: '引爆',
    slaps: '解链',
    reaper: '死神',
    radio: '广播',
    phone: '电话',
    revenge: '复仇',
    invisible: '隐身',
    bite: '转化',
    mirror: '镜像',
  }))
    if (p[key] > s.t) info.push(label + ' ' + remain(s, p[key]) + '秒')
  return info
}
function markers(s, p) {
  const pins = [],
    t = s.t
  const pin = (q, label, kind = 'track') => pins.push({ ...pos(q), label, kind })
  for (const egg of p.eggs) pin(egg.host ? by(s, egg.host) : egg, egg.at <= t ? '已孵化' : '鸟蛋', 'egg')
  if (p.signalEnd > t) pin(p.signal, '破坏信号')
  const target = by(s, p.track || (p.role === 'serial_killer' && p.mark) || (!p.jobs.length && p.rival))
  if (target && !target.dead) pin(bodyPos(target), '目标')
  if (p.role === 'vulture' || p.scanning) for (const b of s.bodies) pin(b, '遗体', 'body')
  for (const q of live(s)) {
    if (q.stomach || q === p) continue
    if (
      p.radar > t ||
      (p.team === '鸭' && s.event?.name === '千里眼') ||
      (p.role === 'tracker' && storm(s) && outdoor(s, q))
    )
      pin(bodyPos(q), '信号')
  }
  return pins
}
export const skipOnly = (p) => ['falcon', 'pelican', 'parasite'].includes(p.role)
export function project(s, seat) {
  const p = by(s, seat),
    t = s.t,
    phase = s.phase,
    show = phase === 'end',
    meet = discussing(s)
  const data = {
    phase,
    map: s.map,
    mode: s.mode,
    round: s.round,
    seconds: remain(s, s.end || s.limit),
    roster: s.ps.map((q) => ({
      id: q.id,
      color: q.color,
      ...(meet || show ? { dead: !!q.dead } : {}),
      ...(show ? { role: q.role, team: q.team, bounty: q.bounty } : {}),
      ...(meet ? { voted: q.ballot !== null } : {}),
    })),
  }
  if (phase === 'lobby') return data
  if (show) return { ...data, winners: s.winners, reason: s.reason }
  if (phase === 'draft')
    return {
      ...data,
      pool: s.pool,
      taken: s.taken,
      options: p && p.id === s.order[0] ? s.options : [],
      selected: p?.role || '',
    }
  data.news = s.newsEnd > t ? s.news : ''
  data.progress = s.progress
  data.total = s.total
  data.finale = remain(s, s.finale)
  if (meet)
    Object.assign(data, {
      duration: phase === 'vote' ? s.vote : phase === 'talk' ? s.talk : 5,
      report: s.report,
      reporter: s.reporter,
      victim: s.victim,
      ...(phase === 'result' ? { result: s.result, count: s.count } : {}),
    })
  if (!p) return data
  const self = (data.self = {
    id: p.id,
    role: p.role,
    team: p.team,
    dead: !!p.dead,
    info: privateStatus(s, p),
    note: p.until > t ? p.note : '',
    chat: p.chat,
    muted: !!muted(s, p),
    micOff: !!p.micOff,
    deaf: !!p.deaf,
    allies: s.ps.filter((q) => allied(s, p, q)).map((q) => q.id),
  })
  if (meet) {
    Object.assign(self, {
      ballot: p.ballot,
      skip: skipOnly(p),
      away: !!p.away,
      suspects: p.suspects,
      guess:
        !p.dead &&
        phase === 'vote' &&
        ((p.role === 'assassin' && p.guesses < 2) ||
          (p.role === 'high_priest' && p.corrupt >= 6) ||
          p.role === 'magpie' ||
          (p.role === 'raven' && !!p.away && !p.tried)),
      exams: p.exam.map((id) => id + '号 ' + roleName(by(s, id).role)),
    })
    if (!p.away) return data
  }
  const e = s.event
  const showEvent = e && (!secrets.includes(e.name) || p.team === '鸭')
  data.field = {
    night: night(s),
    storm: storm(s),
    blocked: s.blocked,
    beast: s.beast || null,
    warning: s.warning || null,
    ray: s.ray || null,
    ring: s.ring || 0,
    alert: showEvent
      ? {
          name: e.name,
          i: e.node,
          z: e.lower ? 1 : 0,
          remaining: remain(s, e.end),
          fraction: e.end ? Math.max(0, (e.end - s.t) / (e.end - e.id)) : 0,
          critical: e.critical,
          urgent: e.urgent,
          left: e.need - e.done.length,
          monster: e.monster || null,
          rabbits: e.rabbits?.map(pos) || [],
        }
      : null,
    tokens: s.tokens.filter((q) => distance(q, p) < vision(s, p)),
    pins: markers(s, p),
    jobs: p.stomach || meet ? [] : objectives(s, p),
    vision: vision(s, p),
    room: nearest(s, p).i,
    bodies: meet
      ? s.trail
      : s.bodies
          .filter((b) => corpseVisible(s, p, b))
          .map((b) => ({ ...pos(b), id: b.id, standing: !!b.standing })),
    units: s.ps
      .filter((q) => visible(s, p, q))
      .map((q) => {
        const id = display(s, p, q),
          demon = night(s) || e?.name === '恶魔变身'
        return {
          ...pos(p === q ? p : bodyPos(q)),
          id,
          color: demon ? 'demon' : q.rabbit ? 'rabbit' : id ? by(s, id).color : 'light_gray',
          ghost: !!q.dead,
          me: p === q,
          ally: !!id && allied(s, p, by(s, id)),
          moving: !!q.moving,
          flip: !!q.flip,
        }
      })
      .sort((a, b) => a.y - b.y || a.x - b.x),
    actions: actions(s, p).map(({ run, ...a }) => a),
    ...(p.ping > t ? { ping: p.center, hot: p.hot } : {}),
  }
  Object.assign(self, {
    ...pos(p),
    cd: remain(s, p.cd),
    anchor: p.anchor || null,
    scope: !!p.scoped || p.scope > t,
    hidden: !!p.hidden,
    inside: !!p.stomach,
    puzzle: p.puzzle || null,
    steer:
      !meet &&
      !p.dead &&
      !p.hidden &&
      !p.stomach &&
      !p.jailed &&
      !p.ride &&
      !p.puzzle &&
      !p.anchor &&
      !p.drone &&
      !(p.freeze > t || p.mirror > t) &&
      !s.blocked.length &&
      s.map !== 8 &&
      e?.name !== '锁门' &&
      e?.name !== '随机锁门',
    walking: !!p.path.length,
    route: p.path.map(pos),
  })
  return data
}
