import {Icon,Avatar,Person,Modal,FriendButtons,PictureEditor,PlayStats,duration} from './people.jsx'
import { render } from 'preact'
import { useState, useEffect, useRef } from 'preact/hooks'
import { call, subscribe } from './api.js'
import { createLobbySync } from './network/lobby.js'
import { useGameConnection } from './game-connection.js'
import { tabStore } from './tab-store.js'
import { seatChanges } from '../server/seating.js'
import { Art } from './art.jsx'
import { Play } from './play.jsx'
import './app.css'
import { Feedback } from './feedback.jsx'

const legacyCovers = new Map(__COVER_URLS__)
function GameCover({ game, counts, firstRow }) {
  const frame = useRef(null)
  const [near, setNear] = useState(firstRow)
  const eager = firstRow || !('IntersectionObserver' in window)
  // Native lazy loading can start every cover on the page, over a thousand pixels ahead.
  useEffect(() => {
    if (near || eager) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setNear(true)
    }, { rootMargin: '24px 0px' })
    observer.observe(frame.current)
    return () => observer.disconnect()
  }, [near, eager])
  const [failed, setFailed] = useState(false)
  const url = game.cover ? '/game-covers/' + game.id + '/' + game.cover + '.webp' : legacyCovers.get(game.id)
  const src = failed ? null : url
  return (
    <div ref={frame} class={'cover ' + (src ? 'illustrated' : game.theme || 'cubes')}>
      {!src ? <Art kind={game.theme} /> : (near || eager) &&
        <img class="art" fetchpriority={eager ? 'high' : 'auto'} src={src}
          onError={() => setFailed(true)} alt="" decoding="async" />}
      <span class="badge">
        <Icon i="users" size={16} />
        {count(game)}
      </span>
      <span class="badge game-counts" title="有效房间数和已入座的真人玩家数，含等待开局">
        <span><Icon i="door-open" size={15} />{counts?.rooms ?? 0} 间</span>
        <span><Icon i="users" size={15} />{counts?.players ?? 0} 人</span>
      </span>
    </div>
  )
}

function Presence({ person, hint }) {
  if (hint) return <span class="presence network-hint" role="status">{hint}</span>
  const online = person.online
  const playing = online && person.playing
  return (
    <span class={'presence' + (online ? ' is-online' : '')} title={playing ? playing.name : undefined}>
      {playing ? '正在玩「' + playing.name + '」' : online ? '在线' : '离线'}
    </span>
  )
}

function GameTitle({ game, label }) {
  return (
    <div class="game-title">
      <h3>{game.name}</h3>
      <span class="game-version">{label} v{game.version}</span>
    </div>
  )
}

const read = (e) => {
  e.preventDefault()
  return Object.fromEntries(new FormData(e.currentTarget))
}
const count = (g) =>
  (g.minPlayers === g.maxPlayers ? g.minPlayers : g.minPlayers + '–' + g.maxPlayers) + ' 人'
const pick = (g) => ({ id: g.id, version: g.version })
const go = (tab) => (location.hash = tab)
const tabs = [
  ['home', '游戏大厅', 'squares-four'],
  ['room', '我的房间', 'armchair'],
  ['friends', '好友', 'users-three'],
]
function switchMessage(room, game) {
  const lines = [
    room.matchId
      ? '中止当前对局并换到「' + game.name + '」？本局不计分，所有人将返回原房间。'
      : '将房间游戏设为「' + game.name + '」？',
  ]
  if (!room.game) lines.push('房主将坐在 1 号位。')
  else {
    const moves = seatChanges(room.members, game.maxPlayers)
    if (moves.length) {
      for (const p of moves)
        lines.push(p.name + '（' + p.from + ' 号）' + (p.to ? '改坐 ' + p.to + ' 号位。' : '转为旁观。'))
    } else lines.push('保留所有真人座位。')
    if (room.bots.length) lines.push('移除 ' + room.bots.length + ' 名 AI。')
  }
  return lines.join(' ')
}

