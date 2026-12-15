# 对局语音 v1

## 接入

先检查 `discovery.voice.format === 1` 和 `enabled`，再核对该版本契约。仅签名规则包在 `contract` 声明 `voice: 1`。旧包不变。服务器即使关闭媒体，仍执行声明的聊天边界。对局期间必须提供游戏内文字回退，并在服务端根据本次动作生效时的状态校验发言资格。不能通过房间聊天绕过。结束后房间聊天恢复。

规则的 setup、act、project、frame 成功返回值在 state、views、out 同级附上 `voice`。参见 sdk/driver.d.ts。模板实现 driver.voice 即可。只使用服务端局面，不接受客户端自报席号、距离、发言资格。严禁把矩阵或其他席的隐私放进视图。

```js
function voice(state, seats) {
  return {
    channel: state.meeting ? 'meeting' : 'floor',
    rows: seats.map(from => state.muted.includes(from) ? null :
      seats.map(to => from === to ? 0 : state.meeting ? 100 : 50))
  }
}
```

- 行列均按完整升序 seats，含机器人、可跳号。行 null 禁止发布，仍可按列收听。对角为 0，其余 0 阻断、1–100 表示接收增益百分比。允许发布但无人可听时仍保持一行零值，不向本人暴露他人位置。机器人和观众不能建立媒体连接。
- channel 只用于全体已知的频道切换，取 1–32 位小写字母、数字、下划线或连字符。切换时全体旧凭据失效，用户须重新开麦。秘密事件只更新对应行列，不能用频道变化广播。私密动作不得变更路由。预检拒绝不完整策略。运行时缺失或非法矩阵使全体禁言，合法的状态推进仍可提交。语音策略与局面同事务。
- 正常结算和房主中止会重新签发全员交流权限，仍须是原房、原座、原控制者。再开局、换桌、离房、维护释放使旧授权失效。无麦克风授权可只听。权限变化、断线、页面隐藏及退出时停止采集。重新连接仅恢复收听。
- `connect({host,onView,onVoice(state){…}})` 提供本人状态 status（off、connecting、ready、retry、unavailable）、canSpeak、transmitting 和 receiving。后者只表示正在播放，不带说话人、音轨名单或静音名单。可据此压低音效。用户点击时 `await client.openVoice()` 只打开宿主面板，检查返回的 ok。旧宿主不要调用。游戏不采集、不控制麦克风，不拿设备、控制令牌或媒体。
- 通过顶部语音按钮加入收听，选本地试麦、启用按住说话或持续发言。首次使用先授权。试麦只显示电平，八秒后释放。按住支持触屏、鼠标，键盘需先聚焦按钮后按空格。收起面板仍可静音。浏览器不支持、拒绝授权、弱网或超载时保留文字入口。

## 宿主与运维

只给参与该局且站点已启用的 /play 页面 microphone=(self)。普通页面、托管游戏和 iframe 仍禁止。仅 HTTPS 或本机回环。浏览器必须通过 AudioDecoder、AudioEncoder 的 Opus 能力检测，发送另需 AudioWorklet 与 getUserMedia。48 kHz 单声道、20 ms、24 kbps 目标，自适应回声消除、降噪、增益请求，低于 RMS 0.003 连续 240 ms 抑制上传，播放预缓冲 45 ms。音频仅暂经同站 TLS 终点和内存转发，无录音、无第三方、无音频落库，非端到端加密。请勿在代理或诊断中保留媒体。

本版选独立 WSS 选择性转发。现网站只开放 HTTPS，生产依赖用 ignore-scripts，WebRTC SFU 要额外维护媒体端口、ICE/TURN 和独立进程的即时撤权。当前方案无需额外端口或原生安装，单点同步撤权，但 TCP 队首阻塞会造成迟到和断音，不具备 WebRTC 的带宽估计或丢包恢复。必须测真实运营商线路。参考 [Opus](https://www.w3.org/TR/webcodecs-opus-codec-registration/)、[麦克风策略](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Permissions-Policy/microphone)、[mediasoup 安装](https://mediasoup.org/documentation/v3/mediasoup/installation/)。

同源 /api/v1/voice?match=UUID，按 Host、Origin、有效 Cookie 升级。4 秒内首条文本 JSON 仅 controller，绑定会话、房间、当前参赛席和本局，单席只保留最新连接。控制帧 grant 含 grant 和 at，0 只听。time 校时，busy 提醒降级，cut 只携带接收端已听见的临时流 id。上行二进制为大端 uint32 grant、服务端估计毫秒低 32 位和至多 200 字节 Opus，下行用 uint8 匿名流 id 和 uint8 增益替换 grant。两端使用校时差过滤迟到帧。发送时逐包复核最新已提交权限，撤权立即停转，并通知接收端清空已排队声音。在途包和音频设备已渲染的声音无法追回。时钟停滞超过一秒、服务暂停、凭据过期都拒绝转发。心跳不续房。

NAN_VOICE_KBPS 默认 0 关闭，启用范围 128–100000，按每份上行长度加 96 字节估算复制开销，全站 200 ms 突发。NAN_VOICE_TALKERS 每房 1–12 默认 3，活动窗口 180 ms。NAN_VOICE_ROOMS 为 1–12 默认 4。每账号每分钟 24 次握手，每席每秒 55 帧及 5500 字节，允许短突发 32 帧和 3200 字节。滞后连接跳帧，持续上行越限断开，超额发言忽略并通知本人。运维按峰值发言数 × 有效听众 × 每份预算预留带宽，另留业务、ACK、重传和代理余量。预算不能替代公网账单监控。故障时将预算置零并在空闲维护窗口重启，保留游戏内文字。

隔离自测先构建，再执行 node --test tests/voice.test.js 和 node tests/voice-browser.js both 2200 2。后者需要 Chrome，使用临时合成音、临时库和回环站点。新游戏须覆盖最少及最多人数、发言中撤权、重新授权、旁观、旧设备、会议切换、重开、网络中断和文字旁路。

站点语音另有香港时间日、月上限 NAN_VOICE_DAY_MIB（默认 100）和 NAN_VOICE_MONTH_MIB（默认 1024）。上下行每份另计 160 字节，每连接预计 8 KiB，心跳每五秒每连接计 1 KiB。每 256 KiB 先扣后用，重启放弃未用预留。仅保存站点总量。额度不足或预留失败时以 4010 关闭语音，不自动重连。估算不涵盖游戏快照、HTTPS 业务、其他服务、恶意流量或额外重传，不能保证云套餐不超额。用 voice_budget 表核查已预留量。
