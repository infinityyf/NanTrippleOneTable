import { Worker } from 'node:worker_threads'
import { ensure, principal, subject, Problem } from './security.js'

const errors = {
  UNAVAILABLE: [503, '反馈暂时不可用，请稍后再试'],
  INVALID: [400, '请检查反馈内容'],
  BAD_IMAGE: [400, '图片格式或尺寸有误，请重新选择'],
  MOTION_DISABLED: [503, '短片归档暂不可用，请移除短片后重试'],
  ID_REUSED: [409, '反馈内容已变更，请重新提交'],
  IMAGES_BUSY: [429, '图片额度不足，请移除图片后发送文字'],
  QUEUE_FULL: [503, '反馈暂时已满，请稍后再试'],
  RATE_LIMIT: [429, '每分钟可反馈一次，24 小时内最多 5 次'],
}
function problem(code) {
  const [status, message] = errors[code]
  return new Problem(status, code, message)
}

function context(db, user, { matchId, roomId }) {
  if (!roomId && !matchId) return { page: '大厅' }
  const info = matchId
    ? db.one(
        `SELECT m.game,m.version FROM matches m JOIN members b ON b.room=m.room
      WHERE m.id=? AND b.uid=?`,
        matchId,
        user,
      )
    : db.one(
        `SELECT r.game,r.version FROM rooms r JOIN members b ON b.room=r.id
      WHERE r.id=? AND b.uid=? AND r.closed IS NULL`,
        roomId,
        user,
      )
  ensure(info, 'NO_ROOM', '房间已变更，请返回大厅反馈', 403)
  return { page: matchId ? '对局' : '房间', matchId, ...info }
}
function device(ua = '') {
  const os = ['Android', 'iPhone', 'iPad', 'Windows', 'Mac OS', 'Linux'].find((x) => ua.includes(x))
  const browser = ['MicroMessenger', 'Edg', 'Firefox', 'Chrome', 'Safari'].find((x) => ua.includes(x))
  return [os, browser].filter(Boolean).join(' / ') || '未知'
}

// Only the host sees cookies and reads the current roster. The worker has its own DB.
export function feedbackInbox(db, { path: file, ...options }) {
  let sample = performance.eventLoopUtilization(),
    hot = false
  let worker,
    seq = 0,
    active = 0,
    uploads = 0
  const jobs = new Map()
  function request(op, value) {
    if (!worker) {
      const current = new Worker(new URL('./feedback-inbox.js', import.meta.url), {
        workerData: { path: file, options },
        resourceLimits: { maxOldGenerationSizeMb: 64 },
      })
      worker = current
      current.on('message', ({ id, result }) => {
        const job = jobs.get(id)
        if (!job) return
        jobs.delete(id)
        if (result.error) job.reject(problem(result.error))
        else job.resolve(result)
      })
      current.on('error', () => {}) // Exit rejects pending requests without logging user content.
      current.on('exit', () => {
        worker = null
        for (const pending of jobs.values()) pending.reject(problem('UNAVAILABLE'))
        jobs.clear()
      })
    }
    return new Promise((resolve, reject) => {
      const id = ++seq
      jobs.set(id, { resolve, reject })
      worker.postMessage({ id, op, value })
    })
  }
  async function accept(req, user, key, op) {
    const images = op === 'feedback/images'
    const type = req.headers['content-type'] || ''
    const size = Number(req.headers['content-length'])
    ensure(
      images
        ? /^multipart\/form-data;\s*boundary=[\w'-]{1,70}$/i.test(type)
        : type.split(';')[0] === 'application/json',
      'INVALID',
      '反馈格式有误',
      415,
    )
    ensure(
      Number.isSafeInteger(size) && size > 0 && size <= (images ? 532480 : 8192),
      'TOO_LARGE',
      '反馈内容过大',
      413,
    )
    ensure(active < 5 && (!images || uploads < 2), 'BUSY', '反馈繁忙，请稍后重试', 429)
    if (images) {
      const elapsed = performance.eventLoopUtilization(sample)
      if (elapsed.idle + elapsed.active > 1000) {
        hot = elapsed.utilization > 0.85
        sample = performance.eventLoopUtilization()
      }
      ensure(!hot, 'BUSY', '服务器繁忙，请稍后或移除图片再提交', 429)
    }
    active++
    if (images) uploads++
    const actor = subject('platform:feedback', user)
    const timer = setTimeout(() => req.destroy(), 20000)
    try {
      if (images) await request('reserve', { size, actor })
      const bytes = Buffer.alloc(size)
      let pos = 0
      for await (const part of req) {
        ensure(pos + part.length <= size, 'TOO_LARGE', '反馈内容过大', 413)
        pos += part.copy(bytes, pos)
      }
      ensure(pos === size, 'INVALID', '反馈上传不完整', 400)
      const { data, pictures, command, fingerprint } = await request('parse', { op, type, bytes })
      ensure(principal(db, key) === user, 'UNAUTHORIZED', '请重新登录', 401)
      const payload = {
        ...context(db, user, data),
        category: data.category,
        text: data.text,
        ...(data.motionMs && { motionMs: data.motionMs }),
        device: device(req.headers['user-agent']),
      }
      return await request('save', { actor, command, fingerprint, payload, pictures })
    } finally {
      clearTimeout(timer)
      active--
      if (images) uploads--
    }
  }
  return { accept, close: () => worker?.terminate() }
}
