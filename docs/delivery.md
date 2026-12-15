# 自动构建和单游戏部署

## 信任边界

同一仓库有两条分支。main 存源码及工作流。nan-delivery 是独立历史的发布分支，仅存平台签名的 index.json 和以 SHA-256 命名的公开对象。该分支不参与构建，禁止合并回 main。正式服以只读 HTTPS 获取发布分支的提交号，按该提交取清单和缺少的对象。没有 Git 工作副本、GitHub 写令牌、游戏私钥或平台审批私钥。公开素材和规则会进入 Git 历史，发布前确认授权。不要把仓库或完整 dist 直接复制到生产。

| 环节 | 执行身份 | 可执行操作 |
|---|---|---|
| 开发 | 项目成员 | 单目录 PR、测试、交付自己的候选，按公钥绑定请求 check/status |
| 构建 | GitHub Actions 临时执行器 | 只读检出、构建、测试、上传候选，无生产密钥 |
| 游戏签名 | 受信的项目签名环境 | 对已审阅的 release.json 精确字节签名 |
| 平台批准 | 维护者专用环境 | 验证 CI、签名、来源、素材、存档、回退和行为，一次批准一个 ID |
| 更新 | 非特权独立进程 | 验签、下载、暂存、预检、空闲切换、记录结果 |
| 证书 | 独立受信助手 | 验证限时签名票据，只为固定域下的 32 位摘要子域配置 HTTPS |

普通开发者通过 fork 和 PR 贡献，禁止授予仓库级写权限。main 保护应要求 gate 和 CODEOWNERS 审核，禁止强推和删除。平台管理员承担管理员例外的责任。构建中运行的项目代码不可信，CI 成功不能替代人工审核。当前 local 规则执行模式只发布已审查信任的规则。所有提交均经过 GitHub PR。静态与固定 HTTPS 外站复用公共模板，由维护者[核验 CI 网页产物](game-updates.md)并安排开放。

## CI

### 单游戏 PR 自动审核

普通作者只提交一个游戏目录。平台负责人在独立的平台 PR 中维护 `.github/game-authors.json`，格式为 `{"my-game":[123456]}`，填授权贡献者的 GitHub 数字账号 ID。仓库所有者默认具备各项目维护权限。未登记作者走人工评审。首次 fork 运行如果需要批准，由维护者核对后启动 CI。

