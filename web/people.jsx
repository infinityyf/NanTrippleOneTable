import { useState, useRef, useEffect } from 'preact/hooks'
import { call, fetchData } from './api.js'
export function Icon({ i, size = 20 }) {
  return (
    <svg width={size} height={size} aria-hidden="true">
      <use href={__ICONS__ + '#' + i} />
    </svg>
  )
}
export const avatars = ['planet', 'sun', 'club', 'diamond', 'lightning', 'spade', 'leaf', 'heart']
export function Avatar({ p }) {
  const [failed, setFailed] = useState(null)
  if (p.portrait && failed !== p.portrait)
    return (
      <img
        class="avatar"
        src={'/avatars/' + p.portrait + '.png'}
        onError={() => setFailed(p.portrait)}
        alt=""
      />
    )
  return (
    <span class={'avatar a' + p.avatar}>
      <Icon i={avatars[p.avatar]} size={23} />
    </span>
  )
}
export function Person({ p, note, children }) {
  return (
    <div class="person">
      <Avatar p={p} />
      <div class="grow">
        <b>{p.name}</b>
        <small>{note ?? '@' + p.login}</small>
      </div>
      {children}
    </div>
  )
}
export function Modal({ title, close, children }) {
  const node = useRef()
  useEffect(() => {
    node.current.showModal()
  }, [])
  return (
    <dialog
      ref={node}
      onCancel={close}
      onClick={(e) => {
        if (e.target === node.current) close()
      }}
    >
      <article>
        <div class="line">
          <h2>{title}</h2>
          <button class="icon" aria-label="关闭" onClick={close}>
            <Icon i="x" />
          </button>
        </div>
        {children}
      </article>
    </dialog>
  )
}
export function FriendButtons({ status = 'none', send, busy = false }) {
  if (status === 'self') return null
  if (status === 'accepted' || status === 'outgoing')
    return <small class="relationship">{status === 'accepted' ? '已是好友' : '已发送申请'}</small>
  if (status === 'incoming')
    return (
      <div class="actions">
        <button disabled={busy} class="primary" onClick={() => send('accept')}>
          同意
        </button>
        <button disabled={busy} onClick={() => send('remove')}>
          拒绝
        </button>
      </div>
    )
  return (
    <button class="add-friend" disabled={busy} onClick={() => send('request')}>
      <Icon i="user-plus" size={16} />
      加好友
    </button>
  )
}
export function duration(ms) {
  if (ms == null) return '未记录'
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return seconds + ' 秒'
  const minutes = Math.floor(seconds / 60)
  return minutes < 60
    ? minutes + ' 分 ' + (seconds % 60) + ' 秒'
    : Math.floor(minutes / 60) + ' 小时 ' + (minutes % 60) + ' 分'
}
export function PlayStats({ data }) {
  const [report, set] = useState(),
    [refresh, setRefresh] = useState(0)
  useEffect(() => {
    let live = true
    call('account/time', {})
      .then((info) => {
        if (live) set(info)
      })
      .catch(() => {
        if (live) set(null)
      })
    return () => {
      live = false
    }
  }, [data.me.id, data.history[0]?.id, refresh])
  return (
    <section class="pane play-stats">
      <div class="line">
        <h2>游戏时长</h2>
        <span>总时长</span>
      </div>
      {!report ? (
        report === null ? (
          <button onClick={() => setRefresh(refresh + 1)}>重新加载</button>
        ) : (
          <small>正在统计…</small>
        )
      ) : (
        <>
          <strong>{duration(report.ms)}</strong>
          {report.games.map(({ game, ms, sessions }) => (
            <div key={game} class="time-row">
              <div class="line">
                <span>
                  {data.games.find((g) => g.id === game)?.name ?? game} · {sessions} 局 ·{' '}
                  {Math.round((100 * ms) / report.ms)}%
                </span>
                <b>{duration(ms)}</b>
              </div>
              <div class="time-track">
                <div style={{ width: (100 * ms) / report.ms + '%' }} />
              </div>
            </div>
          ))}
          <small>从功能上线起统计本人在前台参与的对局，旁观和锁屏时间不计入。</small>
        </>
      )}
    </section>
  )
}
export function PictureEditor({ me, avatar, photo, change, choose }) {
  const input = useRef(),
    preview = useRef(),
    ticket = useRef(0)
  const [image, setImage] = useState(null),
    [zoom, setZoom] = useState(1),
    [error, setError] = useState(''),
    [pos, move] = useState([0, 0])
  const drag = useRef()
  useEffect(() => () => image?.close(), [image])
  useEffect(() => {
    if (!image || !preview.current) return
    const ctx = preview.current.getContext('2d', { willReadFrequently: true })
    ctx.fillStyle = '#142320'
    ctx.fillRect(0, 0, 88, 88)
    const k = (88 / Math.min(image.width, image.height)) * zoom,
      w = image.width * k,
      h = image.height * k
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, (88 - w) / 2 + pos[0], (88 - h) / 2 + pos[1], w, h)
    const rgba = ctx.getImageData(0, 0, 88, 88).data
    const rgb = new Uint8Array(88 * 88 * 3)
    for (let i = 0, j = 0; i < rgba.length; i += 4) {
      rgb[j++] = rgba[i]
      rgb[j++] = rgba[i + 1]
      rgb[j++] = rgba[i + 2]
    }
    change(btoa(String.fromCharCode(...rgb)))
  }, [image, zoom, pos])
  async function pick(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const t = ++ticket.current
    setError('')
    try {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 ** 2)
        throw Error()
      const decoded = await createImageBitmap(file)
      if (ticket.current !== t) {
        decoded.close()
        return
      }
      if (decoded.width * decoded.height > 32000000) {
        decoded.close()
        throw Error()
      }
      setZoom(1)
      move([0, 0])
      setImage(decoded)
    } catch {
      if (t === ticket.current) setError('请选用 8 MB 以内、3200 万像素以下的 JPG、PNG 或 WebP 图片')
    }
  }
  function pan(e) {
    const d = drag.current
    if (!d || !image) return
    const k = (88 / Math.min(image.width, image.height)) * zoom
    const delta = (value, n) => Math.max(-n, Math.min(n, value))
    move([
      delta(d.pos[0] + (e.clientX - d.x) * d.scale, (image.width * k - 88) / 2),
      delta(d.pos[1] + (e.clientY - d.y) * d.scale, (image.height * k - 88) / 2),
    ])
  }
  function clear(i) {
    ++ticket.current
    setImage(null)
    change(null)
    choose(i)
    setError('')
  }
  return (
    <div class="portrait-editor">
      <div class="portrait-line">
        {image ? (
          <canvas
            width="88"
            height="88"
            aria-label="头像裁剪预览"
            ref={preview}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              drag.current = { x: e.clientX, y: e.clientY, pos, scale: 88 / e.currentTarget.clientWidth }
            }}
            onPointerMove={pan}
            onLostPointerCapture={() => {
              drag.current = null
            }}
          />
        ) : (
          <Avatar p={{ avatar, portrait: photo === null ? null : me.portrait }} />
        )}
        <div>
          <b>{me.name}</b>
          <small>{'@' + me.login}</small>
          <input
            hidden
            ref={input}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={pick}
            aria-label="头像文件"
          />
          <button type="button" onClick={() => input.current.click()}>
            上传头像
          </button>
        </div>
      </div>
      {image ? (
        <label>
          拖动调整位置 · 缩放
          <input
            aria-label="缩放头像"
            type="range"
            min="1"
            max="3"
            step=".05"
            value={zoom}
            onInput={(e) => {
              move([0, 0])
              setZoom(Number(e.target.value))
            }}
          />
        </label>
      ) : (
        <small>JPG、PNG 或 WebP，最大 8 MB</small>
      )}
      {error && <small role="alert">{error}</small>}
      <small>选择预设可恢复默认头像</small>
      <div class="preset-grid">
        {avatars.map((a, i) => (
          <button
            key={a}
            type="button"
            class={'icon ' + (avatar === i && !image && (photo === null || !me.portrait) ? 'selected' : '')}
            aria-label={a}
            onClick={() => clear(i)}
          >
            <Avatar p={{ avatar: i }} />
          </button>
        ))}
      </div>
    </div>
  )
}
export function useTable(matchId, enabled) {
  const [players, setPlayers] = useState([]),
    [panel, show] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const pending = useRef(null),
    dirty = useRef(false),
    active = useRef()
  active.current = enabled ? matchId : null
  function reload(force = false) {
    if (active.current !== matchId) return Promise.resolve([])
    if (pending.current) {
      if (force) dirty.current = true
      return pending.current.done
    }
    const job = pending.current = { cancel: {} }
    job.done = call('matches/people', { matchId }, { cancel: job.cancel })
      .then(({ players }) => {
        if (pending.current !== job || active.current !== matchId) return []
        setError('')
        setPlayers(players)
        return players
      })
      .catch((e) => {
        if (pending.current === job && active.current === matchId) setError(e.message)
        return []
      })
      .finally(() => {
        if (pending.current !== job) return
        pending.current = null
        if (dirty.current) {
          dirty.current = false
          reload()
        }
      })
    return job.done
  }
  useEffect(() => {
    if (!enabled) {
      setPlayers([])
      show(null)
      return
    }
    active.current = matchId
    reload()
    return () => {
      active.current = null
      dirty.current = false
      pending.current?.cancel.abort?.()
      pending.current = null
    }
  }, [enabled, matchId])
  const incoming = players.filter((p) => p.status === 'incoming').length
  function open(seat = 0) {
    show(seat)
    reload()
  }
  async function send(p, op) {
    if (busy) return
    setBusy(true)
    try {
      await call('friends/' + op, { matchId, playerId: p.id, seat: p.seat })
      await reload(true)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function portrait(seat) {
    const rows = players.length ? players : await reload()
    const p = rows.find((x) => x.seat === seat)
    if (!p?.portrait) return null
    return fetchData('/avatars/' + p.portrait + '.png', (response) =>
      response.ok ? response.arrayBuffer() : null,
    )
  }
  const selected = players.find((p) => p.seat === panel)
  const button = (
    <button class="table-people" onClick={() => open()}>
      <Icon i="users" size={17} />
      同桌{incoming > 0 && <em>{incoming}</em>}
    </button>
  )
  const dialog = panel !== null && (
    <Modal title={selected ? '玩家资料' : '同桌玩家'} close={() => show(null)}>
      <div class="stack">
        {error && <small role="alert">{error}</small>}
        {!players.length && !error && <small>正在获取同桌信息…</small>}
        {(selected ? [selected] : players).map((p) => (
          <Person
            key={p.id}
            p={p}
            note={
              p.seat +
              ' 号位 · ' +
              (p.status === 'self' ? '我' : p.status === 'incoming' ? '好友申请' : p.online ? '在线' : '离线')
            }
          >
            <FriendButtons status={p.status} busy={busy} send={(op) => send(p, op)} />
          </Person>
        ))}
        {selected && <button onClick={() => show(0)}>全部同桌</button>}
      </div>
    </Modal>
  )
  return { button, dialog, open, portrait, reload }
}
