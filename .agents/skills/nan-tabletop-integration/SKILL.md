---
name: nan-tabletop-integration
description: 在独立游戏工程中接入 NanTrippleOne（南桌游社）平台。用于新增或更新桌游、接入 Web 游戏、共享账号和好友房、实现 SDK 与独立规则、校验资源和存档兼容、提交游戏 PR、跟踪 Codex 复审、自动合并和热更新。
---

# 接入一款桌游

## 先确定所有权

统一通过 GitHub 游戏 PR 提交新增及修改。普通贡献者提交 PR 和测试说明即可，后续的签名、主动检查、审批和发布由有对应权限的负责人处理。大厅不接收游戏投稿。已签发 scheduled 更新保留进行中的原版本，下一局才使用新版。检查新旧存档双向兼容、原局重连和原房间再开，见[交付清单](references/updates.md)。

按 [NanTrippleOneTable](https://github.com/infinityyf/NanTrippleOneTable) 仓库内的同版 Skill 和 AGENTS.md 确定工程路径。本机集合中先进入含网站 AGENTS.md 的 `platform/`，直接克隆的网站从仓库根目录开始。`projects/<gameId>/` 是唯一开发目录。先核对分配记录、目录名与 game.json 的 id。对每个获授权的游戏独立执行本流程。根据用户指定的工程、已有 `game.json` 或已分配的游戏 ID 确认目标。多项目工作区中没有明确目标时先确认。新游戏使用 `projects/<gameId>/` 新目录，无需另建远端或嵌套 .git。独立分发的工程直接以其根目录工作。一个 PR 可包含多款游戏，列出各自 ID、版本与测试结果。游戏权限不得用于改平台、未授权游戏、公共模板、运行数据库、管理命令、共享依赖或发布密钥。禁止向上引用源码、软链接、共用 node_modules 或跨工程写产物。SDK 用本项目锁定的版本或副本。协议缺能力时在交付说明中列出提案，保持当前兼容部分可运行。

## 获取公开契约

从目标大厅的 `/.well-known/nan-platform.json` 读取 `protocol`、`guide`、`boundaries`、`types`、`ruleTypes`、`manifest`、`resources`、`updates` 和 `releaseSchema`。相对路径按大厅来源解析。当前支持 SDK v1。断网可用随包提供的 [协议摘要](references/contract.md) 和 [类型](assets/starter/sdk/client.d.ts)，说明尚未核验在线版本。`drivers` 仅列公共模板。特定游戏按 discovery.contract 中的游戏 ID 和版本取动作、视图及人数，对照实际版本开发。

## 选择路径

- 已有桌规只需要新界面时，用公开模板和 SDK，交付 `game.json` 及静态文件或固定的 HTTPS 入口。已有网页保留自己的框架、构建和部署方式。见[客户端与交付限制](references/contract.md)。
- 自定义玩法自行维护规则、渲染、依赖锁和测试。新建 Node 工程可用 `node .agents/skills/nan-tabletop-integration/scripts/new-game.mjs projects/my-table my-table`（两处 my-table 都换为已分配 ID，独立分发时使用 Skill 的实际路径和新目录）。脚本只会创建新目录，内含自足的计分示例。修改名称、界面、规则、人数和动作，替换示例测试。已有工程按[规则与发布](references/release.md)适配，避免覆盖文件。
- 接入机器人先检查 discovery.bots 与目标版本 contract.bot。策略和测试在本工程，平台负责席位和调度。按[规则与发布](references/release.md)仅使用本席视图。
- 选图、开局等房主专属操作，先检查 discovery.hostSeat.format 为 1。界面使用 view.hostSeat，规则在每次 reduce 依据宿主传入的 hostSeat 和 seat 复核。两者都必须是相同的真人正席位。未入座、缺失或失控时禁用。不要把首位真人、1 号位、账号名、canAct 或客户端动作当作房主证明。旧工程升级时同步 SDK 类型和规则适配器，见[接口说明](references/contract.md)。验收换座、转让、观众、重连、在途旧命令和非房主伪造请求。
- SDK 仅传局内视图。保持 `onView` 可重复执行，控制权丢失、观众或结算时禁用操作。使用当前 window 和唯一命令号，结果未知先查回执。私密视图仅生成给当前席位。退出调用 `back()`。

## 每款游戏的资源

先检查 discovery.resources。带资源的独立规则工程按 [资源规范](references/resources.md) 构建，模板已接入。新项目把游戏媒体按 boot、play、detail、original 分级，固定 SDK，首屏只预载必要文件，其他按需请求。每次变更检查冷启动、复用缓存、增量换版和回退。发布时同时交付签名覆盖的清单及其引用的 dist/resources 文件。新签名游戏及换版必须提交本工程 resources/boot/cover.webp（静态 WebP，建议 1280×720，≤512 KiB）。按资源规范检查桌面 2.06∶1、手机 2.35∶1 居中裁剪，换图递增版本，附来源和预览供审核。禁止修改网站配图。原有无资源版本可复核和回退。未提供该能力的旧大厅需先由平台方升级，切勿规避 CSP。

## 每次新增或升级

合并前所有适用检查都要通过。核实 `gate`、`nan-review` 和独立批准。涉及平台文件须另有平台任务授权。两位全仓库可信作者按 [交付规则](references/updates.md) 自动审核，其余作者的平台改动须所有者批准。平台发版单独审批。合并后按 ID 单独跟踪签发、线上版本和回退，不共用依赖、密钥或产物。

按[单游戏更新清单](references/updates.md)核对 `discovery.updates`、`releaseSchema` 和目标版本。规则包内容变化时递增版本，同步清单与锁文件，声明 compatibility，验证旧存档和回退，记录构建摘要与影响。检查首发、依赖和能力变更需要的审批。普通开发者不接触发布密钥。维护截止、回房和版本切换由宿主处理。

## 验收和交付

1. 在单独检出、没有平台或其他游戏的环境安装、测试和构建。示例工程执行 `npm ci`、`npm test`、`npm run build`。`npm start` 只提供本地切席试玩。
2. 运行 `node "<Skill目录>/scripts/check.mjs" <游戏根目录> <已分配游戏ID> <release|static|external>`。新增或变更签名版本在 release 后加 `--require-compatibility --require-cover`。原有未声明格式的 v1 包复核可用普通 release，不得重写已签名字节。检查目标来自分配记录，不从待验包中反推。记录失败原因。该脚本仅做静态检查，不能证明客户端握手、实际规则合法或隐私正确。
3. 在获准使用的联调环境验证 SDK 握手、最少及最多人数开局与恢复、实际动作和结算、开房邀请、旁观与私密信息、重复指令、两端竞争、断网恢复、控制权交接、维护截止后回房、版本兼容和回退。缺少权限或实例时列出未验证项，不修改平台进行绕过。
4. 交付本项目的 ID、版本、接入模式、协议和动作说明、构建命令、产物摘要、测试结果及未覆盖项。提交、绑定、审核、上线、回退各自需要对应授权。仅本地任务到此结束。
5. 获准正常交付时，先同步最新 `main`、按目录核对差异并分别复测。完成后默认提交正式 PR（Ready for review），已有草稿就在原 PR 转正。未完成或明确要求草稿时保留 Draft。用户限制合并或上线时，先按[提审与跟踪](references/updates.md#提审与跟踪)落实限制。
6. 跟踪最新提交的 CI、Codex 审查、批准和合并。仅有经核验的 P3 代码建议可放行。自动同步主线后，按新提交重新核验。核实问题后在原分支修复、复测并推送复审。发布范围内继续核对主线构建、签发和线上版本。分别报告已完成的步骤与阻塞原因。

## 实时输入扩展

仅在发现文档支持 realtime.format=1 且候选声明 contract.realtime=1 时使用。按 integration.md 实现 stream 和 frame，act 返回 running 后采用 SDK input 与 onView。服务端统一计时，逐条验证和去重，禁止直接连接宿主套接字。联调验证并发、回执、失联停步、接管和结算。

## 可选对局语音

先读 discovery.voice 与[语音协议](references/voice.md)。仅在 format=1 时选择 contract.voice=1，检查 enabled，模板支持 driver.voice。规则每个结果单独返回服务器矩阵，禁止放进投影。前端只用 onVoice 和 openVoice，不能发起采集、自动开麦或展示隐私名单。保留文字路径，服务端逐条复核发言权。验证发言中撤权、只听、断线、旧设备、旁观、频道和再来一局。

## 同桌和资料

平台托管好友与计时，禁止游戏自行调用社交、账号和时长接口。按 discovery.people.format=1 和 integration.md 接入可选的 openPlayer(seat) 与 getAvatar(seat)。仅用户点击真人头像时打开资料卡。无自定义 PNG、未支持、机器人或错误时回退数值 avatar。不得按昵称识别玩家或在每次视图推送时下载头像。

## 通用日志框架

按 discovery.logs.format=1 与[子游戏日志规范](references/logging.md)接入本工程的 `sdk/log.js`（Starter 模板已预置）。前端用 `createGameLogger({ sdk, captureGlobal: true })` 通过宿主桥接上报异常与按需 `info`；规则侧用 `createRuleLogger()`（或 `runtime.js` 传入的 `log`）经 `stderr` `NAN_LOG` 通道输出结构化诊断，严禁写 `stdout` 或泄露手牌、完整 `state` 与玩家隐私。单机 `npm start` 联调页内置可折叠日志面板，可同时核验前端与规则日志。
