import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { numberOf } from '../../server/feedback-store.js'
import { renderBoard, describe, deliveryLinks } from './repair-board.mjs'

const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const nonce = () => randomBytes(32).toString('base64url')
const minute = 60000
export function fingerprint(row) {
  return createHash('sha256')
    .update(JSON.stringify([row.record, row.info, row.attachments]))
    .digest('hex')
}
function header(res, html, status = 200) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy':
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(html)
}
const form = (action, label, inputs = '') =>
  '<form method="post">' +
  inputs +
  '<button type="submit" name="action" value="' +
  action +
  '">' +
  label +
  '</button></form>'
function view(res, key, title, content) {
  header(
    res,
    `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>南桌游社 · 反馈修复</title><style>
*{box-sizing:border-box}body{margin:0;background:#f1f5f4;font:16px/1.65 system-ui,"Microsoft YaHei",sans-serif;color:#173f38}main{margin:clamp(22px,9vh,120px) auto;width:min(92%,490px);background:white;border:1px solid #dae6df;border-radius:18px;padding:clamp(20px,6vw,36px);overflow-wrap:anywhere}
small{color:#51726a;font-size:13px}h1{margin:18px 0 12px;font-size:25px;line-height:1.4}p{margin:12px 0;color:#405c56}article{white-space:pre-wrap;border-left:3px solid #67aa92;padding:10px 14px;background:#f4f8f6;margin:18px 0}button,input{font:inherit;border-radius:10px;padding:13px;width:100%}button{background:#12664e;color:white;border:0;font-weight:600;cursor:pointer;margin-top:15px}input{border:1px solid #c2d4cc;letter-spacing:4px;margin-top:12px}a{color:#116d56}footer{margin-top:22px;border-top:1px solid #e3eae6;padding-top:12px;font-size:13px;color:#5a766f}
</style><main><small>南桌游社　/　${numberOf(key)}</small><h1>${escape(title)}</h1>${content}<footer>仅在你确认后创建任务。查看、刷新和转发链接均不会发起修复。</footer></main></html>`,
  )
}
export function pages({ bot, queue, now = Date.now }) {
  const sessions = new Map(),
    challenges = new Map(),
    confirmations = new Map()
  let nextCode = 0
  return async function page({ key, res, cookie, data, path, board, link }) {
    const show = (title, content) => view(res, key, title, content)
    const time = now()
    for (const m of [sessions, challenges, confirmations])
      for (const [id, item] of m) if (item.until <= time) m.delete(id)
    const session = /(?:^|;\s*)__Secure-nan-repair=([\w-]{43})(?:;|$)/.exec(cookie)?.[1]
    const action = data?.get('action')
    if (!sessions.has(session)) {
      if (board && !key) {
        header(
          res,
          '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>南桌游社 · 修复看板</title><main style="max-width:30em;margin:12vh auto;padding:24px;font:16px/1.8 system-ui;color:#173f38"><h1>修复看板</h1>请从飞书反馈表的「执行进度」打开看板，验证群主身份后即可在此设备直接访问。</main></html>',
        )
        return
      }
      if (action === 'send') {
        if (time < nextCode || challenges.size >= 6)
          return show('请稍后再试', '<p>验证消息发送过于频繁。请在一分钟后重新打开卡片。</p>')
        nextCode = time + minute
        const code = String(randomInt(10000000, 100000000)),
          ticket = nonce()
        await bot.sendCode(code)
        challenges.set(ticket, { code, key, tries: 0, until: time + 5 * minute })
        return show(
          '输入飞书验证码',
          '<p>已私聊发送给绑定的群主，5 分钟内有效。</p>' +
            form(
              'verify',
              '验证此设备',
              '<input type="hidden" name="ticket" value="' +
                ticket +
                '"><input name="code" inputmode="numeric" autocomplete="one-time-code" placeholder="8 位验证码" pattern="[0-9]{8}" required>',
            ),
        )
      }
      if (action === 'verify') {
        const ticket = data.get('ticket'),
          c = challenges.get(ticket),
          code = data.get('code') || ''
        if (
          c?.key === key &&
          ++c.tries <= 5 &&
          /^\d{8}$/.test(code) &&
          timingSafeEqual(Buffer.from(c.code), Buffer.from(code))
        ) {
          challenges.delete(ticket)
          const id = nonce()
          sessions.set(id, { until: time + 30 * 24 * 60 * minute })
          res.setHeader(
            'Set-Cookie',
            '__Secure-nan-repair=' +
              id +
              '; Path=/feedback-repair/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000',
          )
          res.writeHead(303, { Location: path, 'Cache-Control': 'no-store' })
          res.end()
          return
        }
        return show('验证码不正确或已过期', '<p>请返回重新输入，或重新打开卡片获取验证码。</p>')
      }
      return show(
        '验证本人设备',
        '<p>首次使用时，反馈助手会把验证码私聊发给指定的群主。请在自己的手机或电脑上操作。</p>' +
          form('send', '获取飞书验证码'),
      )
    }
    const permit = data && confirmations.get(data.get('permit'))
    if (action === 'start') confirmations.delete(data.get('permit'))
    await bot.owner()
    if (board) {
      const filter = board[2] && board[2] !== 'all' ? board[2] : ''
      header(res, renderBoard(queue.board(filter, Number(board[3] || 1)), link, escape))
      return
    }
    const row = await bot.report(key)
    const item = queue.get(key)
    const detail =
      '<b>' +
      escape(row.info.game) +
      ' ' +
      escape(row.info.version) +
      '</b><p>' +
      escape(row.info.category) +
      ' · ' +
      escape(row.info.device) +
      '</p><article>' +
      escape(row.info.text) +
      '</article><a href="' +
      escape(row.url) +
      '" rel="noreferrer">查看反馈与截图</a>　<a href="' +
      escape(path) +
      '/board">修复看板</a>' +
      (item
        ? '<p>本次执行 · ' +
          escape(describe(item)) +
          '</p>' +
          deliveryLinks(item) +
          queue
            .history(key)
            .filter((t) => t.thread !== item.thread)
            .map((t, i) => '<p>历史对话 ' + (i + 1) + ' · ' + deliveryLinks(t) + '</p>')
            .join('')
        : '')
    const active = item && ['queued', 'running'].includes(item.state)
    if (active || item?.state === 'done' || !['待处理', '修复失败'].includes(row.status) || item?.dirty)
      return show(
        item?.state === 'queued'
          ? '等待电脑接收'
          : item?.state === 'running'
            ? '修复中'
            : item?.state === 'done'
              ? item.release === 'published'
                ? '已发布'
                : item.release === 'merged'
                  ? '已合并'
                  : item.release === 'review'
                    ? 'PR 待审核'
                    : '修复完成'
              : item?.dirty
                ? '同步状态中'
                : row.status,
        detail + '<p>当前条目不会重复提交。</p><a href="' + escape(path) + '">刷新状态</a>',
      )
    const snapshot = fingerprint(row)
    if (action === 'start') {
      if (
        permit?.key !== key ||
        permit.session !== session ||
        permit.snapshot !== snapshot ||
        permit.attempt !== item?.attempt ||
        permit.status !== row.status
      )
        return show('确认已失效', '<p>记录已变化或确认已过期。请从飞书重新打开并核对。</p>')
      if (!queue.enqueue(key, row.record, snapshot, item?.attempt, row.info, true))
        return show('已有任务', '<p>请从表格查看最新状态。</p>')
      res.writeHead(303, { Location: path + '/board' })
      res.end()
      return
    }
    const id = nonce()
    if (confirmations.size > 200) confirmations.clear()
    confirmations.set(id, {
      key,
      session,
      snapshot,
      status: row.status,
      attempt: item?.attempt,
      until: time + 10 * minute,
    })
    show(
      row.status === '修复失败' ? '重新发起修复' : '核对修复任务',
      detail +
        '<p>将这一条反馈和截图交给独立 Codex 对话。验证通过后会自动推送修复并创建公开 GitHub PR。审核通过后，仓库现有流程可能自动合并和发布。</p>' +
        form('start', '确认修复并提交 PR', '<input type="hidden" name="permit" value="' + id + '">'),
    )
  }
}
