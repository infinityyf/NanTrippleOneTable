import { approvedBuild, fetchScope } from './review-event.mjs'
import { readCodex, samePull } from './codex-review.mjs'
import { api, str, memberApproval, requestBuild } from './publish-policy.mjs'
async function run() {
  const checked = await approvedBuild()
  if (!checked) return
  const { pr: p } = checked
  const endpoint = 'pulls/' + p.number
  const head = p.head.sha
  const result = await fetchScope(p)
  if (!result || result.behind) return
  const { change } = result
  if (change.games.some((s) => !str('ls-tree', head, '--', 'projects/' + s.id + '/package.json'))) return
  if (!(await memberApproval(p, change))) return
  const ai = await readCodex(api, p)
  if (ai !== 'passed') return console.log('manual: Codex ' + ai)
  const latest = await api(endpoint)
  if (!samePull(p, latest) || latest.mergeable_state !== 'clean' || !(await memberApproval(latest, change)))
    return
  if ((await readCodex(api, p)) !== 'passed') return
  if ((await api(endpoint + '/merge', 'PUT', { sha: head, merge_method: 'squash' })).merged)
    await requestBuild(change.games)
}
await run()
