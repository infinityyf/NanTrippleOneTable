// Never use artifact contents or URLs supplied by a PR to choose signing targets.

export async function runItems(api, run, field) {
  const items = []
  let expected
  for (let page = 1; ; page++) {
    const path = 'actions/runs/' + run + '/' + field + '?per_page=100' + (page === 1 ? '' : '&page=' + page)
    const data = await api(path)
    const batch = data[field]
    expected ??= data.total_count ?? batch.length
    if ((data.total_count ?? expected) !== expected || !Array.isArray(batch)) throw Error('Run changed')
    items.push(...batch)
    if (items.length === expected) return items
    if (batch.length !== 100 || items.length > expected) throw Error('Incomplete run evidence')
  }
}

export function candidates(artifacts, commit) {
  const targets = new Map()
  for (const artifact of artifacts) {
    if (!artifact.name.startsWith('candidate-')) continue
    const [, id, source, digest] =
      /^candidate-([a-z][a-z0-9-]{1,39})-([a-f0-9]{40})-([a-f0-9]{64})$/.exec(artifact.name) ?? []
    if (!id || source !== commit || targets.has(id)) throw Error('Invalid or duplicate game candidate')
    targets.set(id, { artifact, digest })
  }
  return targets
}

export async function mainBuild(api, repo, run) {
  if (!/^[1-9][0-9]{0,15}$/.test(run)) throw Error('Invalid source run')
  const ci = await api('actions/runs/' + run)
  if (
    ci.head_branch !== 'main' ||
    ci.repository.full_name !== repo ||
    ci.head_repository.full_name !== repo ||
    ci.conclusion !== 'success' ||
    ci.path !== '.github/workflows/verify.yml' ||
    !['push', 'workflow_dispatch'].includes(ci.event) ||
    !/^[a-f0-9]{40}$/.test(ci.head_sha)
  )
    throw Error('Not a successful main build')
  const artifacts = await runItems(api, run, 'artifacts')
  return { commit: ci.head_sha, targets: candidates(artifacts, ci.head_sha) }
}
