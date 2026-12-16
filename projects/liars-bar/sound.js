// Procedural WebAudio Foley & Dark Tavern Ambience with automatic Voice-Receiving Ducking.
export function createSound() {
  let ctx = null
  let master = null
  let ambGain = null
  let muted = false
  let ducking = false
  let ambStarted = false

  function ensureCtx() {
    if (muted) return null
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext
      if (!AC) return null
      ctx = new AC()
      master = ctx.createGain()
      master.gain.value = 0.72
      master.connect(ctx.destination)
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    if (!ambStarted) startAmbience()
    return ctx
  }

  function startAmbience() {
    if (!ctx || ambStarted) return
    ambStarted = true
    // Subtle warm smoky tavern room tone + distant low rumble
    const len = ctx.sampleRate * 3
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const ch = buf.getChannelData(0)
    let last = 0
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1
      last = (last + 0.025 * w) / 1.025
      ch[i] = last * 2.2
    }
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.loop = true
    const filt = ctx.createBiquadFilter()
    filt.type = 'lowpass'
    filt.frequency.value = 210
    ambGain = ctx.createGain()
    ambGain.gain.value = ducking ? 0.04 : 0.11
    src.connect(filt)
    filt.connect(ambGain)
    ambGain.connect(master)
    src.start()
  }

  function noiseBurst(dur, freq, q, vol, type = 'bandpass', delay = 0) {
    const c = ensureCtx()
    if (!c) return
    const t0 = c.currentTime + delay
    const buf = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * dur)), c.sampleRate)
    const ch = buf.getChannelData(0)
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1
    const src = c.createBufferSource()
    src.buffer = buf
    const filt = c.createBiquadFilter()
    filt.type = type
    filt.frequency.setValueAtTime(freq, t0)
    filt.Q.value = q
    const g = c.createGain()
    g.gain.setValueAtTime(vol, t0)
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur)
    src.connect(filt)
    filt.connect(g)
    g.connect(master)
    src.start(t0)
    src.stop(t0 + dur + 0.02)
  }

  function tone(f0, f1, dur, type, vol, delay = 0) {
    const c = ensureCtx()
    if (!c) return
    const t0 = c.currentTime + delay
    const osc = c.createOscillator()
    osc.type = type
    osc.frequency.setValueAtTime(f0, t0)
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur)
    const g = c.createGain()
    g.gain.setValueAtTime(vol, t0)
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur)
    osc.connect(g)
    g.connect(master)
    osc.start(t0)
    osc.stop(t0 + dur + 0.02)
  }

  return {
    unlock() {
      ensureCtx()
    },
    setMuted(m) {
      muted = Boolean(m)
      if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 0.72, ctx.currentTime, 0.04)
    },
    isMuted() {
      return muted
    },
    setVoiceDucking(active) {
      ducking = Boolean(active)
      if (ambGain && ctx) {
        ambGain.gain.setTargetAtTime(ducking ? 0.035 : 0.11, ctx.currentTime, 0.08)
      }
    },
    cardSelect() {
      noiseBurst(0.055, 2200, 1.4, 0.18, 'bandpass')
    },
    cardPlay(count = 1) {
      for (let i = 0; i < count; i++) {
        noiseBurst(0.09, 1450 - i * 180, 1.1, 0.28, 'bandpass', i * 0.07)
        tone(175, 92, 0.08, 'triangle', 0.14, i * 0.07)
      }
    },
    deal() {
      for (let i = 0; i < 4; i++) noiseBurst(0.06, 1900, 1.6, 0.14, 'bandpass', i * 0.085)
    },
    callLiar() {
      tone(110, 52, 0.65, 'sawtooth', 0.26)
      tone(164, 78, 0.55, 'triangle', 0.20, 0.04)
      noiseBurst(0.22, 620, 0.8, 0.25, 'lowpass')
    },
    devilCurse() {
      tone(74, 48, 1.25, 'sawtooth', 0.28)
      tone(104, 68, 1.15, 'sawtooth', 0.22, 0.06)
      tone(110, 72, 1.10, 'triangle', 0.18, 0.12)
    },
    spinCylinder() {
      for (let i = 0; i < 8; i++) {
        const d = i * 0.055 + i * i * 0.008
        noiseBurst(0.025, 3800, 3.2, 0.22, 'bandpass', d)
        tone(1450, 900, 0.02, 'square', 0.05, d)
      }
    },
    dryClick() {
      noiseBurst(0.035, 3400, 2.8, 0.36, 'bandpass')
      tone(980, 320, 0.045, 'square', 0.16)
      // Relieved exhale whisper
      noiseBurst(0.32, 820, 0.6, 0.09, 'lowpass', 0.16)
    },
    gunshot() {
      noiseBurst(0.45, 520, 0.5, 0.92, 'lowpass')
      noiseBurst(0.18, 2200, 0.7, 0.78, 'highpass')
      tone(145, 28, 0.38, 'sawtooth', 0.65)
      // Brief subtle ringing aftermath
      tone(2960, 2880, 0.85, 'sine', 0.045, 0.08)
    },
    heartbeat() {
      tone(64, 38, 0.14, 'sine', 0.28)
      tone(58, 34, 0.16, 'sine', 0.20, 0.18)
    },
    knock() {
      tone(150, 72, 0.07, 'triangle', 0.24)
      tone(145, 68, 0.07, 'triangle', 0.22, 0.13)
    },
    victory() {
      tone(220, 220, 0.65, 'triangle', 0.16)
      tone(277, 277, 0.65, 'triangle', 0.14, 0.12)
      tone(330, 330, 0.85, 'triangle', 0.18, 0.24)
    },
  }
}
