// Use Git trees, not the path filters' truncated file lists. Never execute project code here.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { appendFileSync } from 'node:fs'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd()

export function selectProjects(base, head, env) {
  const paths = git('diff', '--no-renames', '--name-only', '-z', base, head).split('\0').filter(Boolean)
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
  if (env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    if (env.GITHUB_REF !== 'refs/heads/main') throw Error('Only main can build candidates')
    platform = env.REQUEST_PLATFORM === 'true'
    ids.clear()
    for (const id of platform && !env.REQUEST_GAME ? [] : (env.REQUEST_GAME ?? '').split(',')) {
      if (!/^[a-z][a-z0-9-]{1,39}$/.test(id) || ids.has(id)) throw Error('Invalid game selection')
      ids.add(id)
    }
  }
  const games = [...ids].sort()
  const strict = []
  const web = []
  for (const id of games) {
    const tree = head + ':projects/' + id
    const entries = git('ls-tree', '-r', '-z', tree).split('\0').filter(Boolean)
    if (entries.some((entry) => !/^100(644|755) blob /.test(entry)))
      throw Error('Links and submodules are not allowed')
    const manifest = JSON.parse(git('show', tree + '/game.json'))
    if (manifest.id !== id) throw Error('Game ID mismatch: ' + id)
    const path = 'projects/' + id + '/'
    const before = git('ls-tree', '--name-only', base, path + 'game.json', path + 'package.json').split('\n')
    if (!entries.some((file) => file.endsWith('\tpackage.json'))) {
      if (before.includes(path + 'package.json')) throw Error('Cannot remove the game build to skip checks')
      web.push(id)
    } else if (
      !before.includes(path + 'package.json') ||
      JSON.parse(git('show', base + ':' + path + 'game.json')).version !== manifest.version
    ) {
      strict.push(id)
    }
    const cover = 'resources/boot/cover.webp'
    if (paths.includes(path + cover) && !strict.includes(id))
      throw Error('修改大厅封面须走签名游戏新版本 PR 并递增版本号')
    if (strict.includes(id) && !entries.some((line) => line.endsWith('\t' + cover)))
      throw Error('签名游戏新版本缺少 ' + path + cover)
  }
  return { platform, games, strict, web }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const pr = process.env.GITHUB_EVENT_NAME === 'pull_request'
  let base = pr ? 'HEAD^1' : process.env.BEFORE
  if (!base || /^0+$/.test(base)) {
    base = git('merge-base', 'origin/main', 'HEAD')
  } else if (!pr && !/^[a-f0-9]{40}$/.test(base)) throw Error('Invalid base SHA')
  const { platform, games, strict, web } = selectProjects(base, 'HEAD', process.env)
  const summary =
    'platform=' +
    platform +
    '\ngames=' +
    JSON.stringify(games) +
    '\nstrict=' +
    JSON.stringify(strict) +
    '\nweb=' +
    JSON.stringify(web)
  console.log(summary)
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, summary + '\n')
}
