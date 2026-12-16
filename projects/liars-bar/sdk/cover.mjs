// Signed game cover convention. No filesystem access, URL fetches or image decoding.
export const coverPolicy = {
  path: 'boot/cover.webp',
  maxBytes: 512 * 1024,
  minWidth: 640, maxWidth: 2560,
  minHeight: 300, maxHeight: 1440,
  minRatio: 1.5, maxRatio: 2.4,
  animated: false,
}

export function inspectCover(bytes) {
  const p = coverPolicy
  function check(ok, message = 'WebP 结构无效') {
    if (!ok) throw Error(p.path + ' · ' + message)
  }
  check(Buffer.isBuffer(bytes) && bytes.length <= p.maxBytes, '文件不得超过 512 KiB')
  const tag = (i) => bytes.toString('latin1', i, i + 4)
  check(bytes.length >= 20 && tag(0) === 'RIFF' && tag(8) === 'WEBP' && bytes.readUInt32LE(4) + 8 === bytes.length)
  let canvas, image
  for (let i = 12; i < bytes.length;) {
    check(i + 8 <= bytes.length)
    const type = tag(i), n = bytes.readUInt32LE(i + 4), pos = i + 8
    const end = pos + n + (n & 1)
    check(end <= bytes.length && (!(n & 1) || bytes[end - 1] === 0))
    check(type !== 'ANIM' && type !== 'ANMF', '仅支持静态封面')
    if (type === 'VP8X') {
      check(i === 12 && n === 10)
      check(!(bytes[pos] & 2), '仅支持静态封面')
      canvas = [1 + bytes.readUIntLE(pos + 4, 3), 1 + bytes.readUIntLE(pos + 7, 3)]
    } else if (type === 'VP8 ') {
      check(!image && n > 10 && !(bytes[pos] & 1) && bytes.readUIntBE(pos + 3, 3) === 0x9d012a)
      check((bytes.readUIntLE(pos, 3) >>> 5) < n - 10)
      image = [bytes.readUInt16LE(pos + 6) & 0x3fff, bytes.readUInt16LE(pos + 8) & 0x3fff]
    } else if (type === 'VP8L') {
      check(!image && n > 5 && bytes[pos] === 0x2f)
      const header = bytes.readUInt32LE(pos + 1)
      check(!(header >>> 29))
      image = [(header & 0x3fff) + 1, ((header >>> 14) & 0x3fff) + 1]
    } else {
      check(canvas && ['ICCP', 'ALPH', 'EXIF', 'XMP '].includes(type))
    }
    i = end
  }
  check(image && (!canvas || canvas.every((n, i) => n === image[i])))
  const [width, height] = image
  check(width >= p.minWidth && width <= p.maxWidth && height >= p.minHeight && height <= p.maxHeight,
    '宽度 640–2560 像素，高度 300–1440 像素')
  check(width / height >= p.minRatio && width / height <= p.maxRatio, '横图宽高比须为 1.5–2.4')
  return { width, height }
}