Platform 的 PR 任务成功后，Game PR review 从受保护的 main 加载规则。它只读取提交对象，不检出或执行 PR 代码，也不使用其制品。自动范围限单一既有项目的 README、VERIFICATION、MAPS、COVER 文档或受限 game.css、指定类型图片与音频。大厅封面 `resources/boot/cover.webp` 变更始终转人工审核。核对[封面规范](resources.md#大厅封面)、授权及实际裁剪。运行内容变更须同时仅递增 game.json、package.json 和锁文件的版本字段。其他 JSON 变化、脚本、依赖、规则、新游戏、删除、未授权作者、草稿、过期基线及 manual-review 标签均需人工处理。分支保护仍要求 gate 和一次批准，CODEOWNERS 保留平台、脚本和规则的负责人审核。检查属于确定性规则，不能代替素材授权、视觉和玩法验收。

审核工作流需要仓库允许 GitHub Actions 审批 PR。写权限仅用于审核、按指定 head SHA 合并和触发单项目 main 构建。若审核没有合并，检查运行摘要、冲突与保护条件，更新分支后重新检查。如已合并但未触发候选构建，在 Platform 对 main 手动指定该 ID。自动合并不会签名、批准发布或触发生产切换。

[Platform](../.github/workflows/verify.yml) 使用 Git 提交差异计算范围。一个游戏 PR 只能改 projects 下的一个 ID。游戏任务仅检出本游戏、独立检查器和候选收集脚本。签名游戏首发或版本变化要求 compatibility 及本项目封面。只换图也要递增版本。批准脚本将 Git 原图和签名对象逐一校验，拒绝缺图或不一致的候选。测试通过后 main 生成 `candidate-<id>-<commit>-<release.json SHA256>`，保留 30 天。仅含 candidate.json、release.json 和引用的 resources。静态和外站同样提交单目录 PR，成功合入 main 后生成 web-<id>-<commit>-<SHA256>，仅含 web.json。可从 Actions → Platform → Run workflow 选择 main 并输入一个 ID 重新构建。未增加版本的重建可供复核，不能覆盖发布版本。gate 检查所有适用任务。

平台变更独立构建、运行测试、检查模板和生产包。在站点源码根目录执行 `npm ci`、`npm run build`、`npm test`、`npm run production -- <唯一标签>`，得到 output/production-标签。CI 产物为 `platform-<commit>` 中的 platform.tgz。白名单见 [production.js](../tools/production.js)，仅入口 HTML、运行时脚本、精确匹配的构建资源、SDK、公开文档、迁移、管理工具、精简锁文件和校验清单。服务器执行 `sha256sum -c SHA256SUMS` 和 `npm ci --ignore-scripts --omit=dev`。运行依赖仅 ws 和 zod。平台版本单独审核和维护，游戏更新器没有替换平台的权限。

## 签名和批准一款游戏

1. 核对[项目签名交付](game-updates.md#开发者主动同步)。在隔离库验收联机、最少及最多人数、真实动作、存档、升级和回退。初次登记先核对授权并使用 admin.js bind 绑定独立公钥。接收包和验证用的公钥必须由不同的可信渠道核对。不要执行候选内脚本。
2. 从服务器 `node tools/admin.js plan my-game` 或线上状态获取当前版本及 revision，确认未处于维护或暂停。首次上架用 - 和 0。传入已审核的 SHA-256 及成功的 main Actions 运行 ID，精确检查提交、版本、项目未变化、产物名、签名与资源。审批会立即向公开发布分支推送，不要用于预览。
3. 在可信平台工作副本中设置 NAN_ORIGIN 为大厅的 HTTPS 来源。NAN_APPROVAL_DIR 默认 .signing/delivery，可改用受控目录。只在批准后执行以下命令。命令中的 1.0.0 和 3 是旧版本和发布修订示例。

```sh
export NAN_ORIGIN=https://play.example.com
npm run delivery -- approve my-game "$CANDIDATE" 1.0.0 3 "$SHA256" "$PUBLISHER_PUBLIC_PEM" "$RUN_ID"
```

平台审批密钥与每款游戏的签名密钥独立。签名清单绑定大厅、递增代次、项目、旧版本、修订、新版本、包摘要、提交、签名、bundleId 和 7 天有效期。审批不会修改源码分支。并发推送冲突时重新读取目标状态并复核，禁止强推。已绑定项目可按更新手册主动请求检查，维护者可启动 poll 服务。批准后撤销或人工回退后固定现状，使用 `npm run delivery -- observe my-game 1.0.0 "$CURRENT_RELEASE_DIGEST"` 发布更高代的只读基线。摘要取当前 releases.digest，不是 release.json 的文件哈希。撤销不能中断已开始执行的任务，紧急时先暂停两个计时器并确认任务停止，再检查 plan。

## 首次配置及平台更新

- 首次由维护者在独立签名环境 `npm run delivery -- keygen`。私钥最小权限、离线加密备份、永不上传。只将 public.pem 安装为 /etc/nan-table/delivery.pem。轮换须单独审核公钥、清单代次和恢复路径。已有发布分支不可重新初始化。
- 首次用只读查询 `SELECT game AS id,version,digest FROM releases WHERE active=1 ORDER BY game` 导出 JSON 数组到受控目录，确认后 `npm run delivery -- init "$BASELINE"`。清单 observe 只做对账，不发布、下架或改变任何游戏。
- 核验 Actions 运行状态及平台 ZIP 摘要，在服务器新 releases/<commit> 解压受信运行包，校验并安装精简依赖。使用服务账号备份 SQLite 和 .assets，先在隔离副本迁移并核对完整性。平台服务使用绝对 NAN_DB，current 指向发布目录，配置 NAN_DELIVERY=1 后启动。平台升级前暂停两个计时器并等 updater 退出。切换失败恢复旧 current 和服务配置，保留数据库及备份，切忌覆盖恢复后的新用户写入。
- 配套 [deploy](../deploy) 只由维护者安装。模板针对 /opt/nan-table/current、/opt/nan-table/runtime/bin/node、/etc/nan-table/site.env、nantable 服务账号和 /var/lib/nan-table/live。将 .service、.timer、.path 安装到 /etc/systemd/system。将 certificate.mjs 安装到 /etc/nan-table，脚本、单元和审批公钥均为 root 所有，更新器不可写。创建 root 持有的 /var/lib/nan-table-delivery 和仅 nantable 可写的 requests 子目录。使用通配 TLS 时去掉 NAN_CERT_QUEUE，无需证书助手。单版本证书方式要求已完成 Certbot 账号初始化、DNS、HTTP 80、游戏端口 4311 和 ACME webroot /var/www/nan-table-challenge。仅在 HTTPS 预检失败且票据有效时尝试配置。申请限频、nginx -t、平滑 reload、失败恢复原配置，保留旧版本域名。证书失败时不切换。
- 依次执行下列命令。首次手动 poll 核对现有版本。更新服务使用独立 systemd 进程，flock 串行化本机任务。全量检查在香港时间每天 00、06、12、18 点，Persistent 补查错过的周期。queue 每分钟只看本地请求和待处理任务，空队列不访问 GitHub。手工提前扫描不会改变六小时计划。

```sh
systemctl daemon-reload
systemctl enable --now nan-table-cert.path
systemctl start nan-table-delivery@poll.service
systemctl enable --now nan-table-poll.timer nan-table-queue.timer
systemctl list-timers 'nan-table-*'
journalctl -u nan-table-delivery@poll -u nan-table-delivery@queue -u nan-table-cert -n 80
```

## 故障处理

迁移 006 的 delivery_requests 保留每个项目最后一次签名请求时间，delivery_channel 保存已接受的全局代次及摘要，delivery_jobs 保存各目标状态、原因和重试时间。详细切换事件仍在 deployment_events。全局验签失败或同代内容变化拒绝执行。单游戏失败独立记录，不阻止其他已授权项。GitHub 不可用时继续运行旧版。检查未消费请求和定时器日志，必要时在恢复后手动触发 poll。

- staging 后校验媒体内容及入口、最小最大人数和投影恢复。waiting 期间不清退房间，待空闲重新核验。未完成任务重启后从数据库恢复。过期、版本倒退、修订变化、存档不兼容、密钥错误都需要核对，禁止自动使用 --reviewed。
- 最终写事务再次检查 revision、绑定房间和未结束对局，维护与开放原子提交。重复任务按代次和请求号去重。切换后核对状态、契约、版本 HTML 和 JS。失败时只在旧版预检通过、空闲、修订和存档兼容时回退。首次上架无旧版、已有房间或无法安全回退时标记 manual 并由维护者处理。回退后同一代不重复上线。
- 如需暂停自动化，停用两个 timer 并等待正在运行的 service 结束，停用 nan-table-cert.path，关闭 NAN_DELIVERY 后在平台维护窗口重新加载。日常单游戏维护按[维护手册](game-updates.md)执行，无需重启大厅。
