const countSel = document.querySelector('#count')
const select = document.querySelector('#seat')
const host = document.querySelector('#host')
const frame = document.querySelector('iframe')
let port
let lastSeatCount = 0

function syncOptions(result) {
  if (lastSeatCount === result.players.length && select.options.length > 0) return
  lastSeatCount = result.players.length
  select.innerHTML = ''
  host.innerHTML = ''
  for (const p of result.players) select.add(new Option(p.name, p.seat))
  select.add(new Option('观众', -1))
  for (const p of result.players) host.add(new Option(p.name, p.seat))
  host.add(new Option('未入座', ''))
  select.value = String(result.data.activeSeat ?? result.players[0].seat)
}

async function step(input = {}) {
  const chosenSeat = select.value === '' ? 1 : Number(select.value)
  const result = await fetch('/step', {
    method: 'POST',
    body: JSON.stringify({ seat: chosenSeat, ...input }),
  }).then((r) => r.json())
  if (!result.error) {
    syncOptions(result)
    host.value = result.hostSeat ?? ''
    port.postMessage({ type: 'view', view: result })
  }
  return result
}

countSel.onchange = async () => {
  const res = await step({ count: Number(countSel.value), resetGame: true })
  if (!res.error && res.data?.activeSeat) {
    select.value = String(res.data.activeSeat)
    await step()
  }
}
select.onchange = () => step()
host.onchange = () => step({ transfer: Number(host.value) || null })
document.querySelector('#reset').onclick = async () => {
  const res = await step({ resetGame: true })
  if (!res.error && res.data?.activeSeat) {
    select.value = String(res.data.activeSeat)
    await step()
  }
}
document.querySelector('#botStep').onclick = () => step({ botStep: true })
document.querySelector('#follow').onclick = async () => {
  const res = await step()
  if (!res.error && res.data?.activeSeat) {
    select.value = String(res.data.activeSeat)
    await step()
  }
}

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
