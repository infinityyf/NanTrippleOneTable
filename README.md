# 南桌游社 · NanTrippleOne

一套可在本机运行的中文多人桌游网站底座。玩家共用账号和好友房，从大厅进入独立游戏页面，结算后回原房换游戏。项目包含浏览器 UI、HTTP / WebSocket 服务、SQLite 数据库迁移、游戏 SDK、规则运行接口、提交审核和自动化测试。

**先读 [工程边界与发布权限](docs/boundaries.md)。** 平台可单独检出、构建和运行。游戏开发者使用自己的项目和 `$nan-tabletop-integration`，无需平台源码或数据库权限。

## 游戏源码与维护目录

所有游戏统一通过 [GitHub 游戏 PR](CONTRIBUTING.md) 提交。普通贡献者只需提交本项目代码、版本变更和测试说明。合并后的候选由获授权的负责人签名或审核，正式开放由平台决定。大厅只提供玩家功能。

| 游戏 | 工程目录 | 游戏 ID |
|---|---|---|
| 宝石牌桌 | [projects/gem-ateliers](projects/gem-ateliers/) | gem-ateliers |
| 四色牌桌 | [projects/color-rush](projects/color-rush/) | color-rush |
| 街区置业 | [projects/property-tycoon](projects/property-tycoon/) | property-tycoon |
| 千帆港 | [projects/manila](projects/manila/) | manila |
| 潮汐泡泡战 | [projects/tide-pop](projects/tide-pop/) | tide-pop |
| 五子棋 | [projects/gomoku](projects/gomoku/) | gomoku |
| 暗牌对决 | [projects/duel](projects/duel/) | duel |
| 骰子工坊 | [projects/dice](projects/dice/) | dice |

维护一款游戏时直接进入对应目录，执行 `npm ci`、`npm run build` 和 `npm test`。各工程保留自己的 SDK、锁文件和构建产物。同一个 PR 可以覆盖多个获授权的游戏目录，CI 逐款在独立环境验证。普通规则游戏经对应审核与 CI 后自动签发。实际可用版本以目标大厅的 `/api/v1/games/status` 为准。详见[单目录开发与交付](docs/projects.md)。

支持[机器人协议](docs/bots.md)的版本可在等待室为指定空位添加或移除 AI。真人和机器人入座即就绪，由房主开始。

## 单款游戏更新

[可信作者](tools/delivery/trust.js)可在全仓库通过 CI、Codex 和身份检查后由机器人批准合并。普通作者的标准游戏由另一名有写权限的成员批准，敏感变更由所有者审核。平台部署单独审批。自动签发后服务器立即尝试热更新，香港时间每日 06:00 的定时检查可在提前十分钟通知后仅释放目标游戏的旧局。全站维护需平台所有者单独授权。详见 [CI 与审批](docs/delivery.md)、[更新手册](docs/game-updates.md)。

[发布、维护和回退手册](docs/game-updates.md) 适用于所有游戏。审核通过后先暂存，预检成功再开放。升级只维护目标游戏，截止时玩家回原好友房，其他游戏继续运行。大厅自动刷新，无需改动平台工程。机器入口 `/.well-known/nan-platform.json` 的 updates 提供状态接口和事件约定。

## 一起做游戏

