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
        Authorization: 'Bearer ' + token,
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

const main = (run, sha) =>
  run.head_branch === 'main' &&
  run.head_sha === sha &&
  run.head_repository?.id === repoId &&
  run.repository?.id === repoId

// Require a current main build with exactly one unexpired platform package.
export async function candidate(api) {
  const { sha } = await api('commits/main')
  check(/^[0-9a-f]{40}$/.test(sha))
  const { workflow_runs: rows } = await api(
    'actions/workflows/verify.yml/runs?branch=main&head_sha=' + sha + '&per_page=100',
  )
  const run = rows.find(
    (r) =>
      main(r, sha) &&
      r.path === '.github/workflows/verify.yml' &&
      ['workflow_dispatch', 'push'].includes(r.event),
  )
  if (!run || run.status !== 'completed' || run.conclusion !== 'success') return
  check(valid(run.id) && valid(run.run_attempt))
  const name = 'platform-' + sha
  const { total_count, artifacts } = await api('actions/runs/' + run.id + '/artifacts?name=' + name)
  if (!total_count) return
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

export async function dispatch(api, target, mode) {
  check(['preview', 'safe', 'reconnect'].includes(mode))
  const { workflow_run_id: id } = await api('actions/workflows/deploy-platform.yml/dispatches', {
    ref: 'main',
    inputs: { build: String(target.build), mode, pin: target.pin },
  })
  check(valid(id))
  return id
}

export async function finished(api, target, mode, id) {
  const path = 'actions/runs/' + id
  const run = await api(path)
  check(
    run.id === id &&
      main(run, target.sha) &&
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
  if (passed('Waiting for platform idle')) return 'waiting'
  return passed('Platform deployment confirmed') ? 'success' : 'failed'
}
