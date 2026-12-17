import { setTimeout as wait } from 'node:timers/promises'
import { candidate, dispatch, finished, check } from './github.mjs'
import { isUser, panel, management, notice } from './chat.mjs'
import { failureReason } from './reasons.mjs'

const info = (content, type = 'info') => ({ toast: { type, content } })
const deny = () => info('未授权、卡片过期或请求已处理。', 'error')
const minute = 60000

// A public hint only suppresses unnecessary GitHub jobs. The host owns the actual idle check.
async function platformIdle(reason) {
  const r = await fetch('https://table.2b81adad.nip.io/health', {
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000),
  })
  check(r.ok)
  const status = await r.json()
  return status.ok === true && (status.platformIdle === true ||
    (reason === 'draining' && status.platformCanRoll === true))
}

export function bridge({ config, state, chat, api, idle = platformIdle, now = Date.now, approved, pause = wait, report = () => {} }) {
  const { app, owner, group, live } = config
  const send = (title, body, id, color) => chat.send(group, notice(title, body, id, color))
  const sendPrivate = (id, body) => chat.send(id, notice('部署助手', body))
  const board = (target) => (live ? 'live/v3/' : 'test/v3/') + target.pin
  let polling = false
  async function poll() {
    if (polling) return
    polling = true
    try {
      state.clean()
      const local = new Date(now() + 8 * 3600000)
      const day = local.toISOString().slice(0, 10)
      const daily = live && config.daily && local.getUTCHours() === 6 &&
        state.flag('daily') !== day && !state.flag('active')
      // A game-only merge may have no platform artifact. Request one exact main
      // build, never publish games and never substitute an older branch.
      const waiting = state.flag('waiting')
      const manual = waiting ? !JSON.parse(waiting).automatic : !daily
      const requestBuild = async sha => {
        if (state.flag('built') === day || state.flag('active') || state.flag('waiting')) return
        if (!await approved(sha)) {
          state.set('daily', day)
          state.record(owner, 'daily/unapproved', sha)
          return
        }
        check((await api('commits/main')).sha === sha, 'stale')
        state.set('built', day)
        state.record(owner, 'daily/build', sha)
        await api('actions/workflows/verify.yml/dispatches', {
          ref: 'main', inputs: { platform: true, game: '' },
        })
      }
      let target
      try {
        target = await candidate(api, { manual, missing: daily && !waiting ? requestBuild : undefined })
      } catch (e) {
        if (e.message === 'pending') return
        throw e
      }
      if (waiting && !state.flag('active')) {
        const { who, pin, revision, message, reason, automatic } = JSON.parse(waiting)
        const current = live && target?.pin === pin && state.flag('done') !== pin &&
          state.allowed(who) && (state.flag('access/' + who) || '') === revision &&
          (automatic ? config.daily && who === owner :
            state.flag('panel') === board(target) && state.flag('last') === message &&
            state.get('SELECT 1 FROM cards WHERE message=? AND expires>?', message, Date.now()))
        const members = current && await chat.members(group)
        if (state.flag('active') || state.flag('waiting') !== waiting) return
        if (!members || !members.has(who) || !members.has(owner)) {
          state.set('waiting', '')
          state.record(who, 'canceled/safe', pin)
          await send('已取消等待', '构建、卡片或权限已变化。如需部署，请重新确认最新卡片。', null, 'orange')
        } else {
          if (await idle(reason) && state.flag('waiting') === waiting && state.lock(pin)) {
            state.set('waiting', '')
            await launch(who, 'safe', target, revision, automatic)
          }
          return
        }
      }
      if (daily && !waiting && target && !state.flag('active') && !state.flag('waiting')) {
        if (state.flag('done') === target.pin) {
          state.set('daily', day)
          return
        }
        if (state.lock(target.pin)) {
          state.set('daily', day)
          state.record(owner, 'daily/safe', target.pin)
          await launch(owner, 'safe', target, undefined, true)
        }
        return
      }
      if (
        !target ||
        state.flag('done') === target.pin ||
        (state.flag('panel') === board(target) &&
          state.get(
            'SELECT 1 FROM cards WHERE message=? AND expires>?',
            state.flag('last') || '',
            Date.now(),
          ))
      )
        return
      const members = await chat.members(group)
      check(members.has(owner), 'owner')
      const choices = {}
      const sent = await chat.send(group, panel(target, live, choices))
      check(sent.chat === group)
      state.remember(sent, { choices, target, live }, 7 * 86400000)
      state.set('panel', board(target))
      state.set('last', sent.message)
    } finally {
      polling = false
    }
  }

  // Only the pinned owner receives the management controls, in a private conversation.
  async function manage(who, choice, event) {
    check(who === owner)
    const members = await chat.members(group)
    check(members.has(owner))
    if (choice.mode === 'manage') {
      const users = [...members]
      const session = event.event_id
      state.set('admin', session)
      for (let i = 0; i < users.length; i += 8) {
        const choices = {}
        const sent = await chat.send(
          owner,
          management(users.slice(i, i + 8), (id) => state.allowed(id), choices),
        )
        check(sent.chat !== group)
        state.remember(sent, { choices, session }, 10 * minute)
      }
      return
    }
    check(state.flag('admin') === choice.session && members.has(choice.id))
    state.set('admin', '')
    state.set('access/' + choice.id, event.event_id)
    state.allow(choice.id, choice.mode === 'grant')
    state.record(who, choice.mode, choice.id)
    await sendPrivate(
      owner,
      (choice.mode === 'grant' ? '已授权' : '已移除') +
        ' · ' +
        choice.id.slice(-8) +
        '。要继续修改，请重新打开管理名单。',
    )
  }

  async function verify(who, target, revision, automatic) {
    if (automatic) check(live && config.daily && who === owner && await approved(target.sha), 'stale')
    const current = await candidate(api, { manual: !automatic })
    check(current?.pin === target.pin, 'stale')
    const members = await chat.members(group)
    check(
      members.has(who) &&
        members.has(owner) &&
        state.allowed(who) &&
        (state.flag('access/' + who) || '') === revision,
      'revoked',
    )
    check(state.flag('done') !== target.pin, 'stale')
    if (!automatic) check(state.flag('panel') === board(target) &&
      state.get('SELECT 1 FROM cards WHERE message=? AND expires>?', state.flag('last'), Date.now()), 'stale')
    return current
  }

  async function launch(who, mode, target, resumeRevision, automatic = false) {
    const label = '构建 ' + target.build + ' · ' + (mode === 'safe' ? '无感上线' : '强制上线') + (automatic ? ' · 每日 06:00' : ' · 操作人尾号 ' + who.slice(-8))
    const resume = resumeRevision !== undefined
    const revision = resumeRevision ?? (state.flag('access/' + who) || '')
    let unknown = false,
      run,
      phase = '检查'
    try {
      if (!live) {
        await verify(who, target, revision, automatic)
        await send('演练通过', label + '。未调用部署工作流。', target.build, 'blue')
        return
      }
      for (const step of resume ? [mode] : ['preview', mode]) {
        phase = step
        const current = await verify(who, target, revision, automatic)
        if (step === 'reconnect') state.set('waiting', '')
        state.record(who, 'dispatch/' + step, target.pin)
        // Persist the lock before a side effect. Never retry a POST after timeout or restart.
        unknown = true
        run = await dispatch(api, current, step)
        state.record(who, 'run/' + step, run)
        if (step === 'preview') await send('正在预检', label + '。预检通过后再次校验权限。', run, 'blue')
        let status = 'pending'
        const deadline = Date.now() + 10 * minute
        while (status === 'pending' && Date.now() < deadline) {
          await pause(5000)
          status = await finished(api, current, step, run)
        }
        check(status !== 'pending', 'timeout')
        unknown = false
        if (['waiting', 'draining'].includes(status) && step === 'safe') {
          state.set('waiting', JSON.stringify({ who, revision, reason: status, automatic, pin: target.pin, message: state.flag('last') }))
          state.record(who, 'waiting/safe', run)
          if (!resume)
            await send('等待无感上线', label + (status === 'draining'
              ? '。两版均在服务，旧局完成后继续。'
              : '。连接层或存储变更，空闲后自动上线。'), run, 'blue').catch(report)
          return
        }
        if (status !== 'success') {
          await send(
            step === 'preview' ? '预检未通过' : '部署未通过',
            label + '。' + (await failureReason(api, run)),
            run,
            'red',
          )
          return
        }
      }
      state.set('done', target.pin)
      state.record(who, 'confirmed/' + mode, target.pin)
      // The existing read-only notifier reports the final host result to the group.
    } catch (e) {
      report(e)
      state.record(who, unknown ? 'check-required' : 'stopped', phase)
      const why = unknown
        ? '工作流结果待核对，已暂停新部署。请管理员核实后解锁。'
        : e.message === 'pending'
          ? '主线构建尚未完成。完成后可重试，若有新平台卡片请用新卡片。'
          : e.message === 'stale'
            ? '平台文件或构建已变化。请使用最新平台卡片，如无新卡片请在当前 main 单独构建平台。'
            : e.message === 'revoked'
              ? '群成员或上线权限已变化，请核对授权名单。'
              : '无法核实构建或服务状态，未继续部署。'
      await send(unknown ? '需要人工核对' : '部署已停止', label + '。' + why, run || target.build, 'orange')
    } finally {
      if (!unknown) state.release(target.pin)
    }
  }

  // The WS client authenticates the channel. Resolve opaque keys only against the actual
  // Feishu chat and message returned by the send API. Payloads never supply a build or user.
  function handle(event) {
    const who = event.operator?.open_id
    if (event.app_id !== app || !isUser(who) || event.action?.tag !== 'button') return deny()
    const entry = state.accept(event)
    if (!entry) return deny()
    const { choice, target, session } = entry
    const { mode } = choice
    const shared = event.context.open_chat_id === group
    if (mode === 'manage' || mode === 'grant' || mode === 'remove') {
      if (who !== owner || (mode === 'manage') !== shared) return deny()
      if (mode !== 'manage' && (!session || session !== state.flag('admin'))) return deny()
      return { ...info('请查看部署助手私聊。'), task: manage(who, { ...choice, session }, event) }
    }
    if (
      !shared ||
      !target ||
      entry.live !== live ||
      !['safe', 'reconnect'].includes(mode) ||
      state.flag('panel') !== board(target) ||
      state.flag('last') !== event.context.open_message_id ||
      !state.allowed(who) ||
      state.flag('done') === target.pin
    )
      return deny()
    if (mode === 'safe' && state.flag('waiting')) return info('已在等待无感上线，无需重复点击。')
    if (!state.lock(target.pin)) return info('已有部署正在处理或等待核对。', 'warning')
    return { ...info('正在核实成员身份和构建。'), task: launch(who, mode, target) }
  }
  return { poll, handle }
}
