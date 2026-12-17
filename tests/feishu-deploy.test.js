import test from 'node:test'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync, mkdirSync, mkdtempDisposableSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { bridge } from '../deploy/feishu/bridge.mjs'
import { State } from '../deploy/feishu/state.mjs'
import { chat } from '../deploy/feishu/chat.mjs'
import { github, approvedMain } from '../deploy/feishu/github.mjs'

const app = 'cli_demo',
  group = 'oc_internal',
  owner = 'ou_owner0000',
  member = 'ou_member01',
  dm = 'oc_private0'
const config = { app, group, owner, live: true }
const sha = 'a'.repeat(40)
const repo = { id: 1495223160 }
const build = {
  id: 77,
  path: '.github/workflows/verify.yml',
  repository: repo,
  head_repository: repo,
  head_branch: 'main',
  head_sha: sha,
  event: 'workflow_dispatch',
  status: 'completed',
  conclusion: 'success',
  run_attempt: 1,
}
const artifact = {
  id: 31,
  name: 'platform-' + sha,
  digest: 'sha256:' + 'c'.repeat(64),
  expired: false,
  workflow_run: { id: 77 },
  size_in_bytes: 5500,
}
const actor = { id: 23354228 }

async function setup(options = {}) {
  const cfg = { ...config, ...options }
  const state = new State(options.path ?? ':memory:', cfg)
  const users = new Map([
    [owner, '群主'],
    [member, '同名'],
    ['ou_member02', '同名'],
  ])
  const messages = [],
    requests = [],
    jobs = []
  const f = {
    state,
    users,
    messages,
    requests,
    jobs,
    dispatched: new Map(),
    head: sha,
    build: { ...build },
    artifact: { ...artifact },
    job: 'success',
    idle: false,
    clock: Date.parse('2026-12-16T21:59:59Z'),
    approved: true,
    result: 'Platform deployment confirmed',
  }
  const api = async (path, body) => {
    if (body) {
      if (path === 'actions/workflows/verify.yml/dispatches') {
        assert.deepEqual(body, { ref: 'main', inputs: { platform: true, game: '' } })
        requests.push('build')
        return { workflow_run_id: 99 }
      }
      assert.equal(path, 'actions/workflows/deploy-platform.yml/dispatches')
      assert.equal(body.ref, 'main')
      assert.deepEqual(body.inputs, {
        mode: body.inputs.mode,
        build: '77',
        pin: sha + ':77:1:31:' + artifact.digest + (sha === f.head ? '' : ':' + f.head),
      })
      requests.push(body.inputs.mode)
      if (f.unknown) throw Error('connection lost')
      f.dispatched.set(100 + requests.length, f.head)
      return { workflow_run_id: 100 + requests.length }
    }
    if (path === 'commits/main') return { sha: f.head }
    if (path.startsWith('actions/workflows/verify.yml/runs?'))
      return { workflow_runs: f.noRun ? [] : [f.game, f.build].filter(Boolean) }
    if (path.startsWith('actions/runs/78/artifacts?')) return { total_count: 0, artifacts: [] }
    if (path === 'actions/runs/78/attempts/1/jobs?per_page=100') {
      return { total_count: f.incomplete ? 3 : 2, jobs: [
        { name: 'game-starter', conclusion: f.wasPlatform ? 'success' : 'skipped' },
        { name: 'game (test-game)', conclusion: 'success' },
      ] }
    }
    if (path.startsWith('git/trees/')) {
      const id = path.slice('git/trees/'.length)
      return { truncated: !!f.truncated, tree: [
        { path: '.github', type: 'tree', mode: '040000', sha },
        { path: 'projects', type: 'tree', mode: f.symlink ? '120000' : '040000', sha: id },
        { path: 'server', type: 'tree', mode: '040000', sha: f.samePlatform ? sha : id },
      ] }
    }
    if (path.startsWith('actions/runs/77/artifacts?')) return f.missing ? {total_count: 0, artifacts: []} : { total_count: 1, artifacts: [f.artifact] }
    if (/^actions\/runs\/10[12]\/artifacts$/.test(path)) return { artifacts: f.reasons }
    if (path.endsWith('/attempts/1/jobs'))
      return {
        jobs: [
          {
            name: 'deploy',
            status: 'completed',
            conclusion: f.job,
            steps: [
              { name: f.result, conclusion: 'success' },
              {
                name: 'Verify immutable main artifact and request the selected operation',
                conclusion: 'success',
              },
            ],
          },
        ],
      }
    if (/^actions\/runs\/10[1-9]$/.test(path)) {
      const id = Number(path.split('/').pop())
      const run = {
        ...build,
        id,
        actor,
        triggering_actor: actor,
        head_sha: f.dispatched.get(id),
        path: '.github/workflows/deploy-platform.yml',
        display_title: 'platform 77 ' + requests.at(-1),
        ...f.override,
      }
      jobs.push(run)
      return run
    }
    assert.fail(path)
  }
  const service = bridge({
    idle: async reason => f.idle || (reason === 'draining' && f.rolled),
    approved: async current => f.approved && current === f.head,
    now: () => f.clock,
    config: cfg,
    api,
    state,
    pause: async () => {
      await f.beforeResult?.()
    },
    chat: {
      members: async (id) => {
        assert.equal(id, group)
        return new Map(users)
      },
      send: async (to, card) => {
        assert.ok([group, owner].includes(to))
        const message = 'om_' + randomUUID(),
          chat = to === owner ? dm : group
        messages.push({ to, card, message, chat })
        return { message, chat }
      },
    },
  })
  Object.assign(f, service)
  await service.poll()
  f.event = (mode, who = owner, index = 0) => {
    const row = messages[index]
    const button = row.card.elements.flatMap((x) => x.actions || []).filter((x) => x.value)[mode]
    return {
      app_id: app,
      event_id: randomUUID(),
      create_time: String(Date.now()) + '678',
      operator: { open_id: who },
      context: { open_message_id: row.message, open_chat_id: row.chat },
      action: { tag: 'button', value: button.value },
    }
  }
  return f
}

