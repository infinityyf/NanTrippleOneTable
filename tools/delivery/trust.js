// Platform-owned. The logged-in account must still have repository write access.
// Keep numeric identities in the runtime allowlist as well as in the signer.
const authors = new Set([
  23354228, // infinityyf
  38678895, // jiangzuojiben
])
export const trustedAuthor = (id) => authors.has(id)
export const actionsBot = 41898282
export const capabilities = (contract) =>
  ['voice', 'realtime', 'bot'].map((k) => (contract?.[k] ? '1' : '0')).join('')
export const elevated = (next, old) => [...next].some((v, i) => v === '1' && old[i] !== '1')
