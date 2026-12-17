// Dispatch after a main sync is only a wake-up signal. Re-read the live PR
// and the real pull_request run, including GitHub's workflow execution approval.
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { api, git, pullScope, repo, str } from './publish-policy.mjs'
import { codexSignal } from './codex-review.mjs'
import { actionsBot } from '../tools/delivery/trust.js'

export async function syncBuild(selector, base, request, pause = delay, attempts = 1) {
  const [, number, head] = /^([1-9][0-9]{0,9}):([a-f0-9]{40})$/.exec(selector || '') ?? []
  if (!head || !/^[a-f0-9]{40}$/.test(base)) throw Error('Invalid synchronization request')
  for (let i = 0; i < attempts; i++) {
    if (i) await pause(20000)
    const pr = await request('pulls/' + number)
    if (
      pr.number !== Number(number) ||
      pr.state !== 'open' ||
      pr.draft ||
      pr.user.type !== 'User' ||
      pr.labels.some((l) => l.name === 'manual-review') ||
      pr.base.ref !== 'main' ||
      pr.base.sha !== base ||
      pr.base.repo.full_name !== repo ||
      pr.head.repo?.full_name !== repo ||
      pr.head.sha !== head
    )
      return
    const list = await request('actions/workflows/verify.yml/runs?event=pull_request&head_sha=' + head)
    const checked = list.workflow_runs.find(
      (r) =>
        r.path === '.github/workflows/verify.yml' &&
        r.event === 'pull_request' &&
        r.head_sha === head &&
        r.head_branch === pr.head.ref &&
        r.repository?.full_name === repo &&
        r.head_repository?.full_name === repo &&
        r.actor?.id === actionsBot &&
        r.actor.type === 'Bot' &&
        r.actor.login === 'github-actions[bot]' &&
        r.pull_requests?.length === 1 &&
        r.pull_requests[0].number === pr.number,
    )
    if (!checked || checked.status !== 'completed' || checked.conclusion === 'action_required') continue
    if (checked.conclusion !== 'success') return
    return checked
  }
  throw Error('Missing successful sync CI. Check approval and retry this dispatch on main.')
}

// Only Git objects, never a checkout, artifact extraction or PR code execution.
export async function fetchScope(pr, request = api) {
  git(
    'fetch',
    '--no-tags',
    '--depth=1',
    'https://github.com/' + repo + '.git',
    'refs/pull/' + pr.number + '/head',
  )
  if (str('rev-parse', 'FETCH_HEAD') !== pr.head.sha) return
  return pullScope(pr.base.sha, pr.head.sha, request)
}

export function matchesBuild(run, pr) {
  return (
    Number.isSafeInteger(run?.id) &&
    run.id > 0 &&
    run.path === '.github/workflows/verify.yml' &&
    run.event === 'pull_request' &&
    run.head_sha === pr.head.sha &&
    run.head_branch === pr.head.ref &&
    run.repository?.full_name === repo &&
    !!pr.head.repo?.full_name &&
    run.head_repository?.full_name === pr.head.repo.full_name &&
    (run.pull_requests?.length === 0 ||
      (run.pull_requests?.length === 1 && run.pull_requests[0].number === pr.number))
  )
}

// Never fall back to an older successful build when the current one is pending or failed.
export async function latestBuild(pr, request) {
  const list = await request('actions/workflows/verify.yml/runs?event=pull_request&head_sha=' + pr.head.sha)
  const run = list.workflow_runs.find((r) => matchesBuild(r, pr))
  // GitHub can omit associations for forks. Require a unique live PR in that case.
  if (run && !run.pull_requests.length) {
    const prs = (await request('commits/' + pr.head.sha + '/pulls')).filter(
      (p) => p.state === 'open' && p.base.ref === 'main' && p.head.sha === pr.head.sha,
    )
    if (prs.length !== 1 || prs[0].number !== pr.number) return
  }
  return run
}

// The two write jobs reload the exact PR and run checked by policy, even after a new push.
export async function approvedBuild(env = process.env, request = api) {
  const [, number, head, id] =
    /^([1-9][0-9]{0,9}):([a-f0-9]{40}):([1-9][0-9]{0,15})$/.exec(env.POLICY_BUILD ?? '') ?? []
  if (!head || env.GITHUB_REPOSITORY !== repo || env.GITHUB_REF !== 'refs/heads/main')
    throw Error('Invalid policy build')
  const [pr, run] = await Promise.all([request('pulls/' + number), request('actions/runs/' + id)])
  if (
    pr.number !== Number(number) ||
    pr.head.sha !== head ||
    pr.base.sha !== env.GITHUB_SHA ||
    pr.base.ref !== 'main' ||
    pr.base.repo.full_name !== repo ||
    pr.state !== 'open' ||
    pr.draft ||
    pr.labels.some((l) => l.name === 'manual-review') ||
    !matchesBuild(run, pr) ||
    run.id !== Number(id) ||
    run.conclusion !== 'success'
  )
    return
  return { pr, run }
}

export async function reviewEvent() {
  const env = process.env
  const payload = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH))
  if (env.GITHUB_REF !== 'refs/heads/main' || env.GITHUB_REPOSITORY !== repo)
    throw Error('Only protected main may resume a review')
  if (env.GITHUB_EVENT_NAME === 'workflow_run') return payload.workflow_run
  if (env.GITHUB_EVENT_NAME === 'issue_comment') {
    const number = codexSignal(payload)
    return number ? { event: 'issue_comment', number } : { conclusion: 'skipped' }
  }
  if (env.GITHUB_EVENT_NAME !== 'workflow_dispatch') throw Error('Unknown review event')
  // Wait up to 15 minutes for GitHub CI, never grant approval to run it here.
  const event = await syncBuild(payload.inputs?.sync, env.GITHUB_SHA, api, delay, 46)
  if (!event) console.log('Changed PR, paused review or failed CI. No approval.')
  return event ?? { conclusion: 'skipped' }
}
