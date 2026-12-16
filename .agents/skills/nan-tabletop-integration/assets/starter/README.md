# 计分桌 · 独立游戏工程

仅本工程开发者维护，必须先读 [工程边界](AGENTS.md)。在网站仓库的 `projects/<游戏ID>/` 目录或独立分发副本中维护，运行不需要兄弟工程、平台源码、平台账号或数据库。CI 单独构建本游戏的未签名版本。游戏 ID 由平台分配，见 [清单](game.json)。

## 本地开发

Node.js 24.13 与 npm。执行以下命令。

```powershell
npm ci
npm test
npm run build
npm start
```

浏览器打开 [本地联调桌](http://127.0.0.1:4590/)，端口可通过 PORT 覆盖。用下拉框在最少人数的席位和观众之间切换。重新开局清空本地临时局面。本机预览只用于界面与规则联调。账号、存档、回执、多人联网与重连须在获准的测试平台验收。

## 游戏资源

工程默认接入资源分发。把公开首屏素材放入 `resources/boot`，其他按需加载内容放进 `play`、`detail` 和 `original` 子目录。HTML 和 CSS 中使用 `nan-asset:boot/table.webp`。脚本从 `./sdk/resources.js` 导入 `asset`，例如 `image.src=asset('play/pawn.webp')`。原始工作文件请留在资源目录外。无资源时构建兼容旧包。

构建自动生成签名范围内的资源清单与独立的 `dist/resources/`。交付时只携带清单引用的文件，连同 release.json、签名与验收记录。用冷启动、刷新、切换场景和换版验证下载量。详见大厅 `/resources.md`。

## 交付

- client.js、ui.js、game.css 和 index.html 是本项目独立页面。sdk 目录是固定的 SDK 副本。rules.js 声明人数、动作、视图和规则，runtime.js 生成各席投影，worker.js 是单次规则入口。build.js 打包客户端和规则并检查依赖是否越界。
- 使用 `$nan-tabletop-integration`，按已分配的 ID 执行 `node "<Skill目录>/scripts/check.mjs" . <游戏ID> release --require-compatibility --require-cover`。版本号与锁文件同步。完整发布规则以接入大厅的 `/boundaries.md` 和 `/integration.md` 为准。
- 首次经授权在独立签名环境运行 `npm run keygen`，公钥交给维护者登记。`npm run sign` 读取 NAN_SIGNING_KEY 指向的私钥，默认 private.pem。仅交付 dist/release.json、dist/release.sig 和验证记录。普通 CI 不保管私钥。

## 更新本游戏

`compatibility.json` 写入签名包顶层。saveSchema 表示写出的存档格式号，reads 列出确实能读取的格式号，包含自己。测试新读旧及旧读新，并随交付说明回退限制。修改游戏须递增 game.json 与 package.json 的版本并同步锁文件。提交前须自行提供 `resources/boot/cover.webp`，使用静态 WebP，建议 1280×720，最大 512 KiB。按大厅 /resources.md 准备素材来源和裁剪预览。只换图也须递增版本按作者权限走对应审核。宿主处理维护到期和返回好友房。交付后由平台独立暂存、预检、维护和开放，无需改动平台或其他游戏。

如需语音，按 Skill 的 references/voice.md 为规则实现 voice(state,seats)，构建器自动声明 voice:1。默认不开启。
