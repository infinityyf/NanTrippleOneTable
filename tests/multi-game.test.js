import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { selectProjects } from '../.github/changed-projects.mjs'
import { assessGames } from '../.github/review.mjs'
import { scopes, reviewable, highRisk, repo, resolveApproval } from '../.github/publish-policy.mjs'
import { reviewProof, proofOf } from '../.github/trusted-review.mjs'
import { candidates, mainBuild, runItems } from '../.github/run-evidence.mjs'

const ids = ['alpha', 'alpha-beta']
const digests = ['a'.repeat(64), 'b'.repeat(64)]
const artifacts = ids.map((id, i) => ({ name: 'game-proof-' + id + '-' + digests[i] + '-000' }))

// Build real, unreferenced Git trees without using the checkout or another game's files.
function trees(t) {
  const previous = process.env.GIT_OBJECT_DIRECTORY
  const dir = mkdtempSync(join(tmpdir(), 'pr-trees-'))
  process.env.GIT_OBJECT_DIRECTORY = dir
  t.after(() => {
    if (previous === undefined) delete process.env.GIT_OBJECT_DIRECTORY
    else process.env.GIT_OBJECT_DIRECTORY = previous
    rmSync(dir, { recursive: true, force: true })
  })
  const git = (args, input) => execFileSync('git', args, { input, encoding: 'utf8' }).trim()
  const blob = (data) => git(['hash-object', '-w', '--stdin'], JSON.stringify(data))
  const tree = (files) =>
    git(
      ['mktree'],
      Object.entries(files)
        .map(
          ([name, value]) =>
            (typeof value === 'string' ? '040000 tree ' + value : '100644 blob ' + blob(value)) +
            '\t' +
            name +
            '\n',
        )
        .join(''),
    )
  const cover = tree({ boot: tree({ 'cover.webp': {} }) })
  const build = (version, { mixed, risky, web, missing, unchanged } = {}) => {
    function game(id, v, extra = {}) {
      return tree({
        'game.json': { id, version: v },
        'package.json': { version: v, ...extra },
        'package-lock.json': { version: v, packages: { '': { version: v } } },
        'round.js': { v },
        ...((!missing || id === ids[0]) && { resources: cover }),
      })
    }
    const projects = tree({
      alpha: game('alpha', version),
      'alpha-beta': game(
        'alpha-beta',
        unchanged ? '1.0.0' : version,
        risky ? { dependencies: { x: '2' } } : {},
      ),
      ...(web && { third: tree({ 'game.json': { id: 'third', version } }) }),
    })
    return tree({ projects, ...(mixed && { 'AGENTS.md': {} }) })
  }
  return { base: build('1.0.0'), build: (opts) => build('1.0.1', opts) }
}

test('按真实差异选择游戏，平台混合走平台审批，手动与自动矩阵逐项校验', (t) => {
  const { base, build } = trees(t)
  const head = build()
  const s = scopes(base, head)
  assert.deepEqual(selectProjects(base, head, {}), { platform: false, games: ids, strict: ids, web: [] })
  assert.equal(s.fileCount, 8)
  assert(reviewable(s, { changed_files: 8 }))
  assert(!reviewable(s, { changed_files: 4 }))
  assert.deepEqual(
    s.games.map((g) => [g.id, g.changes.length, g.before.version]),
    ids.map((id) => [id, 4, '1.0.0']),
  )
  assert.deepEqual(scopes(base, build({ risky: true })).games.map(highRisk), [false, true])
  const mixed = build({ mixed: true, web: true })
  assert.deepEqual(selectProjects(base, mixed, {}), {
    platform: true,
    games: [...ids, 'third'],
    strict: ids,
    web: ['third'],
  })
  assert(!reviewable(scopes(base, mixed), { changed_files: 10 }))
  assert(reviewable(scopes(base, mixed), { changed_files: 10 }, true))
  assert(!reviewable(scopes(base, mixed), { changed_files: 9 }, true))
  const dispatchPlatform = (REQUEST_GAME) =>
    selectProjects(head, head, {
      GITHUB_EVENT_NAME: 'workflow_dispatch',
      GITHUB_REF: 'refs/heads/main',
      REQUEST_PLATFORM: 'true',
      REQUEST_GAME,
    })
  assert.deepEqual(dispatchPlatform(''), { platform: true, games: [], strict: [], web: [] })
  assert.deepEqual(dispatchPlatform('alpha').games, ['alpha'])
  assert.throws(() => dispatchPlatform('alpha,'))
  assert.throws(() => selectProjects(base, build({ missing: true }), {}), /alpha-beta/)
  assert.deepEqual(selectProjects(base, build({ unchanged: true }), {}).games, ['alpha'])
  const dispatch = (REQUEST_GAME, GITHUB_REF = 'refs/heads/main') =>
    selectProjects(head, head, { GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF, REQUEST_GAME })
  assert.deepEqual(dispatch(ids.join(',')).games, ids)
  assert.deepEqual(dispatch('alpha').games, ['alpha'])
  for (const value of ['alpha,../other', 'alpha,alpha', 'alpha,', '']) assert.throws(() => dispatch(value))
  assert.throws(() => dispatch('alpha', 'refs/heads/other'))
})

