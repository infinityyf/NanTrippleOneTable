import host from '/config.js'
import { connect } from './sdk/client.js'
import { createBoardRenderer } from './src/ui/board.js'

const root = document.getElementById('app')
let latestView = null
let pending = false
let awaitingWindow = null
let syncTimer = null
let unlockTimer = null

function clearSyncTimers() {
  if (syncTimer) {
    clearTimeout(syncTimer)
    syncTimer = null
  }
  if (unlockTimer) {
    clearTimeout(unlockTimer)
    unlockTimer = null
  }
}

const renderer = createBoardRenderer({
  root,
  onAct: submitAction,
  onBack: () => sdk.back().catch(() => {}),
})

const sdk = connect({
  host,
  onView(view) {
    latestView = view
    if (awaitingWindow !== null && view.window >= awaitingWindow) {
      awaitingWindow = null
      clearSyncTimers()
      pending = false
      renderer.setStatus({ pending: false }, true)
    }
    // Never wipe an active error toast on view refresh; let toast lifecycle or next successful action clear it.
    renderer.render(view)
  },
  onStatus(online) {
    renderer.setStatus({ online })
  },
})

function holdUntilWindow(targetWindow) {
  if (typeof targetWindow !== 'number' || (latestView && latestView.window >= targetWindow)) {
    awaitingWindow = null
    clearSyncTimers()
    pending = false
    renderer.setStatus({ pending: false })
    return
  }
  awaitingWindow = targetWindow
  clearSyncTimers()
  // Keep buttons locked until WS snapshot or fallback refresh delivers the committed window.
  syncTimer = setTimeout(() => {
    if (awaitingWindow !== null) sdk.refresh().catch(() => {})
  }, 380)
  unlockTimer = setTimeout(() => {
    if (awaitingWindow !== null) {
      awaitingWindow = null
      pending = false
      renderer.setStatus({ pending: false })
      sdk.refresh().catch(() => {})
    }
  }, 2200)
}

async function submitAction(action) {
  if (!latestView || !latestView.canAct || latestView.status !== 'active' || pending) return
  pending = true
  awaitingWindow = null
  clearSyncTimers()
  renderer.setStatus({ pending: true, error: '' })
  const commandId = crypto.randomUUID()
  const windowAtClick = latestView.window

  try {
    const ack = await sdk.act(action, windowAtClick, commandId)
    holdUntilWindow(ack?.window)
  } catch (err) {
    awaitingWindow = null
    clearSyncTimers()
    pending = false
    if (err?.code === 'NETWORK' || err?.code === 'TIMEOUT') {
      try {
        const rec = await sdk.receipt(commandId)
        if (typeof rec?.window === 'number') {
          pending = true
          holdUntilWindow(rec.window)
          sdk.refresh().catch(() => {})
          return
        }
      } catch (recErr) {
        renderer.setStatus({
          pending: false,
          error: recErr?.message || err.message || '网络波动，操作可能未生效，请刷新确认状态。',
        })
        await sdk.refresh().catch(() => {})
        return
      }
      renderer.setStatus({ pending: false })
      await sdk.refresh().catch(() => {})
    } else if (err?.code === 'STALE_WINDOW') {
      renderer.setStatus({
        pending: false,
        error: '局面刚刚更新，刚才的操作未生效，请重新确认。',
      })
      await sdk.refresh().catch(() => {})
    } else if (err?.code === 'ROOM_EXPIRED') {
      renderer.setStatus({ pending: false, error: '房间空闲超时已关闭，正在返回大厅。' })
    } else {
      renderer.setStatus({ pending: false, error: err?.message || '操作失败，请重试。' })
      await sdk.refresh().catch(() => {})
    }
  }
}

sdk.connected.catch((err) => {
  renderer.setStatus({ error: err?.message || '无法建立平台连接' })
})

window.addEventListener('pagehide', () => {
  clearSyncTimers()
  try {
    sdk.close()
  } catch {
    // ignore cleanup errors
  }
})
