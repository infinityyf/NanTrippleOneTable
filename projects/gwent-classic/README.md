# 巫师之昆特牌 · Gwent Classic (`gwent-classic`)

基于 [`asundr/gwent-classic`](https://github.com/asundr/gwent-classic)（MIT + Commons Clause v1.0，仅供朋友私下非商业游玩）为 NanTrippleOne 平台重构的《巫师 3：狂猎》经典五阵营昆特牌（含石之心、血与酒、次世代更新）。

## 核心特性
- **完整五阵营与 DLC 卡池**：北方领域、尼弗迦德帝国、怪兽、松鼠党、史凯利杰群岛 + 中立/特殊/天气共 **216 张卡牌**、**22 位领袖**、**10 套预设卡组**。
- **权威服务端规则与隐私隔离**：双人并发密选阵营/卡组与开局调度零 `PRIVATE_LEAK`，服务端校验卡组构筑合法性，旁观者与对手无法偷看手牌或牌库顺序。
- **个人存档卡组编辑器**：利用平台 16 槽个人存档保存各阵营自定义卡组（`deck-<faction>`）及语言/音效偏好（`prefs`）。
- **中英文实时切换**：内置《巫师 3：狂猎》官中译名与原版英文，顶栏一键无刷新切换。
- **完整音频体验**：保留原版 35 个 `.mp3` 音效，并将原版 YouTube BGM（`UE9fPWy1_o4`）转码为 3 段按需加载的 `.ogg` 音轨循环播放。
- **人机对战 (`bot: 1`)**：支持单人开房添加 AI 机器人对局或观战双 AI 对局。

## 本地开发与校验
```powershell
cd projects/gwent-classic
npm ci
npm test
npm run build
node ../../.agents/skills/nan-tabletop-integration/scripts/check.mjs . gwent-classic release --require-compatibility --require-cover
```

### 单机多席位预览（快速试玩）
```powershell
cd projects/gwent-classic
npm start
# 打开提示的本地端口（默认 33534），可自由切换 1 号席 / 2 号席 / 观众席
```

## 交付与安装说明
- 平台标准上线通过单游戏 GitHub PR（仅修改 `projects/gwent-classic/`）经 CI `gate`、Codex 复审、`nan-review` 与 `Publish approved game` 自动签发。
- 本地或独立隔离数据库验收时，可参考以下隔离库命令（私钥与数据库禁止提交 Git）：
  ```powershell
  cd projects/gwent-classic
  $env:NAN_SIGNING_KEY = "output/private-keys/gwent-classic.pem"
  npm run keygen
  npm run sign
  cd ../..
  $env:NAN_DB = "output/private-gwent.sqlite"
  $env:NAN_RUNNER = "local"
  $env:NAN_DELIVERY = "0"
  npm run platform -- bind gwent-classic projects/gwent-classic/public.pem
  npm run platform -- stage gwent-classic projects/gwent-classic/dist/release.json projects/gwent-classic/dist/release.sig
  npm run platform -- verify gwent-classic 1.0.0
  npm run platform -- promote gwent-classic 1.0.0 0 --request=gwent-classic-100-open
  npm start
  ```

详见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) 了解许可与版权声明。
