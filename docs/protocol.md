# 宿主协议 v1

本页供平台 UI、自动化测试与受信客户端使用。游戏 iframe 的接入点是 [SDK](integration.md)。[完整字段](openapi.json)与[操作索引](api.md)来自 [server/schema.js](../server/schema.js)，成功返回也经过运行时校验。严格对象拒绝未知字段。`npm run contracts` 更新文档，`npm test` 检查漂移。

## 公共资源协议

discovery.resources 提供资源版本、Schema、SDK 和[资源手册](resources.md)。GameView.game.resourceFormat 为可选的资源协议标识。入口随版本固定，图片、字体和音频在游戏站点的内容地址按需读取。用户身份、控制权和私密视图仍经原通道传输。

## 1　传输和身份

所有业务路径以 `/api/v1/` 开头。`GET state` 与 `GET games/status` 支持匿名浏览。实时通知走 `/api/v1/live` 的 WebSocket 升级。其余业务操作使用 POST，除附图反馈使用 multipart/form-data 外，发送 `Content-Type: application/json` 和 JSON 对象，空对象写 `{}`。浏览器从宿主同源调用，自动发送 Cookie 和 Origin。命令行测试自行保存 Cookie 并发送配置的完整 Origin。服务不向跨域脚本开放凭证读取。常规请求上限 32 KiB，games/sync 上限 1 KiB。成功 HTTP 200 直接返回对应对象，错误使用统一结构。

```json
{
  "error": {
    "code": "INVALID",
    "message": "请检查输入格式",
    "fields": ["game.version"]
  }
}
```

fields 只在参数校验失败时出现。客户端依据 code 分支，中文 message 用于展示。OpenAPI x-access 的 public 为注册与登录，optional 为匿名可请求，member 为有会话且满足具体资源条件，host 为当前房主，player 为开局参与者。未登录时 state 中 me 与 room 为 null，私有列表为空。

- 注册账号为 3 至 24 位 ASCII 字母、数字、下划线，大小写不敏感。密码 8 至 128 个代码单元，昵称 1 至 18 个，头像为 0 至 7。注册成功直接登录，Cookie 有效 7 天，数据库只保留令牌摘要。`logout` 可传 `{"all":true}` 注销所有设备。
- `GET state` 返回 me、games、friends、room、invitations、history。history 取最近 30 份本人的已结束记录。游戏 iframe 无权调用这些接口。普通玩家身份只在房间成员和好友等授权范围共享，局内 SDK 使用按游戏映射的 ID。
- `GET /health` 检查进程与数据库连通。发现文档、SDK、Schema 和 OpenAPI 是公开资源。注册、登录、动作等请求不要写入反向代理的请求体日志。
- 当前每分钟限制包括单来源注册和登录合计 30 次、发布者签名接口 60 次、全部业务接口 6000 次，每账号 1200 次，聊天、入房申请、房内邀请、好友申请另各 30 次。基于直连来源，代理部署需在边缘额外限速。并发密码派生上限 3。限额在进程内维护。

### 可选的宿主反馈

仅在宿主启用时显示入口。`POST feedback` 提交 JSON，8 KiB 上限。`POST feedback/images` 提交 multipart/form-data，含边界最多 520 KiB。均需要有效会话、同源 Origin 和 Content-Length。使用同一份字段 `commandId`（UUID v4）、`category`（bug、performance、idea、other）、`text`（去首尾空白后 1 至 500 个代码单元）。对局附 `matchId`，房间附 `roomId`，大厅两者都省略。图片接口额外重复提交 1 至 2 个 `pictures` 文件，每个至多 256 KiB，基线 JPEG，长边至多 1280 像素。浏览器自行生成 multipart 边界。

当 `/config.json` 的 `feedbackMotion` 为 true 时，图片接口可附一个文本字段 `motionMs`。按 `pictures` 的先后顺序用英文逗号分隔各附件时长，静态图填 0，短片填 250 至 5000 的整数毫秒。例如 `0,3000` 表示第一张是静态图，第二张是 3 秒短片的帧图。全静态时省略该字段，旧请求保持兼容。短片由浏览器在每个等长时间段的中点取样，按从左到右、从上到下排列成 4×4 的单张基线 JPEG，宽高均为 8 的倍数。单个附件与整次请求上限不变。禁止上传原视频。短片未启用时返回 MOTION_DISABLED。

