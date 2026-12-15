# 本地验收 · 2026-12-15

## 房间空闲一小时回收

在平台独立工作树、Windows、Node.js 24.13.0、SQLite WAL + FULL 下运行。平台构建与测试不需要检出 projects。使用全新的测试库，禁止指向用户或生产数据。

```powershell
$env:NAN_DB = "output/idle-$([guid]::NewGuid()).sqlite"
$env:NAN_DELIVERY = '0'
$env:NAN_RUNNER = 'local'
npm run build
npm run contracts
node --test tests/idle.test.js
npm run test:core
npm test
node tests/room-load.js
```

- 构建、35 个接口契约和漂移检查通过。核心回归 23/23，全量回归 36/36，均无跳过。按 CI 流程在本地组装运行包，53 项 SHA-256 校验通过。精简锁文件离线安装后，独立宿主加载 009.sql，回环地址 /health 返回 HTTP 200。
- [6 组宿主测试](../tests/idle.test.js)使用临时文件、可控 Date、真实 HTTP、WebSocket 与隔离规则进程。覆盖 3,599,999 和 3,600,000 毫秒、临界聊天、空房和结算房、带座长局、在途动作、重复命令、掉线重连、转让和离线席位、008 升级宽限、停机、时钟与机器人、存档、分数和单游戏空闲切换。两款测试规则由平台测试生成。启动时自动回收可用单独的批量脚本复核。
- [负载脚本](../tests/room-load.js)在一次性文件库构造 2,048 个房间，每间一名成员、一条消息、一条待处理邀请，半数有一场含机器人任务的对局。1,024 间到期，另 1,024 间保留。每轮 32 个满批和一次收尾检查，批间让出事件循环。成员通知查库，未模拟大量真实网络连接和重型规则计算。脚本同时检查执行计划、外键和完整性。

| 本机实测，单位为毫秒 | 第 1 轮 | 第 2 轮 | 第 3 轮 |
|---|---:|---:|---:|
| 回收 1,024 间总耗时 | 118.912 | 120.249 | 117.631 |
| 单批 P95 / 最慢 | 3.885 / 6.307 | 4.343 / 5.880 | 3.559 / 6.767 |
| 回收前无到期任务，100 次平均 | 0.049 | 0.049 | 0.050 |
| 回收后无到期任务，100 次平均 | 0.045 | 0.045 | 0.048 |
| 将余下 1,024 间设为到期，重启宿主至自动清空 | 104.547 | 108.433 | 106.289 |

每轮回收前后各 100 次稳定巡检，SQLite total_changes 增量均为 0。原巡检每 15 秒按在线成员逐行更新 seen，按一直在线的 2,048 名房间成员估算，每小时可省 491,520 次行更新。该估算不等同于磁盘写入次数或生产 CPU 降幅。新逻辑会在有效操作事务中维护活动时间和索引，活跃实时输入仍有写入成本。

**浏览器复测**　按下文浏览器路径启动独立预览并打开 Chrome。在同一 CLI 会话运行 tests/browser-flow.js 和 `node_modules/.bin/playwright-cli -s=nan run-code --filename tests/browser-idle.js`。后者使用新浏览器上下文。当游戏页与房间页同时出现后，在 55 秒内只对该一次性预览库执行以下测试 SQL。应仅命中一行。等待真实巡检，核对两个页面提示、返回大厅、清除控制编号和再次创建房间。本次两个脚本均返回 success=true，errors 为空，截图在 output/playwright/expired-0.png 和 expired-1.png。

```sql
UPDATE rooms SET last_activity=CAST(unixepoch('subsec')*1000 AS INTEGER)-3600000
 WHERE host=(SELECT id FROM users WHERE login GLOB 'idle_browser_*' ORDER BY created DESC LIMIT 1)
 AND closed IS NULL AND EXISTS(SELECT 1 FROM matches WHERE room=rooms.id AND ended IS NULL);
```

