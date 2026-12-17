import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { imageEligible, isImgBot } from '../.github/imgbot.mjs'
import { memberApproval, repo, resolveApproval } from '../.github/publish-policy.mjs'
import { policyAllows } from '../.github/author-policy.mjs'
import { trustedAuthor } from '../tools/delivery/trust.js'

const bot = { type: 'Bot', login: 'imgbot[bot]', id: 31301654 }
const owner = { type: 'User', id: 23354228 }
const repository = { full_name: repo, owner }
const head = { sha: 'a'.repeat(40), ref: 'imgbot', repo: repository }
const base = { sha: 'b'.repeat(40), ref: 'main', repo: repository }
const proof = base.sha + ':' + head.sha
const pr = { user: bot, head, base, state: 'open', draft: false, number: 66, changed_files: 2, labels: [] }
const run = {
  actor: bot,
  event: 'pull_request',
  path: '.github/workflows/verify.yml',
  conclusion: 'success',
  head_sha: head.sha,
  head_branch: head.ref,
  repository,
  head_repository: repository,
  pull_requests: [{ number: 66 }],
}
const change = {
  fileCount: 2,
  platform: false,
  games: ['alpha', 'beta'].map((id, i) => ({
    id,
    before: { id },
    head: head.sha,
    base: base.sha,
    signedIds: ['alpha', 'beta'],
    changes: [
      {
        previousMode: '100644',
        mode: '100644',
        path: i ? 'resources/play/pawn.jpg' : 'media/pieces/card.png',
      },
    ],
  })),
}
const allowed = (p = {}, r = {}, c = {}, token = proof) =>
  imageEligible({ ...pr, ...p }, { ...run, ...r }, { ...change, ...c }, repo, token)

test('按 ImgBot 的匹配规则排除校验原始字节的图片，保留其他图片优化', () => {
  const config = JSON.parse(readFileSync(new URL('../.imgbotconfig', import.meta.url), 'utf8'))
  assert.equal(config.aggressiveCompression, false)
  // Mirror Imgbot's CompressImagesFunction/ImageQuery.cs NormalizePattern for our patterns.
  const patterns = config.ignoredFiles.map((pattern) => {
    const normalized = pattern.replaceAll('\\', '/').replaceAll('**', '.*')
    return new RegExp(normalized.startsWith('*') ? '.' + normalized : normalized, 'i')
  })
  const ignored = (path) => patterns.some((pattern) => pattern.test('/checkout/projects/' + path))
  for (const name of ['02.png', '15.png', '36.png', 'future.PNG'])
    assert(ignored('ember-deep/resources/play/' + name))
  for (const id of [910001, 920001, 930001]) assert(ignored('gem-ateliers/media/paintings/' + id + '.png'))
  for (const path of [
    'ember-deep/evidence/02.png',
    'ember-deep/resources/playback/02.png',
    'alpha/resources/play/02.png',
    'gem-ateliers/media/gallery/459052.jpg',
    'gem-ateliers/media/paintings/910002.png',
  ])
    assert(!ignored(path), path)
})
test('ImgBot 只认本仓库、数字身份、准确提交和只读任务的完整证明', () => {
  assert(isImgBot(bot))
  assert(!trustedAuthor(bot.id))
  assert(allowed())
  assert(allowed({}, { actor: owner }))
  for (const p of [
    { user: { ...bot, id: 41 } },
    { user: { ...bot, login: 'other' } },
    { user: { ...bot, type: 'User' } },
    { draft: true },
    { labels: [{ name: 'manual-review' }] },
    { changed_files: 1 },
    { head: { ...head, ref: 'different' } },
    { head: { ...head, repo: { full_name: 'a/fork' } } },
    { base: { ...base, sha: 'c'.repeat(40) } },
  ])
    assert(!allowed(p))
  for (const r of [
    { actor: { id: 99, type: 'User' } },
    { path: 'other' },
    { conclusion: 'failure' },
    { pull_requests: [] },
    { head_sha: 'old' },
  ])
    assert(!allowed({}, r))
  for (const bad of ['', head.sha, head.sha + ':' + base.sha, null]) assert(!allowed({}, {}, {}, bad))
})
test('任意一款混入非图片、链接、增删、权限调整或平台文件均拒绝整条 PR', () => {
  assert(!allowed({}, {}, { platform: true }))
  for (const patch of [
    { path: 'rules.js' },
    { path: 'media/a.svg' },
    { path: 'docs/a.gif' },
    { path: 'resources/boot/cover.webp' },
    { path: 'media/a.png.js' },
    { path: 'media/../a.png' },
    { path: 'package.json' },
    { previousMode: '000000' },
    { mode: '120000' },
    { mode: '000000' },
    { mode: '100755' },
  ]) {
    const games = structuredClone(change.games)
    Object.assign(games[1].changes[0], patch)
    assert(!allowed({}, {}, { games }))
  }
})
test('无验图证明时普通审批不能放行，机器人不能签发游戏或走成员自动合并', async () => {
  const vote = { state: 'APPROVED', user: owner, commit_id: head.sha }
  const input = { pr, run, change, trusted: false, reviews: [vote] }
  assert(!policyAllows(input))
  assert(policyAllows({ ...input, imageProof: proof }))
  assert(!policyAllows({ ...input, imageProof: proof, reviews: [{ ...vote, state: 'CHANGES_REQUESTED' }] }))
  assert.equal(await memberApproval(pr, change), null)
  assert.equal(
    await resolveApproval({
      ...input,
      s: change.games[0],
      permissions: new Map([[owner.id, 'admin']]),
      auto: true,
    }),
    null,
  )
})
