# 同一仓库中的独立游戏工程

网站仓库根目录包含大厅和平台服务。每款游戏的开发根目录为 `projects/<gameId>/`，目录名、分配的游戏 ID 和 `game.json` 的 id 必须一致。日常维护直接在该目录提交。不要在游戏目录执行 git init、另建远端或使用子模块。历史提交保存在网站仓库，早期副本只供追溯。仓库目录约定以此文档和仓库内的 [Skill](../.agents/skills/nan-tabletop-integration/SKILL.md) 为准。运行能力读取目标大厅的 `/.well-known/nan-platform.json`。

## 修改一款游戏

例如开发千帆港，在网站仓库根目录执行下列命令。先阅读项目内的 AGENTS.md。安装、构建和测试都以当前游戏为工作目录。

```sh
cd projects/manila
npm ci
npm run build
npm test
node ../../.agents/skills/nan-tabletop-integration/scripts/check.mjs . manila release
git status --short -- .
```

以仓库内 Skill 的检查器为准。独立分发时使用随包提供的同版检查器。游戏的构建和运行不引用该路径。单独分发时只给开发者本游戏与接入 Skill，独立副本可从外部调用检查器。

- 本项目内固定依赖、SDK 与锁文件。禁止使用根目录 npm workspace、共享 node_modules、跨目录导入、符号链接、共享签名目录及写入其他工程。不要直接从平台代码加载游戏源码。
- 只提交源码、可公开素材、来源说明和测试。不要提交 dist、缓存、数据库、凭据或签名材料。公开仓库中的历史也会公开。
- 同一 PR 可修改多款获授权游戏。对每个目录分别执行上述步骤，列出各自版本与验收记录。公共契约或宿主有变更时还须取得平台任务授权并按[仓库规则](delivery.md)审核。仓库写权限只交给维护者，其他开发者用 PR。必需检查 `nan-review` 按作者身份和修改范围决定是否需要所有者审核。路径和 CI 用于检查变更范围，直接写权限仍由 GitHub 仓库管理。
- CI 从 Git 比较涉及的路径，平台工作仅运行平台与接入模板检查。游戏工作逐款在独立执行器检出并运行测试，校验有效 ID 和发布包。CI 不使用签名密钥、生产数据库或正式发布权限。新游戏按目录发现，无需在大厅维护源码列表。

## 选择检查方式

| 工程内容 | CI 与本地检查 |
| --- | --- |
| 自定义规则，目录内有 package.json | 独立 npm 安装、构建、测试。对新增或更改版本号的包，运行 `node ../../.agents/skills/nan-tabletop-integration/scripts/check.mjs . my-table release --require-compatibility --require-cover`，替换示例 ID。旧版本可用普通 release 复核。 |
| 复用现有规则的静态文件，无 package.json | 目录根放 game.json、index.html、client.js 和可选 game.css，使用 static。 |
| 复用现有规则的外站登记，无 package.json | game.json 包含固定 HTTPS entry，使用 external。外站构建自行完成，维护者还要检查指定版本能否嵌入。 |

已有 npm 工程不能靠删除 package.json 跳过构建。静态或外站模式不允许上传自己的服务端规则。新包必须提升版本号，锁文件与清单保持一致。相同 ID 和版本的内容由发布端阻止覆盖。标准规则游戏按[自动发布](delivery.md)核对可信开发者或成员审批并自动签名，立即通知服务器，每天香港时间 06:00 定时核对。检查器不执行规则、不打开浏览器，完整联调见[验收](verification.md)。

## 新增、交付和上线

新 ID 经确认后，在仓库根目录执行 `node .agents/skills/nan-tabletop-integration/scripts/new-game.mjs projects/my-table my-table`，按实际分配替换两个 my-table。开发者只维护该目录。以 `<gameId>/v<版本号>` 区分标签，例如 `manila/v1.5.0`。历史仓库合并时保留原提交，其历史版本里的游戏位于当时的仓库根目录。

只提取一款游戏和 Skill，可以在仓库根目录运行以下命令。输出文件应放在仓库外或已忽略的 output 目录。

```sh
git archive --format=zip --prefix=manila/ --output=../manila-source.zip HEAD:projects/manila
git archive --format=zip --prefix=nan-tabletop-integration/ --output=../skill.zip HEAD:.agents/skills/nan-tabletop-integration
```

平台部署只允许使用[生产白名单包](delivery.md)。稀疏检出仅用于开发与 CI。平台启动不安装游戏依赖。签名发行物与 Git 提交分开管理。申请、暂存、维护、开放和回退遵守[发布规范](game-updates.md)，每次只操作获批的单个 ID。目录加入、合并或删除均不触发线上游戏变更。