function App() {
  const [data, setData] = useState(),
    [tab, setTab] = useState(location.hash.slice(1) || 'home'),
    [modal, setModal] = useState(null)
  const [error, setError] = useState(''),
    [toast, setToast] = useState(''),
    [link, setLink] = useState('connecting'),
    [readFailed, setReadFailed] = useState(false)
  const [creating, setCreating] = useState(false)
  const [pendingRoom, setPendingRoom] = useState(null)
  const waiting = useRef(false),
    afterAuth = useRef(),
    toastTimer = useRef()
  const me = data?.me,
    r = data?.room
  const roomId = r?.id,
    guard = { roomId, revision: r?.revision }
  const owner = r && me?.id === r.host
  const entering = useRef(null)
  const starting = useRef(false)
  const assigned = r?.matchId && r.members.some((p) => p.id === me.id && p.seat) ? r.matchId : null
  async function joinGame(id, automatic = false) {
    // Manual entry can take over another device. Automatic entry never may.
    if (entering.current === id || (automatic && tabStore.get(id))) return
    // Without a tab-local handoff, let the player claim on the game page.
    if (!tabStore.set('nanMatchId', id)) {
      if (automatic) return
      location.assign('/play/' + id)
      return true
    }
    entering.current = id
    try {
      const grant = await call('matches/claim', { matchId: id, ...(automatic ? { ifFree: true } : {}) })
      if (automatic && !grant.controller) return
      if (entering.current !== id) return
      if (grant.controller) tabStore.set(id, grant.controller)
      location.assign('/play/' + id)
      return true
    } finally {
      if (entering.current === id) entering.current = null
    }
  }
  useEffect(() => {
    if (!assigned || tab === 'hop') return
    const follow = () => {
      if (starting.current || document.hidden || !navigator.onLine) return
      document.removeEventListener('visibilitychange', follow)
      window.removeEventListener('online', follow)
      joinGame(assigned, true).catch(() => {
        note('自动进入未完成，可在房间点「进入对局」重试')
        refresh()
      })
    }
    document.addEventListener('visibilitychange', follow)
    window.addEventListener('online', follow)
    follow()
    return () => {
      document.removeEventListener('visibilitychange', follow)
      window.removeEventListener('online', follow)
    }
  }, [assigned])
  function note(text) {
    setToast(text)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 3500)
  }
  useGameConnection(r?.game)
  const session = useRef()
  session.current = me?.id
  const sync = useRef()
  if (!sync.current) {
    sync.current = createLobbySync({
      state(state) {
        setPendingRoom(null)
        setReadFailed(false)
        if (navigator.onLine) setLink(old => old === 'offline' ? 'retrying' : old)
        setError(old => old === '连接失败，请检查网络后重试' ? '' : old)
        const previous = tabStore.get('nanRoomId')
        if (state.room) {
          tabStore.set('nanRoomId', state.room.id)
          if (state.room.matchId) tabStore.set('nanMatchId', state.room.matchId)
        } else {
          if (previous && previous === state.expiredRoomId) {
            const match = tabStore.get('nanMatchId')
            if (match) tabStore.remove(match)
            setModal(null)
            setError('')
            note('房间已连续 60 分钟无人操作，已自动释放')
            if (location.hash === '#room') go('home')
          }
          tabStore.remove('nanRoomId')
          tabStore.remove('nanMatchId')
        }
        setData(prev => ({ ...state, catalog: prev?.catalog }))
      },
      counts: gameCounts => setData(prev => ({ ...prev, gameCounts })),
      onRoom: room => setData(prev => prev.room?.id === room.id ? { ...prev, room } : prev),
      catalog: games => setData(prev => prev?.catalog === games ? prev : { ...prev, catalog: games }),
      failure() {
        if (session.current) setReadFailed(true)
        else setError('连接失败，请检查网络后重试')
      },
    })
  }
  const { refresh, reload } = sync.current
  useEffect(() => {
    const change = () => {
      setTab(location.hash.slice(1) || 'home')
      setModal(null)
      setError('')
      scrollTo(0, 0)
    }
    const reason = tabStore.get('nanReleaseNote')
    if (reason) {
      tabStore.remove('nanReleaseNote')
      note(reason)
    }
    window.addEventListener('hashchange', change)
    refresh()
    return () => window.removeEventListener('hashchange', change)
  }, [])
  useEffect(() => {
    setLink(navigator.onLine ? 'connecting' : 'offline')
    if (me) return subscribe(refresh, up => setLink(up ? 'live' : navigator.onLine ? 'retrying' : 'offline'))
    const poll = setInterval(() => {
      if (!document.hidden) refresh()
    }, 10000)
    return () => clearInterval(poll)
  }, [me?.id])
  useEffect(() => {
    // An open socket cannot repair a failed lobby read without another event.
    if (!me || !readFailed || link !== 'live') return
    const timer = setInterval(() => {
      if (!document.hidden && navigator.onLine && !sync.current.busy) refresh()
    }, 5000)
    return () => clearInterval(timer)
  }, [me?.id, readFailed, link])
  const open = (type, extra = {}) => {
    setError('')
    setModal({ type, ...extra })
  }
  function close() {
    setModal(null)
    setError('')
    afterAuth.current = null
    if (tab.startsWith('invite/')) go('home')
    if (tab === 'hop') go('room')
  }
  function protect(fn) {
    if (!me) {
      afterAuth.current = fn
      open('login')
    } else fn()
  }
  async function run(fn) {
    if (waiting.current) return
    waiting.current = true
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(e.message || '请求失败')
      await reload()
    } finally {
      waiting.current = false
    }
  }
  const mutate = (op, body, done) =>
    run(async () => {
      const result = await sync.current.mutate(op, body)
      if (done) await done(result)
    })
  function startGame(seated) {
    return run(async () => {
      starting.current = true
      try {
        // Only the initiating tab should receive this grant. With storage
        // disabled keep the existing manual entry / explicit takeover path.
        const claimIfFree = seated && tabStore.set('nanRoomId', roomId)
        const { matchId, controller } = await call('rooms/start', guard, { claimIfFree })
        if (claimIfFree && controller) {
          if (tabStore.set(matchId, controller)) {
            tabStore.set('nanMatchId', matchId)
            location.assign('/play/' + matchId)
          } else {
            note('无法保存控制权，请手动进入对局')
            await reload()
          }
        } else if (!(await joinGame(matchId, seated))) await reload()
      } finally {
        starting.current = false
      }
    })
  }
  useEffect(() => {
    if (!data || !tab.startsWith('invite/')) return
    if (!me) {
      open('login')
      return
    }
    let stale = false
    const token = tab.slice(7)
    call('invites/preview', { token })
      .then((info) => {
        if (!stale) open('preview', { info, token })
      })
      .catch((e) => {
        if (!stale) {
          go('home')
          note(e.message)
        }
      })
    return () => {
      stale = true
    }
  }, [tab, me?.id, !!data])
  useEffect(() => {
    if (tab === 'hop' && me) open('join')
  }, [tab, me?.id])
  // A delayed approval can arrive in any tab. Dismiss controls bound to
  // the previous room and discard its unsent chat and invitation links.
  const lastState = useRef()
  useEffect(() => {
    const prev = lastState.current
    lastState.current = data
    if (!me || prev?.me?.id !== me.id) return
    if (prev.room?.id && prev.room.id !== roomId) {
      entering.current = null
      setModal(null)
      setError('')
      if (prev.room.matchId) tabStore.remove(prev.room.matchId)
    }
    const pending = prev.pendingRoom
    if (!pending || data.pendingRoom) return
    if (pending.roomId === roomId) {
      setModal(null)
      go('room')
      note('申请已通过，已进入 ' + r.code + ' 号房')
    }
  }, [data])
  useEffect(() => {
    const until = data?.pendingRoom?.expires
    if (!until) return
    const timer = setTimeout(() => refresh(), Math.max(1000, until - Date.now() + 250))
    return () => clearTimeout(timer)
  }, [data?.pendingRoom?.expires])
  function applyToRoom(target) {
    mutate('rooms/apply', { ...target, fromRoomId: roomId }, () => {
      close()
      note('已申请，房主通过后会自动进入')
    })
  }
  function moveToRoom(op, target) {
    const body = { ...target, fromRoomId: roomId }
    if (op !== 'rooms/create') return mutate(op, body, () => {
      setModal(null)
      go('room')
    })
    return run(async () => {
      setCreating(true)
      try {
        await sync.current.mutate(op, body, result => {
          const room = result.room
          if (session.current !== me?.id) return
          if (room && room.id === result.roomId && room.host === session.current) {
            tabStore.set('nanRoomId', room.id)
            tabStore.remove('nanMatchId')
            setPendingRoom(null)
            setData(prev => ({ ...prev, room, pendingRoom: undefined, expiredRoomId: undefined }))
          } else {
            // Old servers ignore Prefer. Never resubmit a successful creation.
            setPendingRoom(result.code)
          }
          setModal(null)
          go('room')
          return room?.id === result.roomId && room?.host === session.current
        })
      } finally {
        setCreating(false)
      }
    })
  }
  function resume(matchId) {
    run(async () => {
      const grant = await call('rooms/resume', { matchId, fromRoomId: roomId })
      tabStore.set(matchId, grant.controller)
      location.replace('/play/' + matchId)
    })
  }
  if (!data)
    return (
      <div class="load">{error ? <button onClick={refresh}>{error} · 重试</button> : '正在加载游戏库…'}</div>
    )
  function choose(g) {
    if (!me) {
      protect(() => open('create', { game: g }))
      return
    }
    if (!r) {
      open('create', { game: g })
      return
    }
    if (!owner && (r.game?.id !== g.id || r.game.version !== g.version)) {
      open('create', { game: g })
      return
    }
    if (r.game?.id === g.id && r.game.version === g.version) {
      close()
      go('room')
      return
    }
    const body = { ...guard, game: pick(g), ...(r.matchId ? { abortMatchId: r.matchId } : {}) }
    open('confirm', {
      message: switchMessage(r, g),
      label: r.matchId ? '中止本局并更换' : '确认',
      action: () =>
        mutate('rooms/select', body, () => {
          close()
          go('room')
        }),
    })
  }
  function auth(e) {
    const body = read(e),
      kind = modal.type
    run(async () => {
      await call(kind, body)
      const next = afterAuth.current
      afterAuth.current = null
      setModal(null)
      await reload()
      if (next) next()
    })
  }
  function logout(all) {
    mutate('logout', { all }, () => {
      setModal(null)
      go('home')
    })
  }
  const networkHint = link === 'offline' ? '网络离线' : readFailed ? '同步重试中'
    : link === 'connecting' ? '连接中' : link === 'retrying' ? '重连中' : ''
  const notices = data.invitations.length + data.friends.filter((f) => f.status === 'incoming').length
  const maintenance = data.catalog?.find((g) => g.id === r?.game?.id && g.mode !== 'online')
  const common = { moveToRoom, applyToRoom, maintenance, data, r, me, owner, guard, roomId, mutate, open, run, note, choose, protect, joinGame, startGame }
  const home = !me || !['room', 'friends', 'account', 'hop'].includes(tab)
  return (
    <>
      <header class="top">
        <div class="wrap bar">
          <a class="logo" href="#home">
            <span>
              <Icon i="dice-five" size={30} />
            </span>
            南桌游社
          </a>
          <nav>
            {tabs.map(([k, label, i]) => (
              <button
                class={(home ? k === 'home' : tab === k) ? 'current' : ''}
                onClick={() => (k === 'home' ? go(k) : protect(() => go(k)))}
              >
                <Icon i={i} size={18} />
                {label}
                {k === 'friends' && notices > 0 && <em>{notices}</em>}
              </button>
            ))}
          </nav>
          {me ? (
            <button class="user" onClick={() => go('account')}>
              <Avatar p={me} />
              <span class="user-summary">
                <b>{me.name}</b>
                <Presence person={me} hint={networkHint} />
              </span>
            </button>
          ) : (
            <button onClick={() => open('login')}>
              <Icon i="user-circle" />
              登录 / 注册
            </button>
          )}
        </div>
      </header>
      <main class="wrap main">
        {error && !modal && (
          <div role="alert" class="alert" onClick={() => setError('')}>
            {error}
          </div>
        )}
        {data.pendingRoom && (
          <div class="person room-pending" role="status">
            <span class="grow">等待房主批准 · 通过后自动进房</span>
            <button onClick={() => mutate('rooms/cancel', data.pendingRoom)}>撤回申请</button>
          </div>
        )}
        {!!data.resumable?.length && (
          <section class="room-pending" aria-label="可返回的对局">
            <div class="actions">
              <strong>为你保留的座位</strong>
              {data.resumable.map((m) => (
                <button key={m.matchId} onClick={() => resume(m.matchId)}>
                  <Icon i="armchair" />回到{m.name} · {m.code} · {m.seat} 号位
                </button>
              ))}
            </div>
          </section>
        )}
        {home ? (
          <Home {...common} />
        ) : tab === 'friends' ? (
          <Friends {...common} />
        ) : tab === 'account' ? (
          <Account {...common} logout={logout} />
        ) : (
          pendingRoom ? (
            <section class="pane empty" role="status">
              <h2>房间 {pendingRoom} 已创建</h2>
              <p>正在同步房间信息…</p>
              {readFailed && <button onClick={() => reload()}>重新同步</button>}
            </section>
          ) : <Room key={roomId} {...common} />
        )}
      </main>
      <Feedback key={me?.id || 'guest'} login={!me ? () => open('login') : null}
        roomId={tab === 'room' ? roomId : undefined} game={tab === 'room' ? r?.game : undefined} />
      {modal && (
        <Modal
          close={close}
          title={
            {
              login: '登录南桌游社',
              register: '创建账号',
              join: r ? '换房' : '加入房间',
              create: '创建好友房',
              preview: '收到好友房邀请',
              invite: '邀请好友',
              switch: '选择游戏',
              confirm: '确认操作',
            }[modal.type]
          }
        >
          {['login', 'register'].includes(modal.type) && (
            <form onSubmit={auth}>
              {tab.startsWith('invite/') && <p>登录后将继续加入受邀房间。</p>}
              <label>
                账号
                <input
                  name="login"
                  required
                  autoComplete="username"
                  pattern="[A-Za-z0-9_]{3,24}"
                  placeholder="3 至 24 位字母、数字或下划线"
                />
              </label>
              {modal.type === 'register' && (
                <label>
                  昵称
                  <input required name="name" maxLength={18} placeholder="桌上的朋友会看到这个名字" />
                </label>
              )}
              <label>
                密码
                <input
                  type="password"
                  required
                  name="password"
                  autoComplete={modal.type === 'login' ? 'current-password' : 'new-password'}
                  minLength={8}
                  maxLength={128}
                  placeholder="至少 8 位"
                />
              </label>
              <button class="primary">{modal.type === 'login' ? '登录' : '注册并登录'}</button>
              <button
                type="button"
                class="plain"
                onClick={() => open(modal.type === 'login' ? 'register' : 'login')}
              >
                {modal.type === 'login' ? '还没有账号？立即注册' : '已有账号？返回登录'}
              </button>
            </form>
          )}
          {modal.type === 'join' && (
            <>
              {r && <p>当前在 {r.code} 号房。{assigned
                ? '通过后自动换房。原局继续进行，座位保留至本局结束。'
                : '等待时可留在这里，通过后自动换房。'}</p>}
              <form onSubmit={(e) => applyToRoom(read(e))}>
                <label>
                  六位房号
                  <input name="code" required pattern="[0-9]{6}" inputMode="numeric" placeholder="请输入房号" />
                </label>
                <button class="primary">{data.pendingRoom ? '改为申请此房间' : '申请加入'}</button>
              </form>
              {data.resumable?.map((m) => (
                <button key={m.matchId} class="wide" onClick={() => resume(m.matchId)}>
                  <Icon i="armchair" />回到{m.name} · {m.code} · {m.seat} 号位
                </button>
              ))}
              {data.invitations.map((i) => (
                <button key={i.id} class="wide" onClick={() => moveToRoom('invites/accept', { inviteId: i.id })}>
                  接受 {i.sender} 的邀请 · {i.code}
                </button>
              ))}
              {r && (
                <div class="actions">
                  <button onClick={() => { close(); go('friends') }}><Icon i="users-three" />找好友</button>
                  <button onClick={() => open('create')}><Icon i="plus" />另开新房</button>
                </div>
              )}
            </>
          )}
          {modal.type === 'create' && (
            <form
              onSubmit={(e) => {
                const { game } = read(e)
                const g = data.games.find((v) => v.id === game)
                moveToRoom('rooms/create', g ? { game: pick(g) } : {})
              }}
            >
              <label>
                选择游戏
                <select name="game" value={modal.game?.id || ''}>
                  <option value="">先等朋友，稍后选游戏</option>
                  {data.games.map((g) => (
                    <option value={g.id}>
                      {g.name} · {count(g)}
                    </option>
                  ))}
                </select>
              </label>
              <p>{assigned ? '开房后原局继续进行，你可以随时回到原座位。' : r ? '创建成功后，你将离开 ' + r.code + ' 号房并进入新房间。' : '好友房仅限受邀或获得房主批准的玩家进入。'}</p>
              <button class="primary" disabled={creating}>{creating ? '正在创建…' : '创建房间'}</button>
            </form>
          )}
          {modal.type === 'switch' && (
            <>
              <p>保留房间、聊天和真人座位。人数超出上限的玩家转为旁观，AI 将移除。</p>
              {data.games.map((g) => (
                <button
                  key={g.id}
                  class="wide"
                  disabled={r?.game?.id === g.id && r.game.version === g.version}
                  onClick={() => choose(g)}
                >
                  {g.name} · {count(g)}
                </button>
              ))}
            </>
          )}
          {modal.type === 'confirm' && (
            <>
              <p>{modal.message}</p>
              <button
                class="primary wide"
                onClick={() => {
                  setModal(null)
                  modal.action()
                }}
              >
                {modal.label ?? '确认'}
              </button>
            </>
          )}
          {modal.type === 'preview' && (
            <>
              <p>
                {modal.info.sender} 邀请你加入 {modal.info.code} 号房，已有 {modal.info.count} 人。
              </p>
              <button
                class="primary wide"
                onClick={() => moveToRoom('invites/accept', { token: modal.token })}
              >
                进入房间
              </button>
            </>
          )}
          {modal.type === 'invite' && r && <Invite key={roomId + ':' + r.game?.id + '@' + r.game?.version} {...common} />}
          {error && (
            <div role="alert" class="alert">
              {error}
            </div>
          )}
          {toast && <p role="status">{toast}</p>}
        </Modal>
      )}
      {toast && !modal && <output class="toast">{toast}</output>}
    </>
  )
}
// The optional status catalog is cached. Never pair a fresh selection with an old version or cover.
function gameListings({ games, catalog }) {
  if (!catalog) return games
  const available = new Map(games.map((g) => [g.id, g]))
  const listings = []
  for (const row of catalog) {
    const current = available.get(row.id)
    available.delete(row.id)
    if (current && current.version !== row.game.version) listings.push(current)
    else if (row.mode !== 'online') listings.push({ ...row.game, cover: row.cover, maintenance: row })
    else if (current) listings.push(current.cover ? current : { ...current, cover: row.cover })
  }
  return [...listings, ...available.values()]
}

