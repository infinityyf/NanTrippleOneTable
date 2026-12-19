// Local acceptance for trusted, committed games. Only this separate test
// process knows the repository layout. The host receives validated packets.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { packet, loadPacket } from '../server/packages.js'
import { hash } from '../server/security.js'
import { verifyPack } from '../sdk/resource-pack.mjs'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', windowsHide: true }).trim()
export function catalog() {
  assert.equal(git('status', '--porcelain', '--', 'projects'), '', 'Uncommitted game changes would be missing from the archive')
  const revision = git('rev-parse', 'HEAD:projects')
  const ids = git('ls-tree', '-d', '--name-only', revision).split('\n')
  assert(ids.length && ids.every(id => /^[a-z][a-z0-9-]{1,39}$/.test(id)), 'Invalid game directory')
  return { ids, revision }
}

function build(id, revision, out) {
  const tmp = mkdtempDisposableSync(join(tmpdir(), 'nan-check-'))
  try {
    const cwd = join(tmp.path, id)
    mkdirSync(cwd)
    const archive = join(tmp.path, 'game.tar')
    git('archive', '--format=tar', '--output=' + archive, revision + ':' + id)
    execFileSync('tar', ['-xf', archive, '-C', cwd], { windowsHide: true })
    const read = file => JSON.parse(readFileSync(join(cwd, file), 'utf8'))
    const game = read('game.json')
    assert.equal(game.id, id)
    const lock = read('package-lock.json')
    for (const [name, entry] of Object.entries(lock.packages)) {
      if (!name) continue
      assert(!entry.link && entry.integrity && entry.resolved?.startsWith('https://registry.npmjs.org/'),
        'Review non-registry dependency ' + name)
    }
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
      /^(path|systemroot|comspec|pathext|temp|tmp|lang|windir|number_of_processors)$/i.test(key)))
    env.HOME = env.USERPROFILE = tmp.path
    env.npm_config_cache = resolve('output', 'full-cache', id)
    const run = (...args) => execFileSync(process.execPath, args, {
      cwd, env, encoding: 'utf8', windowsHide: true, timeout: 240000, maxBuffer: 8 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const npm = (...args) => run(process.env.npm_execpath, ...args)
    npm('ci', '--ignore-scripts', '--prefer-offline', '--no-audit', '--no-fund', '--fetch-retries=1')
    npm('run', 'build')
    const log = npm('test')
    writeFileSync(join(out, id + '.log'), log)
    const check = run(resolve('.agents/skills/nan-tabletop-integration/scripts/check.mjs'), cwd, id, 'release')
    const bytes = loadPacket(join(cwd, 'dist/release.json'))
    const data = packet.parse(JSON.parse(bytes))
    assert.equal(data.manifest.id, id)
    assert.equal(data.manifest.version, game.version)
    const digest = hash(bytes)
    assert(check.includes(digest), 'Checked bytes changed')
    const dir = join(out, id)
    mkdirSync(dir)
    if (data.resources) verifyPack(data.resources, join(cwd, 'dist/resources'), join(dir, 'resources'))
    writeFileSync(join(dir, 'release.json'), bytes)
    return { id, version: game.version, digest }
  } finally {
    tmp.remove()
  }
}

export function buildAll(out) {
  const { ids, revision } = catalog()
  const games = [], failures = []
  for (const id of ids) {
    try {
      const game = build(id, revision, out)
      games.push(game)
      console.log('PASS', id, game.version)
    } catch (error) {
      failures.push(id)
      const log = [error.message, error.stdout, error.stderr].filter(Boolean).join('\n')
      writeFileSync(join(out, id + '.error.log'), log)
      console.error('FAIL', id, log.slice(-600))
    }
  }
  assert.deepEqual(failures, [], 'Missing or failed games: ' + failures.join(', '))
  assert.deepEqual(catalog(), { ids, revision }, 'Game list changed during testing')
  writeFileSync(join(out, 'catalog.json'), JSON.stringify({ revision, games }, null, 2))
}
