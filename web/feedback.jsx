import { useState, useRef } from 'preact/hooks'
import { Icon, Modal } from './people.jsx'
import { call, fetchData, readJSON } from './api.js'
import { tabStore } from './tab-store.js'
import './feedback.css'

const kinds = { bug: '游戏问题', performance: '卡顿掉线', idea: '建议', other: '其他' }
const maxPicture = 256 * 1024
const placement = 'nan-feedback-position'
function position() {
  try {
    const { left, height } = JSON.parse(tabStore.get(placement))
    if (typeof left === 'boolean' && Number.isFinite(height) && height >= 0 && height <= 100)
      return { left, height }
  } catch {}
  return null
}

async function compress(file) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8 * 1024 ** 2)
    throw Error('请选择 8 MiB 以内的 JPG、PNG 或 WebP 图片')
  let image
  try {
    image = await createImageBitmap(file)
    if (image.width * image.height > 25000000) throw Error()
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    let scale = Math.min(1, 1280 / Math.max(image.width, image.height))
    for (const quality of [0.86, 0.76, 0.7, 0.64, 0.58]) {
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
      if (blob?.size && blob.size <= maxPicture) {
        // Only the compressed preview is exposed to the DOM. CSP disallows blob: URLs.
        const preview = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result)
          reader.onerror = reject
          reader.readAsDataURL(blob)
        })
        return { blob, preview }
      }
      scale *= 0.83
    }
  } catch {
  } finally {
    image?.close()
  }
  throw Error('图片无法压缩，请换一张较小的截图')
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
  function edit() {
    intent.current = null
    warn('')
  }
  async function choose(event) {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    if (!files.length || busy) return
    if (files.length + photos.length > 2) return warn('每条反馈最多附两张图片')
    setBusy('正在压缩图片…')
    try {
      const next = photos.slice()
      for (const f of files) next.push(await compress(f))
      edit()
      attach(next)
    } catch (e) {
      warn(e.message)
    } finally {
      setBusy('')
    }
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
        <form class="feedback-form" onSubmit={submit}>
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
            {photos.map(({ preview }, i) => (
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
                <img src={preview} alt="截图预览" />
                <Icon i="x" size={18} />
              </button>
            ))}
            {photos.length < 2 && (
              <button type="button" disabled={!!busy} onClick={() => file.current.click()}>
                <Icon i="image-square" size={22} />
                添加截图
              </button>
            )}
            <input
              hidden
              multiple
              ref={file}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={choose}
            />
            <small>
              {photos.length} / 2 张<br />
              自动压缩
            </small>
          </div>
          <small>反馈、截图和设备类型将交给飞书处理组。请遮挡隐私信息，避免上传手牌或聊天记录。</small>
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
