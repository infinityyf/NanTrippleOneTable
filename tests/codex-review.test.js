import test from 'node:test'
import assert from 'node:assert/strict'
import { codexState, readCodex, samePull, waitForCodex } from '../.github/codex-review.mjs'

const head = 'a'.repeat(40)
const base = 'b'.repeat(40)
const pr = {
  number: 42, state: 'open', draft: false, labels: [],
  head: { sha: head }, base: { sha: base, ref: 'main' },
}
const clear = {
  commit_sha: head, status: 'completed', has_any_findings: false, has_unresolved_findings: false,
}
const idle = {
  commit_sha: null, status: null, has_any_findings: null, has_unresolved_findings: null,
}
function summary(code = clear, security = idle) {
  const payload = JSON.stringify({ code_review: code, security_review: security })
  return {
    user: { id: 199175422, login: 'chatgpt-codex-connector[bot]', type: 'Bot' },
    body: '<!-- codex-pull-request-review-summary -->\n<!-- codex-review-state:v1 ' + payload + ' -->\n',
  }
}

test('只信任官方机器人在同一 PR 上对完整当前提交的明确结论', () => {
  const real = summary()
  assert.equal(codexState([real], head), 'passed')
  assert.equal(codexState([{ ...real, body: real.body.replaceAll('\n', '\r\n') }], head), 'passed')
  for (const user of [{ id: 1 }, { login: 'similar[bot]' }, { type: 'User' }])
    assert.notEqual(codexState([{ ...real, user: { ...real.user, ...user } }], head), 'passed')
  assert.equal(codexState([real], base), 'waiting')
  assert.equal(codexState([real], head.slice(0, 7)), 'unknown')
  assert.equal(codexState([real, real], head), 'unknown')
  assert.equal(codexState(Array(100).fill(real), head), 'unknown')
  for (const body of ['👍', 'Completed', real.body.replace('v1 ', 'v2 '), real.body.replace('{', '{{')])
    assert.notEqual(codexState([{ ...real, body }], head), 'passed')
})

test('有发现、运行中、审查失败或不明确的回执均不放行', () => {
  for (const update of [
    { status: 'running' }, { status: 'skipped' }, { status: 'failed' },
    { has_any_findings: true }, { has_unresolved_findings: true },
    { has_unresolved_findings: null }, { has_any_findings: undefined },
  ]) {
    const review = { ...clear, ...update }
    assert.notEqual(codexState([summary(review)], head), 'passed')
    assert.notEqual(codexState([summary(clear, review)], head), 'passed')
  }
  assert.equal(codexState([summary(clear, clear)], head), 'passed')
})

test('等待当前提交完成，两个游戏的检查隔离，合并前能发现重新审查', async () => {
  const calls = []
  const queue = [summary({ ...clear, commit_sha: base }), summary({ ...clear, status: 'running' }),
    summary(), summary({ ...clear, has_any_findings: true })]
  const api = async (path) => {
    calls.push(path)
    if (path === 'pulls/42') return pr
    if (path === 'issues/42/comments?per_page=100') return [queue.shift()]
    if (path === 'pulls/42/reviews?per_page=100') return []
    if (path === 'issues/45/comments?per_page=100') return []
    throw Error('unexpected path')
  }
  const skip = async () => {}
  assert.equal(await waitForCodex(api, pr, skip), 'passed')
  assert.equal(calls.filter((s) => s === 'pulls/42').length, 2)
  assert.equal(await readCodex(api, { ...pr, number: 45 }), 'waiting')
  assert.equal(await readCodex(api, pr), 'findings')
})

test('人工暂停、变基、换提交、草稿或关闭时停止，缺失回执等待有界', async () => {
  for (const change of [
    { labels: [{ name: 'manual-review' }] }, { draft: true }, { state: 'closed' },
    { number: 43 }, { head: { sha: base } }, { base: { sha: head, ref: 'main' } },
    { base: { sha: base, ref: 'develop' } },
  ]) {
    const latest = { ...pr, ...change }
    assert.equal(samePull(pr, latest), false)
    assert.equal(await waitForCodex(async (s) => s.startsWith('issues/') ? [] : latest, pr, async () => {}), 'changed')
  }
  let delays = 0
  const api = async (s) => s.startsWith('issues/') ? [] : pr
  assert.equal(await waitForCodex(api, pr, async () => { delays++ }), 'timeout')
  assert.equal(delays, 36)
  await assert.rejects(waitForCodex(async () => { throw Error('unavailable') }, pr), /unavailable/)
})
