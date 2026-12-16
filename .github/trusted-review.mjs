import { trustedAuthor, capabilities, requiresOwner, canReviewSupportingChange } from '../tools/delivery/trust.js'

// A PR build publishes metadata only. Do not download, import or extract its artifacts here.
// The protected signer later matches this digest against the independent main build.
export function eligible(pr, run, repo, permission) {
  return (
    pr.user.type === 'User' &&
    trustedAuthor(pr.user.id) &&
    permission.user?.id === pr.user.id &&
    ['write', 'maintain', 'admin'].includes(permission.permission) &&
    pr.head.repo?.full_name === repo &&
    pr.base.repo.full_name === repo &&
    pr.base.ref === 'main' &&
    !pr.draft &&
    !pr.labels.some((l) => l.name === 'manual-review') &&
    run.event === 'pull_request' &&
    run.path === '.github/workflows/verify.yml' &&
    run.conclusion === 'success' &&
    run.head_sha === pr.head.sha &&
    run.head_repository?.full_name === repo &&
    run.repository?.full_name === repo &&
    run.head_branch === pr.head.ref &&
    (run.pull_requests?.some((p) => p.number === pr.number) ||
      (pr.merged && run.pull_requests?.length === 0)) &&
    run.actor?.type === 'User' &&
    (run.actor.id === pr.user.id || run.actor.id === pr.base.repo.owner.id)
  )
}
export function proofOf(artifacts, id, prior = {}, authorId) {
  const proofs = artifacts.filter((a) => a.name.startsWith('game-proof-'))
  if (proofs.length !== 1 || proofs[0].expired) return null
  const [, game, digest, flags] =
    /^game-proof-([a-z][a-z0-9-]{1,39})-([a-f0-9]{64})-([01]{3})$/.exec(proofs[0].name) ?? []
  if (game !== id || requiresOwner(flags, capabilities(prior), authorId)) return null
  return { digest, flags }
}
export async function trustedBuild({ pr, s, run, api, repo, prior }) {
  if (!trustedAuthor(pr.user.id) || !run || !s || s.changes.length !== pr.changed_files) return null
  const permission = await api('collaborators/' + encodeURIComponent(pr.user.login) + '/permission')
  if (!eligible(pr, run, repo, permission)) return null
  const { jobs } = await api('actions/runs/' + run.id + '/jobs?per_page=100')
  if (
    !['gate', 'game (' + s.id + ')'].every((name) =>
      jobs.some((j) => j.name === name && j.conclusion === 'success'),
    )
  )
    return null
  const { artifacts, total_count } = await api('actions/runs/' + run.id + '/artifacts?per_page=100')
  if (total_count !== artifacts.length) return null
  return proofOf(artifacts, s.id, prior, pr.user.id)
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
