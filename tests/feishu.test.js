import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { previous, signedCard, send, pullNotices, runNotice, monitor } from '../.github/feishu.mjs'

const now = 1700000000000
const sha = 'a'.repeat(40)
const official = { id: 199175422, type: 'Bot', login: 'chatgpt-codex-connector[bot]' }
const p = {
  number: 82,
  head: { sha, ref: 'update', repo: { id: 3 } },
  user: { id: 11, login: 'writer', type: 'User' },
  labels: [],
  base: { ref: 'main' },
  state: 'open',
  updated_at: new Date(now).toISOString(),
}
const run = {
  id: 100,
  head_branch: 'update',
  head_sha: sha,
  head_repository: { id: 3 },
  path: '.github/workflows/verify.yml',
  pull_requests: [{ number: 82 }],
  conclusion: 'success',
}
const note = {
  id: 42,
  original_commit_id: sha,
  user: official,
  path: 'demo.js',
  body: '![P2 Badge] do not forward\n<!-- codex-code-review-finding:v1 -->',
}
const status = { context: 'nan-review', state: 'failure', description: 'Codex review: findings' }
const build = {
  ...run,
  head_branch: 'main',
  head_repository: { id: 1495223160 },
  event: 'workflow_dispatch',
  updated_at: new Date(now).toISOString(),
}
const config = { start: now - 1000, sent: {}, versions: {}, initialized: false }