成功返回 `{number}` 表示已在本地持久化。相同用户重复提交同一编号和相同内容返回原编号，改变内容或时长返回 ID_REUSED。超时保留原请求重试。图片限额不足时返回 IMAGES_BUSY，可移除附件再发送。未启用时返回 FEEDBACK_DISABLED。反馈不要求座位控制权，不经游戏 SDK 或 WebSocket，不续期房间。详见[反馈部署与归档](../deploy/feedback/README.md)。

## 2　典型请求顺序

每一步均从最新状态读取当前 room.id、room.revision 和选中版本。示意中的花括号是字段占位，复制时换成实际 UUID 与数字。真实四账号实现见 [测试](../tests/platform.test.js)。

大厅页面预加载 `state`，并在选中托管版本后尝试预连接其独立来源。页面的 `nan-config` 元数据只包含公开信息，大厅附带游戏来源和版本域名前缀，对局页附带与 `/config.json` 一致的初始配置。旧页面保留请求配置的路径。配置变化在重连、恢复前台或定时更新时生效。

公开的 `games/status` 和匿名 `state` 可根据 `Accept-Encoding` 返回 gzip。响应仍为 `no-store`，每次先取得当前数据，登录后的个人快照不参与压缩复用。托管入口按版本标识复用转换后的字节，授权、停服和维护期限仍逐请求检查。

宿主可在 `POST rooms/create` 加请求头 `Prefer: return=representation`。支持此选项的服务器在原有 `roomId`、`code` 之外，返回与 `state.room` 相同结构的 `room`，包括本次建房后的修订号和座位。客户端可立即显示房间，再在后台同步完整状态。未带该请求头的调用保持原响应格式。旧服务可能忽略该请求头，收到成功回执但没有 `room` 时显示已创建的房号并读取 `state`。同步失败只重试读取，不能重复建房。此选项仅供平台宿主使用，游戏 SDK v1 无需变更。

宿主可在 `rooms/seat`、`rooms/bot`、`rooms/chat` 携带相同的 `Prefer` 选项。发生变更时成功回执可附带 `update`，与下文大厅推送的结构相同。收到旧式 `{ok:true}` 或无法衔接变更时补读 `state`。请勿因未收到推送而重放写入。

在支持标签页存储时，已入座房主主动开局可在 `rooms/start` 请求中单独指定 `Prefer: nan-claim-if-free`。服务器在创建对局的同一事务内，只向发起开局的本席会话返回可选的 `controller`，不广播控制编号。普通请求、旁观房主、旧服务仍只返回 `matchId`。没有控制编号时沿用原领取流程。若响应丢失，先查房间状态，必要时由本人手动接管，不能重发开局。

