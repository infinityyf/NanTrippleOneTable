// Use Git trees, not the path filters' truncated file lists. Never execute project code here.
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd()
const pr = process.env.GITHUB_EVENT_NAME === 'pull_request'
let base = pr ? 'HEAD^1' : process.env.BEFORE
if (!base || /^0+$/.test(base)) {
  base = git('merge-base', 'origin/main', 'HEAD')
} else if (!pr && !/^[a-f0-9]{40}$/.test(base)) throw Error('Invalid base SHA')
const paths = git('diff', '--no-renames', '--name-only', '-z', base, 'HEAD').split('\0').filter(Boolean)
const ids = new Set()
let platform = false
for (const name of paths) {
  if (!name.startsWith('projects/')) {
    platform = true
    continue
  }
  const id = name.split('/')[1]
  if (!/^[a-z][a-z0-9-]{1,39}$/.test(id)) throw Error('Invalid game directory')
  ids.add(id)
}
if (pr && ids.size && (platform || ids.size > 1)) {
  throw Error('每个游戏 PR 只能改动一个 projects/<gameId>/ 目录。请拆分平台和其他游戏的变更。')
}
if (process.env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
  const id = process.env.REQUEST_GAME
  if (!/^[a-z][a-z0-9-]{1,39}$/.test(id) || process.env.GITHUB_REF !== 'refs/heads/main') throw Error('Only one main candidate')
  platform = false
  ids.clear()
  ids.add(id)
}
const games = [...ids].sort()
const strict = []
const web = []
for (const id of games) {
  const tree = 'HEAD:projects/' + id
  const entries = git('ls-tree', '-r', '-z', tree).split('\0').filter(Boolean)
  if (entries.some(entry => !/^100(644|755) blob /.test(entry))) throw Error('Links and submodules are not allowed')
  const manifest = JSON.parse(git('show', tree + '/game.json'))
  if (manifest.id !== id) throw Error('Game ID mismatch: ' + id)
  const path = 'projects/' + id + '/'
  const before = git('ls-tree', '--name-only', base, path + 'game.json', path + 'package.json').split('\n')
  if (!entries.some(file => file.endsWith('\tpackage.json'))) {
    if (before.includes(path + 'package.json')) throw Error('Cannot remove the game build to skip checks')
    web.push(id)
  } else if (!before.includes(path + 'package.json') ||
             JSON.parse(git('show', base + ':' + path + 'game.json')).version !== manifest.version) {
    strict.push(id)
  }
  const cover = 'resources/boot/cover.webp'
  if (paths.includes(path + cover) && !strict.includes(id))
    throw Error('修改大厅封面须走签名游戏新版本 PR 并递增版本号')
  if (strict.includes(id) && !entries.some((line) => line.endsWith('\t' + cover)))
    throw Error('签名游戏新版本缺少 ' + path + cover)
}
const summary = 'platform=' + platform + '\ngames=' + JSON.stringify(games) +
  '\nstrict=' + JSON.stringify(strict) + '\nweb=' + JSON.stringify(web)
console.log(summary)
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, summary + '\n')
