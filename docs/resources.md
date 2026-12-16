# NanTrippleOne 资源包 v1

ImgBot 仅可通过独立的无损检查合并已有游戏目录中的静态 PNG、JPG、JPEG 优化。每张必须变小且尺寸、解码像素、透明度、方向和色彩解释一致。调色板重排、等效 sRGB 标记和普通备注可不同。SVG、动画、大厅封面、代码和版本文件不走该通道。整条 PR 全部通过才可合并。不会自动签发或改变线上版本，后续发布仍由获授权开发者按游戏递增版本。

本规范面向独立规则工程。先从大厅 `/.well-known/nan-platform.json` 确认 `resources.format === 1`，核对其中的 guide、schema、sdk、types、builder。旧版 format 1 缺省 resources 时继续按原协议运行。静态网页通过 GitHub PR 提交，最多三个静态文件。固定 HTTPS 外站自行维护资源，使用平台托管资源包需要走签名安装路径。资源均为公开静态内容，禁止放入账号数据、未揭示牌序、存档、密钥或可执行代码。

## 大厅封面

每个签名游戏只维护本项目的 `resources/boot/cover.webp`。首发、任何新签名版本和单独换图均须提供。原图直接纳入 Git，资源清单中为 `boot/cover.webp`。使用项目自己的资源构建器，保持原图和发布对象逐字节一致。旧工程先按下文接入资源包。无需修改大厅、登记 URL 或同步其他项目。

- 使用静态 WebP，建议 1280 × 720。上限 512 KiB，宽 640–2560 像素，高 300–1440 像素，宽高比 1.5–2.4。计入 boot 预算。大厅居中裁剪，桌面约 2.06∶1，屏宽不超过 740 像素时约 2.35∶1。主角和关键图案留在中心，避开人数角标。游戏名和人数由大厅展示。
- 更新 game.json、package.json 和锁文件中的版本，测试并构建。使用最新接入 Skill 的 `scripts/check.mjs . <游戏ID> release --require-compatibility --require-cover`。检查 WebP 结构、尺寸、字节数和 SHA-256。策略可从 discovery 的 `resources.cover` 获取。校验器 `/sdk/cover.mjs` 供 Node.js 使用。
- 同一 PR 涉及多款游戏时按游戏 ID 分别提交封面及验收记录。首发和换图须附素材来源以及桌面和手机裁剪预览。审核者打开实图检查能否解码、主体是否清晰、内容是否与游戏相符。普通作者换图须人工审核，可信开发者换图由作者完成视觉验收后走自动检查。平台批准前复核 Git 提交、签名清单和发布对象。合并和暂存不会改变大厅。
- 游戏正式切换后，大厅优先使用 `GET /api/v1/state` 中同一版本的 `games[].cover`。旧大厅和维护中的游戏沿用 `GET /api/v1/games/status`。按封面哈希读取 `/game-covers/{gameId}/{sha256}.webp`。同图复用缓存，换图更换 URL，版本回退恢复对应封面。无需重启大厅。
- 已发布的无封面版本可继续运行和回退，原网站配图仅供兼容，禁止新增或替换。无图及图片加载失败时显示主题图。静态页面、外站和平台内置示例沿用主题或既有配图，不接受外部图片 URL。旧版本复核、纯文档改动不要求补图。

## 开发和分层

新工程由 Skill 的 new-game.mjs 自带资源 SDK、构建与本机预览。已有工程将公开的资源 SDK 文件固定在项目自己的 sdk 目录。资源属于自己的游戏 ID。请将编辑用母版、未使用的资源等放到分发输入之外。构建可以从母版生成等价的独立临时目录。

```text
resources/
  boot/cover.webp           签名游戏的大厅封面
  boot/table.webp           进入对局即用的桌面和通用图标
  play/cards/001.webp       当本局视图第一次出现此牌时请求
  play/move.ogg             首次播放时请求
  detail/cards/001.webp     打开详情时请求
  original/cards/001.png    用户明确选择时请求，可省略

dist/
  release.json              规则、前端、契约及 resources 清单
  release.sig               项目专属签名环境生成
  resources/
    <64位小写SHA-256>.<扩展名>
```

| 约束 | 格式 1 |
| --- | --- |
| 逻辑路径 | 以 boot、play、detail 或 original 开头，子目录和文件名由小写 ASCII 字母、数字、短横线、下划线组成，首字符须为字母或数字。斜线分隔，唯一，最长 144 字符 |
| 允许的扩展名 | webp、jpg、png、avif、ogg、mp3、woff2。禁止脚本、HTML、SVG、任意 URL 和链接文件 |
| 启动组 | boot 只允许图片与字体，最多 32 项且合计不超过 2 MiB |
| 全包 | 1 至 2048 项，单项 1 字节至 16 MiB，逻辑总量不超过 256 MiB。无资源时省略整个字段 |
| JSON | 含资源清单的 release.json 仍不得超过 2 MiB，媒体按独立文件交付 |

