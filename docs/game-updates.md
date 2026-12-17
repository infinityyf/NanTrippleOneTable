# 单款游戏上线、维护和回退 · v1

适用于平台迁移 005 及以上。每条发布命令只处理一个 gameId。所有游戏共用同一套流程。正常游戏更新不需要构建或重启大厅、修改平台路由、重载所有规则、停数据库或升级其他项目。公共协议、数据库结构和平台代码升级单独评审。

## 主分支自动发布

当 discovery.updates.automatic 为 true，标准规则游戏通过相应审核后，Publish approved game 自动核对 CI 产物、分游戏签名、批准并即时唤醒服务器。`infinityyf` 和 `jiangzuojiben` 从本仓库分支提交时，审核器核验数字账号 ID、当前写权限、触发人及最新提交。两人可在全仓库走机器人独立批准和自动合并，范围包括平台、审批、CI、依赖、权限和签发机制。游戏新增语音、实时通道或 AI 席位可凭逐款构建证明自动签发。其他作者的敏感变更仍需所有者审核。平台部署始终单独审批。同一 PR 可含多款游戏，全部通过后整体合并，按 ID 独立签发。普通作者的标准新游戏由另一位有写权限的成员批准最新提交。未获单独授权的账号新增上述能力也须所有者审核。规则游戏修改运行内容须递增版本，通过 `gate` 和 `nan-review`。开发者无需 SSH、个人令牌或签名私钥。游戏授权不包含修改平台、他人游戏或发布分支的权限。静态网页和外站的开放另行审核。

首次上架自动校验并登记新游戏。已批准的 scheduled 更新在签发通知、开发者主动检查或香港时间每日 06:00 定时检查时按同一流程切换。旧局和重连沿用开局版本，原房间下一局和新房间使用最新开放版本。不会清场或要求刷新。并存版本须能互读存档。若人数上限或机器人支持有变化，房主可能需要重新选桌或调整座位。高负载时暂缓重试。旧 when-idle 通道仍须等待空闲。全站维护只允许所有者另行批准。notify 是隔离签发器的专用唤醒动作，普通开发者不调用。上线以 /api/v1/games/status 实际版本为准。

## 开发者主动同步

下方为保留的人工签名通道，自动发布无需执行。

迁移 006 增加签名游戏的自动交付。先从目标大厅 `/.well-known/nan-platform.json` 读取 `updates.enabled`、`sync`、`signature`、`intervalHours` 和 `policy`。未启用时使用下方手工流程。所有游戏通过 GitHub PR 提交，静态和外站由维护者审核 CI 网页候选。游戏 PR 合入 main 产生未签名候选，源码合并不授权上线。审批前必须验证真实对局、素材、脚本和存档。签名包及所有公开资源会进入同一公开仓库的 nan-delivery 分支，不可包含秘密。

从成功的 Platform 运行下载本游戏的 candidate 压缩包。核对名称中的 ID、提交 SHA 和 release.json 的 SHA-256。解压到本项目独立交付目录，检查 candidate.json 和内容。只在自己的可信签名环境使用 Skill 自带脚本，替换下方示例值。不要在运行未知构建脚本的机器上使用私钥。

```sh
node "$KIT/scripts/sync.mjs" sign my-game "$PROJECT_KEY" "$CANDIDATE"
# 审核完成、平台签发批准后，可提前请求单游戏检查
node "$KIT/scripts/sync.mjs" check my-game "$PROJECT_KEY" https://play.example.com
node "$KIT/scripts/sync.mjs" status my-game "$PROJECT_KEY" https://play.example.com
```

请求 `POST /api/v1/games/sync`，Content-Type 为 application/json，Origin 与大厅规范来源一致。正文严格为 `{gameId,action,issuedAt,signature}`。action 取 check 或 status。对 `JSON.stringify(["nan-sync-v1",origin,gameId,action,issuedAt])` 的 UTF-8 字节做 Ed25519 签名，使用标准 Base64。issuedAt 是毫秒时间戳，允许时钟差 120 秒。check 必须晚于上次时间戳且每个项目每分钟限一次。签名错误 403，重放 409，限速 429，未配置 503。无需账号 Cookie。不能指定 URL、版本、生产命令或跳过审批。

响应包含 gameId、pending、state、target、updated、detail。pending 仅表示请求尚未消费，status 不触发下载。队列约每分钟消费，定时全量检查仅在每日香港时间 06:00 执行。current 为基线一致，staging 为暂存中，certificate 为等待版本证书，waiting 为等待空闲或等待不兼容的旧局结束（SAVE_OVERLAP），checking 为切换后检查，online 为成功，retry 为待重试，rolled-back 为已回退，manual 请联系维护者。正式可玩版本始终查 games/status。授权有效期 7 天，到期未切换需重新批准。

自动流程仅在绑定房间和未结束对局都为零时切换。以下倒计时和释放说明适用于维护者明确授权的手工维护。自动流程不会替你清退玩家。

## 玩家会遇到什么

