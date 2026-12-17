// Always loaded from protected main. Only inspect Git objects and repository APIs.
import { appendFileSync } from 'node:fs'
import { fetchScope, latestBuild, matchesBuild, reviewEvent } from './review-event.mjs'
import { fileURLToPath } from 'node:url'
import { api, repo, highRisk, decide, effectiveReviews, reviewBlocked } from './publish-policy.mjs'
import { runItems } from './run-evidence.mjs'
import { imageEligible, isImgBot } from './imgbot.mjs'
import { verifiedAuthor } from './trusted-review.mjs'
import { readCodex, samePull, waitForCodex } from './codex-review.mjs'

export function completeChecks(change, jobs) {
  const required = ['changes', 'gate', ...change.games.map((g) => 'game (' + g.id + ')')]
  if (change.platform) required.push('verify', 'verify-shard-2', 'game-starter')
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

export async function evaluate(event, request = api, env = process.env, scope = fetchScope) {
  const comment = event.event === 'issue_comment' && Number.isSafeInteger(event.number) && event.number > 0
  const member = event.event === 'pull_request_review' && event.path === '.github/workflows/member-signal.yml'
  const build = event.event === 'pull_request' && event.path === '.github/workflows/verify.yml'
  if (
    env.GITHUB_REPOSITORY !== repo ||
    env.GITHUB_REF !== 'refs/heads/main' ||
    (!comment &&
      ((!member && !build) || event.conclusion !== 'success' || !/^[a-f0-9]{40}$/.test(event.head_sha)))
  )
    return false
  const prs = comment
    ? [{ number: event.number }]
    : event.pull_requests?.length
      ? event.pull_requests
      : (await request('commits/' + event.head_sha + '/pulls')).filter(
          (p) => p.state === 'open' && p.base.ref === 'main',
        )
  if (prs.length !== 1) return false
  const endpoint = 'pulls/' + Number(prs[0].number)
  const pr = await request(endpoint)
  const head = pr.head.sha
  if (
    pr.number !== prs[0].number ||
    (comment && isImgBot(pr.user)) ||
    (build && head !== event.head_sha) ||
    !/^[a-f0-9]{40}$/.test(head) ||
    pr.base.sha !== env.GITHUB_SHA ||
    pr.base.repo.full_name !== repo ||
    pr.base.ref !== 'main' ||
    pr.draft ||
    pr.state !== 'open'
  )
    return false
  const status = async (state, description) => {
    console.log('#' + pr.number, head, state, description)
    await request('statuses/' + head, 'POST', {
      state,
      description,
      context: 'nan-review',
      target_url: 'https://github.com/' + repo + '/actions/runs/' + env.GITHUB_RUN_ID,
    })
    return false
  }
  // A summary may arrive before the PR build finishes. Its completion will retry.
  // Invalidate on every member signal even if the build has expired.
  if (!comment) await status('pending', 'Checking CI and waiting for Codex')
  const run = build ? await request('actions/runs/' + event.id) : await latestBuild(pr, request)
  if (comment && (!run || run.conclusion !== 'success')) {
    console.log('No successful current CI yet. Deferring to Platform.')
    return false
  }
  if (!matchesBuild(run, pr) || run.conclusion !== 'success' || (build && run.id !== event.id))
    return status('failure', 'No matching successful PR build')
  if (comment) await status('pending', 'Checking CI and waiting for Codex')
  const ai = isImgBot(pr.user) ? await waitForCodex(request, pr) : await readCodex(request, pr)
  if (ai === 'waiting') {
    console.log('Releasing runner. The official Codex summary update will resume nan-review.')
    return false
  }
  if (ai !== 'passed') return status('failure', 'Codex review: ' + ai)
  const result = await scope(pr, request)
  if (!result) return false
  const { change, behind } = result
  console.log(
    'PR scope',
    pr.number,
    change.fileCount,
    change.games.map((g) => g.id),
  )
  if (behind) return status('failure', 'Branch behind main. Sync the branch and check the new head.')
  if (!completeChecks(change, await runItems(request, run.id, 'jobs')))
    return status('failure', 'Incomplete checks for the changed paths')
  const imageProof = env.IMAGE_PROOF
  if (isImgBot(pr.user) && !imageEligible(pr, run, change, repo, imageProof))
    return status('failure', 'ImgBot requires verified lossless, image-only changes')
  const current = await request(endpoint)
  if (!samePull(pr, current)) return status('failure', 'Pull request changed during review')
  const [trusted, reviews] = await Promise.all([
    verifiedAuthor(current, run, repo, request),
    request(endpoint + '/reviews?per_page=100'),
  ])
  if ((await readCodex(request, current)) !== 'passed') return status('failure', 'Codex result changed')
  if (!policyAllows({ pr: current, change, trusted, reviews, run, imageProof }))
    return status('failure', 'Owner approval required, review blocked or paused')
  await status('success', 'Codex and author policy verified')
  return {
    build: pr.number + ':' + head + ':' + run.id,
    member:
      !change.platform &&
      effectiveReviews(reviews).some(
        (r) =>
          r.state === 'APPROVED' &&
          r.commit_id === head &&
          r.user.type === 'User' &&
          r.user.id !== pr.user.id,
      ),
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await evaluate(await reviewEvent())
  const outputs = ['approved=' + Boolean(result)]
  if (result) outputs.push('build=' + result.build, 'member=' + result.member)
  appendFileSync(process.env.GITHUB_OUTPUT, outputs.join('\n') + '\n')
}
