import { dist, maps, reach, roomOf } from './maps.js'
import { inReach, taskLabel } from './missions.js'

const cooldown = (time) => (time > 0 ? '冷却 ' + Math.ceil(time / 1000) + 's' : '')

// The map and role determine the buttons. Moving, cooldowns and elimination only change their state.
export function controls(v, id) {
  const me = v.me
  const self = v.visible.find((p) => p.id === id)
  if (!self || !me || v.phase !== 'run') return []
  const m = maps[v.map],
    r = roomOf(m, self),
    room = m.rooms[r]
  const center = room && dist(room, self) <= reach.center
  const rift = me.role === 'rift'
  const local = [],
    separate = []
  const add = (list, type, label, hint, blocked = '', kind = '') => {
    const lock = me.transit ? '穿行中' : me.ghost && type !== 'task' ? '已出局' : blocked
    const option = { type, label, hint: lock || hint, enabled: !lock, kind }
    list.push(option)
    return option
  }
  const central = (type, label, hint, blocked = '', kind = '') =>
    add(local, type, label, hint, blocked || (center ? '' : '靠近中央台'), kind)
  const repair = !v.jam ? '暂无故障' : v.repairs.includes(r) ? '' : '前往故障舱'
  central('repair', '紧急抢修', room?.label, repair, 'warn')

  const job = me.jobs.find((j) => j.id === r && !j.done)
  const taskName = rift ? '模拟检修' : '检修终端'
  if (job) {
    const delay = Math.max(me.ready, job.until - v.elapsed)
    const blocked = !inReach(m, self, r)
      ? '靠近终端'
      : delay > 0
        ? '等待 ' + Math.ceil(delay / 1000) + 's'
        : ''
    add(local, 'task', taskName, taskLabel(v.map, job), blocked).job = job
  } else {
    add(local, 'task', taskName, '', me.jobs.every((j) => j.done) ? '已完成' : '靠近终端')
  }

  const hatch = room?.hatch
  const near = hatch && dist(hatch, self) <= reach.hatch
  add(
    local,
    'tunnel',
    '暗道',
    near ? '→ ' + m.rooms[hatch.to].label : '',
    near ? cooldown(me.hatchCD) : '靠近格栅',
    'secret',
  )
  if ([0, 2, 4].includes(v.map))
    central('device', m.device[1], room?.label, r === m.device[0] ? cooldown(v.deviceCD) : '前往' + m.rooms[m.device[0]].label)
  if (v.map === 3)
    central('ride', '乘车', '→ ' + m.rooms[r === 1 ? 7 : 1].label, [1, 7].includes(r) ? cooldown(me.jump) : '前往车头或尾舱')
  if (rift || me.role === 'tech')
    central('jump', '跃迁', '进入跃迁井', m.gates.includes(r) ? cooldown(me.jump) : '靠近跃迁井', 'secret')
  central('bridge', '展开浮桥', '连接 22s', v.bridge ? '已展开' : m.bridge.includes(r) ? '' : '靠近桥头')
  const call = !me.call ? '本局已使用' : v.jam ? '先排除故障' : r === 0 ? cooldown(me.callCD) : '前往中央台'
  add(separate, 'call', '召集会议', '本局一次', call || (center ? '' : '靠近中央台'))
  if (me.role === 'scan') add(separate, 'scan', '扫描', '全舱人数', cooldown(me.scan))
  else if (v.map === 1) central('scan', '阵列扫描', '全舱人数', r === 0 ? cooldown(me.scan) : '前往天穹厅')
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
    if (knife.enabled) knife.target = target.id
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
  // E selects a usable local interaction. Reporting, calling a meeting and role powers stay separate.
  const first = local.find((o) => o.enabled)
  if (first) {
    first.key = 'E'
    if (!first.kind) first.kind = 'primary'
  }
  return [...local, ...separate]
}
