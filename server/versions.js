import { createRequire } from 'node:module'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import * as security from './security.js'
import * as operations from './operations.js'
import * as voice from './voice.js'
import * as rooms from './rooms.js'
import * as catalog from './catalog.js'
import { dispatch, onlineGames, gameCounts } from './lobby.js'
import { applyFrame, playBot } from './matches.js'

const shared = new Map(Object.entries({
  './security.js': security, './operations.js': operations, './voice.js': voice,
  './rooms.js': rooms, './catalog.js': catalog,
}))
const source = { dispatch, onlineGames, gameCounts, applyFrame, playBot }

// Load only a fixed file from the root-owned release selected by the host gate.
// An ephemeral parent and no cache entry allow retired generations to be collected.
function load(file) {
  const require = createRequire(file)
  try {
    const api = require(file)(name => {
      if (shared.has(name)) return shared.get(name)
      if (name === 'node:crypto' || name === 'node:zlib') return require(name)
      throw Error('Unexpected platform dependency')
    })
    if (!Object.keys(source).every(key => typeof api[key] === 'function')) throw Error('Bad platform interface')
    return api
  } finally {
    delete require.cache[file]
  }
}

export function generations(db, initial, enabled) {
  let current, previous
  const active = () => db.all('SELECT id FROM matches WHERE ended IS NULL').map(row => row.id)
  const pick = id => previous?.matches.has(id) ? previous : current
  function collect(live = active()) {
    if (!previous) return true
    previous.matches = new Set(live.filter(id => previous.matches.has(id)))
    if (!previous.matches.size) previous = undefined
    return !previous || live.length === previous.matches.size
  }
  function install(shell) {
    const file = join(shell.dir, 'dist/handlers.cjs')
    const digest = enabled ? security.hash(readFileSync(file)) : null
    if (current && current.digest === digest) {
      current.html = shell.html
      return
    }
    const live = current ? active() : []
    const roomForNew = collect(live)
    const rollback = previous && previous.digest === digest
    if (!rollback && !roomForNew) throw Error('Two active platform generations')
    const api = rollback ? previous.api : enabled ? load(file) : source
    const ids = new Set(live.filter(id => !previous?.matches.has(id)))
    if (ids.size) previous = { ...current, matches: ids }
    else if (rollback) previous = undefined
    current = { digest, api, html: shell.html }
  }
  install(initial)
  return {
    install,
    get latest() { return current.api },
    get digest() { return current.digest },
    get draining() { return !!previous },
    ready: () => !previous || collect(),
    page: id => pick(id).html,
    dispatch: ctx => pick(ctx.b.matchId ?? ctx.b.abortMatchId).api.dispatch(ctx),
    frame: (ctx, id, commands) => pick(id).api.applyFrame(ctx, id, commands),
    bot: (ctx, job) => pick(job.match).api.playBot(ctx, job),
  }
}
