import { Playback } from '../playback.js'
import { setup } from '../match.js'
import { compile } from '../mechanisms.js'
import assert from 'node:assert/strict'

const level = compile(0, [])
level.list = [{ id: -1, k: 'floor', x: 0, y: 7, w: 36, h: 7, r: 0, owner: 0 }]
// Recorded positions are exact samples of a constant-velocity trajectory.
// Compare consecutive displayed poses, including freezes and backwards steps.
export function measure(hz, jitter, latency = 24) {
  const playback = new Playback()
  playback.latency = latency
  const base = setup([1, 2], [], 1)
  const packets = []
  let last = 0
  for (let i = 0; i < 78; i++) {
    if (jitter && (i === 18 || i === 40 || (latency > 100 && i === 51))) continue
    const ms = i * 50
    const at = Math.max(last + 1, ms + (jitter ? [48, 75, 39, 60, 95, 52, 41, 62][i % 8] : 40))
    last = at
    packets.push({
      at,
      s: {
        ...base,
        phase: 'run',
        time: i * 3,
        tick: i * 3,
        age: i * 3,
        players: base.players.map((p) => ({ ...p, x: 1 + ms * 0.0077, y: 7, vx: 7.7, prev: 2, keys: 2 })),
      },
    })
  }
  let state, prev
  const errors = [[], []],
    pauses = [0, 0],
    back = [0, 0]
  const stride = 7.7 / hz
  for (let i = 0; i < 3.7 * hz; i++) {
    const at = (i * 1000) / hz
    while (packets[0]?.at <= at) {
      const shot = packets.shift()
      state = shot.s
      playback.receive(state, 1, shot.at)
    }
    if (!state) continue
    const poses = playback.sample(state, level, 2, at).map((p) => p.x)
    if (prev && at >= 500)
      for (let seat = 0; seat < 2; seat++) {
        const delta = poses[seat] - prev[seat]
        errors[seat].push(Math.abs(delta / stride - 1))
        if (Math.abs(delta) < 0.001) pauses[seat]++
        if (delta < -0.001) back[seat]++
      }
    prev = poses
  }
  return errors.map((arr, i) => {
    arr.sort((a, b) => a - b)
    return {
      hz,
      jitter,
      seat: i ? 'remote' : 'local',
      frames: arr.length,
      pauses: pauses[i],
      back: back[i],
      p95ErrorPct: +(arr[Math.floor(arr.length * 0.95)] * 100).toFixed(2),
      maxErrorPct: +(arr.at(-1) * 100).toFixed(2),
    }
  })
}
if (import.meta.main) {
  const records = [60, 120, 144].flatMap((hz) => [false, true].flatMap((j) => measure(hz, j)))
  console.table(records)
  if (!process.argv.includes('--baseline'))
    for (const r of records) {
      assert.equal(r.back + r.pauses, 0)
      assert.ok(r.p95ErrorPct < 15)
    }
}