for (const [i, mode] of ['safe', 'reconnect'].entries())
  test('一键 ' + mode + ' 先预检再上线，双击、重复事件和已完成版本不得重放', async () => {
    const f = await setup()
    await f.poll()
    assert.equal(f.messages.length, 1)
    const event = f.event(i)
    const a = f.handle(event)
    assert.equal(f.handle(f.event(1 - i)).toast.type, 'warning')
    await a.task
    assert.deepEqual(f.requests, ['preview', mode])
    for (const e of [event, f.event(i)]) assert.equal(f.handle(e).toast.type, 'error')
    assert.equal(f.state.flag('active'), undefined)
  })
// Exercise the actual inline guard on the Linux CI runner, with no API calls or secrets.
test('部署工作流独立核对提交、原始制品和两份根目录', { skip: process.platform !== 'linux' }, () => {
  const yml = readFileSync(new URL('../.github/workflows/deploy-platform.yml', import.meta.url), 'utf8')
  const guard = yml.slice(yml.indexOf('expected="$sha:'), yml.indexOf('\n          fi\n          echo artifact'))
  assert.match(guard, /platform_tree/)
  const head = 'b'.repeat(40)
  const pin = sha + ':77:1:31:' + artifact.digest
  const tree = (server, projects) => ({
    truncated: false,
    tree: Object.entries({ server, projects, '.github': sha }).map(([path, id]) =>
      ({ path, type: 'tree', mode: '040000', sha: id })),
  })
  const result = (ref, expected, current) => spawnSync('bash', ['-c', [
    'set -euo pipefail',
    'gh() { case "$2" in */"$sha") echo "$OLD" ;; */"$GITHUB_SHA") echo "$NEW" ;; *) return 1 ;; esac; }',
    guard,
  ].join('\n')], {
    env: {
      PATH: process.env.PATH, GITHUB_REPOSITORY: 'demo/repo', GITHUB_SHA: ref,
      sha, BUILD: '77', attempt: '1', id: '31', sum: artifact.digest, PIN: expected,
      OLD: JSON.stringify(tree(sha, sha)), NEW: JSON.stringify(current),
    },
  }).status
  const bound = pin + ':' + head
  assert.equal(result(sha, pin, {}), 0)
  assert.equal(result(head, bound, tree(sha, head)), 0)
  assert.notEqual(result(head, pin, tree(sha, head)), 0)
  assert.notEqual(result(head, bound.replace(':31:', ':32:'), tree(sha, head)), 0)
  assert.notEqual(result(head, bound, tree(head, head)), 0)
  assert.notEqual(result(head, bound, { ...tree(sha, head), truncated: true }), 0)
})

