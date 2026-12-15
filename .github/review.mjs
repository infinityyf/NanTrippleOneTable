import { readFileSync, appendFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { isDeepStrictEqual } from 'node:util'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const docs = /^(README|VERIFICATION|MAPS|COVER)\.md$/
const metadata = ['game.json', 'package.json', 'package-lock.json']
const media =
  /^resources\/(boot|play|detail|original)\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(webp|png|jpg|ogg|mp3)$/
function mediaType(b, ext) {
  const magic = b.subarray(0, 12).toString('latin1')
  return {
    webp: magic.startsWith('RIFF') && magic.endsWith('WEBP'),
    png: magic.startsWith('\x89PNG\r\n\x1a\n'),
    jpg: magic.startsWith('\xff\xd8\xff'),
    ogg: magic.startsWith('OggS'),
    mp3: magic.startsWith('ID3') || (b[0] === 255 && (b[1] & 224) === 224),
  }[ext]
}
export function classify(changes, oldGame, assigned) {
  if (!assigned || !oldGame || changes.length === 0 || changes.length > 40) return 'manual: scope or author'
  let next,
    assets = false,
    total = 0
  const versions = new Set()
  for (const { path, mode, previousMode, read } of changes) {
    if (mode !== '100644' || !['100644', '000000'].includes(previousMode)) return 'manual: mode or deletion'
    if (path === 'resources/boot/cover.webp') return 'manual: public lobby cover'
    if (docs.test(path)) {
      const b = read()
      if (b.length > 65536 || /<script|javascript:|data:|-----BEGIN .*PRIVATE KEY/i.test(b.toString()))
        return 'manual: document'
    } else if (metadata.includes(path)) {
      if (previousMode !== '100644') return 'manual: new metadata'
      const old = JSON.parse(read(true)),
        updated = JSON.parse(read())
      const version = updated.version
      if (
        old.version !== oldGame.version ||
        !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version) ||
        (next && version !== next)
      )
        return 'manual: version'
      const normalize = (v) => v.split('.').reduce((n, p) => n * 10000 + Number(p), 0)
      if (normalize(version) <= normalize(old.version)) return 'manual: downgrade'
      old.version = version
      if (path === 'package-lock.json') old.packages[''].version = version
      if (!isDeepStrictEqual(old, updated)) return 'manual: metadata beyond version'
      next = version
      versions.add(path)
    } else if (path === 'game.css' && previousMode === '100644') {
      const css = read().toString()
      if (css.length > 60000 || /url\s*\(|@import|image-set|expression\s*\(|\\|[<>]/i.test(css))
        return 'manual: CSS with external or dynamic content'
      assets = true
    } else if (media.test(path)) {
      const b = read()
      total += b.length
      if (total > 8 * 1024 * 1024 || !mediaType(b, path.split('.').pop())) return 'manual: media'
      assets = true
    } else return 'manual: code, configuration or unknown path'
  }
  return assets
    ? versions.size === 3
      ? 'auto'
      : 'manual: missing version bump'
    : versions.size
      ? 'manual: version only'
      : 'auto'
}
async function run() {
  const env = process.env
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH)).workflow_run
  const repo = env.GITHUB_REPOSITORY
  if (
    repo !== 'infinityyf/NanTrippleOneTable' ||
    event.path !== '.github/workflows/verify.yml' ||
    event.event !== 'pull_request' ||
    event.conclusion !== 'success'
  )
    return 'unrelated run'
  const api = async (path, method = 'GET', body) => {
    const r = await fetch('https://api.github.com/repos/' + repo + '/' + path, {
      method,
      headers: { Authorization: 'Bearer ' + env.GH_TOKEN, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(25000),
    })
    if (!r.ok) throw Error(method + ' ' + path + ' ' + r.status + ' ' + (await r.text()).slice(0, 240))
    return r.status === 204 ? null : r.json()
  }
  const head = event.head_sha
  if (!/^[a-f0-9]{40}$/.test(head)) return 'invalid SHA'
  const prs = (await api('commits/' + head + '/pulls')).filter(
    (p) =>
      p.state === 'open' && p.head.sha === head && p.base.ref === 'main' && p.base.repo.full_name === repo,
  )
  if (prs.length !== 1) return 'no unique live PR'
  const number = prs[0].number
  const endpoint = 'pulls/' + number
  const pr = await api(endpoint)
  if (
    pr.draft ||
    pr.head.sha !== head ||
    pr.base.sha !== env.GITHUB_SHA ||
    pr.labels.some((l) => l.name === 'manual-review')
  )
    return 'manual: draft, label or stale base'
  const git = (...args) => execFileSync('git', args, { maxBuffer: 10 * 1024 * 1024 })
  // Fetch a fixed public ref as objects only. No target checkout, hooks, dependencies or project commands.
  git(
    'fetch',
    '--no-tags',
    '--depth=1',
    'https://github.com/' + repo + '.git',
    'refs/pull/' + number + '/head',
  )
  if (git('rev-parse', 'FETCH_HEAD').toString().trim() !== head) return 'head changed'
  const base = pr.base.sha
  const raw = git('diff', '--no-ext-diff', '--no-renames', '--raw', '-z', base, head).toString().split('\0')
  const changes = []
  let id
  const blob = (sha, path) => {
    const spec = sha + ':' + path
    if (Number(git('cat-file', '-s', spec)) > 8388608) throw Error('oversize')
    return git('cat-file', 'blob', spec)
  }
  for (let i = 0; i < raw.length - 1; i += 2) {
    const [, previousMode, mode] = /^:(\d+) (\d+) /.exec(raw[i])
    const full = raw[i + 1],
      m = /^projects\/([a-z][a-z0-9-]{1,39})\/(.+)$/.exec(full)
    if (!m || (id && id !== m[1])) return 'manual: platform or multiple projects'
    id = m[1]
    changes.push({ path: m[2], previousMode, mode, read: (old) => blob(old ? base : head, full) })
  }
  if (!id || changes.length !== pr.changed_files) return 'manual: scope'
  const assigned = JSON.parse(readFileSync('.github/game-authors.json'))
  const known = pr.user.id === pr.base.repo.owner.id || assigned[id]?.includes(pr.user.id)
  if (
    !known ||
    changes.some(
      (c) => !docs.test(c.path) && !media.test(c.path) && !metadata.includes(c.path) && c.path !== 'game.css',
    )
  )
    return 'manual: owner or code review'
  const path = 'projects/' + id + '/game.json'
  if (!git('ls-tree', base, '--', path).length) return 'manual: new game'
  const old = JSON.parse(blob(base, path))
  const decision = classify(changes, old, known && old.id === id)
  if (decision !== 'auto') return decision
  const latest = await api(endpoint)
  if (
    latest.state !== 'open' ||
    latest.draft ||
    latest.head.sha !== head ||
    latest.base.sha !== base ||
    latest.labels.some((l) => l.name === 'manual-review')
  )
    return 'changed'
  const reviews = await api(endpoint + '/reviews?per_page=100')
  if (reviews.length === 100 || reviews.some((r) => r.state === 'CHANGES_REQUESTED'))
    return 'manual: review pending'
  if (
    !reviews.some(
      (r) => r.user.login === 'github-actions[bot]' && r.commit_id === head && r.state === 'APPROVED',
    )
  )
    await api(endpoint + '/reviews', 'POST', {
      event: 'APPROVE',
      commit_id: head,
      body: '单项目范围、作者、文件类型和版本检查通过，Platform CI 已通过。合并后由隔离发布流程重新核对权限、候选与签名。',
    })
  let merged = false
  for (let i = 0; i < 6; i++) {
    await sleep(2500)
    const p = await api(endpoint)
    if (
      p.head.sha !== head ||
      p.base.sha !== base ||
      p.state !== 'open' ||
      p.draft ||
      p.labels.some((l) => l.name === 'manual-review')
    )
      return 'changed after review'
    if (p.mergeable_state !== 'clean') continue
    merged = (await api(endpoint + '/merge', 'PUT', { sha: head, merge_method: 'squash' })).merged
    break
  }
  if (!merged) throw Error('Review complete, merge blocked. Inspect required branch checks.')
  // GITHUB_TOKEN merges do not create a normal push run.
  await api('actions/workflows/verify.yml/dispatches', 'POST', { ref: 'main', inputs: { game: id } })
  return 'merged #' + number + ' ' + head + ' and requested a main build'
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run()
  console.log(result)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, 'Game review — ' + result + '\n')
}
