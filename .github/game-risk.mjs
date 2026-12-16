import { readFileSync } from 'node:fs'
import { repositoryAuthor } from './trusted-review.mjs'
import { trustedAuthor } from '../tools/delivery/trust.js'
import { api, repo, scopes, highRisk, decide, str } from './publish-policy.mjs'
// No secrets or write permissions. A refused gate may be rerun after owner review.
const p = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH)).pull_request
if (p) {
  const { games } = scopes('HEAD^1', 'HEAD')
  if (
    games.some((s) => str('ls-tree', 'HEAD', '--', 'projects/' + s.id + '/package.json') && highRisk(s)) &&
    p.user.id !== p.base.repo.owner.id
  ) {
    const trusted =
      trustedAuthor(p.user.id) &&
      repositoryAuthor(
        p,
        repo,
        await api('collaborators/' + encodeURIComponent(p.user.login) + '/permission'),
      )
    const reviews = await api('pulls/' + p.number + '/reviews?per_page=100')
    const owner = p.base.repo.owner.id
    if (!trusted && !decide(p, reviews, new Map([[owner, 'admin']]), true))
      throw Error(
        'Dependency, lifecycle or permission change. Request an owner review of this head and rerun Platform.',
      )
  }
}
