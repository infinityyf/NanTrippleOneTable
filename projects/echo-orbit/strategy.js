import { inReach } from './missions.js'
import { maps, reach, roomOf, dist, jobCode } from './maps.js'

// A bot uses only its personal projection, the roster and its own work timer and destination.
export function decide(v, id, seats, work, destination) {
  const { me, meeting: g, elapsed: t } = v
  const result = (action, wait = 360, work = 0) => ({ action, wait, work })
  const bad = me.role === 'rift'
  const m = maps[v.map]
  if (g) {
    if (me.ghost || me.voted >= 0) return result(null, 3000)
    const suspect = me.clue || (bad && g.caller !== id && !me.allies.includes(g.caller) ? g.caller : 0)
    if (!g.chat.some((e) => e.id === id)) {
      const text = me.clue
        ? '我目击了 ' + me.clue + ' 号释放脉冲。'
        : suspect
          ? '我怀疑 ' + suspect + ' 号，报告得太快了。'
          : g.caller === id
            ? g.found
              ? '我发现了 ' + g.found + ' 号的尸体，附近还有谁？'
              : '大家说说刚才在哪个舱室吧。'
            : id % 2
              ? '我没看清，先听大家说。'
              : '刚才有人经过' + m.rooms[me.jobs[0].id].label + '吗？'
      return result({ type: 'say', text }, 2100)
    }
    if (g.discussion) return result(null, g.discussion + 1100 + id * 610)
    const testimony = g.chat
      .map((c) => Number(c.text.match(/^我目击了 (\d+) 号释放脉冲。$/)?.[1]))
      .find((target) => seats.includes(target) && target !== id && !g.dead.includes(target))
    const target = suspect || (!bad && id % 3 !== 0 ? testimony : 0) || 0
    return result({ type: 'vote', target: g.dead.includes(target) ? 0 : target }, 5000)
  }
  const self = v.visible.find((p) => p.id === id)
  if (!self || me.transit) return result(null)
  const go = (to, goal = 'center') => {
    const h = m.rooms[here]?.hatch
    if (h && !me.ghost && !me.hatchCD && dist(m.rooms[h.to], m.rooms[to]) + 750 < dist(self, m.rooms[to])) {
      if (near(h) <= reach.hatch) return result({ type: 'tunnel' })
      to = here
      goal = 'hatch'
    }
    const next = to + (goal === 'station' ? 100 : goal === 'hatch' ? 200 : 0)
    return next === destination ? result(null) : { ...result(null), destination: next }
  }
  const near = (p) => dist(p, self)
  const here = roomOf(m, self)
  const follow = (p) =>
    result({ type: 'move', x: (p.x - self.x) / near(p), y: (p.y - self.y) / near(p) }, 210)
  if (!me.ghost && !bad && v.lost.length) {
    const p = v.lost[0]
    if (near(p) < reach.report) return result({ type: 'report' })
    return follow(p)
  }
  if (!me.ghost && bad) {
    const possible = v.visible
      .filter((p) => p.id !== id && !me.allies.includes(p.id))
      .sort((a, b) => near(a) - near(b))
    if (!v.jam && !v.jamCD && t > 24000) return result({ type: 'jam' })
    if (!me.cd && possible.length && (possible.length === 1 || t > 52000)) {
      const victim = possible[0]
      if (near(victim) <= reach.pulse) return result({ type: 'disable', target: victim.id }, 700)
      return follow(victim)
    }
  }
  const ready = here >= 0 && near(m.rooms[here]) < 70
  if (!bad && !me.ghost && v.jam && (id % 2 || v.jam < 20000)) {
    if (v.repairs.includes(here) && ready) return result({ type: 'repair' }, 1000)
    return go(v.repairs[id % v.repairs.length])
  }
  if (!me.ghost && ready && !v.bridge && m.bridge.includes(here)) return result({ type: 'bridge' })
  const order = me.jobs.slice(id % 4).concat(me.jobs.slice(0, id % 4))
  const job = order.find((j) => !j.done && j.until <= t)
  if (job && (!bad || me.cd)) {
    if (here !== job.id || !inReach(m, self, here)) return go(job.id, 'station')
    if (!work || work > t) return result(null, 460, work || t + 5600 + (id % 3) * 830)
    return result({ type: 'task', id: job.id, answer: jobCode(job) }, 640)
  }
  if (me.ghost) return result(null, 2000)
  if (destination !== undefined) return result(null)
  return go((id * 3 + Math.floor(t / 4600)) % m.rooms.length)
}
