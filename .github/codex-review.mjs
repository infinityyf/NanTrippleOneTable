// Only loaded from the protected main checkout. Never execute files from a PR.
import { setTimeout as pause } from 'node:timers/promises'

const header = '<!-- codex-pull-request-review-summary -->'
const marker = /^<!-- codex-review-state:v1 (\{.*\}) -->$/
const official = (u) => u?.id === 199175422 && u.type === 'Bot' && u.login === 'chatgpt-codex-connector[bot]'

// Filter notification noise. Never take a verdict, SHA or build ID from the event.
export function codexSignal({ action, issue, comment }) {
  if (
    !['created', 'edited'].includes(action) ||
    !issue?.pull_request ||
    issue.state !== 'open' ||
    !Number.isSafeInteger(issue.number) ||
    issue.number < 1 ||
    !official(comment?.user) ||
    !comment.body?.startsWith(header)
  )
    return
  return issue.number
}

function verdict(review, head) {
  if (review?.commit_sha !== head) return 'waiting'
  if (['running', 'queued', 'pending'].includes(review.status)) return 'waiting'
  if (review.status !== 'completed') return 'unknown'
  if (review.has_any_findings === true || review.has_unresolved_findings === true) return 'findings'
  return review.has_any_findings === false && review.has_unresolved_findings === false ? 'passed' : 'unknown'
}

// GitHub supplies the author. Text, reactions and comments by other accounts cannot approve.
export function codexState(comments, head, checkPriority = false) {
  if (!/^[a-f0-9]{40}$/.test(head) || !Array.isArray(comments) || comments.length >= 100) return 'unknown'
  const summaries = comments.filter(
    ({ user, body }) => official(user) && typeof body === 'string' && body.startsWith(header),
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
    if (state !== 'passed' && state !== 'findings') return state
    // A P3 code comment never clears a separate security review.
    if (security.commit_sha === head && verdict(security, head) !== 'passed') return verdict(security, head)
    if (security.status !== null && !security.commit_sha) return 'unknown'
    if (
      state === 'findings' &&
      checkPriority &&
      code.has_any_findings === true &&
      typeof code.has_unresolved_findings === 'boolean'
    )
      return 'check-priority'
    return state
  } catch {
    return 'unknown'
  }
}

// The summary contains booleans, not severities. Require an official review and
// all of its inline findings, scoped to this exact head. Never parse developer text.
const receipt = '<!-- codex-review-receipt:v1 -->'
const finding = '<!-- codex-code-review-finding:v1 -->'
const p3 =
  /^\*\*<sub><sub>!\[P3 Badge\]\(https:\/\/img\.shields\.io\/badge\/P3-lightgrey\?style=flat\)<\/sub><\/sub>\s+/
const priority = /!\[P\d+ Badge\]/g
async function onlyP3(api, pr) {
  const path = 'pulls/' + pr.number + '/reviews'
  const rows = await api(path + '?per_page=100')
  if (!Array.isArray(rows) || rows.length >= 100) return false
  const reviews = rows.filter((r) => official(r.user) && r.commit_id === pr.head.sha)
  if (!reviews.length) return false
  for (const r of reviews) {
    if (
      !Number.isSafeInteger(r.id) ||
      r.id < 1 ||
      r.state !== 'COMMENTED' ||
      !r.body?.startsWith(receipt) ||
      r.body.match(priority)
    )
      return false
    const items = await api(path + '/' + r.id + '/comments?per_page=100')
    if (!Array.isArray(items) || !items.length || items.length >= 100) return false
    if (
      !items.every(
        (c) =>
          official(c.user) &&
          c.pull_request_review_id === r.id &&
          c.original_commit_id === pr.head.sha &&
          !c.in_reply_to_id &&
          typeof c.body === 'string' &&
          p3.test(c.body) &&
          c.body.match(priority)?.length === 1 &&
          c.body.trimEnd().endsWith(finding),
      )
    )
      return false
  }
  return true
}

export async function readCodex(api, pr) {
  const state = codexState(await api('issues/' + pr.number + '/comments?per_page=100'), pr.head.sha, true)
  if (state !== 'check-priority') return state
  if (!(await onlyP3(api, pr))) return 'findings'
  console.log('Verified P3-only Codex code review on #' + pr.number + ' ' + pr.head.sha)
  return 'passed'
}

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

// Only ImgBot needs to keep the same run alive for its isolated image proof.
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
