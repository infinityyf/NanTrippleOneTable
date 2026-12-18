import { parentPort, workerData } from 'node:worker_threads'
import { api } from './schema.js'
import { hash } from './security.js'
import { openFeedback } from './feedback-store.js'

const store = openFeedback(workerData.path, workerData.options)

// Accept a single bounded baseline canvas JPEG, without EXIF or a trailer. Chrome embeds ICC.
// The sender fully decodes and rewrites pixels in isolation before sending to Feishu.
function canvasJPEG(p) {
  if (p.length < 32 || p.length > 262144 || p.readUInt16BE() !== 0xffd8) return false
  let frame = false,
    profile = false
  for (let pos = 2; pos + 4 <= p.length;) {
    if (p[pos++] !== 255) return false
    const marker = p[pos++],
      size = p.readUInt16BE(pos)
    if (size < 2 || pos + size > p.length) return false
    if (marker === 0xc0) {
      if (frame || size < 11 || p[pos + 2] !== 8) return false
      const h = p.readUInt16BE(pos + 3),
        w = p.readUInt16BE(pos + 5)
      if (!w || !h || w > 1280 || h > 1280) return false
      frame = { w, h }
    } else if (marker === 0xda) {
      if (!frame || size < 8 || pos + size + 2 >= p.length) return false
      for (let i = pos + size; i < p.length - 2; i++) {
        if (p[i] !== 255) continue
        const next = p[++i]
        if (next !== 0 && (next < 0xd0 || next > 0xd7)) return false
      }
      return p.readUInt16BE(p.length - 2) === 0xffd9 && frame
    } else if (marker === 0xe2) {
      if (profile || size < 16 || size > 4096 || p.toString('latin1', pos + 2, pos + 14) !== 'ICC_PROFILE\0')
        return false
      profile = true
    } else if (marker === 0xe0) {
      if (size !== 16 || p.toString('latin1', pos + 2, pos + 7) !== 'JFIF\0') return false
    } else if (![0xc4, 0xdb, 0xdd].includes(marker)) return false
    pos += size
  }
  return false
}
async function parse({ bytes, type, op }) {
  let fields
  const pictures = []
  const sizes = []
  try {
    if (op === 'feedback') fields = JSON.parse(Buffer.from(bytes).toString())
    else {
      fields = Object.create(null)
      const form = await new Response(bytes, { headers: { 'Content-Type': type } }).formData()
      for (const [key, value] of form) {
        if (key === 'pictures') {
          if (
            typeof value === 'string' ||
            value.type !== 'image/jpeg' ||
            pictures.length >= 2 ||
            value.size > 262144
          )
            return { error: 'BAD_IMAGE' }
          const photo = Buffer.from(await value.arrayBuffer())
          const size = canvasJPEG(photo)
          if (!size) return { error: 'BAD_IMAGE' }
          sizes.push(size)
          pictures.push(photo)
        } else {
          if (typeof value !== 'string' || Object.hasOwn(fields, key)) return { error: 'INVALID' }
          fields[key] = value
        }
      }
      fields.pictures = pictures.map(hash)
    }
  } catch {
    return { error: 'INVALID' }
  }
  const result = api[op].input.safeParse(fields)
  if (!result.success || (result.data.roomId && result.data.matchId)) return { error: 'INVALID' }
  const { commandId, pictures: hashes, ...data } = result.data
  if (data.motionMs !== undefined) {
    if (!workerData.options.motion) return { error: 'MOTION_DISABLED' }
    const durations = data.motionMs.split(',').map(Number)
    if (
      durations.length !== pictures.length || !durations.some(Boolean) ||
      durations.some((ms, i) => ms && (ms < 250 || ms > 5000 || sizes[i].w % 8 || sizes[i].h % 8))
    ) return { error: 'BAD_IMAGE' }
    data.motionMs = durations
  }
  return { command: commandId, data, pictures, fingerprint: hash(JSON.stringify([data, hashes])) }
}
parentPort.on('message', async ({ id, op, value }) => {
  try {
    const result =
      op === 'parse'
        ? await parse(value)
        : op === 'save'
          ? store.save(value)
          : store.reserve('in', value.size, Date.now(), value.actor)
            ? {}
            : { error: 'IMAGES_BUSY' }
    parentPort.postMessage({ id, result })
  } catch {
    parentPort.postMessage({ id, result: { error: 'UNAVAILABLE' } })
  }
})
