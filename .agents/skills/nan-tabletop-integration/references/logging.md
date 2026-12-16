# 子游戏通用日志规范 · v1

平台通过 `discovery.logs`（`format: 1`）提供统一的子游戏双端日志框架。子游戏将本工程内的 `sdk/log.js`（与 `sdk/client.js`）打包进自己的产物即可使用，无需外部依赖，也不破坏沙箱 CSP 与单游戏隔离边界。

## 1. 浏览器侧（iframe 客户端）

```js
import { connect } from './sdk/client.js'
import { createGameLogger } from './sdk/log.js'
import host from '/config.js'

const sdk = connect({ host, onView })
const log = createGameLogger({ sdk, captureGlobal: true })

log.info('ui_mounted', { mode: 'compact' }) // 默认仅本地控制台与环形缓冲
log.warn('asset_fallback', '资源降级绘制', { asset: 'board' }) // 上报平台
log.error('render_failed', err, { phase: 'play' }) // 上报平台
```

- 默认仅 `warn` / `error` 经 `MessageChannel` 上报宿主并写入平台日志（`cat: 'client'`、`scope: 'game'`）；`debug` / `info` 仅保留在浏览器控制台与本地环形缓冲（可通过 `log.history()` / `log.exportJsonl()` 导出）。
- 当平台运维通过 `node tools/admin.js log-level <gameId> info [minutes]` 临时开启调试追踪时，宿主会自动通过 `onLogConfig` 下发 `remoteLevel: 'info'`，无需修改或重发游戏包。
- 宿主与服务端均强制校验玩家所在对局并由服务端填充权威 `gameId` / `version`，客户端无法伪造或刷屏（默认 60 秒去重 + 限流）。
- 旧宿主不支持 `method === 'log'` 时，`sdk.log()` / `sdk.reportError()` 会静默返回 `{ ok: false }`，不会抛出未捕获异常。

## 2. 规则侧（隔离 Worker）

```js
import { createRuleLogger } from './sdk/log.js'

// Starter 模板的 runtime.js 已自动创建 log 并作为可选参数传入 setup / reduce / bot
export default {
  reduce(state, { seat, action, log }) {
    log?.info('turn_step', { seat, type: action.type })
    // ...
  },
}
```

- 规则进程严禁向 `process.stdout` 输出业务日志（`stdout` 专用于返回单行协议 JSON）。
- `createRuleLogger()` 向 `process.stderr` 输出单行 `NAN_LOG {...}\n` 结构化帧，即使规则随后崩溃或超时，崩溃前打出的日志仍可被平台保留。
- 生产环境接收 `info` / `warn` / `error`，单次调用上限 8 条，实时 `stream` 对局每分钟上限 30 条，超限自动折叠为一条 `rule_log_dropped` 告警；`debug` 仅在本地 `preview.js` 生效，单元测试（`NODE_TEST_CONTEXT`）默认静默。

## 3. 隐私与安全底线

- 严禁在任何日志的 `message`、`detail`、`meta` 或 `console.error` 中打印完整 `state`、未公开手牌、私密视图 `views`、口令、Cookie 或令牌。
- 框架已内置敏感键名自动脱敏（如 `password`、`token`、`state`、`views`、`hand`、`cards` 等），但开发者仍须对日志内容负责。

## 4. 拉取本游戏线上日志

持有运维通过 `node tools/admin.js log-bind <gameId> <public.pem>` 绑定的只读日志私钥（或已绑定的 `publisher_keys` 私钥）后，可在本地运行平台 CLI：

```sh
npm run logs -- pull --origin https://play.example.com --role game --game <gameId> --key ./log-private.pem --level warn,error
npm run logs -- tail --origin https://play.example.com --role game --game <gameId> --key ./log-private.pem
```
