import { join, dirname } from 'node:path'
import { backup } from 'node:sqlite'
import { existsSync, readFileSync } from 'node:fs'
import { openStore } from '../server/db.js'
import { stageWeb } from '../server/catalog.js'
import { bind, installSigned, loadPacket } from '../server/packages.js'
import { advance, plan, transition, record, siteMaintenance, cancelGamePlan } from '../server/operations.js'
import { bindLogKey, revokeLogKey, listLogKeys, setLogOverride, clearLogOverride } from '../server/logs.js'
import { verifyRelease } from '../server/preflight.js'
const [op, id, ver, arg1, arg2, arg3] = process.argv.slice(2)
const reviewed = process.argv.includes('--reviewed')
const emit = (x) => console.log(JSON.stringify(x, null, 2))
const db = openStore()
try {
  if (['site-schedule', 'site-cancel', 'site-finish'].includes(op)) {
    if (!reviewed) throw Error('平台维护需要所有者专门审核 --reviewed')
    emit(siteMaintenance(db, op.slice(5), id))
  } else if (op === 'cancel-game-plan') {
    if (!reviewed) throw Error('取消任务需要明确 --reviewed')
    db.transaction(() => cancelGamePlan(db, id, 'CANCELED'))
  } else if (op === 'stage' || op === 'install') {
    const version = installSigned(
      db,
      id,
      loadPacket(ver),
      readFileSync(arg1, 'utf8').trim(),
      join(dirname(ver), 'resources'),
    )
    emit({ staged: version, ...plan(db, id) })
  } else if (op === 'verify') {
    emit(await verifyRelease(db, id, ver, { attest: reviewed }))
  } else if (op === 'plan' || op === 'status') {
    emit({
      ...plan(db, id),
      events: db.all('SELECT * FROM deployment_events WHERE game=? ORDER BY seq DESC LIMIT 12', id),
    })
  } else if (['maintain', 'promote', 'rollback', 'offline'].includes(op)) {
    const version = ver === '-' ? null : ver
    const revision = Number(arg1)
    const seconds = op === 'maintain' ? Number(arg2) : 0
    const notice = op === 'maintain' && !arg3?.startsWith('--') ? arg3 || '' : ''
    const request = process.argv.find((a) => a.startsWith('--request='))?.slice(10)
    const retry = request && db.one('SELECT 1 FROM deployment_events WHERE game=? AND request=?', id, request)
    if (!retry && version && op !== 'offline') await verifyRelease(db, id, version, { attest: reviewed })
    emit(transition(db, id, op, { version, revision, seconds, notice, request, reviewed }))
    if (op === 'maintain' && !seconds) advance(db, Date.now(), 32, id)
  } else if (op === 'backup') {
    if (!id || existsSync(id)) throw Error('请指定尚不存在的备份文件名')
    await backup(db.db, id)
    console.log('完成备份 ' + id)
  } else if (op === 'list') {
    console.table(db.all('SELECT game,version,active FROM releases'))
  } else if (op === 'log-bind') {
    if (!id || !ver) throw Error('用法: node tools/admin.js log-bind <gameId> <public.pem>')
    emit(bindLogKey(db, id, readFileSync(ver, 'utf8')))
  } else if (op === 'log-revoke') {
    if (!id) throw Error('用法: node tools/admin.js log-revoke <gameId>')
    emit(revokeLogKey(db, id))
  } else if (op === 'log-keys') {
    console.table(listLogKeys(db))
  } else if (op === 'log-level') {
    if (!id || !ver) throw Error('用法: node tools/admin.js log-level <gameId> <info|warn|clear> [minutes]')
    if (ver === 'clear') emit(clearLogOverride(db, id))
    else emit(setLogOverride(db, id, ver, arg1 ? Number(arg1) : 60))
  } else if (op === 'stage-web') {
    if (arg3 !== '--reviewed') throw Error('请先核对 main 上的 CI 网页候选及授权')
    const staged = stageWeb(db, id, ver, arg1, loadPacket(arg2))
    emit({ staged, ...plan(db, id) })
  } else
    db.transaction(() => {
      if (op === 'bind') bind(db, id, readFileSync(ver))
      else if (op === 'pause' || op === 'resume') {
        const n = db.run(
          'UPDATE engines SET paused=? WHERE game=? AND version=?',
          Number(op === 'pause'),
          id,
          ver,
        ).changes
        if (!n) throw Error('无对应版本')
        db.run('UPDATE game_ops SET revision=revision+1 WHERE game=?', id)
        record(db, id, op, { version: ver })
      } else
        throw Error(
          '请参阅 docs/game-updates.md。旧 activate / disable 已关闭，请使用 plan / maintain / promote / rollback / offline。',
        )
      console.log('操作成功 ' + op)
    })
} finally {
  db.db.close()
}
