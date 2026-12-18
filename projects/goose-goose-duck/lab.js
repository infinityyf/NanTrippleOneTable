const select = document.querySelector('#seat'),
  n = document.querySelector('#n'),
  frame = document.querySelector('iframe')
for (let i = 4; i <= 12; i++) n.add(new Option(i + '人', i, i === 8, i === 8))
let port,
  busy = false,
  epoch = 0
async function step(input = {}) {
  const which = epoch
  const result = await fetch('/step', {
    method: 'POST',
    body: JSON.stringify({ seat: Number(select.value) || 1, ...input }),
  }).then((r) => r.json())
  if (which === epoch && result.data) {
    if (select.options.length !== result.players.length + 1 || select.dataset.match !== result.matchId) {
      n.value = result.players.length
      document.querySelector('#bots').value = result.players.some((p) => p.bot) ? '1' : '0'
      select.dataset.match = result.matchId
      select.innerHTML = ''
      for (const p of result.players) select.add(new Option(p.name + (p.bot ? ' · 陪练' : ''), p.seat))
      select.add(new Option('观众', -1))
    }
    port.postMessage({ type: 'view', view: result })
  }
  return result
}
select.onchange = () => {
  epoch++
  step()
}
document.querySelector('button').onclick = () => {
  epoch++
  select.value = '1'
  step({ resetGame: Number(n.value), human: Number(document.querySelector('#bots').value) })
}
addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== frame.contentWindow || e.data?.type !== 'nan.ready') return
  const channel = new MessageChannel()
  port?.close()
  port = channel.port1
  port.onmessage = async ({ data: { id, method, body } }) => {
    const result =
      method === 'log' ? { ok: true } : method === 'openVoice' ? { ok: false } : await step({ method, body })
    port.postMessage({ type: 'reply', id, error: result.error, result })
    if (method === 'act') step()
    if (method === 'back' && confirm('本机试玩共用一局。确定结束本局并返回开局设置吗？'))
      document.querySelector('button').click()
  }
  e.source.postMessage({ type: 'nan.connect', sdk: 1 }, location.origin, [channel.port2])
  step()
})
setInterval(async () => {
  if (port && !busy && !document.hidden) {
    busy = true
    try {
      await step()
    } finally {
      busy = false
    }
  }
}, 65)
