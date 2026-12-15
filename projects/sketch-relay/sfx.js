// Gentle zero-dependency Web Audio storybook SFX synthesizer with mute toggle.

let ctx = null
let muted = false

function ensureCtx() {
  if (muted) return null
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return null
    ctx = new AC()
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  return ctx
}

function tone(freq, { type = 'sine', start = 0, dur = 0.14, gain = 0.08, endFreq = null } = {}) {
  const ac = ensureCtx()
  if (!ac) return
  const t0 = ac.currentTime + start
  const osc = ac.createOscillator()
  const amp = ac.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t0)
  if (endFreq !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + dur)
  amp.gain.setValueAtTime(0.0001, t0)
  amp.gain.linearRampToValueAtTime(gain, t0 + Math.min(0.018, dur * 0.3))
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  osc.connect(amp)
  amp.connect(ac.destination)
  osc.start(t0)
  osc.stop(t0 + dur + 0.02)
}

export const sfx = {
  isMuted() {
    return muted
  },
  toggleMute() {
    muted = !muted
    if (!muted) this.pop()
    return muted
  },
  pop() {
    tone(520, { type: 'sine', dur: 0.075, gain: 0.055, endFreq: 720 })
  },
  flip() {
    tone(360, { type: 'triangle', dur: 0.09, gain: 0.05, endFreq: 540 })
    tone(620, { type: 'sine', start: 0.05, dur: 0.11, gain: 0.045 })
  },
  splash() {
    tone(320, { type: 'sine', dur: 0.12, gain: 0.06, endFreq: 580 })
    tone(480, { type: 'sine', start: 0.05, dur: 0.1, gain: 0.04, endFreq: 390 })
  },
  correct() {
    tone(523.25, { type: 'triangle', start: 0, dur: 0.16, gain: 0.08 })
    tone(659.25, { type: 'triangle', start: 0.08, dur: 0.18, gain: 0.085 })
    tone(783.99, { type: 'sine', start: 0.16, dur: 0.26, gain: 0.09 })
    tone(1046.5, { type: 'sine', start: 0.24, dur: 0.34, gain: 0.075 })
  },
  close() {
    tone(440, { type: 'sine', start: 0, dur: 0.11, gain: 0.065 })
    tone(493.88, { type: 'sine', start: 0.09, dur: 0.14, gain: 0.065 })
  },
  tick() {
    tone(740, { type: 'triangle', dur: 0.045, gain: 0.04, endFreq: 660 })
  },
  react() {
    tone(587.33, { type: 'sine', dur: 0.08, gain: 0.055, endFreq: 880 })
  },
  fanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5]
    notes.forEach((f, idx) => {
      tone(f, { type: idx % 2 ? 'sine' : 'triangle', start: idx * 0.09, dur: 0.32, gain: 0.075 })
    })
  },
}