| 阶段 | 大厅与准入 | 旧局及好友房 |
|---|---|---|
| 暂存、预检 | 新游戏隐藏。已上线的游戏仍显示当前版本 | 继续运行 |
| draining | 显示维护截止时间。暂停新选桌、入房申请、邀请、入座、准备、开局和进入旁观 | 本局参赛者可在截止前继续操作、刷新或重连。房内可聊天、退出，未开局可改选其他游戏 |
| maintenance | 维护中，禁止进入。没有自动开放时间 | 按游戏分批解除绑定，在玩局按中止记录，无结算分。宿主退回原好友房 |
| online | 显示正式版本，可以选桌 | 由房主重新选择，再入座、准备和开局 |
| offline | 大厅隐藏 | 同样先完成释放。历史版本和个人存档保留 |

维护释放保留房号、房主、成员、聊天、账号、好友和个人存档。清空游戏、座位与准备，撤销该房待审批请求、邀请及中止局的操作权。断线设备不会凭旧链接进入新局。已提交的回执按原房权限查询。不会用新版规则解释旧局，也不会把中止局自动恢复。普通离线过期策略仍适用。

## 交付物与权限

- 开发者只在 [单游戏目录](https://github.com/infinityyf/NanTrippleOneTable/blob/main/docs/projects.md) `projects/<gameId>/` 或它的独立副本内构建和测试。签名由该项目获授权的环境完成。使用固定项目 ID、新版本号和自己的 Ed25519 密钥。交付 `release.json`、`release.sig`、引用的同级 `resources/`、摘要、兼容声明、测试记录与回退说明。禁止把私钥、数据库、兄弟工程或 node_modules 打入发布包。
- 已签名的 v1 旧包仍可用。新规则工程在包顶层声明 `"compatibility":{"saveSchema":2,"reads":[1,2],"notes":"兼容读取第一版进度"}`。saveSchema 是本版写出的正整数格式号，reads 为 1 至 32 个正整数，须包含自己。notes 可省略，最多 500 字符。版本号和存档格式号独立。详情见 [Schema](release.schema.json)。
- 所有新签名版本随资源清单交付本项目的 `resources/boot/cover.webp`。仅换图也递增版本按作者权限走对应审核。旧版保持兼容。详见[大厅封面规范](resources.md#大厅封面)。媒体按内容地址缓存，暂存后媒体对象也可能按哈希读取，严禁放入秘密或私牌数据。
- 复用公开模板的静态和外站项目统一从网站仓库 main 上成功的 Platform 运行下载 web-<id>-<commit>-<sha256>。维护者独立核对授权、合入的 PR、提交 SHA、文件内容及产物名中的摘要，再执行 `node tools/admin.js stage-web <id> <commit> <sha256> ./web.json --reviewed`。这一步只暂存，不能直接开放。外站必须使用独立不可变的版本 URL，先人工检查来源、嵌入和回退可达性，在 verify、maintain、promote 或 rollback 时附 `--reviewed`。外站应用自己的发布和可用性由作者负责。
- 维护者独立核对项目授权、签名身份、代码、素材、私密信息、性能与回退方案，先在隔离实例演练。禁止把运维命令开放为游戏 SDK 或公开写接口。申请获批与上线是两步。

## 发布命令

在目标平台根目录用服务账号执行。确认 `NAN_DB` 指向目标库，`NAN_GAME_ORIGIN`、`NAN_ORIGIN`、`NAN_RUNNER` 与服务一致。有受控环境文件时可用 `node --env-file=/path/to/site.env tools/admin.js plan my-game`。不要将密钥写入命令、日志或仓库。生产操作单独授权，以下版本和修订号仅示例。

### 1. 暂存和检查

```sh
# 仅首次授权绑定
node tools/admin.js bind my-game /approved/my-game/public.pem
node tools/admin.js stage my-game /approved/my-game/release.json /approved/my-game/release.sig
node tools/admin.js plan my-game
```

`install` 为 stage 的兼容别名。相同内容可重试，同 ID 同版本不同内容拒绝。`plan` 或 `status` 输出 current、mode、revision、target、job、deadline、notice、cleaned、rooms、matches、members、saves、各版本 bundleId/verified/exposed/paused/compatibility 和最近 12 条审计事件。current 在维护时仍指旧版，准入必须看 mode。

**先准备域名。** 托管版本使用 `https://<bundleId>.<游戏站域名>`。已有通配 DNS、证书和反代时可直接检查。按域名签发证书的部署先为新域名完成 DNS、证书与续期、精确 Host 反代，保留旧域名。反代须透传 Host，转发游戏站的 `/.well-known/nan-bundle`，勿被 ACME 路由吞掉。检查代理配置后做平滑 reload，无需停止平台。不要关闭证书校验。媒体由游戏站根域提供。

```sh
node tools/admin.js verify my-game 1.1.0
node tools/admin.js plan my-game
```

预检核对发布指纹、入口、资源、合约人数，用独立进程在最少和最多席位执行 setup 和 project 并比较视图。HTTPS 实例自动记录游戏站来源，命令漏传时沿用该值，来源冲突则拒绝。正式版本站探针须直接返回匹配的 `{"bundleId":"…"}`。候选 HTML、规则契约在正式开放前不可访问。预检不能替代独立联机试玩和内容审核。

### 2. 新游戏首次开放

首次暂存后 mode=offline、revision=0。确认审批和预检完成，按 plan 返回值操作。

```sh
node tools/admin.js promote my-game 1.1.0 0 --request=my-game-110-open
```

### 3. 已有游戏升级

先完成第 1 步。以下假设线上 1.1.0，候选 1.2.0，plan 返回 revision=1。

```sh
node tools/admin.js maintain my-game 1.2.0 1 120 "本局还可继续两分钟，请及时保存" --request=my-game-120-maint
node tools/admin.js plan my-game
# 等待 mode=maintenance 且 rooms=0、matches=0，再读取最新 revision
node tools/admin.js promote my-game 1.2.0 3 --request=my-game-120-open
node tools/admin.js plan my-game
```

maintain 参数依次为 ID、目标版本或 `-`、预期修订号、0 至 86400 秒、可选的最多 120 字符公告。0 表示立即维护。平台每约 750 毫秒检查任务，每款每批最多 32 个房间，重启继续。准入按服务端截止时间即时判定。维护开始、定时到期和开放各会推进修订号，立即维护没有额外的定时到期步骤。不要推算 revision。

维护开始前和切换时会重新预检。存档非空且目标不同，若目标不能声明读取所有曾开放格式或存在旧版无声明，返回 SAVE_REVIEW。先实测双向读写或完成单独获批的可逆迁移和备份，再对相应命令附 `--reviewed`。该选项只记录人工确认，不转换数据，不跳过签名、摘要或托管站探针。

### 4. 失败、回退和下架

- 暂存、预检失败时旧版继续营业。维护后检查失败会停留维护，查明问题后重试。已指定目标的 promote 不得临时换包。要恢复服务，可在清理完成后 rollback 至仍可用的原版。
- 新版开放后如需回退，先为该游戏再次 maintain，目标填曾开放的旧版，确认清理后执行 `node tools/admin.js rollback my-game 1.1.0 <revision> --request=my-game-rollback-01`。回退不逆转已完成的对局、存档或账号变化。旧版必须能读取新存档。
- 只维护或下架时可以 `maintain my-game - <revision> 0`。清理后执行 `offline my-game - <新revision>`，或明确 promote 一个健康版本恢复。`pause / resume <游戏ID> <版本>` 仅暂停或恢复规则计算，不能替代维护。
- 所有转换在单个短事务内校验 revision。给每次转换不同的 `--request=` 标识，限 1 至 100 位字母、数字、点、横线和下划线。结果未知时按原参数和原标识重试。ID_REUSED 表示参数不一致。STALE_DEPLOYMENT 要重新读取 plan。ROOMS_PENDING 需等待释放。NEED_MAINTENANCE 表示尚未处于可切换状态。
- 成功后核对 plan、公开状态、版本 HTML、进入和重连，并检查另一款游戏未中断。保留历史域名、签名产物和媒体。不要为单游戏回退恢复整站数据库。

## 宿主协议

通过 `/.well-known/nan-platform.json` 的 updates 获取手册、状态路径及事件名。`GET /api/v1/games/status` 无需登录，只列已开放且未下架的游戏。每项含 id、game（完整版本清单）、cover（SHA-256 或 null）、mode、revision、deadline（Unix 毫秒或 null）、notice。封面地址为 `/game-covers/{id}/{cover}.webp`。旧接口 state.games 仅列当前可选游戏。

登录宿主在 `/api/v1/live` 接收 `{"type":"catalog","gameId":"my-game","revision":3}` 后重读快照。游戏页连接可传 `?match=<matchId>`，平台按所属游戏过滤通知。通知可能合并或错过，断线重连和定期同步仍要重新拉取。游戏 iframe 使用原 SDK v1，生命周期由宿主接管。

| 代码 | 宿主处理 |
|---|---|
| 409 GAME_DRAINING / RELEASE_CHANGED | 刷新目录和房间，禁止重放旧选桌或在途动作 |
| 503 GAME_MAINTENANCE | 阻止进入，等待恢复 |
| 410 MATCH_RELEASED / GAME_OFFLINE | 关闭旧页面，清除旧控制句柄，返回好友房 |
| 404 INVITE_INVALID | 提示重新邀请 |

## 平台迁移与验收

迁移 005 按现存激活标志初始化，保留所有已发布版本、账号、房间和旧局。既有游戏无需重新签名、改源代码或安装新 SDK。用 SQLite 在线备份及同名 .assets 的隔离副本运行 `node tools/check-releases.js /isolated/table.sqlite --test-copy`，该命令会迁移并写入副本、执行已公开且未暂停的规则，跳过公网及外站人工验收。严禁传入生产库。

平台验收执行 `npm run build`、`npm run contracts`、`npm test` 和 `npm run test:resources`。规则进程和浏览器各自验收，详见[验收记录](verification.md)。当前按单实例 SQLite 和本机发布 CLI 设计。共享机器仍需监测负载、磁盘与备份，平台公共变更仍有自己的维护窗口。
