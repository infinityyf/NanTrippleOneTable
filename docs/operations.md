# 平台运行、发布与数据维护

正式发布、生产包、计时器与故障恢复见 [CI 与交付](delivery.md)。平台和游戏分开升级。

## 进程边界

先读 [工程边界与发布权限](boundaries.md)。单台机器有一个平台主进程和按需创建的规则进程，包含两个只监听 127.0.0.1 的 HTTP 监听器。平台宿主处理登录、房间、HTTP 与 WebSocket，游戏站提供版本页面、公开媒体、版本探针和 SDK。SQLite 是唯一权威数据库。连接与速率限制在内存中，已提交动作与局面落盘。当前请勿使用多实例负载均衡来分摊连接。

| 环境变量 | 默认值 | 作用 |
|---|---|---|
| NAN_VOICE_KBPS / NAN_VOICE_TALKERS / NAN_VOICE_ROOMS | 0 / 3 / 4 | [语音](voice.md)出站预算、每房发言上限与房数。开启前核对公网余量 |
| NAN_DELIVERY | 0 | 仅在已配置签名清单和更新任务的实例设为 1，开放发布者签名同步 |
| PORT | 4310 | 宿主回环端口 |
| GAME_PORT | 4311 | 游戏回环端口 |
| NAN_ORIGIN | http://127.0.0.1:4310 | 浏览器所见大厅来源，包含协议与非默认端口，不带末尾斜线 |
| NAN_GAME_ORIGIN | http://localhost:4311 | 游戏站来源，使用不同主机名 |
| NAN_RUNNER | local | 仅审核信任的代码可用本机模式。docker 部署要求见工程边界 |
| NAN_DB | data/platform.sqlite | SQLite 路径。相对路径按进程工作目录解析，建议固定绝对路径 |
| NAN_LOG_DIR | `<NAN_DB>.logs` | 结构化滚动 JSONL 日志目录；`:memory:` 时使用内存缓冲不落盘 |
| NAN_LOG_KEY | 空 | 独立只读运维日志 Ed25519 公钥路径（如 `/etc/nan-table/log-reader.pem`），未设置时禁用运维远程拉取 |
| NAN_LOG_GAME_PULL | 0 | 设为 1 开启游戏开发者按本游戏只读密钥（`log_keys` / `publisher_keys`）拉取本游戏诊断日志 |
| NAN_LOG_LEVEL / NAN_LOG_STDOUT | info / 1 | 服务端日志最小级别与是否同时输出 JSON 行到 stdout（供 journald 采集） |
| NAN_LOG_MAX_BYTES / NAN_LOG_MAX_FILES / NAN_LOG_MAX_DAYS | 10 MiB / 20 / 14 | 单源滚动切分大小、最大保留分片数与保留天数 |
| NAN_LOG_SLOW_HTTP_MS / NAN_LOG_SLOW_RULE_MS / NAN_LOG_SLOW_FRAME_MS | 500 / 400 / 40 | 慢 HTTP、慢常规规则与慢实时帧告警阈值（毫秒） |
| NAN_LOG_CLIENT_LEVEL | warn | 站点默认客户端上报级别（`warn` 或全局临时 `info`） |

开发时 `npm ci` 安装锁文件版本，`npm start` 构建并运行，`node server/start.js` 可直接使用已构建的 dist。若提示地址被占用，先检查是否已有实例。`/health` 可验证服务。使用前台运行时 Ctrl+C 关闭。Windows 双击 Start.bat 也可前台运行。

### 对外部署准备

