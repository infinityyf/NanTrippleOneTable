import { useEffect, useRef, useState } from 'preact/hooks'
import {useTable} from './people.jsx'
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
// After settlement only participants retain access to the table's roster.
const canSeePeople = (view) => view?.status === 'active' || (view?.status === 'finished' && !!view.me.seat)
export function Play({ matchId }) {
  const [view, setView] = useState(),
    [enabled, setEnabled] = useState(false),
    [config, setConfig] = useState(),
    [retry, setRetry] = useState(false),
    [status, setStatus] = useState('正在恢复对局…'),
    [notice, setNotice] = useState(''),
    [online, setOnline] = useState(false)
  const table = useTable(matchId, canSeePeople(view))
  const peopleRef=useRef()
  peopleRef.current=table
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
    pushed = useRef(0),
    subscribed = useRef(false),
    fallback = useRef(),
    windowSeen = useRef(-1),
    controller = useRef(sessionStorage.getItem(matchId))
  const activeController=view?.canAct && view.status==='active'?controller.current:null
  useEffect(()=>{
    if(!activeController)return
    let running=false
    const send=event=>call('matches/time',{matchId,controller:activeController,event},{keepalive:event==='stop'}).catch(()=>{})
    const pause = () => {
      // Finishing or losing control already stops the server-side clock.
      if (running && latest.current?.canAct && navigator.onLine) send('stop')
      running = false
    }
    const resume=()=>{
      if(document.hidden||!navigator.onLine)return pause()
      if(!running){running=true;send('start')}
    }
    const events=[[document,'freeze',pause],[document,'resume',resume],[document,'visibilitychange',resume],[window,'offline',pause],[window,'online',resume],[window,'pagehide',pause],[window,'pageshow',resume]]
    for(const [node,key,fn] of events)node.addEventListener(key,fn)
    resume()
    const timer=setInterval(()=>{if(running&&!document.hidden)send('pulse')},15000)
    return ()=>{clearInterval(timer);for(const [node,key,fn] of events)node.removeEventListener(key,fn);pause()}
  },[matchId,activeController])
  function update(data) {
    if (data.window < windowSeen.current) return
    windowSeen.current = data.window
    latest.current = data
    setView(data)
    if (port.current) setStatus('')
    port.current?.postMessage({ type: 'view', view: data })
  }
  // Preserve the score screen until the room moves on. Hosts can end a
  // match from another tab while the remaining players are still inside it.
  useEffect(() => {
    if (view?.status === 'aborted') {
      sessionStorage.removeItem(matchId)
      sessionStorage.setItem('nanReleaseNote', '房主已中止本局，已返回房间')
      back()
      return
    }
    if (view?.status !== 'finished') return
    let stale = false
    call('state')
      .then(({ room }) => {
        if (stale || room?.id !== view.roomId) return
        if (room.matchId || room.game?.id !== view.gameId || room.game?.version !== view.version) back()
      })
      .catch(() => {}) // A later sync or visibility change will check again.
    return () => {
      stale = true
    }
  }, [view])
  async function claim() {
    const grant = await call('matches/claim', { matchId })
    controller.current = grant.controller
    if (grant.controller) sessionStorage.setItem(matchId, grant.controller)
    await refresh.current()
  }
  useEffect(() => {
    const pending = new Map()
    let watched,
      push = false
    const watch = (game) => {
      if (
        (push || game?.realtime === 1) &&
        watched !== controller.current &&
        stop.send({ type: 'watch', controller: controller.current, ...(push ? { push: 1 } : {}) })
      ) {
        watched = controller.current
        subscribed.current = false
      }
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
        stop.timeout(),
      )
      pending.set(commandId, { link, id, timer })
    }
    let checkMode = true,
      retryConfig,
      recovering = false, recoveryAbort
    let current = 0,
      closed = false
    refresh.current = async (explicit = false,signal) => {
      const request = ++current
      const before = pushed.current
      try {
        const data = await call('matches/view', { matchId, controller: controller.current },{signal})
        if (closed) return
        watch(data.game)
        // A new push can revoke control or change a private view without
        // advancing window. A slower HTTP response must not undo it.
        if (data.window > windowSeen.current || (before === pushed.current && request === current))
          update(data)
        if (navigator.onLine && !subscribed.current && !data.game.realtime) setOnline(true)
        if (!latest.current || checkMode) {
          checkMode = false
          call('games/status')
            .then((info) => {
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
            })
            .catch(() => {})
        }
        return latest.current
      } catch (e) {
        if (request !== current || closed || pushed.current !== before) {
          if (explicit && !latest.current) throw e
          return latest.current
        }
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
        } else {
          if (!subscribed.current) setOnline(false)
          setStatus(e.message)
        }
        if (explicit) throw e
      }
    }
    async function configure(delay = 500) {
      try {
        const res = await fetch('/config.json', { signal: AbortSignal.timeout(6000) })
        if (!res.ok) throw Error()
        const config = await res.json()
        if (closed) return
        setEnabled(!!config.voice)
        setConfig(config)
      } catch {
        if (!closed) {
          setStatus('正在重新连接游戏服务…')
          retryConfig = setTimeout(() => configure(Math.min(delay * 2, 8000)), delay)
        }
      }
    }
    const stop = subscribe(
      (e) => {
        if (closed) return
        if (e?.type === 'people' || e?.type === 'resume') {
          if (canSeePeople(latest.current)) peopleRef.current.reload(true)
          if (e.type === 'people') return
        }
        if(e?.type==='resume'){
          recoveryAbort?.abort()
          // A healthy push channel still needs one authoritative catch-up:
          // a frozen tab might have missed the last round or a seat takeover.
          e=undefined
          recovering=false
        }
        if (e?.type === 'snapshot') {
          if (e.view.window < windowSeen.current) return
          subscribed.current = true
          pushed.current++
          setOnline(true)
          return update(e.view)
        }
        if (e?.type === 'inputAck') return finish(e.commandId, e.result, e.error)
        if (e?.push === 1) {
          if (!push) watched = undefined
          push = true
          watch(latest.current?.game)
          return
        }
        if (e?.recover) {
          watched = undefined
          subscribed.current = false
        }
        if (e?.type === 'catalog' || !e?.type) checkMode = true
        if (!e?.type) {
          if (recovering) return
          recovering = true
          const abort=recoveryAbort=new AbortController()
          return refresh.current(false,AbortSignal.any([abort.signal,AbortSignal.timeout(8000)])).finally(() => {
            if(abort===recoveryAbort)recovering = false
          })
        }
        refresh.current()
      },
      (value) => {
        if (value) {
          checkMode = true
          // The first sync negotiates push; wait for it on reconnect too.
        } else {
          watched = undefined
          push = subscribed.current = false
          for (const id of pending.keys()) finish(id)
        }
        if(!value || !latest.current?.game.realtime)setOnline(value)
      },
      matchId,
    )
    configure()
    refresh.current()
    return () => {
      closed = true
      clearTimeout(retryConfig)
      clearTimeout(fallback.current)
      for (const id of pending.keys()) finish(id)
      stop()
      port.current?.close()
    }
  }, [matchId])
  // Chrome partitions the HTTP cache by site. Keep per-release origins below a stable local game site.
  const url = config?.gameOrigin
  const prefix = config?.bundlePrefix === 'b-' ? 'b-' : ''
  const localSite =
    view?.game.resourceFormat === 1 && url && new URL(url).hostname === 'localhost'
      ? 'game-' + view.game.id + '.'
      : ''
  const src =
    view && url
      ? view.game.bundleId
        ? url.replace('://', '://' + prefix + view.game.bundleId + '.' + localSite) + '/index.html'
        : view.game.entry || null
      : null
  const safe = src && new URL(src).origin !== location.origin
  const latest = useRef()
  latest.current = view
  useEffect(() => {
    if (!safe) return
    const origin = new URL(src).origin
    setRetry(false)
    setStatus('正在加载游戏…')
    const slow = setTimeout(() => setStatus('游戏加载较慢，请稍候…'), 15000)
    const wait = setTimeout(() => {
      setStatus('仍在等待游戏响应，可以继续等待或重试。')
      setRetry(true)
    }, 30000)
    const timeout = setTimeout(() => setStatus('游戏长时间未响应，请检查网络或返回房间。'), 60000)
    function clearLoading() {
      clearTimeout(slow)
      clearTimeout(wait)
      clearTimeout(timeout)
    }
    const hello = (e) => {
      if (
        e.source !== frame.current?.contentWindow ||
        e.origin !== origin ||
        e.data?.type !== 'nan.ready' ||
        e.data.sdk !== 1
      )
        return
      clearLoading()
      setRetry(false)
      setStatus('')
      port.current?.close()
      const channel = new MessageChannel()
      const link = channel.port1
      port.current = link
      e.source.postMessage({ type: 'nan.connect', sdk: 1 }, origin, [channel.port2])
      link.postMessage({ type: 'view', view: latest.current })
      link.postMessage({
        type: 'status',
        online: navigator.onLine && (subscribed.current || !latest.current.game.realtime),
      })
      if (voiceState.current) link.postMessage({ type: 'voice', state: voiceState.current })
      link.onmessage = async ({ data }) => {
        if (!data || typeof data.id !== 'string' || link !== port.current) return
        const { id, method, body } = data
        if(method==='openPlayer'||method==='getAvatar'){
          const seat=body?.seat
          const player=latest.current?.players.find(p=>p.seat===seat&&!p.bot)
          let result
          if(method==='openPlayer'){
            if(player)peopleRef.current.open(seat)
            result={ok:!!player}
          }else{
            try{result={png:player?await peopleRef.current.portrait(seat):null}}catch{result={png:null}}
          }
          if(link===port.current)link.postMessage({type:'reply',id,result})
          return
        }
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
          const before = pushed.current
          const result = method === 'view' ? await refresh.current(true) : await call(ops[method], request)
          if (link !== port.current) return
          link.postMessage({ type: 'reply', id, result })
          if (method === 'act') {
            clearTimeout(fallback.current)
            const missing = () => windowSeen.current < result.window || before === pushed.current
            if (!subscribed.current) refresh.current()
            else if (missing())
              fallback.current = setTimeout(() => {
                if (link === port.current && missing()) refresh.current()
              }, 350)
          }
        } catch (e) {
          link.postMessage({
            type: 'reply',
            id,
            error: { code: e.code ?? 'NETWORK', message: e.message, fields: e.fields },
          })
          if (method !== 'view') refresh.current()
        }
      }
    }
    window.addEventListener('message', hello)
    return () => {
      clearLoading()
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
        <button onClick={() => location.replace('/#hop')}>换房</button>
        <div class="match-title">
          <b>{view?.game.name}</b>
          {view && <span class="game-version">v{view.version}</span>}
        </div>
        <span>
          {!online ? '重连中…' : view?.me.seat ? view.me.name + ' · ' + view.me.seat + ' 号位' : '旁观'}
        </span>
        {view?.status === 'active' && view.me.seat && !view.canAct && (
          <button class="primary" onClick={() => claim().catch((e) => setStatus(e.message))}>
            接管座位
          </button>
        )}
        {view && table.button}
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
        {notice && <div class="maintenance" role="status">{notice}</div>}
      </header>
      {table.dialog}
      {!!status && (
        <div class="load" role="status">
          {status}
          {retry && <button onClick={() => location.reload()}>重新加载游戏</button>}
        </div>
      )}
      {safe && (
        <iframe
          ref={frame}
          inert={table.dialog ? true : undefined}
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
