import { gzip } from 'node:zlib'
import { promisify } from 'node:util'

export const mime = {
  html: 'text/html',
  js: 'text/javascript',
  mjs: 'text/javascript',
  ts: 'text/plain',
  css: 'text/css',
  json: 'application/json',
  md: 'text/plain',
  svg: 'image/svg+xml',
  png: 'image/png',
}
export const json = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

export function wantsGzip(req) {
  const items = (req.headers['accept-encoding'] ?? '').toLowerCase().split(',').map((s) => s.trim())
  const item = items.find((s) => /^gzip(?:\s*;|$)/.test(s)) ?? items.find((s) => /^\*(?:\s*;|$)/.test(s))
  if (!item) return false
  const weight = item.match(/;\s*q\s*=\s*([\d.]+)/)
  return !weight || Number(weight[1]) > 0
}

const compress = promisify(gzip)

// Only for public bytes. Concurrent downloads of the same representation
// share one asynchronous compression job. A failure falls back to identity.
export async function sendEncoded(req, res, item) {
  res.setHeader('Vary', 'Accept-Encoding')
  if (!wantsGzip(req)) return res.end(item.body)
  item.gzip ??= compress(item.body).catch(() => {
    item.gzip = undefined
    return null
  })
  const bytes = await item.gzip
  if (res.destroyed) return
  if (bytes) res.setHeader('Content-Encoding', 'gzip')
  res.end(bytes ?? item.body)
}

// Always derive the response from the current transaction. Keep at most one
// representation per public operation, never a user/session snapshot.
export function publicResponses() {
  const last = new Map()
  return (req, res, op, result) => {
    const body = JSON.stringify(result)
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    if (Buffer.byteLength(body) < 1024) return res.end(body)
    let item = last.get(op)
    if (item?.body !== body) {
      item = { body }
      if (body.length <= 512 * 1024) last.set(op, item)
    }
    return sendEncoded(req, res, item)
  }
}
