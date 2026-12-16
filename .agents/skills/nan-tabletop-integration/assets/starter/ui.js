import { connect } from './sdk/client.js'
import { createGameLogger } from './sdk/log.js'
import host from '/config.js'

export function el(tag, text, cls, fn) {
  const x = document.createElement(tag)
  if (text !== null) x.textContent = text
  if (cls) x.className = cls
  if (fn) x.onclick = fn
  return x
}
export const nameOf = (view, s) => view.players.find((p) => p.seat === s)?.name ?? '旁观者'
export function mount(draw) {
  const root = document.querySelector('main')
  const info = document.querySelector('output')
  let pending = false
  const sdk = connect({
    host,
    onView: (view) => {
      const act = async (action) => {
        if (!view.canAct || pending) return
        pending = true
        info.textContent = ''
        const id = crypto.randomUUID()
        try {
          await sdk.act(action, view.window, id)
        } catch (e) {
          log.warn('act_failed', e, { window: view.window })
          try {
            await sdk.receipt(id)
          } catch {
            info.textContent = e.message
          }
          await sdk.refresh().catch(() => {})
        } finally {
          pending = false
        }
      }
      root.replaceChildren()
      if (view.status === 'finished') {
        const best = Math.max(...view.results.map((s) => s.score))
        const winners = view.results.filter((row) => row.score === best)
        const caption =
          winners.length === view.results.length && winners.length > 1
            ? '平局'
            : winners.map((row) => nameOf(view, row.seat)).join('、') + ' · ' + best + ' 分'
        root.append(el('strong', '对局结束　' + caption))
      } else if (view.status === 'aborted') root.append(el('strong', '房主已结束对局'))
      draw(root, view, act, log)
      if (view.status !== 'active') root.append(el('button', '返回房间', 'primary', () => sdk.back()))
    },
  })
  const log = createGameLogger({ sdk, captureGlobal: true })
  sdk.connected.catch((e) => {
    log.error('sdk_connect_failed', e, { kind: 'sdk' })
    info.textContent = e.message
  })
  return { sdk, log }
}
