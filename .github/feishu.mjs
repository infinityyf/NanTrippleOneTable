// Runs only on protected main. PR contents, logs, and build artifacts never enter this job.
import { createHash, createHmac } from 'node:crypto'
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as pause } from 'node:timers/promises'
import { codexState, readCodex } from './codex-review.mjs'
import { isSyncActor } from './trusted-review.mjs'
import { decide, effectiveReviews, reviewBlocked } from './publish-policy.mjs'
import { failureReason } from '../deploy/feishu/reasons.mjs'

const repo = 'infinityyf/NanTrippleOneTable'
const link = 'https://github.com/' + repo
const lobby = 'https://table.2b81adad.nip.io'
const env = process.env
const hour = 3600000
const digest = (value) => createHash('sha256').update(value).digest('hex')
const validId = (n) => Number.isSafeInteger(n) && n > 0
const runLink = (id) => link + '/actions/runs/' + id

async function get(url, headers = {}) {
  const res = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw Error('HTTP ' + res.status)
  return res.json()
}
const api = (path) =>
  get('https://api.github.com/repos/' + repo + '/' + path, {
    Authorization: 'Bearer ' + env.GH_TOKEN,
  })

// A same-named artifact from a contributor is not a receipt. Only restore our own main runs.
export async function previous(request) {
  // Neither list position nor artifact ID indicates when the receipt was written.
  const candidates = []
  for (let page = 1; ; page++) {
    const { artifacts } = await request('actions/artifacts?name=nan-feishu-v1&per_page=100&page=' + page)
    for (const a of artifacts) {
      const source = a.workflow_run
      if (
        a.expired ||
        a.name !== 'nan-feishu-v1' ||
        source?.head_branch !== 'main' ||
        source.head_repository_id !== 1495223160 ||
        !validId(source.id)
      )
        continue
      const created = Date.parse(a.created_at)
      if (Number.isFinite(created)) candidates.push({ id: source.id, created })
    }
    if (artifacts.length < 100) break
  }
  candidates.sort((a, b) => b.created - a.created || b.id - a.id)
  for (const { id } of candidates) {
    const run = await request('actions/runs/' + id)
    if (
      run.path === '.github/workflows/feishu.yml' &&
      run.head_branch === 'main' &&
      run.head_repository?.id === 1495223160 &&
      ['schedule', 'workflow_run'].includes(run.event)
    )
      return id
  }
  return null
}

export function signedCard(notice, secret, now) {
  const timestamp = String(Math.floor(now / 1000))
  const sign = createHmac('sha256', timestamp + '\n' + secret)
    .update('')
    .digest('base64')
  const plain = (content) => ({ tag: 'plain_text', content })
  return {
    timestamp,
    sign,
    msg_type: 'interactive',
    card: {
      header: { template: notice.color, title: plain('南桌游社 · ' + notice.title) },
      elements: [
        { tag: 'div', text: plain(notice.body) },
        {
          tag: 'action',
          actions: (notice.actions ?? [['查看详情', notice.url]]).map(([label, url], index) => ({
            tag: 'button',
            type: index === 0 ? 'primary' : 'default',
            text: plain(label),
            url,
          })),
        },
      ],
    },
  }
}

export async function send(notice, hook, secret, post = fetch) {
  if (
    !/^https:\/\/open\.feishu\.cn\/open-apis\/bot\/v2\/hook\/[a-zA-Z0-9-]{16,100}$/.test(hook ?? '') ||
    !secret?.trim()
  )
    throw Error('Missing Feishu configuration')
  const r = await post(hook, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(signedCard(notice, secret, Date.now())),
  })
  if (!r.ok || (await r.json()).code !== 0) throw Error('Feishu rejected notification')
}

function prNotice(p, type, title, detail, color = 'orange', url = link + '/pull/' + p.number) {
  const author = /^[a-z\d-]{1,40}(\[bot\])?$/i.test(p.user.login) ? p.user.login : '贡献者'
  return {
    key: 'pr/' + p.number + '/' + type,
    title: 'PR #' + p.number + ' ' + title,
    body: [
      typeof p.title === 'string' && /^[\p{L}\p{N} ，、。·（）()_-]{1,80}$/u.test(p.title) ? p.title : '',
      author + ' · ' + p.head.sha.slice(0, 7),
      detail,
    ]
      .filter(Boolean)
      .join('\n'),
    color,
    url,
  }
}

