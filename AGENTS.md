# NanTrippleOne 网站仓库

所有新增和修改统一提交网站仓库的单游戏 GitHub PR，包括静态页面和外站入口。普通贡献者只负责 PR 与验收说明，签名和发布仅由获授权的负责人执行。

自动交付遵守 [CI 和部署规范](docs/delivery.md)。游戏任务只交付一款候选包，可用自己的项目签名请求 check 或 status。禁止游戏任务改工作流、审批清单、服务配置或接触其他密钥。仅受保护的独立签发器按已批准的单游戏 PR 签署精确 CI 产物。立即检查只允许空闲切换。六小时补偿仅可对已签发 scheduled 的目标提前十分钟通知并释放旧局。全站维护须所有者单独审核并指定平台提交。禁止将整个仓库、开发依赖或私钥部署到生产。

先读 [工程边界](docs/boundaries.md)、[接入协议](docs/integration.md) 和 [宿主协议](docs/protocol.md)。机器入口为 `/.well-known/nan-platform.json`。

- 本仓库根目录以本文件为准。游戏的唯一源码路径是 `projects/<gameId>/`。不要另建仓库、嵌套 Git、子模块或维护另一份可写源码树。使用仓库内的 [Skill](.agents/skills/nan-tabletop-integration/SKILL.md)，独立交付时附同版工具包。
- 先确认任务归属。游戏任务使用 `$nan-tabletop-integration`，只允许在获授权的 `projects/<gameId>/` 内修改。读取该目录的 AGENTS.md，核实 game.json 的 id 与目录名一致。参阅[单目录开发流程](docs/projects.md)。平台任务不修改游戏目录。
- 一个游戏 PR 只涉及一款游戏。禁止统一 npm workspace、跨项目依赖、目录链接、共享 node_modules、共享密钥或构建产物。禁止游戏开发任务修改平台、其他游戏、运行库、预置版本、签名配置或管理权限。
- 平台管理身份、好友、房间、邀请、控制权、恢复、数据库与执行边界。禁止导入游戏源码、扫描开发目录、在平台进程中执行上传代码或按游戏 ID 定制业务逻辑。
- HTTP 契约源为 [server/schema.js](server/schema.js)，发布格式源为 [server/packages.js](server/packages.js)。生成物运行 `npm run contracts`。变更协议时保留兼容路径并同步 SDK、类型、说明和测试。迁移只追加新编号 SQL。数据库事务禁止 await。
- 验收用独立 NAN_DB。执行 `npm run build`、`npm run contracts` 和 `npm test`，不携带预置包时执行 `npm run test:core`。浏览器流程见 [验收](docs/verification.md)。保留现有用户数据库与旧版本。不得将联调成功表述为已获准发布。
- 单款游戏发布以 [维护手册](docs/game-updates.md) 为准。审核与暂存不能直接开放。维护、释放、切换、回退必须经单游戏命令及对应审批。禁止手写 active、循环发布、为游戏改大厅或重启平台。变更此流程须同步 discovery、契约、接入 Skill 和双游戏隔离测试。
- 新签名版本由游戏工程交付 [resources/boot/cover.webp](docs/resources.md#大厅封面)。换图递增版本并附来源及裁剪验收，普通作者换图需人工审核。可信名单中的开发者可用本仓库分支提交任意一款获授权的标准游戏，首发、规则、界面和封面更新通过检查后由机器人批准并合并。一次 PR 只改一款。仅有单独授权的可信账号可在构建证明通过后自动新增语音、实时通道或 AI 席位。平台、非模板依赖、安装脚本变更和其他权限提升仍由所有者审核。网站原有配图冻结，仅供旧版兼容。
