// workflow_run uses this file from protected main. Only inspect Git objects and repository APIs.
import { appendFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { api, repo, git, str, pullScope, highRisk, decide, reviewBlocked } from './publish-policy.mjs'
import { runItems } from './run-evidence.mjs'
import { imageEligible, isImgBot } from './imgbot.mjs'
import { verifiedAuthor } from './trusted-review.mjs'
import { readCodex, samePull, waitForCodex } from './codex-review.mjs'

export function completeChecks(change, jobs) {
  const required = ['changes', 'gate', ...change.games.map((g) => 'game (' + g.id + ')')]
  if (change.platform) required.push('verify', 'game-starter')
  return required.every((name) => {
    const matched = jobs.filter((job) => job.name === name)
    return matched.length === 1 && matched[0].conclusion === 'success'
  })
}

export function policyAllows({ pr, change, trusted, reviews, run, imageProof }) {
  if (
    pr.draft ||
    pr.state !== 'open' ||
    pr.base.ref !== 'main' ||
    pr.base.repo.full_name !== repo ||
    pr.labels.some((l) => l.name === 'manual-review') ||
    reviewBlocked(reviews, pr.head.sha)
  )
    return false
  if (isImgBot(pr.user)) return imageEligible(pr, run, change, repo, imageProof)
  if (trusted) return true
  // Never derive the owner's identity from a head repository, login or PR text.
  const owner = pr.base.repo.owner.id
  if (decide(pr, reviews, new Map([[owner, 'admin']]), true) === owner) return true
  return (
    !change.platform &&
    change.games.length > 0 &&
    !change.games.some((s) => s.signedIds.includes(s.id) && highRisk(s))
  )
}

async function evaluate(event) {
  const member = event.event === 'pull_request_review' && event.path === '.github/workflows/member-signal.yml'
  const build = event.event === 'pull_request' && event.path === '.github/workflows/verify.yml'
  if (
    (!member && !build) ||
    event.conclusion !== 'success' ||
    process.env.GITHUB_REPOSITORY !== repo ||
    !/^[a-f0-9]{40}$/.test(event.head_sha)
  )
    return false
  const prs = event.pull_requests?.length
    ? event.pull_requests
    : (await api('commits/' + event.head_sha + '/pulls')).filter(
        (p) => p.state === 'open' && p.base.ref === 'main',
      )
  if (prs.length !== 1) return false
  const endpoint = 'pulls/' + Number(prs[0].number)
  const pr = await api(endpoint)
  const head = pr.head.sha
  if (
    (build && head !== event.head_sha) ||
    !/^[a-f0-9]{40}$/.test(head) ||
    pr.base.sha !== process.env.GITHUB_SHA ||
    pr.base.repo.full_name !== repo ||
    pr.base.ref !== 'main' ||
    pr.draft ||
    pr.state !== 'open'
  )
    return false
  // Invalidate even when a dismissal arrives after the build record has expired.
  const status = async (state, description) => {
    await api('statuses/' + head, 'POST', {
      state,
      description,
      context: 'nan-review',
      target_url: 'https://github.com/' + repo + '/actions/runs/' + process.env.GITHUB_RUN_ID,
    })
    return state === 'success'
  }
  await status('pending', 'Checking review and author permissions')
  const run = build
    ? await api('actions/runs/' + event.id)
    : (await api('actions/workflows/verify.yml/runs?event=pull_request&head_sha=' + head)).workflow_runs.find(
        (r) =>
          r.head_sha === head &&
          r.conclusion === 'success' &&
          r.head_repository?.full_name === pr.head.repo?.full_name &&
          r.head_branch === pr.head.ref &&
          (r.pull_requests?.some((p) => p.number === pr.number) || r.pull_requests?.length === 0),
      )
  if (
    !run ||
    run.head_sha !== head ||
    run.conclusion !== 'success' ||
    run.event !== 'pull_request' ||
    run.path !== '.github/workflows/verify.yml' ||
    run.repository?.full_name !== repo ||
    run.head_repository?.full_name !== pr.head.repo?.full_name ||
    run.head_branch !== pr.head.ref
  )
    return status('failure', 'No matching successful PR build')
  git(
    'fetch',
    '--no-tags',
    '--depth=1',
    'https://github.com/' + repo + '.git',
    'refs/pull/' + pr.number + '/head',
  )
  if (str('rev-parse', 'FETCH_HEAD') !== head) return false
  const { change, behind } = await pullScope(pr.base.sha, head)
  console.log('PR scope', pr.number, change.fileCount, change.games.map((g) => g.id))
  if (behind) return status('failure', 'Branch behind main. Sync the branch and check the new head.')
  if (!completeChecks(change, await runItems(api, run.id, 'jobs')))
    return status('failure', 'Incomplete checks for the changed paths')
  const imageProof = process.env.IMAGE_PROOF
  if (isImgBot(pr.user) && !imageEligible(pr, run, change, repo, imageProof))
    return status('failure', 'ImgBot requires verified lossless, image-only changes')
  const ai = await waitForCodex(api, pr)
  if (ai !== 'passed') return status('failure', 'Codex review: ' + ai)
  const current = await api(endpoint)
  if (!samePull(pr, current)) return status('failure', 'Pull request changed during review')
  const trusted = await verifiedAuthor(current, run, repo, api)
  if ((await readCodex(api, current)) !== 'passed') return status('failure', 'Codex result changed')
  const reviews = await api(endpoint + '/reviews?per_page=100')
  if (!policyAllows({ pr: current, change, trusted, reviews, run, imageProof }))
    return status('failure', 'Owner approval required, review blocked or paused')
  return status('success', 'Codex and author policy verified')
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH)).workflow_run
  const ok = await evaluate(event)
  appendFileSync(process.env.GITHUB_OUTPUT, 'approved=' + ok + '\n')
}
