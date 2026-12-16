import { appendFileSync } from 'node:fs'
import { api, repo } from './publish-policy.mjs'
import { mainBuild } from './run-evidence.mjs'

const { targets } = await mainBuild(api, repo, process.env.RUN_ID)
const ids = [...targets.keys()].sort()
console.log(ids.length ? ids.join(', ') : 'No game candidate')
appendFileSync(process.env.GITHUB_OUTPUT, 'games=' + JSON.stringify(ids) + '\n')
