# 验收记录（sketch-relay v1.0.0）

## 交付清单

- **游戏 ID**：`sketch-relay`
- **版本**：`1.0.0`
- **接入模式**：独立规则发布包（`release`，SDK v1，`realtime: 1`，含资源包 v1 与个人存档兼容声明）
- **构建命令**：`cd projects/sketch-relay && npm ci && npm run build && npm test`
- **静态校验命令**：`node ../../.agents/skills/nan-tabletop-integration/scripts/check.mjs . sketch-relay release --require-compatibility`

## 已完成验证

1. **构建与体积校验**：
   - `client.js`: 95,163 字符（上限 200,000）
   - `game.css`: 26,546 字符（上限 60,000）
   - `worker`: 505,682 字符（上限 1,048,576）
   - `dist/release.json`: 701,446 字节（上限 2,097,152）
   - 资源包 `resources/`（17 项 WebP）：启动组 `boot/` 79,514 字节，全包 280,602 字节
   - `check.mjs --require-compatibility`: 通过（SHA-256 `7349aad14a74b83622778b58d557dbbfe8905cb5ba61331613dcb13706097107`）
2. **规则与压力单元测试（`npm test`，7/7 通过）**：
   - 矢量点序列编解码、Delta 增量、越界跳点与畸形输入拒绝；
   - 640+ 中文词库（8 基础分类 + 4 主题模组）、难度筛选、纯自定义词包、TXT/JSON 词包导入解析、别名与接近度匹配；
   - 纯自定义词包开局校验（允许 `categories: []` 仅抽自定义词，拒绝全空开局）；
   - `min=2` 与 `max=12` 预检契约（`setup`、`project` 确定性、初始态空 `frame`）；
   - 非连续席位 `[2, 5, 9]` 舞台模式完整闭环、选词换词、增量笔画、私密接近提示零泄露、已猜中频道隔离、观众隔离与计分结算；
   - 4 人传画接龙完整闭环（出题、分片作画、猜词、放映厅、点赞、禁自投颁奖与计分）；
   - 12 人满编 11 步传画极限墨水压测：每帧 `state` < 450 KiB（上限 512 KiB），完整响应 < 1.8 MiB（上限 2 MiB）。
3. **本机隔离平台库（独立 `NAN_DB`）完整上架演练与真实大厅实机联调**：
   - 使用独立临时 `NAN_DB` 与临时测试密钥（验收完成后已彻底清理，未写入仓库）完整执行 `bind → stage → verify (preflight) → promote → plan`，平台 `preflight` 预检通过（`bundleId: 4c4976a8e199094903a6827a31a9f374`，`digest: a7e048b61b614ac784467f97885c7ebab2d2cd9466deb05ad83dd1a652d6d173`）；
   - 双账号真实注册、创建好友房、链接邀请、入座开局、平台个人存档（`saves/write` & `saves/read`）与真实 `/api/v1/live` WebSocket 实时绘画/抢答/隐私隔离闭环通过；
   - 真实大厅（`http://127.0.0.1:4320`）游戏卡片与绘本封面正常加载，跨源隔离 iframe（`*.game-sketch-relay.localhost:4321`）在真实平台 CSP 下 0 报错加载全部 17 项 WebP 资源并完成 SDK v1 握手与实玩流程。
4. **单机预览宿主（`preview.js`）双席浏览器交互验证**：
   - 首屏封面、纸纹、模式/模组卡、8 款原创头像、难度筛选、模组克隆与纯自定义词包、舞台 1280×800 单屏无滚动、零闪烁复验、传画全流程与颁奖台均通过。

## 尚未覆盖项（需平台维护者在生产/正式发布环境执行）

- 正式项目 Ed25519 密钥签名、平台维护者审批（`npm run delivery -- approve`）与正式站发布切换；
- 公网弱网断线重连、多端控制权抢占、房间 60 分钟空闲过期（`ROOM_EXPIRED`）、版本回退与 `NAN_RUNNER=docker` 容器隔离验收。
