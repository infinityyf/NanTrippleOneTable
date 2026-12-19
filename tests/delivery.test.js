import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { join } from 'node:path'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { openStore } from '../server/db.js'
import { platform } from '../server/app.js'
import { bind, packet } from '../server/packages.js'
import { hash } from '../server/security.js'
import { plan } from '../server/operations.js'
import { verifyRelease } from '../server/preflight.js'
import { readChannel, bundle } from '../tools/delivery/channel.js'
import { due, synchronize } from '../tools/delivery/updater.js'
const origin = 'https://test.invalid'
const pair = () => generateKeyPairSync('ed25519')
const sig = (key, bytes) => sign(null, Buffer.from(bytes), key.privateKey).toString('base64')
const add = (db, id, key) => bind(db, id, key.publicKey.export({ format: 'pem', type: 'spki' }))
const ops = pair(),
  keys = { alpha: pair(), beta: pair() }
function database(t) {
  const tmp = mkdtempSync(join(tmpdir(), 'nan-delivery-'))
  const db = openStore(join(tmp, 'db'))
  for (const id in keys) add(db, id, keys[id])
  t.after(() => {
    db.db.close()
    rmSync(tmp, { recursive: true, force: true })
  })
  return db
}
function snapshot(games, generation = games[0].generation, key = ops) {
  const payload = JSON.stringify({ format: 'nan-delivery-v1', generation, games, origin })
  return readChannel(JSON.stringify({ payload, signature: sig(key, payload) }), ops.publicKey, origin)
}
test('定时全量检查每天只在香港时间 06:00 触发，公开时间表与主机一致', () => {
  const timer = readFileSync('deploy/nan-table-poll.timer', 'utf8').split(/\r?\n/)
  assert.deepEqual(timer.filter((line) => line.startsWith('On')), ['OnCalendar=*-*-* 06:00:00 Asia/Hong_Kong'])
  assert(timer.includes('Persistent=false'))
  assert(timer.includes('Unit=nan-table-delivery@poll.service'))
  const { updates } = JSON.parse(readFileSync('docs/discovery.json'))
  assert.equal(updates.intervalHours, 24)
  assert.equal(updates.scheduled.window, 'Asia/Hong_Kong 06')
  assert.equal(updates.scheduled.noticeSeconds, 0)
  assert.equal(updates.scheduled.activeMatches, 'keep-version')
})