function Home({ maintenance, r, data, open, protect, choose, run, joinGame }) {
  const [query, setQuery] = useState(''),
    [players, setPlayers] = useState('')
  const counts = new Map(data.gameCounts?.map((g) => [g.id, g]))
  const columns = window.matchMedia?.('(min-width: 741px)').matches ? 3 : 1
  const games = gameListings(data).filter(
    (g) =>
      (!query || (g.name + g.genre).includes(query)) &&
      (!players || (g.minPlayers <= players && g.maxPlayers >= players)),
  )
  return (
    <>
      <section class="hero">
        <div class="artBox" aria-hidden="true">
          <span class="firework firework-gold" />
          <span class="firework firework-rose" />
          <Art kind="hero" />
        </div>
        <div class="intro">
          {r && (
            <div class="eyebrow">
              <i />
              新年快乐！
            </div>
          )}
          <h1>
            {r ? (r.matchId ? '回到对局' : '房间 ' + r.code) : '新年快乐'}
            <span>{r ? '。' : '！'}</span>
          </h1>
          <p>
            {r
              ? (r.game?.name || '尚未选择游戏') + ' · ' + r.members.length + ' 位成员'
              : '新年第一局，约上好友一起开桌。'}
          </p>
          <div class="actions">
            {r ? (
              <>
                <button class="primary" onClick={() => go('room')}>
                  <Icon i="door-open" />
                  进入房间
                </button>
                <button onClick={() => open('join')}><Icon i="sign-in" />换房</button>
                {r.matchId ? (
                  <button onClick={() => run(() => joinGame(r.matchId))}>继续游戏</button>
                ) : (
                  <button disabled={!!maintenance} onClick={() => open('invite')}>
                    邀请好友
                  </button>
                )}
              </>
            ) : (
              <>
                <button class="primary" onClick={() => protect(() => open('create'))}>
                  <Icon i="plus" />
                  创建房间
                </button>
                <button onClick={() => protect(() => open('join'))}>
                  <Icon i="sign-in" />
                  加入房间
                </button>
              </>
            )}
          </div>
        </div>
      </section>
      <div class="catalogTitle line">
        <h2>游戏库</h2>
        <div class="filters">
          <label class="search">
            <Icon i="magnifying-glass" size={18} />
            <input placeholder="搜索游戏" value={query} onInput={(e) => setQuery(e.target.value.trim())} />
          </label>
          <select aria-label="游戏人数" value={players} onChange={(e) => setPlayers(e.target.value)}>
            <option value="">全部人数</option>
            {Array.from({ length: 12 }, (_, i) => (
              <option value={i + 1}>{i + 1} 人</option>
            ))}
          </select>
        </div>
      </div>
      <div class="grid">
        {games.map((g, index) => (
          <button
            key={g.id}
            class="game"
            disabled={!!g.maintenance}
            onClick={() => choose(g)}
          >
            <GameCover key={g.id + ':' + (g.cover ?? '')} game={g} counts={counts.get(g.id)} firstRow={index < columns} />
            <div class="info">
              <div class="line">
                <GameTitle game={g} label="上架版" />
                {g.maintenance ? (
                  <strong class="maintenance">
                    {g.maintenance.mode === 'draining' ? '即将维护' : '维护中'}
                  </strong>
                ) : (
                  <Icon i="arrow-up-right" />
                )}
              </div>
              <small>
                {g.maintenance
                  ? g.maintenance.mode === 'draining'
                    ? '停止开局 · ' +
                      new Date(g.maintenance.deadline).toLocaleTimeString('zh-CN', { hour12: false }) +
                      ' 结束旧局'
                    : g.maintenance.notice || '维护完成后可重新选桌'
                  : g.genre + '　·　' + g.description}
              </small>
            </div>
          </button>
        ))}
      </div>
      {!games.length && <p class="empty">没有找到符合条件的游戏。请换个关键词或人数。</p>}
    </>
  )
}

