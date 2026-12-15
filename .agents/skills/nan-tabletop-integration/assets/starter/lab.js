const select = document.querySelector('select')
const host = document.querySelector('#host')
const frame = document.querySelector('iframe')
let port
async function step(input = {}) {
  const result = await fetch('/step', {
    method: 'POST',
    body: JSON.stringify({ seat: Number(select.value) || 1, ...input }),
  }).then((r) => r.json())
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
document.querySelector('button').onclick = () => step({ resetGame: true })
addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== frame.contentWindow || e.data?.type !== 'nan.ready') return
  const channel = new MessageChannel()
  port?.close()
  port = channel.port1
  port.onmessage = async ({ data: { id, method, body } }) => {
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
  step()
})
