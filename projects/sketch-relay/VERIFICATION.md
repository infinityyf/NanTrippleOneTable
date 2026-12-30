# 验收记录（sketch-relay）

## v1.0.2 画板绘制

- 笔尖预览按显示帧合并输入，已绘制的曲线段和已确认的历史笔迹分别缓存。抬笔时纳入最后一个坐标，传画和舞台继续使用原有笔迹格式。
- Chrome 本地回归用例 `scripts/canvas.pw` 模拟 960 个笔尖移动样本，曲线绘制调用由 460,320 次降至 959 次，画板尺寸读取由 1,921 次降至 9 次。80 条历史笔迹后的追加快照由 81 次曲线调用降至 2 次。用例另校验结果与整张重绘一致、撤销、填色、清空和触摸抬手。
- `npm test` 8 项通过，独立构建与 `check.mjs --require-compatibility` 通过。词包存档继续使用格式 1，画板更新未修改 SDK、规则或资源。尚待生产房间和真机验证。

## v1.0.1 历史验收

## 交付清单

- **游戏 ID**：`sketch-relay`
- **版本**：`1.0.1`（个人存档 `compatibility.saveSchema = 1`, `reads = [1]`，与 v1.0.0 双向兼容，可安全回退至 v1.0.0）
- **接入模式**：独立规则发布包（`release`，SDK v1，`realtime: 1`，含资源包 v1 与个人存档兼容声明）
- **构建命令**：`cd projects/sketch-relay && npm ci && npm run build && npm test`
- **静态校验命令**：`node ../../.agents/skills/nan-tabletop-integration/scripts/check.mjs . sketch-relay release --require-compatibility`

## v1.0.1 弱网与实时流量优化项

1. **实时快照瘦身（`rules.js`、`contract.js`、`ui.js`）**：
   - `config` 仅在 `setup` 阶段下发，对局期置 `null`（每帧省 ~220 B）；
   - `stage.chat` 实时投影上限由 40 条降至 12 条（高频活跃房间每帧最高省 ~1.6 KB）；
   - 倒计时 `remainingMs` 量化至 500 ms 步长（配合 `.timer-bar` 0.48s 线性平滑过渡），空闲帧 90% 字节完全一致；
   - 舞台画布单轮上限收紧至 10,000 B（仍可承载 4,000+ 简化曲线点）。
2. **笔迹抽稀与弱网合批（`canvas.js`、`client.js`）**：
   - 采点最小步距提升至 3.5 px，RDP 抽稀容差由 1.5 提至 2.4；
   - 舞台增量笔段发送间隔由 110 ms 调整至 220 ms，传画草稿自动保存防抖由 850 ms 调整至 1,800 ms；
   - 高频 `draw` / `whisperChunk` 在弱网超时时跳过多余 HTTP `receipt()` 补查，减少弱网回执风暴。
3. **WebP 资源弱网二次压缩（`resources/`）**：
   - 17 项资源由原始高清母版直接重压：启动组 `boot/` 由 79.5 KB 降至 **31.4 KB**（`cover.webp` 70.9 KB → **29.2 KB**，降幅 59%），全包由 280.6 KB 降至 **131.9 KB**（降幅 53%）。

## 已完成验证

1. **构建与体积校验**：
   - `client.js`: 95,211 字符（上限 200,000）
   - `game.css`: 26,546 字符（上限 60,000）
   - `worker`: 505,827 字符（上限 1,048,576）
   - `dist/release.json`: 701,703 字节（上限 2,097,152）
   - 资源包 `resources/`（17 项 WebP）：启动组 `boot/` **31,408 B**，全包 **131,874 B**
   - `check.mjs --require-compatibility`: 通过（SHA-256 `2af23771b0c8b579232206beb27700741ebaa95d7c96749e70601b5b2031eda0`）
2. **规则与压力单元测试（`npm test`，8/8 通过）**：
   - 含新增快照瘦身、12 条弹幕裁剪、500 ms 计时量化字节一致回归测试，以及既有双模式、非连续席位、私密零泄题与 12 人满编压力测试。

## 尚未覆盖项（需平台维护者在发布环境执行）

- 正式项目 Ed25519 密钥签署 v1.0.1 CI 候选包、平台审批发布与切换（`maintain → promote`）及公网升级后的实机复测；
- `NAN_RUNNER=docker` 容器隔离验收与生产回退演练。
