import { verify } from 'node:crypto'
const repo = 'infinityyf/NanTrippleOneTable'
const api = 'https://api.github.com/repos/' + repo + '/'
const origin = 'https://table.2b81adad.nip.io'
const channel = 'https://raw.githubusercontent.com/' + repo + '/nan-automatic/index.json'
const sha = (v) => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v)
const positive = (v) => Number.isSafeInteger(v) && v > 0
export function validThread(t) {
  return typeof t === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(t)
}
export function validReceipt(job, r) {
  return (
    !!r &&
    positive(r.pr) &&
    sha(r.head) &&
    (job.game === '平台'
      ? r.target === r.head
      : typeof r.target === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(r.target))
  )
}
function assert(v) {
  if (!v) throw Error('release evidence')
}

export function matchesGame(job, envelope, live, key) {
  assert(verify(null, Buffer.from(envelope.payload), key, Buffer.from(envelope.signature, 'base64')))
  const signed = JSON.parse(envelope.payload)
  assert(signed.format === 'nan-automatic-v1' && signed.origin === origin)
  const entries = signed.games.filter((g) => g.id === job.game)
  const games = live.games.filter((g) => g.id === job.game)
  if (entries.length !== 1 || games.length !== 1) return false
  const [entry] = entries,
    [current] = games
  return (
    entry.policy === 'scheduled' &&
    entry.pr === job.pr &&
    entry.head === job.finalHead &&
    entry.version === job.target &&
    /^[a-f0-9]{32}$/.test(entry.bundleId) &&
    current.mode === 'online' &&
    current.game.id === job.game &&
    current.game.version === job.target &&
    current.game.bundleId === entry.bundleId
  )
}

async function includesCommit(get, base, head) {
  if (!sha(base) || !sha(head)) return false
  if (base === head) return true
  const comparison = await get(api + 'compare/' + base + '...' + head + '?per_page=1')
  return comparison.status === 'ahead' && comparison.merge_base_commit?.sha === base
}
export async function platformDeployment(job, get) {
  const { workflow_runs: runs } = await get(
    api + 'actions/workflows/deploy-platform.yml/runs?branch=main&status=success&per_page=30',
  )
  for (const run of runs) {
    const match = /^platform ([1-9]\d{0,18}) (safe|idle|reconnect)$/.exec(run.display_title)
    if (
      !match ||
      run.path !== '.github/workflows/deploy-platform.yml' ||
      run.conclusion !== 'success' ||
      run.event !== 'workflow_dispatch' ||
      run.head_branch !== 'main' ||
      !positive(run.id) ||
      !(Date.parse(run.created_at) >= job.submitted)
    )
      continue
    const build = await get(api + 'actions/runs/' + match[1])
    if (
      build.path !== '.github/workflows/verify.yml' ||
      build.head_branch !== 'main' ||
      build.conclusion !== 'success' ||
      build.head_repository?.full_name !== repo ||
      !(await includesCommit(get, job.merged, build.head_sha))
    )
      continue
    const { jobs } = await get(api + 'actions/runs/' + run.id + '/jobs')
    const deployed = jobs.some(
      (j) =>
        j.name === 'deploy' &&
        j.conclusion === 'success' &&
        j.steps.some(
          (s) =>
            s.conclusion === 'success' &&
            s.name ===
              (match[2] === 'safe'
                ? 'Platform deployment confirmed'
                : 'Verify immutable main artifact and request the selected operation'),
        ),
    )
    if (deployed) return build.head_sha
  }
  return null
}

// Public read-only evidence, independent of the desktop's GitHub login.
export function tracker(publicKey, request = fetch, now = Date.now) {
  const cache = new Map()
  let quotaReset = 0
  async function get(url) {
    const saved = cache.get(url)
    if (saved?.until > now()) return saved.data
    const git = url.startsWith(api)
    if (git && now() < quotaReset) throw Error('rate limited')
    const r = await request(url, {
      headers: { 'User-Agent': 'Nan-feedback-release' },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
    if (git && (r.status === 429 || r.headers.get('x-ratelimit-remaining') === '0'))
      quotaReset = Math.max(now() + 60000, Number(r.headers.get('x-ratelimit-reset')) * 1000 || 0)
    assert(r.ok)
    const data = await r.json()
    if (cache.size >= 96) cache.delete(cache.keys().next().value)
    cache.set(url, { data, until: now() + (git ? 90000 : 30000) })
    return data
  }
  return async (job) => {
    if (job.release === 'review') {
      const pr = await get(api + 'pulls/' + job.pr)
      assert(
        pr.number === job.pr &&
          pr.head?.repo?.full_name === repo &&
          pr.head.ref === 'codex/repair-' + job.attempt &&
          pr.base?.ref === 'main' &&
          pr.base.repo?.full_name === repo,
      )
      if (pr.merged !== true) return pr.state === 'closed' ? { release: 'closed' } : null
      assert(sha(pr.merge_commit_sha) && (await includesCommit(get, job.prHead, pr.head.sha)))
      let target = pr.merge_commit_sha
      if (job.game !== '平台') {
        assert(/^[a-z][a-z0-9-]{1,39}$/.test(job.game))
        // Follow-up commits may bump the version again. Read the immutable merge, never moving main.
        const manifest = await get(
          'https://raw.githubusercontent.com/' +
            repo +
            '/' +
            pr.merge_commit_sha +
            '/projects/' +
            job.game +
            '/game.json',
        )
        target = manifest.version
        assert(manifest.id === job.game && validReceipt(job, { pr: job.pr, head: pr.head.sha, target }))
      }
      return { release: 'merged', merged: pr.merge_commit_sha, finalHead: pr.head.sha, target }
    }
    if (job.release !== 'merged') return null
    if (job.game === '平台') {
      const deployed = await platformDeployment(job, get)
      return deployed ? { release: 'published', deployed } : null
    }
    if (matchesGame(job, await get(channel), await get(origin + '/api/v1/games/status'), publicKey))
      return { release: 'published' }
    return null
  }
}