// Never copy comment text, code, paths or links from PR content into chat.
// These short topic labels are display hints only. The review gate owns the verdict.
const topics = [
  [/stream.*(quota|rate.limit)|实时.*限流/i, '实时流限额与告警频率'],
  [/frame.*(limit|size)|帧.*(长度|大小)/i, '消息帧大小与接收限制'],
  [/cursor|paginat|分页|游标/i, '分页与游标推进'],
  [/redact|sensitive|token|privacy|脱敏|隐私|泄露/i, '敏感数据保护'],
  [/auth|permission|权限|鉴权/i, '身份与权限校验'],
  [/quota|rate.limit|budget|限流|配额/i, '资源限额'],
  [/concurrent|race condition|stale|并发|竞态/i, '并发与状态一致性'],
  [/reconnect|retry|重试|重连/i, '重试与恢复'],
  [/throw|crash|error|exception|异常|崩溃/i, '异常处理'],
  [/deploy|publish|release|发布|部署/i, '发布与部署'],
]
const official = (u) => u?.id === 199175422 && u.type === 'Bot' && u.login === 'chatgpt-codex-connector[bot]'
const badge =
  /^\*\*<sub><sub>!\[(P[0-3]) Badge\]\(https:\/\/img\.shields\.io\/badge\/\1-[a-zA-Z0-9]+\?style=flat\)<\/sub><\/sub>\s+(.+?)\*\*\s*$/

// Read comments by review ID so that a busy PR cannot bury this head's findings.
async function reviewInfo(p, request) {
  const sha = p.head.sha
  const comments = await request('issues/' + p.number + '/comments?per_page=100')
  const state = codexState(comments, sha, true)
  const summary = comments.find(
    (c) => official(c.user) && c.body?.startsWith('<!-- codex-pull-request-review-summary -->'),
  )
  const anchor = validId(summary?.id) ? '#issuecomment-' + summary.id : ''
  if (state === 'waiting') return { result: '等待本次审查完成', waiting: true, anchor }
  if (state === 'unknown') return { result: '摘要待核对', unknown: true, anchor }
  if (state === 'passed') return { result: '已完成，未发现问题', passed: true, anchor }
  // Includes separate security findings. Do not infer priorities from unrelated code comments.
  if (state !== 'check-priority') return { result: '有阻塞意见，请查看官方摘要', blocked: true, anchor }

  const incomplete = { result: '明细待核对', blocked: true, anchor }
  const path = 'pulls/' + p.number + '/reviews'
  const rows = await request(path + '?per_page=100')
  const reviews = rows.filter((r) => official(r.user) && r.commit_id === sha)
  if (rows.length >= 100 || !reviews.length || reviews.length > 10) return incomplete
  const items = []
  for (const r of reviews) {
    if (
      !validId(r.id) ||
      r.state !== 'COMMENTED' ||
      !r.body?.startsWith('<!-- codex-review-receipt:v1 -->') ||
      /!\[P\d+ Badge\]/.test(r.body)
    )
      return incomplete
    const notes = await request(path + '/' + r.id + '/comments?per_page=100')
    if (!notes.length || notes.length >= 100) return incomplete
    for (const c of notes) {
      const match = badge.exec(c.body?.split(/\r?\n/, 1)[0])
      if (
        !match ||
        !official(c.user) ||
        !validId(c.id) ||
        c.pull_request_review_id !== r.id ||
        c.original_commit_id !== sha ||
        c.in_reply_to_id ||
        c.body.match(/!\[P\d+ Badge\]/g)?.length !== 1 ||
        !c.body.trimEnd().endsWith('<!-- codex-code-review-finding:v1 -->')
      )
        return incomplete
      const [, level, title] = match
      const topic = topics.find(([re]) => re.test(title))?.[1] ?? '代码逻辑'
      const line = validId(c.original_line) ? ' · 第 ' + c.original_line + ' 行' : ''
      items.push({ level, label: level + '  ' + topic + line, id: c.id, key: [level, c.path, title] })
    }
  }
  items.sort((a, b) => a.level.localeCompare(b.level) || a.id - b.id)
  const counts = ['P0', 'P1', 'P2', 'P3'].map(
    (level) => level + ' × ' + items.filter((i) => i.level === level).length,
  )
  const blocked = items[0].level !== 'P3'
  if (!blocked && (await readCodex(request, p)) !== 'passed') return incomplete
  const lines = items.slice(0, 5).map((i, n) => n + 1 + '. ' + i.label)
  if (items.length > 5) lines.push('另有 ' + (items.length - 5) + ' 条，详见 GitHub。')
  return {
    result: ['已完成，' + (blocked ? '有阻塞意见' : '仅 P3 建议'), counts.join('  '), ...lines].join('\n'),
    blocked,
    passed: !blocked,
    level: items[0].level,
    anchor: reviews.length === 1 ? '#pullrequestreview-' + reviews[0].id : anchor,
    fingerprint: digest(JSON.stringify(items.map((i) => JSON.stringify(i.key)).sort())),
  }
}

