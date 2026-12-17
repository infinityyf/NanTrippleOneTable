// Runs only on protected main. PR contents, logs, and build artifacts never enter this job.
import { createHash, createHmac } from 'node:crypto'
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as pause } from 'node:timers/promises'
import { readCodex } from './codex-review.mjs'
import { decide, effectiveReviews, reviewBlocked } from './publish-policy.mjs'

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
          actions: [{ tag: 'button', type: 'primary', text: plain('查看详情'), url: notice.url }],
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
    body: author + ' · ' + p.head.sha.slice(0, 7) + '\n' + detail,
    color,
    url,
  }
}

async function findings(p, request) {
  const rows = await request('pulls/' + p.number + '/comments?per_page=100&sort=created&direction=desc')
  const items = rows.filter(
    (c) =>
      c.user?.id === 199175422 &&
      c.user.type === 'Bot' &&
      c.original_commit_id === p.head.sha &&
      !c.in_reply_to_id &&
      validId(c.id) &&
      c.body?.includes('<!-- codex-code-review-finding:v1 -->') &&
      /!\[P[012] Badge\]/.test(c.body),
  )
  const badges = [...new Set(items.map((c) => c.body.match(/!\[(P[012]) Badge\]/)[1]))].sort().join(' / ')
  // Compare findings across bot-only base syncs. Do not relay comment text or source to chat.
  const key = items
    .map((c) => [c.path, c.body])
    .sort()
    .map((x) => JSON.stringify(x))
    .join('\n')
  const title = badges ? badges + ' 阻止自动合并' : '审核阻止自动合并'
  return prNotice(
    p,
    'review/' + (key || p.head.sha),
    title,
    '请查看审查意见，修复后推送到原分支。',
    'red',
    link + '/pull/' + p.number + (items.length ? '#discussion_r' + items[0].id : ''),
  )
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

export async function pullNotices(p, request, now) {
  if (p.base.ref !== 'main' || p.draft || !validId(p.number) || !/^[a-f0-9]{40}$/.test(p.head.sha)) return []
  if (p.merged_at) return [prNotice(p, 'merged', '已合并', '已进入 main。发布结果会另行通知。', 'green')]
  if (p.state !== 'open') return []
  const sha = p.head.sha
  const builds = await request(
    'actions/workflows/verify.yml/runs?event=pull_request&head_sha=' + sha + '&per_page=100',
  )
  const run = builds.workflow_runs.find(
    (r) =>
      r.path === '.github/workflows/verify.yml' &&
      r.head_sha === sha &&
      r.head_branch === p.head.ref &&
      r.head_repository?.id === p.head.repo?.id &&
      validId(r.id) &&
      (!r.pull_requests?.length || r.pull_requests.some((x) => x.number === p.number)),
  )
  const items = []
  if (run?.conclusion === 'action_required' || run?.status === 'waiting')
    items.push(
      prNotice(
        p,
        'wait-ci/' + sha,
        '等待批准运行 CI',
        '请有写权限的成员核对最新提交并批准运行检查。',
        'orange',
        runLink(run.id),
      ),
    )
  if (['failure', 'timed_out', 'startup_failure'].includes(run?.conclusion))
    items.push(prNotice(p, 'ci/' + sha, 'CI 失败', '请查看失败的检查并修复。', 'red', runLink(run.id)))
  const status = (await request('commits/' + sha + '/status')).statuses.find(
    (s) => s.context === 'nan-review',
  )
  if (status?.state === 'failure') {
    const reason = status.description ?? ''
    if (reason === 'Codex review: findings') items.push(await findings(p, request))
    else if (reason.startsWith('Owner approval required'))
      items.push(prNotice(p, 'owner/' + sha, '需要人工审核', '请检查所有者批准、反对意见或暂停标签。'))
    else if (!reason.startsWith('Branch behind main'))
      items.push(
        prNotice(
          p,
          'policy/' + sha,
          '自动审核未通过',
          reason.includes('timeout') ? '审查超时，请检查审核进度。' : '请查看 nan-review 检查详情。',
        ),
      )
  } else if (status?.state === 'success' && Date.parse(status.updated_at) < now - 120000) {
    if (!(await approved(p, request)))
      items.push(prNotice(p, 'approval/' + sha, '等待独立批准', '自动检查已通过，仍需独立审批。'))
  } else if (p.labels?.some((l) => l.name === 'manual-review')) {
    items.push(prNotice(p, 'manual/' + sha, '等待人工审核', '此 PR 已暂停自动合并。'))
  } else if ((await readCodex(request, p)) === 'findings') {
    // The Codex result may precede CI approval, or CI may have failed independently.
    items.push(await findings(p, request))
  } else if (
    status?.state === 'pending' &&
    run?.conclusion === 'success' &&
    Date.parse(status.updated_at) < now - 12 * 60000
  ) {
    items.push(
      prNotice(
        p,
        'delayed/' + sha,
        '审查仍在等待',
        '请查看 Codex 摘要。若当前提交已审完，可重跑对应的 Game PR review，无需重新构建。',
      ),
    )
  }
  return items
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
    const mode = /^platform \d+ (preview|idle|reconnect)$/.exec(run.display_title)?.[1]
    if (!mode || mode === 'preview' || run.actor?.id !== 23354228 || run.run_attempt !== 1) return
    if (run.conclusion === 'success') {
      // A workflow with only skipped jobs can be green without contacting the host.
      const { jobs } = await request('actions/runs/' + run.id + '/attempts/1/jobs')
      if (!jobs.some((j) => j.name === 'deploy' && j.status === 'completed' && j.conclusion === 'success'))
        return
    }
    if (failed || run.conclusion === 'success')
      return {
        key,
        title: failed ? '平台部署失败' : '平台部署已确认',
        body: '部署方式 ' + mode,
        color: failed ? 'red' : 'green',
        url,
      }
  }
}

// Scan overlapping windows since workflow events may coalesce or be suppressed after bot merges.
export async function monitor({ state, request, status, deliver, now, save }) {
  const cutoff = Math.max(state.start, now - 6 * hour)
  const sent = new Map(Object.entries(state.sent).filter(([, time]) => time > now - 48 * hour))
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
    if (sent.has(id)) {
      sent.set(id, now)
      return
    }
    if (count++ > 0) await pause(300)
    await deliver(item)
    sent.set(id, now)
  }
  await attempt('pull requests', async () => {
    for (let page = 1; page <= 5; page++) {
      const pulls = await request(
        'pulls?state=all&base=main&sort=updated&direction=desc&per_page=100&page=' + page,
      )
      for (const p of pulls) {
        if (p.state !== 'open' && !(Date.parse(p.merged_at) >= cutoff)) continue
        if (p.state === 'open' && Date.parse(p.updated_at) < now - 48 * hour) continue
        await attempt('PR ' + p.number, async () => {
          const notices = await pullNotices(p, request, now)
          if (notices.length && p.state === 'open') {
            const live = await request('pulls/' + p.number)
            if (live.head.sha !== p.head.sha || live.state !== 'open' || live.draft) return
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
  save({ start: state.start, sent: Object.fromEntries(sent), versions, initialized })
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
