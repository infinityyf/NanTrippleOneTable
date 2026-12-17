// Runs only from main. Never check out a pull request or execute candidate files.
import { appendFileSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { api, repo, reviewBlocked, str } from './publish-policy.mjs'
import { authorForSync, syncApp } from './trusted-review.mjs'

const sha = (s) => /^[a-f0-9]{40}$/.test(s)
const eligible = (p) =>
  p?.state === 'open' &&
  !p.draft &&
  p.base.ref === 'main' &&
  p.base.repo.full_name === repo &&
  p.head.repo?.full_name === repo &&
  p.user?.type === 'User' &&
  !p.labels.some((l) => l.name === 'manual-review') &&
  !['main', 'nan-delivery', 'nan-automatic', 'imgbot'].includes(p.head.ref) &&
  sha(p.head.sha) &&
  Number.isSafeInteger(p.number)

export async function targets(request = api, base, number) {
  if (number) {
    if (!/^[1-9][0-9]{0,9}$/.test(number)) throw Error('Invalid PR number')
    const p = await request('pulls/' + number)
    return p.number === Number(number) && (await needsSync(p)) ? [p.number] : []
  }
  async function needsSync(p) {
    if (!eligible(p)) return false
    if (!base) return true
    // Avoid allocating a runner with write access for an up-to-date branch.
    try {
      const comparison = await request('compare/' + base + '...' + p.head.sha + '?per_page=1')
      return comparison.behind_by > 0 && comparison.ahead_by > 0
    } catch {
      // A deleted head must not suppress unrelated branches. The sync runner checks again.
      console.log('Deferring comparison for #' + p.number)
      return true
    }
  }
  const ids = []
  for (let page = 1; ; page++) {
    const pulls = await request('pulls?state=open&base=main&per_page=100&page=' + page)
    for (let i = 0; i < pulls.length; i += 4) {
      const group = pulls.slice(i, i + 4)
      const behind = await Promise.all(group.map(needsSync))
      ids.push(...group.filter((_, index) => behind[index]).map((p) => p.number))
    }
    if (pulls.length < 100) break
  }
  return [...new Set(ids)]
}

const pair = (c, a, b) =>
  c?.parents?.length === 2 && c.parents[0].sha === a && c.parents[1].sha === b && sha(c.tree?.sha)

// GitHub may still cache a merge preview whose first parent predates main.
// Recreate the three-way merge in the object store only, never in the worktree.
export function mergeTree(base, head, ancestor, number) {
  if (!sha(ancestor)) throw Error('Missing merge base')
  str(
    'fetch',
    '--no-tags',
    '--depth=1',
    '--filter=blob:none',
    'origin',
    ancestor,
    'refs/pull/' + number + '/head',
  )
  const result = str('merge-tree', '--write-tree', '--merge-base=' + ancestor, head, base)
  if (!sha(result)) throw Error('No clean merge tree')
  return result
}

// Use the read-only workflow token for every lookup. Only the atomic update
// of the selected pull request may use the App installation token.
export function syncClient(number, env, request = api) {
  const { SYNC_TOKEN: token, SYNC_APP: slug, SYNC_INSTALLATION: installation } = env
  if (
    !Number.isSafeInteger(number) ||
    number < 1 ||
    slug !== syncApp ||
    installation !== '193938195' ||
    !token?.trim() ||
    token === env.GH_TOKEN
  )
    throw Error('Invalid nan-pr-sync installation or token')
  return (path, method = 'GET', body) => {
    if (method === 'GET') return request(path)
    if (method !== 'PUT' || path !== 'pulls/' + number + '/update-branch' || !sha(body?.expected_head_sha))
      throw Error('Unexpected sync operation')
    return request(path, method, { expected_head_sha: body.expected_head_sha }, token)
  }
}

export async function synchronize(number, base, request = api, sleep = pause, recompute = mergeTree) {
  if (!Number.isSafeInteger(number) || number < 1 || !sha(base)) throw Error('Invalid target')
  const path = 'pulls/' + number
  const live = async () => {
    for (let i = 0; i < 5; i++) {
      const p = await request(path)
      if (!eligible(p) || p.number !== number || p.mergeable === false) return
      if (p.mergeable === true) return p
      await sleep(2000)
    }
  }
  const p = await live()
  if (!p) return 'closed, paused, ineligible or conflicting'
  const head = p.head.sha
  const comparison = await request('compare/' + base + '...' + head + '?per_page=1')
  if (!Number.isSafeInteger(comparison.behind_by) || comparison.behind_by < 1) return 'not behind'
  if (!Number.isSafeInteger(comparison.ahead_by) || comparison.ahead_by < 1 || !sha(p.merge_commit_sha))
    return 'no changes or merge pending'
  const perm = await request('collaborators/' + encodeURIComponent(p.user.login) + '/permission')
  if (perm.user?.id !== p.user.id || !['admin', 'maintain', 'write'].includes(perm.permission))
    return 'author lacks write permission'
  const test = await request('git/commits/' + p.merge_commit_sha)
  if (!pair(test, p.base.sha, head) && !pair(test, base, head)) return 'merge preview changed'
  const expected = pair(test, base, head)
    ? test.tree.sha
    : recompute(base, head, comparison.merge_base_commit?.sha, number)
  const reviews = await request(path + '/reviews?per_page=100')
  if (reviewBlocked(reviews, head)) return 'review blocked'

  // A sync cannot turn a push by somebody else into one by a trusted author.
  // Preserve that provenance only for a previously authenticated PR build.
  const runs = await request('actions/workflows/verify.yml/runs?event=pull_request&head_sha=' + head)
  let proven = false
  for (const run of runs.workflow_runs) {
    if (
      run.conclusion === 'success' &&
      (await authorForSync(p, run, repo, request, comparison.merge_base_commit?.sha))
    ) {
      proven = true
      break
    }
  }
  if (!proven && runs.workflow_runs.some((r) => r.status !== 'completed')) return 'build still running'
  const now = await live()
  if (
    !now ||
    now.head.sha !== head ||
    now.head.ref !== p.head.ref ||
    now.user.id !== p.user.id ||
    now.merge_commit_sha !== p.merge_commit_sha ||
    (await request('git/ref/heads/main')).object.sha !== base
  )
    return 'changed'
  // GitHub checks the head atomically. No ref rewrite or local conflict resolution.
  await request(path + '/update-branch', 'PUT', { expected_head_sha: head })
  for (let i = 0; i < 12; i++) {
    await sleep(2000)
    const updated = await request(path)
    if (!eligible(updated) || updated.head.ref !== p.head.ref) return 'changed after sync'
    if (updated.head.sha === head) continue
    const commit = await request('git/commits/' + updated.head.sha)
    if (!pair(commit, head, base) || commit.tree.sha !== expected)
      return 'different merge result, no provenance'
    if (!proven) return 'unverified-' + number + '-' + updated.head.sha
    return 'sync-' + number + '-' + updated.head.sha
  }
  return 'update pending, no provenance'
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env
  if (env.GITHUB_REPOSITORY !== repo || env.GITHUB_REF !== 'refs/heads/main') throw Error('Only main')
  if (process.argv[2] === 'list') {
    const ids = await targets(api, env.GITHUB_SHA, env.FINISHED_PR)
    appendFileSync(env.GITHUB_OUTPUT, 'pulls=' + JSON.stringify(ids) + '\n')
  } else {
    const number = Number(env.PR_NUMBER)
    const client = syncClient(number, env)
    delete env.SYNC_TOKEN
    const result = await synchronize(number, env.GITHUB_SHA, client)
    console.log('#' + env.PR_NUMBER, result)
    if (result.startsWith('sync-')) appendFileSync(env.GITHUB_OUTPUT, 'proof=' + result + '\n')
  }
}