1. 给平台及游戏站分别分配受控的 HTTPS 站点，建议使用不同注册域。例如 `play.example.com` 和 `games.example.net`。使用游戏静态包功能还需要 `*.games.example.net` 的 DNS 与 TLS，按内容摘要生成独立子域名。默认本地配置使用 `<摘要>.localhost:4311`。
2. 两个反向代理转发到不同回环端口，保留准确的对外 Host。大厅代理额外支持 `/api/v1/live` 和 `/api/v1/voice` 的 WebSocket Upgrade，空闲超时超过心跳周期。遵守原始 Origin，禁止把任意来源改写成受信来源。主站 Cookie 仅限主站。代理不要记录口令、会话或邀请令牌。
3. 设置 NAN_ORIGIN、NAN_GAME_ORIGIN 与数据库地址，重启后检查主站、静态子域和游戏 frame-ancestors。仅开放受信的游戏来源。独立站页面会收到该玩家游戏视图，人工审核应确认域名归属、版本路径和外传风险。当前在游戏页允许 HTTPS 框架，实际跳转目标取自获准清单，客户端桥接仅向精确来源发送。
4. 配置持久卷、最小文件权限、磁盘配额、代理层限流、监控和备份。在多台真实设备和不同网络上验证，再决定开放范围。当前没有高并发压测、自动化内容审查、账号找回、独立身份提供者或跨节点故障切换的验收。

## 数据库模型

[001.sql](../migrations/001.sql) 至 [014.sql](../migrations/014.sql) 为可执行基线。打开数据库时按文件名顺序，在 BEGIN IMMEDIATE 内应用 migrations 表未登记的编号。迁移只追加新编号。每个连接启用外键、WAL、FULL 同步与 5 秒忙等待。写事务内不能 await。

| 表 | 权威职责 | 关键约束 |
|---|---|---|
| delivery_requests、delivery_jobs、delivery_channel | 签名检查请求、单游戏任务与全局清单代次 | 按游戏隔离、拒绝旧清单 |
| migrations | 记录已安装变更 | name 唯一 |
| users、sessions | 账号、昵称、头像、口令派生值与会话摘要 | UUID 主键，登录名不区分大小写，令牌摘要唯一并设到期时间 |
| friends | 双向关系和申请 | 对称唯一索引，不能添加自身 |
| rooms、members | 好友房、房号、房主、选桌、房间活动和成员状态 | uid 同时只有一个当前房间，房内非空座次唯一。暂离留座来自未结束对局的 participants，按 uid 去重计入容量。closed 标记关闭，last_activity 独立计时，presence_due 排定下次成员检查 |
| room_expirations | 到期提示 | 每个账号至多保留一条本人上次过期的房间 ID，重新入房即清除 |
| invites、requests、chat | 邀请与审批、最近聊天 | 链接只存摘要，兑换扣减与加入在同一事务。房间关闭清理相关记录 |
| releases、game_owners | 已核准版本、入口、规则指纹、创作者 | game 与 version 组成主键，每款游戏至多一个当前版本 |
| game_ops、release_site | 单游戏维护任务、修订号、截止时间与实例 HTTPS 游戏来源 | 一个游戏一份维护状态，发布 CLI 复用实例来源 |
| release_checks、deployment_events | 校验记录、公开时间、存档声明、封面、操作审计 | 发布转换按游戏与请求号幂等，matches.termination 记录维护中止原因 |
| applications、bundles | 历史申请存档和按版本保存的页面 | 历史申请只保留数据，不再用于提交或审批。首次开放后才可访问游戏入口 |
| resource_packs、resource_objects | 每版资源清单和按游戏分区的媒体索引 | 对象存放在与数据库相邻的 .assets 目录，按内容哈希复用 |
| engines、templates、publisher_keys | 每版的规则副本、公共模板、工程公钥 | 规则按游戏与版本定位，公钥一对一绑定 |
| matches | 每场游戏的完整受限状态、已提交的观众与逐席投影、窗口、开始结束时间、结束原因 | 单房只允许一个未结束对局。严格引用 game 与 version |
| participants | 开局名单、固定席位、控制代次、结算分 | 每局每人和每席唯一。仅控制者可行动 |
| receipts | 动作指纹及原回执 | match、uid、command 组合唯一，随局面一起提交 |
| saves、save_counters | 个人槽与游戏内递增修订号 | uid、game、slot 组成主键，删除后重建也不会复用之前的修订号 |
| log_keys、log_overrides | 单游戏只读日志公钥与临时客户端 `info` 上报开关 | 只读日志密钥不可用于发包；临时 `info` 开关到期自动失效 |

