# 画语接龙（sketch-relay）

2–12 人实时你画我猜派对桌游，独立运行于 NanTrippleOne（南桌游社）平台 SDK v1 与实时规则协议 `realtime: 1`。

## 核心玩法

- **舞台抢答模式（Stage，2–12 人）**：轮流当画师三选一题目实时直播作画，其余玩家随时打字抢答。支持字数/分类/字位渐进线索、私密「很接近了」提示、已猜中频道防剧透、速度与首位抢答计分。
- **传画接龙模式（Whisper，2–12 人，推荐 4–12 人）**：全员同步出题（支持自由脑洞或三选一）→ 交替作画与看图猜词 → 同步「画册放映厅」逐页揭晓与表情点赞 → 颁奖投票（最佳画手 / 神来之笔）与首尾还原默契奖。
- **经典流畅画具**：支持画笔、橡皮擦、扫描线油漆桶、直线/矩形/椭圆（空心/实心）、24 色盘、5 档笔刷粗细、撤销与清空，以及本地导出高清 PNG。
- **词库模组与自定义词包**：内置 8 类基础词库 + 4 个精选主题模组（网络热梗、游戏二次元、经典影视、离谱脑洞句，合计 640+ 词条，支持难度筛选与「纯自定义词包」模式）；支持通过平台个人存档（`pack-1` 至 `pack-14`，每包最多 200 词，`schemaVersion=1`）创建、克隆内置模组魔改、导入导出 TXT/JSON 及复制群聊分享文本。

## 独立开发与校验命令

以下命令均在 `projects/sketch-relay/` 目录执行：

```powershell
npm ci
npm run build
npm test
node ../../.agents/skills/nan-tabletop-integration/scripts/check.mjs . sketch-relay release --require-compatibility
```

本地多席联调（默认端口 `18084`）：

```powershell
npm start
```

打开 `http://127.0.0.1:18084` 后，可通过顶部联调栏自由切换人数（2–12 人）、切换席位/旁观者或新开标签页模拟多人联机。

## 工程边界与存档兼容

- 本目录完全自足，不包含父目录依赖、符号链接或私钥。
- 个人存档兼容声明见 `compatibility.json`（`saveSchema: 1`, `reads: [1]`）。
- 原创封面资源 `resources/boot/cover.webp` 随资源包 v1 打包，详见 `DESIGN.md`。
