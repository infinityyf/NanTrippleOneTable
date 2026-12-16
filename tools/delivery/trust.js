// Platform-owned. The logged-in account must still have repository write access.
// Keep numeric identities in the runtime allowlist as well as in the signer.
// Trust for standard builds does not grant new contract capabilities by default.
const gameMaintainer = 38678895 // jiangzuojiben
const authors = new Map([
  [23354228, []], // infinityyf
  [gameMaintainer, ['voice', 'realtime', 'bot']],
])
export const capabilityNames = Object.freeze(['voice', 'realtime', 'bot'])
export const trustedAuthor = (id) => authors.has(id)
export const canReviewSupportingChange = (id) => id === gameMaintainer && trustedAuthor(id)
export const actionsBot = 41898282
export const capabilities = (contract) => capabilityNames.map((k) => (contract?.[k] ? '1' : '0')).join('')
// Omit the author for ordinary reviews. Only a verified CI proof may use a grant.
export const requiresOwner = (next, old, authorId) =>
  [...next].some((v, i) => v === '1' && old[i] !== '1' && !authors.get(authorId)?.includes(capabilityNames[i]))
