// Local preview only. The released iframe uses the platform's MessageChannel.
const select = document.querySelector('#seat')
const size = document.querySelector('#count')
const frame = document.querySelector('iframe')
let port,
  current = 0,
  post = 0
async function step(input = {}) {
  const seq = ++post
  const seat = Number(select.value) || 1
  const answer = await fetch('/step', { method: 'POST', body: JSON.stringify({ seat, ...input }) }).then(
    (r) => r.json(),
  )
  if (answer.error || seq !== post || input.receipt) return answer
  const { view, stamp } = answer
  current = stamp
  if (select.options.length !== view.players.length + 1) {
    select.replaceChildren()
    for (const p of view.players) select.add(new Option(p.name, p.seat))
    select.add(new Option('观众', -1))
    size.value = view.players.length
    select.value = view.me.seat ?? -1
  }
  port?.postMessage({ type: 'view', view })
  return answer
}
select.onchange = () => step()
document.querySelector('button').onclick = () => {
  select.value = '1'
  step({ resetGame: Number(size.value) })
}
addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== frame.contentWindow || e.data?.type !== 'nan.ready') return
  const channel = new MessageChannel()
  port?.close()
  port = channel.port1
  port.onmessage = async ({ data: { id, method, body } }) => {
    if (method === 'back') {
      select.focus()
      return port.postMessage({ type: 'reply', id, result: { ok: true } })
    }
    if (!['view', 'act', 'receipt'].includes(method))
      return port.postMessage({ type: 'reply', id, error: { message: '本局不使用个人存档' } })
    try {
      const reply = await step(
        method === 'act' ? body : method === 'receipt' ? { receipt: body.commandId } : {},
      )
      port.postMessage({
        type: 'reply',
        id,
        error: reply.error,
        result: method === 'view' ? reply.view : reply.result,
      })
    } catch {
      port.postMessage({ type: 'reply', id, error: { code: 'NETWORK', message: '预览连接异常' } })
    }
  }
  e.source.postMessage({ type: 'nan.connect', sdk: 1 }, location.origin, [channel.port2])
  step()
})
setInterval(async () => {
  try {
    const stamp = await fetch('/stamp', { cache: 'no-store' }).then((r) => r.text())
    if (port && +stamp !== current) await step()
  } catch {}
}, 1100)