function gameMerge(f, head = 'b'.repeat(40)) {
  f.head = head
  f.game = { ...build, id: 78, head_sha: head }
  f.samePlatform = true
}

test('仅游戏合入后原卡片仍绑定原包，两个阶段各自绑定最新主线', async () => {
  for (const [index, mode] of ['safe', 'reconnect'].entries()) {
    const f = await setup()
    gameMerge(f)
    await f.poll()
    assert.equal(f.messages.length, 1)
    f.beforeResult = () => {
      if (f.requests.length === 1) gameMerge(f, 'c'.repeat(40))
    }
    await f.handle(f.event(index)).task
    assert.deepEqual(f.requests, ['preview', mode])
    assert.deepEqual(f.jobs.map(j => j.head_sha), ['b'.repeat(40), 'c'.repeat(40)])
    assert.equal(f.state.flag('done'), sha + ':77:1:31:' + artifact.digest)
    assert.equal(f.handle(f.event(index)).toast.type, 'error')
  }
})

test('先有平台包再有同提交游戏构建，等待空闲后可跨游戏提交继续', async () => {
  const f = await setup()
  gameMerge(f, sha)
  f.result = 'Waiting for platform idle'
  await f.handle(f.event(0)).task
  assert.ok(f.state.flag('waiting'))
  gameMerge(f)
  f.game.status = 'in_progress'
  await f.poll()
  assert.ok(f.state.flag('waiting'))
  f.game.status = 'completed'
  f.result = 'Platform deployment confirmed'
  f.idle = true
  await f.poll()
  assert.deepEqual(f.requests, ['preview', 'safe', 'safe'])
  assert.ok(f.state.flag('done'))
  assert.ok(!f.state.flag('waiting'))
})

test('缺失平台包、任务不全、非游戏变化或不完整目录都不能沿用旧卡', async () => {
  for (const change of [
    f => { f.samePlatform = false },
    f => { f.truncated = true },
    f => { f.symlink = true },
    f => { f.incomplete = true },
    f => { f.wasPlatform = true },
    f => { f.game.status = 'in_progress' },
    f => { f.game.conclusion = 'failure' },
    f => { f.artifact.id++ },
    f => { f.build.run_attempt++ },
    f => { f.artifact.expired = true },
    f => { f.game.head_repository = {id: 1} },
  ]) {
    const f = await setup()
    gameMerge(f)
    change(f)
    await f.handle(f.event(0)).task
    assert.deepEqual(f.requests, [])
    assert.ok(!f.state.flag('active'))
  }
})

test('游戏合入后定时授权仍需当前主线构建，不能借用原手动卡片', async () => {
  const f = await setup({ daily: true })
  gameMerge(f)
  f.clock += 1000
  await f.poll()
  assert.deepEqual(f.requests, ['build'])
  assert.ok(!f.state.flag('done'))
})

test('跨提交预检后若平台变化则不切换，收到新平台包后发新卡', async () => {
  const f = await setup()
  gameMerge(f)
  f.beforeResult = () => { f.samePlatform = false }
  await f.handle(f.event(0)).task
  assert.deepEqual(f.requests, ['preview'])
  assert.ok(!f.state.flag('done'))
  f.game = undefined
  f.build.head_sha = f.head
  f.artifact.name = 'platform-' + f.head
  await f.poll()
  assert.equal(f.handle(f.event(0)).toast.type, 'error')
  assert.match(JSON.stringify(f.messages.at(-1).card), /bbbbbbbbbbbb/)
})