const media = readFileSync('web/covers/gem-ateliers.webp')
function candidate(id, generation, previous = null, revision = 0, capabilities = {}) {
  const version = generation + '.0.0'
  const data = packet.parse({
    format: 1,
    manifest: { id, version, name: id, description: 'test', genre: 'tools', driver: id, sdk: 1 },
    files: { 'index.html': '<html><head></head></html>', 'client.js': 'void 0' },
    contract: { min: 1, max: 1, view: {}, action: {}, ...capabilities },
    worker: `
      const reply = { views: [{}, {}], state: {}, out: {}, voice: { channel: 'a', rows: [[0]] } }
      if (globalThis.nanInput.op === 'stream') globalThis.nanFrame = () => reply
      else console.log(JSON.stringify(globalThis.nanInput.op === 'bot' ? { action: null } : reply))
    `,
    compatibility: { saveSchema: 1, reads: [1] },
    resources: {
      format: 1,
      entries: [{ path: 'boot/cover.webp', bytes: media.length, sha256: hash(media) }],
    },
  })
  const bytes = Buffer.from(JSON.stringify(data))
  const signature = sig(keys[id], bytes)
  const target = {
    id,
    generation,
    previous,
    version,
    revision,
    policy: 'when-idle',
    commit: 'a'.repeat(40),
    bundleId: bundle(data),
    sha256: hash(bytes),
    signature,
    certificate: signature,
    expires: Date.now() + 60000,
  }
  return { target, bytes }
}
function harness(...items) {
  const files = new Map([[hash(media), media], ...items.map((x) => [x.target.sha256, x.bytes])])
  const downloads = []
  return {
    downloads,
    verify: (db, id, version) => verifyRelease(db, id, version, { gameOrigin: 'http://localhost:14984' }),
    healthy: async () => true,
    download: async (key) => {
      downloads.push(key)
      return files.get(key)
    },
  }
}
test('签名清单、增量资源、空闲切换、重复检查和跨游戏隔离', async (t) => {
  const db = database(t)
  const a = candidate('alpha', 1),
    b = candidate('beta', 2),
    next = candidate('alpha', 3, '1.0.0', 1)
  const io = harness(a, b, next)
  const snap = snapshot([a.target, b.target], 2)
  assert.equal((await synchronize(db, snap, io)).failures, 0)
  const keep = plan(db, 'beta')
  db.run("INSERT INTO users VALUES('u','user','p','n',0,1)")
  db.run(
    "INSERT INTO rooms(id,code,host,game,version,created,updated) VALUES('r','c','u','alpha','1.0.0',1,1)",
  )
  const change = snapshot([next.target, b.target], 3)
  await synchronize(db, change, io, new Set(['alpha']))
  assert.equal(plan(db, 'alpha').current, '1.0.0')
  assert.equal(due(db, Date.now() + 65000).size, 0)
  db.run('UPDATE rooms SET closed=2')
  assert.deepEqual([...due(db, Date.now() + 65000)], ['alpha'])
  const race = {
    ...io,
    healthy: async () => {
      db.run('UPDATE rooms SET closed=NULL')
      return true
    },
  }
  await synchronize(db, change, race)
  assert.equal(plan(db, 'alpha').current, '1.0.0')
  db.run('UPDATE rooms SET closed=2')
  await synchronize(db, change, io)
  assert.equal(plan(db, 'alpha').current, '3.0.0')
  assert.equal(plan(db, 'alpha').revision, 3)
  assert.deepEqual(plan(db, 'beta'), keep)
  assert.equal(io.downloads.filter((x) => x === hash(media)).length, 2)
  const total = io.downloads.length
  await synchronize(db, change, io)
  assert.equal(io.downloads.length, total)
  await assert.rejects(synchronize(db, snap, io), { code: 'OLD_INDEX' })
  assert.throws(() => snapshot([a.target], 1, keys.alpha), { code: 'BAD_APPROVAL' })
})
test('错误签名、过期、重复代次、站点检查失败和安全回退', async (t) => {
  const db = database(t)
  const a = candidate('alpha', 1),
    b = candidate('alpha', 2, '1.0.0', 1)
  const io = harness(a, b)
  await synchronize(db, snapshot([a.target]), io)
  const bad = snapshot([{ ...b.target, signature: sig(keys.beta, b.bytes) }])
  assert.equal((await synchronize(db, bad, io)).failures, 1)
  await assert.rejects(synchronize(db, snapshot([b.target]), io), { code: 'OLD_INDEX' })
  await synchronize(db, snapshot([{ ...b.target, generation: 3, expires: 1 }]), io)
  assert.equal(plan(db, 'alpha').releases.length, 1)
  const change = snapshot([{ ...b.target, generation: 4 }])
  await synchronize(db, change, { ...io, healthy: async () => false })
  assert.equal(plan(db, 'alpha').revision, 1)
  await synchronize(db, change, { ...io, healthy: async (_, v) => v === '1.0.0' })
  assert.equal(plan(db, 'alpha').current, '1.0.0')
  assert.equal(plan(db, 'alpha').revision, 5)
  assert.equal(db.one('SELECT state FROM delivery_jobs').state, 'rolled-back')
  await synchronize(db, change, io)
  assert.equal(plan(db, 'alpha').revision, 5)
})
test('开发者同步接口按站点、游戏和操作验签，拒绝伪造与重放，只唤醒单项目', async (t) => {
  const app = platform({ path: ':memory:', port: 14983, gamePort: 14984, delivery: true })
  for (const id in keys) add(app.db, id, keys[id])
  await app.start()
  t.after(() => app.close())
  const post = (id, action, issuedAt, key = keys.alpha) =>
    fetch(app.origin + '/api/v1/games/sync', {
      method: 'POST',
      headers: { origin: app.origin, 'content-type': 'application/json' },
      body: JSON.stringify({
        gameId: id,
        issuedAt,
        action,
        signature: sig(key, JSON.stringify(['nan-sync-v1', app.origin, id, action, issuedAt])),
      }),
    })
  const at = Date.now()
  assert.equal((await post('beta', 'check', at)).status, 403)
  assert.equal((await post('alpha', 'check', at - 121000)).status, 403)
  assert.equal((await post('alpha', 'check', at)).status, 200)
  assert.equal((await post('alpha', 'check', at)).status, 409)
  assert.equal((await post('alpha', 'check', at + 1)).status, 429)
  assert.equal((await (await post('alpha', 'status', at)).json()).pending, true)
  assert.deepEqual([...due(app.db)], ['alpha'])
  const baseline = snapshot([
    { id: 'beta', policy: 'observe', version: '1.0.0', digest: '0'.repeat(64), generation: 1 },
  ])
  await synchronize(app.db, baseline, {}, due(app.db))
  assert.equal(due(app.db).size, 0)
  assert.equal((await (await post('alpha', 'status', at)).json()).detail, 'NO_APPROVAL')
  assert.equal(app.db.one("SELECT * FROM delivery_jobs WHERE game='beta'"), undefined)
})

