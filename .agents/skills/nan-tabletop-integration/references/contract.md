# SDK v1 和网页接入

大厅负责账号、好友、房间、邀请、重连、控制者、回执和存档。局内页面不请求平台账号 API，不读取 Cookie、数据库或其他项目文件。玩家标识仅在游戏内稳定。静态页面从 `/config.js` 取 host，从 `/sdk/client.js` 导入 connect。外部页面内置 SDK，配置可信的大厅来源，允许对应 frame-ancestors。不要从查询串或任意 postMessage 采信来源。

```js
import host from '/config.js'
import { connect } from '/sdk/client.js'
let latest
const sdk = connect({
  host,
  onView(view) {
    latest = view
    render(view.data, view.me.seat, view.canAct && view.status === 'active')
  },
  onStatus(online) { setOffline(!online) },
})
async function submit(action) {
  if (!latest?.canAct || latest.status !== 'active') return
  const id = crypto.randomUUID()
  try {
    return await sdk.act(action, latest.window, id)
  } catch (error) {
    if (!['NETWORK', 'TIMEOUT'].includes(error.code)) throw error
    return await sdk.receipt(id)
  } finally {
    await sdk.refresh().catch(() => {})
  }
}
```

render 和 setOffline 由界面实现。提交期间锁住按钮。动作确认丢失时保留原命令号、window 和动作。NO_RECEIPT 可能仍在处理，先刷新并查询；若重试须复用原命令。STALE_WINDOW 要重新选择。CONTROL_LOST 停止提交。观众 seat 为 null。players 按实际座位排序，可能有空席。关闭页面时 sdk.close()。个人偏好存档先 read(slot)，再 write(slot,revision,data) 或 remove(slot,revision)。每人每游戏 16 槽，每槽 16 KiB，冲突时重新读取。客户端存档不能裁决胜负。

清单字段为 id、version、name、description、genre、driver、sdk，theme 可选 cubes、cards、stones。id 和 driver 匹配 `^[a-z][a-z0-9-]{1,39}$`，版本为三段数字，每段最多四位。网页 PR 的 driver 选自公共模板。静态包仅 index.html、client.js 和可选 game.css，长度上限分别为 65536、200000、60000。静态清单与页面的 JSON 包最多 512 KiB。禁用内联脚本、内联样式和外部资源。外部站清单另含固定 HTTPS entry，不带凭据、查询或片段。每个项目有单独的来源和版本化资源。与自定义游戏一样提交到网站仓库 projects/<gameId>/ 的单目录 PR。合入后 CI 生成 web.json，维护者核对并暂存。

可选 voice:1 见[语音协议](voice.md)。仅宿主采集，不能绕开受限发言或在 iframe 中请求设备。

### 房主席位

`discovery.hostSeat.format === 1` 表示支持。每次 `onView` 从 `view.hostSeat` 读取最新房主席位。正整数代表已入座的房主，旁观房主为 `null`，未升级的平台可能缺少字段。房主不一定在 1 号位。转让、离线改选和控制权交接均可能保持同一 `window`。及时关闭旧菜单，重新计算权限。

```js
const canManage = v => v.status === 'active' && v.canAct &&
  Number.isInteger(v.hostSeat) && v.hostSeat > 0 && v.me.seat === v.hostSeat
```

规则适配器从宿主输入顶层向 `setup`、`reduce` 和实时 `frame` 传递 `hostSeat`，不能从 action、客户端存档或开局缓存中推断。参考校验如下。

```js
// reduce(state, {seat, hostSeat, action}) 内
if (action.type === 'map' || action.type === 'start') {
  ensure(state.phase === 'waiting', 'LOCKED', '已经开局')
  ensure(Number.isInteger(hostSeat) && hostSeat > 0 && seat === hostSeat, 'HOST_ONLY', '仅限已入座房主')
}
```

实时批次按处理时的房主身份复核每条输入。仅向客户端提供座位号，不传递平台账号或凭证。没有入座房主时应提示转让，或在需要房主的游戏建局时明确提示先入座。机器人决策仍只读取本席视图。旧游戏可以忽略新增字段，既有签名包保持不变。
