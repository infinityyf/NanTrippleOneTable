import { IDLE_MS } from './rooms.js'
import { playBot as defaultBot } from './matches.js'

// A persisted ticket is consumed once. Never hold SQLite locks during a worker call.
// Bound both process fan-out and polling. A broken strategy backs off independently.
export function scheduleBots(db, transact, batch, logger, playBot = defaultBot) {
  const busy = new Map()
  // A game has four rule slots. Keep at least two available for interactive requests.
  const perGame = new Map()
  const run = async (job) => {
    let notify
    try {
      await transact((compute) => {
        notify = batch()
        playBot({ db, compute, notify, now: Date.now() }, job)
      })
      notify.flush()
    } catch (e) {
      if (e.code === 'ROOM_EXPIRED') return
      const delay = Math.min(30000, 500 * 2 ** Math.min(6, job.failures))
      const result = db.run(
        'UPDATE match_bots SET failures=failures+1,due=? WHERE match=? AND seat=? AND ticket=?',
        Date.now() + delay,
        job.match,
        job.seat,
        job.ticket,
      )
      if (result.changes && !job.failures) {
        if (logger) {
          logger.warn('bot', 'bot_paused', {
            scope: 'game',
            gameId: job.game,
            version: job.version,
            matchId: job.match,
            op: 'bot',
            code: e.code ?? 'RULE_UNAVAILABLE',
            msg: '机器人执行失败，进入退避重试',
            meta: { seat: job.seat },
          })
        } else console.warn('bot paused', job.game, e.code ?? 'RULE_UNAVAILABLE')
      }
    }
  }
  const tick = () => {
    if (busy.size >= 8) return
    const due = db.all(
      'SELECT b.match,b.seat,b.ticket,b.failures,m.game,m.version FROM match_bots b JOIN matches m ON b.match=m.id JOIN rooms r ON r.id=m.room WHERE b.due<=? AND r.last_activity>? ORDER BY b.due LIMIT 128',
      Date.now(),
      Date.now() - IDLE_MS,
    )
    for (const job of due) {
      const active = perGame.get(job.game) ?? 0
      if (busy.has(job.match) || active >= 2) continue
      perGame.set(job.game, active + 1)
      busy.set(
        job.match,
        run(job)
          .catch((err) => {
            if (logger) {
              logger.warn('bot', 'bot_retry_error', {
                scope: 'game',
                gameId: job.game,
                version: job.version,
                matchId: job.match,
                code: err?.code ?? 'BOT_RETRY',
                msg: '机器人重试状态写回失败',
              })
            } else console.warn('bot retry could not be saved', job.game)
          })
          .finally(() => {
            busy.delete(job.match)
            const left = perGame.get(job.game) - 1
            if (left) perGame.set(job.game, left)
            else perGame.delete(job.game)
          }),
      )
      if (busy.size >= 8) break
    }
  }
  const timer = setInterval(tick, 60).unref()
  return async () => {
    clearInterval(timer)
    await Promise.allSettled(busy.values())
  }
}
