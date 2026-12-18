import { useEffect, useState, useRef } from 'preact/hooks'
import { Icon, Modal } from './people.jsx'
import { call, fetchData, readJSON } from './api.js'
import { tabStore } from './tab-store.js'
import { compress, mediaTypes, motionEnabled, photoTypes } from './feedback-media.js'
import './feedback.css'

const kinds = { bug: '游戏问题', performance: '卡顿掉线', idea: '建议', other: '其他' }
const placement = 'nan-feedback-position'
function position() {
  try {
    const { left, height } = JSON.parse(tabStore.get(placement))
    if (typeof left === 'boolean' && Number.isFinite(height) && height >= 0 && height <= 100)
      return { left, height }
  } catch {}
  return null
}

function Preview({ photo }) {
  const { preview, duration, trimmed } = photo
  const image = useRef(null)
  useEffect(() => {
    if (!duration) return
    let frame = 0
    const timer = setInterval(() => {
      frame = (frame + 1) % 16
      if (image.current)
        image.current.style.transform =
          'translate(' + (frame % 4) * -25 + '%, ' + Math.floor(frame / 4) * -25 + '%)'
    }, duration / 16)
    return () => clearInterval(timer)
  }, [duration, preview])
  return (
    <>
      <span class={duration ? 'feedback-frames' : ''} style={photo.frameSize}>
        <img key={preview} ref={image} src={preview} alt={duration ? '实况预览' : '截图预览'} />
      </span>
      <small>
        {duration ? (trimmed ? '前 5 秒' : '短片 ' + (duration / 1000).toFixed(1) + ' 秒') : '静态图'}
      </small>
      <Icon i="x" size={18} />
    </>
  )
}

