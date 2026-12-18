import { execFileSync } from 'node:child_process'
import { existsSync, realpathSync, lstatSync, readFileSync } from 'node:fs'
import { join, relative, dirname } from 'node:path'
import { homedir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'

const repo = 'infinityyf/NanTrippleOneTable'
const origin = 'https://github.com/' + repo + '.git'
const sha = /^[a-f0-9]{40}$/
export const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
function check(value, code = 'scope') {
  if (!value) throw Error(code)
  return value
}
const gitEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' }
function git(cwd, ...args) {
  return execFileSync('git', ['-c', 'core.hooksPath=NUL', '--literal-pathspecs', ...args], {
    cwd,
    env: gitEnv,
    windowsHide: true,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 120000,
    maxBuffer: 6 * 1024 * 1024,
  })
}
function scope(info) {
  if (info.game === '平台') return ''
  check(/^[a-z][a-z0-9-]{1,39}$/.test(info.game))
  return 'projects/' + info.game + '/'
}
export function prepareRun(job, config) {
  check(uuid.test(job.attempt))
  const prefix = scope(job.info)
  const root = realpathSync(config.root)
  check(git(root, 'remote', 'get-url', 'origin').trim() === origin, 'repository')
  // Use the fetched object, never a user's current branch or uncommitted files.
  git(root, 'fetch', '--no-tags', 'origin', 'refs/heads/main:refs/remotes/origin/main')
  const base = git(root, 'rev-parse', 'refs/remotes/origin/main').trim()
  check(sha.test(base), 'repository')
  const work = join(homedir(), '.codex', 'worktrees', 'nan-run-' + job.attempt, 'platform')
  check(!existsSync(work), 'repository')
  git(root, 'worktree', 'add', '--detach', '--no-checkout', work, base)
  const patterns = prefix
    ? [
        '/AGENTS.md',
        '/.gitignore',
        '/.gitattributes',
        '/.agents/skills/nan-tabletop-integration/',
        '/docs/',
        '/' + prefix,
      ]
    : ['/*', '!/projects/']
  git(work, 'sparse-checkout', 'set', '--no-cone', ...patterns)
  git(work, 'checkout', '--detach', base)
  check(!git(work, 'status', '--porcelain'), 'repository')
  // Bootstrap only the pinned dependencies of this clean checkout, before any edits.
  const cwd = join(work, prefix)
  const lock = join(cwd, 'package-lock.json')
  if (existsSync(lock)) {
    check(
      !existsSync(join(cwd, '.npmrc')) &&
        !lstatSync(lock).isSymbolicLink() &&
        realpathSync(cwd) === cwd.replace(/[\\/]$/, ''),
      'scope',
    )
    const packages = JSON.parse(readFileSync(lock, 'utf8')).packages
    check(
      packages &&
        Object.entries(packages).every(
          ([name, p]) =>
            !name ||
            (!p.link &&
              /^https:\/\/registry\.npmjs\.org\//.test(p.resolved) &&
              /^sha(512|256)-/.test(p.integrity)),
        ),
      'dependencies',
    )
    try {
      execFileSync(
        process.execPath,
        [
          join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'),
          'ci',
          '--ignore-scripts',
          '--no-audit',
          '--no-fund',
          '--prefer-offline',
          '--workspaces=false',
        ],
        {
          cwd,
          timeout: 180000,
          windowsHide: true,
          stdio: 'ignore',
          env: Object.fromEntries(
            Object.entries(process.env).filter(([k]) =>
              /^(PATH|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT)$/i.test(k),
            ),
          ),
        },
      )
    } catch {
      throw Error('dependencies')
    }
  }
  return { ...config, root: realpathSync(work), base }
}

const forbidden =
  /(?:^|\/)(?:\.[^/]+|AGENTS\.md|node_modules|output|dist|coverage|data|secrets?|credentials?|id_rsa|id_ed25519)(?:\/|\.|$)|\.(?:key|pem|pfx|sqlite\w*|db|log|har|exe|bat|ps1|cmd|zip)$/i
const textFile = /\.(?:[cm]?[jt]sx?|json|html|css|md|txt|vue|scss|less|svelte|svg|glsl|wgsl)$/i
const secret =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:github_pat_|gh[pousr]_|sk-proj-)[a-zA-Z0-9_-]{16,}|(?:^|\n)\s*(?:[\w-]*(?:password|secret|token|private_key))\s*[:=]\s*['"]?[\w+\/-]{16,}/i
const list = (s) => s.split('\0').filter(Boolean)
export function allowedPath(path, info) {
  const prefix = scope(info)
  if (
    forbidden.test(path) ||
    !textFile.test(path) ||
    /[\x00-\x1f:\\]/.test(path) ||
    path.split('/').some((p) => p.endsWith(' ') || p.endsWith('.'))
  )
    return false
  if (prefix) return path.startsWith(prefix) && !path.startsWith(prefix + 'sdk/')
  return /^(?:web|server|tests)\//.test(path)
}
function version(v) {
  check(typeof v === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v), 'version')
  return v.split('.').reduce((n, x) => n * 10000 + Number(x), 0)
}
// Only an exact, nonempty, bounded text diff from this isolated checkout may leave the PC.
export function candidate(job, { root, base }) {
  const info = job.info,
    prefix = scope(info)
  check(sha.test(base) && git(root, 'rev-parse', 'HEAD').trim() === base)
  check(!git(root, 'diff', '--cached', '--name-only', base), 'scope')
  const paths = [
    ...new Set(list(git(root, 'ls-files', '-z', '--modified', '--others', '--exclude-standard'))),
  ]
  check(paths.length, 'empty')
  check(paths.length <= 100 && paths.every((p) => allowedPath(p, info)))
  check(
    paths.some((p) =>
      prefix ? !/\/(?:game|package|package-lock)\.json$/.test(p) : /^(?:web|server)\//.test(p),
    ),
    'empty',
  )
  for (const p of paths) {
    const file = join(root, p)
    if (!existsSync(file)) continue
    check(relative(root, realpathSync(file)).replaceAll('\\', '/') === p && lstatSync(file).isFile())
  }
  git(root, 'add', '-A', '--', ...paths)
  const tree = git(root, 'write-tree').trim()
  check(sha.test(tree))
  const changed = list(git(root, 'diff', '--no-renames', '--name-only', '-z', base, tree))
  check(
    changed.length > 0 && changed.length === paths.length && changed.every((p) => paths.includes(p)),
    'scope',
  )
  const entries = list(git(root, 'ls-tree', '-rz', tree, '--', ...changed))
  let bytes = 0
  for (const entry of entries) {
    const m = check(/^100(?:644|755) blob ([0-9a-f]{40})\t/.exec(entry))
    const content = git(root, 'cat-file', 'blob', m[1])
    bytes += Buffer.byteLength(content)
    check(bytes <= 4 * 1024 * 1024 && !content.includes('\0') && !secret.test(content), 'sensitive')
    check(!info.text || info.text.length < 12 || !content.includes(info.text), 'sensitive')
    check(!content.includes(info.number) && !content.includes(job.attempt), 'sensitive')
  }
  let target
  if (prefix) {
    const manifest = (rev) => JSON.parse(git(root, 'show', rev + ':' + prefix + 'game.json'))
    const before = manifest(base),
      after = manifest(tree)
    check(before.id === info.game && after.id === info.game)
    check(version(after.version) > version(before.version), 'version')
    target = after.version
  }
  const title = info.game + ' · 自动验证的反馈修复' + (target ? ' ' + target : '')
  const head = git(root, 'commit-tree', tree, '-p', base, '-m', title).trim()
  check(sha.test(head))
  const branch = 'codex/repair-' + job.attempt
  check(uuid.test(job.attempt))
  return { head, branch, title, target: target || head }
}

