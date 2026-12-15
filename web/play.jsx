import { useEffect, useRef, useState } from 'preact/hooks'
import { Voice } from './voice.jsx'
import { call, subscribe } from './api.js'
const back = () => location.replace('/#room')
const ops = {
  act: 'matches/act',
  view: 'matches/view',
  receipt: 'matches/receipt',
  read: 'saves/read',
  write: 'saves/write',
  list: 'saves/list',
  remove: 'saves/delete',
}
const withController = new Set(['act', 'view', 'write', 'remove'])
export function Play({ matchId }) {
  const [view, setView] = useState(),
    [enabled, setEnabled] = useState(false),
    [url, setURL] = useState(),
    [status, setStatus] = useState('正在恢复对局…'),
    [notice, setNotice] = useState(''),
    [online, setOnline] = useState(false)
  const bridge = useRef(),
    voiceState = useRef()
  function report(state) {
    voiceState.current = state
    port.current?.postMessage({ type: 'voice', state })
  }
  const frame = useRef(),
    port = useRef(),
    refresh = useRef(),
    stream = useRef(),
    windowSeen = useRef(-1),
    controller = useRef(sessionStorage.getItem(matchId))
  function update(data) {
    if (data.window < windowSeen.current) return
    windowSeen.current = data.window
    setView(data)
    if (port.current) setStatus('')
    port.current?.postMessage({ type: 'view', view: data })
  }
  async function claim() {
    const grant = await call('matches/claim', { matchId })
    controller.current = grant.controller
    if (grant.controller) sessionStorage.setItem(matchId, grant.controller)
    await refresh.current()
  }
  useEffect(() => {
    const pending = new Map()
    let watched
    const watch = (game) => {
      if (
        game?.realtime === 1 &&
        watched !== controller.current &&
        stop.send({ type: 'watch', controller: controller.current })
      )
        watched = controller.current
    }
    function finish(commandId, result, error = { code: 'NETWORK', message: '实时连接已中断' }) {
      const task = pending.get(commandId)
      if (!task) return
      pending.delete(commandId)
      clearTimeout(task.timer)
      task.link.postMessage({ type: 'reply', id: task.id, ...(result ? { result } : { error }) })
    }
    stream.current = (link, id, body) => {
      const { commandId, action } = body
      if (
        !latest.current?.canAct ||
        !latest.current?.game.realtime ||
        !controller.current ||
        pending.has(commandId) ||
        pending.size >= 24
      )
        throw Object.assign(Error('请检查控制权与待确认操作'), { code: 'BUSY' })
      watch(latest.current.game)
      if (!stop.send({ type: 'input', commandId, action, controller: controller.current }))
        throw Error('实时连接不可用')
      const timer = setTimeout(
        () => finish(commandId, null, { code: 'TIMEOUT', message: '实时确认超时' }),
        450,
      )
      pending.set(commandId, { link, id, timer })
    }
    let checkMode = true
    let current = 0,
      closed = false
    refresh.current = async () => {
      const request = ++current
      try {
        const data = await call('matches/view', { matchId, controller: controller.current })
        if (request !== current || closed) return
        watch(data.game)
        update(data)
        if (!latest.current || checkMode) {
          checkMode = false
          const info = await call('games/status').catch(() => null)
          if (info && !closed) {
            const mode = info.games.find((g) => g.id === data.gameId)
            setNotice(
              mode?.mode === 'draining'
                ? '维护前可继续至 ' +
                    new Date(mode.deadline).toLocaleTimeString('zh-CN', { hour12: false }) +
                    ' ' +
                    mode.notice
                : '',
            )
          }
        }
      } catch (e) {
        if (request !== current || closed) return
        if (
          ['ROOM_EXPIRED', 'GAME_MAINTENANCE', 'GAME_OFFLINE', 'MATCH_RELEASED', 'GAME_DRAINING'].includes(
            e.code,
          )
        ) {
          closed = true
          stop()
          for (const id of pending.keys()) finish(id, null, e)
          sessionStorage.removeItem(matchId)
          sessionStorage.setItem('nanReleaseNote', e.message)
          port.current?.close()
          setView(null)
          if (e.code === 'ROOM_EXPIRED') location.replace('/#home')
          else back()
        } else if (['UNAUTHORIZED', 'NO_MATCH'].includes(e.code)) {
          sessionStorage.removeItem(matchId)
          back()
        } else setStatus(e.message)
      }
    }
    fetch('/config.json')
      .then((r) => r.json())
      .then(async (config) => {
        await refresh.current()
        if (closed) return
        setEnabled(!!config.voice)
        setURL(config.gameOrigin)
      })
    const stop = subscribe(
      (e) => {
        if (closed) return
        if (e?.type === 'snapshot') return update(e.view)
        if (e?.type === 'inputAck') return finish(e.commandId, e.result, e.error)
        if (e?.type === 'catalog' || !e?.type) checkMode = true
        refresh.current()
      },
      (value) => {
        if (value) {
          checkMode = true
          watch(latest.current?.game)
        } else {
          watched = undefined
          for (const id of pending.keys()) finish(id)
        }
        setOnline(value)
      },
      matchId,
    )
    return () => {
      closed = true
      for (const id of pending.keys()) finish(id)
      stop()
      port.current?.close()
    }
  }, [matchId])
  // Chrome partitions the HTTP cache by site. Keep per-release origins below a stable local game site.
  const localSite =
    view?.game.resourceFormat === 1 && url && new URL(url).hostname === 'localhost'
      ? 'game-' + view.game.id + '.'
      : ''
  const src =
    view && url
      ? view.game.bundleId
        ? url.replace('://', '://' + view.game.bundleId + '.' + localSite) + '/index.html'
        : view.game.entry || null
      : null
  const safe = src && new URL(src).origin !== location.origin
  const latest = useRef()
  latest.current = view
  useEffect(() => {
    if (!safe) return
    const origin = new URL(src).origin
    const timer = setTimeout(() => setStatus('游戏响应超时，可刷新或返回房间'), 12000)
    const hello = (e) => {
      if (
        e.source !== frame.current?.contentWindow ||
        e.origin !== origin ||
        e.data?.type !== 'nan.ready' ||
        e.data.sdk !== 1
      )
        return
      clearTimeout(timer)
      setStatus('')
      port.current?.close()
      const channel = new MessageChannel()
      const link = channel.port1
      port.current = link
      e.source.postMessage({ type: 'nan.connect', sdk: 1 }, origin, [channel.port2])
      link.postMessage({ type: 'view', view: latest.current })
      link.postMessage({ type: 'status', online: navigator.onLine })
      if (voiceState.current) link.postMessage({ type: 'voice', state: voiceState.current })
      link.onmessage = async ({ data }) => {
        if (!data || typeof data.id !== 'string' || link !== port.current) return
        const { id, method, body } = data
        if (method === 'openVoice') {
          const ok = !!bridge.current
          if (ok) bridge.current()
          return link.postMessage({ type: 'reply', id, result: { ok } })
        }
        if (method === 'back') {
          link.postMessage({ type: 'reply', id, result: { ok: true } })
          back()
          return
        }
        try {
          if (method === 'input') return stream.current(link, id, body)
          if (!Object.hasOwn(ops, method)) return
          const request = { ...body, matchId }
          if (withController.has(method)) request.controller = controller.current
          const result = await call(ops[method], request)
          link.postMessage({ type: 'reply', id, result })
          if (method === 'act' || method === 'view') refresh.current()
        } catch (e) {
          link.postMessage({
            type: 'reply',
            id,
            error: { code: e.code ?? 'NETWORK', message: e.message, fields: e.fields },
          })
          refresh.current()
        }
      }
    }
    window.addEventListener('message', hello)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('message', hello)
      port.current?.close()
    }
  }, [src])
  useEffect(() => {
    port.current?.postMessage({ type: 'status', online })
  }, [online])
  return (
    <main class="play">
      <header>
        <button onClick={back}>返回房间</button>
        <b>{notice || view?.game.name}</b>
        <span>
          {!online ? '重连中…' : view?.me.seat ? view.me.name + ' · ' + view.me.seat + ' 号位' : '旁观'}
        </span>
        {view?.status === 'active' && view.me.seat && !view.canAct && (
          <button class="primary" onClick={() => claim().catch((e) => setStatus(e.message))}>
            接管座位
          </button>
        )}
        {enabled &&
          view?.game.voice === 1 &&
          view.me.seat &&
          controller.current &&
          (view.canAct || view.status !== 'active') && (
            <Voice
              matchId={matchId}
              controller={controller.current}
              online={online}
              bridge={bridge}
              report={report}
            />
          )}
      </header>
      {!!status && <div class="load">{status}</div>}
      {safe && (
        <iframe
          ref={frame}
          allow="microphone 'none'; camera 'none'"
          sandbox="allow-scripts allow-same-origin"
          referrerPolicy="no-referrer"
          title={view.game.name}
          src={src}
        />
      )}
    </main>
  )
}