test('共同批准绑定整份 PR，每款游戏的构建、授权和摘要分别验证', async (t) => {
  const { base, build } = trees(t)
  const head = build()
  const user = { id: 23354228, login: 'author', type: 'User' }
  const repository = { full_name: repo, owner: user }
  const pr = {
    user,
    labels: [],
    number: 22,
    changed_files: 8,
    head: { sha: head, ref: 'work', repo: repository },
    base: { ref: 'main', repo: repository },
  }
  const run = {
    id: 47,
    actor: user,
    event: 'pull_request',
    conclusion: 'success',
    head_sha: head,
    head_branch: 'work',
    path: '.github/workflows/verify.yml',
    repository,
    head_repository: repository,
    pull_requests: [{ number: 22 }],
  }
  const jobs = ['gate', ...ids.map((id) => 'game (' + id + ')')].map((name) => ({
    name,
    conclusion: 'success',
  }))
  const api = async (path) => {
    if (path === 'actions/runs/47') return run
    if (path.endsWith('/permission')) return { user, permission: 'admin' }
    if (path.includes('/jobs?')) return { jobs, total_count: jobs.length }
    if (path.includes('/artifacts?')) return { artifacts, total_count: artifacts.length }
    assert.fail(path)
  }
  const { games } = scopes(base, head)
  const assess = () => assessGames(pr, games, run.id, api, async () => ({ ok: true, json: async () => ({}) }))
  const { body } = await assess()
  assert(body)
  const verify = (s, digest, message = body) =>
    resolveApproval({
      pr,
      s,
      permissions: new Map(),
      auto: false,
      api,
      reviews: [
        {
          state: 'APPROVED',
          commit_id: head,
          body: message,
          user: { id: 41898282, type: 'Bot', login: 'github-actions[bot]' },
        },
      ],
      candidate: { digest, prior: {}, contract: {} },
    })
  for (const [i, s] of games.entries()) {
    assert.equal(reviewProof(body, s).digest, digests[i])
    assert.equal((await verify(s, digests[i])).proofRun, 47)
    assert.equal(await verify(s, digests[1 - i]), null)
    assert.equal(await verify(s, digests[i], 'trusted-game-v1 47 ' + digests[i]), null)
    assert.equal((await verify({ ...s, platform: true }, digests[i])).proofRun, 47)
    assert.equal(reviewProof(body + '\n' + body, s), null)
  }
  assert.equal(await verify(games[0], digests[1], body.replace(digests[0], digests[1])), null)
  jobs[2].conclusion = 'failure'
  assert.equal((await assess()).body, undefined)
  assert.equal(proofOf(artifacts.slice(0, 1), 'alpha', {}, user.id, ids), null)
  assert.equal(proofOf([...artifacts, artifacts[1]], 'alpha', {}, user.id, ids), null)
  const elevated = [artifacts[0], { name: artifacts[1].name.replace(/000$/, '001') }]
  assert.equal(proofOf(elevated, 'alpha-beta', {}, 99, ids), null)
  assert.equal(proofOf(elevated, 'alpha-beta', {}, user.id, ids).flags, '001')
  jobs[2].conclusion = 'success'
  const mixed = build({ mixed: true, risky: true, web: true })
  pr.head.sha = run.head_sha = mixed
  pr.changed_files = 10
  const result = await assessGames(
    pr,
    scopes(base, mixed).games,
    run.id,
    api,
    async () => ({ ok: true, json: async () => ({}) }),
    true,
  )
  assert(result.body?.includes('trusted-game-v2 alpha-beta 47 ' + digests[1]))
  assert(!result.body.includes('third'))
  assert.equal(proofOf(elevated, 'alpha', {}, user.id, ids).digest, digests[0])
})

test('签发计划按 ID 精确配对，排除网站和静态产物，拒绝重复、串版和不完整的分页', async () => {
  const commit = 'f'.repeat(40)
  const games = ids.map((id, i) => ({ name: 'candidate-' + id + '-' + commit + '-' + digests[i] }))
  const others = Array.from({ length: 99 }, (_, i) => ({ name: 'web-' + i }))
  const repository = { full_name: repo }
  const api = async (path) => {
    if (path === 'actions/runs/10')
      return {
        head_branch: 'main',
        head_sha: commit,
        repository,
        head_repository: repository,
        event: 'push',
        conclusion: 'success',
        path: '.github/workflows/verify.yml',
      }
    return { total_count: 101, artifacts: path.endsWith('&page=2') ? [games[1]] : [...others, games[0]] }
  }
  const { targets } = await mainBuild(api, repo, '10')
  assert.deepEqual([...targets.keys()], ids)
  assert.equal(targets.get('alpha-beta').digest, digests[1])
  assert.equal(candidates([{ name: 'platform-' + commit }], commit).size, 0)
  assert.throws(() => candidates([...games, games[0]], commit))
  assert.throws(() => candidates(games, 'e'.repeat(40)))
  assert.throws(() => candidates([{ name: 'candidate-invalid' }], commit))
  await assert.rejects(runItems(async () => ({ artifacts: games, total_count: 3 }), 10, 'artifacts'))
  await assert.rejects(mainBuild(api, 'other/repo', '10'))
})
