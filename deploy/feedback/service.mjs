import { spawnSync } from 'node:child_process'
import { availableParallelism, loadavg } from 'node:os'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { openFeedback } from '../../server/feedback-store.js'
import { feishu } from './feishu.mjs'

// This process is installed separately, has no HTTP listener and never opens the game DB.
export function cleanImage(input, duration = 0) {
  if (duration !== 0 && (!Number.isInteger(duration) || duration < 250 || duration > 5000)) return null
  const script = fileURLToPath(new URL('./image.py', import.meta.url))
  const run = spawnSync(
    process.env.NAN_FEEDBACK_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
    ['-I', '-B', script, String(duration)],
    {
      input,
      windowsHide: true,
      timeout: duration ? 22000 : 5000,
      maxBuffer: 262144,
      env: {
        PATH: process.env.PATH,
        NAN_FEEDBACK_FFMPEG: process.env.NAN_FEEDBACK_FFMPEG,
        ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}),
      },
    },
  )
  if (run.status === 2 && !run.error && !run.stderr.length) return null
  if (run.error || run.status !== 0 || !run.stdout.length) throw Error('image-worker')
  if (duration && run.stdout.toString('ascii', 4, 8) !== 'ftyp') throw Error('image-worker')
  return run.stdout
}
function reason(e) {
  return /^(?:api-\d+|http-\d+|lease|schema|configuration|destination|response|pagination|ambiguous-chat|budget|duplicate|image-worker)$/.test(
    e?.message,
  )
    ? e.message
    : 'unavailable'
}
export async function processOne(store, client, clean = cleanImage, now = Date.now) {
  const row = store.next(now())
  if (!row) return 'empty'
  try {
    await client.deliver(row, clean, store.reserve)
    return 'sent'
  } catch (e) {
    const code = reason(e)
    const delay = code === 'budget' ? 3600000 : Math.min(3600000, 30000 * 2 ** Math.min(8, row.attempts))
    if (code !== 'lease') row.retry(now() + delay, code)
    return code
  }
}
async function main(mode = 'run') {
  if (!['run', 'prepare', 'find-chat', 'status'].includes(mode)) throw Error('configuration')
  const client = mode === 'status' ? null : feishu()
  if (mode === 'find-chat') return console.log('NAN_FEEDBACK_CHAT_ID=' + (await client.findChat()))
  if (mode === 'prepare') {
    await client.prepare()
    return console.log('反馈表已就绪')
  }
  if (!process.env.NAN_FEEDBACK_DB) throw Error('configuration')
  const store = openFeedback(process.env.NAN_FEEDBACK_DB)
  try {
    if (mode === 'status') return console.log(JSON.stringify(store.stats()))
    let nextCleanup = 0
    for (;;) {
      if (Date.now() >= nextCleanup) {
        store.cleanup()
        nextCleanup = Date.now() + 3600000
      }
      if (loadavg()[0] > availableParallelism() * 0.85) {
        await wait(15000)
        continue
      }
      const status = await processOne(store, client)
      if (!['empty', 'sent'].includes(status)) console.error('feedback:', status)
      await wait(status === 'sent' ? 1200 : status === 'empty' ? 5000 : 15000)
    }
  } finally {
    store.close()
  }
}
if (import.meta.main)
  main(process.argv[2]).catch((e) => {
    console.error('feedback:', reason(e))
    process.exitCode = 1
  })
