import { call } from './http.js'
import { subscribe } from './socket.js'

const ops = {
  act: 'matches/act',
  view: 'matches/view',
  receipt: 'matches/receipt',
  read: 'saves/read',
  write: 'saves/write',
  list: 'saves/list',
  remove: 'saves/delete',
}
const withController = new Set(['act', 'write', 'remove'])
export const supportsMethod = method => typeof method === 'string' && (method === 'input' || Object.hasOwn(ops, method))
const terminal = new Set([
  'ROOM_EXPIRED', 'GAME_MAINTENANCE', 'GAME_OFFLINE', 'MATCH_RELEASED', 'GAME_DRAINING', 'UNAUTHORIZED', 'NO_MATCH',
])

// One transport per match. The iframe never receives a controller or selects
// the target match. Only idempotent view reads are retried, never actions.
export function connectMatch({
  matchId, controller, onView, onOnline, onPeople, onSettings, onMode, onExit, onFailure,
}, { http = call, listen = subscribe } = {}) {
  const pending = new Map()
  let watched, latest, fallback, recovery
  let push = false, subscribed = false, connectedOnce = false, closed = false
  let pushed = 0, current = 0, modeRequest = 0, checkMode = true
  const watch = () => stop.send({ type: 'watch', controller: controller(), ...(push ? { push: 1 } : {}) })

  function subscribeView(game) {
    if ((push || game?.realtime === 1) && watched !== controller() && watch()) {
      watched = controller()
      subscribed = false
    }
  }

  function finish(commandId, result, error) {
    const task = pending.get(commandId)
    if (!task) return
    pending.delete(commandId)
    clearTimeout(task.timer)
    if (error) task.reject(error)
    else task.resolve(result)
  }

  function failPending(error = { code: 'NETWORK', message: '实时连接已中断' }) {
    for (const id of pending.keys()) finish(id, null, error)
  }

  function input({ commandId, action }) {
    if (!latest?.canAct || !latest.game.realtime || !controller() || pending.has(commandId) || pending.size >= 24)
      throw Object.assign(Error('请检查控制权与待确认操作'), { code: 'BUSY' })
    subscribeView(latest.game)
    if (!stop.send({ type: 'input', commandId, action, controller: controller() })) throw Error('实时连接不可用')
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => finish(commandId, null, { code: 'TIMEOUT', message: '实时确认超时' }),
        stop.timeout(),
      )
      pending.set(commandId, { resolve, reject, timer })
    })
  }

  function readMode(gameId) {
    checkMode = false
    const id = ++modeRequest
    http('games/status').then(info => {
      if (!closed && modeRequest === id) onMode(info.games.find(game => game.id === gameId))
    }).catch(() => {})
  }

  async function refresh(explicit = false, cancel, verify) {
    if (closed) return
    const request = ++current
    const before = pushed
    const key = controller()
    try {
      const data = await http('matches/view', { matchId, controller: key }, { cancel })
      if (closed) return
      if (key !== controller()) return latest
      subscribeView(data.game)
      // A push can revoke control or change a private view at the same window.
      const currentRead = before === pushed && request === current
      if (!latest || data.window > latest.window || (currentRead && data.window === latest.window)) {
        latest = data
        onView(data)
        if (navigator.onLine && !subscribed && !data.game.realtime) onOnline(true)
      }
      if (checkMode) readMode(data.gameId)
      if (currentRead && push && subscribed) verify?.(() => !closed && push && subscribed && watch())
      return latest
    } catch (error) {
      if (request !== current || closed || pushed !== before) {
        if (explicit && !latest) throw error
        return latest
      }
      if (terminal.has(error.code)) {
        close(error)
        onExit(error)
      } else {
        if (!subscribed) onOnline(false)
        onFailure(error)
      }
      if (explicit) throw error
    }
  }

  function receive(event) {
    if (closed) return
    if (event?.type === 'people') return onPeople()
    if (event?.type === 'snapshot') {
      if (latest && event.view.window < latest.window) return
      subscribed = true
      pushed++
      if (navigator.onLine) onOnline(true)
      latest = event.view
      return onView(latest)
    }
    if (event?.type === 'inputAck') return finish(event.commandId, event.result, event.error)
    if (event?.push === 1) {
      if (!push) watched = undefined
      push = true
      subscribeView(latest?.game)
      return
    }
    if (event?.recover) {
      watched = undefined
      subscribed = false
    }
    if (event?.type === 'catalog' || event?.type === 'resume' || !event?.type) checkMode = true
    if (event?.type === 'resume') {
      onPeople()
      onSettings()
      recovery?.abort?.()
    } else if (event?.type) return refresh()
    else if (recovery) return
    const cancel = recovery = {}
    return refresh(false, cancel, event?.verify).finally(() => {
      if (cancel === recovery) recovery = undefined
    })
  }

  function connection(up) {
    if (up) {
      if (connectedOnce) {
        checkMode = true
        onSettings()
      }
      connectedOnce = true
      return
    }
    watched = undefined
    push = subscribed = false
    failPending()
    // Turn-based games can continue over HTTP after a live disconnect.
    if (!navigator.onLine || !latest || latest.game.realtime) onOnline(false)
  }

  async function request(method, body) {
    if (closed || !supportsMethod(method)) throw Error('对局连接不可用')
    if (method === 'input') return input(body)
    if (method === 'view') return refresh(true)
    const fields = { ...body, matchId }
    if (withController.has(method)) fields.controller = controller()
    const before = pushed
    const result = await http(ops[method], fields)
    if (method === 'act' && !closed) {
      clearTimeout(fallback)
      const missing = () => !latest || latest.window < result.window || before === pushed
      if (!subscribed) refresh()
      else if (missing()) {
        fallback = setTimeout(() => {
          if (missing()) refresh()
        }, 350)
      }
    }
    return result
  }

  function close(error) {
    if (closed) return
    closed = true
    clearTimeout(fallback)
    recovery?.abort?.()
    failPending(error)
    stop()
  }

  const stop = listen(receive, connection, matchId)
  refresh()
  return { refresh, request, close }
}
