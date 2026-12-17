// Only read the failed run's artifact name. No downloads, logs, exception text or user data.
const messages = {
  inventory: '平台包缺少原有文件，或新增了发布范围外的文件。请检查生产打包清单。',
  dependency: '运行依赖、锁文件或启动配置有变化，无法复用现有依赖。请核对生产包。',
  migration: '旧迁移被改写，或新迁移超出追加建表范围。请检查 migrations 目录。',
  schema: '试跑后的数据库结构或迁移记录与预期不符。请核对新增表。',
  database: '数据库副本未通过完整性检查。请先排查数据库。',
  preflight: '新版在数据库副本上启动或自检失败。请检查启动和迁移逻辑。',
  rollback: '旧版在升级后的数据库副本上自检失败，无法确认能安全回退。',
  catalog: '试跑改变了已发布的游戏版本。请检查启动逻辑。',
  maintenance: '已有全站维护计划。请等维护结束后重试。',
  busy: '仍有未关闭的房间或进行中的对局。请等房间关闭、对局结束后再点空闲上线。',
  changed: '切换前平台或游戏版本已变动。请重新预检。',
  stale: '主线或构建指纹已变化。请使用最新构建卡片。',
  build: '找不到可用的主线成功构建。请检查构建号和 CI 结果。',
  artifact: '构建包缺失、已过期或校验失败。请检查构建产物。',
  auth: '部署身份校验未通过或授权已过期。请核对权限并重新发起。',
  locked: '已有更新任务正在执行。请稍后重试。',
  health: '线上服务健康检查失败。请核对服务状态和实际运行版本。',
  service: '主机执行部署命令失败。请按运行号检查主机服务记录。',
  runtime: '当前平台尚不支持无感上线。首次升级请在空闲时使用 idle。',
  host: '主机拒绝了本次请求，未返回具体原因。请按运行号检查主机记录。',
  network: '未收到部署主机的有效响应。请先核对线上版本和网络。',
  confirmation: '主机回执与请求不匹配。请核对实际运行版本。',
}

export async function failureReason(api, run) {
  try {
    const { artifacts } = await api('actions/runs/' + run + '/artifacts')
    for (const a of artifacts) {
      if (a.workflow_run?.id !== run) continue
      const code = /^nan-platform-reason-([a-z]+)$/.exec(a.name)?.[1]
      if (Object.hasOwn(messages, code)) return messages[code]
    }
  } catch {
    // A cancelled or interrupted job may have no diagnostic artifact.
  }
  return '工作流未提供失败原因。请点「查看运行」核对失败步骤。'
}