export function github(root, request = fetch) {
  // Standard Git credential helper, scoped to the configured HTTPS remote.
  // Never put this credential in a child environment, prompt, URL, file or log.
  check(git(root, 'remote', 'get-url', 'origin').trim() === origin, 'repository')
  const data = execFileSync('git', ['-c', 'credential.interactive=false', 'credential', 'fill'], {
    input: 'url=' + origin + '\n\n',
    cwd: root,
    env: gitEnv,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15000,
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  const token = check(/^password=([^\r\n]+)/m.exec(data)?.[1], 'github')
  return async (path, body) => {
    const r = await request('https://api.github.com/repos/' + repo + '/' + path, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      headers: {
        Authorization: 'Bearer ' + token,
        'User-Agent': 'Nan-feedback-repair',
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    check(r.ok, 'github')
    return r.json()
  }
}
export async function openPull(info, c, api) {
  const rows = await api('pulls?state=all&base=main&head=' + encodeURIComponent('infinityyf:' + c.branch))
  check(Array.isArray(rows) && rows.length <= 1, 'github')
  const pr =
    rows[0] ??
    (await api('pulls', {
      base: 'main',
      head: c.branch,
      title: c.title,
      draft: false,
      body: [
        '群主从飞书逐条确认的反馈修复。',
        '范围限于 ' + (scope(info) || '平台运行代码') + '。候选版本 `' + c.target + '`。',
        '独立 Codex 会话已报告本地验证通过。请以本次差异、CI、审核与发布回执为准。未进行真实玩家设备复测。',
      ].join('\n\n'),
    }))
  check(
    Number.isSafeInteger(pr.number) &&
      pr.number > 0 &&
      pr.base?.ref === 'main' &&
      pr.base.repo?.full_name === repo &&
      pr.head?.repo?.full_name === repo &&
      pr.head.ref === c.branch &&
      pr.head.sha === c.head,
    'github',
  )
  return { pr: pr.number, head: c.head, target: c.target }
}

export async function submit(job, run, authorize) {
  const c = candidate(job, run)
  git(run.root, 'update-ref', 'refs/heads/' + c.branch, c.head, '0'.repeat(40))
  const api = github(run.root)
  for (let i = 0; i < 3; i++) {
    if (i) await delay(3000 * i)
    check(await authorize(), 'expired')
    try {
      // No force, no tags, no branch selected by a player or a model.
      git(run.root, 'push', '--no-follow-tags', origin, c.head + ':refs/heads/' + c.branch)
      return await openPull(job.info, c, api)
    } catch {
      if (i === 2) throw Error('github')
    }
  }
}
