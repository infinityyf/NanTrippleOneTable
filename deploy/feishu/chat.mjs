import { randomUUID } from 'node:crypto'
import { check, runUrl } from './github.mjs'

export const isUser = (id) => /^ou_[a-zA-Z0-9_-]{8,80}$/.test(id)
export const isChat = (id) => /^oc_[a-zA-Z0-9_-]{8,80}$/.test(id)
const label = (content) => ({ tag: 'plain_text', content })
const text = (content) => ({ tag: 'div', text: label(content) })
const actions = (...buttons) => ({ tag: 'action', actions: buttons })
const button = (name, key, type = 'default') => ({ tag: 'button', type, text: label(name), value: { key } })
const link = (name, id) => ({ tag: 'button', text: label(name), url: runUrl(id) })
const card = (title, elements, template = 'blue') => ({
  config: { wide_screen_mode: true, enable_forward: false },
  header: { template, title: label('南桌游社 · ' + title) },
  elements,
})
const userName = (name) =>
  String(name || '未命名')
    .replace(/[\p{C}]/gu, '')
    .slice(0, 32)

export const panel = (target, live, choices) => {
  const add = (name, mode, type) => {
    const key = randomUUID()
    choices[key] = { mode }
    return button(name, key, type)
  }
  const elements = [
    text(
      '平台提交 · ' +
        target.sha.slice(0, 12) +
        ' · 构建 ' +
        target.build +
        (target.head && target.head !== target.sha ? '\n主线仅更新了游戏，沿用这份平台包。' : '') +
        '\n无感上线保留旧局，兼容的大厅和对局逻辑直接更新。连接层变更等空闲自动上线。\n强制上线优先热切换，无法热切换时允许短暂重连，保留房间和对局。',
    ),
    text(live ? '点击即批准这一版，预检通过后按所选模式上线。' : '演练模式，不会发起任何 GitHub 工作流。'),
    actions(add('无感上线', 'safe', 'primary'), add('强制上线', 'reconnect', 'danger')),
    actions(link('查看构建', target.build), add('管理名单', 'manage')),
  ]
  return card(live ? '平台待上线' : '平台部署演练', elements)
}

export function management(members, allowed, choices) {
  const rows = [
    text('点击授权或移除，两个上线模式共用这份名单。核对姓名及身份尾号，授权后对方即可发起正式部署。'),
  ]
  for (const [id, name] of members) {
    const key = randomUUID()
    const grant = !allowed(id)
    choices[key] = { mode: grant ? 'grant' : 'remove', id }
    rows.push(text(userName(name) + ' · ' + id.slice(-8) + (grant ? ' · 未授权' : ' · 已授权')))
    rows.push(actions(button(grant ? '授权部署' : '移除权限', key, grant ? 'primary' : 'danger')))
  }
  return card('管理部署名单', rows)
}

export function notice(title, body, id, color) {
  return card(title, [text(body), ...(id ? [actions(link('查看运行', id))] : [])], color)
}

// Only the official WS client receives events. Outbound HTTP calls use fixed Feishu endpoints.
export function chat(appId, secret, request = fetch) {
  let token,
    until = 0
  async function api(path, body, auth = true) {
    if (auth && Date.now() >= until) {
      const t = await api(
        'auth/v3/tenant_access_token/internal',
        { app_id: appId, app_secret: secret },
        false,
      )
      check(t.tenant_access_token && t.expire > 60)
      token = t.tenant_access_token
      until = Date.now() + (t.expire - 60) * 1000
    }
    const res = await request('https://open.feishu.cn/open-apis/' + path, {
      method: body ? 'POST' : 'GET',
      body: body && JSON.stringify(body),
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: 'Bearer ' + token } : {}) },
      signal: AbortSignal.timeout(12000),
    })
    check(res.ok, 'feishu-' + res.status)
    const data = await res.json()
    check(data.code === 0, 'feishu-' + Number(data.code))
    return auth ? data.data : data
  }
  async function list(path) {
    const items = []
    let cursor = ''
    for (let i = 0; i < 100; i++) {
      const page = await api(
        path + '&page_size=100' + (cursor ? '&page_token=' + encodeURIComponent(cursor) : ''),
      )
      items.push(...(page.items || []))
      if (!page.has_more) return items
      check(page.page_token && page.page_token !== cursor)
      cursor = page.page_token
    }
    throw Error('pagination')
  }
  return {
    groups: () => list('im/v1/chats?user_id_type=open_id'),
    async members(group) {
      check(isChat(group))
      const rows = await list('im/v1/chats/' + group + '/members?member_id_type=open_id')
      return new Map(rows.filter((m) => isUser(m.member_id)).map((m) => [m.member_id, m.name]))
    },
    async send(to, value) {
      check(isUser(to) || isChat(to))
      const response = await api('im/v1/messages?receive_id_type=' + (isUser(to) ? 'open_id' : 'chat_id'), {
        receive_id: to,
        msg_type: 'interactive',
        content: JSON.stringify(value),
        uuid: randomUUID(),
      })
      check(response?.message_id && isChat(response.chat_id))
      return { message: response.message_id, chat: response.chat_id }
    },
  }
}
