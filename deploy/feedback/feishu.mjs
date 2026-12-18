import { setTimeout as wait } from 'node:timers/promises'
import { createHash, createHmac } from 'node:crypto'
import { numberOf } from '../../server/feedback-store.js'

const name = '南桌游社反馈'
const labels = { bug: '游戏问题', performance: '卡顿掉线', idea: '建议', other: '其他' }
const columns = [
  '反馈编号',
  '提交时间',
  '来源',
  '游戏',
  '版本',
  '分类',
  '反馈内容',
  '设备',
  '玩家代号',
  '对局',
  '状态',
  '归档键',
  '附件说明',
  '截图',
]
const fields = columns.map((field_name) => ({
  field_name,
  type: field_name === '截图' ? 17 : field_name === '提交时间' ? 5 : 1,
}))
function requireValue(value, code = 'response') {
  if (!value) throw Error(code)
  return value
}
const plain = (content) => ({ tag: 'plain_text', content })
const id = (value) => requireValue(typeof value === 'string' && /^[a-zA-Z0-9_-]+$/.test(value) && value)

export const repairPath = '/feedback-repair/'
export function repairLink(env, key) {
  const origin = env.NAN_REPAIR_ORIGIN
  if (!origin) return null
  requireValue(
    /^https:\/\/[a-z0-9.-]+$/.test(origin) && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(key),
    'configuration',
  )
  requireValue(env.NAN_REPAIR_LINK_KEY?.length >= 40, 'configuration')
  const sig = createHmac('sha256', env.NAN_REPAIR_LINK_KEY)
    .update('repair/' + key)
    .digest('base64url')
  return { text: '发起修复', link: origin + repairPath + key + '.' + sig }
}

function textOf(value) {
  return Array.isArray(value) ? value.map((v) => v.text).join('') : String(value ?? '')
}

