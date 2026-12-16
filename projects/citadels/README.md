# 富饶之城（Citadels）

基于 NanTrippleOne（南桌游社）平台 SDK v1 构建的独立自定义桌游工程，严格遵循 **FFG 2016 修订版标准规则**（8 经典角色 + 68 张地区牌库，支持 2–7 人联机与内置 `bot: 1` 策略机器人）。

## 规则要点

- **牌库构成（68 张）**：54 张基础四色地区（贵族黄 12 / 宗教蓝 11 / 商业绿 20 / 军事红 11）+ 14 张 FFG 2016 官方非星标紫色独特建筑（鬼城、堡垒、雕像、实验室、铁匠铺、采石场、皇家宝库、地图室、许愿井、工厂、图书馆、魔法学校、龙门、盗贼窝点）。
- **选角与人数适配（2–7 人）**：
  - 2 人局：每人选 2 角色（含对手/皇冠主动秘密暗弃步骤），8 座触发终局。
  - 3 人局：暗弃 1 张，剩 7 张顺时针传两轮每人 2 角色，余 1 暗弃，8 座触发终局。
  - 4–6 人局：明弃 2/1/0 张（国王永不明弃）+ 暗弃 1 张，每人 1 角色，7 座触发终局。
  - 7 人局：前 6 人依次选 1 张，第 7 位玩家合并剩余 1 张与开局暗弃 1 张二选一，7 座触发终局。
- **终局计分与平手决胜**：基础造价总和 + 五色集齐（+3，含非最后一轮建造的鬼城）+ 率先建满（+4）/ 同轮建满（+2）+ 独特紫卡加分；最高分平手时按终局轮最高编号角色决胜。

## 资源来源与授权声明

本项目 `resources/` 目录下的图片素材均为使用 AI 绘图工具（Nano Banana）为本工程原创生成并经本地无损/高质量转换为静态 WebP 的专有视觉素材，无第三方受版权保护素材，可随本开源项目公开发布：
- `resources/boot/cover.webp`：大厅封面（1280×720 静态 WebP，主体居中适配桌面 2.06:1 与手机 2.35:1 裁剪）。
- `resources/play/characters/1.webp` – `8.webp`：八位中世纪角色立绘（384×512 静态 WebP，按需加载）。
- `resources/play/districts/{yellow,blue,green,red,purple}.webp`：五色中世纪建筑插画（256×256 静态 WebP，按需加载）。

## 本地开发、测试与检查

在 `projects/citadels/` 目录独立执行：

```powershell
npm ci
npm test
npm run build
node "../../.agents/skills/nan-tabletop-integration/scripts/check.mjs" . citadels release --require-compatibility --require-cover
npm start
```
