import { readFileSync } from 'node:fs'
import { readCodex, samePull, waitForCodex } from './codex-review.mjs'
import { api, repo, git, str, pullScope, memberApproval, requestBuild } from './publish-policy.mjs'
const e = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH)).workflow_run
async function run() {
  if (
    process.env.GITHUB_REPOSITORY !== repo ||
    e.conclusion !== 'success' ||
    !(
      (e.event === 'pull_request_review' && e.path === '.github/workflows/member-signal.yml') ||
      (e.event === 'pull_request' && e.path === '.github/workflows/verify.yml')
    )
  )
    return
  const ids = e.pull_requests?.map((p) => p.number) ?? []
  if (!ids.length)
    for (const p of await api('commits/' + e.head_sha + '/pulls')) if (p.state === 'open') ids.push(p.number)
  if (ids.length !== 1) return
  const endpoint = 'pulls/' + Number(ids[0])
  const p = await api(endpoint),
    base = process.env.GITHUB_SHA,
    head = p.head.sha
  if (
    p.state !== 'open' ||
    p.draft ||
    p.base.sha !== base ||
    p.base.ref !== 'main' ||
    !p.reviews_url ||
    p.labels.some((l) => l.name === 'manual-review')
  )
    return
  if (
    !(await api(endpoint + '/reviews?per_page=100')).some(
      (r) => r.state === 'APPROVED' && r.commit_id === head && r.user.type === 'User',
    )
  )
    return
  git(
    'fetch',
    '--no-tags',
    '--depth=1',
    'https://github.com/' + repo + '.git',
    'refs/pull/' + p.number + '/head',
  )
  if (str('rev-parse', 'FETCH_HEAD') !== head) return
  const { change, behind } = await pullScope(base, head)
  if (behind) return
  if (change.games.some((s) => !str('ls-tree', head, '--', 'projects/' + s.id + '/package.json'))) return
  if (!(await memberApproval(p, change))) return
  const checks = await api('actions/workflows/verify.yml/runs?event=pull_request&head_sha=' + head)
  if (!checks.workflow_runs.some((r) => r.head_sha === head && r.conclusion === 'success')) return
  const ai = await waitForCodex(api, p)
  if (ai !== 'passed') return console.log('manual: Codex ' + ai)
  const latest = await api(endpoint)
  if (!samePull(p, latest) || latest.mergeable_state !== 'clean' || !(await memberApproval(latest, change)))
    return
  if ((await readCodex(api, p)) !== 'passed') return
  if ((await api(endpoint + '/merge', 'PUT', { sha: head, merge_method: 'squash' })).merged)
    await requestBuild(change.games)
}
await run()
