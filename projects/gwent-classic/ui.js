import { asset, hasAsset } from './sdk/resources.js'

export function safeAsset(path) {
  return hasAsset(path) ? asset(path) : ''
}

export function cardImg(card, detail = false) {
  if (!card) return ''
  const path = `${detail ? 'detail' : 'play'}/cards/${card.asset}.webp`
  if (hasAsset(path)) return asset(path)
  const fallback = `play/cards/${card.asset}.webp`
  return hasAsset(fallback) ? asset(fallback) : ''
}

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag)
  if (typeof attrs === 'string') {
    node.textContent = attrs
  } else if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue
      if (k === 'class') node.className = v
      else if (k === 'text') node.textContent = String(v)
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v)
      else if (v === true) node.setAttribute(k, '')
      else node.setAttribute(k, String(v))
    }
  }
  for (const ch of children.flat()) {
    if (ch === null || ch === undefined || ch === false) continue
    node.append(typeof ch === 'string' || typeof ch === 'number' ? document.createTextNode(String(ch)) : ch)
  }
  return node
}

export function createAudioController(log) {
  const sfxCache = new Map()
  const bgmTracks = ['play/bgm/gwent_mix_1.ogg', 'play/bgm/gwent_mix_2.ogg', 'play/bgm/gwent_mix_3.ogg'].filter((p) =>
    hasAsset(p),
  )
  let sfxEnabled = true
  let bgmEnabled = false
  let bgmIndex = 0
  let bgmEl = null

  function ensureBgm() {
    if (bgmEl || bgmTracks.length === 0) return bgmEl
    bgmEl = new Audio()
    bgmEl.volume = 0.28
    bgmEl.preload = 'none'
    bgmEl.addEventListener('ended', () => {
      if (!bgmEnabled || bgmTracks.length === 0) return
      bgmIndex = (bgmIndex + 1) % bgmTracks.length
      bgmEl.src = asset(bgmTracks[bgmIndex])
      bgmEl.play().catch(() => {})
    })
    return bgmEl
  }

  return {
    get sfxEnabled() {
      return sfxEnabled
    },
    get bgmEnabled() {
      return bgmEnabled
    },
    get hasBgm() {
      return bgmTracks.length > 0
    },
    setSfx(on) {
      sfxEnabled = Boolean(on)
    },
    setBgm(on) {
      bgmEnabled = Boolean(on)
      if (!bgmEnabled) {
        bgmEl?.pause()
        return
      }
      const audio = ensureBgm()
      if (!audio) return
      if (!audio.src) audio.src = asset(bgmTracks[bgmIndex])
      audio.play().catch((err) => {
        log?.warn('bgm_autoplay_blocked', '等待用户交互后播放背景音乐', { name: err?.name || 'Error' })
      })
    },
    playSfx(name) {
      if (!sfxEnabled || !name) return
      const key = `play/sfx/${name}.mp3`
      if (!hasAsset(key)) return
      try {
        let base = sfxCache.get(key)
        if (!base) {
          base = new Audio(asset(key))
          base.volume = 0.55
          sfxCache.set(key, base)
        }
        const clone = base.cloneNode()
        clone.volume = 0.55
        clone.play().catch(() => {})
      } catch {
        // Ignore audio errors on headless/restricted environments
      }
    },
    stopAll() {
      bgmEl?.pause()
    },
  }
}

export function showToast(msg) {
  const box = document.getElementById('toast')
  if (!box) return
  box.textContent = msg
  box.classList.add('show')
  clearTimeout(box._timer)
  box._timer = setTimeout(() => box.classList.remove('show'), 2600)
}