// An approval from a read-only contributor does not clear the independent review requirement.
async function approved(p, request) {
  const reviews = await request('pulls/' + p.number + '/reviews?per_page=100')
  if (reviewBlocked(reviews, p.head.sha)) return false
  const permissions = new Map()
  for (const { user, state, commit_id } of effectiveReviews(reviews)) {
    if (state !== 'APPROVED' || commit_id !== p.head.sha || user.type !== 'User' || user.id === p.user.id)
      continue
    const who = await request('collaborators/' + encodeURIComponent(user.login) + '/permission')
    if (who.user?.id === user.id) permissions.set(user.id, who.permission)
  }
  return Boolean(decide(p, reviews, permissions, false, true))
}

// Legacy receipts included the review phase. Recognize them without replaying open PRs.
function failureReceipt(p, run, sent) {
  const attempt = '/failed/' + run.id + '/' + (run.run_attempt ?? 1)
  const key = (kind) => 'pr/' + p.number + '/' + kind + '/' + p.head.sha + attempt
  const id = digest(key('ci'))
  const kinds = ['ci', 'ci/pending', 'ci/done', 'ci/unknown', 'ci/unavailable', 'review-ci', 'mismatch']
  const previous = kinds.map(key).find((value) => sent.has(digest(value)))
  return { attempt, id, previous }
}

