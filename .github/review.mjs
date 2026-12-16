import { readFileSync, appendFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { readCodex, samePull, waitForCodex } from './codex-review.mjs'
import { classify } from './classify.mjs'
import { repo, api, git, str, scope, highRisk } from './publish-policy.mjs'
import { standardRelease, supportingChange, trustedBuild } from './trusted-review.mjs'
import { actionsBot, trustedAuthor } from '../tools/delivery/trust.js'
export { classify }

async function run() {
  const env = process.env
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH)).workflow_run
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
  const s = scope(base, head)
  if (!s || s.changes.length !== pr.changed_files) return 'manual: platform, multiple games or stale base'
  const { id } = s
  const assigned = JSON.parse(readFileSync('.github/game-authors.json'))
  const known = pr.user.id === pr.base.repo.owner.id || assigned[id]?.includes(pr.user.id)
  const narrow = classify(s.changes, s.before, known && s.before?.id === id) === 'auto'
  let body = '限定的单游戏说明、样式或素材与作者检查通过，已通过 Platform CI。'
  if (!narrow) {
    if (
      !trustedAuthor(pr.user.id) ||
      !str('ls-tree', head, '--', 'projects/' + id + '/package.json') ||
      highRisk(s) ||
      (!standardRelease(s) && !supportingChange(s, pr.user.id))
    )
      return 'manual: requires review of author, dependencies, project type or version'
    let prior = {}
    if (s.before) {
      if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(s.before.version)) return 'manual: invalid base version'
      const r = await fetch(
        'https://table.2b81adad.nip.io/contracts/' + id + '/' + s.before.version + '.json',
        { redirect: 'error', signal: AbortSignal.timeout(15000) },
      )
      if (!r.ok) return 'manual: previous game contract unavailable'
      prior = await r.json()
    }
    const proof = await trustedBuild({ pr, s, run: await api('actions/runs/' + event.id), api, repo, prior })
    if (!proof) return 'manual: author, run, permissions or artifact proof ineligible'
    body =
      '可信开发者的单游戏版本已通过作者、依赖、权限和 CI 检查。签发前将复核主线构建摘要。\n\ntrusted-game-v1 ' +
      event.id +
      ' ' +
      proof.digest
  }
  if (!current(await api(endpoint))) return 'changed'
  const checks = () => api(endpoint + '/reviews?per_page=100')
  const blocked = (rs) =>
    rs.length >= 100 ||
    rs.some((r) => r.state === 'CHANGES_REQUESTED' || (r.state === 'DISMISSED' && r.commit_id === head))
  const ai = await waitForCodex(api, pr)
  if (ai !== 'passed') return 'manual: Codex ' + ai
  if (!samePull(pr, await api(endpoint))) return 'changed during Codex review'
  const reviews = await checks()
  if (blocked(reviews)) return 'manual: review pending or dismissed'
  const approved = (rs) =>
    rs.some(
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
    if (!current(p)) return 'changed after review'
    if (p.mergeable_state !== 'clean') continue
    const rs = await checks()
    if (blocked(rs) || !approved(rs)) return 'manual: review changed'
    if ((await readCodex(api, pr)) !== 'passed') return 'manual: Codex review changed'
    const merged = await api(endpoint + '/merge', 'PUT', { sha: head, merge_method: 'squash' })
    if (!merged.merged) break
    // GitHub token merges need an explicit main build.
    await api('actions/workflows/verify.yml/dispatches', 'POST', { ref: 'main', inputs: { game: id } })
    return 'merged #' + number + ' ' + head + ' and requested a main build'
  }
  throw Error('Review complete, merge blocked. Inspect required branch checks.')
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run()
  console.log(result)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, 'Game review — ' + result + '\n')
}
