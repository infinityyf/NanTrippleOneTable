import { dist, maps, reach, roomOf } from './maps.js'
import { inReach, taskLabel } from './missions.js'

const cooldown = (time) => (time > 0 ? '冷却 ' + Math.ceil(time / 1000) + 's' : '')

// Derive controls from the same personal view the player sees. Rules validate every action again.
export function controls(v, id) {
  const me = v.me
  const self = v.visible.find((p) => p.id === id)
  if (!self || !me || me.transit || v.phase !== 'run') return []
  const m = maps[v.map],
    r = roomOf(m, self),
    room = m.rooms[r]
  const center = room && dist(room, self) <= reach.center
  const rift = me.role === 'rift'
  const local = [],
    separate = []
  const add = (list, type, label, hint, blocked = '', kind = '') => {
    const option = { type, label, hint: blocked || hint, enabled: !blocked, kind }
    list.push(option)
    return option
  }
  const central = (type, label, hint, blocked = '', kind = '') =>
    add(local, type, label, hint, center ? blocked : '靠近中央台', kind)
  if (!me.ghost && v.jam && v.repairs.includes(r)) central('repair', '紧急抢修', room.label, '', 'warn')

  const job = me.jobs.find((j) => j.id === r && !j.done)
  if (job) {
    const delay = Math.max(me.ready, job.until - v.elapsed)
    const blocked = !inReach(m, self, r)
      ? '靠近终端'
      : delay > 0
        ? '等待 ' + Math.ceil(delay / 1000) + 's'
        : ''
    add(local, 'task', rift ? '模拟检修' : '检修终端', taskLabel(v.map, job), blocked).job = job
  }

  if (!me.ghost) {
    const hatch = room?.hatch
    if (hatch) {
      const near = dist(hatch, self) <= reach.hatch
      add(
        local,
        'tunnel',
        '暗道',
        near ? '→ ' + m.rooms[hatch.to].label : '',
        near ? cooldown(me.hatchCD) : '靠近格栅',
        'secret',
      )
    }
    if (r === m.device[0] && [0, 2, 4].includes(v.map))
      central('device', m.device[1], room.label, cooldown(v.deviceCD))
    if (v.map === 3 && [1, 7].includes(r))
      central('ride', '乘车', '→ ' + m.rooms[r === 1 ? 7 : 1].label, cooldown(me.jump))
    if (m.gates.includes(r) && (rift || me.role === 'tech'))
      central('jump', '跃迁', '进入跃迁井', cooldown(me.jump), 'secret')
    if (m.bridge.includes(r) && !v.bridge) central('bridge', '展开浮桥', '连接 22s')
    if (r === 0 && me.call)
      central('call', '召集会议', '本局一次', v.jam ? '先排除故障' : cooldown(me.callCD))
    if (me.role === 'scan') add(separate, 'scan', '扫描', '全舱人数', cooldown(me.scan))
    else if (v.map === 1 && r === 0) central('scan', '阵列扫描', '全舱人数', cooldown(me.scan))
    if (rift) {
      const target = v.visible
        .filter((p) => p.id !== id && !p.ghost && !me.allies.includes(p.id) && dist(self, p) <= reach.pulse)
        .sort((a, b) => dist(self, a) - dist(self, b))[0]
      add(separate, 'jam', '制造故障', '干扰通讯', v.jam ? '故障中' : cooldown(v.jamCD), 'warn')
      const knife = add(
        separate,
        'disable',
        '击杀',
        target ? target.id + ' 号' : '',
        cooldown(me.cd) || (target ? '' : '靠近目标'),
        'knife',
      )
      knife.key = 'Q'
      knife.target = target?.id
    }
    const body = v.lost.find((p) => dist(self, p) < reach.report)
    add(
      separate,
      'report',
      '报告尸体',
      body ? body.id + ' 号' : '',
      body ? '' : v.lost.length ? '靠近尸体' : '附近无尸体',
      'warn',
    ).key = 'R'
  }
  if (!local.length) add(local, 'interact', '交互', '', me.ghost ? '靠近任务终端' : '靠近设备')
  // E never fires a role power or reports a body. Those have dedicated controls.
  const first = local.find((o) => o.enabled) || local[0]
  if (first.type !== 'call') first.key = 'E'
  if (!first.kind) first.kind = 'primary'
  // Extra room actions grow upward. Keep the knife above E and report beside E.
  return [...local.filter((o) => o !== first), ...separate, first]
}