| 目的 | 调用和载荷 | 约束 |
|---|---|---|
| 加好友 | `friends/request {login}` → 接收者 `friends/accept {userId}` | 通过 state.friends 取申请人 ID。remove 可撤回、拒绝或移除 |
| 建房 | `rooms/create {"game":{"id":"duel","version":"1.0.0"}}` | 可省略 game 创建空房。返回 roomId、code。预选游戏时房主坐 1 号位 |
| 好友邀请 | `rooms/invite {roomId,target}` | target 为已确认好友 ID，接收者用 invitations[].id 兑换 |
| 链接邀请 | `rooms/invite {roomId,uses:1}` | uses 默认为 1，范围 1 至 12。返回 token 仅此一次，放入 `/#invite/<token>`。链接和好友邀请 30 分钟失效 |
| 预览与加入 | `invites/preview` 和 `invites/accept` 各传 `{token}` 或 `{inviteId}` | 二选一，链接须持有令牌。目标好友、房主或发送者可用 revoke 撤销适用的邀请 |
| 申请入房 | `rooms/apply {code}` 或 `{friendId}` → 房主 `rooms/review {roomId,userId,allow}` | 六位房号或已确认的好友 ID。申请保留 5 分钟，审批列表只发给房主 |
| 撤回申请 | `rooms/cancel {roomId,expires}` | 传本人 `state.pendingRoom`，不撤销其他账号或后来不同到期时间的申请 |
| 回到原局 | `rooms/resume {matchId,fromRoomId?}` | 从自己的 `state.resumable` 选择。成功返回新 controller，只有发起操作的标签页保存到对应局号 |
| 选游戏 | `rooms/select {roomId,revision,game:{id,version},abortMatchId?}` | 仅房主。首次选游戏房主坐 1 号位。换桌保留可用真人席、清空机器人。局中切换须明示确认中止的当前局号 |
| 选座 | `rooms/seat {roomId,revision,seat}` | 从 1 开始，null 旁观。落座即就绪。旧 rooms/ready 请求兼容无操作 |
| 机器人 | `rooms/bot {roomId,revision,seat,add}` | 房内成员在等待时指定空位添加或指定机器人移除。须 game.bot=1。room.bots 独立于真人成员 |
| 房内消息 | `rooms/chat {roomId,text}` | 保留最近 60 条，最多 180 个代码单元。聊天本身不更新选座版本 |
| 开局 | `rooms/start {roomId,revision}` | 仅房主。真人和机器人合计须达到最小人数，返回 matchId。已有活动局不能再开 |
| 进入游戏 | `matches/claim {matchId,ifFree?}` → `matches/view {matchId,controller}` | 已入座玩家自动进入时发送 `ifFree:true`。旁观和自动领取已被控制的座位均返回 controller=null。手动进入可接管 |
| 执行动作 | `matches/act {matchId,controller,window,commandId,action}` | 当前控制者专用。action 必须满足驱动 Schema，返回 {commandId,window,finished} |
| 查回执 | `matches/receipt {matchId,commandId}` | 仅本局本人的已提交命令，在仍是房间成员时可用 |
| 结算与返回 | 驱动返回 scores 自动结束，或房主 `matches/abort {matchId}` | 结果写入开局名单。中止不计分。成员留在原房，原有座位保持就绪 |
| 房主管理 | `rooms/transfer {roomId,revision,userId}` | 接收者须为当前成员。主动离房时优先交给在线成员 |
| 离开与解散 | `rooms/leave` 或房主 `rooms/close`，均传 `{roomId,revision}` | 参赛者暂离保留当局座位。无活动局的空房关闭，房主只能解散等待室 |

### 直接换房与原局留座

- 访客先登录再预览。已有房间时，`rooms/create`、`rooms/apply`、`invites/accept` 和 `rooms/resume` 均附加 `fromRoomId: state.room.id`。无房时省略。当前房间已变化时返回 `STALE_ROOM`，重新读取状态后由本人选择。同房重复兑换仍幂等。创建、兑换、审批通过或恢复入座均在同一事务切换，无须先调用 leave。满员、过期、维护或邀请失效不丢原房。
- 同时只保留最近一份申请。申请期间留在原房，通过后自动换房。撤回、拒绝、改换目标、离房或作为参赛者开新局都会取消旧申请。好友关系仅用于定位房间，不代替审批。入房后默认旁观，在该局已有座位时自动恢复。
- 同一账号只有一个当前房间。原局参赛者暂离后显示为 `away:true`，保留原座号并占用 12 人容量，其他人不能补位。原局照常运行，不代打、不暂停游戏计时。只有当前房间可操作、发言或累计游玩时长。切出即撤销旧控制权。原房主暂离优先交接给仍在房内的真人参赛者。
- `state.resumable` 只列本人尚未结束且不在当前房间的对局，可包含多局。返回按登录账号和 matchId 校验，无须重复申请。所有人暂离也保留原局。正常结算、房主中止、房间连续 60 分钟无活动释放或维护结束旧局后，留座随之失效。等待室座位和观众席不参与留座。此能力由平台宿主提供，游戏 SDK v1 不接触其他房间。

### 开局与原房切换

