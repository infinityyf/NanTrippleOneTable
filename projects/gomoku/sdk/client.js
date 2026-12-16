// NanTrippleOne Browser SDK v1. Copy this file into a game's static bundle.
export function connect({ host, onView, onStatus = () => {}, onVoice = () => {} }) {
  if (new URL(host).origin !== host || window.parent === window) throw Error('请从平台进入游戏')
  let port,
    closed = false
  const waiting = new Map()
  let ready, failed
  const connected = new Promise((resolve, reject) => {
    ready = resolve
    failed = reject
  })
  const hello = () => parent.postMessage({ type: 'nan.ready', sdk: 1 }, host)
  const interval = setInterval(hello, 500)
  const deadline = setTimeout(() => {
    clearInterval(interval)
    failed(new Error('平台连接超时'))
  }, 10000)
  function receive(event) {
    if (
      event.source !== parent ||
      event.origin !== host ||
      event.data?.type !== 'nan.connect' ||
      event.data.sdk !== 1 ||
      !event.ports[0] ||
      port
    )
      return
    port = event.ports[0]
    clearInterval(interval)
    clearTimeout(deadline)
    window.removeEventListener('message', receive)
    port.onmessage = ({ data }) => {
      if (data.type === 'view') onView(data.view)
      if (data.type === 'voice') onVoice(data.state)
      if (data.type === 'status') onStatus(data.online)
      if (data.type === 'reply') {
        const task = waiting.get(data.id)
        if (!task) return
        clearTimeout(task.timer)
        waiting.delete(data.id)
        if (data.error) task.reject(Object.assign(new Error(data.error.message), data.error))
        else task.resolve(data.result)
      }
    }
    ready()
  }
  window.addEventListener('message', receive)
  hello()
  const request = async (method, body = {}) => {
    await connected
    if (closed) throw Error('连接已关闭')
    const id = crypto.randomUUID()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(id)
        reject(Object.assign(new Error('确认超时，请查询回执'), { code: 'TIMEOUT' }))
      }, 10000)
      waiting.set(id, { resolve, reject, timer })
      port.postMessage({ id, method, body })
    })
  }
  return {
    connected,
    openPlayer: (seat) => request('openPlayer', { seat }),
    getAvatar: (seat) => request('getAvatar', { seat }),
    openVoice: () => request('openVoice'),
    input: (action, commandId = crypto.randomUUID()) => request('input', { action, commandId }),
    act: (action, window, commandId = crypto.randomUUID()) => request('act', { action, window, commandId }),
    receipt: (commandId) => request('receipt', { commandId }),
    read: (slot) => request('read', { slot }),
    list: () => request('list'),
    remove: (slot, revision) => request('remove', { slot, revision }),
    write: (slot, revision, data) => request('write', { slot, revision, data }),
    refresh: () => request('view'),
    back: () => request('back'),
    close() {
      closed = true
      clearInterval(interval)
      clearTimeout(deadline)
      window.removeEventListener('message', receive)
      port?.close()
      for (const task of waiting.values()) {
        clearTimeout(task.timer)
        task.reject(Error('连接已关闭'))
      }
      waiting.clear()
    },
  }
}
