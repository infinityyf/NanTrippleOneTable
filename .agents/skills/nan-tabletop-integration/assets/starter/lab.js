const select = document.querySelector('select')
const host = document.querySelector('#host')
const frame = document.querySelector('iframe')
const logEl = document.querySelector('#logs')
const logCount = document.querySelector('#logcount')
const records = []
let port
function pushLog(entry) {
  records.push(entry)
  if (records.length > 200) records.shift()
  if (logCount) logCount.textContent = String(records.length)
  if (logEl) {
    const time = new Date(entry.ts || Date.now()).toLocaleTimeString('zh-CN', { hour12: false })
    const line = `${time} [${entry.side}] ${(entry.level || 'info').toUpperCase()} ${entry.event || entry.kind || 'log'} ${entry.msg || entry.message || ''} ${entry.meta || entry.detail ? JSON.stringify(entry.meta || entry.detail) : ''}`
    logEl.textContent = (logEl.textContent ? logEl.textContent + '\n' : '') + line
  }
}
document.querySelector('#logclear')?.addEventListener('click', () => {
  records.length = 0
  if (logCount) logCount.textContent = '0'
  if (logEl) logEl.textContent = ''
})
document.querySelector('#logcopy')?.addEventListener('click', () => {
  navigator.clipboard?.writeText(records.map((r) => JSON.stringify(r)).join('\n')).catch(() => {})
})
async function step(input = {}) {
  const result = await fetch('/step', {
    method: 'POST',
    body: JSON.stringify({ seat: Number(select.value) || 1, ...input }),
  }).then((r) => r.json().catch(() => ({ error: { message: '本地联调请求失败' } })))
  if (Array.isArray(result._logs)) {
    for (const item of result._logs) pushLog(item)
    delete result._logs
  }
  if (!result.error) {
    if (!select.options.length) {
      for (const p of result.players) select.add(new Option(p.name, p.seat))
      select.add(new Option('观众', -1))
      for (const p of result.players) host.add(new Option(p.name, p.seat))
      host.add(new Option('未入座', ''))
    }
    host.value = result.hostSeat ?? ''
    port.postMessage({ type: 'view', view: result })
  }
  return result
}
select.onchange = () => step()
host.onchange = () => step({ transfer: Number(host.value) || null })
document.querySelector('#reset').onclick = () => step({ resetGame: true })
addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== frame.contentWindow || e.data?.type !== 'nan.ready') return
  const channel = new MessageChannel()
  port?.close()
  port = channel.port1
  port.onmessage = async ({ data: { id, method, body } }) => {
    if (method === 'log') {
      pushLog({ ts: Date.now(), side: 'client', ...(body ?? {}) })
      return port.postMessage({ type: 'reply', id, result: { ok: true } })
    }
    if (!['view', 'act', 'back'].includes(method))
      return port.postMessage({ type: 'reply', id, error: { message: '请在平台联调存档与回执' } })
    const view = await step({
      action: method === 'act' ? body.action : undefined,
      resetGame: method === 'back',
    })
    port.postMessage({
      type: 'reply',
      id,
      error: view.error,
      result:
        method === 'act'
          ? { commandId: body.commandId, window: view.window, finished: view.status === 'finished' }
          : view,
    })
  }
  e.source.postMessage({ type: 'nan.connect', sdk: 1 }, location.origin, [channel.port2])
  port.postMessage({ type: 'logConfig', config: { remoteLevel: 'info' } })
  step()
})
