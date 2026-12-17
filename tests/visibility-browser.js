// Run a separate, temporary Chrome profile. Playwright's emulated focus keeps
// its own tabs visible, so this check drives native visibility through CDP.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { platform } from '../server/app.js'
import { seed, createRoom, until } from './voice-lab.js'

const temp = mkdtempSync(join(tmpdir(), 'nan-chrome-'))
const app = platform({ port: 15964, gamePort: 15965, path: join(temp, 'test.sqlite') })
const chrome =
  process.env.CHROME_PATH ||
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find(existsSync)
assert(chrome, 'Set CHROME_PATH')
const proc = spawn(
  chrome,
  [
    '--headless',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--remote-debugging-pipe',
    '--user-data-dir=' + join(temp, 'private'),
    'about:blank',
  ],
  { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
)
const jobs = new Map()
let cursor = 0,
  rest = '',
  sockets = 0,
  failed = 0,
  snapshotAt = 0
function call(method, params = {}, sessionId) {
  const id = ++cursor
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      jobs.delete(id)
      reject(Error('timeout ' + method))
    }, 8000)
    jobs.set(id, (m) => {
      clearTimeout(timer)
      if (m.error) reject(Error(m.error.message))
      else resolve(m.result)
    })
    proc.stdio[3].write(JSON.stringify({ method, params, id, sessionId }) + '\0')
  })
}
proc.stdio[4].setEncoding('utf8')
proc.stdio[4].on('data', (s) => {
  const messages = (rest + s).split('\0')
  rest = messages.pop()
  for (const line of messages) {
    const m = JSON.parse(line)
    if (m.method === 'Network.webSocketFrameError') failed = Date.now()
    if (m.method === 'Network.webSocketFrameReceived') {
      const data = m.params.response.payloadData
      if (data.startsWith('{') && JSON.parse(data).type === 'snapshot') snapshotAt = Date.now()
    }
    if (m.method === 'Network.webSocketCreated' && m.params.url.includes('/api/v1/live')) sockets++
    jobs.get(m.id)?.(m)
    jobs.delete(m.id)
  }
})
try {
  seed(app.db)
  await app.start()
  const {
    users: [a],
    match,
  } = await createRoom(app, 2, 'native')
  const { targetId } = await call('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true })
  const send = (m, p) => call(m, p, sessionId)
  const run = async (expression) =>
    (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value
  await send('Page.enable')
  await send('Network.enable')
  await send('Network.setCookie', { name: 'nan_session', value: a.cookie.split('=')[1], url: app.origin })
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      'if(window===top){sessionStorage.setItem(' +
      JSON.stringify(match.matchId) +
      ',' +
      JSON.stringify(a.controller) +
      ");window.states=[];for(const k of ['visibilitychange','freeze','resume'])document.addEventListener(k,()=>states.push([k,document.visibilityState]))}",
  })
  await send('Page.navigate', { url: app.origin + '/play/' + match.matchId })
  await until(() => run("!!document.querySelector('.table-people')"))
  await delay(1250)
  const count = sockets
  const other = await call('Target.createTarget', { url: 'about:blank' })
  await call('Target.activateTarget', other)
  await delay(150)
  assert.equal(await run('document.visibilityState'), 'hidden')
  await delay(13200)
  await call('Target.activateTarget', { targetId })
  await delay(1000)
  assert.equal(sockets, count, 'healthy connection replaced on tab focus')
  console.log('regular tab switch 13.2s, original socket retained')
  await call('Target.activateTarget', other)
  await delay(250)
  await send('Page.setWebLifecycleState', { state: 'frozen' })
  await delay(13300)
  const wake = Date.now()
  await send('Page.setWebLifecycleState', { state: 'active' })
  await call('Target.activateTarget', { targetId })
  await delay(900)
  const events = await run('window.states')
  const time = (await a.call('account/time', {})).ms
  console.log({ events, sockets, ms: time })
  assert(events.some((e) => e[1] === 'hidden') && events.some((e) => e[1] === 'visible'))
  assert(events.some((e) => e[0] === 'freeze'))
  assert.equal(count, 1)
  if (failed && failed < wake) {
    assert.equal(sockets, count + 1)
    assert(snapshotAt >= wake && snapshotAt - wake < 2000, 'no timely replacement snapshot')
    console.log('Chrome suspended transport, new snapshot after wake ms', snapshotAt - wake)
  } else assert.equal(sockets, count)
  assert(time > 0 && time < 6000)
} finally {
  await call('Browser.close').catch(() => {})
  await app.close()
  await delay(600)
  if (proc.exitCode === null) proc.kill()
  // Allow Chrome to release its profile handles on Windows before retrying cleanup.
  await rm(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 })
}
