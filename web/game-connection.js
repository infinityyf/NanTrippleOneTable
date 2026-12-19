import { useEffect, useState } from 'preact/hooks'
import { fetchData } from './network/http.js'

// Use the exact version origin for both preconnect and navigation. External
// games are only contacted on entry, never as a side effect of room selection.
export function gamePage(game, config) {
  if (!game || !config?.gameOrigin) return null
  if (!game.bundleId) return game.entry || null
  const url = new URL(config.gameOrigin)
  const localSite = game.resourceFormat === 1 && url.hostname === 'localhost' ? 'game-' + game.id + '.' : ''
  const prefix = config.bundlePrefix === 'b-' ? 'b-' : ''
  url.hostname = prefix + game.bundleId + '.' + localSite + url.hostname
  return new URL('/index.html', url).href
}

function initialConfig() {
  try {
    const value = document.querySelector('meta[name="nan-config"]')?.content
    if (value) return JSON.parse(decodeURIComponent(value))
  } catch {
    // Older shells can still start with /config.json.
  }
}

function readConfig() {
  return fetchData('/config.json', res => {
    if (!res.ok) throw Error('平台配置暂不可用')
    return res.json()
  })
}

export function useGameConnection(game) {
  useEffect(() => {
    if (!game?.bundleId || navigator.connection?.saveData) return
    let stale = false
    const link = document.createElement('link')
    link.rel = 'preconnect'
    const config = initialConfig()
    const ready = config ? Promise.resolve(config) : readConfig()
    ready.then(config => {
      if (stale) return
      link.href = new URL(gamePage(game, config)).origin
      document.head.appendChild(link)
    }).catch(() => {}) // A hint must never block room selection or launch.
    return () => {
      stale = true
      link.remove()
    }
  }, [game?.bundleId])
}

// The shell supplies initial settings. Revalidate on reconnect, resume and
// periodically so temporary logging overrides and voice availability can expire.
export function useGameConfig(setStatus) {
  const [config, setConfig] = useState(initialConfig)
  const [settings] = useState(() => {
    let closed = false, pending, retry, hasConfig = !!config?.gameOrigin
    async function configure(delay = 500) {
      if (closed || pending) return
      pending = readConfig()
      try {
        const next = await pending
        if (closed) return
        clearTimeout(retry)
        hasConfig = true
        setConfig(next)
      } catch {
        if (closed || hasConfig) return
        clearTimeout(retry)
        setStatus('正在重新连接游戏服务…')
        retry = setTimeout(() => configure(Math.min(delay * 2, 8000)), delay)
      } finally {
        pending = null
      }
    }
    function start() {
      closed = false
      if (!hasConfig) configure()
      const timer = setInterval(() => {
        if (!document.hidden && navigator.onLine) configure()
      }, 30000)
      return () => {
        closed = true
        clearTimeout(retry)
        clearInterval(timer)
      }
    }
    return { start, configure }
  })
  useEffect(settings.start, [])
  return { config, configure: settings.configure }
}