- 开局按当时座次建立对局，无需等待任何客户端确认。宿主根据最新的 `room.matchId` 和本人座位跟随开局，访客和旁观者不被自动带入。未入座的房主主动开局可观战。游戏目录慢或暂不可用时，已取得的房间状态照常生效。
- 前台客户端收到新局后自动领取空闲控制权，离线或隐藏的页面在恢复时重新检查。已主动返回房间的标签页可管理原房间，不会自动跳回同一局。其他设备如需替换当前控制者，须手动进入。网页游戏仍只使用 SDK v1。
- 房主在房间或大厅选择新游戏，确认框列出受影响的玩家和 AI 数量。按新桌人数上限保留有效座号，将越界的真人按原座号从小到大分给编号最小的空位，其余转为旁观。已有旁观者保持旁观。房主换桌时与其他真人遵守同一规则，保留房主身份。
- 活动局中只接受携带当前 `abortMatchId` 并指定另一款游戏或版本的确认。服务端在同一事务中检查房主、房间修订号、局号和新版本可用性，再中止未结算对局、换桌、更新座位并移除 AI。旧确认或目标不可用时原局继续。中止不计分，客户端回到原房间。正常结算后保留结果页，直到返回、换桌或下一局开始。
- 等待时省略 `abortMatchId`。换桌不自动开局，保留成员、房号和聊天。新局使用新的局号、规则和控制权。运维维护释放仍按维护手册执行。

## 3　重试和一致性

- **房间 revision** 是平台给出的不透明整数，成员或选座相关变化后应重新读 state。发生 STALE_ROOM 时重新确认意图。创建、邀请、聊天、开始等并非通用幂等接口，超时后先核对状态。重复点开始只能产生一场活动局。
- **房主席位 hostSeat** 由当前房主与实际参赛名单匹配得到，旁观房主为 null。`matches/view`、实时快照和规则输入 `setup`、`act`、`frame` 的顶层提供此值。`discovery.hostSeat.format` 为 1。转让不改变游戏窗口，执行中发生转让时，平台以最新房主席位重新校验规则计算。此值不能替代席位、控制权及游戏阶段检查。
- **控制权 controller** 绑定具体玩家、登录会话和对局。自动领取传 `ifFree:true`，仅在尚未授予控制权时成功。手动 claim 不传该字段，覆盖旧授权，旧端可以观察但不能写入。页面刷新使用宿主标签页暂存的控制编号并重新向服务器校验。身份 Cookie 单独管理。复制标签页可能继承原标签页的控制编号，需要显式接管时重新 claim。
- **决策窗口 window** 属于某一局，初始为 1。公开动作递增，私密选择保持不变。旧请求不能自动改用新窗口。游戏自行处理当前席位是否能做该动作。
- **commandId** 为每次玩家意图生成的 UUID。同一局同一人复用 ID 与内容时返原回执，字段顺序不影响结果。已知提交成功不得重新生成 ID 再发。未知时先查 receipt，仍无记录且当前控制权及窗口有效时可按原 ID、原动作、原窗口重试。退出房间、会话失效或控制权变化会限制访问。
- **个人存档 revision** 是独立修订号。操作路径为 saves/list、read、write、delete，写入或删除须提供当前 controller。保存成功使用返回值，不自行计算下一个修订号。冲突需重新读取，删除再创建也会获得新版本。

## 单款游戏发布状态

