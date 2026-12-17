// Trusted policy. Read Git objects only. Never run the game's scripts or imports.
import { execFileSync } from 'node:child_process'
import { isDeepStrictEqual as same } from 'node:util'
import { isImgBot } from './imgbot.mjs'
import { classify } from './classify.mjs'
import { trustedBuild, standardRelease, reviewProof } from './trusted-review.mjs'
import { actionsBot, capabilities, requiresOwner } from '../tools/delivery/trust.js'
export const repo = 'infinityyf/NanTrippleOneTable'
export const git = (...args) => execFileSync('git', args, { maxBuffer: 20 * 1024 * 1024 })
export const str = (...args) =>
  git(...args)
    .toString()
    .trim()
export const api = async (path, method = 'GET', body, token = process.env.GH_TOKEN) => {
  const r = await fetch('https://api.github.com/repos/' + repo + '/' + path, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(25000),
  })
  if (!r.ok) throw Error(method + ' ' + path + ' ' + r.status)
  return r.status === 204 ? null : r.json()
}
// PRs are three-dot comparisons. A direct base..head diff also counts main-only
// additions (for example an unrelated image batch) as changes by the PR author.
// The protected runners are shallow. Ask GitHub for the immutable pair's merge
// base and fetch only that Git object when necessary. Never check out PR code.
export async function pullScope(base, head, request = api, read = str) {
  const valid = (sha) => /^[a-f0-9]{40}$/.test(sha)
  if (!valid(base) || !valid(head)) throw Error('Invalid PR revisions')
  const comparison = await request('compare/' + base + '...' + head + '?per_page=1')
  const ancestor = comparison.merge_base_commit?.sha
  if (!valid(ancestor) || comparison.base_commit?.sha !== base ||
      !Number.isSafeInteger(comparison.behind_by) || comparison.behind_by < 0 ||
      (comparison.behind_by === 0) !== (ancestor === base)) throw Error('Invalid merge base')
  if (ancestor !== base) {
    read('fetch', '--no-tags', '--depth=1', 'https://github.com/' + repo + '.git', ancestor)
    if (read('rev-parse', 'FETCH_HEAD') !== ancestor) throw Error('Merge base changed')
  }
  return { change: scopes(ancestor, head), behind: ancestor !== base }
}

export function scopes(base, head) {
  const rows = git('diff', '--no-ext-diff', '--no-renames', '--raw', '-z', base, head).toString().split('\0')
  const byId = new Map()
  let platform = false
  for (let i = 0; i < rows.length - 1; i += 2) {
    const [, previousMode, mode] = /^:(\d+) (\d+) /.exec(rows[i])
    const full = rows[i + 1]
    if (!full.startsWith('projects/')) {
      platform = true
      continue
    }
    const m = /^projects\/([a-z][a-z0-9-]{1,39})\/(.+)$/s.exec(full)
    if (!m || !['000000', '100644', '100755'].includes(mode)) throw Error('Invalid game path or mode')
    const id = m[1]
    if (!byId.has(id)) byId.set(id, [])
    byId.get(id).push({
      path: m[2],
      previousMode,
      mode,
      read: (old) => git('cat-file', 'blob', (old ? base : head) + ':' + full),
    })
  }
  const fileCount = (rows.length - 1) / 2
  const ids = [...byId.keys()].sort()
  const signedIds = ids.filter((id) => str('ls-tree', head, '--', 'projects/' + id + '/package.json'))
  const games = ids.map((id) => {
    const root = 'projects/' + id + '/'
    const read = (sha, path) => JSON.parse(str('show', sha + ':' + root + path))
    const before = str('ls-tree', base, '--', root + 'game.json') ? read(base, 'game.json') : null
    return { id, changes: byId.get(id), before, read, base, head, fileCount, platform, ids, signedIds }
  })
  return { games, platform, fileCount }
}

// The approval and merge apply to the whole PR. Never approve a subset.
export function reviewable(change, pr, trusted = false) {
  return (
    (trusted || (!change.platform && change.games.length > 0)) &&
    change.fileCount > 0 &&
    change.fileCount === pr.changed_files
  )
}
export async function requestBuild(games, platform = false) {
  const game = games.map((s) => s.id).join(',')
  await api('actions/workflows/verify.yml/dispatches', 'POST', { ref: 'main', inputs: { game, platform } })
}
const withoutVersion = (x) => {
  const item = structuredClone(x)
  delete item.version
  if (item.packages?.['']) delete item.packages[''].version
  return item
}
export function risk({ changes, read, base, head, before }, template) {
  if (
    changes.some(
      ({ path, mode }) =>
        mode === '100755' ||
        /(^|\/)(?:\.npmrc|\.github|\.gitmodules|\.gitattributes|permissions?|capabilities|\.env)(\.|$|\/)/i.test(
          path,
        ),
    )
  )
    return true
  if (!before) {
    // A new project using the audited starter dependency graph is routine.
    for (const file of ['package.json', 'package-lock.json']) {
      const item = withoutVersion(read(head, file)),
        starter = withoutVersion(template(file))
      for (const p of [item, starter]) {
        delete p.name
        if (p.packages?.['']) delete p.packages[''].name
      }
      if (!same(item, starter)) return true
    }
  } else {
    for (const file of ['package.json', 'package-lock.json']) {
      if (
        changes.some((c) => c.path === file) &&
        !same(withoutVersion(read(head, file)), withoutVersion(read(base, file)))
      )
        return true
    }
    const game = read(head, 'game.json')
    for (const key of ['id', 'driver', 'sdk', 'entry', 'permissions', 'capabilities'])
      if (!same(before[key], game[key])) return true
  }
  return false
}
export function highRisk(s) {
  // Only the exact starter attributes are safe on first registration.
  const changes = s.before
    ? s.changes
    : s.changes.filter(
        (c) =>
          !(
            c.path === '.gitattributes' &&
            c.mode === '100644' &&
            c
              .read()
              .equals(
                git(
                  'cat-file',
                  'blob',
                  s.base + ':.agents/skills/nan-tabletop-integration/assets/starter/.gitattributes',
                ),
              )
          ),
      )
  return risk({ ...s, changes }, (file) =>
    JSON.parse(str('show', s.base + ':.agents/skills/nan-tabletop-integration/assets/starter/' + file)),
  )
}
// GitHub returns reviews in chronological order. Comments do not replace votes.
export function effectiveReviews(reviews) {
  const last = new Map()
  for (const r of reviews)
    if (['CHANGES_REQUESTED', 'APPROVED', 'DISMISSED'].includes(r.state)) last.set(r.user.id, r)
  return [...last.values()]
}