// Pace actual request bytes, including multipart framing, instead of sleeping after a burst.
async function* paced(bytes) {
  for (let i = 0; i < bytes.length; i += 8192) {
    const part = bytes.subarray(i, i + 8192)
    await wait(Math.ceil((part.length * 1000) / 131072))
    yield part
  }
}
export function feishu(env = process.env, request = fetch) {
  const { NAN_FEEDBACK_APP_ID: app, NAN_FEEDBACK_APP_SECRET: secret, NAN_FEEDBACK_CHAT_ID: chat } = env
  const base = /^(https:\/\/[a-z0-9-]+\.feishu\.cn\/base\/([A-Za-z0-9]+))\/?(?:\?.*)?$/.exec(
    env.NAN_FEEDBACK_BASE_URL,
  )
  requireValue(app && secret, 'configuration')
  const tables = 'bitable/v1/apps/' + base?.[2] + '/tables'
  let token,
    expires = 0,
    table
  async function api(path, body, auth = true, upload = false, method = body ? 'POST' : 'GET') {
    if (auth && Date.now() >= expires) {
      const login = await api(
        'auth/v3/tenant_access_token/internal',
        { app_id: app, app_secret: secret },
        false,
      )
      token = requireValue(login.tenant_access_token)
      expires = Date.now() + 1000 * (requireValue(Number(login.expire)) - 90)
    }
    const headers = auth ? { Authorization: 'Bearer ' + token } : {}
    let data
    if (upload) {
      headers['Content-Type'] = body.type
      headers['Content-Length'] = String(body.bytes.length)
      data = paced(body.bytes)
    } else if (body) {
      headers['Content-Type'] = 'application/json'
      data = JSON.stringify(body)
    }
    const r = await request('https://open.feishu.cn/open-apis/' + path, {
      method,
      headers,
      body: data,
      ...(upload ? { duplex: 'half' } : {}),
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    })
    if (!r.ok) {
      expires = 0
      throw Error('http-' + r.status)
    }
    if (path.startsWith('drive/v1/medias/') && path.endsWith('/download')) {
      const chunks = []
      let size = 0
      for await (const chunk of r.body) {
        size += chunk.length
        requireValue(size <= 262144)
        chunks.push(chunk)
      }
      const bytes = Buffer.concat(chunks)
      // Keep all tokens in the repair fingerprint, but never send a movie
      // to the JPEG-only local repair client.
      if (bytes.toString('ascii', 4, 8) === 'ftyp') return null
      requireValue(bytes[0] === 255 && bytes[1] === 216 && bytes.at(-2) === 255 && bytes.at(-1) === 217)
      return bytes.toString('base64')
    }
    const response = await r.json()
    if (response.code !== 0) {
      expires = 0
      throw Error('api-' + Number(response.code))
    }
    return auth ? requireValue(response.data) : response
  }
  async function list(path) {
    const items = []
    let cursor
    for (let i = 0; i < 10; i++) {
      const page = await api(
        path + '?page_size=100' + (cursor ? '&page_token=' + encodeURIComponent(cursor) : ''),
      )
      items.push(...(page.items || []))
      if (!page.has_more) return items
      cursor = requireValue(page.page_token && page.page_token !== cursor && page.page_token)
    }
    throw Error('pagination')
  }
  async function findChat() {
    const found = (await list('im/v1/chats')).filter((c) => c.name === '南桌游社 · 玩家反馈')
    requireValue(found.length === 1 && /^oc_[a-zA-Z0-9_-]+$/.test(found[0].chat_id), 'ambiguous-chat')
    return found[0].chat_id
  }
  async function prepare() {
    if (table) return table
    requireValue(base && /^oc_[a-zA-Z0-9_-]+$/.test(chat), 'configuration')
    const matches = (await list(tables)).filter((t) => t.name === name)
    requireValue(matches.length <= 1, 'schema')
    // Recover an ambiguous table creation by listing again on the next attempt.
    const target =
      matches[0] || (await api(tables, { table: { name, default_view_name: '全部反馈', fields } }))
    const tid = id(target.table_id)
    const actual = await list(tables + '/' + tid + '/fields')
    requireValue(
      fields.every((f) => actual.some((x) => x.field_name === f.field_name && x.type === f.type)),
      'schema',
    )
    const links = actual.some((f) => f.field_name === '手动修复' && f.type === 15)
    const progress = actual.some((f) => f.field_name === '执行进度' && f.type === 15)
    const delivery =
      actual.some((f) => f.field_name === '修复版本' && f.type === 1) &&
      actual.some((f) => f.field_name === '修复 PR' && f.type === 15)
    const destination = createHash('sha256').update([app, base[1], tid, chat].join('|')).digest('hex')
    return (table = { tid, links, progress, delivery, destination, records: tables + '/' + tid + '/records' })
  }
  async function attachment(content, filename, duration, reserve) {
    const form = new FormData()
    form.set('file_name', filename)
    form.set('parent_type', duration ? 'bitable_file' : 'bitable_image')
    form.set('parent_node', base[2])
    form.set('size', String(content.length))
    form.set('file', new Blob([content], { type: duration ? 'video/mp4' : 'image/jpeg' }), filename)
    const encoded = new Response(form)
    const bytes = Buffer.from(await encoded.arrayBuffer())
    if (!reserve('out', bytes.length)) throw Error('budget')
    const result = await api(
      'drive/v1/medias/upload_all',
      { bytes, type: encoded.headers.get('content-type') },
      true,
      true,
    )
    return id(result.file_token)
  }
  // Explicit provisioning only. The repair worker never edits a Base schema.
  async function prepareProgress() {
    const { tid, links, progress } = await prepare()
    requireValue(links, 'schema')
    if (progress) return
    const path = tables + '/' + tid + '/fields'
    requireValue(!(await list(path)).some((f) => f.field_name === '执行进度'), 'schema')
    await api(path, { field_name: '执行进度', type: 15 })
    table = undefined
    requireValue((await prepare()).progress, 'schema')
  }
  async function prepareDelivery() {
    const { tid, links, progress, delivery } = await prepare()
    requireValue(links && progress, 'schema')
    if (delivery) return
    const path = tables + '/' + tid + '/fields'
    const actual = await list(path)
    const desired = [
      { field_name: '修复版本', type: 1 },
      { field_name: '修复 PR', type: 15 },
    ]
    for (const spec of desired)
      requireValue(!actual.some((f) => f.field_name === spec.field_name && f.type !== spec.type), 'schema')
    for (const spec of desired)
      if (!actual.some((f) => f.field_name === spec.field_name)) await api(path, spec)
    table = undefined
    requireValue((await prepare()).delivery, 'schema')
  }
  async function archive(row, records, clean, reserve, action) {
    const key = row.id
    // A crash or a lost response may have happened after creation but before local commit.
    if (row.destination) {
      const result = await api(records + '/search?page_size=2', {
        field_names: ['归档键'],
        filter: { conjunction: 'and', conditions: [{ field_name: '归档键', operator: 'is', value: [key] }] },
      })
      requireValue(!result.has_more && (result.items?.length || 0) < 2, 'duplicate')
      if (result.items?.length) return id(result.items[0].record_id)
    }
    const files = []
    const notes = []
    let dropped = 0
    for (const { slot, jpeg, token: cached } of row.pictures) {
      const duration = row.payload.motionMs?.[slot] || 0
      let file_token = cached
      if (!cached) {
        const bytes = await clean(jpeg, duration)
        if (!bytes) {
          dropped++
          continue
        }
        const filename = numberOf(key) + '-' + (slot + 1) + (duration ? '.mp4' : '.jpg')
        file_token = await attachment(bytes, filename, duration, reserve)
        row.uploaded(slot, file_token)
      }
      files.push({ file_token })
      if (duration) notes.push('附件 ' + files.length + ' 为无声短片（' + duration / 1000 + ' 秒）')
    }
    if (dropped) notes.push('已过滤 ' + dropped + ' 个无效附件')
    const p = row.payload
    const result = await api(records + '?client_token=' + key, {
      fields: {
        反馈编号: numberOf(key),
        提交时间: row.created,
        来源: p.page,
        游戏: p.game || '平台',
        版本: p.version || '',
        分类: labels[p.category],
        反馈内容: p.text,
        设备: p.device,
        玩家代号: row.actor.slice(0, 16),
        对局: p.matchId || '',
        状态: '待处理',
        归档键: key,
        ...(action ? { 手动修复: action } : {}),
        附件说明: notes.join('。'),
        ...(files.length ? { 截图: files } : {}),
      },
    })
    return id(result.record?.record_id)
  }
  async function deliver(row, clean, reserve) {
    const { tid, records, destination, links } = await prepare()
    const action = links ? repairLink(env, row.id) : null
    requireValue(!row.destination || row.destination === destination, 'destination')
    if (!row.destination) row.bind(destination)
    let record = row.record
    if (!record) {
      record = await archive(row, records, clean, reserve, action)
      row.archived(record)
    }
    const p = row.payload
    const card = {
      header: { template: 'green', title: plain(numberOf(row.id) + ' · ' + labels[p.category]) },
      elements: [
        { tag: 'div', text: plain(p.game ? p.game + ' v' + p.version : p.page) },
        { tag: 'div', text: plain(p.text) },
        {
          tag: 'action',
          actions: [
            {
              tag: 'button',
              type: 'primary',
              text: plain('查看反馈与附件'),
              url: base[1] + '?table=' + tid + '&record=' + record,
            },
            ...(action
              ? [{ tag: 'button', type: 'default', text: plain(action.text), url: action.link }]
              : []),
          ],
        },
      ],
    }
    const sent = await api('im/v1/messages?receive_id_type=chat_id', {
      receive_id: chat,
      msg_type: 'interactive',
      content: JSON.stringify(card),
      uuid: row.id,
    })
    requireValue(sent.message_id && sent.chat_id === chat)
    row.done(Date.now())
  }
  async function owner() {
    const data = await api('im/v1/chats/' + id(chat) + '?user_id_type=open_id')
    requireValue(
      /^ou_[a-z0-9_-]+$/i.test(data.owner_id) && data.owner_id === env.NAN_REPAIR_OWNER,
      'destination',
    )
    return data.owner_id
  }
  async function sendCode(code) {
    const recipient = await owner()
    const result = await api('im/v1/messages?receive_id_type=open_id', {
      receive_id: recipient,
      msg_type: 'text',
      content: JSON.stringify({
        text:
          '南桌游社 · 本人设备验证 ' +
          code +
          '，5 分钟内有效。仅在你主动打开的修复页内输入，不要转发。验证后仍需单独确认才能修复。',
      }),
    })
    requireValue(result.message_id)
  }
  async function report(key) {
    const { records, tid } = await prepare()
    const result = await api(records + '/search?page_size=2', {
      field_names: ['反馈编号', '归档键', '游戏', '版本', '分类', '来源', '设备', '反馈内容', '截图', '状态'],
      filter: { conjunction: 'and', conditions: [{ field_name: '归档键', operator: 'is', value: [key] }] },
    })
    requireValue(!result.has_more && result.items?.length === 1, 'duplicate')
    const { record_id, fields: f } = result.items[0]
    requireValue(textOf(f.归档键) === key && textOf(f.反馈编号) === numberOf(key))
    const game = textOf(f.游戏)
    requireValue(game === '平台' || /^[a-z][a-z0-9-]{1,39}$/.test(game))
    const info = {
      number: numberOf(key),
      game,
      version: textOf(f.版本),
      category: textOf(f.分类),
      page: textOf(f.来源),
      device: textOf(f.设备),
      text: textOf(f.反馈内容),
    }
    requireValue(info.text.length <= 500 && JSON.stringify(info).length < 2500)
    const attachments = (f.截图 || []).slice(0, 2).map((v) => id(v.file_token))
    return {
      record: id(record_id),
      status: textOf(f.状态),
      info,
      attachments,
      url: base[1] + '?table=' + tid + '&record=' + record_id,
    }
  }
  async function update(record, fields) {
    const { records } = await prepare()
    const data = await api(records + '/' + id(record), { fields }, true, false, 'PUT')
    requireValue(data.record?.record_id === record)
  }
  async function screenshots(tokens) {
    const images = await Promise.all(tokens.map((t) => api('drive/v1/medias/' + id(t) + '/download')))
    return images.filter(Boolean)
  }
  async function progress(key, record, text, job = {}) {
    const config = await prepare()
    if (!config.progress) return
    const link = repairLink(env, key).link + '/board'
    const fields = { 执行进度: { text, link } }
    if (config.delivery && job.delivery) {
      fields['修复 PR'] = job.pr
        ? { text: 'PR #' + job.pr, link: 'https://github.com/infinityyf/NanTrippleOneTable/pull/' + job.pr }
        : null
      fields.修复版本 =
        job.deployed || (job.merged && job.game === '平台' && job.merged) || job.target || null
    }
    await update(record, fields)
  }
  return {
    prepare,
    prepareProgress,
    prepareDelivery,
    deliver,
    findChat,
    owner,
    sendCode,
    report,
    update,
    progress,
    screenshots,
  }
}