import { advance, siteMaintenance, cancelGamePlan } from '../server/operations.js'
import { publisherRequest } from '../server/sync.js'
const automated = pair()
function approved(item, generation = 10001, privatePair = automated, extra = {}) {
  const payload = JSON.stringify({
    format: 'nan-automatic-v1',
    origin,
    generation,
    games: [
      {
        ...item.target,
        generation,
        expires: Date.now() + 3_600_000,
        policy: 'scheduled',
        head: 'f'.repeat(40),
        pr: 19,
        run: 33,
        reviewer: 18,
        ...extra,
        signature: sig(privatePair, item.bytes),
        publisher: privatePair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
      },
    ],
  })
  return readChannel(JSON.stringify({ payload, signature: sig(ops, payload) }), ops.publicKey, origin, true)
}
async function busyGames(t) {
  const db = database(t)
  const a = candidate('alpha', 1),
    b = candidate('beta', 2),
    n = candidate('alpha', 3, '1.0.0', 1)
  const h = harness(a, b, n),
    manual = snapshot([a.target, b.target], 2)
  await synchronize(db, manual, h)
  db.run("INSERT INTO users VALUES('u','user','p','n',0,1)")
  for (const [id, v] of [
    ['alpha', '1.0.0'],
    ['beta', '2.0.0'],
  ])
    db.run(
      "INSERT INTO rooms(id,code,host,game,version,created,updated) VALUES(?,?,'u',?,?,1,1)",
      id,
      id,
      id,
      v,
    )
  const io = { ...h, automatic: approved(n), downloadAutomatic: h.download }
  return { db, manual, io }
}
test('独立审批签名可唤醒全新游戏，普通密钥不能冒充，重复通知被拒绝', async (t) => {
  const db = database(t),
    now = Date.now(),
    id = 'alpha'
  db.run('DELETE FROM publisher_keys WHERE game=?', id)
  const notify = (k) =>
    publisherRequest(
      db,
      origin,
      {
        gameId: id,
        action: 'notify',
        issuedAt: now,
        signature: sig(k, JSON.stringify(['nan-sync-v1', origin, id, 'notify', now])),
      },
      now,
      ops.publicKey,
    )
  assert.throws(() => notify(keys.alpha), { code: 'BAD_SIGNATURE' })
  assert(notify(ops).pending)
  assert.throws(() => notify(ops), { code: 'REPLAY' })
  const item = candidate(id, 1),
    io = harness(item)
  await synchronize(
    db,
    snapshot([], 1),
    { ...io, automatic: approved(item), downloadAutomatic: io.download },
    due(db),
  )
  assert.equal(plan(db, id).current, '1.0.0')
  assert.equal(due(db).size, 0)
  assert.equal(
    db.one('SELECT public_key FROM publisher_keys WHERE game=?', id).public_key,
    db.one('SELECT public_key FROM automatic_keys WHERE game=?', id).public_key,
  )
})
test('已批准的即时更新保留房间，定时复查幂等，签名身份隔离', async (t) => {
  const { db, manual, io } = await busyGames(t)
  const keep = plan(db, 'beta')
  await synchronize(db, manual, io, new Set(['alpha']))
  assert.equal(plan(db, 'alpha').mode, 'online')
  assert.equal(db.one("SELECT state FROM delivery_jobs WHERE game='alpha'").state, 'online')
  const p = plan(db, 'alpha')
  assert.equal(p.current, '3.0.0')
  assert.equal(p.deadline, null)
  await synchronize(db, manual, { ...io, poll: true })
  advance(db, Date.now() + 601000)
  assert.equal(plan(db, 'alpha').revision, p.revision)
  assert.equal(plan(db, 'alpha').rooms, 1)
  assert.equal(plan(db, 'alpha').current, '3.0.0')
  assert.equal(plan(db, 'alpha').mode, 'online')
  await synchronize(db, manual, io)
  assert.equal(db.one("SELECT state FROM delivery_jobs WHERE game='alpha'").state, 'online')
  assert.deepEqual(plan(db, 'beta'), keep)
  assert.equal(
    db.one("SELECT public_key FROM publisher_keys WHERE game='alpha'").public_key,
    keys.alpha.publicKey.export({ format: 'pem', type: 'spki' }),
  )
})
test('旧版更新器遗留的定时维护到期或撤销都保留原房间', async (t) => {
  for (const cancel of [false, true]) {
    const { db } = await busyGames(t)
    db.run("UPDATE game_ops SET mode='draining', job='auto-42-drain', deadline=100, revision=2 WHERE game='alpha'")
    db.run("INSERT INTO maintenance_plans VALUES('alpha','auto-42','3.0.0','1.0.0',2,1000,42,?)", 'a'.repeat(32))
    if (cancel) db.transaction(() => cancelGamePlan(db, 'alpha', 'CANCELED'))
    advance(db, 101)
    assert.equal(db.one('SELECT count(*) n FROM maintenance_plans').n, 0)
    assert.equal(plan(db, 'alpha').rooms, 1)
    assert.equal(plan(db, 'alpha').mode, 'online')
    assert.equal(plan(db, 'alpha').current, '1.0.0')
  }
})
test('全站窗口只接受本机单独指定的提交，普通队列不能触发，到期后可恢复', async (t) => {
  const { db, manual, io } = await busyGames(t)
  const sha = 'd'.repeat(40)
  siteMaintenance(db, 'schedule', sha)
  await synchronize(db, manual, io)
  assert.equal(plan(db, 'alpha').mode, 'online')
  await synchronize(db, manual, { ...io, poll: true })
  const deadline = plan(db, 'alpha').deadline
  assert(deadline > Date.now())
  assert.equal(plan(db, 'beta').deadline, deadline)
  assert.throws(() => siteMaintenance(db, 'finish', 'b'.repeat(40)))
  assert.throws(() => siteMaintenance(db, 'finish', sha))
  advance(db, deadline)
  for (const id of ['alpha', 'beta']) assert.equal(plan(db, id).rooms, 0)
  siteMaintenance(db, 'finish', sha, deadline + 1000)
  for (const id of ['alpha', 'beta']) assert.equal(plan(db, id).mode, 'online')
})