test('香港 06:00 只发布独立审核过的主线制品，每日去重，双版本满时等旧局自然结束', async () => {
  const f = await setup({ daily: true })
  assert.deepEqual(f.requests, [])
  f.clock += 1000
  f.result = 'Waiting for previous platform generation'
  await Promise.all([f.poll(), f.poll()])
  assert.deepEqual(f.requests, ['preview', 'safe'])
  assert.match(f.state.flag('waiting'), /draining/)
  await f.poll()
  f.rolled = true
  f.result = 'Platform deployment confirmed'
  await f.poll()
  await f.poll()
  assert.deepEqual(f.requests, ['preview', 'safe', 'safe'])
  assert.ok(f.state.flag('done'))
  for (const config of [{ daily: false }, { daily: true, live: false }, { daily: true }]) {
    const b = await setup(config)
    b.clock += 1000
    b.approved = false
    await b.poll()
    assert.deepEqual(b.requests, [])
  }
})
test('06:00 缺包只补一次平台构建，预检中审批失效不切换', async () => {
  const f = await setup({ daily: true })
  f.clock += 1000
  f.noRun = true
  await f.poll()
  f.noRun = false
  f.missing = true
  await f.poll()
  assert.deepEqual(f.requests, ['build'])
  f.missing = false
  f.beforeResult = () => { f.approved = false }
  await f.poll()
  assert.deepEqual(f.requests, ['build', 'preview'])
})
test('定时审批绑定实际合并和同一 head 上的独立批准、gate、nan-review', async () => {
  const head = 'c'.repeat(40)
  const merge = { event: 'merged', commit_id: sha }
  const pr = { number: 30, merged_at: 'time', head: {sha:head},
    labels: [], user: { id: 42 }, base: {ref: 'main', repo} }
  const vote = { commit_id: head, user: {id: 18, login: 'alice', type: 'User'}, state: 'APPROVED' }
  const items = [[pr], {statuses:[{context:'nan-review',state:'success'}]},
    {check_runs:[{app:{slug:'github-actions'},name:'gate',conclusion:'success'}]}, [vote]]
  const permissions = { user: { id: 18 }, permission: 'write' }
  const check = () => {
    const queue = [items[0], [merge], ...items.slice(1)]
    return approvedMain(async () => queue.shift(), sha, async path => {
      assert.equal(path, 'collaborators/alice/permission')
      return permissions
    })
  }
  assert.ok(await check())
  permissions.user.id = 99
  assert.equal(await check(), false)
  permissions.user.id = 18
  permissions.permission = 'read'
  assert.equal(await check(), false)
  const bot = { ...vote, user: { type: 'Bot', login: 'github-actions[bot]', id: 41898282 } }
  items[3].push(bot)
  assert.ok(await check())
  const blocked = { ...vote, user: { id: 90 }, state: 'CHANGES_REQUESTED', commit_id: sha }
  items[3].push(blocked)
  assert.equal(await check(), false)
  items[3].pop()
  bot.state = 'DISMISSED'
  permissions.permission = 'write'
  assert.equal(await check(), false)
  items[3].pop()
  pr.labels = [{ name: 'manual-review' }]
  assert.equal(await check(), false)
  pr.labels = []
  vote.commit_id = sha
  assert.equal(await check(), false)
  vote.commit_id = head
  vote.user.id = 42
  assert.equal(await check(), false)
  merge.commit_id = head
  assert.equal(await check(), false)
})
test('无感上线等待空闲，重复点击和轮询不重复部署，空闲后复核并恢复', async () => {
  const f = await setup()
  const card = JSON.stringify(f.messages[0].card)
  assert.match(card, /无感上线/)
  assert.match(card, /强制上线/)
  assert.doesNotMatch(card, /空闲上线|重连上线/)
  f.result = 'Waiting for platform idle'
  await f.handle(f.event(0)).task
  assert.ok(f.state.flag('waiting'))
  assert.ok(!f.state.flag('done'))
  assert.match(f.handle(f.event(0)).toast.content, /等待/)
  await f.poll()
  await f.poll()
  assert.deepEqual(f.requests, ['preview', 'safe'])
  f.idle = true
  await f.poll() // A room was created between the readiness hint and the host check.
  assert.ok(f.state.flag('waiting'))
  f.result = 'Platform deployment confirmed'
  await Promise.all([f.poll(), f.poll()])
  assert.deepEqual(f.requests, ['preview', 'safe', 'safe', 'safe'])
  assert.ok(f.state.flag('done'))
  assert.ok(!f.state.flag('waiting'))
})
test('重启后从助手自己的数据库恢复等待，未知工作流结果不得重复发送', async (t) => {
  mkdirSync('output', { recursive: true })
  const temp = mkdtempDisposableSync(resolve('output', 'feishu-sim-'))
  t.after(() => temp.remove())
  const path = join(temp.path, 'bridge.db')
  const first = await setup({ path })
  first.result = 'Waiting for platform idle'
  await first.handle(first.event(0)).task
  first.state.db.close()
  const next = await setup({ path })
  assert.equal(next.messages.length, 0)
  assert.ok(next.state.flag('waiting'))
  next.idle = true
  next.unknown = true
  await next.poll()
  assert.deepEqual(next.requests, ['safe'])
  assert.ok(next.state.flag('active'))
  next.state.db.close()
  const after = await setup({ path })
  after.idle = true
  await after.poll()
  assert.deepEqual(after.requests, [])
  assert.ok(after.state.flag('active'))
  after.state.db.close()
})
test('等待期间撤销、退群、卡片过期或更换主线和制品，均取消原批准', async () => {
  for (const change of [
    f => f.users.delete(member),
    f => f.users.delete(owner),
    f => f.state.allow(member, false),
    f => f.state.set('access/' + member, 're-granted'),
    f => f.state.run('UPDATE cards SET expires=0'),
    f => (f.head = 'd'.repeat(40)),
    f => f.artifact.id++,
    f => f.build.run_attempt++,
  ]) {
    const f = await setup()
    f.state.allow(member, true)
    f.result = 'Waiting for platform idle'
    await f.handle(f.event(0, member)).task
    change(f)
    f.idle = true
    await f.poll()
    assert.ok(!f.state.flag('waiting'))
    assert.ok(!f.state.flag('done'))
    assert.deepEqual(f.requests, ['preview', 'safe'])
  }
})
test('强制上线必须另行预检，取代等待任务。缺少明确的上线回执不能成功', async () => {
  const f = await setup()
  f.result = 'Waiting for platform idle'
  await f.handle(f.event(0)).task
  await f.handle(f.event(1)).task
  assert.deepEqual(f.requests, ['preview', 'safe', 'preview', 'reconnect'])
  assert.ok(!f.state.flag('waiting'))
  assert.ok(f.state.flag('done'))
  const incomplete = await setup()
  incomplete.result = 'irrelevant'
  await incomplete.handle(incomplete.event(0)).task
  assert.ok(!incomplete.state.flag('done'))
  assert.ok(!incomplete.state.flag('waiting'))
})
test('回调同时兼容微秒和毫秒，拒绝过期、未来和错误精度的时间戳', async () => {
  const f = await setup({ live: false })
  const at = (create_time) => f.handle({ ...f.event(0), create_time })
  for (const suffix of ['123', '']) {
    const current = at(String(Date.now()) + suffix)
    assert.ok(current.task)
    await current.task
    assert.equal(at(String(Date.now() - 125000) + suffix).toast.type, 'error')
    assert.equal(at(String(Date.now() + 125000) + suffix).toast.type, 'error')
  }
  for (const suffix of ['1', '00', 'abc', '0000'])
    assert.equal(at(String(Date.now()) + suffix).toast.type, 'error')
})
test('拒绝转发、跨应用、过期回调、伪造按钮、同名群员和非管理员管理请求', async () => {
  const f = await setup()
  for (const event of [
    f.event(0, member),
    f.event(2, member),
    { ...f.event(0), app_id: 'another' },
    { ...f.event(0), create_time: '0' },
    { ...f.event(0), action: { tag: 'button', value: { key: 'reconnect' } } },
    { ...f.event(0), context: { ...f.event(0).context, open_chat_id: 'oc_external' } },
    { ...f.event(0), context: { ...f.event(0).context, open_message_id: 'om_fake' } },
  ]) {
    assert.equal(f.handle(event).toast.type, 'error')
  }
  assert.deepEqual(f.requests, [])
})
test('只有固定管理员能在私聊授权和撤销，名单按 Open ID，私聊按钮只能提交一次', async () => {
  const f = await setup()
  await f.handle(f.event(2)).task
  assert.equal(f.messages[1].to, owner)
  assert.equal(f.handle(f.event(1, member, 1)).toast.type, 'error')
  await f.handle(f.event(1, owner, 1)).task
  assert.ok(f.state.allowed(member))
  assert.equal(f.handle(f.event(0, 'ou_member02')).toast.type, 'error')
  assert.equal(f.handle(f.event(1, owner, 1)).toast.type, 'error')
  await f.handle(f.event(2)).task
  await f.handle(f.event(1, owner, 3)).task
  assert.equal(f.handle(f.event(0, member)).toast.type, 'error')
  assert.deepEqual(f.requests, [])
})
test('预检与上线区分失败原因，只展示当次运行的固定文案', async () => {
  for (const [attempt, code, expected] of [
    [1, 'inventory', /预检未通过.*打包清单/],
    [1, 'migration', /预检未通过.*建表/],
    [2, 'busy', /部署未通过.*未关闭的房间/],
    [1, 'secret', /工作流未提供失败原因/],
  ]) {
    const f = await setup()
    f.beforeResult = () => {
      if (f.requests.length === attempt) f.override = { conclusion: 'failure' }
    }
    f.reasons = [
      { name: 'nan-platform-reason-rollback', workflow_run: { id: 999 } },
      { name: 'nan-platform-reason-' + code, workflow_run: { id: 100 + attempt } },
    ]
    await f.handle(f.event(0)).task
    assert.equal(f.requests.length, attempt)
    const card = JSON.stringify(f.messages.at(-1).card)
    assert.match(card, expected)
    assert.doesNotMatch(card, /secret|安全回退/)
    assert.equal(f.state.flag('active'), undefined)
  }
})
test('退群、过期构建和 PR 产物都不能触发预检', async () => {
  for (const change of [
    (f) => f.users.delete(owner),
    (f) => (f.head = 'b'.repeat(40)),
    (f) => (f.artifact.expired = true),
    (f) => (f.build.event = 'pull_request'),
  ]) {
    const f = await setup()
    change(f)
    await f.handle(f.event(0)).task
    assert.deepEqual(f.requests, [])
  }
})
test('预检中撤权、换包、换主线、退群、跳过任务、重跑、异常身份和其他构建结论都不能上线', async () => {
  for (const change of [
    (f) => f.state.allow(member, false),
    (f) => f.users.delete(member),
    (f) => f.artifact.id++,
    (f) => (f.head = 'b'.repeat(40)),
    (f) => (f.job = 'skipped'),
    (f) => (f.override = { run_attempt: 2 }),
    (f) => (f.override = { actor: { id: 1 } }),
    (f) => (f.override = { display_title: 'platform 88 preview' }),
  ]) {
    const f = await setup()
    f.state.allow(member, true)
    f.beforeResult = () => change(f)
    await f.handle(f.event(1, member)).task
    assert.deepEqual(f.requests, ['preview'])
  }
})
test('演练不发任何工作流，真实请求结果未知时持久锁阻止重试', async () => {
  const dry = await setup({ live: false })
  await dry.handle(dry.event(1)).task
  assert.deepEqual(dry.requests, [])
  const f = await setup()
  f.unknown = true
  await f.handle(f.event(1)).task
  assert.equal(f.handle(f.event(0)).toast.type, 'warning')
  assert.ok(f.state.flag('active'))
  assert.deepEqual(f.requests, ['preview'])
})
test('群成员翻页检查，禁止重定向，凭据不进入卡片', async () => {
  const calls = []
  const send = async (url, opts) => {
    calls.push(url)
    assert.equal(opts.redirect, 'error')
    if (url.includes('/auth/'))
      return { ok: true, json: async () => ({ code: 0, tenant_access_token: 'tenant', expire: 7200 }) }
    assert.equal(opts.headers.Authorization, 'Bearer tenant')
    const next = url.includes('page_token=')
    return {
      ok: true,
      json: async () => ({
        code: 0,
        data: {
          items: [{ member_id: next ? member : owner, name: '张' }],
          has_more: !next,
          page_token: 'next',
        },
      }),
    }
  }
  const bot = chat(app, 'secret', send)
  assert.equal((await bot.members(group)).size, 2)
  assert.equal(calls.length, 3)
  const api = github('token', async (url, opts) => {
    assert.ok(url.startsWith('https://api.github.com/repos/infinityyf/NanTrippleOneTable/'))
    assert.equal(opts.redirect, 'error')
    return { ok: true, json: async () => ({}) }
  })
  await api('commits/main')
  const yml = readFileSync(new URL('../.github/workflows/deploy-platform.yml', import.meta.url), 'utf8')
  assert.match(yml, /github.actor_id == '23354228'/)
  assert.match(yml, /\$sha:\$BUILD:\$attempt:\$id:\$sum/)
})
