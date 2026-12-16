// This identity is never a trusted developer or a release approver.
const botId = 31301654
export const isImgBot = (user) => user?.id === botId || user?.login === 'imgbot[bot]'
const authentic = (user) => user?.type === 'Bot' && user.id === botId && user.login === 'imgbot[bot]'
const path =
  /^(?:resources\/(?:boot|play|detail|original)|media|art-sources|evidence|review|docs)\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.(?:png|jpg|jpeg)$/

// Proof comes only from the read-only job in this protected workflow run.
// No approval comments, uploaded artifacts or PR-provided outputs are used.
export function imageEligible(pr, run, change, repo, proof) {
  const { base, head } = pr
  return (
    authentic(pr.user) &&
    pr.state === 'open' &&
    !pr.draft &&
    !pr.labels.some((l) => l.name === 'manual-review') &&
    base.repo.full_name === repo &&
    base.ref === 'main' &&
    head.repo?.full_name === repo &&
    head.ref === 'imgbot' &&
    /^[0-9a-f]{40}$/.test(base.sha) &&
    /^[0-9a-f]{40}$/.test(head.sha) &&
    proof === base.sha + ':' + head.sha &&
    run?.event === 'pull_request' &&
    run.path === '.github/workflows/verify.yml' &&
    run.conclusion === 'success' &&
    run.head_sha === head.sha &&
    run.head_branch === head.ref &&
    run.repository?.full_name === repo &&
    run.head_repository?.full_name === repo &&
    run.pull_requests?.some((p) => p.number === pr.number) &&
    (authentic(run.actor) || (run.actor?.type === 'User' && run.actor.id === base.repo.owner.id)) &&
    !change.platform &&
    change.fileCount > 0 &&
    change.fileCount <= 300 &&
    change.fileCount === pr.changed_files &&
    change.games.length > 0 &&
    change.games.every(
      (s) =>
        s.base === base.sha &&
        s.head === head.sha &&
        s.before?.id === s.id &&
        s.signedIds.includes(s.id) &&
        s.changes.every((c) => c.previousMode === '100644' && c.mode === '100644' && path.test(c.path)),
    )
  )
}