function FeedbackForm({ context, close }) {
  const [category, pick] = useState('bug'),
    [text, write] = useState('')
  const [photos, attach] = useState([]),
    [busy, setBusy] = useState('')
  const [error, warn] = useState(''),
    [receipt, confirm] = useState('')
  const intent = useRef(null),
    file = useRef(null)
  const { game, matchId, roomId, version } = context
  const [motion, setMotion] = useState()
  useEffect(() => {
    motionEnabled()
      .then(setMotion)
      .catch(() => {})
  }, [])
  function edit() {
    intent.current = null
    warn('')
  }
  async function choose(files) {
    if (!files.length || busy) return
    if (files.length + photos.length > 2) return warn('每条反馈最多附两个附件')
    setBusy('正在压缩附件…')
    const next = photos.slice()
    const errors = []
    for (const item of files) {
      try {
        next.push(await compress(item, motion))
      } catch (e) {
        errors.push(e.message || '无法读取，请更换附件')
      }
    }
    if (next.length > photos.length) {
      edit()
      attach(next)
    }
    warn(errors.join('。'))
    setBusy('')
  }
  async function submit(event) {
    event.preventDefault()
    if (busy || !text.trim()) return
    setBusy('正在提交…')
    warn('')
    try {
      intent.current ||= crypto.randomUUID()
      const fields = { commandId: intent.current, category, text: text.trim() }
      if (matchId) fields.matchId = matchId
      else if (roomId) fields.roomId = roomId
      let result
      if (photos.length) {
        const body = new FormData()
        if (photos.some((p) => p.duration)) fields.motionMs = photos.map((p) => p.duration).join(',')
        for (const [key, value] of Object.entries(fields)) body.append(key, value)
        photos.forEach(({ blob }, i) => body.append('pictures', blob, 'screen-' + i + '.jpg'))
        result = await fetchData('/api/v1/feedback/images', readJSON, {
          method: 'POST',
          body,
          timeout: 25000,
        })
      } else result = await call('feedback', fields)
      confirm(result.number)
    } catch (e) {
      warn(e.code ? e.message : '未收到确认，请检查网络后重试。重复提交会沿用本次编号。')
    } finally {
      setBusy('')
    }
  }
  return (
    <Modal title={receipt ? '已收到反馈' : '意见反馈'} close={close}>
      {receipt ? (
        <section class="feedback-receipt" role="status">
          <Icon i="check" size={32} />
          <strong>{receipt}</strong>
          <p>谢谢你的反馈，请保留编号以便查询。</p>
          <button class="primary wide" onClick={close}>
            {matchId ? '返回游戏' : '完成'}
          </button>
        </section>
      ) : (
        <form
          class="feedback-form"
          onSubmit={submit}
          onPaste={(event) => {
            const files = Array.from(event.clipboardData?.files || [])
            if (files.length) {
              event.preventDefault()
              choose(files)
            }
          }}
        >
          <div class="feedback-context">
            <Icon i={game ? 'dice-five' : 'squares-four'} size={18} />
            <strong>{game?.name || (matchId ? '当前对局' : roomId ? '当前房间' : '游戏大厅')}</strong>
            {game && <small>v{version || game.version}</small>}
            {matchId && <small>对局继续计时</small>}
          </div>
          <div role="group" aria-label="反馈类型" class="feedback-kinds">
            {Object.entries(kinds).map(([code, label]) => (
              <button
                key={code}
                type="button"
                disabled={!!busy}
                aria-pressed={category === code}
                onClick={() => {
                  edit()
                  pick(code)
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <label>
            <span class="line">
              反馈内容 <small>{text.length} / 500</small>
            </span>
            <textarea
              rows="4"
              maxLength={500}
              required
              value={text}
              disabled={!!busy}
              placeholder={
                category === 'idea' ? '你希望改进哪些地方？' : '发生了什么？可以写下当时的操作步骤。'
              }
              onInput={(e) => {
                edit()
                write(e.currentTarget.value)
              }}
            />
          </label>
          <div class="feedback-photos">
            {photos.map((photo, i) => (
              <button
                type="button"
                key={i}
                aria-label={'移除图片 ' + (i + 1)}
                disabled={!!busy}
                onClick={() => {
                  edit()
                  attach(photos.filter((_, j) => j !== i))
                }}
              >
                <Preview photo={photo} />
              </button>
            ))}
            {photos.length < 2 && (
              <button type="button" disabled={!!busy} onClick={() => file.current.click()}>
                <Icon i="image-square" size={22} />
                {motion === false ? '添加截图' : '截图 / 实况'}
              </button>
            )}
            <input
              hidden
              multiple
              ref={file}
              type="file"
              accept={motion === false ? photoTypes : mediaTypes}
              onChange={(e) => {
                const files = Array.from(e.target.files || [])
                e.target.value = ''
                choose(files)
              }}
            />
            <small>
              {photos.length} / 2<br />
              自动压缩
            </small>
          </div>
          <small aria-live="polite">
            {motion === false
              ? '可粘贴截图或选择照片。本站暂未启用短片，实况照片仅发送静态封面。'
              : photos.some((p) => p.fallback)
                ? '动态部分无法解码，仅保留封面。可另选兼容的 MP4。'
                : photos.length && !photos.some((p) => p.duration)
                  ? '仅静态图，未收到动态画面。如需实况，请从相册导出视频后添加。'
                  : '可粘贴截图或选择照片、MOV、MP4。短片仅保留前 5 秒画面，无声。'}
            反馈、附件和设备类型将交给飞书处理组，请遮挡隐私信息。
          </small>
          {error && (
            <div role="alert" class="alert">
              {error}
            </div>
          )}
          <button type="submit" class="primary" disabled={!text.trim() || !!busy}>
            <Icon i="paper-plane-tilt" size={18} />
            {busy || '提交反馈'}
          </button>
        </form>
      )}
    </Modal>
  )
}

const enabled = !!document.querySelector('meta[name="nan-feedback"]')
export function Feedback({ login, ...context }) {
  if (!enabled) return null
  const [draft, open] = useState(null),
    [dock, move] = useState(position)
  const gesture = useRef(null)
  function drag(e) {
    const start = gesture.current
    if (!start || start.id !== e.pointerId) return
    if (!start.moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 7) return
    start.moved = true
    start.dock = {
      left: e.clientX < innerWidth / 2,
      height: Math.max(0, Math.min(100, 100 * (1 - e.clientY / innerHeight))),
    }
    move(start.dock)
  }
  function release(e) {
    const start = gesture.current
    if (!start || start.id !== e.pointerId) return
    if (start.moved) tabStore.set(placement, JSON.stringify(start.dock))
    start.id = null
  }
  return (
    <>
      <button
        class={'feedback-tab' + (dock ? ' compact' : '') + (dock?.left ? ' left' : '')}
        type="button"
        title="意见反馈 · 拖动可贴边收起"
        aria-label="意见反馈"
        style={dock ? { '--dock': dock.height + 'dvh' } : undefined}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return
          gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={drag}
        onPointerUp={release}
        onPointerCancel={release}
        onClick={(e) => {
          if (e.detail && gesture.current?.moved) return
          if (login) login()
          else open(context)
        }}
      >
        <Icon i="chat-circle-dots" size={23} />
        <span>反馈</span>
      </button>
      {draft && <FeedbackForm context={draft} close={() => open(null)} />}
    </>
  )
}