export async function pullNotices(p, request, now, sent = new Map()) {
  if (p.base.ref !== 'main' || p.draft || !validId(p.number) || !/^[a-f0-9]{40}$/.test(p.head.sha)) return []
  if (!p.merged_at && p.state !== 'open') return []
  const sha = p.head.sha
  const cache = new Map()
  function getOnce(path) {
    if (!cache.has(path)) cache.set(path, request(path))
    return cache.get(path)
  }
  const url = link + '/pull/' + p.number
  // Keep independently verifiable alerts available during a partial GitHub API outage.
  const review = await reviewInfo(p, getOnce).catch(() => ({ result: '暂时无法读取', unavailable: true }))
  if (p.merged_at) {
    const item = prNotice(
      p,
      'merged',
      '已合并',
      'Codex Review　' + review.result + '\n已进入 main。发布结果会另行通知。',
      'green',
    )
    item.actions = [['查看 PR', url]]
    if (review.anchor) item.actions.push(['查看审查', url + review.anchor])
    return [item]
  }
  const [builds, checks] = await Promise.allSettled([
    request('actions/workflows/verify.yml/runs?event=pull_request&head_sha=' + sha + '&per_page=100'),
    request('commits/' + sha + '/status'),
  ])
  const run = builds.value?.workflow_runs.find(
    (r) =>
      r.path === '.github/workflows/verify.yml' &&
      r.head_sha === sha &&
      r.head_branch === p.head.ref &&
      r.head_repository?.id === p.head.repo?.id &&
      validId(r.id) &&
      (!r.pull_requests?.length || r.pull_requests.some((x) => x.number === p.number)),
  )
  const status = checks.value?.statuses.find((s) => s.context === 'nan-review')
  const reason = status?.state === 'failure' ? (status.description ?? '') : ''
  const waiting = run?.conclusion === 'action_required' || run?.status === 'waiting'
  const failed = ['failure', 'timed_out', 'startup_failure'].includes(run?.conclusion)
  const failure = failed && failureReceipt(p, run, sent)
  const synced = isSyncActor(run?.actor)
  function ciStatus() {
    if (builds.status === 'rejected') return '暂时无法读取'
    if (!run) return '等待构建记录'
    if (waiting) return '等待批准运行'
    if (failed) return '失败'
    if (run.conclusion === 'success') return '通过'
    return run.status === 'completed' ? '未通过' : '运行中'
  }
  function card(type, title, action, color = 'orange') {
    const detail = ['CI　' + ciStatus(), 'Codex Review　' + review.result, action].join('\n')
    const item = prNotice(p, type + '/' + sha, title, detail, color)
    item.actions = [
      ['查看 PR', url],
      ['查看审查', review.anchor ? url + review.anchor : url + '/files'],
    ]
    if (run) item.actions.push(['查看 CI', runLink(run.id)])
    if (failure) {
      // A combined review alert also reports the failure, even if the review API later goes offline.
      item.key += failure.attempt
      item.failureKey = failure.id
      if (type === 'ci' && failure.previous) item.key = failure.previous
    }
    if (review.fingerprint) item.key += '/' + review.fingerprint
    if (review.blocked || review.passed) {
      item.group = digest('pr/' + p.number)
      item.syncKey = digest('pr/' + p.number + '/' + type + '/' + (review.fingerprint ?? 'clean'))
      item.synced = synced && !failed && ((type === 'review' && !!review.fingerprint) || type === 'passed')
    }
    if (review.passed)
      item.passKey = digest(
        'pr/' + p.number + '/passed/' + sha + (review.fingerprint ? '/' + review.fingerprint : ''),
      )
    return [item]
  }

  if (reason === 'Codex review: findings' && review.passed)
    return card('mismatch', '自动审核仍阻塞', '当前摘要与 nan-review 不一致，请核对审查和构建记录。')
  if (review.blocked || reason === 'Codex review: findings') {
    const title = review.level ? review.level + ' 阻止自动合并' : '审核阻止自动合并'
    return card(
      failed ? 'review-ci' : 'review',
      title,
      failed && !failure.previous ? '请一并检查 CI 失败与审查意见。' : '请先核对审查意见，修复后推送到原分支。',
      'red',
    )
  }
  if (failed && review.level === 'P3')
    return failure.previous
      ? card('ci/done', 'Codex 提出 P3 建议', '请核对本次审查建议。')
      : card('ci/done', 'CI 失败', '请先修复失败的检查，再核对审查建议。', 'red')
  if (failed) return card('ci', 'CI 失败', '请查看失败的检查并修复。', 'red')
  const phase = review.unavailable
    ? 'unavailable'
    : review.passed
      ? 'done'
      : review.unknown
        ? 'unknown'
        : 'pending'
  if (reason.startsWith('Owner approval required'))
    return card('owner/' + phase, '需要人工审核', '请检查所有者批准、反对意见或暂停标签。')
  if (status?.state === 'failure' && !reason.startsWith('Branch behind main'))
    return card(
      'policy/' + phase,
      '自动审核未通过',
      reason.includes('timeout') ? '审查超时，请检查审核进度。' : '请查看 nan-review 检查详情。',
    )
  if (p.labels?.some((l) => l.name === 'manual-review'))
    return card('manual/' + phase, '等待人工审核', '此 PR 已暂停自动合并。')
  if (waiting) {
    // A main sync frequently starts CI approval and review together. Allow the result to arrive first.
    if (synced && review.waiting && Date.parse(run.created_at) > now - 12 * 60000) return []
    return card(
      'wait-ci/' + phase,
      '等待批准运行 CI',
      review.passed
        ? '请有写权限的成员核对最新提交并批准运行检查。'
        : '请先确认本次审查结果，再决定是否批准运行检查。',
    )
  }
  if (
    status?.state === 'success' &&
    Date.parse(status.updated_at) < now - 120000 &&
    !(await approved(p, getOnce))
  )
    return card('approval/' + phase, '等待独立批准', '仍需独立审批。')
  if (
    status?.state === 'pending' &&
    run?.conclusion === 'success' &&
    Date.parse(status.updated_at) < now - 12 * 60000
  )
    return card(
      'delayed/' + phase,
      '审查仍在等待',
      '请查看 Codex 摘要。若当前提交已审完，可重跑对应的 Game PR review，无需重新构建。',
    )
  if (review.unknown) return card('unknown', '审查结果待核对', '请检查当前提交的官方摘要。')
  if (review.passed)
    return card('passed', 'Codex 审查通过', '合并仍以当前提交的 CI、审核门槛与批准为准。', 'green')
  if (review.unavailable || builds.status === 'rejected' || checks.status === 'rejected')
    throw Error('Incomplete GitHub status')
  return []
}

