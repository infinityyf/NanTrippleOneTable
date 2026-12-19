import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import {useTable} from './people.jsx'
import { Feedback } from './feedback.jsx'
import { Voice } from './voice.jsx'
import { call } from './api.js'
import { connectMatch, supportsMethod } from './network/match.js'
import { gamePage, useGameConfig } from './game-connection.js'
import { tabStore } from './tab-store.js'
const back = () => location.replace('/#room')
// After settlement only participants retain access to the table's roster.
const canSeePeople = (view) => view?.status === 'active' || (view?.status === 'finished' && !!view.me.seat)
export function Play({ matchId }) {
  const [view, setView] = useState(),
    [retry, setRetry] = useState(false),
    [status, setStatus] = useState('正在恢复对局…'),
    [notice, setNotice] = useState(''),
    [online, setOnline] = useState(false)
  const onlineRef = useRef(online)
  onlineRef.current = online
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
    matchRef = useRef(),
    latest = useRef(),
    controller = useRef(tabStore.get(matchId))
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
    latest.current = data
    setView(data)
    if (port.current) setStatus('')
    port.current?.postMessage({ type: 'view', view: data })
  }
  // Preserve the score screen until the room moves on. Hosts can end a
  // match from another tab while the remaining players are still inside it.
  useEffect(() => {
    if (view?.status === 'aborted') {
      tabStore.remove(matchId)
      tabStore.set('nanReleaseNote', '房主已中止本局，已返回房间')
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
    if (grant.controller) tabStore.set(matchId, grant.controller)
    await matchRef.current.refresh()
  }
  const { config, configure } = useGameConfig(setStatus)
  useEffect(() => {
    const match = connectMatch({
      matchId,
      controller: () => controller.current,
      onView: update,
      onOnline: setOnline,
      onPeople() {
        if (canSeePeople(latest.current)) peopleRef.current.reload(true)
      },
      onSettings: configure,
      onMode(mode) {
        setNotice(mode?.mode === 'draining'
          ? '维护前可继续至 ' + new Date(mode.deadline).toLocaleTimeString('zh-CN', { hour12: false }) + ' ' + mode.notice
          : '')
      },
      onExit(error) {
        tabStore.remove(matchId)
        if (!['UNAUTHORIZED', 'NO_MATCH'].includes(error.code)) tabStore.set('nanReleaseNote', error.message)
        port.current?.close()
        setView(null)
        if (error.code === 'ROOM_EXPIRED') location.replace('/#home')
        else back()
      },
      onFailure(error) {
        if (error.code) setStatus(error.message)
        else if (!latest.current) setStatus('正在重新连接游戏服务…')
      },
    })
    matchRef.current = match
    return () => {
      match.close()
      port.current?.close()
    }
  }, [matchId])
  const src = gamePage(view?.game, config)
  const safe = src && new URL(src).origin !== location.origin
  const remoteLevel =
    config?.logLevel === 'info' || (view?.gameId && config?.infoGames?.includes(view.gameId)) ? 'info' : 'warn'
  const remoteLevelRef = useRef(remoteLevel)
  remoteLevelRef.current = remoteLevel
  const logWindow = useRef([])
  // Listen before a warm iframe can send its first ready message.
  useLayoutEffect(() => {
    if (!safe) return
    const origin = new URL(src).origin
    setRetry(false)
    setStatus('正在加载游戏…')
    const slow = setTimeout(() => setStatus('游戏加载较慢，请稍候…'), 15000)
    const wait = setTimeout(() => {
      setStatus('仍在等待游戏响应，可以继续等待或重试。')
      setRetry(true)
    }, 30000)
    const timeout = setTimeout(() => {
      setStatus('游戏长时间未响应，请检查网络或返回房间。')
      call(
        'logs/client',
        {
          source: 'host',
          matchId,
          route: '/play',
          entries: [{ level: 'warn', kind: 'sdk', code: 'IFRAME_TIMEOUT', message: '游戏页面握手超时' }],
        },
        { keepalive: true },
      ).catch(() => {})
    }, 60000)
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
      link.postMessage({ type: 'logConfig', config: { remoteLevel: remoteLevelRef.current } })
      link.postMessage({
        type: 'status',
        online: navigator.onLine && onlineRef.current,
      })
      if (voiceState.current) link.postMessage({ type: 'voice', state: voiceState.current })
      link.onmessage = async ({ data }) => {
        if (!data || typeof data.id !== 'string' || link !== port.current) return
        const { id, method, body } = data
        if (method === 'log') {
          const now = Date.now()
          const hits = logWindow.current.filter((t) => now - t < 60000)
          if (hits.length >= 15 || !body || typeof body !== 'object') {
            logWindow.current = hits
            return link.postMessage({ type: 'reply', id, result: { ok: false } })
          }
          const level = ['info', 'warn', 'error'].includes(body.level) ? body.level : 'error'
          if (level === 'info' && remoteLevelRef.current !== 'info')
            return link.postMessage({ type: 'reply', id, result: { ok: false } })
          hits.push(now)
          logWindow.current = hits
          const kind = ['error', 'unhandledrejection', 'sdk', 'network', 'render', 'custom'].includes(body.kind)
            ? body.kind
            : 'custom'
          const message = String(body.message || 'Client log').trim().slice(0, 300)
          const entry = {
            level,
            kind,
            message: message || 'Client log',
            ...(typeof body.event === 'string' && /^[a-zA-Z0-9_.-]{1,48}$/.test(body.event)
              ? { event: body.event }
              : {}),
            ...(typeof body.code === 'string' && /^[A-Z0-9_.-]{1,48}$/.test(body.code)
              ? { code: body.code }
              : {}),
            ...(typeof body.stack === 'string' && body.stack ? { stack: body.stack.slice(0, 1500) } : {}),
            ...(body.detail && typeof body.detail === 'object' ? { detail: body.detail } : {}),
          }
          call('logs/client', { source: 'game', matchId, route: '/play', entries: [entry] }, { keepalive: true })
            .then(() => {
              if (link === port.current) link.postMessage({ type: 'reply', id, result: { ok: true } })
            })
            .catch(() => {
              if (link === port.current) link.postMessage({ type: 'reply', id, result: { ok: false } })
            })
          return
        }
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
          if (!supportsMethod(method)) return
          const result = await matchRef.current.request(method, body)
          if (link === port.current) link.postMessage({ type: 'reply', id, result })
        } catch (e) {
          link.postMessage({
            type: 'reply',
            id,
            error: { code: e.code ?? 'NETWORK', message: e.message, fields: e.fields },
          })
          if (method !== 'view' && method !== 'input') matchRef.current.refresh()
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
  useEffect(() => {
    port.current?.postMessage({ type: 'logConfig', config: { remoteLevel } })
  }, [remoteLevel])
  return (
    <main class="play">
      <header>
        <button onClick={back}>返回房间</button>
        <button onClick={() => location.replace('/#hop')}>换房</button>
        <div class="match-title">
          <b>{view?.game.name}</b>
          {view && !online && <span class="network-hint" role="status">重连中</span>}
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
        {config?.voice &&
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
      <Feedback matchId={matchId} game={view?.game} version={view?.version} />
    </main>
  )
}