function fixture({
  runs = [run],
  statuses = [status],
  notes = [note],
  pulls = [p],
  live = p,
  workflowRuns = [],
  reviews = [],
  permission = { user: { id: 15 }, permission: 'read' },
  summary = [],
} = {}) {
  return async (path) => {
    if (path.startsWith('pulls?')) return pulls
    if (path === 'pulls/82') return live
    if (path.startsWith('actions/runs?')) return { workflow_runs: workflowRuns }
    if (path.startsWith('actions/workflows/verify.yml/runs?')) return { workflow_runs: runs }
    if (path === 'commits/' + sha + '/status') return { statuses }
    if (path.startsWith('pulls/82/comments?')) return notes
    if (path.startsWith('pulls/82/reviews?')) return reviews
    if (path === 'collaborators/reviewer/permission') return permission
    if (path.startsWith('issues/82/comments?')) return summary
    throw Error('Unexpected call ' + path)
  }
}
test('只向飞书固定域名发送带时间签名的纯文本卡片，拒绝 HTTP 和业务错误', async () => {
  const item = { title: '消息', body: '<at id=all></at>', color: 'red', url: 'https://github.com/' }
  const card = signedCard(item, 'demo-sign-key', now)
  assert.equal(card.sign, '7a1aLAftpnCQyMyMUWwan+oOJF1z+2duoPPVIVzi+mk=')
  assert.equal(card.card.elements[0].text.tag, 'plain_text')
  const hook = 'https://open.feishu.cn/open-apis/bot/v2/hook/' + 'a'.repeat(36)
  const call = (url, ok, code) =>
    send(item, url, 'demo', async (u, o) => {
      assert.equal(u, hook)
      assert.equal(o.redirect, 'error')
      assert.equal(o.method, 'POST')
      assert.ok(!JSON.stringify(o).includes('demo'))
      return { ok, json: async () => ({ code }) }
    })
  await call(hook, true, 0)
  await assert.rejects(call(hook, true, 19021))
  await assert.rejects(call(hook, false, 0))
  await assert.rejects(call(hook.replace('cn/', 'cn.invalid/'), true, 0), /configuration/)
})
test('同一次提交可同时等待 CI 批准和收到 P2，消息只含可信状态与固定链接', async () => {
  const payload = {
    code_review: {
      commit_sha: sha,
      status: 'completed',
      has_any_findings: true,
      has_unresolved_findings: true,
    },
    security_review: { status: null, commit_sha: null },
  }
  const summary = [
    {
      user: official,
      body:
        '<!-- codex-pull-request-review-summary -->\n<!-- codex-review-state:v1 ' +
        JSON.stringify(payload) +
        ' -->',
    },
  ]
  const opts = { statuses: [], summary, runs: [{ ...run, conclusion: 'action_required' }] }
  const list = await pullNotices(p, fixture(opts), now)
  assert.equal(list.length, 2)
  assert.match(list[0].title, /等待批准/)
  assert.match(list[1].title, /P2/)
  assert.match(list[1].url, /pull\/82#discussion_r42$/)
  assert.ok(!list[1].body.includes('do not forward'))
  const fake = await pullNotices(
    p,
    fixture({
      notes: [
        { ...note, user: { id: 42 } },
        { ...note, original_commit_id: 'f'.repeat(40) },
      ],
    }),
    now,
  )
  assert.doesNotMatch(fake[0].title, /P2/)
  assert.doesNotMatch(fake[0].url, /discussion/)
})
test('CI 仅认相同提交和分支，区分人工审核、通过及合并', async () => {
  const failed = { ...run, conclusion: 'failure' }
  const collect = (opts) => pullNotices(p, fixture({ statuses: [], ...opts }), now)
  assert.equal(
    (await collect({ runs: [failed] }))[0].url,
    'https://github.com/infinityyf/NanTrippleOneTable/actions/runs/100',
  )
  for (const wrong of [
    { head_sha: 'b'.repeat(40) },
    { head_branch: 'elsewhere' },
    { head_repository: { id: 4 } },
    { pull_requests: [{ number: 12 }] },
  ])
    assert.deepEqual(await collect({ runs: [{ ...failed, ...wrong }] }), [])
  const statuses = [
    { context: 'nan-review', state: 'success', updated_at: new Date(now - 130000).toISOString() },
  ]
  assert.match((await collect({ statuses }))[0].title, /独立批准/)
  assert.match(
    (
      await collect({
        statuses: [{ ...status, description: 'Owner approval required, review blocked or paused' }],
      })
    )[0].title,
    /人工审核/,
  )
  assert.match(
    (await pullNotices({ ...p, state: 'closed', merged_at: 'today' }, fixture(), now))[0].title,
    /已合并/,
  )
  assert.deepEqual(await pullNotices({ ...p, state: 'closed' }, fixture(), now), [])
})
test('仅有效独立批准消除提醒，忽略自批、只读、权限身份不符和已撤销意见', async () => {
  const statuses = [
    { context: 'nan-review', state: 'success', updated_at: new Date(now - 130000).toISOString() },
  ]
  const review = { state: 'APPROVED', commit_id: sha, user: { id: 15, login: 'reviewer', type: 'User' } }
  const check = (reviews, role = 'read', id = 15) =>
    pullNotices(p, fixture({ statuses, reviews, permission: { user: { id }, permission: role } }), now)
  assert.match((await check([review]))[0].title, /独立批准/)
  assert.match((await check([review], 'admin', 16))[0].title, /独立批准/)
  assert.match((await check([{ ...review, user: p.user }]))[0].title, /独立批准/)
  assert.match((await check([review, { ...review, state: 'DISMISSED' }], 'write'))[0].title, /独立批准/)
  for (const role of ['write', 'maintain', 'admin']) assert.deepEqual(await check([review], role), [])
  const bot = { id: 41898282, type: 'Bot', login: 'github-actions[bot]' }
  assert.deepEqual(await check([{ ...review, user: bot }]), [])
  assert.match((await check([{ ...review, user: { ...bot, id: 16 } }]))[0].title, /独立批准/)
})
test('预检、跳过的部署、重跑和签发成功均不冒充上线，只有实际部署任务成功才确认', async () => {
  const deploy = {
    ...build,
    path: '.github/workflows/deploy-platform.yml',
    actor: { id: 23354228 },
    run_attempt: 1,
    display_title: 'platform 42 idle',
  }
  const jobs = (conclusion) => async (path) => {
    assert.equal(path, 'actions/runs/100/attempts/1/jobs')
    return { jobs: [{ name: 'deploy', status: 'completed', conclusion }] }
  }
  const publish = { ...build, path: '.github/workflows/publish.yml' }
  assert.equal(await runNotice({ ...deploy, display_title: 'platform 42 preview' }), undefined)
  assert.equal(await runNotice({ ...deploy, actor: { id: 1 } }), undefined)
  assert.equal(await runNotice({ ...deploy, run_attempt: 2 }), undefined)
  assert.equal(await runNotice(deploy, jobs('skipped')), undefined)
  assert.equal(await runNotice(publish), undefined)
  assert.match((await runNotice(deploy, jobs('success'))).title, /已确认/)
  assert.match((await runNotice({ ...deploy, conclusion: 'failure' })).title, /平台部署失败/)
  assert.match((await runNotice({ ...publish, conclusion: 'failure' })).title, /签发流程失败/)
  assert.match((await runNotice({ ...build, conclusion: 'failure' })).title, /主线 CI 失败/)
  assert.equal(await runNotice({ ...build, head_branch: 'other', conclusion: 'failure' }), undefined)
})
test('同名回执必须属于本仓库主线的通知工作流，跳过 PR 和无关构建', async () => {
  const row = {
    name: 'nan-feishu-v1',
    created_at: new Date(now).toISOString(),
    workflow_run: { head_branch: 'main', head_repository_id: 1495223160, id: 3 },
  }
  const result = await previous(async (path) => {
    if (path.startsWith('actions/artifacts?'))
      return {
        artifacts: [
          { ...row, workflow_run: { ...row.workflow_run, head_repository_id: 2 } },
          { ...row, workflow_run: { ...row.workflow_run, id: 4 } },
          row,
        ],
      }
    if (path === 'actions/runs/4')
      return { ...build, path: '.github/workflows/feishu.yml', event: 'pull_request' }
    if (path === 'actions/runs/3')
      return { ...build, path: '.github/workflows/feishu.yml', event: 'schedule' }
    assert.fail(path)
  })
  assert.equal(result, 3)
})
test('按创建时间跨页恢复最新可信回执，忽略列表和制品编号顺序', async () => {
  const receipt = (id, runId, seconds) => ({
    id,
    name: 'nan-feishu-v1',
    created_at: new Date(now + seconds * 1000).toISOString(),
    workflow_run: { head_branch: 'main', head_repository_id: 1495223160, id: runId },
  })
  const checks = []
  const result = await previous(async (path) => {
    if (path === 'actions/artifacts?name=nan-feishu-v1&per_page=100&page=1')
      return { artifacts: Array.from({ length: 100 }, (_, i) => receipt(1000 - i, 200 + i, i)) }
    if (path === 'actions/artifacts?name=nan-feishu-v1&per_page=100&page=2')
      return {
        artifacts: [
          receipt(500, 171, 103),
          { ...receipt(400, 172, 105), expired: true },
          receipt(300, 173, 104),
          receipt(200, 170, 102),
        ],
      }
    checks.push(path)
    return {
      ...build,
      path: path === 'actions/runs/173' ? '.github/workflows/verify.yml' : '.github/workflows/feishu.yml',
      event: 'workflow_run',
    }
  })
  assert.equal(result, 171)
  assert.deepEqual(checks, ['actions/runs/173', 'actions/runs/171'])
})
test('旧回执一直排在第一时，同一版本和同一审查阻塞各只发一次', async () => {
  const receipts = new Map()
  const messages = []
  const request = async (path) => {
    if (path.startsWith('actions/artifacts?'))
      return {
        artifacts: [...receipts.keys()].map((id) => ({
          name: 'nan-feishu-v1',
          created_at: new Date(now + id * 1000).toISOString(),
          workflow_run: { head_branch: 'main', head_repository_id: 1495223160, id },
        })),
      }
    return { ...build, path: '.github/workflows/feishu.yml', event: 'schedule' }
  }
  for (const id of [1, 2, 3, 4]) {
    const version = id === 1 ? '1.7.0' : '1.8.0'
    await monitor({
      state: receipts.get(await previous(request)) ?? config,
      request: fixture({ pulls: id < 3 ? [] : [p] }),
      now: now + id * 1000,
      save: (state) => receipts.set(id, state),
      deliver: async (item) => messages.push(item.title),
      status: async () => ({
        games: [{ id: 'demo', mode: 'online', revision: 2, game: { id: 'demo', version } }],
      }),
    })
  }
  assert.deepEqual(messages, ['游戏在线版本更新', 'PR #82 P2 阻止自动合并'])
})
test('重叠扫描去重、过滤过期提交、发送失败重试、实际在线版本变化才报', async () => {
  let state = config
  const messages = []
  const scan = (version, mode = 'online', custom = {}) =>
    monitor({
      request: fixture(),
      now,
      state,
      save: (value) => (state = value),
      deliver: async (item) => messages.push(item),
      status: async () => ({ games: [{ id: 'demo', mode, revision: 1, game: { id: 'demo', version } }] }),
      ...custom,
    })
  await scan('1.0.0', 'online', { request: fixture({ live: { ...p, head: { sha: 'b'.repeat(40) } } }) })
  assert.equal(messages.length, 0)
  await scan('1.0.0')
  await scan('1.0.0')
  assert.equal(messages.length, 1)
  assert.ok(!JSON.stringify(state).includes('do not forward'))
  await scan('1.0.1', 'maintenance')
  assert.equal(messages.length, 1)
  await assert.rejects(
    scan('1.0.1', 'online', {
      deliver: async () => {
        throw Error('network')
      },
    }),
  )
  await scan('1.0.1')
  await scan('1.0.1')
  assert.equal(messages.length, 2)
  assert.match(messages[1].body, /demo · 1.0.1/)
})
test('通知使用独立环境，只有读取权限，不检出 PR 或运行游戏，不接触签发凭据', () => {
  const yml = readFileSync(new URL('../.github/workflows/feishu.yml', import.meta.url), 'utf8')
  assert.match(yml, /environment:\s+name: nan-feishu-notify\s+deployment: false/)
  assert.match(yml, /github.ref == 'refs\/heads\/main'/)
  assert.match(yml, /ref: \x24\{\{ github.sha \}\}/)
  assert.doesNotMatch(yml, /pull_request_target|: write|NAN_.*SEED|npm ci|projects\//)
  for (const line of yml.split(/\r?\n/).filter((l) => l.includes('- uses:')))
    assert.match(line, /@[0-9a-f]{40}$/)
})

test('等待回执时不重复提醒，超过 12 分钟提示只重跑审核，不转发评论', async () => {
  const pending = (minutes) => [
    { context: 'nan-review', state: 'pending', updated_at: new Date(now - minutes * 60000).toISOString() },
  ]
  assert.deepEqual(await pullNotices(p, fixture({ statuses: pending(11) }), now), [])
  const notices = await pullNotices(p, fixture({ statuses: pending(13) }), now)
  assert.equal(notices.length, 1)
  assert.match(notices[0].body, /Game PR review/)
  assert.deepEqual(await pullNotices(p, fixture({ runs: [], statuses: pending(15) }), now), [])
})
