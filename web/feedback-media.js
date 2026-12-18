import { fetchData, readJSON } from './api.js'

const maxBytes = 256 * 1024
const tooLarge = '附件过大，请选择 32 MiB 以内的图片或短片'
const badPhoto = '无法读取图片，请选用 JPG、PNG、WebP 或 HEIC/HEIF'
const badVideo = '无法读取动态画面，请从相册导出兼容的 MP4 或选择截图'
export const photoTypes = 'image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif,.heic,.heif'
export const mediaTypes = photoTypes + ',video/quicktime,video/mp4,.mov,.mp4'
export const motionEnabled = async () => (await fetchData('/config.json', readJSON)).feedbackMotion === true

// Inspect file signatures, since photo pickers sometimes omit or replace MIME types.
// Android Motion Photos can append an MP4 after a JPEG or inside a HEIF mpvd box.
function identify(bytes) {
  const tag = (start) => String.fromCharCode(...bytes.subarray(start, start + 4))
  const iso = tag(4) === 'ftyp'
  const heif = iso && /^(hei[cfmsx]|hev[csx]|mif1|msf1|avif|avis)/.test(tag(8))
  const jpeg = bytes[0] === 255 && bytes[1] === 216
  if (jpeg || heif) {
    const view = new DataView(bytes.buffer)
    for (let i = bytes.indexOf(102, 16); i >= 0; i = bytes.indexOf(102, i + 1)) {
      if (bytes[i + 1] !== 116 || tag(i) !== 'ftyp') continue
      const size = view.getUint32(i - 4)
      if (
        size >= 16 &&
        size <= 1024 &&
        i - 4 + size < bytes.length &&
        /^(isom|iso\d|mp4[12]|avc1|hvc1|qt  |M4V |3gp.)$/.test(tag(i + 4))
      )
        return { heif, offset: i - 4 }
    }
    return { heif }
  }
  if (iso || ['moov', 'mdat', 'wide'].includes(tag(4))) return { offset: 0 }
  if (tag(1) === 'PNG\r' || (tag(0) === 'RIFF' && tag(8) === 'WEBP')) return {}
  throw Error(badPhoto)
}

async function decodeHeif(buffer) {
  const worker = new Worker('/feedback-heic.js')
  let timer
  try {
    const pixels = await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => (data ? resolve(data) : reject())
      worker.onerror = reject
      timer = setTimeout(reject, 20000)
      worker.postMessage(buffer, [buffer])
    })
    return await createImageBitmap(pixels)
  } finally {
    clearTimeout(timer)
    worker.terminate()
  }
}

async function still(file, heif, buffer) {
  let image
  try {
    try {
      image = await createImageBitmap(file)
    } catch {
      if (heif) image = await decodeHeif(buffer)
      else {
        image = new Image()
        image.src = await dataUrl(file)
        await image.decode()
      }
    }
    if (!image.width || !image.height || image.width * image.height > 50000000) throw Error()
    const scale = Math.min(1, 1280 / Math.max(image.width, image.height))
    return await encode(image, image.width * scale, image.height * scale, 0)
  } catch {
    throw Error(heif ? '无法解码这张 HEIC/HEIF，请从相册导出 JPG 或视频' : badPhoto)
  } finally {
    image?.close?.()
  }
}

function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

// Preserve text resolution before reducing dimensions. A motion sheet must
// contain exactly 4 × 4 equal, even-sized cells at every quality level.
async function encode(source, width, height, duration) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  const unit = duration ? 8 : 1
  try {
    for (const scale of [1, 0.82, 0.65, 0.5]) {
      canvas.width = Math.max(1, Math.round((width * scale) / unit)) * unit
      canvas.height = Math.max(1, Math.round((height * scale) / unit)) * unit
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
      for (const quality of [0.9, 0.78, 0.64, 0.5]) {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
        if (blob?.type !== 'image/jpeg' || !blob.size) throw Error()
        if (blob.size <= maxBytes) return { blob, duration, preview: await dataUrl(blob) }
      }
    }
    throw Error()
  } finally {
    canvas.width = canvas.height = 0
  }
}

function videoEvent(video, name, start, timeout) {
  return new Promise((resolve, reject) => {
    const finish = (event) => {
      clearTimeout(timer)
      video.removeEventListener(name, finish)
      video.removeEventListener('error', finish)
      if (event?.type === name) resolve()
      else reject(Error(badVideo))
    }
    const timer = setTimeout(finish, timeout)
    video.addEventListener(name, finish)
    video.addEventListener('error', finish)
    start()
  })
}

async function clip(file) {
  const video = document.createElement('video')
  video.muted = video.playsInline = true
  video.preload = 'auto'
  const url = URL.createObjectURL(file)
  const sheet = document.createElement('canvas')
  try {
    await videoEvent(
      video,
      'loadedmetadata',
      () => {
        video.src = url
      },
      6000,
    )
    const { videoWidth: w, videoHeight: h, duration } = video
    if (!w || !h || !Number.isFinite(duration) || duration < 0.25) throw Error(badVideo)
    const ms = Math.min(5000, Math.round(duration * 1000))
    const scale = Math.min(1, 320 / Math.max(w, h))
    const width = Math.max(2, Math.round((w * scale) / 2) * 2)
    const height = Math.max(2, Math.round((h * scale) / 2) * 2)
    sheet.width = width * 4
    sheet.height = height * 4
    const ctx = sheet.getContext('2d')
    const until = Date.now() + 12000
    for (let i = 0; i < 16; i++) {
      await videoEvent(
        video,
        'seeked',
        () => {
          video.currentTime = ((i + 0.5) * ms) / 16000
        },
        Math.max(1, until - Date.now()),
      )
      ctx.drawImage(video, (i % 4) * width, Math.floor(i / 4) * height, width, height)
    }
    const photo = await encode(sheet, sheet.width, sheet.height, ms)
    const fit = Math.min(66 / width, 58 / height)
    return { ...photo, trimmed: duration > 5, frameSize: { width: width * fit, height: height * fit } }
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
    sheet.width = sheet.height = 0
  }
}

export async function compress(file, motion) {
  if (file.size > 32 * 1024 ** 2) throw Error(tooLarge)
  const buffer = await file.arrayBuffer()
  const { heif, offset } = identify(new Uint8Array(buffer))
  if (offset === undefined) return still(file, heif, buffer)
  const enabled = motion ?? (await motionEnabled())
  if (enabled) {
    try {
      return await clip(
        file.slice(offset, file.size, file.type === 'video/quicktime' ? file.type : 'video/mp4'),
      )
    } catch {
      if (!offset) throw Error(badVideo)
    }
  } else if (!offset) throw Error('本站暂未启用短片，请先选择静态图')
  const cover = await still(file.slice(0, offset, file.type), heif, buffer.slice(0, offset))
  return { ...cover, fallback: true }
}
