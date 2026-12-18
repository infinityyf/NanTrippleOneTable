import { numberOf } from '../../server/feedback-store.js'

export const failure = Object.freeze({
  unknown: '未记录具体原因',
  dependencies: '工程依赖准备失败，请检查锁文件和网络',
  stale: '反馈内容或状态已变化',
  expired: '排队超过 24 小时',
  timeout: '执行超时或接收器失联',
  directory: '未找到授权工程或目录校验失败',
  preflight: '启动前检查失败',
  image: '截图校验失败',
  launch: '无法启动 Codex 进程',
  startup: 'Codex 在会话启动前退出',
  login: '请检查 Codex 登录状态',
  denied: '本机访问被拒绝',
  options: '当前 Codex 不接受启动参数',
  thread: '会话编号不匹配',
  stream: '执行事件格式异常',
  exit: 'Codex 未正常结束',
  turn: 'Codex 报告执行失败',
  format: '未收到完整验证报告',
  unverified: '修复未通过验证',
  scope: '改动范围需要人工核对',
  repository: '独立工作目录准备失败',
  empty: '没有可提交的修复',
  version: '游戏版本未正确递增',
  sensitive: '内容未通过公开提交检查',
  github: '无法确认 PR，请检查 GitHub 和本机工作树',
  closed: 'PR 已关闭，未合并',
})
const labels = { running: '执行中', queued: '排队中', failed: '失败', done: '已修复', published: '已发布' }
const stages = ['电脑已领取，等待 Codex 启动', 'Codex 已启动', '正在处理', '正在核对结果', '正在提交修复 PR']
export function deliveryLinks(r) {
  const links = []
  if (r.thread) links.push('<a href="codex://threads/' + r.thread + '">打开对话</a>')
  if (r.pr)
    links.push(
      '<a rel="noreferrer" href="https://github.com/infinityyf/NanTrippleOneTable/pull/' +
        r.pr +
        '">PR #' +
        r.pr +
        ' ↗</a>',
    )
  return links.join('　')
}
export function fixVersion(r) {
  return r.game === '平台' ? (r.deployed || r.merged || r.target || '').slice(0, 12) : r.target || ''
}
export function describe(r) {
  if (r.release === 'published') return '已发布 · ' + fixVersion(r)
  if (r.release === 'merged') return '已合并 · 等待上线 · ' + fixVersion(r)
  if (r.release === 'review') return 'PR #' + r.pr + ' 待审核 · ' + fixVersion(r)
  if (r.state === 'queued') return r.dirty ? '等待飞书同步' : '等待电脑接收'
  const edit = r.changed ? '已观察到文件修改 · ' : ''
  if (r.state === 'running') return edit + stages[r.phase]
  if (r.state === 'done') return '本地修复与验证完成'
  return '失败 · ' + edit + (failure[r.reason] || failure.unknown)
}
export function clock(ms) {
  return new Date(ms + 28800000).toISOString().slice(5, 19).replace('T', ' ')
}
function duration(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return seconds < 60
    ? seconds + ' 秒'
    : seconds < 3600
      ? Math.floor(seconds / 60) + ' 分 ' + (seconds % 60) + ' 秒'
      : Math.floor(seconds / 3600) + ' 小时 ' + Math.floor((seconds % 3600) / 60) + ' 分'
}
const css = `
*{box-sizing:border-box}body{margin:0;background:#f4f7f6;color:#162f2d;font:14px/1.55 system-ui,"Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
a{color:#096758;text-decoration:none}a:hover{text-decoration:underline}a:focus-visible{outline:3px solid #439b8a;outline-offset:3px}
main,header>div{width:min(1120px,92vw);margin:auto}header{background:#fff;border-bottom:1px solid #dbe4df}
header>div,section,footer,nav,.actions,.brand,.host{display:flex;align-items:center;justify-content:space-between;gap:12px}
header>div{height:64px}.brand{font-weight:700;font-size:16px}.brand svg{width:28px;height:28px}.host{gap:7px;font-size:13px}
i{display:inline-block;width:8px;height:8px;border-radius:100%;background:currentColor}.host i{background:#ab651a}.online i{background:#10865d}
section{padding:36px 0 24px}h1{font-size:28px;letter-spacing:.01em;margin:0 0 5px}small,footer,p,.head{font-size:13px;color:#516b66}
.actions a,.page{border:1px solid #cedbd6;background:white;padding:9px 15px;border-radius:8px;display:inline-block}
.actions svg,article a svg{width:16px;height:16px;vertical-align:-3px;margin-right:6px}
.panel{background:white;border-radius:14px;border:1px solid #dbe4df;overflow:hidden;box-shadow:0 3px 8px #24423804}
nav{justify-content:flex-start;gap:28px;padding:0 24px;border-bottom:1px solid #dbe4df}
nav a{padding:19px 0 16px;border-bottom:3px solid transparent;color:#566e69;white-space:nowrap}
nav a[aria-current]{color:#056453;border-color:#10745f;font-weight:700}
nav b{margin-left:8px;color:#385751;font-size:13px}
article,.head{display:grid;grid-template-columns:minmax(175px,1.15fr) minmax(255px,1.8fr) minmax(165px,1fr) 76px;align-items:center;gap:16px;padding:21px 24px}
article+article{border-top:1px solid #e4eae7}.head{background:#f7faf8;padding-block:11px}article:hover{background:#f9fbfa}
strong{font-size:16px;overflow-wrap:anywhere}article small{display:block;margin-top:6px;overflow-wrap:anywhere}
.tag{font-weight:600;font-size:13px;padding:4px 9px;display:inline-flex;gap:7px;align-items:center;border-radius:6px}
.tag i{width:6px;height:6px}.failed{background:#fff0ed;color:#ab3925}.done{color:#086745;background:#e5f6ec}.running{color:#2255a3;background:#eaf2ff}.queued{color:#76540e;background:#fff5dc}
article a{text-align:right;padding:10px 0}.hint{font-size:13px;color:#994621;margin-top:6px}.time{color:#3a5551}
.empty{text-align:center;margin:0;padding:56px 12px}.empty strong{color:#27493f;display:block;margin-bottom:7px}footer{padding:18px 0 28px;flex-wrap:wrap}footer div{display:flex;gap:10px;align-items:center}
.published{background:#d7f2e9;color:#055848}.links{display:flex;gap:8px;flex-wrap:wrap}.links a{padding:4px 0;text-align:left}nav{flex-wrap:wrap}
@media(max-width:840px){article,.head{grid-template-columns:1fr 1.3fr 1fr 63px;padding-inline:16px;gap:10px}nav{padding:0 16px;gap:20px}}
@media(max-width:690px){header>div{height:56px}.brand{font-size:14px;gap:8px}.brand svg{width:24px}section{padding:22px 0 16px}h1{font-size:23px}.actions a{padding:8px 12px}
section small,footer,.host{font-size:12px}nav{gap:8px;justify-content:space-between;font-size:13px;padding:0 12px}nav a{padding:14px 0 11px}nav b{margin-left:4px}
.head{display:none}article{grid-template-columns:1fr auto;gap:10px;padding:17px 14px}article a{grid-column:2;grid-row:1}
article>div:nth-child(2),.time{grid-column:1/-1}.time{font-size:12px}.time small{font-size:12px;margin-top:2px}article small{font-size:12px}.tag{padding:3px 7px;font-size:12px}
footer{gap:8px}.host{gap:5px}nav{flex-wrap:wrap}}
@media(max-width:480px){nav{display:grid;grid-template-columns:repeat(3,1fr);gap:0 10px;padding:6px 10px}nav a{text-align:center;padding:9px 0 6px}}
`
export function renderBoard({ counts, rows, seen, time, filter, page, pages }, link, escape) {
  const online = seen !== null && time - seen < 60000
  const href = (state, n = 1) => '?filter=' + (state || 'all') + '&amp;page=' + n
  const total = Object.values(counts).reduce((s, n) => s + n, 0)
  const tab = (state, n) =>
    '<a href="' +
    href(state) +
    '"' +
    (state === filter ? ' aria-current="page"' : '') +
    '>' +
    (labels[state] || '全部') +
    '<b>' +
    n +
    '</b></a>'
  const row = (r) => {
    const missed = r.state === 'running' && time - (r.beat ?? r.started) >= 60000
    const active = ['queued', 'running'].includes(r.state)
    const start = r.started ?? r.submitted
    const notes = [
      missed ? '超过 60 秒未收到任务心跳，请检查接收器' : '',
      r.dirty ? '状态待同步' : r.push != null ? '飞书进度待同步' : '',
    ].filter(Boolean)
    const at = r.started ? '领取' : r.submitted ? '提交' : ''
    const elapsed = r.ended || (active ? time : null)
    return `<article><div><strong>${escape(r.game || '历史任务')}</strong> ${escape(r.version || '')}<small>${numberOf(r.key)} · 第 ${r.tries} 次</small></div>
    <div><span class="tag ${r.state}"><i></i>${labels[r.state]}</span><small>${escape(describe(r))}</small>
    <div class="links">${deliveryLinks(r)}</div>
    ${notes.length ? '<div class="hint">' + notes.join(' · ') + '</div>' : ''}</div>
    <div class="time">${start != null ? at + ' ' + clock(start) : '历史时间未记录'}
    <small>${start != null && elapsed != null ? (r.started ? '用时 ' : '等待 ') + duration(elapsed - start) : '未记录耗时'}</small>
    ${r.published ? '<small>确认上线 ' + clock(r.published) + '</small>' : r.ended ? '<small>结束 ' + clock(r.ended) + '</small>' : r.state === 'running' && r.beat ? '<small>心跳 ' + clock(r.beat).slice(6) + '</small>' : ''}</div>
    <a href="${escape(link(r.key))}" aria-label="查看 ${numberOf(r.key)}">详情 ↗</a></article>`
  }
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="15">
  <title>修复看板 · 南桌游社</title><style>${css}</style>
  <header><div><div class="brand"><svg viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" rx="7" fill="#106752"/><path d="M6 7h16v4h-6v10h-4V11H6z" fill="white"/><circle cx="20" cy="18" r="2.2" fill="#a6e1bc"/></svg>南桌游社</div>
  <div class="host ${online ? 'online' : ''}"><i></i>${online ? '接收器在线' : seen === null ? '等待接收器连接' : '接收器心跳中断'}</div></div></header>
  <main><section><div><h1>修复看板</h1><small>飞书发起的 Codex 任务 · ${clock(time).slice(6)} 更新</small></div>
  <div class="actions"><a href="${href(filter, page)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 11a8 8 0 1 0-1 6M20 4v7h-7"/></svg>刷新</a></div></section>
  <div class="panel"><nav aria-label="筛选任务">${
    tab('', total) +
    Object.keys(labels)
      .map((s) => tab(s, counts[s]))
      .join('')
  }</nav>
  <div class="head"><span>工程与反馈编号</span><span>最近一次执行</span><span>时间与耗时</span><span></span></div>
  ${rows.map(row).join('') || '<p class="empty"><strong>暂无' + (labels[filter] || '修复') + '任务</strong>在飞书中确认的修复会显示在这里。</p>'}</div>
  <footer><span>香港时间 · 每 15 秒刷新 · 对话在接收电脑打开，核实线上版本后才标记已发布</span>
  ${pages > 1 ? '<div>' + (page > 1 ? '<a class="page" href="' + href(filter, page - 1) + '">上一页</a>' : '') + page + ' / ' + pages + (page < pages ? '<a class="page" href="' + href(filter, page + 1) + '">下一页</a>' : '') + '</div>' : ''}</footer></main></html>`
}
