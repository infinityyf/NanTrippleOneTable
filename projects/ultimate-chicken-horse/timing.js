// In-memory, per controlling client. No extra packets or persisted data.
const record = (list, n) => {
  if (n < 0 || !Number.isFinite(n)) return
  if (list.length === 96) list.shift()
  list.push(n)
}
function summary(list) {
  if (!list.length) return '—'
  const values = list.slice().sort((a, b) => a - b)
  const p = (q) => values[Math.ceil(q * values.length) - 1].toFixed(1)
  return p(0.5) + ' / ' + p(0.95) + ' ms · ' + list.length + ' 次'
}
export class Timing {
  motion = []
  inputs = []
  replies = []
  gaps = []
  animationGaps = []
  drawGaps = []
  extraDraws = 0
  expired = 0
  outstanding = []
  clearPhase() {
    this.outstanding.length = 0
    this.probe = this.pose = this.lastView = null
    this.lastAnimation = this.lastDraw = null
  }
  animation(now) {
    if (this.lastAnimation != null) record(this.animationGaps, now - this.lastAnimation)
    this.lastAnimation = now
  }
  key(seq, mask, previous, at) {
    if (mask === previous) return
    if (this.outstanding.length >= 32) this.outstanding.shift()
    this.outstanding.push({ seq, at })
    const p = this.pose
    if (!p || !p.ground || p.dead || p.out || p.finish || p.cannon) return
    // Measure a standing start, or the ascent of a grounded jump. Continuing
    // motion is not evidence that the new key has affected the sprite.
    if (mask & 4 && !(previous & 4)) this.probe = { at, axis: 'y', dir: -1, initial: p.y }
    else if (!(previous & 3) && ((mask & 3) === 1 || (mask & 3) === 2) && Math.abs(p.vx) < 0.01)
      this.probe = { at, axis: 'x', dir: mask & 1 ? -1 : 1, initial: p.x }
  }
  view(seq, now) {
    if (this.lastView != null) record(this.gaps, now - this.lastView)
    this.lastView = now
    while (this.outstanding.length && this.outstanding[0].seq <= seq) {
      record(this.inputs, now - this.outstanding.shift().at)
    }
  }
  rendered(p, now, extra = false) {
    if (this.lastDraw != null) record(this.drawGaps, now - this.lastDraw)
    this.lastDraw = now
    if (extra) this.extraDraws++
    this.pose = p
    const e = this.probe
    if (!e) return
    if (now - e.at > 300) {
      this.expired++
      this.probe = null
    } else if (!p || p.dead || p.out || p.finish || p.cannon) this.probe = null
    else if ((p[e.axis] - e.initial) * e.dir > 0.002) {
      record(this.motion, now - e.at)
      this.probe = null
    }
  }
  receipt(elapsed) {
    record(this.replies, elapsed)
  }
  text() {
    return [
      '本局延迟   中位数 / P95',
      '起步与起跳绘制  ' + summary(this.motion),
      '按键确认视图  ' + summary(this.inputs),
      '操作回执  ' + summary(this.replies),
      '竞速收包间隔  ' + summary(this.gaps),
      '动画回调间隔  ' + summary(this.animationGaps),
      '画布绘制间隔  ' + summary(this.drawGaps),
      '本局补绘 ' + this.extraDraws + ' 次 · 位移超时 ' + this.expired + ' 次',
    ].join('\n')
  }
}
