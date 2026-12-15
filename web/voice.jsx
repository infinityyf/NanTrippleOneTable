import { useEffect, useRef, useState } from 'preact/hooks'
import { Conversation, idle } from './voice.js'

export function Voice({ matchId, controller, bridge, report, online }) {
  const service = useRef()
  const [panel, setPanel] = useState(false)
  const [device, setDevice] = useState('')
  const [{ state, mode, devices, note, level, busy }, set] = useState({
    state: idle,
    mode: 'mute',
    devices: [],
    level: 0,
  })
  const update = (patch) => set((s) => ({ ...s, ...patch }))
  const exit = () => {
    service.current?.close()
    service.current = null
    setPanel(false)
  }
  useEffect(() => {
    bridge.current = () => setPanel(true)
    const hide = () => {
      if (document.hidden) service.current?.silence()
      else service.current?.ctx?.resume().catch(() => {})
    }
    const release = () => service.current?.mode === 'hold' && service.current.talk(false)
    window.addEventListener('pagehide', exit)
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('blur', release)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('blur', release)
      window.removeEventListener('pagehide', exit)
      bridge.current = null
      exit()
    }
  }, [matchId, controller])
  useEffect(() => {
    if (!online) service.current?.silence('对局重连中，已静音')
  }, [online])
  function join() {
    service.current ??= new Conversation(matchId, controller, report, update)
    service.current.listen()
  }
  function start(next) {
    service.current?.microphone(next, device)
    if (next !== 'trial') setPanel(false)
  }
  const hold = (value) => service.current?.talk(value)
  const stop = () => service.current?.silence()
  const ready = state.status === 'ready'
  const label = busy
    ? '频道忙'
    : state.transmitting
      ? '发言中'
      : ready
        ? !state.canSpeak
          ? '只听'
          : state.receiving
            ? '收听中'
            : '已加入'
        : state.status === 'retry'
          ? '重连中'
          : '语音'
  return (
    <div class="voice">
      {mode === 'hold' && (
        <button
          class={'ptt ' + (state.transmitting ? 'speaking' : '')}
          disabled={!online}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => {
            if (e.button === 0) {
              e.currentTarget.setPointerCapture(e.pointerId)
              hold(true)
            }
          }}
          onLostPointerCapture={() => hold(false)}
          onPointerUp={() => hold(false)}
          onPointerCancel={() => hold(false)}
          onKeyDown={(e) => {
            if (e.code === 'Space') {
              e.preventDefault()
              if (!e.repeat) hold(true)
            }
          }}
          onKeyUp={(e) => {
            if (e.code === 'Space') {
              e.preventDefault()
              hold(false)
            }
          }}
          onBlur={() => hold(false)}
        >
          按住说话
        </button>
      )}
      {mode !== 'mute' && <button onClick={stop}>{mode === 'pending' ? '取消' : '静音'}</button>}
      <button
        class={'voice-toggle ' + (state.transmitting ? 'speaking' : '')}
        aria-expanded={panel}
        aria-label="语音设置"
        onClick={() => setPanel(!panel)}
      >
        <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7">
          <rect x="7" y="1" width="6" height="11" rx="3" />
          <path d="M4 8v1a6 6 0 0 0 12 0V8m-6 7v4m-4 0h8" />
        </svg>
        {label}
      </button>
      {panel && (
        <section class="voice-panel" role="dialog" aria-label="对局语音">
          <div>
            <strong>对局语音</strong>
            <button onClick={() => setPanel(false)}>收起</button>
          </div>
          <p>由大厅转发，不录音。加入后默认只听，试麦或开麦时才请求权限。</p>
          {state.status === 'off' && (
            <button disabled={!online} class="primary" onClick={join}>
              加入收听
            </button>
          )}
          {state.status !== 'off' && (
            <>
              <p role="status">{state.status === 'connecting' ? '正在连接…' : note}</p>
              {ready && state.canSpeak && online && (
                <>
                  <select
                    aria-label="输入设备"
                    value={device}
                    onChange={(e) => {
                      stop()
                      setDevice(e.target.value)
                    }}
                  >
                    <option value="">系统默认麦克风</option>
                    {devices
                      .filter((d) => d.deviceId && d.deviceId !== 'default')
                      .map((d, i) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || '麦克风 ' + (i + 1)}
                        </option>
                      ))}
                  </select>
                  <div>
                    <button onClick={() => start('trial')}>本地试麦</button>
                    <meter min="0" max="1" value={level} aria-label="麦克风音量" />
                  </div>
                  <div>
                    <button onClick={() => start('hold')}>启用按住说话</button>
                    <button class="primary" onClick={() => start('open')}>
                      持续发言
                    </button>
                  </div>
                </>
              )}
              <button onClick={exit}>退出语音</button>
            </>
          )}
        </section>
      )}
    </div>
  )
}