export async function runNotice(run, request) {
  if (run.head_branch !== 'main' || run.head_repository?.id !== 1495223160 || !validId(run.id)) return
  const failed = ['failure', 'timed_out', 'startup_failure'].includes(run.conclusion)
  const key = 'run/' + run.id + '/' + run.conclusion,
    url = runLink(run.id)
  if (
    run.path === '.github/workflows/verify.yml' &&
    ['push', 'workflow_dispatch'].includes(run.event) &&
    failed
  )
    return { key, title: '主线 CI 失败', body: '请检查主线构建。', color: 'red', url }
  if (run.path === '.github/workflows/publish.yml' && failed)
    return {
      key,
      title: '游戏签发流程失败',
      body: '请查看校验、签发或同步步骤，并核对实际在线版本。',
      color: 'red',
      url,
    }
  if (run.path === '.github/workflows/deploy-platform.yml' && run.event === 'workflow_dispatch') {
    const mode = /^platform \d+ (preview|safe|idle|reconnect)$/.exec(run.display_title)?.[1]
    if (!mode || mode === 'preview' || run.actor?.id !== 23354228 || run.run_attempt !== 1) return
    if (run.conclusion === 'success') {
      // A workflow with only skipped jobs can be green without contacting the host.
      const { jobs } = await request('actions/runs/' + run.id + '/attempts/1/jobs')
      const deploy = jobs.find((j) => j.name === 'deploy' && j.status === 'completed' && j.conclusion === 'success')
      if (!deploy || (mode === 'safe' && !deploy.steps?.some(
        (s) => s.name === 'Platform deployment confirmed' && s.conclusion === 'success',
      ))) return
    }
    if (failed || run.conclusion === 'success')
      return {
        key,
        title: failed ? '平台部署失败' : '平台部署已确认',
        body: '部署方式 ' + ({ safe: '无感上线', reconnect: '强制上线', idle: '空闲上线' })[mode] +
          (failed ? '。' + (await failureReason(request, run.id)) : ''),
        color: failed ? 'red' : 'green',
        url,
      }
  }
}

