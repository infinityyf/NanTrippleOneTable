# 骗子酒馆 · `liars-bar` 1.0.0

参考《骗子酒馆》（*Liar's Bar*）实现的 2–4 人暗黑酒馆第一人称 3D 心理博弈桌游，接入 NanTrippleOne 平台 SDK v1、`realtime: 1`、`voice: 1`、`bot: 1`、`compatibility: { saveSchema: 1, reads: [1] }` 与 `resources` v1。

## 核心玩法与特性

- **深度「骗子牌」三模式**：
  - **经典**：20 张经典牌组（Q/K/A 各 6 + 2 小丑 ★），选 1–3 张扣出或喊「骗子！」掀牌验真，败者举起 6 发左轮轮盘（1/6 递增至 6/6）。
  - **恶魔**：混入 1 张强制单出的恶魔牌，被掀开时除出牌者外全桌活人依次受罚。
  - **混沌**：加入大师牌（误判连扣 2 发）与混沌牌（被掀后出牌者指定对手吃枪子）。
- **服务端权威对局语音（`voice: 1`）+ 牌桌暗语文字回退**：
  - 淘汰瞬间同事务撤权禁言（`rows[dead] = null`，保留旁听防报牌），结算后恢复全员复盘；支持收听自动压低背景酒馆环境音。
- **实时转头歪头同步（`realtime: 1`）+ AI 酒客（`bot: 1`）**：
  - 鼠标/触屏环顾牌桌、`Q/E` 歪头与前倾/敲桌/摇头动作实时同步；支持纯 3D 手牌直点选牌/预选与 AI 自动补位。
- **Meshy 7.5 绑骨角色 + Blender 5.3 酒馆场景 + WebGL2 现代 HDR 渲染管线**：
  - 4 位 Mixamo 12 骨骼 GPU 蒙皮角色（孤狐、黑牛、猎犬、酒猪）+ 英雄左轮 + 暗黑酒馆建筑与透明水晶威士忌杯；
  - 真 `RGBA16F` HDR 缓冲、Cook-Torrance PBR + 酒馆三区 IBL + 3S 次表面包覆 + 1536px 旋转 Poisson 软阴影 + 双 Pass 电影辉光 + 深度 SSAO + 背景景深 + FXAA + 35mm 胶片颗粒与原版冷青灰×脏琥珀调色；
  - 极简无框电影风 HUD + 燃烧火星引信倒计时 + 圆形 6 孔左轮转轮 SVG + 枯笔刷主按钮。

## 封面与素材来源说明

- **大厅封面** `resources/boot/cover.webp`（`1280×720` 静态 WebP，16:9 横幅，SHA-256 `6d1a78e0b32fccc1ff27866ac20c63445f23047c0c1c6d3f8888f3df05f4c314`）：由本项目视觉概念图（Nano Banana 原创生成，无第三方版权素材）居中裁切至 16:9，无白边、无文字遮挡，已通过 `sdk/cover.mjs` 与 `check.mjs --require-cover` 核验。
- **3D 角色/道具与贴图**：角色与左轮基础网格由 Meshy 7.5 基于原创四视图生成并经 Blender 5.3 减面、12 骨骼重映射及 512×512 WebP PBR 贴图提取；场景建筑与桌绒/木纹/砖墙/皮革贴图由项目内 Python/Blender 脚本程序化生成。

## 独立构建、测试与合规检查

常规构建与测试不依赖 Blender 或平台源码：

```powershell
npm ci
npm run build
npm test
node ../../.agents/skills/nan-tabletop-integration/scripts/check.mjs . liars-bar release --require-compatibility --require-cover
npm start
```

如需在开发期重新导出场景并烘焙网格：

```powershell
python scripts/pack-textures-v2.py
& "D:\Game\steamapps\common\Blender\blender.exe" --background --python scripts/blender-scene-v2.py
node scripts/bake-meshes.mjs
npm run build
```
