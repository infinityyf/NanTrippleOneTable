import { verify } from 'node:crypto'
import { z } from 'zod'
import { gameId, version } from '../../server/schema.js'
import { ensure, hash } from '../../server/security.js'
export const repository = 'infinityyf/NanTrippleOneTable'
export const branch = 'nan-delivery'
const sha = z.string().regex(/^[a-f0-9]{64}$/)
const signature = z.string().regex(/^[A-Za-z0-9+/]{86}==$/)
const counter = z.int().positive()
const base = { id: gameId, version, generation: counter }
export const baseline = z.strictObject({ ...base, policy: z.literal('observe'), digest: sha })
export const approval = z.strictObject({
  ...base,
  policy: z.literal('when-idle'),
  revision: z.int().nonnegative(),
  previous: version.nullable(),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  sha256: sha,
  signature,
  bundleId: z.string().regex(/^[a-f0-9]{32}$/),
  expires: counter,
  certificate: signature,
})
export const automaticBranch = 'nan-automatic'
const automaticApproval = approval.extend({
  policy: z.literal('scheduled'),
  publisher: z.string().regex(/^[A-Za-z0-9+/]{58,60}={0,2}$/),
  pr: counter,
  run: counter,
  reviewer: counter,
  trustedAuthor: counter.optional(),
  proofRun: counter.optional(),
  head: z.string().regex(/^[a-f0-9]{40}$/),
})
export const automaticChannel = z.strictObject({
  format: z.literal('nan-automatic-v1'),
  origin: z.url(),
  generation: counter,
  games: z.array(automaticApproval).max(1000),
})
export const channel = z.strictObject({
  format: z.literal('nan-delivery-v1'),
  origin: z.url(),
  generation: counter,
  games: z.array(z.discriminatedUnion('policy', [baseline, approval])).max(1000),
})
export function readChannel(bytes, key, origin, automatic = false) {
  const envelope = z.strictObject({ payload: z.string(), signature }).parse(JSON.parse(bytes))
  ensure(
    verify(null, Buffer.from(envelope.payload), key, Buffer.from(envelope.signature, 'base64')),
    'BAD_APPROVAL',
    '平台签名错误',
  )
  const data = (automatic ? automaticChannel : channel).parse(JSON.parse(envelope.payload))
  ensure(
    data.origin === origin &&
      new Set(data.games.map((g) => g.id)).size === data.games.length &&
      data.games.every((g) => g.generation <= data.generation),
    'BAD_CHANNEL',
    '站点或清单不匹配',
  )
  return { data, digest: hash(envelope.payload), envelope }
}
export function bundle(data) {
  return hash(
    JSON.stringify(data.manifest) +
      JSON.stringify(data.files) +
      (data.resources ? JSON.stringify(data.resources) : ''),
  ).slice(0, 32)
}
export function newer(a, b) {
  const normalized = (v) => v.split('.').reduce((n, x) => 10000 * n + Number(x), 0)
  return normalized(a) > normalized(b)
}