清单使用 `resources: {format: 1, entries: [{path, bytes, sha256}]}`。bytes 是实际字节数，sha256 按文件原始字节计算。gameId 和 version 由同一签名中的 manifest 唯一确定。JSON Schema 描述字段形状，唯一性和分组总量同时由 SDK、检查器和安装器检查。签名覆盖完整清单，变更任何一项均需提升游戏版本并重新签名。

```js
// build.js，在当前工程工作目录中构建
import { buildResources } from './sdk/resource-pack.mjs'
const resources = buildResources('resources', 'dist/resources')
// 将 resources 作为 packet 的可选顶层字段，与 files 同级后再序列化。

// client.js，使用浏览器 SDK。构建时保留 /config.js 作为外部模块
import { asset, hasAsset } from './sdk/resources.js'
if (hasAsset('play/cards/001.webp')) {
  cardImage.src = asset('play/cards/001.webp')
}
openDetail.onclick = () => { largeImage.src = asset('detail/cards/001.webp') }
```

HTML 和 CSS 可以直接写 `src="nan-asset:boot/table.webp"` 或 `url("nan-asset:boot/table.webp")`。托管页面在返回前将逻辑名解析为不可变地址。平台优先提示浏览器并行获取入口脚本依赖的 /config.js。boot 组的图片使用低优先级预加载，字体按原规则预加载。大厅封面 boot/cover.webp 保留在资源索引中，不自动预加载。其余分组仅返回索引，页面要在实际使用时才设置 src，长列表使用 loading="lazy"。游戏无需知道域名、会话或文件系统位置。只允许使用已声明的逻辑名。脚本中不要拼接任意外部路径，不要在首屏遍历所有文件触发下载。

## 交付、安装与存储

1. 在独立项目内运行 npm ci、npm test、npm run build，再以分配的游戏 ID 运行 Skill 检查器。交付本版本 release.json、签名、契约、验收记录和同级 resources 目录，仅收录清单引用的对象。缓存目录、原始工程和签名私钥不进入安装目录。
2. 审核者先核准素材来源、文件实际类型及容量，并检查是否夹带私密信息。维护者通过 bind 和 stage 流程在授权环境中操作。stage 只暂存版本，从 release.json 旁边的 resources 目录取文件，核对目标游戏、签名、结构、路径、字节数和 SHA-256。预检和正式开放由维护者按单款游戏发布流程执行。已发布的相同版本无法覆盖。
3. 数据库的 resource_packs 保存按 bundle 绑定的清单，resource_objects 只记录游戏、对象名、长度。安装器将对象校验后放到 `<数据库绝对路径>.assets/<gameId>/`。同一款游戏的相同对象共享一个不可变文件。媒体不会传给规则 worker。备份先抓取数据库一致快照，随后备份完整的 .assets 目录。恢复时按目标库文件名还原相邻目录和权限，逐包校验后再开放。
4. 大厅封面随资源清单签名。回退旧版本不改写路径。保留历史游戏需要的全部对象，不随切换删除。安装失败可能留下未被索引的对象。清理前需离线核对所有版本和备份，禁止只看当前版本。维护者写入，服务用户只需读取资源目录。未纳入索引的文件无法经资源路由下载。

## 缓存、隔离与上线验证

游戏站静态入口仅按 GET 或 HEAD 提供 `/assets/v1/<gameId>/<sha256>.<ext>`。Node 用文件流配合背压发送，不把完整媒体装入内存。可在这个路由前配置 Nginx 或 CDN 反代缓存，保留原路径、Content-Type、ETag、缓存与跨域响应头。只缓存成功的公开媒体，不能把账号接口、房间视图、动作或管理操作纳入该规则。不要将数据库所在目录挂为 Web 根目录。

浏览器按内容地址自动缓存一年，响应包含 `public, max-age=31536000, immutable` 和 ETag。未改变的内容复用相同 URL，改变后的内容使用新 URL。浏览器清理、空间淘汰、不同设备、跨站分区或用户强制刷新可能重新下载。缓存不等于离线账号与离线房间。生产使用稳定的游戏站点及通配子域，每版 iframe 保留独立来源。在 localhost 环境，带资源的工程使用 `<bundle>.game-<gameId>.localhost`，保证版本隔离且同游戏缓存分区稳定。CSP 仅对该游戏的图片、音频和字体放开相应媒体路径，不开启任意网络连接或 Worker。

验收应直接观察源站请求或实际传输量。需覆盖冷启动只加载 boot 和可见牌、反复入桌、完全退出浏览器再启动、切场景、点开高清图、一个文件变更后的升级、回退、损坏或缺失对象、不同游戏隔离以及旧包兼容。平台用 `npm run test:resources` 验证 Chrome 缓存，用 `npm run test:core` 验证协议、安装及隔离。实机、代理与 CDN 需在具体部署环境复测。
