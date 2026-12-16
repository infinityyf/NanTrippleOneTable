import { readFileSync, appendFileSync } from 'node:fs'
import { reviewEvent } from './review-event.mjs'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { readCodex, samePull, waitForCodex } from './codex-review.mjs'
import { isImgBot, imageEligible } from './imgbot.mjs'
import { classify } from './classify.mjs'
import {
  repo,
  api,
  git,
  str,
  pullScope,
  reviewable,
  requestBuild,
  reviewBlocked,
  effectiveReviews,
} from './publish-policy.mjs'
import { standardRelease, supportingChange, trustedBuild, verifiedAuthor } from './trusted-review.mjs'
import { actionsBot, trustedAuthor } from '../tools/delivery/trust.js'
export { classify }

async function run() {
  const env = process.env
  const event = await reviewEvent()
  if (
    env.GITHUB_REPOSITORY !== repo ||
    event.path !== '.github/workflows/verify.yml' ||
    event.event !== 'pull_request' ||
    event.conclusion !== 'success'
  )
    return 'unrelated run'
  const head = event.head_sha
  const base = env.GITHUB_SHA
  if (!/^[a-f0-9]{40}$/.test(head)) return 'invalid SHA'
  const prs = (await api('commits/' + head + '/pulls')).filter(
    (p) =>
      p.state === 'open' && p.head.sha === head && p.base.ref === 'main' && p.base.repo.full_name === repo,
  )
  if (prs.length !== 1) return 'no unique live PR'
  const number = prs[0].number,
    endpoint = 'pulls/' + number
  const current = (p) =>
    p.state === 'open' &&
    !p.draft &&
    p.head.sha === head &&
    p.base.sha === base &&
    p.base.ref === 'main' &&
    !p.labels.some((l) => l.name === 'manual-review')
  const pr = await api(endpoint)
  if (!current(pr)) return 'manual: draft, label or stale base'
  // Only fetch Git objects. Neither a project checkout nor an artifact download is needed.
  git(
    'fetch',
    '--no-tags',
    '--depth=1',
    'https://github.com/' + repo + '.git',
    'refs/pull/' + number + '/head',
  )
  if (str('rev-parse', 'FETCH_HEAD') !== head) return 'head changed'
  const { change, behind } = await pullScope(base, head)
  if (behind) return 'waiting for main sync'
  const verified = async (p) => verifiedAuthor(p, await api('actions/runs/' + event.id), repo, api)
  const trusted = await verified(pr)
  if (!reviewable(change, pr, trusted)) return 'manual: platform or stale base'
  const { games } = change
  const image = isImgBot(pr.user)
  const imageCheck = async (p) =>
    imageEligible(p, await api('actions/runs/' + event.id), change, repo, env.IMAGE_PROOF)
  if (image && !(await imageCheck(pr))) return 'manual: missing ImgBot verification'
  const result = image
    ? { body: 'ImgBot 图片优化已逐张核验体积、格式、元数据和完整像素。仅合并图片，不签发游戏。' }
    : await assessGames(pr, games, event.id, api, fetch, trusted)
  if (!result.body) return result.reason
  const { body } = result
  if (!current(await api(endpoint))) return 'changed'
  const checks = () => api(endpoint + '/reviews?per_page=100')
  const ai = await waitForCodex(api, pr)
  if (ai !== 'passed') return 'manual: Codex ' + ai
  const latest = await api(endpoint)
  if (
    !samePull(pr, latest) ||
    (trusted && !(await verified(latest))) ||
    (image && !(await imageCheck(latest)))
  )
    return 'PR or permissions changed'
  const reviews = await checks()
  if (reviewBlocked(reviews, head)) return 'manual: review pending or dismissed'
  const approved = (rs) =>
    effectiveReviews(rs).some(
      (r) =>
        r.user.id === actionsBot &&
        r.commit_id === head &&
        r.state === 'APPROVED' &&
        r.body?.replaceAll('\r\n', '\n').trim() === body,
    )
  if (!approved(reviews))
    await api(endpoint + '/reviews', 'POST', { event: 'APPROVE', commit_id: head, body })
  for (let i = 0; i < 10; i++) {
    await sleep(2500)
    const p = await api(endpoint)
    if (!current(p) || (trusted && !(await verified(p))) || (image && !(await imageCheck(p))))
      return 'changed after review'
    if (p.mergeable_state !== 'clean') continue
    const rs = await checks()
    if (reviewBlocked(rs, head) || !approved(rs)) return 'manual: review changed'
    if ((await readCodex(api, pr)) !== 'passed') return 'manual: Codex review changed'
    const merged = await api(endpoint + '/merge', 'PUT', { sha: head, merge_method: 'squash' })
    if (!merged.merged) break
    if (image) return 'merged verified images only #' + number + ' ' + head
    // GitHub token merges need an explicit main build.
    await requestBuild(games, change.platform)
    return 'merged #' + number + ' ' + head + ' and requested a main build'
  }
  throw Error('Review complete, merge blocked. Inspect required branch checks.')
}
export async function assessGames(pr, games, runId, request = api, fetchContract = fetch, trusted = false) {
  const head = pr.head.sha
  const assigned = JSON.parse(readFileSync('.github/game-authors.json'))
  const receipts = []
  // Share only metadata from this exact run, never candidate bytes or PR code.
  const cache = new Map()
  const metadata = (path) => {
    if (!cache.has(path)) cache.set(path, request(path))
    return cache.get(path)
  }
  for (const s of games) {
    const { id } = s
    const known = pr.user.id === pr.base.repo.owner.id || assigned[id]?.includes(pr.user.id)
    if (!s.signedIds.includes(id)) {
      if (trusted) continue
      return { reason: 'manual: web ' + id }
    }
    if (!s.platform && classify(s.changes, s.before, known && s.before?.id === id) === 'auto') continue
    if (!trustedAuthor(pr.user.id) || (!standardRelease(s) && !supportingChange(s, pr.user.id)))
      return { reason: 'manual: author, dependencies or version for ' + id }
    let prior = {}
    if (s.before) {
      if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(s.before.version))
        return { reason: 'manual: invalid base version' }
      const r = await fetchContract(
        'https://table.2b81adad.nip.io/contracts/' + id + '/' + s.before.version + '.json',
        { redirect: 'error', signal: AbortSignal.timeout(15000) },
      )
      if (!r.ok) return { reason: 'manual: previous game contract unavailable for ' + id }
      prior = await r.json()
    }
    const run = await metadata('actions/runs/' + runId)
    const proof = await trustedBuild({ pr, s, run, api: metadata, repo, prior })
    if (!proof) return { reason: 'manual: ineligible build proof for ' + id }
    const prefix = games.length === 1 ? 'trusted-game-v1 ' : 'trusted-game-v2 ' + id + ' '
    receipts.push(prefix + runId + ' ' + proof.digest)
  }
  const body = [
    '已核对作者、最新提交、Codex 审查与 CI。平台上线仍需独立批准，游戏签发将分别复核主线构建。',
    '',
    ...receipts,
  ]
    .join('\n')
    .trim()
  return { body }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run()
  console.log(result)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, 'Repository review — ' + result + '\n')
}