所有时间字段使用 Unix 毫秒。rooms.updated 也充当单调版本。matches.state 包含恢复所需的完整局面，可能有未揭示牌面，不可作为观战或客户端快照。数据库与备份都含隐私材料，保存在非网页目录。账号口令使用独立随机盐与 scrypt。登录令牌和邀请链接使用随机值，查找用摘要。当前数据库文件本身未加密，生产环境使用加密卷并制定保留期。

## 运维命令

维护命令在项目根目录由本机运营者运行，没有公开的管理员 HTTP 接口。数据库连接配置须与目标实例一致。不要为检查陌生上传物执行其中的 JavaScript。

```powershell
npm run platform -- list
npm run platform -- stage-web <游戏ID> <提交SHA> <制品SHA256> ./web.json --reviewed
npm run platform -- plan <游戏ID>
npm run platform -- verify <游戏ID> <版本>
npm run platform -- backup ./data/backup-001.sqlite
npm run platform -- log-bind <游戏ID> ./log-public.pem
npm run platform -- log-level <游戏ID> info 60
```

### 结构化日志与远程诊断（迁移 014）

平台主进程与自动更新进程均输出结构化 JSON 到 `stdout`（供 `systemd/journald` 采集），并按源分片写入 `<NAN_DB>.logs/`（`site-*.jsonl` 与 `delivery-*.jsonl`），不占用主 SQLite 写锁，也不计入业务库备份。所有日志均经过控制字符清洗与敏感键名脱敏，严禁写入口令、会话、邀请令牌、完整 `matches.state` 或私密投影。

- **运维远程拉取**：在离线环境执行 `npm run logs -- keygen ./.signing/log-ops`，仅将 `public.pem` 安装为 `/etc/nan-table/log-reader.pem`（root 所有，只读）并配置 `NAN_LOG_KEY`。本地用 `npm run logs -- pull --origin https://play.example.com --key ./private.pem` 或 `tail` 签名拉取全站脱敏日志。
- **单游戏只读授权**：配置 `NAN_LOG_GAME_PULL=1` 后，可为某款游戏执行 `node tools/admin.js log-bind <gameId> <public.pem>` 绑定只读日志公钥（兼容已绑定的 `publisher_keys`）。该密钥仅能以 `--role game --game <gameId>` 拉取本游戏的 `rule` / `bot` / `delivery` / `client` 诊断日志，且自动剥离 `userId`、`roomId`、`reqId`。用 `log-revoke <gameId>` 立即撤销。
- **按需临时开启客户端 `info` 上报**：默认客户端只上报 `warn`/`error`。排查特定问题时可用 `node tools/admin.js log-level <gameId> info 30` 为该游戏开启 30 分钟临时 `info` 上报（上限 1440 分钟，到期自动失效，也可用 `log-level <gameId> clear` 提前关闭）。

- list 显示版本与激活标志。静态与外站候选只从合入 main 的单游戏 GitHub PR 获取，按[交付规范](delivery.md)核对作者、目录、版本、来源和摘要。
- stage-web、stage 或其别名 install 都只暂存。按[单款游戏维护手册](game-updates.md)执行预检、维护、释放、开放、下架或回退。使用与平台一致的服务账号和环境。
- 托管版本指纹覆盖清单、静态文件、规则、契约与存档声明。清单中的 bundleId 还绑定资源索引。独立外站仍需自行保证 URL 内容不可变。规则包的验签安装、暂停和恢复按 [工程边界](boundaries.md) 操作。

### 房间回收与 009 迁移