上线与回退见[009 迁移说明](operations.md#房间回收与-009-迁移)。本地验收不涉及生产环境。

## 单游戏更新 · 2026-12-14

- `npm run build`、`npm run contracts`、`npm test`。34 个业务路径。tests/delivery.test.js 补充签名同步、重放拦截、发布代次、并发进房、增量资源、自动回退和双游戏隔离。`tests/updates.test.js` 覆盖签名 CLI、失败保持旧版、目标修订号、幂等、重启续清、在途动作、回执、旧链接、回退和另一桌连续操作。`tests/resources.test.js` 覆盖候选隔离、入口探针与动态封面。Chrome 缓存复测结果与下表一致。
- 独立实例 `NAN_DB=output/playwright/<新文件>.sqlite`，`node tests/preview.js` 启动。Chrome 在 14310 使用 `tests/browser-flow.js` 验证双端流程。另开干净会话运行 `tests/browser-update.js` 进入骰子局。维护端读取 plan，以同一库执行 `maintain dice 1.0.0 <revision> 9 "规则例行升级"`。检查页头截止时间、原房号、空选桌和大厅禁用。读取新 revision 后 promote 同版，卡片恢复。浏览器覆盖维护与重新开放，跨版本切换由独立接口与缓存测试覆盖。
- 线上同构数据库和媒体副本演练，7 款当前版本与 3 个历史版本的摘要、资源、规则开局和恢复投影通过，外键与完整性正常。未逐款实玩所有规则分支。


基线为 Windows、Node.js 24.13、npm 锁文件、SQLite 迁移 001 至 006、API v1、Chrome 无头浏览器。测试用户与测试包只在临时或 output 下的独立数据库中。没有测试正式公网账号。

## 资源包 v1

执行 `npm run test:core`，覆盖清单格式、文件签名范围、配额、路径、损坏与缺失对象、旧版本可恢复、游戏隔离、签名、CSP、内容地址和 ETag 验证。单独执行 `npm run test:resources`。用临时专属 Chrome 配置和真实测试 HTTP 服务，直接统计 HTTP 源站收到的媒体请求，避免把浏览器缓存响应记作网络下载。

| 测试步骤 | 启动请求 | 点击后请求 |
| --- | ---: | ---: |
| 首次启动两张图片的测试包 | 1 | 1 |
| 再次进入 | 0 | 0 |
| 完全关闭浏览器后复用同一配置重开 | 0 | 0 |
| 安装新版本，仅更换按需加载图片 | 0 | 1 |
| 返回旧版本 | 0 | 0 |

首次试验中，两个不同的裸 bundle.localhost 地址导致已缓存且未改变的图像被重新传输一次。现将本地有资源包的版本域名改为 bundle.game-ID.localhost，保留版本隔离且同一游戏处于稳定站点内，重跑结果如上。实际站点、所有代理层与移动端需要在目标环境核验。

已在临时 14680/14681 服务通过一次性测试密钥安装受信规则及 170 项媒体清单。使用 3 个独立 Chrome 上下文，通过注册及邀请接口开双人桌，核对 1、3 号席和旁观、头像 0、局内 ID、暗抽隐私、拿筹码、刷新和返回。此验收使用独立数据库和独立媒体目录。生产服务、密钥和历史房间未参与。

## 自动化

运行 `npm run build`、`npm run contracts`、`npm test`。测试数以本次运行输出为准。使用 Node 测试运行器及两条独立的回环端口 14671 和 14672。集成测试主动关闭 HTTP 连接以避免重启后复用旧连接。

| 检查 | 结果 |
|---|---|
| 34 个业务路径与生成契约同步，受保护接口拒绝匿名请求 | 通过 |
| 注册、重复账号、Origin、资料、好友申请、WebSocket 刷新 | 通过 |
| 定向邀请、一次性分享、房号审批、非房主限制 | 通过 |
| 旧版本选座、已占用席位、全员准备 | 通过 |
| 重复开局、命令回执、私密选择、观众隔离、存档冲突和删除重建 | 通过，另外故意注入错误投影，确认事务回滚且无回执 |
| 关闭服务再打开同一数据库、其他设备接管、完成结算 | 通过 |
| 原房从暗牌切换到五子棋和骰子，保留聊天、隔离历史操作与存档 | 通过 |
| 大厅投稿接口移除、候选字段白名单、跨项目和同版本覆盖限制 | 通过 |
| 模拟时钟触发房主转移、退房、注销、外键与完整性 | 通过 |

## 工程隔离

`npm run test:core` 使用测试生成的临时密钥与最小规则，不读取预置游戏。验证跨 ID 签名、伪造清单、签后改动、密钥复用、网页抢占、同版覆盖均被拒绝。分别执行旧版、新版、暂停、回退，检查另一游戏的版本记录未变。将一款游戏的 4 个执行槽占满，确认第 5 次请求限流、SQLite 没有未结束的事务、另一游戏能完成计算。另测子进程异常退出、无效输出、输出上限、环境与权限。

平台集成同时提交两位玩家的选择，验证私密步不改变另一玩家视图。模拟旧库首个动作缺少 views 时重新生成投影。暂停该版本后仍能查看已提交快照，动作拒绝且可恢复。同一版客户端资产按摘要托管。

平台与三个独立游戏各自打包后，在新目录离线安装锁文件依赖、构建、测试。三个游戏重新构建的 SHA-256 均与批准的预置快照一致。Skill 的新工程、发布包检查、错误项目 ID 拒绝和自动校验通过。单独打开解压后的暗牌工程，不连接平台即可切换双方和观众，完成第一轮揭示。

这些检查覆盖约定中的关键行为。没有穷举全部输入组合，也没有进行安全渗透、并发容量或真实断电测试。

## 浏览器路径

使用临时项目库 `output/playwright/preview-v2.sqlite`，只绑定 127.0.0.1 的端口 14310、14311。需要本机 Chrome。两窗口使用相同、尚不存在的测试文件。若示例路径已存在，为两个窗口换一个新路径。不要使用已有数据库。

```powershell
$env:NAN_DB = 'output/playwright/preview-v2.sqlite'
if (Test-Path -LiteralPath $env:NAN_DB) { throw '请换一个全新的验收路径' }
node tests/preview.js
```

另一个 PowerShell 窗口在同一项目目录运行。登录前后确认大厅只有游戏大厅、我的房间与好友三个导航项，旧地址 #dev 回到大厅。

```powershell
$env:NAN_DB = 'output/playwright/preview-v2.sqlite'
node_modules/.bin/playwright-cli -s=nan open http://127.0.0.1:14310 --browser chrome
node_modules/.bin/playwright-cli -s=nan run-code --filename tests/browser-flow.js
node_modules/.bin/playwright-cli -s=nan close
Remove-Item Env:NAN_DB
```

双浏览器上下文分别按电脑与手机宽度完成注册、分享链接、入房、选座、准备、进入独立页面。第一人先选牌，刷新恢复选择，再模拟离线。第二人揭示后第一人重新联网，成功同步到下一轮。房主返回、中止、切换骰子桌、单人掷骰并结算成功。未记录浏览器脚本异常。

复用模板的网页项目通过 GitHub PR 交付，按维护手册在隔离库中暂存、预检和开放。另用 Skill 从空目录生成 trial-score，在隔离库绑定测试公钥、暂存签名包、预检和开放。用 tests/browser-signed.js 完成三分计分桌开局、点击、刷新恢复、继续计分和结算。原预览库用 tools/check-upgrade.js 创建新副本并迁移，保留骰子局窗口 8，观众和玩家投影有效，完整性与外键检查通过。常用维护命令见 [运维手册](operations.md)。

本页记录隔离实例的验收范围。公网部署、真实移动设备、多地区连接与长期容量分别验收，单机试玩不能替代平台联机验收。
