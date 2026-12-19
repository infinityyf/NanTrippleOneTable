// The same numeric identities are verified by the protected reviewer and the
// production delivery worker. Repository membership is rechecked by GitHub CI.
const authors = new Set([
  23354228, // infinityyf
  38678895, // jiangzuojiben
  24535621, // HitTheFloor2
])
export const capabilityNames = Object.freeze(['voice', 'realtime', 'bot'])
export const trustedAuthor = (id) => authors.has(id)
export const canReviewSupportingChange = trustedAuthor
export const actionsBot = 41898282
export const capabilities = (contract) => capabilityNames.map((k) => (contract?.[k] ? '1' : '0')).join('')
// Human reviews and the limited asset path do not carry a trusted CI proof.
export const requiresOwner = (next, old, authorId) =>
  [...next].some((v, i) => v === '1' && old[i] !== '1' && !(capabilityNames[i] && trustedAuthor(authorId)))
