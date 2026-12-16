# 一起做桌游

**[查看大家在做的游戏](https://github.com/infinityyf/NanTrippleOneTable/issues?q=is%3Aissue+is%3Aopen+%22%5B%E6%B8%B8%E6%88%8F%5D%22) · [提出游戏或认领任务](https://github.com/infinityyf/NanTrippleOneTable/issues/new?template=game.md) · [游戏接入工具包](.agents/skills/nan-tabletop-integration/SKILL.md)**

想参与已有游戏，可以在对应的 Issue 留言，说明愿意负责的一件事和验收方式。例如「我来检查手机横屏，交付两种尺寸的截图和可复现的问题清单」。项目负责人会提供游戏目录或测试入口。有现成讨论时直接回复即可。

| 我想做什么 | 在哪里协作 | 怎么交付 |
| --- | --- | --- |
| 增加一款游戏 | 在此登记，由维护者核对并确认唯一 ID，在 `projects/<gameId>/` 建立独立工程 | 在原 Issue 更新试玩进度，提交 PR，附版本和测试记录 |
| 补玩法、界面、美术或音效 | 对应游戏目录 | 向本站提交含该目录变更的 PR，素材附来源 |
| 试玩、提建议、补教程 | 对应游戏的 Issue | 给出版本、设备、步骤、预期和实际表现，截图遮住个人信息 |
| 改平台、SDK 或接入文档 | 本仓库 | 先说明影响范围，附平台测试结果并按下方账号规则审核 |

平台和每款游戏独立维护。参与游戏无需大厅仓库写权限、管理员账号、数据库或发布私钥。本站仓库统一保存各款游戏的源码与游戏素材。同一 PR 可包含多款获授权游戏，逐款附版本和验收记录，排除依赖、签名和构建目录。见[单目录开发](docs/projects.md)。不要在公开 Issue 或 PR 上传登录凭据、邀请链接、签名私钥、真实玩家数据或私密文件。

## 从第一个可玩的回合开始

在网站仓库内直接从创建工程的命令开始，仅首次取得仓库时执行 clone。使用 Node.js 24.13 或更新的 24.x 版本和 npm。下面用 `my-table` 演示，请把目录名和 ID 换成确认过的值。ID 长度为 2 至 40 个字符，以小写英文字母开头，可使用小写英文字母、数字和连字符。目标目录必须尚不存在。

```sh
git clone --depth 1 https://github.com/infinityyf/NanTrippleOneTable.git
cd NanTrippleOneTable
node .agents/skills/nan-tabletop-integration/scripts/new-game.mjs projects/my-table my-table
cd projects/my-table
npm ci
npm test
npm run build
node ../../.agents/skills/nan-tabletop-integration/scripts/check.mjs . my-table release --require-compatibility
npm start
```

打开终端显示的本机地址，切换席位和观众，试着完成一局计分。停止时按 Ctrl+C。新工程自带锁文件、SDK、规则、测试及打包脚本，在本仓库对应目录维护。也可单独分发整个 [nan-tabletop-integration 目录](.agents/skills/nan-tabletop-integration)，保留其中的隐藏文件，用同一脚本初始化。使用 Codex 时可把它作为 `$nan-tabletop-integration` 使用。

1. 在 `game.json` 描述游戏，在 `rules.js` 实现初始化、合法动作、每席视图和结算。给 `rules.test.js` 增加完整对局和非法动作测试。
2. 在 `ui.js` 和 `game.css` 实现桌面。通过 SDK 的 `view.me` 和 `view.players` 读取身份，按 `id` 匹配玩家，`seat` 表示席位，`avatar` 可以为 0。检查旁观、断线恢复和返回房间。
3. 按[资源规范](docs/resources.md)分配 `resources/boot`、`play`、`detail` 和 `original`，仅放本游戏运行需要的公开资源。新签名版本须提交本项目的 [resources/boot/cover.webp](docs/resources.md#大厅封面)。换图也要递增版本，在 PR 中附来源及裁剪预览，按作者权限走对应审核。记录首次打开、重复进入和换版后的下载情况。
4. 运行测试、构建和上述检查命令。模板试跑后，正式提交前在检查命令末尾加 `--require-cover`。记录输出的版本和 SHA-256。本地切席只能验证单机行为。联机验收使用获授权的隔离实例，检查多人邀请、私密信息、重连、控制权交接和完整结算。没有条件验证的项目应明确列出。

已有独立游戏可直接按[接入手册](docs/integration.md)对接。静态包和固定 HTTPS 外站也要在同一仓库提交游戏 PR，按手册保留静态文件或固定入口清单。

## 从试玩到发布

已登记的作者提交游戏说明或受限样式、媒体变更时，CI 通过后可自动审核合并。自动合并还要求官方 Codex 机器人明确报告最新提交的代码审查已完成。无发现或仅有可核验的 P3 代码建议可以继续，P0–P2 或级别不明会阻塞。主线更新时本仓库内符合条件的 PR 自动同步，无冲突才会更新，并以新提交重新检查。提交新代码后等待重新审查，AI 结论不能代替成员或所有者的必需批准。`infinityyf` 和 `jiangzuojiben` 从本仓库分支提交时，审核器核验数字账号 ID、当前写权限、触发人及最新提交。两人可在全仓库走机器人独立批准和自动合并，范围包括平台、审批、CI、依赖、权限和签发机制。游戏新增语音、实时通道或 AI 席位可凭逐款构建证明自动签发。其他作者的敏感变更仍需所有者审核。平台部署始终单独审批。同一 PR 可含多款游戏，全部通过后整体合并，按 ID 独立签发。普通作者的新游戏、大厅封面、脚本和玩法需要人工评审。需要暂缓时使用草稿或请维护者添加 manual-review 标签。详见[审核范围](docs/delivery.md#游戏-pr-自动审核)。

普通贡献者的交付到游戏 PR 为止。提交前确认 ID，更新时升版本，在 PR 附测试结果、素材来源和兼容说明。无需网站账号、私钥、服务器权限或手动上传产物。以下步骤由有授权的负责人完成。

自定义规则工程合入 main 后使用对应提交的 [CI 候选包](docs/delivery.md)，按[签名和主动检查](docs/game-updates.md#开发者主动同步)操作。禁止把私钥交给构建任务。

在原 Issue 更新进展，给出可公开的试玩方式、版本、变更、素材来源和测试记录。游戏负责人在本项目的独立签名环境中签名，通过约定渠道交付 `dist/release.json`、`dist/release.sig` 和清单引用的 `dist/resources/` 文件。公钥通过受控渠道核验，私钥始终留在项目签名环境。

平台维护者核对 ID 和公钥，复核规则、资源与兼容性，并在隔离实例验收。交付个人存档格式、可读取的历史格式、回退验证与更新说明。安装只暂存，正式开放需单独批准，见[维护手册](docs/game-updates.md)。详见[工程边界与发布权限](docs/boundaries.md)。

## 参与平台开发

从自己的分支提交小范围 PR，说明复现步骤、改动和测试结果。使用干净的本机环境运行 `npm ci`、`npm run build` 和 `npm test`。涉及协议时同步文档、SDK、工具包和测试，执行 `npm run contracts` 后检查差异。涉及浏览器缓存时使用安装了 Chrome 的隔离环境运行 `npm run test:resources`。请勿连接生产数据库或把个人配置提交到仓库。