function Room({ maintenance, data, r, me, owner, roomId, guard, open, run, mutate, joinGame, startGame }) {
  if (!r)
    return (
      <section class="pane empty">
        <h2>还没有加入房间</h2>
        <p>如果已提交申请，请等房主确认后自动入房。</p>
        <button class="primary" onClick={() => open('create')}>
          创建房间
        </button>{' '}
        <button onClick={() => open('join')}>加入房间</button>
      </section>
    )
  const self = r.members.find((p) => p.id === me.id)
  const occupied = r.members.filter((p) => p.seat)
  const seated = occupied.length + r.bots.length
  const changeBot = (seat, add) => mutate('rooms/bot', { ...guard, seat, add })
  const confirm = (message, action) => open('confirm', { message, action })
  return (
    <div class="columns">
      <div class="stack">
        <section class="pane">
          <div class="line room-heading">
            <div class="grow">
              <small>好友房 · {r.members.length} / 12 人</small>
              <h2>房间 {r.code}</h2>
            </div>
            <button onClick={() => open('join')}><Icon i="sign-in" />换房</button>
            <button disabled={!!maintenance} onClick={() => open('invite')}>
              <Icon i="user-plus" />
              邀请好友
            </button>
          </div>
          {r.requests.map((p) => (
            <Person p={p} note="申请加入房间">
              <button
                disabled={!!maintenance}
                onClick={() => mutate('rooms/review', { roomId, userId: p.id, allow: true })}
              >
                同意
              </button>
              <button
                disabled={!!maintenance}
                onClick={() => mutate('rooms/review', { roomId, userId: p.id, allow: false })}
              >
                拒绝
              </button>
            </Person>
          ))}
          <div class="line selection">
            <div>
              {r.game ? <GameTitle game={r.game} label="本桌" /> : <h3>等待房主选择游戏</h3>}
              <small>
                {r.game ? count(r.game) + ' · ' + r.game.description : '选定游戏后，成员可以自由选座。'}
              </small>
            </div>
            {owner && (
              <button onClick={() => open('switch')}>{r.game ? '更换游戏' : '选择游戏'}</button>
            )}
          </div>
          {maintenance && (
            <p class="maintenance" role="status">
              {maintenance.mode === 'draining'
                ? '已停止开局，当前对局可继续至 ' +
                  new Date(maintenance.deadline).toLocaleTimeString('zh-CN', { hour12: false })
                : '维护中，正在释放旧对局'}
              　{maintenance.notice}
            </p>
          )}
          {r.game && (!maintenance || r.matchId) && (
            <div class="seats">
              {Array.from({ length: r.game.maxPlayers }, (_, i) => {
                const seat = i + 1
                const p = occupied.find((x) => x.seat === seat)
                const bot = r.bots.find((x) => x.seat === seat)
                if (p)
                  return (
                    <div key={seat} class={'seat ' + (p.id === me.id ? 'mine' : '')}>
                      <Avatar p={p} />
                      <b>{p.name}</b>
                      <small>
                        {seat} 号 · {p.away ? '暂离留座' : r.matchId ? '对局中' : '已入座'}
                      </small>
                    </div>
                  )
                if (bot)
                  return (
                    <div key={seat} class="seat bot">
                      <Icon i="robot" size={28} />
                      <b>{bot.name}</b>
                      {r.matchId ? (
                        <small>{seat} 号 · 对局中</small>
                      ) : (
                        <button
                          class="bot-action"
                          aria-label={'移除 ' + seat + ' 号位 AI'}
                          onClick={() => changeBot(seat, false)}
                        >
                          移除 AI
                        </button>
                      )}
                    </div>
                  )
                return (
                  <div key={seat} class="seat vacant">
                    <button
                      class="take-seat"
                      disabled={!!r.matchId}
                      onClick={() => mutate('rooms/seat', { ...guard, seat })}
                    >
                      <Icon i="armchair" size={24} />
                      {seat} 号位
                    </button>
                    {!!r.game.bot && !r.matchId && (
                      <button
                        class="bot-action"
                        aria-label={seat + ' 号位添加 AI'}
                        onClick={() => changeBot(seat, true)}
                      >
                        <Icon i="robot" size={16} /> 添加 AI
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          {r.matchId ? (
            <div class="actions">
              <button
                disabled={!!maintenance && (!self.seat || maintenance.mode !== 'draining')}
                class="primary"
                onClick={() => run(() => joinGame(r.matchId))}
              >
                {self.seat ? '进入对局' : '进入观战'}
              </button>
              {owner && (
                <button
                  onClick={() =>
                    confirm('中止本局？所有玩家将回到等待室，本局不计分。', () =>
                      mutate('matches/abort', { matchId: r.matchId }),
                    )
                  }
                >
                  中止本局
                </button>
              )}
            </div>
          ) : (
            r.game &&
            !maintenance && (
              <div class="actions">
                {self.seat ? (
                  <button onClick={() => mutate('rooms/seat', { ...guard, seat: null })}>转为旁观</button>
                ) : (
                  <small>当前旁观，选择空位即可入座</small>
                )}
                {owner && (
                  <button
                    disabled={seated < r.game.minPlayers}
                    class="primary"
                    onClick={() => startGame(!!self.seat)}
                  >
                    开始游戏
                  </button>
                )}
              </div>
            )
          )}
          {r.game && !maintenance && !r.matchId && (
            <small>
              已入座 {seated} / {r.game.maxPlayers} · 至少 {r.game.minPlayers} 人。房主开局后，已入座玩家自动进入。
            </small>
          )}
          {r.game?.entry && (
            <p>第三方游戏由 {new URL(r.game.entry).host} 提供，会收到你的局内身份及个人视图。</p>
          )}
        </section>
        <section class="pane">
          <h3>房间成员</h3>
          {r.members.map((p) => (
            <Person
              p={p}
              note={[
                p.id === r.host ? '房主' : '成员',
                p.away ? '暂离留座' : p.online ? '在线' : '离线',
                p.seat ? p.seat + ' 号位' : '旁观',
              ].join(' · ')}
            >
              {!p.away&&p.id!==me.id&&<FriendButtons status={data.friends.find(f=>f.id===p.id)?.status} send={op=>mutate('friends/'+op,{userId:p.id,...(op==='request'?{roomId}:{})})}/>}
              {owner && !p.away && p.id !== me.id && (
                <button
                  onClick={() =>
                    confirm('转让房主给 ' + p.name + '？', () =>
                      mutate('rooms/transfer', { ...guard, userId: p.id }),
                    )
                  }
                >
                  转让房主
                </button>
              )}
            </Person>
          ))}
          <div class="actions">
            <button
              onClick={() =>
                confirm(
                  r.matchId && self.seat ? '原局继续进行，座位保留至本局结束。确定暂离？' : '确定离开当前房间？',
                  () => mutate('rooms/leave', guard, () => go('home')),
                )
              }
            >
              {r.matchId && self.seat ? '暂离房间' : '离开房间'}
            </button>
            {owner && !r.matchId && (
              <button
                onClick={() =>
                  confirm('确定为所有成员解散当前房间？', () =>
                    mutate('rooms/close', guard, () => go('home')),
                  )
                }
              >
                解散房间
              </button>
            )}
          </div>
        </section>
      </div>
      <section class="pane chat">
        <h3>房间聊天</h3>
        <div class="feed">
          {r.messages.length ? (
            r.messages.map((msg) => (
              <div>
                <small>{r.members.find((p) => p.id === msg.uid)?.name ?? '已离开的成员'}</small>
                <div>{msg.text}</div>
              </div>
            ))
          ) : (
            <p>和桌友打个招呼吧。</p>
          )}
        </div>
        <form
          class="inline"
          onSubmit={(e) => {
            const input = e.currentTarget
            mutate('rooms/chat', { roomId, ...read(e) }, () => input.reset())
          }}
        >
          <input placeholder="发消息" name="text" maxLength={180} required />
          <button class="primary" aria-label="发送">
            <Icon i="paper-plane-right" />
          </button>
        </form>
      </section>
    </div>
  )
}
function Invite({ maintenance, data, r, roomId, mutate, note }) {
  const [link, setLink] = useState('')
  if (maintenance) return <p>该游戏即将维护或正在维护，已暂停邀请。</p>
  return (
    <div class="stack">
      <p>此链接 30 分钟内有效，最多邀请 6 人。</p>
      <button
        onClick={() =>
          mutate('rooms/invite', { roomId, uses: 6 }, (i) => setLink(location.origin + '/#invite/' + i.token))
        }
      >
        <Icon i="link-simple" />
        生成邀请链接
      </button>
      {link && (
        <div class="inline">
          <input readOnly value={link} onFocus={(e) => e.target.select()} />
          <button
            onClick={() =>
              navigator.clipboard
                .writeText(link)
                .then(() => note('已复制'))
                .catch(() => note('请手动复制链接'))
            }
          >
            复制
          </button>
        </div>
      )}
      {data.friends
        .filter((p) => p.status === 'accepted' && !r.members.some((m) => m.id === p.id))
        .map((p) => (
          <Person p={p} note={<FriendNote person={p} />}>
            <button
              onClick={() => mutate('rooms/invite', { roomId, target: p.id }, () => note('邀请已发送'))}
            >
              邀请
            </button>
          </Person>
        ))}
      {r.invites.map((i) => (
        <div class="line">
          <small>
            {i.target ? '定向邀请' : '链接邀请'} · 剩余 {i.remaining} 次 ·{' '}
            {new Date(i.expires).toLocaleTimeString()} 失效
          </small>
          <button onClick={() => mutate('invites/revoke', { inviteId: i.id }, () => setLink(''))}>
            撤销
          </button>
        </div>
      ))}
    </div>
  )
}
function FriendNote({ person }) {
  return (
    <span class="friend-note">
      <span>@{person.login}</span>
      {person.status === 'accepted' ? <Presence person={person} /> :
        person.status === 'incoming' ? '好友申请' : '等待确认'}
    </span>
  )
}
function Friends({ maintenance, data, mutate, note, roomId, r, moveToRoom, applyToRoom }) {
  return (
    <div class="columns">
      <section class="pane">
        <h2>好友与邀请</h2>
        {data.invitations.map((i) => (
          <div class="person">
            <span class="grow">
              {i.sender} 邀你进入 {i.code}
            </span>
            <button
              class="primary"
              onClick={() => moveToRoom('invites/accept', { inviteId: i.id })}
            >
              接受
            </button>
            <button onClick={() => mutate('invites/revoke', { inviteId: i.id })}>拒绝</button>
          </div>
        ))}
        {data.friends.map((p) => (
          <Person key={p.id} p={p} note={<FriendNote person={p} />}>
            <div class="friend-actions">
              {p.status === 'incoming' && (
                <button onClick={() => mutate('friends/accept', { userId: p.id })}>同意</button>
              )}
              {p.status === 'accepted' && !r?.members.some((m) => m.id === p.id && !m.away) && (
                <button onClick={() => applyToRoom({ friendId: p.id })}>一起游戏</button>
              )}
              {p.status === 'accepted' && roomId && (
                <button
                  disabled={!!maintenance}
                  onClick={() => mutate('rooms/invite', { roomId, target: p.id }, () => note('已邀请'))}
                >
                  邀请
                </button>
              )}
              <button onClick={() => mutate('friends/remove', { userId: p.id })}>
                {p.status === 'accepted' ? '移除' : p.status === 'incoming' ? '拒绝' : '撤回'}
              </button>
            </div>
          </Person>
        ))}
        {!data.friends.length && !data.invitations.length && <p>添加好友后，就能直接邀请对方加入好友房。</p>}
      </section>
      <form class="pane" onSubmit={(e) => mutate('friends/request', read(e), () => note('已发送好友申请'))}>
        <h3>添加好友</h3>
        <input required name="login" placeholder="输入对方的登录账号" />
        <button class="primary">发送申请</button>
      </form>
    </div>
  )
}
function Account({ data, me, note, mutate, logout }) {
  const [avatar, setAvatar] = useState(me.avatar), [photo,setPhoto]=useState()
  return (
    <div class="columns account-grid">
      <div class="stack"><PlayStats data={data}/>
      <section class="pane">
        <h2>最近对局</h2>
        {!data.history.length && <p>完成对局后，这里会显示你的记录。</p>}
        {data.history.map((m) => (
          <div class="person">
            <div class="grow">
              <b>{data.games.find((g) => g.id === m.game)?.name ?? m.game}</b>
              <small>
                {new Date(m.ended).toLocaleString()} · {m.seat} 号位 · {duration(m.playedMs)}
              </small>
            </div>
            {m.score === null ? '已中止' : m.score + ' 分'}
          </div>
        ))}
      </section></div>
      <form
        class="pane"
        onSubmit={(e) => mutate('profile', { ...read(e), avatar,photo }, () => {setPhoto(undefined);note('资料已更新')})}
      >
        <h2>个人资料</h2>
        <section class="presence-setting">
          <div class="line">
            <b>对外状态</b>
            <div role="group" aria-label="对外状态">
              {['online', 'offline'].map((presence) => (
                <button
                  type="button"
                  key={presence}
                  aria-pressed={me.presence === presence}
                  onClick={() => {
                    if (me.presence !== presence) mutate('account/presence', { presence })
                  }}
                >
                  {presence === 'online' ? '在线' : '离线'}
                </button>
              ))}
            </div>
          </div>
          <small>{me.presence === 'offline' ? '好友看不到你正在玩的游戏。你仍可正常游玩。' :
            '对局中，好友可以看到你正在玩的游戏。'}</small>
        </section>
        <PictureEditor key={me.portrait??'preset'} me={me} avatar={avatar} photo={photo} change={setPhoto} choose={setAvatar}/>
        <label>
          昵称
          <input name="name" defaultValue={me.name} maxLength={18} required />
        </label>
        <button class="primary">保存资料</button>
        <button type="button" onClick={() => logout(false)}>
          退出登录
        </button>
        <button type="button" class="plain" onClick={() => logout(true)}>
          退出所有设备
        </button>
      </form>
    </div>
  )
}
const matchId = location.pathname.split('/play/')[1]
{
  const sent = []
  const seen = new Map()
  const reportHostError = (kind, message, stack) => {
    const now = Date.now()
    while (sent.length && now - sent[0] >= 30000) sent.shift()
    if (sent.length >= 5) return
    const text = String(message || 'Host error').trim().slice(0, 300) || 'Host error'
    const key = kind + '|' + text
    if (now - (seen.get(key) ?? 0) < 60000) return
    seen.set(key, now)
    sent.push(now)
    call(
      'logs/client',
      {
        source: 'host',
        ...(matchId ? { matchId } : {}),
        route: (matchId ? '/play' : location.pathname).slice(0, 120),
        entries: [
          {
            level: 'error',
            kind,
            message: text,
            ...(stack ? { stack: String(stack).slice(0, 1500) } : {}),
          },
        ],
      },
      { keepalive: true },
    ).catch(() => {})
  }
  window.addEventListener('error', (ev) => {
    reportHostError('error', ev.error?.message || ev.message, ev.error?.stack)
  })
  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason
    reportHostError(
      'unhandledrejection',
      reason instanceof Error ? reason.message : String(reason || 'Unhandled rejection'),
      reason instanceof Error ? reason.stack : undefined,
    )
  })
}
render(matchId ? <Play matchId={matchId} /> : <App />, document.getElementById('app'))
