let context,
  enabled = true
export function activate() {
  if (!enabled || !window.AudioContext) return
  context ??= new AudioContext()
  if (context.state === 'suspended') context.resume().catch(() => {})
}
export function toggle() {
  enabled = !enabled
  activate()
  return enabled
}
const sounds = {
  click: [430, 640],
  draft: [440, 554, 660, 880],
  build: [390, 490],
  place: [210, 145],
  jump: [330, 620],
  count: [420],
  run: [650, 990],
  finish: [523, 659, 784, 1046],
  coin: [920, 1240],
  death: [260, 175, 95],
  score: [390, 523, 659],
  end: [523, 659, 784, 880, 1046],
}
export function play(key) {
  if (!enabled || !context || context.state !== 'running') return
  const notes = sounds[key] || []
  notes.forEach((hz, i) => {
    const at = context.currentTime + i * (key === 'click' ? 0.04 : 0.08)
    const osc = context.createOscillator(),
      gain = context.createGain()
    osc.type = 'triangle'
    osc.frequency.value = hz
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.exponentialRampToValueAtTime(0.088, at + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.18)
    osc.connect(gain)
    gain.connect(context.destination)
    osc.start(at)
    osc.stop(at + 0.2)
  })
}