// Scan overlapping windows since workflow events may coalesce or be suppressed after bot merges.
export async function monitor({ state, request, status, deliver, now, save }) {
  const cutoff = Math.max(state.start, now - 6 * hour)
  const sent = new Map(Object.entries(state.sent).filter(([, time]) => time > now - 48 * hour))
  // Compare with the immediately preceding result only. A finding can return after a different result.
  const latest = new Map(Object.entries(state.latest ?? {}).filter(([, last]) => sent.has(last.id)))
  const versions = { ...state.versions }
  let failures = 0,
    count = 0
  async function attempt(label, fn) {
    try {
      await fn()
    } catch {
      console.error('Notification check failed: ' + label)
      failures++
    }
  }
  async function emit(item) {
    const id = digest(item.key)
    const repeatSync = item.synced && latest.get(item.group)?.key === item.syncKey
    if (!sent.has(id) && !repeatSync) {
      if (count++ > 0) await pause(300)
      await deliver(item)
    }
    sent.set(id, now)
    if (item.failureKey) sent.set(item.failureKey, now)
    if (item.syncKey) latest.set(item.group, { id, key: item.syncKey })
    if (item.passKey) sent.set(item.passKey, now)
  }
  await attempt('pull requests', async () => {
    for (let page = 1; page <= 5; page++) {
      const pulls = await request(
        'pulls?state=all&base=main&sort=updated&direction=desc&per_page=100&page=' + page,
      )
      for (const p of pulls) {
        if (p.state !== 'open' && !(Date.parse(p.merged_at) >= cutoff)) continue
        if (p.merged_at && sent.has(digest('pr/' + p.number + '/merged'))) continue
        if (p.state === 'open' && Date.parse(p.updated_at) < now - 48 * hour) continue
        await attempt('PR ' + p.number, async () => {
          const notices = await pullNotices(p, request, now, sent)
          if (notices.length && p.state === 'open') {
            const live = await request('pulls/' + p.number)
            if (
              live.head.sha !== p.head.sha ||
              live.state !== 'open' ||
              live.draft ||
              live.base.ref !== 'main'
            )
              return
          }
          for (const item of notices) await emit(item)
        })
      }
      if (pulls.length < 100 || Date.parse(pulls.at(-1).updated_at) < now - 48 * hour) break
    }
  })
  await attempt('main workflows', async () => {
    const since = encodeURIComponent('>=' + new Date(cutoff - hour).toISOString())
    for (let page = 1; page <= 10; page++) {
      const { workflow_runs: runs } = await request(
        'actions/runs?branch=main&created=' + since + '&per_page=100&page=' + page,
      )
      for (const run of runs) {
        if (Date.parse(run.updated_at) < cutoff) continue
        await attempt('run ' + run.id, async () => {
          const item = await runNotice(run, request)
          if (item) await emit(item)
        })
      }
      if (runs.length < 100) break
    }
  })
  let initialized = state.initialized
  await attempt('online versions', async () => {
    const data = await status()
    if (!Array.isArray(data.games) || !data.games.length) throw Error('No catalog')
    for (const row of data.games) {
      const { id, game, mode } = row
      if (
        !/^[a-z][a-z0-9-]{1,39}$/.test(id) ||
        game?.id !== id ||
        !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(game.version)
      )
        continue
      const name = digest(id),
        version = digest(game.version)
      if (!initialized) {
        versions[name] = version
        continue
      }
      if (mode !== 'online' || versions[name] === version) continue
      await attempt('game version', async () => {
        await emit({
          key: 'online/' + id + '/' + game.version + '/' + row.revision,
          title: '游戏在线版本更新',
          body: id + ' · ' + game.version + '\n大厅已确认当前版本在线。',
          color: 'green',
          url: lobby + '/',
        })
        versions[name] = version
      })
    }
    initialized = true
  })
  save({
    start: state.start,
    sent: Object.fromEntries(sent),
    latest: Object.fromEntries(latest),
    versions,
    initialized,
  })
  if (failures) throw Error('One or more checks failed')
  console.log('Sent ' + count + ' notification(s)')
}

async function main() {
  if (env.GITHUB_REPOSITORY !== repo || env.GITHUB_REF !== 'refs/heads/main') throw Error('Not main')
  if (process.argv[2] === 'previous') {
    const run = await previous(api)
    if (run) appendFileSync(env.GITHUB_OUTPUT, 'run=' + run + '\n')
    return
  }
  if (process.argv[2] !== 'notify') throw Error('Unknown command')
  const deliver = (item) => send(item, env.FEISHU_WEBHOOK, env.FEISHU_SIGN_SECRET)
  if (env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    if (env.GITHUB_ACTOR_ID !== '23354228' || env.GITHUB_RUN_ATTEMPT !== '1')
      throw Error('Test is owner only')
    await deliver({
      title: '通知测试',
      body: '飞书签名通知已接通。这是一条测试消息，不涉及合并或发布。',
      color: 'blue',
      url: link,
    })
    console.log('Feishu accepted test card')
    return
  }
  const now = Date.now()
  const state = env.PREVIOUS
    ? JSON.parse(readFileSync(join(env.RUNNER_TEMP, 'feishu', 'feishu-next.json'), 'utf8'))
    : { start: now - 300000, sent: {}, versions: {}, initialized: false }
  await monitor({
    state,
    request: api,
    status: () => get(lobby + '/api/v1/games/status'),
    deliver,
    now,
    save: (next) => writeFileSync(join(env.RUNNER_TEMP, 'feishu-next.json'), JSON.stringify(next)),
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    // Never print response bodies, request objects, tokens or the webhook URL.
    console.error('Feishu notification failed. Check the environment, service availability and receipt.')
    process.exitCode = 1
  })
}