独立发布者的 `POST /api/v1/games/sync` 使用 publisher 权限，按[更新手册](game-updates.md#开发者主动同步)签名。它不接受会话代替签名，不属于局内 SDK。自动切换可能一次提交两个发布修订，收到 catalog 后始终重新读取完整状态。若 discovery.updates.scheduled.activeMatches 为 keep-version，对局和重连使用开局版本，不能用大厅版本替换当前游戏。房间的已选版本可保留到下一次开局成功，届时采用最新开放版本。

发现文档 updates 指向 [维护协议](game-updates.md)。GET `/api/v1/games/status` 返回可展示的在线、即将维护和维护中版本。state.games 仅列可选项。已公开签名封面的条目可带 cover 字段，为该版本 WebP 的 64 位小写十六进制 SHA-256，缺失时可使用同版目录信息。游戏页可给实时连接加 `?match=<matchId>`，收到 `{"type":"catalog","gameId":"my-game","revision":7}` 后重新拉取。revision 是该游戏的发布修订号，与房间、对局和存档修订号相互独立。宿主处理 GAME_DRAINING、RELEASE_CHANGED（409），GAME_MAINTENANCE（503），MATCH_RELEASED、GAME_OFFLINE（410）。旧局终止后清除控制权并返回房间。只有本局参赛者可在维护截止前重连。

## 4　实时通知与断开

宿主登录后连接同源 `/api/v1/live`，线上走 WSS。握手须有有效 Cookie、匹配的 Origin 和 Host。普通 v1 连接收到 `{"type":"sync"}` 后拉取大厅 state 或游戏 matches/view。服务器每 15 秒进行协议 Ping，每账号最多 10 条连接。

新版宿主请求 WebSocket 子协议 `nan.live.v2`。只有收到 `{"type":"sync","push":1}` 后才启用下列扩展。旧宿主和旧版游戏 SDK 保留原接口。

大厅连接可按顺序提供 `nan.live.v2`、`nan.room.v1`，仍以服务端选中的 v2 通信，第二项表示能接收房间变更。仅在校验会话和当前房间成员资格后发送 `{type:"room",update}`。旧大厅仍收到 `sync`，对局连接继续使用个人投影。增量不包含控制编号、邀请、申请或局内信息。

- `update.roomId` 必须与当前房间相符。`kind=seat` 包含 `uid`、`seat`，`kind=bots` 包含完整机器人列表。两者仅在 `previous` 匹配当前房间修订号时应用，然后使用服务器的 `revision`。
- `kind=chat` 包含单条 `message` 和本房上一条消息的编号 `previous`，首条为 null。不同房间的消息编号交错，不能推算。只保留最近 60 条，聊天不改变房间修订号。
- HTTP 回执和推送先后不定。已经应用的变更忽略，缺失前序、房间不匹配或前台恢复时重读完整状态。同步期间收到的新变更只允许合入同一房间的快照。

- 大厅继续拉取 state，并行获取目录。v2 大厅连接收到 `{type:"counts",gameCounts}` 时只替换整份公开统计。访客通过原有定时刷新更新。
- 带 match 的游戏连接可发 `{type:"watch",controller,push:1}`，控制编号由宿主根据当前标签页填写，观众使用 null。成功订阅后，所有类型的游戏直接收到本人的 `{type:"snapshot",view}`。每次发送重新验证会话、房间归属、席位和控制权，私密动作只通知操作者，未获得私密投影的观众只能收到公开局面。普通操作继续走 matches/act，SDK 和 HTTP 回执格式不变。
- 订阅失败、房间释放或权限变化时，可收到 `{type:"sync",recover:true}`，宿主通过 HTTP 重新判断房间和对局状态。动作成功后未订阅则直接拉取，已订阅时给推送 350 毫秒的补达时间。迟到的 HTTP 响应不能覆盖已推送的相同窗口私密状态或控制权。网络重试不自动重发游戏动作。
- 浏览器会在空闲时发送 `{type:"ping",seq}`，服务端回同序号的 pong。流量持续时约每 15 秒更新一次往返估计。探测不改变房间活动时间。连接超过 8 秒没有初始消息会重建。常规探测按往返耗时给每次心跳留出 2.5 至 5 秒，超时后补发一次，两次均无回复且没有新消息才重建。恢复前台时须收到本轮任一心跳的对应回复，冻结前积压的消息不能证明已恢复。实时输入确认超时为 800 到 2500 毫秒。此期限仅用于发现未确认动作，没有额外的发送等待。
- 恢复前台时，若已订阅个人视图、往返估计不超过 500 毫秒、HTTP 补读在 800 毫秒内成功，而推送通道持续静默，则在探测开始约 750 毫秒后重发一次只读 `watch`。再等 1.3 秒仍无任何消息时提前重连。期间收到消息则保留常规心跳判断，迟到快照不能替代对应的 pong。发送队列阻塞到无法探测时，断开后重试。上述步骤不重放操作。
- 协商压缩时，大于等于 1024 字节的消息独立压缩，双向均禁用跨消息字典。实时输入回执先于新一帧投影发送。发送队列积压超过 32 KiB 时跳过可被下一帧替换的中间帧，超过 256 KiB 时断开慢连接并重新同步。每个时钟在待执行集合里最多一项。

客户端从 400 毫秒开始随机退避，最长 8 秒，网络恢复时立即尝试连接。前台每 30 秒补同步，长连接不可用时前台游戏约每 2 秒、大厅约每 5 秒尝试补读。回合制对局在推送断开后立即补读，按有效快照或补读失败判断在线状态。浏览器报告离线时立即停用。实时输入仍须获得连接和控制权。服务端不依赖消息历史，客户端可随时以个人快照覆盖本地状态。约每 15 秒处理到期的成员检查。有其他在线成员时，房主离线满 90 秒会转让，等待成员离线满 10 分钟会离房。进行中的对局保留离线席位。离线不会自动补机器人。

### 房间空闲期限

所有房间（包括未选游戏、等待、对局中、全员断线和已结算）共用一条规则。以服务器最后一次有效活动为起点，满 3,600,000 毫秒即到期。只要持续有操作，长局没有固定时长上限。有效操作在提交事务内续期，计算中的规则必须在截止前通过最终复核。断线后可以在到期前恢复原视图并操作，或由参赛者显式接管。

| 续期 | 不续期 |
|---|---|
| 建房、实际加入或主动离开、选桌或重设座位、换座、增减机器人、主动转让房主 | 外部申请、预览、重复加入、原位选座、旧版 ready、重复选择未改变座位的同一游戏、自动转让或清退 |
| 房内聊天、发邀请、成员撤销有效邀请、房主处理有效申请、开局、房主中止 | 登录、改资料、WebSocket 连接与心跳、后台重连、自动进场、旁观者 claim、轮询和各类读取 |
| 参赛者主动 claim、成功提交的新动作（含私密动作）、含新玩家输入的已提交实时批次、实际改变内容的存档写入或删除 | 被拒请求、失权、过时窗口、重放命令、查回执、机器人决策、空帧、无人自动结算、维护和重启 |

实时 v1 按已鉴权、去重且原子提交的输入批次计。现有协议不报告规则在批次内忽略了哪条样本，宿主无法从合法命令判断真人是否在屏幕前。游戏不得把保活和无人自动推进编码成玩家输入。聊天、控制权、存档和普通行动的活动记录不会单独推进房间 revision。

到期时未结束的对局中止且不计分，已结算成绩和个人存档保留。在线端收到原有 sync 后重新拉取。房间已释放且尚未加入新房时，本人的 `GET state` 可额外返回 `expiredRoomId`。宿主与当前标签页记录的房间 ID 匹配后提示一次，关闭房间弹窗并从房间页返回大厅。旧局页面收到 `410 ROOM_EXPIRED` 后清除控制编号，停止订阅，返回大厅。重新入房后旧局按普通无权限处理。旧邀请不可再使用。游戏 SDK v1 与视图格式不变，见[运维说明](operations.md#房间回收与-009-迁移)。

## 5　错误处理表

| 状态 | code | 处理 |
|---|---|---|
| 400 / 405 / 415 | INVALID、BAD_JSON、METHOD、JSON_REQUIRED | 对照输入 Schema，使用正确的动词和 Content-Type |
| 401 | BAD_LOGIN、UNAUTHORIZED | 检查账号或重新登录 |
| 410 | ROOM_EXPIRED | 房间空闲满 60 分钟，丢弃旧局控制凭据、刷新并返回大厅，不自动重试 |
| 403 | HOST、BAD_ORIGIN、FORBIDDEN、HOST_ONLY、NO_ROOM、NOT_FRIEND、SPECTATOR、CONTROL_LOST、NOT_OWNER | 校验站点、资源、角色与控制权。控制丢失时经本人确认再接管 |
| 404 / 410 | NO_PLAYER、NOT_FOUND、NO_REQUEST、ROOM_GONE、INVITE_INVALID、NO_RECEIPT、NO_MATCH、RELEASE_UNAVAILABLE | 刷新状态，按实际情况申请新邀请或选择可用版本。回执例外见前节 |
| 409 | TAKEN、FRIEND_EXISTS、DUPLICATE、IMMUTABLE、ALREADY_IN_ROOM、ROOM_FULL、NO_GAME、NO_SEAT、BAD_SEAT、PLAYER_COUNT、NO_BOTS、NO_BOT、PLAYING、ENDED | 资源状态冲突，先查看实际状态再决定下一步 |
| 409 | OCCUPIED、STALE_ROOM、STALE_WINDOW、ID_REUSED、SAVE_CHANGED、INVALID_CARD、OUT_OF_TURN | 禁止盲重试。重新获取可见状态或解决版本冲突 |
| 413 / 429 | TOO_LARGE、STATE_LIMIT、SAVE_LIMIT、QUEUE_FULL、RATE_LIMIT、BUSY、RULE_BUSY | 缩小内容，等待容量或退避。联系维护者处理驱动状态超限 |
| 500 / 502 / 503 | INTERNAL、BAD_RESULTS、BAD_PROJECTION、PRIVATE_LEAK、DRIVER_MISSING、RULE_UNAVAILABLE | 停止自动推进并保留错误码。检查对应版本，敏感信息不写客户端日志 |

规则在独立进程中计算，提交时再次检查会话、窗口和完整局面。STATE_CHANGED 需要刷新。暂停规则时仍可读取已提交的个人视图。平台按开局版本取契约 `GET /contracts/{gameId}/{version}.json`。详见 [工程边界](boundaries.md)。

SDK 额外可能报告 NETWORK 或 TIMEOUT。收到超时无法推断服务端是否完成了动作。新游戏可增加领域错误码，随对应驱动说明发布。

### 可选实时对局 v1

旧版宿主仅在 game.realtime 为 1 时用带 match 的连接发送 `{type:"watch",controller}`。服务端重新核验会话、房间及访问权限，仅返回当前用户的 `{type:"snapshot",view}`。旁观者使用 null。重新接管或连接恢复后重新订阅，按 window 忽略过期快照。宿主页代填控制凭据，游戏页面只使用 SDK。

规则通过公开动作返回 `out.running=true` 启动持久化时钟。随后宿主将 SDK 输入转发为 `{type:"input",commandId,controller,action}`，每条 JSON 最多 2048 字节，每账号每分钟最多 1800 条实时消息，每人每批最多 12 条。服务端约每 50 ms 批量执行，按同一事务提交局面、投影和回执，回复 `{type:"inputAck",commandId,result}` 或相应的 error。回执只保证批次提交，动作是否生效由个人视图确认。重复命令查询 matches/receipt，编号相同内容不同会被拒绝。时钟激活后拒绝新的 matches/act，房主仍可中止。每站同时最多 12 局实时对局，慢连接断线后重新订阅。

## 独立语音通道

详见[语音协议](voice.md)。语音不进 live 和动作回执。声明语音的活动局拒绝 rooms/chat，返回 403 GAME_CHAT_ONLY，结束后恢复。SDK v1 保持兼容。

## 在线状态与大厅统计

- 登录后调用 `POST account/presence`，请求体为 `{"presence":"online"}` 或 `{"presence":"offline"}`。默认在线，设置立即保存并在所有设备生效。仅本人可读 `state.me.presence`。迁移 013 新增离线偏好表和好友查询索引，无须修改旧账号。
- `me.online`、已确认好友、房间成员与 `matches/people` 的 `online` 同时要求账号选择在线并持有实时连接。暂离留座在原房成员中仍为离线。选择离线不会断开连接、转让房主、续期或放弃控制权。实际同桌的成员名单、聊天和行动仍然可见。
- 仅当本人在线且在当前有效房间入座参赛时，自己和已确认的好友可在 `state.me` 或 `state.friends[]` 看到 `playing`，内容仅含游戏的 `id` 和 `name`。未确认好友、离线、等待、旁观、暂离原局和已结束的对局均不提供此字段。状态变更时通过原有大厅刷新通知重读。游戏 SDK 和局内投影保持不变。
- `state.gameCounts` 对访客和登录用户返回相同的汇总，每项包含 `id`、`rooms`、`players`，没有房间的游戏按零展示。统计已选该游戏且未关闭、未过期的房间，含等待开局的房间。人数按当前房间的真人座位计算，含选择离线或断线后仍在座的玩家，不含旁观、机器人和暂离留座。统计不包含账号、房号和局号。

## 同桌、头像与时长

- `friends/request` 继续接受 `{login}`。宿主可提交 `{roomId,userId}`，事务内检查双方仍在对应房间。对局中使用 `{matchId,seat,playerId}`，其中 playerId 为当前游戏的局内标识。服务端重新定位真人席位，验证成员、身份和对局。结算后要求申请者实际参赛并留在原房。禁止自己、机器人和错误席位。互相申请不会自动成为好友。
- `matches/people` 输入 `{matchId}`，返回本局真人席位、昵称、预设头像、可选头像令牌、在线状态和关系。关系为 self、none、incoming、outgoing 或 accepted。对局中同意与拒绝使用上述局内三字段请求 `friends/accept` 或 `friends/remove`，拒绝只能移除对方待处理的申请。原好友页的 userId 流程保留。v2 对局连接可收到 `people` 失效通知，由宿主单独刷名单，关系不进入规则或游戏投影。
- `profile` 保留整数 avatar。photo 省略表示保留，null 表示恢复预设。自定义值为 88 × 88 的 RGB8，按行从左到右、从上到下，标准 Base64 恰好 30976 字符。服务端按固定尺寸重新编码 PNG。宿主用登录会话访问 `/avatars/<portrait>.png`，换图替换旧记录。游戏只通过 SDK 按席获取本局 PNG。
- `matches/time` 接受 matchId、controller 和 event（start、pulse、stop）。页面前台开始、每 15 秒及离开时由宿主上报，服务端检查登录会话、当前控制设备和活动局。每个人每局只有一条游标。超过 20 秒的间隔舍弃，重新进入不补算后台，结算按同一上限结清尾段。不写房间活动时间，不产生游戏指令。异常终止、丢包可能漏计尾段。此功能用于个人统计，不能作为防作弊或计费凭证。
- `account/time` 只返回本人累积和各游戏的毫秒数及有计时的局数。state.history 的 playedMs 为该局记录，旧局没有采样时为 null。无历史补算。迁移 012 只新增表、索引和触发器。
- 恢复前台时驱动 v2 ping，复用有效通道，握手和 HTTP 刷新并行。版本化静态资源可长期缓存，页面入口、状态和操作响应保持 no-store。切回不会重新 claim，不改变语音权限。

## 诊断日志协议 v1

- `discovery.logs`（`format: 1`）公开日志查询路径 `/api/v1/logs/query`、客户端上报路径 `/api/v1/logs/client`、签名域 `nan-log-v1` 及通用日志模块 `/sdk/log.js`。
- `POST /api/v1/logs/client` 仅接受已登录会话（`member`），请求体上限 8 KiB，每账号每分钟 20 次、每来源 60 次。`source: "game"` 须携带 `matchId`，服务端校验成员关系并填充权威 `gameId` 与 `version`。`level: "info"` 仅在站点或该游戏处于临时 `info` 窗口时被接纳，否则静默丢弃。
- `POST /api/v1/logs/query` 使用 Ed25519 签名（`signed` 权限，无需会话 Cookie），120 秒时钟窗配合 240 秒 `nonce` 防重放，单页最多 200 条。`role: "ops"` 需配置 `NAN_LOG_KEY`；`role: "game"` 需开启 `NAN_LOG_GAME_PULL=1` 并验证本游戏 `log_keys` 或 `publisher_keys`，严格隔离为本游戏安全分类并剥离玩家与请求追踪字段。
- `GET /config.json` 额外返回 `logLevel` 与当前处于临时 `info` 窗口的 `infoGames`，由宿主页经 `MessageChannel` 下发 `logConfig` 给游戏 iframe。
