// Only fixed endpoints in this repository. No caller-controlled workflow, branch or URLs.
const repo = 'infinityyf/NanTrippleOneTable'
const repoId = 1495223160
const owner = 23354228
export const runUrl = (id) => 'https://github.com/' + repo + '/actions/runs/' + id
const valid = (id) => Number.isSafeInteger(id) && id > 0
export function check(ok, reason = 'invalid') {
  if (!ok) throw Error(reason)
}

export function github(token, post = fetch) {
  return async (path, body) => {
    const r = await post('https://api.github.com/repos/' + repo + '/' + path, {
      headers: {
        'X-GitHub-Api-Version': '2026-03-10',
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        'Cache-Control': 'no-cache',
      },
      method: body ? 'POST' : 'GET',
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
    check(r.ok, 'github-' + r.status)
    return r.json()
  }
}

const main = (run) =>
  run.head_branch === 'main' &&
  /^[0-9a-f]{40}$/.test(run.head_sha) &&
  run.head_repository?.id === repoId &&
  run.repository?.id === repoId

// An immutable, completed game-only attempt cannot later produce a platform package.
// Cache just that fact. Always re-read the current run attempts, package and Git trees.
const gamesOnly = new WeakMap()
async function gameBuild(api, run) {
  if (!gamesOnly.has(api)) gamesOnly.set(api, new Set())
  const seen = gamesOnly.get(api)
  const attempt = run.id + '/attempts/' + run.run_attempt
  const data = await api('actions/runs/' + attempt + '/jobs?per_page=100')
  const jobs = data.jobs
  if (!Array.isArray(jobs) || jobs.length !== data.total_count ||
      !jobs.some(j => j.name === 'game-starter' && j.conclusion === 'skipped') ||
      !jobs.some(j => /^game \([a-z][a-z0-9-]+\)$/.test(j.name) && j.conclusion === 'success') ||
      jobs.some(j => j.name === 'verify' || j.name === 'verify-shard-2')) return false
  if (seen.size >= 100) seen.clear()
  seen.add(attempt)
  return true
}

// Compare complete, non-recursive root trees. Never infer equivalence from a
// truncated changed-files list, or traverse a game's files.
async function platformTree(api, sha) {
  const { tree, truncated } = await api('git/trees/' + sha)
  check(truncated === false && Array.isArray(tree) && tree.length > 0)
  const entries = new Map()
  for (const { path, type, mode, sha: id } of tree) {
    check(typeof path === 'string' && path && !path.includes('/') && !entries.has(path) &&
      typeof mode === 'string' && typeof type === 'string' && /^[0-9a-f]{40}$/.test(id))
    entries.set(path, [path, mode, type, id])
  }
  for (const key of ['projects', '.github', 'server']) {
    const entry = entries.get(key)
    check(entry?.[1] === '040000' && entry[2] === 'tree')
  }
  entries.delete('projects')
  return JSON.stringify([...entries.values()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
}

async function artifact(api, run) {
  const sha = run.head_sha
  const name = 'platform-' + sha
  const { total_count, artifacts } = await api('actions/runs/' + run.id + '/artifacts?name=' + name)
  if (total_count === 0) {
    check(Array.isArray(artifacts) && artifacts.length === 0)
    return
  }
  const [a] = artifacts
  check(
    total_count === 1 &&
      artifacts.length === 1 &&
      a.name === name &&
      a.expired === false &&
      a.workflow_run?.id === run.id &&
      valid(a.id) &&
      a.size_in_bytes > 0 &&
      a.size_in_bytes <= 8388608 &&
      /^sha256:[a-f0-9]{64}$/.test(a.digest),
  )
  return { sha, build: run.id, pin: [sha, run.id, run.run_attempt, a.id, a.digest].join(':') }
}

// Scheduled approval is always for the exact current commit. Only a manual
// card can keep its original immutable build across game-only merges.
export async function candidate(api, { missing, manual = false } = {}) {
  const { sha } = await api('commits/main')
  check(/^[0-9a-f]{40}$/.test(sha))
  const filter = manual ? '' : '&head_sha=' + sha
  const { workflow_runs: rows } = await api(
    'actions/workflows/verify.yml/runs?branch=main' + filter + '&per_page=100',
  )
  for (const run of rows) {
    if (run.path !== '.github/workflows/verify.yml' ||
        !['workflow_dispatch', 'push'].includes(run.event)) continue
    check(main(run) && valid(run.id) && valid(run.run_attempt))
    if (!manual && run.head_sha !== sha) continue
    if (run.status !== 'completed') {
      if (manual) throw Error('pending')
      return
    }
    if (run.conclusion !== 'success') return
    if (manual && gamesOnly.get(api)?.has(run.id + '/attempts/' + run.run_attempt)) continue
    const target = await artifact(api, run)
    if (!target) {
      if (manual && await gameBuild(api, run)) continue
      break
    }
    if (sha !== target.sha) {
      const [before, after] = await Promise.all([platformTree(api, target.sha), platformTree(api, sha)])
      if (before !== after) return
    }
    check((await api('commits/main')).sha === sha, 'stale')
    return { ...target, head: sha }
  }
  if (missing) await missing(sha)
}

export async function dispatch(api, target, mode) {
  check(['preview', 'safe', 'reconnect'].includes(mode))
  const pin = target.head === target.sha ? target.pin : target.pin + ':' + target.head
  const { workflow_run_id: id } = await api('actions/workflows/deploy-platform.yml/dispatches', {
    ref: 'main',
    inputs: { build: String(target.build), mode, pin },
  })
  check(valid(id))
  return id
}

export async function finished(api, target, mode, id) {
  const path = 'actions/runs/' + id
  const run = await api(path)
  check(
    run.id === id &&
      main(run) && run.head_sha === target.head &&
      run.path === '.github/workflows/deploy-platform.yml' &&
      run.actor?.id === owner &&
      run.triggering_actor?.id === owner &&
      run.run_attempt === 1 &&
      run.event === 'workflow_dispatch' &&
      run.display_title === 'platform ' + target.build + ' ' + mode,
  )
  if (run.status !== 'completed') return 'pending'
  if (run.conclusion !== 'success') return 'failed'
  const { jobs } = await api(path + '/attempts/1/jobs')
  const deployed = jobs.find(j => j.name === 'deploy' && j.status === 'completed' && j.conclusion === 'success')
  const passed = name => deployed?.steps?.some(s => s.name === name && s.conclusion === 'success')
  if (!passed('Verify immutable main artifact and request the selected operation')) return 'failed'
  if (mode !== 'safe') return 'success'
  if (passed('Waiting for previous platform generation')) return 'draining'
  if (passed('Waiting for platform idle')) return 'waiting'
  return passed('Platform deployment confirmed') ? 'success' : 'failed'
}

// Scheduled authority is limited to an independently reviewed, merged PR.
// Query public GitHub metadata, never give the bridge additional write scopes.
export async function approvedMain(api, sha, metadata = api) {
  if (!/^[a-f0-9]{40}$/.test(sha)) return false
  const merged = (await api('commits/' + sha + '/pulls')).filter(p =>
    p.merged_at && p.base?.repo?.id === repoId && p.base.ref === 'main' &&
    valid(p.number) && /^[a-f0-9]{40}$/.test(p.head?.sha))
  if (merged.length !== 1) return false
  const [pr] = merged
  if (pr.draft || !valid(pr.user?.id) || !Array.isArray(pr.labels) ||
      pr.labels.some(l => l.name === 'manual-review')) return false
  // The PR list may omit merge_commit_sha. Require GitHub's merged event
  // for this exact main commit, not just a commit associated with a PR.
  let matched = false
  for (let page = 1; page <= 3; page++) {
    const events = await api('issues/' + pr.number + '/events?per_page=100&page=' + page)
    if (events.some(e => e.event === 'merged' && e.commit_id === sha)) {
      matched = true
      break
    }
    if (events.length < 100) break
  }
  if (!matched) return false
  const head = 'commits/' + pr.head.sha
  const { statuses } = await api(head + '/status')
  if (statuses.find(s => s.context === 'nan-review')?.state !== 'success') return false
  const { check_runs: checks } = await api(head + '/check-runs?check_name=gate')
  if (checks.find(c => c.name === 'gate' && c.app?.slug === 'github-actions')?.conclusion !== 'success')
    return false
  const votes = await api('pulls/' + pr.number + '/reviews?per_page=100')
  if (votes.length >= 100) return false
  // Mirror effectiveReviews, reviewBlocked and decide in .github/publish-policy.mjs.
  // This standalone service cannot import the CI checkout or its dependencies.
  const last = new Map()
  for (const r of votes) {
    if (!['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state)) continue
    if (!valid(r.user?.id)) return false
    last.set(r.user.id, r)
  }
  const effective = [...last.values()]
  if (effective.some(r => r.state === 'CHANGES_REQUESTED' ||
    (r.state === 'DISMISSED' && r.commit_id === pr.head.sha))) return false
  const independent = effective.filter(r =>
    r.state === 'APPROVED' && r.commit_id === pr.head.sha && r.user.id !== pr.user.id)
  if (independent.some(({ user }) =>
    user.type === 'Bot' && user.login === 'github-actions[bot]' && user.id === 41898282)) return true
  for (const { user } of independent) {
    if (user.type !== 'User' || !/^[a-zA-Z0-9-]+$/.test(user.login)) continue
    const result = await metadata('collaborators/' + encodeURIComponent(user.login) + '/permission')
    if (result.user?.id === user.id && ['write', 'admin', 'maintain'].includes(result.permission))
      return true
  }
  return false
}
