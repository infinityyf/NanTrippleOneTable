import test from 'node:test'
import { createHash } from 'node:crypto'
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
function receipt(found, head = sha, status = 'completed', security = { status: null, commit_sha: null }) {
  const payload = {
    code_review: {
      commit_sha: head,
      status,
      has_any_findings: found,
      has_unresolved_findings: found,
    },
    security_review: security,
  }
  return [
    {
      user: official,
      id: 51,
      body:
        '<!-- codex-pull-request-review-summary -->\n<!-- codex-review-state:v1 ' +
        JSON.stringify(payload) +
        ' -->',
    },
  ]
}
function finding(level, title, id = 42, head = sha) {
  const color = { P0: 'red', P1: 'orange', P2: 'yellow', P3: 'lightgrey' }[level]
  return {
    id,
    original_commit_id: head,
    pull_request_review_id: 73,
    user: official,
    path: 'demo.js',
    body:
      '**<sub><sub>![' +
      level +
      ' Badge](https://img.shields.io/badge/' +
      level +
      '-' +
      color +
      '?style=flat)</sub></sub>  ' +
      title +
      '**\n\ndo not forward\n<!-- codex-code-review-finding:v1 -->',
  }
}
const note = finding('P2', 'Rate-limit stream quota warnings across calls')
const review = {
  id: 73,
  user: official,
  commit_id: sha,
  state: 'COMMENTED',
  body: '<!-- codex-review-receipt:v1 -->',
}
const synced = {
  ...run,
  actor: { type: 'Bot', id: 41898282, login: 'github-actions[bot]' },
  conclusion: 'action_required',
  created_at: new Date(now).toISOString(),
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
  reviews = [review],
  permission = { user: { id: 15 }, permission: 'read' },
  summary = statuses.includes(status) ? receipt(true) : [],
} = {}) {
  return async (path) => {
    if (path.startsWith('pulls?')) return pulls
    if (path === 'pulls/82') return live
    if (path.startsWith('actions/runs?')) return { workflow_runs: workflowRuns }
    if (path.startsWith('actions/workflows/verify.yml/runs?')) return { workflow_runs: runs }
    if (path === 'commits/' + live.head.sha + '/status' || path === 'commits/' + sha + '/status')
      return { statuses }
    if (path === 'pulls/82/reviews/73/comments?per_page=100') return notes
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
test('同一提交的 CI 等待与全部 P2 合为一张卡片，只保留可信主题和固定链接', async () => {
  const notes = [note, finding('P2', 'Bound serialized rule frames to the receiver’s size limit', 43)]
  const opts = { statuses: [], reviews: [review], summary: receipt(true), runs: [synced], notes }
  const list = await pullNotices({ ...p, title: '平台 · 结构化日志' }, fixture(opts), now)
  assert.equal(list.length, 1)
  const [item] = list
  assert.match(item.title, /P2/)
  assert.match(item.body, /平台 · 结构化日志/)
  assert.match(item.body, /等待批准运行/)
  assert.match(item.body, /P0 × 0  P1 × 0  P2 × 2  P3 × 0/)
  assert.match(item.body, /实时流限额/)
  assert.match(item.body, /消息帧大小/)
  assert.doesNotMatch(item.body, /请有写权限/)
  const card = signedCard(item, 'secret', now).card
  const root = 'https://github.com/infinityyf/NanTrippleOneTable'
  assert.deepEqual(
    card.elements[1].actions.map((a) => a.url),
    [root + '/pull/82', root + '/pull/82#pullrequestreview-73', root + '/actions/runs/100'],
  )
  assert.doesNotMatch(JSON.stringify(item), /do not forward|demo.js|Bound serialized|Rate-limit/)
  const [changed] = await pullNotices(p, fixture({ ...opts, runs: [run], statuses: [status] }), now)
  assert.equal(changed.key, item.key)
})
test('同轮混合级别按优先级排序，摘要有界，卡片不带任意文本或链接', async () => {
  const notes = ['P3', 'P2', 'P2', 'P1', 'P0', 'P2'].map((level, i) =>
    finding(level, 'evil.example <at id=all>', i + 1),
  )
  const [item] = await pullNotices(
    { ...p, title: '通知\nhttps://evil.example/' },
    fixture({
      summary: receipt(true),
      reviews: [review],
      notes,
      runs: [{ ...run, conclusion: 'failure' }],
    }),
    now,
  )
  assert.match(item.title, /P0/)
  assert.match(item.body, /P0 × 1  P1 × 1  P2 × 3  P3 × 1\n1\. P0/)
  assert.match(item.body, /另有 1 条/)
  assert.match(item.body, /CI 失败/)
  assert.doesNotMatch(JSON.stringify(item), /evil|do not forward|<at/)
})
test('只接受当次官方审查，旧提交、回复、伪造及截断不生成数目或通过结论', async () => {
  for (const override of [
    { notes: [{ ...note, user: { ...official, login: 'fake' } }] },
    { notes: [{ ...note, original_commit_id: 'f'.repeat(40) }] },
    { notes: [{ ...note, in_reply_to_id: 2 }] },
    { notes: [{ ...note, pull_request_review_id: 2 }] },
    { notes: [{ ...note, body: note.body + '![P1 Badge]' }] },
    { notes: [] },
    { notes: Array(100).fill(note) },
    { reviews: Array(100).fill(review) },
    { reviews: [{ ...review, commit_id: 'f'.repeat(40) }] },
  ]) {
    const [item] = await pullNotices(
      p,
      fixture({ summary: receipt(true), reviews: [review], ...override }),
      now,
    )
    assert.match(item.body, /明细待核对/)
    assert.doesNotMatch(item.body, /P2|未发现问题/)
  }
  const old = receipt(true, 'b'.repeat(40))
  assert.deepEqual(await pullNotices(p, fixture({ statuses: [], summary: old }), now), [])
  const [bad] = await pullNotices(p, fixture({ statuses: [], summary: receipt(true).concat(old) }), now)
  assert.match(bad.title, /待核对/)
})
test('审查中、无发现、仅 P3、单独安全阻塞和 CI 等待都有明确状态', async () => {
  const get = (summary, opts = {}) => pullNotices(p, fixture({ statuses: [], summary, ...opts }), now)
  const wait = [{ ...run, conclusion: 'action_required' }]
  const [pending] = await get(receipt(null, sha, 'running'), { runs: wait })
  const [done] = await get(receipt(false), { runs: wait })
  assert.match(pending.body, /等待本次审查完成/)
  assert.notEqual(done.key, pending.key)
  assert.match(done.body, /未发现问题/)
  assert.match(done.body, /请有写权限/)
  const [passed] = await get(receipt(false))
  assert.match(passed.title, /Codex 审查通过/)
  const [advice] = await get(receipt(true), { reviews: [review], notes: [finding('P3', 'Minor')] })
  assert.match(advice.body, /仅 P3 建议/)
  assert.equal(advice.color, 'green')
  const [security] = await get(
    receipt(false, sha, 'completed', { commit_sha: sha, status: 'completed', has_any_findings: true }),
  )
  assert.equal(security.color, 'red')
  assert.doesNotMatch(security.body, /未发现问题|P2/)
})
test('主线机器人同步先等待结果，同一阻塞不重发，新问题、CI 失败和作者新提交仍报告', async () => {
  let state = config
  const messages = []
  const scan = async (digit, build, noteTitle, age = 0) => {
    const head = digit.repeat(40)
    const pr = { ...p, head: { ...p.head, sha: head } }
    await monitor({
      state,
      now: now + age,
      request: fixture({
        pulls: [pr],
        live: pr,
        runs: [{ ...build, head_sha: head }],
        statuses: [],
        summary: noteTitle ? receipt(true, head) : receipt(null, head, 'running'),
        reviews: [{ ...review, commit_id: head }],
        notes: [finding('P2', noteTitle, 42, head)],
      }),
      save: (value) => (state = value),
      deliver: async (item) => messages.push(item),
      status: async () => ({
        games: [{ id: 'demo', game: { id: 'demo', version: '1.0.0' }, mode: 'online' }],
      }),
    })
  }
  await scan('a', run, 'Quota')
  await scan('b', synced)
  await scan('b', synced, 'Quota')
  const app = { type: 'Bot', id: 370150436, login: 'nan-table-pr-sync[bot]' }
  await scan('1', { ...run, actor: app }, 'Quota')
  assert.equal(messages.length, 1)
  await scan('c', synced, 'Redact tokens')
  await scan('c', { ...synced, conclusion: 'failure' }, 'Redact tokens')
  await scan('d', run, 'Redact tokens')
  assert.equal(messages.length, 4)
  await scan('e', synced, 'Quota')
  assert.equal(messages.length, 5)
  await scan('f', synced, undefined, 13 * 60000)
  assert.match(messages[5].title, /等待批准/)
  await scan('2', { ...run, actor: { ...app, id: 42 } }, 'Quota')
  assert.equal(messages.length, 7)
  const failed = { ...run, actor: app, conclusion: 'failure', id: 101 }
  await scan('3', failed, 'Quota')
  await scan('4', { ...failed, id: 102 }, 'Quota')
  await scan('4', { ...failed, id: 102 }, 'Quota')
  await scan('4', { ...failed, id: 102, run_attempt: 2 }, 'Quota')
  await scan('4', { ...failed, id: 103 }, 'Quota')
  assert.equal(messages.length, 11)
  assert.deepEqual(
    messages.slice(7).map((item) => item.actions.at(-1)[1].split('/').at(-1)),
    ['101', '102', '102', '103'],
  )
  assert.doesNotMatch(JSON.stringify(state), /Quota|Redact tokens|demo\.js/)
})
function failureMonitor(sent = {}) {
  let state = { ...config, sent }
  const messages = []
  const scan = (summary, { notes, build, deliver, outage } = {}) => {
    const request = fixture({
      statuses: [],
      runs: [{ ...run, conclusion: 'failure', ...build }],
      summary,
      notes,
    })
    return monitor({
      now,
      state,
      request: async (path) => {
        if (outage && path.startsWith('issues/')) throw Error('unavailable')
        return request(path)
      },
      save: (next) => (state = next),
      deliver: deliver ?? (async (item) => messages.push(item)),
      status: async () => ({ games: [{ id: 'demo', game: { id: 'demo', version: '1.0.0' } }] }),
    })
  }
  return { scan, messages }
}
test('同次 CI 失败只发一次，审查无发现、状态波动和接口恢复不重发', async () => {
  const { scan, messages } = failureMonitor()
  await scan(receipt(null, sha, 'running'))
  await scan(receipt(false))
  await scan([], { outage: true })
  await scan(receipt(false).concat(receipt(false)))
  await scan(receipt(false))
  assert.equal(messages.length, 1)
  assert.match(messages[0].title, /CI 失败/)
  assert.match(messages[0].body, /等待本次审查完成/)
  await scan(receipt(false), { build: { run_attempt: 2 } })
  await scan(receipt(false), { build: { id: 101, conclusion: 'timed_out' } })
  assert.equal(messages.length, 3)
})
test('CI 失败后新增阻塞意见和 P3 建议分别提醒，同一审查结论不重复', async () => {
  const { scan, messages } = failureMonitor()
  await scan([])
  const advice = { notes: [finding('P3', 'Minor')] }
  await scan(receipt(true), advice)
  await scan(receipt(true), advice)
  await scan(receipt(true))
  await scan(receipt(true))
  await scan(receipt(true), { notes: [note, finding('P1', 'Quota', 43)] })
  await scan(receipt(false))
  assert.equal(messages.length, 4)
  assert.match(messages[1].title, /P3/)
  assert.match(messages[2].title, /P2/)
  assert.doesNotMatch(messages[2].body, /请一并检查 CI 失败/)
  assert.match(messages[3].title, /P1/)
  assert.equal(messages.filter((m) => /CI 失败/.test(m.title)).length, 1)
})
test('首次失败已经有 P3 建议时突出 CI，接口波动不重发，重跑失败仍要提醒', async () => {
  const { scan, messages } = failureMonitor()
  const notes = [finding('P3', 'Minor')]
  await scan(receipt(true), { notes })
  await scan([], { outage: true })
  await scan(receipt(true), { notes })
  await scan(receipt(true), { notes, build: { run_attempt: 2 } })
  assert.equal(messages.length, 2)
  for (const item of messages) {
    assert.match(item.title, /CI 失败/)
    assert.match(item.body, /仅 P3 建议/)
  }
})
test('已有阻塞与 CI 失败合并提醒，发送失败可重试，随后审查接口不可用不补发失败卡', async () => {
  const { scan, messages } = failureMonitor()
  await assert.rejects(
    scan(receipt(true), {
      deliver: async () => {
        throw Error('offline')
      },
    }),
  )
  await scan(receipt(true))
  await scan([], { outage: true })
  await scan(receipt(false))
  assert.equal(messages.length, 1)
  assert.match(messages[0].title, /P2/)
  assert.match(messages[0].body, /CI　失败/)
})
test('兼容旧版按审查阶段记录的 CI 失败回执', async () => {
  for (const phase of ['pending', 'done', 'unknown', 'unavailable']) {
    const key = 'pr/82/ci/' + phase + '/' + sha + '/failed/100/1'
    const { scan, messages } = failureMonitor({ [createHash('sha256').update(key).digest('hex')]: now })
    await scan(receipt(false))
    assert.equal(messages.length, 0)
    await scan(receipt(true))
    assert.equal(messages.length, 1)
    assert.match(messages[0].title, /P2/)
  }
})
test('开放 PR 的 CI 和审查接口独立降级，明细恢复后补发同一提交的完整结果', async () => {
  const outage = (pattern, request) => async (path) => {
    if (pattern.test(path)) throw Error('private network detail')
    return request(path)
  }
  for (const conclusion of ['failure', 'action_required']) {
    const request = fixture({ statuses: [], summary: receipt(true), runs: [{ ...run, conclusion }] })
    for (const pattern of [/^issues\//, /\/reviews\?/, /\/reviews\/73\/comments/]) {
      const [card] = await pullNotices(p, outage(pattern, request), now)
      assert.match(card.title, conclusion === 'failure' ? /CI 失败/ : /等待批准/)
      assert.match(card.body, /Codex Review　暂时无法读取/)
      assert.doesNotMatch(JSON.stringify(card), /private network|未发现问题/)
      assert.match(card.actions.at(-1)[1], /runs\/100$/)
      const [recovered] = await pullNotices(p, request, now)
      assert.match(recovered.body, /P2 × 1/)
      assert.notEqual(card.key, recovered.key)
    }
  }
  const [blocked] = await pullNotices(p, outage(/^actions\//, fixture()), now)
  assert.match(blocked.body, /CI　暂时无法读取/)
  assert.match(blocked.body, /P2 × 1/)
  assert.equal(blocked.actions.length, 2)
  const [failed] = await pullNotices(
    p,
    outage(/^(commits|issues)\//, fixture({ runs: [{ ...run, conclusion: 'failure' }] })),
    now,
  )
  assert.match(failed.title, /CI 失败/)
  await assert.rejects(pullNotices(p, outage(/.*/, fixture()), now), /Incomplete GitHub status/)
})
test('合并快于扫描也带回审查摘要，审查接口故障不丢合并通知', async () => {
  const merged = { ...p, state: 'closed', merged_at: new Date(now).toISOString() }
  const [ok] = await pullNotices(merged, fixture({ summary: receipt(false) }), now)
  assert.match(ok.body, /未发现问题/)
  assert.match(ok.actions[1][1], /#issuecomment-51$/)
  const [missing] = await pullNotices(
    merged,
    async () => {
      throw Error('unavailable')
    },
    now,
  )
  assert.match(missing.title, /已合并/)
  assert.match(missing.body, /暂时无法读取/)
})
test('已在 CI 待批准卡片中报告的通过结论不重发，重新出现的 CI 失败独立通知', async () => {
  let state = config
  const messages = []
  for (const conclusion of ['action_required', 'success', 'failure']) {
    await monitor({
      state,
      now,
      save: (next) => (state = next),
      deliver: async (item) => messages.push(item),
      request: fixture({ statuses: [], summary: receipt(false), runs: [{ ...run, conclusion }] }),
      status: async () => ({
        games: [{ id: 'demo', game: { id: 'demo', version: '1.0.0' }, mode: 'online' }],
      }),
    })
  }
  assert.equal(messages.length, 2)
  assert.match(messages[0].body, /未发现问题/)
  assert.match(messages[1].title, /CI 失败/)
  const [conflict] = await pullNotices(p, fixture({ summary: receipt(false) }), now)
  assert.match(conflict.body, /不一致/)
})
test('CI 仅认相同提交和分支，区分人工审核、通过及合并', async () => {
  const failed = { ...run, conclusion: 'failure' }
  const collect = (opts) => pullNotices(p, fixture({ statuses: [], ...opts }), now)
  assert.equal(
    (await collect({ runs: [failed] }))[0].actions[2][1],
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
  const safe = { ...deploy, display_title: 'platform 42 safe' }
  const result = (name) => async () => ({
    jobs: [{ name: 'deploy', status: 'completed', conclusion: 'success', steps: [{ name, conclusion: 'success' }] }],
  })
  assert.equal(await runNotice(safe, jobs('success')), undefined)
  assert.equal(await runNotice(safe, result('Waiting for platform idle')), undefined)
  assert.match((await runNotice(safe, result('Platform deployment confirmed'))).body, /无感上线/)
  assert.match((await runNotice({ ...deploy, conclusion: 'failure' })).title, /平台部署失败/)
  const failed = await runNotice({ ...deploy, conclusion: 'failure' }, async () => ({
    artifacts: [{ name: 'nan-platform-reason-busy', workflow_run: { id: 100 } }],
  }))
  assert.match(failed.body, /未关闭的房间/)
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