- 见[活动定义与断线规则](protocol.md#房间空闲期限)。以服务端 Unix 毫秒判断 `last_activity <= now - 3600000`。提交动作和机器人、实时帧重新进入事务时均复核。到期后即拒绝旧操作，创建或加入新房可在同一事务释放旧占用。仅关闭房间的生命周期，不改变游戏发布状态。
- 启动时立即检查，之后复用 15 秒全站巡检。按开放房间的 `idle_rooms` 索引从最早到期开始，每个写事务最多释放 32 间。满批通过 setImmediate 让出事件循环再取下一批。普通负载下最迟约 60 分 15 秒加一次事务耗时。积压另加排在前面的批次处理时间。停机、系统时钟跳变、锁争用或事件循环阻塞时没有硬实时上限。保持主机校时，排查日志中的 `room sweep` 错误，下轮会重试。
- 只在加入、首次连接、最后断开和启动恢复等事件写成员状态。members.seen 为 0 表示有连接，重启将遗留的 0 更新为当时的断线时间。成员检查由 `presence_checks` 索引驱动。没有按房间创建定时器。会话、失效邀请、用尽邀请和申请分别按索引每批最多清 128 条。
- 选到的到期房间在同一 BEGIN IMMEDIATE 事务中中止活动局，写入 `aborted / ROOM_EXPIRED`，触发清理机器人任务、实时钟和房内机器人。清除控制权、成员、邀请、申请和聊天，六位号可再分配。历史仍按原 UUID 关联。提交后取消实时队列、释放对应规则流并通知在线成员。已派发的一次性规则进程受原有超时限制，迟到结果不得提交。账号、好友、有效登录、历史、积分、回执、个人存档及版本均保留。

**上线顺序**　仅在平台维护获批后执行。先在隔离备份验证迁移、健康、恢复与外键。停旧宿主和共用该库的更新进程，用旧版工具保留一致的 SQLite 备份、WAL、配套 .assets 和旧版平台包。核对新包 SHA256SUMS，确认包含 server/rooms.js 和 migrations/009.sql，按[平台交付流程](delivery.md)安装并启动单实例。任一新版工具首次打开数据库均会执行迁移。旧库缺少动作时间，所有尚未关闭的房间从迁移时刻统一获得一次 60 分钟宽限，已关闭房间归还六位号。后续重启照计停机时间。复查 /health、目录、旧局恢复和下列只读指标后再恢复更新进程。无需重装游戏。

```sql
SELECT name,applied FROM migrations WHERE name='009.sql';
SELECT count(*) AS overdue, min(last_activity) AS oldest_activity
FROM rooms WHERE closed IS NULL AND last_activity<=CAST(unixepoch('subsec')*1000 AS INTEGER)-3600000;
SELECT count(*) AS leaked_members FROM members m JOIN rooms r ON r.id=m.room WHERE r.closed IS NOT NULL;
SELECT count(*) AS leaked_clocks FROM match_clocks c JOIN matches m ON m.id=c.match WHERE m.ended IS NOT NULL;
PRAGMA foreign_key_check;
PRAGMA integrity_check;
```

**恢复**　若需回退整个平台，先停止写入并保存故障现场，在新路径用升级前的库、媒体和旧包按[备份和恢复](#备份和恢复)验证。恢复旧快照会丢失快照之后的变更，上线后已有新数据时先核对差异和恢复授权，优先前向修复。勿直接删除迁移记录、改写关闭标记或用旧进程继续写新库。普通到期由玩家重新建房，不能从历史回执恢复被中止的牌局。

### 004 到 005

在包含 .assets 的隔离备份上执行 `node tools/check-releases.js <副本路径> --test-copy`。此操作会写入副本。通过后在平台维护窗口停旧进程、完整备份，切换新平台并启动。核对健康、目录、全部版本站探针和公开契约。无需重装已发布的游戏或执行 samples。

### 更早版本迁移

先在线备份，并运行 `node tools/check-upgrade.js <旧库> <新建测试副本路径>`。该命令只在新副本迁移，核验已安装规则、在局状态、窗口、投影与外键。对原库切换时先停旧进程，保留旧数据库及 WAL，设置新实例的 NAN_DB 并执行 `npm run samples`。仅匹配旧指纹的已审核版本可自动迁移，遇到未知规则需单独评审。检查所有版本及运行日志后再启动新版。禁止新旧平台同时写同一数据库。恢复旧版需使用切换前的备份。

### 资源对象备份

迁移 004 追加公开资源清单和按游戏隔离的内容索引。使用资源包后，SQLite 备份要同时配套备份 `<数据库路径>.assets/`。在数据库快照完成后备份对象，并保留全部旧版本。恢复时按新目标库的绝对路径重命名相邻目录，确保只读服务能读取，操作员能安装。不要将数据库放在静态代理根下。分发、代理缓存、验收与回退见[资源手册](resources.md)。

### 备份和恢复

backup 使用 SQLite 在线备份接口，拒绝覆盖已有文件。不要只复制运行中的主文件。备份同时保留对应代码、规则版本、前端静态资源与域名配置。恢复前停止相关服务，保留原库及 WAL 文件。将备份复制到全新目录的新文件名，设置 NAN_DB 指向新文件，执行下方只读检查。确认完整性结果为 ok、外键结果为空后再启动并复查目录、账号、活动局面和未完成的决定。恢复旧备份时注意已撤销的会话可能被恢复，需要按实际风险安排强制重新登录。

```powershell
$env:NAN_DB = 'D:\NewData\restored.sqlite'
node --input-type=module -e "import {DatabaseSync} from 'node:sqlite';const db=new DatabaseSync(process.env.NAN_DB,{readOnly:true});console.log(db.prepare('PRAGMA integrity_check').all(),db.prepare('PRAGMA foreign_key_check').all());db.close()"
```

### 已知运维边界

房间、对局、个人进度、申请与回执由单机数据库统一管理。过期邀请、会话、审批会定时回收，但已结算状态、历史回执、已发布版本和关闭房间的索引未配置自动删除。大规模使用前需要归档与清理制度。规则超时会被终止，共享机器资源仍受总容量约束。

010 新增 room_voice 保存当前局规则矩阵，不保存音频。旧程序不能执行此协议。回退前先切回未声明语音的游戏版本，并确保无此类活动局。

站点语音另有香港时间日、月上限 NAN_VOICE_DAY_MIB（默认 100）和 NAN_VOICE_MONTH_MIB（默认 1024）。上下行每份另计 160 字节，每连接预计 8 KiB，心跳每五秒每连接计 1 KiB。每 256 KiB 先扣后用，重启放弃未用预留。仅保存站点总量。额度不足或预留失败时以 4010 关闭语音，不自动重连。估算不涵盖游戏快照、HTTPS 业务、其他服务、恶意流量或额外重传，不能保证云套餐不超额。用 voice_budget 表核查已预留量。

## 南桌游社正式域名

大厅、API、实时通知、语音和反馈使用 `https://nantable.top`。游戏资源使用 `https://g.nantable.top`，各版本使用 `https://<bundleId>.g.nantable.top`。主机需解析根域、www、g 和 *.g。保留旧大厅的 HTTPS 续期，普通页面跳转保留路径和查询，片段由浏览器继承。旧入口不接收跨域转交的业务写请求。客户端需在新大厅重新登录。

同一注册域下继续使用不同来源。大厅只接受准确 Host 和 Origin，游戏代理清空 Cookie 和 Authorization。游戏页面使用平台按版本生成的 /config.js，资源代理只提供公开文件。检查所有已开放版本的独立域名和证书，后续版本须在开放前确认授权票据和 HTTPS 探针成功。

### 旧域迁移操作

1. 检查线上任务和对局，保存原站配置、证书及清单提交。新站验证通过前保留旧入口。变更期间协调暂停发布，保持清单头不变。
2. 手工通道由平台维护者在有签名权限的环境执行 `node tools/delivery/rebind.js nan-delivery <旧清单完整提交号>`。核对演练后加 `--apply`。自动通道只由所有者从受保护的 main 手工运行 Rebind approved index to nantable.top，输入 nan-automatic 当前完整提交号。两条通道均验证原签名、清单源和票据，保留单游戏版本、签名、到期时间和代次，只递增总体代次。已迁移或父提交变化时停止。
3. 空闲时切换 Nginx 和站点环境，更新独立部署器、飞书助手和反馈接收器。同步更换维护、日志签名和开发者同步的目标来源。用新地址验证两条清单、版本探针、登录、房间、长连接、语音及旧链接。恢复正常检查前核对队列。
4. 服务验证失败时先恢复旧站配置及入口，暂停清单消费。已签发新代次的通道须由对应授权方以更高代次重新签署才能迁回，不得倒退历史、跳过签名或恢复旧数据库。
