import { asset, hasAsset } from './sdk/resources.js'
import { calls, names } from './tiles.js'
let context,
  unlocked = false,
  enabled = false,
  dialect = 'cn'
const audio = new Audio()
audio.preload = 'none'
export function selectVoice(code) {
  dialect = code
  audio.pause()
}
export function toggle(on) {
  enabled = on
  if (!on) audio.pause()
  else unlock()
}
export function unlock() {
  if (unlocked) return
  const AudioCtx = window.AudioContext || window.webkitAudioContext
  if (AudioCtx) {
    context = new AudioCtx()
    context.resume().catch(() => {})
  }
  unlocked = true
}
export function call(n) {
  if (!enabled || !unlocked || n < 0) return
  const key = 'play/' + dialect + '-' + n + '.mp3'
  if (!hasAsset(key)) return
  audio.pause()
  audio.src = asset(key)
  audio.volume = 0.72
  audio.play().catch(() => {})
}
function click(frequency, offset, length, volume) {
  if (!context || !enabled) return
  const time = context.currentTime + offset
  const osc = context.createOscillator(),
    gain = context.createGain()
  osc.type = 'sine'
  osc.frequency.value = frequency
  osc.frequency.exponentialRampToValueAtTime(frequency * 0.71, time + length)
  gain.gain.setValueAtTime(volume, time)
  gain.gain.exponentialRampToValueAtTime(0.0001, time + length)
  osc.connect(gain).connect(context.destination)
  osc.start(time)
  osc.stop(time + length)
}
export function tileSound(phase) {
  if (!enabled || !unlocked || document.hidden) return
  const softness = phase === 'wash' ? 0.33 : phase === 'stack' ? 0.78 : 0.53
  const f = phase === 'wash' ? 842 : phase === 'deal' ? 1160 : 1350
  click(f, 0, 0.052, 0.066 * softness)
  click(f * 2.08, 0.005, 0.025, 0.039 * softness)
  click(f * 0.59, 0.016, 0.069, 0.064 * softness)
}
export function play(events, me) {
  if (!enabled || !unlocked || !events.length) return
  const e =
    events.findLast((x) => x.kind === '聊天' && x.voice >= 0) ||
    events.findLast((x) => ['胡', '自摸', '杠上开花', '抢杠胡', '一炮多响', '流局'].includes(x.kind)) ||
    events.findLast((x) => !['摸牌', '聊天', '结算', '开局'].includes(x.kind)) ||
    events.findLast((x) => x.kind === '摸牌' && x.seat === me)
  if (!e) return
  if (e.kind === '聊天') return call(names.length + calls.length + e.voice)
  if (e.kind === '出牌' || e.kind === '摸牌') {
    click(1290, 0, 0.055, 0.115)
    click(690, 0.014, 0.082, 0.09)
    click(2710, 0, 0.04, 0.03)
  } else {
    click(784, 0, 0.15, 0.07)
    click(1175, 0.072, 0.25, 0.065)
  }
  if (e.kind === '出牌' || e.kind === '补花') call(e.tile)
  else if (calls.includes(e.kind)) call(names.length + calls.indexOf(e.kind))
}
