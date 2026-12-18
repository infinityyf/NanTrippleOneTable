import { connect } from './sdk/client.js'
import { createGameLogger } from './sdk/log.js'
import host from '/config.js'
import { mount } from './ui.js'
const room = mount({
  back: () => sdk.back(),
  refresh: () => sdk.refresh(),
  async act(action, view) {
    const id = crypto.randomUUID()
    try {
      await sdk.act(action, view.window, id)
    } catch (error) {
      log.warn('act_failed', error, { window: view.window })
      try {
        await sdk.receipt(id)
      } catch {
        throw error
      } finally {
        await sdk
          .refresh()
          .then(room.update)
          .catch(() => {})
      }
    }
  },
})
const sdk = connect({ host, onView: room.update, onStatus: room.online })
const log = createGameLogger({ sdk, captureGlobal: true })
sdk.connected.catch((e) => {
  log.error('sdk_connect_failed', e)
  room.notify('无法连接房间，请重新进入')
})
