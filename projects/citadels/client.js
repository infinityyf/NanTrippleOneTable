import host from '/config.js'
import { connect } from './sdk/client.js'
import { createBoardRenderer } from './src/ui/board.js'

const root = document.getElementById('app')
let latestView = null
let pending = false

const renderer = createBoardRenderer({
  root,
  onAct: submitAction,
  onBack: () => sdk.back().catch(() => {}),
})

const sdk = connect({
  host,
  onView(view) {
    latestView = view
    renderer.setStatus({ error: '' })
    renderer.render(view)
  },
  onStatus(online) {
    renderer.setStatus({ online })
  },
})

async function submitAction(action) {
  if (!latestView || !latestView.canAct || latestView.status !== 'active' || pending) return
  pending = true
  renderer.setStatus({ pending: true, error: '' })
  const commandId = crypto.randomUUID()
  const windowAtClick = latestView.window

  try {
    await sdk.act(action, windowAtClick, commandId)
  } catch (err) {
    if (err?.code === 'NETWORK' || err?.code === 'TIMEOUT') {
      try {
        await sdk.receipt(commandId)
      } catch (recErr) {
        renderer.setStatus({ error: recErr?.message || err.message || '网络波动，请稍候刷新确认状态' })
      }
      await sdk.refresh().catch(() => {})
    } else if (err?.code === 'STALE_WINDOW') {
      renderer.setStatus({ error: '局面已更新，请重新确认操作。' })
      await sdk.refresh().catch(() => {})
    } else if (err?.code === 'ROOM_EXPIRED') {
      renderer.setStatus({ error: '房间空闲超时已关闭，正在返回大厅。' })
    } else {
      renderer.setStatus({ error: err?.message || '操作失败，请重试' })
      await sdk.refresh().catch(() => {})
    }
  } finally {
    pending = false
    renderer.setStatus({ pending: false })
  }
}

sdk.connected.catch((err) => {
  renderer.setStatus({ error: err?.message || '无法建立平台连接' })
})

window.addEventListener('pagehide', () => {
  try {
    sdk.close()
  } catch {
    // ignore cleanup errors
  }
})
