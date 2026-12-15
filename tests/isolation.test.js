import { promote } from './promote-fixture.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { openStore } from '../server/db.js'
import { bind, installSigned } from '../server/packages.js'
import { hash } from '../server/security.js'
import { stageWeb, release } from '../server/catalog.js'
import { createRuntime, execute } from '../server/runtime.js'

const input = { op: 'setup', seats: [1] }
const result = (version) => ({ state: { version }, views: [{}, {}], out: {} })
function make(
  id,
  version = '1.0.0',
  worker = 'console.log(' + JSON.stringify(JSON.stringify(result(version))) + ')',
) {
  return {
    format: 1,
    manifest: { id, version, name: id, description: id, driver: id + '-v1', genre: '测试', sdk: 1 },
    files: { 'index.html': id, 'client.js': version },
    worker,
    contract: { min: 1, max: 1, action: { type: 'object' }, view: { type: 'object' } },
  }
}
function project(db, id) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const key = publicKey.export({ type: 'spki', format: 'pem' })
  bind(db, id, key)
  return {
    id,
    key,
    deploy(data, target = id, tamper = false) {
      const bytes = Buffer.from(JSON.stringify(data))
      const sig = sign(null, bytes, privateKey).toString('base64')
      return installSigned(db, target, tamper ? Buffer.concat([bytes, Buffer.from(' ')]) : bytes, sig)
    },
  }
}
const scenario = (name, fn) =>
  test(name, async (t) => {
    const db = openStore(':memory:')
    t.after(() => db.db.close())
    const a = project(db, 'alpha'),
      b = project(db, 'beta')
    const transact = createRuntime(db, { timeout: 1200 })
    const compute = (game) => transact((run) => run(game, input))
    await fn({ db, a, b, compute })
  })
scenario('签名按工程绑定，拒绝伪造目标、替换内容、公钥复用、静态包抢占和同版覆盖', ({ db, a, b }) => {
  const x = make(a.id)
  a.deploy(x)
  assert.throws(() => bind(db, 'gamma', a.key), { code: 'KEY_BOUND' })
  assert.throws(() => a.deploy(make(b.id), b.id), { code: 'BAD_SIGNATURE' })
  assert.throws(() => a.deploy(make(b.id)), { code: 'WRONG_PROJECT' })
  assert.throws(() => b.deploy(make(b.id), b.id, true), { code: 'BAD_SIGNATURE' })
  const commit = '1'.repeat(40)
  const web = Buffer.from(
    JSON.stringify({ commit, manifest: { ...x.manifest, entry: 'https://example.org/' }, files: null }),
  )
  assert.throws(() => stageWeb(db, x.manifest.id, commit, hash(web), web), { code: 'NOT_OWNER' })
  assert.throws(() => a.deploy({ ...x, files: { ...x.files, 'client.js': 'changed' } }), {
    code: 'IMMUTABLE',
  })
  assert.equal(db.one('SELECT count(*) n FROM releases').n, 1)
})
scenario('单款升级、回退与暂停保留旧规则、静态域和另一游戏状态', async ({ db, a, b, compute }) => {
  a.deploy(make(a.id))
  b.deploy(make(b.id))
  await promote(db, a.id, '1.0.0')
  await promote(db, b.id, '1.0.0')
  const old = release(db, a.id, '1.0.0', true)
  const other = release(db, b.id, '1.0.0', true)
  const before = db.one('SELECT * FROM releases WHERE game=?', b.id)
  a.deploy(make(a.id, '2.0.0'))
  await promote(db, a.id, '2.0.0')
  const fresh = release(db, a.id, '2.0.0', true)
  assert.equal((await compute(old)).state.version, '1.0.0')
  assert.equal((await compute(fresh)).state.version, '2.0.0')
  assert.equal(new Set([old.bundleId, fresh.bundleId, other.bundleId]).size, 3)
  db.run('UPDATE engines SET paused=1 WHERE game=? AND version=?', a.id, fresh.version)
  await assert.rejects(compute(fresh), { code: 'RULE_UNAVAILABLE' })
  assert.equal((await compute(other)).state.version, '1.0.0')
  await promote(db, a.id, old.version, 'rollback')
  assert.deepEqual(release(db, a.id, old.version, true), old)
  assert.deepEqual(db.one('SELECT * FROM releases WHERE game=?', b.id), before)
})
scenario(
  '卡死规则有独立并发上限和超时，等待期间另一款可提交且 SQLite 无写锁',
  async ({ db, a, b, compute }) => {
    a.deploy(make(a.id, '1.0.0', 'setInterval(()=>{},10000)'))
    b.deploy(make(b.id))
    const slow = release(db, a.id, '1.0.0')
    const ok = release(db, b.id, '1.0.0')
    const jobs = Array.from({ length: 4 }, () => assert.rejects(compute(slow), { code: 'RULE_UNAVAILABLE' }))
    await assert.rejects(compute(slow), { code: 'RULE_BUSY' })
    assert.equal(db.db.isTransaction, false)
    assert.deepEqual(await compute(ok), result('1.0.0'))
    await Promise.all(jobs)
    assert.deepEqual(await compute(ok), result('1.0.0'))
  },
)
test('异常进程、坏输出与越界结果不会进入数据库', async () => {
  for (const worker of ['throw Error()', 'console.log("bad")', 'console.log("x".repeat(2200000))']) {
    await assert.rejects(execute(worker, input), { code: 'RULE_UNAVAILABLE' })
  }
})
test('本地规则进程无平台环境、文件读写和派生进程权限', async () => {
  const worker = `if(process.env.NAN_DB||process.env.PATH||process.permission.has("fs.read")||process.permission.has("fs.write")||process.permission.has("child"))throw Error()
   console.log(JSON.stringify({state:Object.keys(globalThis.nanInput),views:[{},{}],out:{}}))`
  assert.deepEqual((await execute(worker, input)).state, ['op', 'seats'])
})

