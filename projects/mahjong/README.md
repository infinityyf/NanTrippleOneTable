# 月汀麻将

`mahjong` · 1.0.0 · SDK 1 · [登记 #22](https://github.com/infinityyf/NanTrippleOneTable/issues/22)

好友房可坐 2–4 席。房主可在开始前添加机器人。二人打条子清一色，三人打山西无风，四人有九种选择。第一位真人选择玩法和单局或四局，确认开局。点牌选中，再点同一张打出。吃、碰、杠、听、胡、过只在当前可做时出现。换三张需先点三张同门牌。点击头像查看局内 ID、亮牌与和牌。结算可核对各笔收付。

- [玩法依据和算分](RULES.md) · [实测、复跑及限制](VERIFICATION.md) · [封面和桌布的生成记录](COVER.md)
- 房间内使用网站的好友、邀请、入座和文字聊天。进入对局后，文字和六句快捷语通过座位动作送达整桌，旁观者也能看到。只保留最近 60 条牌桌事件。未接通房间消息历史、私信或麦克风通话。没有额外 WebSocket 或第三方服务。
- 声音默认关闭。右上角扬声器可试听普通话、四川话或北京话并开声。快捷语由接收端按本机语音播放。出牌才读牌面，摸牌没有对应牌名。断线、换桌或后台恢复不追播历史。每次仅播一项，连续事件优先快语、和牌。
- 服务端通过 SDK 的 seat 与局内 id 关联玩家，头像 0 有效。由网站签发控制权、回执及新窗口。旧设备失去控制时只读，回房后重新进桌并接管。真人离线不自动变成机器人，未完成的应答会等待重连或宿主按房间策略终止。首发没有个人存档或可回退的历史版。

## 独立运行

Node.js 24.13 或更新版本。在本目录运行。

```sh
npm ci
npm test
npm run build
node scripts/check.mjs . mahjong release --require-compatibility
node simulation.js 300
npm start
```

浏览器打开 http://127.0.0.1:19938 ，可切换视角。启动前可设置 SEATS 为 2、3 或 4。这一预览器没有网站账号和正式授权机制。网站联调另见验收记录。锁文件与 SDK 在本目录，发布入口是 dist/release.json 和按摘要命名的 dist/resources。私钥、离线工具缓存、验收库与构建品不入库。

## 结构与资源

- rules.js 是 SDK 契约和个人投影。actions.js 生成并重新校验动作，round.js 处理牌墙、摸打、收付与下一局。shape.js 分解，score.js 选番，bot.js 只看本席投影。洗牌只在服务端使用 Node 密码随机源，测试传入可复现序列。
- table.js 用 WebGL 2 的三维倒角网格、正交相机、法线光照和逐帧位移渲染。无 WebGL 2 时回落到 Canvas 2D。四边手牌和牌墙共用基础尺寸，最下方本机手牌放大便于点击。牌面由 art.js 绘制，头像按站点编号绘制。封面与桌布为独立生成的 WebP。
- sound.js 合成牌声。204 段 MP3 对应每种声线 42 个牌名、20 个动作和 6 条短句。离线脚本 scripts/voices.py 用 [Qwen3-TTS CustomVoice](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice) 的 Vivian、Eric、Dylan 生成本游戏台词，模型版本 0c0e3051f131929182e2c023b9537f8b1c68adfe，模型标注 Apache-2.0。scripts/trim.py 缩短拖音。模型和推理工具不随游戏分发，构建和游玩无需 Python 或在线语音服务。
