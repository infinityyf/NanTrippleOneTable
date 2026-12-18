// A one-time change of audience for an already signed channel. No game bytes,
// per-game generations, release approvals or ticket lifetimes may change.
import assert from 'node:assert/strict'
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { automaticBranch, branch, readChannel, repository } from './channel.js'
import { channelTree } from './channel-tree.js'

const previous = 'https://table.2b81adad.nip.io'
const current = 'https://nantable.top'
const ticket = (origin, game) => Buffer.from(['nan-cert-v1', origin, game.bundleId, game.expires].join('|'))
export function rebind(bytes, key, auto) {
  const pub = createPublicKey(key)
  const { data } = readChannel(bytes, pub, previous, auto)
  const games = data.games.map((game) => {
    if (game.policy === 'observe') return game
    assert(
      verify(null, ticket(previous, game), pub, Buffer.from(game.certificate, 'base64')),
      'Invalid ticket',
    )
    return { ...game, certificate: sign(null, ticket(current, game), key).toString('base64') }
  })
  const payload = JSON.stringify({ ...data, origin: current, generation: data.generation + 1, games })
  const index = JSON.stringify({
    payload,
    signature: sign(null, Buffer.from(payload), key).toString('base64'),
  })
  readChannel(index, pub, current, auto)
  return index
}

function main() {
  const [name, parent, apply] = process.argv.slice(2)
  assert([branch, automaticBranch].includes(name) && (!apply || apply === '--apply'))
  assert.match(parent, /^[a-f0-9]{40}$/)
  const auto = name === automaticBranch
  const env = process.env
  const seed = env.NAN_CHANNEL_SEED
  delete env.NAN_CHANNEL_SEED
  if (auto) {
    assert(env.GITHUB_ACTIONS === 'true' && env.GITHUB_REPOSITORY === repository)
    assert(env.GITHUB_REF === 'refs/heads/main' && env.GITHUB_EVENT_NAME === 'workflow_dispatch')
    assert(env.GITHUB_ACTOR_ID === '23354228' && env.GITHUB_RUN_ATTEMPT === '1')
    assert(seed && Buffer.from(seed, 'base64').length === 32, 'Missing signer')
  } else assert(!env.GITHUB_ACTIONS)
  const gitEnv = auto
    ? {
        ...env,
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
        GIT_CONFIG_VALUE_0:
          'AUTHORIZATION: basic ' + Buffer.from('x-access-token:' + env.GH_TOKEN).toString('base64'),
      }
    : env
  const git = (args, input) =>
    execFileSync('git', args, { input, env: gitEnv, encoding: 'utf8', maxBuffer: 16000000 }).trimEnd()
  assert.equal(git(['remote', 'get-url', 'origin']).replace(/\.git$/, ''), 'https://github.com/' + repository)
  const ref = 'refs/heads/' + name
  git(['fetch', '--no-tags', '--filter=blob:none', 'origin', ref])
  assert.equal(git(['rev-parse', 'FETCH_HEAD']), parent)
  if (auto) assert.equal(git(['ls-remote', 'origin', 'refs/heads/main']).split(/\s/)[0], env.GITHUB_SHA)
  const key = auto
    ? createPrivateKey({
        format: 'der',
        type: 'pkcs8',
        key: Buffer.concat([
          Buffer.from('302e020100300506032b657004220420', 'hex'),
          Buffer.from(seed, 'base64'),
        ]),
      })
    : createPrivateKey(readFileSync(join(env.NAN_APPROVAL_DIR || '.signing/delivery', 'private.pem')))
  const signed = rebind(git(['show', parent + ':index.json']), key, auto)
  const blob = git(['hash-object', '-w', '--stdin'], signed)
  const tree = channelTree(git, parent, new Map([['index.json', blob]]))
  assert.equal(git(['diff-tree', '--no-commit-id', '--name-only', '-r', parent, tree]), 'index.json')
  console.log(name, parent, 'verified ->', current, 'tree', tree)
  if (apply) {
    const next = git(['commit-tree', tree, '-p', parent, '-m', 'Rebind platform index to nantable.top'])
    git(['push', '--no-follow-tags', 'origin', next + ':' + ref])
    console.log(name, next)
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
