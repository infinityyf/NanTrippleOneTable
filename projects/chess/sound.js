let audio,
  enabled = true
export function toggle() {
  enabled = !enabled
  if (enabled) {
    prime()
    click()
  }
  return enabled
}
export function prime() {
  if (!enabled || !window.AudioContext) return
  audio ??= new AudioContext()
  if (audio.state === 'suspended') audio.resume().catch(() => {})
}
function tone(hz, delay, vol, length, pitch = 1) {
  const osc = audio.createOscillator(),
    gain = audio.createGain(),
    t = audio.currentTime + delay
  osc.frequency.setValueAtTime(hz, t)
  osc.frequency.exponentialRampToValueAtTime(hz * pitch, t + length)
  gain.gain.setValueAtTime(0.001, t)
  gain.gain.exponentialRampToValueAtTime(vol, t + 0.003)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length)
  osc.connect(gain).connect(audio.destination)
  osc.start(t)
  osc.stop(t + length + 0.02)
}
export function click(capture = false, check = false) {
  if (!enabled || !audio) return
  tone(901, 0, 0.15, 0.102, 0.45)
  tone(1510, 0.002, 0.075, 0.055, 0.66)
  if (capture) {
    tone(338, 0.052, 0.18, 0.145, 0.54)
    tone(1925, 0.048, 0.068, 0.109, 0.58)
  }
  if (check) {
    tone(698, 0.13, 0.11, 0.37)
    tone(1046, 0.23, 0.075, 0.48)
  }
}
