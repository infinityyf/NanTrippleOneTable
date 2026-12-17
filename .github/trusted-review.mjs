import { runItems } from './run-evidence.mjs'
import {
  trustedAuthor,
  capabilities,
  requiresOwner,
  canReviewSupportingChange,
  actionsBot,
} from '../tools/delivery/trust.js'

// A PR build publishes metadata only. Do not download, import or extract its artifacts here.
// The protected signer later matches this digest against the independent main build.
export function repositoryAuthor(pr, repo, permission) {
  return (
    pr.user.type === 'User' &&
    trustedAuthor(pr.user.id) &&
    permission.user?.id === pr.user.id &&
    ['write', 'maintain', 'admin'].includes(permission.permission) &&
    pr.head.repo?.full_name === repo &&
    pr.base.repo.full_name === repo &&
    pr.base.ref === 'main' &&
    !pr.draft &&
    !pr.labels.some((l) => l.name === 'manual-review')
  )
}
// A sync identity is never a trusted author or an independent reviewer.
// Existing github-actions sync receipts remain verifiable after migration.
export const syncApp = 'nan-table-pr-sync'
export function isSyncActor(actor) {
  return (
    actor?.type === 'Bot' &&
    ((actor.id === 370150436 && actor.login === syncApp + '[bot]') ||
      (actor.id === actionsBot && actor.login === 'github-actions[bot]'))
  )
}
export function verifiedAuthor(pr, run, repo, api) {
  return checkAuthor(pr, run, repo, api, pr.base.sha)
}
// Only a subsequent sync can chain a previous merge. Its second parent must
// match the immutable common ancestor GitHub computed for this new base/head.
// Approval still requires the current main, never this historical exception.
export function authorForSync(pr, run, repo, api, ancestor) {
  return checkAuthor(pr, run, repo, api, ancestor)
}
async function checkAuthor(pr, run, repo, api, expectedParent) {
  if (!trustedAuthor(pr.user.id)) return false
  const permission = await api('collaborators/' + encodeURIComponent(pr.user.login) + '/permission')
  if (eligible(pr, run, repo, permission)) return true
  if (!matchingBuild(pr, run, repo, permission) || !isSyncActor(run.actor)) return false
  // Never trust a bot by identity alone. Only our protected main sync can
  // certify that a reviewed author's head was updated with GitHub's exact merge tree.
  const name = 'sync-' + pr.number + '-' + pr.head.sha
  const { artifacts, total_count } = await api('actions/artifacts?name=' + name)
  if (
    total_count !== 1 ||
    artifacts?.length !== 1 ||
    artifacts[0].name !== name ||
    artifacts[0].expired ||
    !artifacts[0].workflow_run?.id
  )
    return false
  const source = await api('actions/runs/' + artifacts[0].workflow_run.id)
  const commit = await api('git/commits/' + pr.head.sha)
  return (
    source.path === '.github/workflows/sync-main.yml' &&
    source.head_branch === 'main' &&
    source.repository?.full_name === repo &&
    source.head_repository?.full_name === repo &&
    ['workflow_run', 'push', 'workflow_dispatch'].includes(source.event) &&
    source.conclusion === 'success' &&
    commit.parents?.length === 2 &&
    source.head_sha === commit.parents[1].sha &&
    (pr.merged || (/^[a-f0-9]{40}$/.test(expectedParent) && source.head_sha === expectedParent))
  )
}
export function eligible(pr, run, repo, permission) {
  return (
    matchingBuild(pr, run, repo, permission) &&
    run.actor?.type === 'User' &&
    (run.actor.id === pr.user.id || run.actor.id === pr.base.repo.owner.id)
  )
}
function matchingBuild(pr, run, repo, permission) {
  return (
    repositoryAuthor(pr, repo, permission) &&
    run.event === 'pull_request' &&
    run.path === '.github/workflows/verify.yml' &&
    run.conclusion === 'success' &&
    run.head_sha === pr.head.sha &&
    run.head_repository?.full_name === repo &&
    run.repository?.full_name === repo &&
    run.head_branch === pr.head.ref &&
    (run.pull_requests?.some((p) => p.number === pr.number) || (pr.merged && run.pull_requests?.length === 0))
  )
}
export function proofOf(artifacts, id, prior = {}, authorId, ids = [id]) {
  const proofs = new Map()
  for (const artifact of artifacts) {
    if (!artifact.name.startsWith('game-proof-')) continue
    const [, game, digest, flags] =
      /^game-proof-([a-z][a-z0-9-]{1,39})-([a-f0-9]{64})-([01]{3})$/.exec(artifact.name) ?? []
    if (!game || proofs.has(game) || !ids.includes(game)) return null
    proofs.set(game, { digest, flags, expired: artifact.expired })
  }
  const proof = proofs.get(id)
  if (
    !proof ||
    proof.expired ||
    proofs.size !== ids.length ||
    requiresOwner(proof.flags, capabilities(prior), authorId)
  )
    return null
  return { digest: proof.digest, flags: proof.flags }
}

// v1 receipts remain valid only for their original single-project PRs.
export function reviewProof(body, s) {
  const lines = (body ?? '').trim().split(/\r?\n/)
  if (!s.ids || s.ids.length === 1) {
    const [, runId, digest] = /^trusted-game-v1 ([1-9][0-9]{0,15}) ([a-f0-9]{64})$/.exec(lines.at(-1)) ?? []
    return runId ? { runId, digest } : null
  }
  const entries = new Map()
  for (const line of lines.filter((l) => l.startsWith('trusted-game-'))) {
    const [, id, runId, digest] =
      /^trusted-game-v2 ([a-z][a-z0-9-]{1,39}) ([1-9][0-9]{0,15}) ([a-f0-9]{64})$/.exec(line) ?? []
    if (!id || !s.ids.includes(id) || entries.has(id)) return null
    entries.set(id, { runId, digest })
  }
  return entries.get(s.id) ?? null
}

export async function trustedBuild({ pr, s, run, api, repo, prior }) {
  if (!trustedAuthor(pr.user.id) || !run || !s || (s.fileCount ?? s.changes.length) !== pr.changed_files)
    return null
  if (!(await verifiedAuthor(pr, run, repo, api))) return null
  const jobs = await runItems(api, run.id, 'jobs')
  if (
    !['gate', 'game (' + s.id + ')'].every((name) =>
      jobs.some((j) => j.name === name && j.conclusion === 'success'),
    )
  )
    return null
  const artifacts = await runItems(api, run.id, 'artifacts')
  return proofOf(artifacts, s.id, prior, pr.user.id, s.signedIds ?? s.ids)
}
// Documentation and tests can merge without creating a release. Runtime changes still need a new version.
export function supportingChange(s, authorId) {
  return (
    canReviewSupportingChange(authorId) &&
    s.before?.id === s.id &&
    s.changes.length > 0 &&
    s.changes.every(({ path }) => /(?:^|\/)[^/]+(?:\.md|\.test\.[cm]?js)$/.test(path))
  )
}
export function standardRelease(s) {
  const head = s.read(s.head, 'game.json')
  if (head.id !== s.id || head.entry || head.permissions || head.capabilities) return false
  const tuple = (v) =>
    /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v) ? v.split('.').reduce((a, b) => 10000 * a + Number(b), 0) : -1
  if (tuple(head.version) <= (s.before ? tuple(s.before.version) : -1)) return false
  return ['package.json', 'package-lock.json'].every((path) => s.read(s.head, path).version === head.version)
}