想补充一款桌游，或参与规则、美术和试玩？先看[贡献指南](CONTRIBUTING.md)，也可以直接[认领游戏或加入开发](https://github.com/infinityyf/NanTrippleOneTable/issues/new?template=game.md)。[接入工具包](.agents/skills/nan-tabletop-integration/)能生成一个可单独试玩和打包的游戏工程。

## 开始使用

环境为 Node.js 24.13 或以上的 24.x 版本和 npm。Windows 可双击 [Start.bat](Start.bat)，也可在项目根目录运行以下命令。

```powershell
npm ci
npm start
```

- 大厅在 [http://127.0.0.1:4310](http://127.0.0.1:4310)。请按这个地址访问，主站和游戏站的主机名有意分开。第二个端口 4311 是游戏静态资源服务，随平台一起启动。
- **平台本地联调默认跑全量**。在已获授权且可信的完整仓库执行 `npm run test:full`，通过后用 `npm run preview:full` 打开[全量测试大厅](http://127.0.0.1:14320)。每款游戏独立构建和校验，测试使用独立库。详见[验收范围和前置条件](docs/verification.md#全量本地验收)。
- samples 是可选的首装与旧版迁移步骤。空平台可直接 npm start。首次启动自动构建前端、生成契约并在 `data/platform.sqlite` 建库。不会生成默认密码或管理员账号。用 Ctrl+C 停服，重启仍可登录并继续原房。Node 24.13 可能输出内置 SQLite 实验性警告。
- [资源包 v1](docs/resources.md) 按游戏 ID 组织内容，随签名清单交付，使用浏览器持久缓存和按需加载。升级后同时备份数据库及对应 .assets 目录。
- **可选示例演练**　仅显式执行 `npm run samples` 的测试实例具备以下示例。启动器不再自动安装。预置示例保留原版本，只支持真人入座。
- **一个人试玩**。注册后选择“骰子工坊”，创建房间，点“开始游戏”。掷骰后刷新，再点“结束并计分”，返回房间。
- **两人联机**。使用普通窗口和独立隐私窗口，分别登录不同账号。A 选择“暗牌对决”建房，生成邀请链接在 B 窗口打开。B 登录并入房，点 2 号位。A 点“开始游戏”，两个已入座玩家自动进入同一局。旁观者可以点“进入观战”。先出牌的人刷新仍可看到自己的选择。
- **原房换游戏**。房主在“我的房间”点“更换游戏”，或从大厅选另一款。对局中先点“返回房间”，选择新游戏后核对座位变化，再点“中止本局并更换”。中止不计分。房号、成员和聊天保留，真人优先保留原座，座号超出上限时按原座次补空，坐不下的人转为旁观，AI 全部移除。达到最低人数后由房主点“开始游戏”。
- **邀请范围**。默认只监听本机。邀请码、好友和恢复逻辑是真实服务，在另一台设备打开本机回环地址无法加入。公网需要配置两个站点的 HTTPS 入口，详见[运行与数据库](docs/operations.md)。

## 文档地图

| 读者 | 从这里开始 |
|---|---|
| 接入新游戏的 AI 或开发者 | [AGENTS.md](AGENTS.md) · [单游戏流程](docs/projects.md) · [接入手册](docs/integration.md) · [静态网页示例](examples/roll/) |
| 开发独立游戏页面 | [浏览器 SDK](sdk/client.js) · [TypeScript 类型](sdk/client.d.ts) · [清单 Schema](docs/game.schema.json) |
| 开发规则 | [规则约定](sdk/driver.d.ts) · [发布包](docs/release.schema.json) · [工程隔离](docs/boundaries.md) |
| 开发大厅、机器人客户端或测试工具 | [接口索引](docs/api.md) · [OpenAPI 3.1](docs/openapi.json) · [会话、授权和重试](docs/protocol.md) |
| 管理版本、数据库和备份 | [运行与数据库](docs/operations.md) · [SQL 迁移](migrations/) · [验收方法](docs/verification.md) |
| 了解运行架构、游戏更新与验收边界 | [网站架构与接入流程](docs/design.md) |

运行中的 AI 可从 [发现文档](http://127.0.0.1:4310/.well-known/nan-platform.json) 获取契约位置，离线可读 [discovery.json](docs/discovery.json)。`npm test` 先检查契约是否与源码同步，再使用隔离临时数据库运行集成测试。

## 当前交付范围

单节点同源会话、跨来源游戏页面、房间与好友、临时邀请、聊天、旁观、主动接管、重连、局面持久化、个人存档、结算历史、独立网址和静态客户端的 GitHub PR 接入、维护者审核均已实现。前端采用 Preact，服务端采用 Node.js、Zod、ws 和内置 SQLite。

统一账号采用平台宿主页面加隔离游戏页面的方式。独立游戏在宿主中运行，账号身份由宿主传递。直接从外站顶层打开时没有平台会话，当前没有通用 OIDC 提供方。独立游戏交付已签名的版本包，经维护者审核安装。规则在独立短进程中计算，按版本保存。此协议不提供原生客户端登录。高并发与跨节点容灾尚需独立验收。