test('旧通道只记录基线时，可连续自动升级两次并重复检查，保留原公钥', async (t) => {
  const db = database(t),
    id = 'alpha'
  const first = candidate(id, 1)
  const h = harness(first)
  await synchronize(db, snapshot([first.target]), h)
  const key = db.one('SELECT public_key FROM publisher_keys WHERE game=?', id).public_key
  const baseline = snapshot([
    {
      id,
      policy: 'observe',
      generation: 2,
      version: '1.0.0',
      digest: db.one('SELECT digest FROM releases WHERE game=? AND active=1', id).digest,
    },
  ])
  for (const v of [2, 3]) {
    const p = plan(db, id)
    const n = candidate(id, v, p.current, p.revision)
    const next = harness(n)
    const io = { ...next, automatic: approved(n, 10100 + v), downloadAutomatic: next.download }
    assert.equal((await synchronize(db, baseline, io, new Set([id]))).failures, 0)
    assert.equal(plan(db, id).current, n.target.version)
    assert.equal((await synchronize(db, baseline, { ...io, poll: true })).failures, 0)
    assert.equal(db.one('SELECT public_key FROM publisher_keys WHERE game=?', id).public_key, key)
  }
})

test('可信发布拒绝冒名、缺失构建证明及未授权的能力提升，保留另一款游戏', async (t) => {
  const db = database(t)
  const a = candidate('alpha', 1),
    b = candidate('beta', 2)
  await synchronize(db, snapshot([a.target, b.target], 2), harness(a, b))
  const beta = plan(db, 'beta')
  const n = candidate('alpha', 3, '1.0.0', 1)
  const make = (item, patch) => {
    const data = JSON.parse(item.bytes)
    Object.assign(data.contract, patch)
    data.worker += '\n// revised rules'
    const bytes = Buffer.from(JSON.stringify(data))
    return { bytes, target: { ...item.target, sha256: hash(bytes), bundleId: bundle(data) } }
  }
  const trusted = { reviewer: 41898282, trustedAuthor: 38678895, proofRun: 41 }
  let gen = 40000
  const change = async (auth, caps = {}) => {
    const next = make(n, caps)
    const h = harness(next)
    return (
      await synchronize(
        db,
        snapshot([a.target, b.target], 2),
        { ...h, automatic: approved(next, ++gen, automated, auth), downloadAutomatic: h.download },
        new Set(['alpha']),
      )
    ).failures
  }
  for (const auth of [
    { reviewer: 41898282 },
    { ...trusted, trustedAuthor: 99 },
    { ...trusted, reviewer: 90 },
    { ...trusted, proofRun: undefined },
  ]) {
    assert.equal(await change(auth), 1)
    assert.equal(plan(db, 'alpha').current, '1.0.0')
  }
  for (const k of ['voice', 'realtime', 'bot']) {
    assert.equal(await change({ ...trusted, trustedAuthor: 99 }, { [k]: 1 }), 1)
    assert.equal(db.one("SELECT detail FROM delivery_jobs WHERE game='alpha'").detail, 'UNTRUSTED')
  }
  assert.equal(await change(trusted, { voice: 1, realtime: 1, bot: 1 }), 0)
  assert.equal(plan(db, 'alpha').current, '3.0.0')
  assert.deepEqual(plan(db, 'beta'), beta)
})
for (const trustedAuthor of [23354228, 38678895, 24535621])
  test('可信作者 ' + trustedAuthor + ' 可凭签名和构建证明首发带三项能力的游戏', async (t) => {
    const db = database(t)
    db.run("DELETE FROM publisher_keys WHERE game='alpha'")
    const item = candidate('alpha', 1, null, 0, { bot: 1, voice: 1, realtime: 1 })
    const h = harness(item)
    const meta = { reviewer: 41898282, trustedAuthor, proofRun: 41 }
    const io = { ...h, automatic: approved(item, 41001, automated, meta), downloadAutomatic: h.download }
    assert.equal((await synchronize(db, snapshot([], 1), io)).failures, 0)
    assert.equal(plan(db, 'alpha').current, '1.0.0')
    assert.equal(JSON.parse(db.one("SELECT contract FROM engines WHERE game='alpha'").contract).bot, 1)
  })

test('可信身份的首发仍须校验独立游戏签名并绑定新身份', async (t) => {
  const db = database(t)
  db.run("DELETE FROM publisher_keys WHERE game='alpha'")
  const item = candidate('alpha', 1),
    h = harness(item)
  const meta = { reviewer: 41898282, trustedAuthor: 23354228, proofRun: 42 }
  const io = { ...h, automatic: approved(item, 41001, automated, meta), downloadAutomatic: h.download }
  assert.equal((await synchronize(db, snapshot([], 1), io)).failures, 0)
  assert.equal(plan(db, 'alpha').current, '1.0.0')
})
