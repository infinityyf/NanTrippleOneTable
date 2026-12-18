import { platform } from './app.js'
import { root } from './db.js'
const app = platform({
  releaseLink: root.startsWith('/opt/nan-table/releases/') ? '/opt/nan-table/current' : undefined,
  port: Number(process.env.PORT || 4310),
  gamePort: Number(process.env.GAME_PORT || 4311),
  origin: process.env.NAN_ORIGIN,
  feedback: process.env.NAN_FEEDBACK_DB
    ? { path: process.env.NAN_FEEDBACK_DB, motion: process.env.NAN_FEEDBACK_MOTION === '1' }
    : undefined,
  gameOrigin: process.env.NAN_GAME_ORIGIN,
  logs: { logger: { stdout: process.env.NAN_LOG_STDOUT !== '0' } },
})
process.on('uncaughtException', (err) => {
  app.logger.error('system', 'uncaught_exception', {
    scope: 'ops',
    code: err?.code ?? 'UNCAUGHT',
    msg: err?.message || 'uncaught exception',
    meta: { error: err },
  })
  process.exit(1)
})
process.on('unhandledRejection', (reason) => {
  const err = reason instanceof Error ? reason : new Error(String(reason))
  app.logger.error('system', 'unhandled_rejection', {
    scope: 'ops',
    code: err?.code ?? 'UNHANDLED_REJECTION',
    msg: err.message || 'unhandled rejection',
    meta: { error: err },
  })
  process.exit(1)
})
try {
  await app.start()
  console.log('NanTrippleOne · ' + app.origin + '  |  games ' + app.gameOrigin)
} catch (e) {
  app.logger.error('system', 'start_failed', {
    scope: 'ops',
    code: e?.code ?? 'START_FAILED',
    msg: e?.message || 'start failed',
    meta: { error: e },
  })
  await app.close()
  throw e
}
for (const sig of ['SIGINT', 'SIGTERM'])
  process.once(sig, async () => {
    await app.close()
    process.exit(0)
  })