export function reviewBlocked(reviews, head) {
  return (
    reviews.length >= 100 ||
    effectiveReviews(reviews).some(
      (r) => r.state === 'CHANGES_REQUESTED' || (r.state === 'DISMISSED' && r.commit_id === head),
    )
  )
}

export function decide(pr, reviews, permissions, ownerOnly, allowBot = false) {
  if (
    pr.draft ||
    pr.base.ref !== 'main' ||
    pr.labels.some((l) => l.name === 'manual-review') ||
    reviews.length >= 100
  )
    return null
  const last = effectiveReviews(reviews)
  if (last.some((r) => r.state === 'CHANGES_REQUESTED')) return null
  for (const r of last) {
    const u = r.user
    if (r.state !== 'APPROVED' || r.commit_id !== pr.head.sha || u.id === pr.user.id) continue
    if (
      u.type === 'User' &&
      ['write', 'admin', 'maintain'].includes(permissions.get(u.id)) &&
      (!ownerOnly || u.id === pr.base.repo.owner.id)
    )
      return u.id
    if (allowBot && !ownerOnly && u.type === 'Bot' && u.login === 'github-actions[bot]' && u.id === 41898282)
      return u.id
  }
  return null
}
async function ballots(pr) {
  const reviews = await api('pulls/' + pr.number + '/reviews?per_page=100')
  const permissions = new Map()
  for (const r of reviews) {
    const user = r.user
    if (
      user?.type !== 'User' ||
      r.state !== 'APPROVED' ||
      r.commit_id !== pr.head.sha ||
      permissions.has(user.id)
    )
      continue
    const who = await api('collaborators/' + encodeURIComponent(user.login) + '/permission')
    if (who.user?.id === user.id) permissions.set(user.id, who.permission)
  }
  return { reviews, permissions }
}
export async function memberApproval(pr, change) {
  if (isImgBot(pr.user) || !reviewable(change, pr) || pr.base.repo.full_name !== repo) return null
  const { reviews, permissions } = await ballots(pr)
  return decide(pr, reviews, permissions, change.games.some(highRisk))
}
export async function approval(pr, s, candidate) {
  if (!s || s.fileCount !== pr.changed_files || pr.base.repo.full_name !== repo) return null
  const { reviews, permissions } = await ballots(pr)
  const authors = JSON.parse(str('show', s.base + ':.github/game-authors.json'))
  const assigned = pr.user.id === pr.base.repo.owner.id || authors[s.id]?.includes(pr.user.id)
  const auto = classify(s.changes, s.before, assigned) === 'auto'
  return resolveApproval({ pr, s, reviews, permissions, auto, candidate, api })
}

export async function resolveApproval({ pr, s, reviews, permissions, auto, candidate, api }) {
  if (isImgBot(pr.user)) return null
  const restricted = s.platform || highRisk(s)
  // An ordinary member review cannot authorize new capabilities, even for a trusted author.
  const added = candidate && requiresOwner(capabilities(candidate.contract), capabilities(candidate.prior))
  const ordinary = decide(pr, reviews, permissions, restricted || added, auto)
  if (ordinary || !candidate || !standardRelease(s)) return ordinary
  // Only the Actions approval can unlock the proof path. Ignore unrelated member approvals.
  if (decide(pr, reviews, new Map(), false, true) !== actionsBot) return null
  const review = reviews.findLast(
    (r) => r.user.id === actionsBot && r.state === 'APPROVED' && r.commit_id === pr.head.sha,
  )
  const { runId, digest } = reviewProof(review?.body, s) ?? {}
  if (!runId || digest !== candidate.digest) return null
  const run = await api('actions/runs/' + runId)
  const proof = await trustedBuild({ pr, s, run, api, repo, prior: candidate.prior })
  if (
    run.id !== Number(runId) ||
    proof?.digest !== digest ||
    proof.flags !== capabilities(candidate.contract)
  )
    return null
  return { reviewer: actionsBot, trustedAuthor: pr.user.id, proofRun: run.id }
}
