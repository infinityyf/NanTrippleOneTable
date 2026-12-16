// Dispatch after a main sync is only a wake-up signal. Re-read the live PR
// and the real pull_request run, including GitHub's workflow execution approval.
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { api, repo } from './publish-policy.mjs'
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

export async function reviewEvent(wait = false) {
  const env = process.env
  const payload = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH))
  if (env.GITHUB_EVENT_NAME === 'workflow_run') return payload.workflow_run
  if (
    env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
    env.GITHUB_REF !== 'refs/heads/main' ||
    env.GITHUB_REPOSITORY !== repo
  )
    throw Error('Only protected main may resume a review')
  // Wait up to 15 minutes for GitHub CI, never grant approval to run it here.
  const event = await syncBuild(payload.inputs?.sync, env.GITHUB_SHA, api, delay, wait ? 46 : 1)
  if (!event) console.log('Changed PR, paused review or failed CI. No approval.')
  return event ?? { conclusion: 'skipped' }
}
