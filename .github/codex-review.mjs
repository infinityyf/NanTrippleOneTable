// Only loaded from the protected main checkout. Never execute files from a PR.
import { setTimeout as pause } from 'node:timers/promises'

const header = '<!-- codex-pull-request-review-summary -->'
const marker = /^<!-- codex-review-state:v1 (\{.*\}) -->$/

function verdict(review, head) {
  if (review?.commit_sha !== head) return 'waiting'
  if (['running', 'queued', 'pending'].includes(review.status)) return 'waiting'
  if (review.status !== 'completed') return 'unknown'
  if (review.has_any_findings === true || review.has_unresolved_findings === true) return 'findings'
  return review.has_any_findings === false && review.has_unresolved_findings === false ? 'passed' : 'unknown'
}

// GitHub supplies the author. Text, reactions and comments by other accounts cannot approve.
export function codexState(comments, head) {
  if (!/^[a-f0-9]{40}$/.test(head) || !Array.isArray(comments) || comments.length >= 100) return 'unknown'
  const summaries = comments.filter(
    ({ user, body }) =>
      user?.id === 199175422 &&
      user.type === 'Bot' &&
      user.login === 'chatgpt-codex-connector[bot]' &&
      typeof body === 'string' &&
      body.startsWith(header),
  )
  if (!summaries.length) return 'waiting'
  if (summaries.length !== 1) return 'unknown'
  const [title, line] = summaries[0].body.split(/\r?\n/, 2)
  const match = marker.exec(line)
  if (title !== header || !match) return 'unknown'
  try {
    const { code_review: code, security_review: security } = JSON.parse(match[1])
    if (!code?.commit_sha || !security || !Object.hasOwn(security, 'status')) return 'unknown'
    const state = verdict(code, head)
    if (state !== 'passed') return state
    // Security review is optional. A review of this head must also finish cleanly.
    if (security.commit_sha === head) return verdict(security, head)
    if (security.status !== null && !security.commit_sha) return 'unknown'
    return 'passed'
  } catch {
    return 'unknown'
  }
}

export const readCodex = async (api, pr) =>
  codexState(await api('issues/' + pr.number + '/comments?per_page=100'), pr.head.sha)

export function samePull(pr, current) {
  return (
    current.number === pr.number &&
    current.state === 'open' &&
    current.draft === false &&
    current.base.ref === 'main' &&
    current.base.sha === pr.base.sha &&
    current.head.sha === pr.head.sha &&
    !current.labels.some((label) => label.name === 'manual-review')
  )
}

// Bound the wait to this event. No scheduled job, no externally supplied URLs or write operations.
export async function waitForCodex(api, pr, sleep = pause) {
  const timeout = Date.now() + 12 * 60_000
  for (let i = 0; i <= 36 && Date.now() < timeout; i++) {
    const state = await readCodex(api, pr)
    if (state !== 'waiting') return state
    if (i === 36) break
    await sleep(20_000)
    if (!samePull(pr, await api('pulls/' + pr.number))) return 'changed'
  }
  return 'timeout'
}
