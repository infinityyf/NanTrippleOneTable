# 自动构建和单游戏部署

## 飞书开发通知

[飞书开发通知](https://github.com/infinityyf/NanTrippleOneTable/actions/workflows/feishu.yml) 独立于审批和签发。仅在网站仓库的 main 上运行。通知任务无仓库写权限，不检出投稿分支，不读取游戏包、构建日志、签发密钥或玩家数据。飞书失败不会阻止审核、合并或发布。禁止把通知任务设为合并必需检查。

- 飞书群自定义机器人启用签名校验。在仅允许 main 分支、无标签的 GitHub 环境 nan-feishu-notify 中设置 FEISHU_WEBHOOK 和 FEISHU_SIGN_SECRET。不要将地址或密钥放入仓库、普通变量、日志和 PR。轮换后，由仓库所有者在该工作流选择 main 并点 Run workflow，只发送一张测试卡片，不重放历史事件。
- 只推送需处理的审核阻塞、CI 失败或等待批准、PR 合并、游戏签发流程失败、游戏实际在线版本变化和平台部署结果。卡片显示 GitHub 作者名和链接，不直接 @ 群成员，不转发源代码、评论正文或日志。P3 单独出现且通过审核校验时不发提醒。平台预检成功与游戏签发成功均不当作上线。
- 工作流结束时扫描，另有每 15 分钟一次的补查。即使机器人合并未产生关闭事件，也能查到近期合并。检查最近 48 小时更新的开放 PR、近 6 小时合并和主线运行。首次读取大厅公开 games/status 时建立基线，之后仅在 online 版本变动时报告。两次检查间短暂上线后又回退的版本可能无法观察到。
- 去重回执 nan-feishu-v1 只含摘要、时间及初始化标志，保留 7 天。只恢复本仓库主线同一通知工作流的回执。同一阻塞在重复扫描时不刷屏，未被飞书确认的通知可在后续扫描重试。回执过期、上传失败或网络超时可能导致重复。需要暂停时可单独禁用该工作流，保留原审核和发布配置。

## PR 代码审查

仓库在 Codex 的代码审查设置中选择「所有 PR」和「每次推送时」。打开 PR 或推送变更时由 GitHub 触发审查，无需发送聊天消息。仓库管理员可在 [代码审查设置](https://chatgpt.com/settings/code-review) 确认配置。审查使用 GitHub 应用，不向 PR 任务发放模型密钥或发布密钥。

CI 成功后，Game PR review 的机器人审核路径和成员合并路径都从受保护的主分支加载检查脚本。它按 PR 编号读取官方机器人 `chatgpt-codex-connector[bot]` 的摘要，核实数字 ID、账号类型、完整提交号、审查状态和发现标志。启用同一提交的安全审查时，它也须通过。表情、普通评论、旧提交或缺失的结论不能触发自动合并。合并前再次核实结果、分支与批准，合并请求固定到已核验的提交。

每次触发最多等待约 12 分钟。不会启动定时任务。AI 有阻塞发现、摘要格式异常、重复、评论达到 100 条无法确认唯一性或超时，则停止自动处理。查看 [PR 检查](https://github.com/infinityyf/NanTrippleOneTable/actions/workflows/review.yml) 和机器人摘要。修复后推送新提交重新审查。若仅为延迟，确认同一提交已有通过的回执后重跑原 PR 的 Platform 检查。草稿转为待审也会触发检查。

**审查级别**。最新代码审查无发现可以继续。有发现时只接受官方审查在该提交下的完整明细，每条必须带可核对的 P3 标记、审查编号和原始提交号。P0、P1、P2、混合级别、未完成、级别不明、缺失或截断均阻塞。独立安全审查仍须无发现。P3 不会被关闭或自动标记已解决。所有原有作者权限和批准要求继续生效。

**主线同步**。[Sync PRs with main](../.github/workflows/sync-main.yml) 在主线推送或相关工作流完成后检查 PR，也可在 main 手动触发。只对同仓库、有写权限的人类作者的开发分支执行 GitHub 原生同步。跳过草稿、暂停标签、反对票、冲突、发布分支和外部 fork。同步使用预期的完整分支提交，发生竞争时停止，不强推。主线发生变化时，审核按共同祖先到 PR 提交的差异识别改动，不把主线新增的游戏当作本 PR 修改。落后主线的提交仍不能合并。

同步后的提交重新检查 CI、Codex 和独立批准。若 GitHub 将触发人标为 Actions 机器人，仅当受保护工作流核对了原作者构建、双亲提交和 GitHub 预合并文件树并留下匹配该 PR 和新提交的证明时，才可沿用可信作者身份。不能复用旧审批或旧构建摘要。[GitHub 可能要求批准启动新工作流](https://docs.github.com/en/actions/concepts/security/github_token)。此时请有写权限的成员核对后点击 Approve workflows to run。同步不授予其他账号审核或签发权限。机器人触发的 CI 可能没有后续 workflow_run 事件。同步器会从 main 单独唤起 Game PR review，仅传递 PR 编号和同步后的完整 SHA。审核器最多等待 15 分钟，核对真实的机器人 PR 构建完整通过后再检查 Codex。它不会代批 CI。超时后可在 main 手动运行 Game PR review，输入 `PR编号:同步后的完整SHA`。主线移动、作者推送新提交或 CI 失败均停止处理。

**全仓库可信作者**。`infinityyf` 和 `jiangzuojiben` 从本仓库分支提交时，审核器核验数字账号 ID、当前写权限、触发人及最新提交。两人可在全仓库走机器人独立批准和自动合并，范围包括平台、审批、CI、依赖、权限和签发机制。游戏新增语音、实时通道或 AI 席位可凭逐款构建证明自动签发。其他作者的敏感变更仍需所有者审核。平台部署始终单独审批。作者不能自己投票。由受保护主线的审核任务投独立批准票，任何人都不能仅凭用户名、提交作者字段或 PR 内改动的名单获得授权。

**主线保护**。保留严格更新、至少一票独立批准、推送新提交撤销旧票、禁止强推和删除。将 GitHub Actions 的 `gate` 和 `nan-review` 都设为必需。后者由受保护主线的 `workflow_run` 仅通过 Git 对象、构建元数据和 GitHub API 复核作者、适用任务、Codex 与阻塞评审。该任务只有提交状态写权限，不能批准或合并。CODEOWNERS 的路径匹配不能按作者区分，所有者审核由此状态按身份执行。启用时先要求新状态再移除旧路径约束，回退时先恢复路径责任人。旧 PR 同步主线并重跑检查。

这两位账号有能力通过 PR 改变之后的审批、工作流和签发逻辑，即使没有服务器登录权限也可能影响后续发布。保护两人的 GitHub 登录与分支写权限。游戏工程任务的授权目录和独立构建要求保持不变。

## 单游戏自动发布

签发器逐字段比对发布清单和同一合并提交的 `game.json`。官方模板允许把 `preview.json` 的 `theme` 写入未声明主题的游戏清单。包内主题必须与该提交中的声明一致，已有的显式主题不可被覆盖。

网站源码在 `main`。一次 PR 可修改多个 `projects/<id>/` 目录。逐款附版本、可复现的联机、隐私、结算和兼容验收。改运行内容时提升版本。合入主分支后由 **Publish approved game** 复核并自动签发，开发者无需登录服务器或在自己的游戏里配置部署密钥。

| 变化 | 审核门槛 |
|---|---|
| 上述两位可信作者 | 适用于所有目录。规则包的运行变更要提升版本并核对精确构建证明。仅文档或测试可不换版。静态入口可合并，实际开放单独处理 |
| 普通作者采用平台模板依赖的全新规则游戏、既有游戏的一般代码或封面 | 另一位当前具有 write、maintain 或 admin 权限的成员批准最新提交，且 gate 成功。作者、访客、评论、旧批准和被撤销的票无效 |
| ImgBot | 仅限[逐张验证的无损优化](#imgbot-图片审核)，不授权任何游戏签发 |
| 已登记作者的限定文档、样式和素材 | 沿用受限的机器人审核。文档不触发换版。服务器复核自动批准包的规则、契约及除 CSS 外的网页代码未变 |
| 其他作者的新项目偏离模板的依赖或启动脚本、现有项目修改依赖或安装脚本、敏感配置、未获单独授权的能力提升 | 须由仓库所有者把关。依赖检查被拦后由所有者审批并重新运行 Platform。新增语音、实时通道或机器人的权限在签名前再与已上线契约对比 |
| 其他作者的平台代码、审批名单、工作流和权限策略 | `nan-review` 要求仓库所有者对最新提交独立批准。平台包独立部署，不进入游戏签发路径 |
| 静态页面及外站 | 继续独立审核 web.json，禁止自动获得自定义规则执行权 |

**合并与正式启用**。成员批准、要求修改、撤销批准和 PR 检查均会触发复核。按评审人的最后一次有效表态判断，普通评论不覆盖投票。仅在基线新鲜、所有项目均符合审批要求、无阻塞评审、可合并时自动合并。若 GitHub 未触发合并，可按相同门槛正常合并。加 `manual-review` 可暂停自动审核和签发，`no-publish` 阻止自动发布。签发时再次核对 PR、最新有效批准、合并树、主分支项目是否仍一致、成功的 CI、候选归档和逐文件哈希、封面、版本、站点修订。任何失败均查看 Actions 日志。重跑时用 Publish approved game 选择 main、输入成功的 Platform 主分支运行 ID，默认 inspect 只读，确认后取消勾选才签发。已收到的发布任务需要在服务器端单独撤销。

**权限边界**。独立 GitHub Environment `nan-game-publish` 使用 Selected branches，只允许分支 main，不允许标签和 PR。两份全新随机的 32 字节种子按 Base64 存为该环境的 NAN_GAME_SEED 和 NAN_CHANNEL_SEED。前者用 HKDF 按游戏 ID 分离 Ed25519 签名，后者签审批清单、证书申请和唤醒请求。签发器只运行受保护的发布工具，不检出游戏工作目录，不安装游戏依赖，不执行候选。签名之外的步骤不注入种子。禁止向任何工作流提供 SSH 登录密钥、个人令牌、原有项目或原平台签名私钥。引用该环境的工作流按全仓库策略审核。环境失效时停用自动签发，按独立受控流程轮换并核对服务端公钥，禁止自动重绑。

**三条分支**。`nan-automatic` 和 `nan-delivery` 各自只含签名 index.json 和哈希对象，禁止合入 main。前者的 scheduled 策略支持补偿维护，后者保留旧签名和 when-idle 空闲策略。两套验签和防重放记录独立。相同项目优先匹配更高的预期修订，同修订采用更新的批准。首次上架先核验独立签名和包，再绑定新 ID。既有项目保留原 publisher_keys，自动公钥另行固定。审批七日有效。被暂停、过期、校验不通过或修订变化时停止切换。开发者只读状态以 `/api/v1/games/status` 为准。

**运行配置**。平台迁移 011。先建立用独立审批密钥签名的空 nan-automatic 索引，初始代次使用毫秒时间戳。服务器只安装对应 Ed25519 公钥 `/etc/nan-table/automatic.pem`，旧公钥继续保留。主服务设置 NAN_AUTOMATIC_KEY 指向此文件、NAN_DELIVERY=1 和 NAN_DELIVERY_WAKE=/var/lib/nan-table/live/delivery.wake。安装更新器、证书助手与 nan-table-wake.path，启用路径监听和原有两个 timer。签名 notify 到达即唤醒单项目队列，每分钟处理遗漏唤醒和待重试任务。空闲立即切换，旧房占用只等待，其他项目不参与。

**恢复和维护**。香港时间每天 06:00 定时检查。只有已明确签发 scheduled 的目标在验证新包、证书、旧版健康和存档兼容后仍有房间，才通知该游戏提前 600 秒暂停新局。截止时复核批准、修订和目标，原子中止未完局、释放该游戏座位并切换，玩家留在好友房。目标不可信或错过维护窗口时保留旧局。截止前可由运维执行 `node tools/admin.js cancel-game-plan <id> --reviewed`。取消后重新审核与签发，切换后的健康检查失败按安全条件回退。

全站维护只能由平台所有者独立决定。当明确需要停服且已验收的目标平台包、哈希和备份都准备好时，在维护主机使用 `node tools/admin.js site-schedule <平台完整提交号> --reviewed`。下一次全量检查才开始全站十分钟通知。按定时器执行时，请在香港时间 06:00 前七小时内排期，普通游戏请求不能触发。期间停止新开房，截止后结束各游戏旧局、保留好友关系和房间。用 `site-cancel` 加同一提交号和 --reviewed 可撤销。维护者确认所有局已释放后单独切换已审核的平台运行包，再用 `site-finish` 加同一提交号和 --reviewed 恢复。排期七小时内未被消费即失效，截止后十五分钟仍未完成会解除维护。这个操作不会自行更新主机代码、下载任意 URL 或重启服务。

## ImgBot 图片审核

ImgBot 仅可通过独立的无损检查合并已有游戏目录中的静态 PNG、JPG、JPEG 优化。每张必须变小且尺寸、解码像素、透明度、方向和色彩解释一致。调色板重排、等效 sRGB 标记和普通备注可不同。SVG、动画、大厅封面、代码和版本文件不走该通道。整条 PR 全部通过才可合并。不会自动签发或改变线上版本，后续发布仍由获授权开发者按游戏递增版本。

[配置文件](../.imgbotconfig)使用非激进压缩并忽略矢量图等不适用格式。受保护的审核流程只读取本仓库 `imgbot` 分支，对照当前主线检查完整 Git 差异。只接受 `imgbot[bot]`（数字 ID `31301654`，类型 Bot）创建的 PR，构建由该机器人或所有者触发。所有者可同步落后的机器人分支，重新触发完整检查。

- 独立只读任务从 main 加载校验程序，使用固定版本与哈希的 Pillow，不检出 PR 工作树，不执行游戏代码。逐文件验证格式、传输体积、帧数、解码后 RGBA 及显示相关元数据。只允许已有签名工程的资源、原图和文档图片目录。单张最多 24 MiB、16777216 像素，每次最多 300 张，原图总计最多 256 MiB。
- `nan-review` 和合并任务都核实同一次只读任务成功、基线及 PR 提交完全一致。需要每个游戏的 CI、`gate`、最新 Codex 审查通过和独立批准。缺失结论、撤票、混入非图片或校验失败均不放行。查看 Game PR review 的 images 日志定位文件，排除不合格项后重新提交。
- 该账号不进入可信开发者名单，成员自动合并和游戏签发不接受此身份。无需在图片 PR 中升版。自动合并后不发起游戏构建或签发请求。旧版线上资源保持原样。

## 人工通道及兼容流程

人工发布沿用下述流程。main 存源码及工作流。nan-delivery 是独立历史的发布分支，仅存平台签名的 index.json 和以 SHA-256 命名的公开对象。该分支不参与构建，禁止合并回 main。正式服以只读 HTTPS 获取发布分支的提交号，按该提交取清单和缺少的对象。没有 Git 工作副本、GitHub 写令牌、游戏私钥或平台审批私钥。公开素材和规则会进入 Git 历史，发布前检查是否夹带私密信息。不要把仓库或完整 dist 直接复制到生产。

| 环节 | 执行身份 | 可执行操作 |
|---|---|---|
| 开发 | 项目成员 | PR、测试、交付自己的候选，按公钥绑定请求 check/status |
| 构建 | GitHub Actions 临时执行器 | 只读检出、构建、测试、上传候选，无生产密钥 |
| 游戏签名 | 受信的项目签名环境 | 对已审阅的 release.json 精确字节签名 |
| 平台批准 | 维护者专用环境 | 验证 CI、签名、来源、素材、存档、回退和行为，一次批准一个 ID |
| 更新 | 非特权独立进程 | 验签、下载、暂存、预检、空闲切换、记录结果 |
| 证书 | 独立受信助手 | 验证限时签名票据，只为固定域下的 32 位摘要子域配置 HTTPS |

普通开发者通过 fork 和 PR 贡献，禁止授予仓库级写权限。main 保护应要求 gate、nan-review 和独立批准，禁止强推和删除。平台管理员承担管理员例外的责任。构建中运行的项目代码不可信，只有明确授权的范围可自动评审。当前 local 规则执行模式只发布已审查信任的规则。所有提交均经过 GitHub PR。静态与固定 HTTPS 外站复用公共模板，由维护者[核验 CI 网页产物](game-updates.md)并安排开放。

## CI

### 游戏 PR 自动审核

- 同一 PR 只有一次合并。每款游戏独立计算作者资格、依赖与权限风险，执行独立构建和测试。只要一款需要人工处理，整条 PR 就不能仅凭机器人批准。对于普通作者，静态网页和外站需人工审核，含平台文件的改动需要所有者对最新提交的有效批准。
- 可信构建证明按游戏 ID、PR 提交、运行号和摘要匹配。原有单游戏回执继续有效，多游戏使用逐项标明 ID 的 `trusted-game-v2`。不能将甲的摘要用于乙。合并前 `gate` 汇总所有适用检查，Codex 审查覆盖完整提交。
- 主线构建成功后，签发计划只读取候选元数据。每款签名游戏单独启动受保护任务，复核对应 PR、产物和批准，按顺序更新签名索引。某项签发失败不会取消其余任务。平台包和网页包不进入游戏签发。未升版的游戏不发布。按 ID 核对线上结果，必要时仅重跑失败的签发任务或单独重建该 ID。旧 PR 需同步最新主线并复测。

普通作者逐款确认维护范围。平台负责人在独立的平台 PR 中维护 `.github/game-authors.json`，格式为 `{"my-game":[123456]}`，填授权贡献者的 GitHub 数字账号 ID。仓库所有者默认具备各项目维护权限。其他普通作者走人工评审。首次 fork 运行如果需要批准，由维护者核对后启动 CI。

平台所有者通过独立平台 PR 维护 [全仓库可信名单](../tools/delivery/trust.js)。双方都使用 GitHub 账号数字 ID。名单随平台运行包部署，改动时同步更新服务端。撤销时先移除仓库写权限并取消待发布的签发任务。可用 manual-review 暂停机器人审核和签发，no-publish 只暂停签发。已签发的清单需另行处理。

Platform 的 PR 任务成功后，Game PR review 只运行受保护的 main 代码。它核对本仓库 PR、作者 ID、当前写权限、发起该次检查的账号为作者或仓库所有者、最新提交、完整差异和每款游戏的变更、非草稿、无阻塞评审、gate 和对应游戏任务。对普通作者，首发按模板依赖及安装脚本比对，非标准依赖、敏感配置及平台变更要求所有者审核。

PR 检查记录候选 SHA-256 和语音、实时通道、机器人三项能力标记。审核仅查询 Git 对象和制品元数据，不读取 PR 归档内容。首发视为空契约。`infinityyf`（`23354228`）与 `jiangzuojiben`（`38678895`）均可在首发和升级时通过可信构建新增 `voice`、`realtime`、`bot`，不改变玩家的麦克风授权或运行时限制。普通成员的批准不能替代这份构建证明。审批意见绑定提交、运行号与摘要。独立签发环境复核授权和构建结果，主线包与 PR 包摘要必须一致。服务器验签后再次校验可信作者 ID、机器人身份、构建证明和能力边界。能力范围见 `updates.trustedReview.capabilityGrants`，账号授权以 `tools/delivery/trust.js` 为准。摘要不一致时检查构建可复现性，禁止跳过校验。

普通登记作者的自动范围仍限既有项目的说明、受限样式与指定媒体。普通作者换封面或改规则须成员审核。每次换图都要验证来源、格式、尺寸和裁剪，可信作者负责实际视觉验收。分支落后时更新分支，等待新一轮 Platform 和 Game PR review。上线以 games/status 为准。

审核工作流需要仓库允许 GitHub Actions 审批 PR。写权限仅用于设置审核状态、独立批准、按指定 head SHA 合并和触发所涉及项目的 main 构建。若审核没有合并，检查运行摘要、冲突与保护条件，更新分支后重新检查。普通 push 由 workflow_run 启动签发。机器人合并后使用 workflow_dispatch 按 ID 列表与 `platform` 布尔值触发主线构建。仅改平台时留空 `game`，勾选 `platform` 只生成平台包。有签名游戏时，gate 成功后独立任务 request-publish 只发送运行号。签发任务等待构建最终成功，重新验证所有条件，避免重复触发。如已合并但未触发候选构建，在 Platform 对 main 手动指定该 ID，成功后也会自动请求发布。仅需复核已有包时使用 Publish approved game 的 inspect。合并本身没有签名权限，独立的签发任务按上文规则处理。

[Platform](../.github/workflows/verify.yml) 使用 Git 提交差异计算范围。按 ID 分配并行任务，单个任务失败不会取消其他任务。游戏任务仅检出本游戏、独立检查器和候选收集脚本。签名游戏首发或版本变化要求 compatibility 及本项目封面。只换图也要递增版本。批准脚本将 Git 原图和签名对象逐一校验，拒绝缺图或不一致的候选。测试通过后 main 生成 `candidate-<id>-<commit>-<release.json SHA256>`，保留 30 天。仅含 candidate.json、release.json 和引用的 resources。静态和外站同样提交 PR，成功合入 main 后生成 web-<id>-<commit>-<SHA256>，仅含 web.json。可从 Actions → Platform → Run workflow 选择 main 并输入游戏 ID 重新构建，多项用英文逗号分隔。未增加版本的重建可供复核，不能覆盖发布版本。gate 检查所有适用任务。

平台变更独立构建、运行测试、检查模板和生产包。在站点源码根目录执行 `npm ci`、`npm run build`、`npm test`、`npm run production -- <唯一标签>`，得到 output/production-标签。CI 产物为 `platform-<commit>` 中的 platform.tgz。白名单见 [production.js](../tools/production.js)，仅入口 HTML、运行时脚本、精确匹配的构建资源、SDK、公开文档、迁移、管理工具、精简锁文件和校验清单。服务器执行 `sha256sum -c SHA256SUMS` 和 `npm ci --ignore-scripts --omit=dev`。运行依赖仅 ws 和 zod。平台版本单独审核和维护，游戏更新器没有替换平台的权限。

## 部署平台

可选的[飞书上线助手](../deploy/feishu/README.md)使用独立自建应用。只有所有者在私聊指定的本群成员能发起两种模式，先预检再复核。GitHub 通过所有者限定到本仓库的授权执行。普通通知群成员不会自动获得上线资格。

GitHub 工作流和评审规则从受保护的主线执行。平台合并只构建生产包。**所有者在 GitHub 发起，正式服务器执行**，无需等待定时检查。游戏签名、同步和热更新仍走独立流程。

1. 在 [Platform](https://github.com/infinityyf/NanTrippleOneTable/actions/workflows/verify.yml) 找到 main 成功的构建，确认提交和 `platform-<完整提交号>` 制品。复制网址 `/actions/runs/` 后的数字。若需要重建，选 Run workflow → main，只勾选平台构建，游戏留空。
2. 仓库所有者进入 [部署平台](https://github.com/infinityyf/NanTrippleOneTable/actions/workflows/deploy-platform.yml) → Run workflow，使用 main，输入上一步的构建运行号。先选 `preview` 检查制品和副本启动，正式服务不切换。
3. 核对摘要里的提交和哈希。再次发起时选 `idle` 或 `reconnect` 即批准该次精确部署。前者发现未关闭房间或对局即退出，后者允许短暂重连，保留房间、对局和存档。两者都不会清退玩家。需要全站通知和释放旧局时单独走 `site-schedule`，按钮与已排期的维护互斥。
4. 查看运行摘要。只有 `deployed` 表示服务器已切换并验收，`current` 表示该版本已在运行，`verified` 是预检成功。检查公网首页、静态资源哈希、健康和游戏状态。请求超时时先核对当前版本和日志，避免重复切换。失败后使用新一次 Run workflow，不能重放旧任务。

服务端只认可指定主线工作流、所有者数字身份、首次运行和短时 OIDC 签名。模式、构建号、提交、ZIP 摘要全部绑定。GitHub 运行时不检出代码，不保存生产登录密钥。生产制品来自同仓库 main 的 Platform 工作流，禁止 PR 制品。数据库迁移、文件清单或依赖变化需要单独审核、隔离演练与手工部署。详见[主机安装和回退](../deploy/platform.md)。

**预检通过后还能用原构建号吗？** 只改游戏工程、PR 审核规则、测试、维护说明或部署器代码，原构建号仍可使用。比如只改 `.github/review.mjs` 和 `docs/delivery.md`，即可在下次 Run workflow 中继续填入原编号。制品必须仍有效，审批仍绑定这份制品。主机校验器需单独安装更新。

如果大厅前端、服务端、SDK、迁移、生产包内的文档或工具、依赖或打包流程有变化，请重新选择包含这些修改的成功构建并预检。比如改 `web/app.jsx` 或随包发布的 `docs/integration.md` 后，主机会拒绝旧构建并记录 `stale platform`。发起部署后若部署工作流本身变化，应在最新主线重新发起。

## 人工签名和批准一款游戏

1. 核对[项目签名交付](game-updates.md#开发者主动同步)。在隔离库验收联机、最少及最多人数、真实动作、存档、升级和回退。初次登记先核对授权并使用 admin.js bind 绑定独立公钥。接收包和验证用的公钥必须由不同的可信渠道核对。不要执行候选内脚本。
2. 从服务器 `node tools/admin.js plan my-game` 或线上状态获取当前版本及 revision，确认未处于维护或暂停。首次上架用 - 和 0。传入已审核的 SHA-256 及成功的 main Actions 运行 ID，精确检查提交、版本、项目未变化、产物名、签名与资源。审批会立即向公开发布分支推送，不要用于预览。
3. 在可信平台工作副本中设置 NAN_ORIGIN 为大厅的 HTTPS 来源。NAN_APPROVAL_DIR 默认 .signing/delivery，可改用受控目录。只在批准后执行以下命令。命令中的 1.0.0 和 3 是旧版本和发布修订示例。

```sh
export NAN_ORIGIN=https://play.example.com
npm run delivery -- approve my-game "$CANDIDATE" 1.0.0 3 "$SHA256" "$PUBLISHER_PUBLIC_PEM" "$RUN_ID"
```

平台审批密钥与每款游戏的签名密钥独立。签名清单绑定大厅、递增代次、项目、旧版本、修订、新版本、包摘要、提交、签名、bundleId 和 7 天有效期。审批不会修改源码分支。并发推送冲突时重新读取目标状态并复核，禁止强推。已绑定项目可按更新手册主动请求检查，维护者可启动 poll 服务。批准后撤销或人工回退后固定现状，使用 `npm run delivery -- observe my-game 1.0.0 "$CURRENT_RELEASE_DIGEST"` 发布更高代的只读基线。摘要取当前 releases.digest，不是 release.json 的文件哈希。撤销不能中断已开始执行的任务，紧急时先暂停两个计时器并确认任务停止，再检查 plan。

## 游戏版本域名

HTTPS 游戏站使用 nip.io 或 sslip.io 时，入口主机名为 `b-<bundleId>.<游戏站>`，避免 32 位十六进制标签被解析为 IPv6。签名、安装摘要和证书票据仍使用原 bundleId。其他站点继续使用原格式。宿主通过 /config.json 的 bundlePrefix 选择入口，旧地址继续接受。

升级前为所有在用和需回退的版本准备带前缀的证书与虚拟主机，检查 A、AAAA、证书域名和上游 Host。保留原证书和旧入口。核对版本清单未变化，独立安装审核后的 deploy/certificate.mjs，与平台在同一更新锁保护下切换。检查每版新域名的 /.well-known/nan-bundle 返回原始摘要，再检查入口及脚本。回退平台时一并恢复旧证书助手，保留两套主机配置。

## 首次配置及平台更新

- 首次由维护者在独立签名环境 `npm run delivery -- keygen`。私钥最小权限、离线加密备份、永不上传。只将 public.pem 安装为 /etc/nan-table/delivery.pem。轮换须单独审核公钥、清单代次和恢复路径。已有发布分支不可重新初始化。
- 首次用只读查询 `SELECT game AS id,version,digest FROM releases WHERE active=1 ORDER BY game` 导出 JSON 数组到受控目录，确认后 `npm run delivery -- init "$BASELINE"`。清单 observe 只做对账，不发布、下架或改变任何游戏。
- 核验 Actions 运行状态及平台 ZIP 摘要，在服务器新 releases/<commit> 解压受信运行包，校验并安装精简依赖。使用服务账号备份 SQLite 和 .assets，先在隔离副本迁移并核对完整性。平台服务使用绝对 NAN_DB，current 指向发布目录，配置 NAN_DELIVERY=1 后启动。平台升级前暂停两个计时器并等 updater 退出。切换失败恢复旧 current 和服务配置，保留数据库及备份，切忌覆盖恢复后的新用户写入。
- 配套 [deploy](../deploy) 只由维护者安装。模板针对 /opt/nan-table/current、/opt/nan-table/runtime/bin/node、/etc/nan-table/site.env、nantable 服务账号和 /var/lib/nan-table/live。将 .service、.timer、.path 安装到 /etc/systemd/system。将 certificate.mjs 安装到 /etc/nan-table，脚本、单元和审批公钥均为 root 所有，更新器不可写。创建 root 持有的 /var/lib/nan-table-delivery 和仅 nantable 可写的 requests 子目录。使用通配 TLS 时去掉 NAN_CERT_QUEUE，无需证书助手。单版本证书方式要求已完成 Certbot 账号初始化、DNS、HTTP 80、游戏端口 4311 和 ACME webroot /var/www/nan-table-challenge。仅在 HTTPS 预检失败且票据有效时尝试配置。申请限频、nginx -t、平滑 reload、失败恢复原配置，保留旧版本域名。证书失败时不切换。
- 依次执行下列命令。首次手动 poll 核对现有版本。更新服务使用独立 systemd 进程，flock 串行化本机任务。定时全量检查仅在香港时间每天 06:00 运行。Persistent=false，错过时不在重启后补跑。queue 每分钟只看本地请求和待处理任务，空队列不访问 GitHub。手工提前扫描不会改变每日计划。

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
- 如需暂停自动化，停用 nan-table-wake.path 和两个 timer 并等待正在运行的 service 结束，停用 nan-table-cert.path，关闭 NAN_DELIVERY 后在平台维护窗口重新加载。日常单游戏维护按[维护手册](game-updates.md)执行，无需重启大厅。
