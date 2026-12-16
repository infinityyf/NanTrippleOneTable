# NanTrippleOne 游戏接入手册 · SDK v1

**最高优先级约束**　可在同一 PR 修改多款获授权游戏，按目录独立开发与验收。先读 [工程边界](boundaries.md)。游戏任务严禁修改平台、未授权游戏、共享目录、数据库或发布密钥。每款游戏拥有独立依赖、规则、UI、测试、构建和版本。配套 Skill 为 `$nan-tabletop-integration`。

新签名游戏与版本更新均须按[大厅封面规范](resources.md#大厅封面)提供本工程的 `resources/boot/cover.webp`。大厅负责展示与审核，封面随本游戏热更新和回退。

## 游戏资源分发

带媒体的自定义规则工程读取 discovery.resources，按[资源包 v1](resources.md)分级打包并交付配套文件。每个游戏有自己的资源命名空间，浏览器缓存可复用相同内容。模板工程已接入本流程。无媒体的旧包仍按原协议运行。

## 1　先确认接入路径

网站项目统一保存在 [NanTrippleOneTable](https://github.com/infinityyf/NanTrippleOneTable)。先读[网站规则](https://github.com/infinityyf/NanTrippleOneTable/blob/main/AGENTS.md)和[单目录流程](https://github.com/infinityyf/NanTrippleOneTable/blob/main/docs/projects.md)。逐一进入获准的 `projects/<gameId>/`，按该目录的 AGENTS.md 工作。独立分发时使用对应工程和[接入 Skill](https://github.com/infinityyf/NanTrippleOneTable/tree/main/.agents/skills/nan-tabletop-integration) 即可。已有网页可保留原来的技术栈。给开发 AI 的任务应写明目标大厅、接入模式和分配的 ID。

> 访问大厅的 /.well-known/nan-platform.json。读取 guide、boundaries、types、ruleTypes、manifest、resources、updates、releaseSchema 和 openapi。复用公共模板时，按 drivers 中的 action、view 指针找到动作和视图定义。自定义规则按第 6 节交付。使用 SDK 构建可嵌入的独立游戏页面，支持首屏与重连整份视图替换、空席与旁观、动作超时查回执、返回房间。复用平台的账号、房间与存档。生成 game.json 及可部署产物，写明需要安装的规则与测试结果。不要调用大厅账号接口给游戏创建第二套身份。

例如本机地址为 `http://127.0.0.1:4310`。所有发现文档中的绝对路径相对此来源解析。与静态网页运行域名分开。浏览器中游戏页面不可跨站读取大厅的受保护接口。AI 可在本地用以下命令读取公开契约。

```powershell
$base = 'http://127.0.0.1:4310'
$platform = Invoke-RestMethod "$base/.well-known/nan-platform.json"
$api = Invoke-RestMethod ($base + $platform.openapi)
$platform.drivers
$api.components.schemas.'Action_duel-v1'
$api.components.schemas.'View_duel-v1'
```

若 SDK 版本不为 1，应先检查兼容性。`/openapi.json` 里的 `GameView.data` 是扩展点，特定版本的数据类型与动作取 GET /contracts/{gameId}/{version}.json。公共模板视图另见 `View_<driver>`。动作取 `Action_<driver>`。游戏目录可在匿名 `GET /api/v1/state` 的 games 查看。下表列出可选的内置示例，空实例可能没有任何模板。以当前实例返回的 drivers 为准。

| 模板示例 | 席位 | action 示例 | data 主要字段 |
|---|---|---|---|
| gomoku-v1 | 2 | `{"type":"place","x":7,"y":7}` | seats 为升序席位号，turn 为行动席，board 为 225 个整数，0 空白，索引 y×15+x，last 为坐标或 null，winner 为席位、0 平局或 null |
| duel-v1 | 2 至 6 | `{"type":"pick","card":5}` | seats、points 平行数组，pick 仅本席可见，history 是已揭示记录，每轮按席位号的字符串键取牌 |
| dice-v1 | 1 至 8 | `{"type":"roll","sides":20}` 或 `{"type":"finish"}` | seats 与 totals 对齐，rolls 最多 24 条，新记录在前，包含 seat、sides、value |

## 2　完整接入一款独立网页

最短路径参考 [examples/roll](https://github.com/infinityyf/NanTrippleOneTable/tree/main/examples/roll)。星辰骰复用 dice-v1，无须改平台源码。

1. 新游戏先确认 ID。在网站仓库的 projects/<gameId>/ 中放置 game.json、index.html、client.js 和可选的 game.css。清单不含 entry。按示例选择已公开的规则模板。
2. 所有新增和修改都提交单游戏 GitHub PR。更新同一 ID 时递增版本并在 PR 中说明改动、素材来源、联机验收及回退办法。普通贡献者无需登录大厅或持有任何私钥。
3. 合入 main 后，CI 产生 web.json。获授权的维护者按[发布流程](game-updates.md)核对提交和摘要、暂存、预检、开放。页面文件长度上限依次为 65536、200000、60000 个 UTF-16 代码单元。

静态包使用相对路径加载页面、模块与样式。内联脚本、内联样式、外部资源、联网请求和 Worker 默认关闭。每个已批准的静态包有自己的内容摘要子域名。`/config.js` 默认导出可信大厅来源，`/sdk/client.js` 提供 connect。模型、贴图和构建产物较大的项目建议走独立网址路径。

## 3　对接已有的 Web 项目

- 通过 GitHub 游戏 PR 提交含 entry 的 game.json。entry 必须是固定 HTTPS 页面，禁止携带用户名、密码、查询参数和片段。入口不能与平台同源。游戏站需在 CSP frame-ancestors 中允许准确的大厅来源，避免发送阻止嵌入的 X-Frame-Options。同一浏览器标签页的顶层仍是大厅的 `/play/<matchId>`。
- 将 [sdk/client.js](../sdk/client.js) 与同名 [类型](../sdk/client.d.ts) 放在游戏自己的工程目录并正常构建。host 取部署配置的可信完整来源，例如 `https://play.example.com`，不包含路径和尾斜线。不接受来自任意 URL 参数的 host。开发环境可把该值设为 `http://127.0.0.1:4310`。
- 外部页面可用自己的框架、Canvas、WebGL、资源和 UI。在宿主内通过 iframe 和专用 MessageChannel 通信。默认 sandbox 仅允许脚本和独立来源语义，无弹窗、表单和顶层导航授权。游戏不能要求平台账号密码。当前 SDK 仅面向客户端和受信规则驱动，未向外部后台签发可供其自行验证的平台登录令牌。
- 顶层地址变化、身份变更、断网和切回大厅都可能销毁当前页面。相机、排序、选中态和动画可保留在客户端，胜负、发牌、行动资格与实际结果在规则驱动中计算。直接从另一个网站打开游戏入口不会自动登录。

```js
import { connect } from './sdk/client.js'

let latest
const table = connect({
  host: 'https://play.example.com',
  onView(view) {
    latest = view
    renderFromSnapshot(view.data, view.players, view.me, view.status)
  },
  onStatus(online) {
    setOfflineIndicator(!online)
  }
})

async function roll() {
  if (!latest?.canAct) return
  const id = crypto.randomUUID()
  const windowAtClick = latest.window
  try {
    await table.act({ type: 'roll', sides: 20 }, windowAtClick, id)
  } catch (err) {
    if (err.code === 'NETWORK' || err.code === 'TIMEOUT') {
      // 若仍未知，保留原 id 和输入供后续查询。不能用新 id 自动再掷。
      await table.receipt(id)
    } else throw err
  } finally {
    await table.refresh()
  }
}
```

renderFromSnapshot 和 setOfflineIndicator 由游戏提供。完整可运行页面见 `examples/roll/client.js`。首次交互前等到 onView。connected 完成仅代表桥接建立。重复的 onView 应能安全地完全替换已有内容，不在回调中无条件 refresh。卸载时调用 close。

## 4　SDK v1 调用约定

| 方法 | 返回与边界 |
|---|---|
| `connect({host,onView,onStatus?})` | 建立连接，返回 Client。宿主与游戏双向校验源，10 秒未建立会拒绝 connected |
| `act(action, window, commandId?)` | 返回 commandId、提交后 window、finished。关键动作显式传 UUID，以便响应丢失后查回执。必须有本席控制权 |
| `receipt(commandId)` | 查询当前账号在当前局已提交的结果。未找到时返回 NO_RECEIPT。仅表示查询时尚无记录 |
| `refresh()` | 请求当前个人视图。首帧、刷新、权限变化时都按整份快照重建。不要把动画结束作为推进依据 |
| `list() / read(slot)` | 返回本游戏个人槽列表或单槽。不存在的槽返回 revision=0、data=null、updated=null |
| `write(slot,revision,data)` | 创建时 revision=0，覆盖时传上次读取的修订号。返回新的 Save。冲突先重新读取，再决定是否合并 |
| `remove(slot,revision)` | 删除对应版本的槽。再次创建会分配新的修订号，不能用删除前的版本覆盖 |
| `back() / close()` | back 请求回到原房，close 关闭桥接并拒绝待完成请求。两者均不会代其他玩家结束游戏 |

存档按平台账号、游戏 id、slot 三者隔离，同一游戏不同版本共享。每人每游戏最多 16 槽，每槽 JSON 最多 16 KiB，名称允许 1 至 48 个英文字母、数字、下划线或连字符。数据中自行保存 schemaVersion。参与者可以读取，进行中有控制权的参与者可以写入，观众无权访问。存档是玩家可控数据，不得用来证明得分和权利。服务器对局的自动持久化独立进行，不需要客户端调用 write。

## 5　识别当前角色与时序

### 房主席位

`discovery.hostSeat.format === 1` 表示支持。每次 `onView` 从 `view.hostSeat` 读取最新房主席位。正整数代表已入座的房主，旁观房主为 `null`，未升级的平台可能缺少字段。房主不一定在 1 号位。转让、离线改选和控制权交接均可能保持同一 `window`。及时关闭旧菜单，重新计算权限。

```js
const canManage = v => v.status === 'active' && v.canAct &&
  Number.isInteger(v.hostSeat) && v.hostSeat > 0 && v.me.seat === v.hostSeat
```

规则适配器从宿主输入顶层向 `setup`、`reduce` 和实时 `frame` 传递 `hostSeat`，不能从 action、客户端存档或开局缓存中推断。参考校验如下。

```js
// reduce(state, {seat, hostSeat, action}) 内
if (action.type === 'map' || action.type === 'start') {
  ensure(state.phase === 'waiting', 'LOCKED', '已经开局')
  ensure(Number.isInteger(hostSeat) && hostSeat > 0 && seat === hostSeat, 'HOST_ONLY', '仅限已入座房主')
}
```

实时批次按处理时的房主身份复核每条输入。仅向客户端提供座位号，不传递平台账号或凭证。没有入座房主时应提示转让，或在需要房主的游戏建局时明确提示先入座。机器人决策仍只读取本席视图。旧游戏可以忽略新增字段，既有签名包保持不变。

### 玩家和控制权

view.me.id 是游戏内稳定代号。me.seat 从 1 开始，旁观者为 null。players 按开局顺序列出实际坐下的人，中间可能有空席。不要依赖数组下标等于席位。canAct 表示当前页面有提交权，仍需遵守本轮规则。status 取 active、finished、aborted。results 在结束后给出按席位的分数，中止分数为 null。

房主开局后由平台自动带入已入座玩家。游戏收到 SDK 的首份视图后即可渲染，按本人的控制权处理输入，无需等待全员页面加载。房主确认中止或换桌时，平台负责返回原房间和下一局的控制权。游戏不要自行接管座位、跳转宿主、复用上一局的局号或控制编号。

房间连续 60 分钟没有有效操作时，平台会中止尚未结束的对局并返回大厅。SDK v1 的调用和视图结构保持不变。若收到 ROOM_EXPIRED，停止提交旧局动作，交由宿主处理返回。重新连接、refresh、查回执、空帧和机器人自动行动不会续期。只把玩家实际发出的操作交给 act 和 input，避免使用业务命令保活。已提交的个人存档仍然可用。

常规 act 提交携带当前决策窗口。暗选中某位玩家先选，不改变其他人的窗口，服务器只向本人通知。等所有人选择完成后才一起揭示。棋类和骰子动作公开更新后窗口递增。若收到 STALE_WINDOW，重新取视图并让玩家确认，不能把旧意图直接应用到新局面。

## 6　自定义桌规

在游戏自己的工程目录中用 [规则类型](../sdk/driver.d.ts) 约束新游戏。Skill 内置的 `scripts/new-game.mjs` 可在不存在的新目录创建一套可运行工程。使用 `game.json` 声明 id、version、name、description、genre、driver 和 sdk。自定义规则的 driver 在自身版本内解析。静态和外站项目只能复用公共模板。清单 theme 可选 cards、stones 或 cubes。不要在平台中注册分支、图案或导入路径。

1. 使用 setup({seats,hostSeat}) 初始化，reduce(state,{seat,hostSeat,action}) 执行规则，project(state,seat) 分别生成观众和每席视图。未公开信息留在完整局面中。人数范围 1 至 12。action 与 view 需要明确约束，示例适配器使用 Zod。
2. 规则入口是单文件 ESM。每次调用读取 globalThis.nanInput。op=setup 有 seats，op=project 另有 state，op=act 再有 seat 和 action。仅向 stdout 输出一个 JSON 对象 `{state,views,out}` 或 `{error:{code,message}}`。views 顺序为观众、再按实际升序席位。out 取 `{}`、`{private:true}` 或 `{scores:[...]}`。私密动作不能改变其他视图。分数按 seats 顺序给安全整数。规则恢复只依赖状态，禁止外部副作用。
3. 在自己的目录构建 dist/release.json。格式见 [发布包 Schema](release.schema.json)。format 为 1，manifest 无 entry，files 为静态文件，worker 为规则源码，contract 为 min、max 和 action、view 两份 JSON Schema。JSON 最大 2 MiB。可选顶层 resources 字段引用同目录下的资源文件，校验和缓存规则见[资源包](resources.md)。正式版本不可覆盖。浏览器 SDK 副本可以直接打入 client.js。
4. 按 [工程边界](boundaries.md) 完成测试、签名和交付。维护者按游戏 ID 验签并暂存，预检后按[单款发布流程](game-updates.md)开放。候选版本不提供公开契约。正式开放后根据发现文档 contract 读取精确版本契约。公开模板在运行实例动态列出，离线基础 OpenAPI 不包含已安装的游戏数据。

### 可选机器人接口

当 discovery.bots.format 为 1 时，可在 contract 增加 bot: 1，开局 setup 额外提供 bots 席位数组。隔离进程收到 {op:'bot', seats, seat, view} 时只根据本席可见信息返回 {action} 或 {action:null}。普通 act 仍要验证动作。GameView.players 的机器人带 bot: true。平台负责调度和重启恢复。私密操作只更新本席，公开动作会废弃旧决策。

## 7　交付前检查

签名游戏的 CI 候选按 [开发者主动同步](game-updates.md#开发者主动同步) 审核并签名。使用 discovery.updates 检测服务是否启用。只能在本项目签名环境请求检查，禁止把密钥、同步脚本或管理能力放入游戏页面和规则代码。

1. 核对分配 ID、目标大厅的 `updates`、`resources` 和 `releaseSchema`。只在本项目安装依赖、构建和测试。用接入 Skill 的 `check.mjs` 按 `release`、`static` 或 `external` 检查对应产物。
2. 自定义规则工程对新版本声明 `compatibility.saveSchema` 和经验证的 `compatibility.reads`。已有旧包可保留原签名字节。验证双向读取或写清回退限制，无个人存档也要说明。维护者负责数据库操作。
3. 在隔离宿主验证客户端握手、实际动作、重复回执、观众和私牌、失控、重连、结算、维护回房和回退。记录版本、摘要、预期与实测、资源来源、风险及未验证项。静态检查、单机预览和服务端开局预检各自只覆盖一部分。

## 实时规则扩展 v1

发现文档声明 realtime.format=1 后，候选包可选 contract.realtime=1。开局仍走 act，返回 `{running:true}` 激活服务端时钟并接管机器人推进。帧入口收到 globalThis.nanInput.op 为 stream 时只注册同步函数 globalThis.nanFrame。函数输入 `{op:"frame",seats,state,now,inputs:[{seat,action,received}]}` 中的时间均为服务端毫秒，返回 `{state,views,out}`。out 只能为空或包含最终 scores。预检会对初始态发送空批，运行时空批也必须推进时钟。逐条校验输入并丢弃异常和过期样本，一个无效动作不能拖住全局。限制失联输入的有效期，禁止用客户端时间、坐标或包数决定速度。

客户端检查 game.realtime 后使用 sdk.input(action,commandId)，订阅 onView，控制权丢失后清空预测。重复使用同一编号只允许重试完全相同的动作。服务器直接推个人投影，输入和显示避免依赖每次回执后再轮询。降级依赖旧版 act 的游戏不受影响。验收包括同时输入、私密视图、断线、接管、重启、超时、重复回执及结算，见 tests/realtime.test.js。

## 可选对局语音 v1

检查 discovery.voice 的 format 和 enabled。签名规则可声明 contract.voice=1，模板实现 driver.voice。细节与示例见[语音协议](voice.md)。只通过 SDK onVoice 和 openVoice 接入可信宿主，保留文字回退及服务端禁言。

## 同桌与自定义头像

宿主统一提供「同桌」入口和好友申请。游戏不保存好友关系或登录信息，不能自动替用户发申请。使用 SDK 的项目可在 discovery.people.format 为 1 时按需调用以下方法。

- 玩家主动点击真人头像时调用 `client.openPlayer(player.seat)`，返回 `{ok}`。宿主校验席位并展示资料卡，好友操作必须由用户在宿主内完成。
- `client.getAvatar(player.seat)` 返回 `{png: ArrayBuffer | null}`。有图片时可用 `createImageBitmap(new Blob([png], {type:'image/png'}))` 解码到画布，渲染结束后关闭 bitmap。空图、超时、机器人或旧平台继续使用数值 avatar。按需读取，禁止逐帧请求。仅在本局使用，不向第三方发送。
- 沿用旧包的游戏可以直接使用宿主面板。自己的棋盘头像要接入新方法才会显示上传图片。宿主已负责前台计时，游戏无需维护定时器、账号或数据库。

## 通用日志框架 v1

当 `discovery.logs.format === 1` 时，子游戏可将本工程内的 `sdk/log.js`（及类型 `sdk/log.d.ts`）与升级后的 `sdk/client.js` 一并打包，零额外依赖覆盖浏览器与规则两端（无构建静态页面可直接从 `/sdk/log.js` 导入）：

- **浏览器侧**：`const log = createGameLogger({ sdk, captureGlobal: true })`。`debug` / `info` 留在浏览器控制台与本地环形缓冲，`warn` / `error` 经 `sdk.log()` 自动去重、节流并由宿主补齐权威 `matchId` 后上报平台。运维临时开启该游戏 `info` 追踪时，宿主通过 `onLogConfig` 自动下发切换。旧宿主下 `sdk.log()` / `sdk.reportError()` 静默返回 `{ ok: false }`。
- **规则侧**：`const log = createRuleLogger()`（Starter 模板的 `runtime.js` 已自动创建并传入 `log`）。日志经 `process.stderr` 输出单行 `NAN_LOG {...}` 结构化帧，严禁写入 `process.stdout`。生产环境接收 `info` / `warn` / `error`，单次调用上限 8 条、实时流每局每分钟上限 30 条，崩溃或超时前的日志也可被保留；`debug` 仅在单机 `preview.js` 生效。
- **隐私要求**：严禁在日志消息、附加字段或 `console.error` 中输出完整 `state`、未公开手牌或私密投影。
