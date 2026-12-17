import { join } from 'node:path'
import { WSClient, EventDispatcher } from '@larksuiteoapi/node-sdk'
import { check, github, candidate, approvedMain } from './github.mjs'
import { chat, isChat, isUser } from './chat.mjs'
import { State } from './state.mjs'
import { bridge } from './bridge.mjs'

const env = process.env
const log = (e) => {
  const reason = /^(?:github-\d+|feishu-\d+|owner|revoked|timeout|invalid|identity|stale)$/.test(e?.message)
    ? e.message
    : 'service'
  console.error('nan-feishu:', reason)
}
const silent = () => {}
const logger = {
  trace: silent,
  debug: silent,
  info: silent,
  warn: silent,
  error: () => console.error('Feishu SDK connection error'),
  fatal: silent,
}

async function start() {
  process.umask(0o077)
  const app = env.FEISHU_APP_ID,
    secret = env.FEISHU_APP_SECRET
  check(app && secret)
  const command = process.argv[2] || 'run'
  const bot = chat(app, secret)
  if (command === 'groups') {
    const groups = await bot.groups()
    for (const g of groups)
      if (g.name === '南桌游社 · 开发通知' && isChat(g.chat_id) && isUser(g.owner_id))
        console.log('Group', g.chat_id, 'Owner', g.owner_id)
    return
  }
  const connect = (handler, ready) => {
    const eventDispatcher = new EventDispatcher({ logger }).register({ 'card.action.trigger': handler })
    const client = new WSClient({
      appId: app,
      appSecret: secret,
      logger,
      onReady: ready,
      onError: () => console.error('Feishu connection failed'),
    })
    return client.start({ eventDispatcher })
  }
  if (command === 'connect')
    return connect(
      () => ({ toast: { type: 'info', content: '配置中，部署尚未开放。' } }),
      () => console.log('Connected. Configure card.action.trigger in Feishu.'),
    )
  const group = env.FEISHU_CHAT_ID,
    owner = env.FEISHU_OWNER_OPEN_ID,
    live = env.NAN_FEISHU_LIVE === 'yes'
  check(isChat(group) && isUser(owner) && env.STATE_DIRECTORY)
  const config = { app, group, owner, live, daily: env.NAN_PLATFORM_DAILY === 'yes' }
  const state = new State(join(env.STATE_DIRECTORY, 'bridge.sqlite'), config)
  if (command === 'status') {
    const rows = state.db.prepare('SELECT * FROM audit ORDER BY rowid DESC LIMIT 10').all()
    console.log('In flight', state.flag('active') || 'none')
    console.log('Waiting for idle', state.flag('waiting') ? JSON.parse(state.flag('waiting')).pin : 'none')
    for (const row of rows)
      console.log(new Date(row.time).toISOString(), row.operator.slice(-8), row.operation, row.subject)
    return
  }
  if (command === 'unlock') {
    const pin = process.argv[3]
    check(pin && pin === state.flag('active'))
    state.record('local', 'unlock', pin)
    state.release(pin)
    return
  }
  if (command === 'resend') {
    check(!state.flag('active'))
    if (state.flag('waiting')) {
      state.record('local', 'canceled/safe', JSON.parse(state.flag('waiting')).pin)
      state.set('waiting', '')
    }
    state.set('panel', '')
    state.set('last', '')
    return
  }
  check(['check', 'run'].includes(command))
  const members = await bot.members(group)
  check(members.has(owner), 'owner')
  const key = env.NAN_DEPLOY_TOKEN
  check(key?.startsWith('github_pat_'))
  const user = await fetch('https://api.github.com/user', {
    headers: { Authorization: 'Bearer ' + key },
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  })
  check(user.ok && (await user.json()).id === 23354228, 'owner')
  const api = github(key)
  if (command === 'check') {
    const t = await candidate(api)
    console.log('Connected. Owner in group. Eligible build:', t?.build ?? 'none')
    if (config.daily && t) check(await approvedMain(github(), t.sha, api), 'stale')
    return
  }
  const controller = bridge({ config, state, api, chat: bot, report: log,
    approved: sha => approvedMain(github(), sha, api) })
  let started = false
  return connect(
    (event) => {
      try {
        const { task, toast } = controller.handle(event)
        task?.catch(log)
        return { toast }
      } catch (e) {
        log(e)
        return { toast: { type: 'error', content: '请求无效。' } }
      }
    },
    () => {
      if (started) return
      started = true
      const scan = () => controller.poll().catch(log)
      console.log(live ? 'Live bridge connected' : 'Rehearsal bridge connected')
      scan()
      setInterval(scan, 90000)
      if (live && config.daily) {
        // Hong Kong 06:00 is 22:00 UTC on the preceding date. Poll is a fallback
        // for a busy event loop, startup or a build that hasn't completed yet.
        const day = 86400000
        const due = (22 * 3600000 - Date.now() % day + day) % day
        setTimeout(() => {
          scan()
          setInterval(scan, day)
        }, due)
        console.log('Daily safe platform deployment enabled at 06:00 Asia/Hong_Kong')
      }
    },
  )
}

start().catch((e) => {
  log(e)
  process.exitCode = 1
})