// Large, changing frames use the same stream, but the DB wins after an aborted
// transaction. Neither a second match nor a recycled child can inherit a state.
scenario('实时进程按对局复用，状态不一致、暂停和重启均以数据库为准', async ({ db, a }) => {
  const src = `
    globalThis.nanFrame = ({state}) => {
      state.tick++
      return {state,views:[{}, {tick:state.tick,value:state.payload[0]}],out:{}}
    }
  `
  const pkg = make(a.id, '1.0.0', src)
  pkg.contract.realtime = 1
  a.deploy(pkg)
  const query = db.one
  let reads = 0
  db.one = (sql, ...args) => {
    if (sql.includes('SELECT worker FROM engines')) reads++
    return query(sql, ...args)
  }
  const tx = createRuntime(db, { timeout: 2500 })
  const step = (match, state) =>
    tx((compute) =>
      compute(
        pkg.manifest,
        {
          op: 'frame',
          seats: [1],
          now: 1000,
          inputs: [],
          state: null,
        },
        match,
        JSON.stringify(state),
      ),
    )
  try {
    const base = { tick: 0, payload: 'a'.repeat(48000) }
    const first = await step('one', base)
    const second = await step('one', structuredClone(first.state))
    assert.equal(second.state.tick, 2)
    assert.equal(reads, 1)
    const other = await step('two', { ...base, payload: 'b'.repeat(48000) })
    assert.deepEqual(other.views[1], { tick: 1, value: 'b' })
    assert.equal(reads, 2)
    const retry = await step('one', base)
    assert.deepEqual(retry.state, first.state)
    retry.state.payload = 'z'.repeat(48000)
    assert.equal((await step('one', retry.state)).views[1].value, 'z')
    db.run('UPDATE engines SET paused=1 WHERE game=?', a.id)
    await assert.rejects(step('one', base), { code: 'RULE_UNAVAILABLE' })
    db.run('UPDATE engines SET paused=0 WHERE game=?', a.id)
    tx.release('one')
    assert.deepEqual((await step('one', second.state)).views[1], {
      tick: 3,
      value: 'a',
    })
    assert.equal(reads, 3)
  } finally {
    tx.close()
    db.one = query
  }
})
