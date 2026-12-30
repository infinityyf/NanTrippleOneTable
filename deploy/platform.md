# 部署平台的主机端

日常操作见[部署平台](../docs/delivery.md#部署平台)。当前安装面向 Ubuntu、systemd、Nginx、Python 3.10+、发行版维护的 python3-jwt 和 python3-cryptography。只维护桌游站点。站点路径、域名、服务、账号与仓库数字身份固定在主机端。迁移时先独立审核这些值。

## 初次安装与升级

从已审核的平台提交独立安装，禁止从游戏包或在线请求执行安装命令。

1. 运行 `python3 -B deploy/test_platform.py`。核实运行包、当前版本的 SHA256SUMS、备份目录、更新锁、系统账号及单元。已有站点使用 /opt/nan-table/current、/var/lib/nan-table/live/table.sqlite、/var/backups/nan-table。当前版本和依赖须由 root 持有，nantable 只能读取。
2. 将 platform_gate.py 和 platform_release.py 安装到 /opt/nan-platform-gate，目录 0755、脚本 0644，均为 root 所有。脚本不在平台包内。将 nan-platform.socket 和 nan-platform@.service 安装到 /etc/systemd/system，执行 systemd-analyze verify、systemctl daemon-reload、systemctl enable --now nan-platform.socket。只开放本机 www-data 可写的 Unix socket。
3. 备份桌游 Nginx 配置。在 http 级定义 `limit_req_zone $binary_remote_addr zone=nan_platform:1m rate=6r/m;`。仅在大厅 HTTPS server 中 include 由 root 持有的 platform-location.conf。通过 nginx -t 再平滑 reload。禁止在游戏域名、HTTP 或其他网站添加此入口。不得记录授权头。先验证无凭据请求被拒绝，再由所有者发起 preview。
4. 接收子进程降权到 nobody。签名从 GitHub 固定发行方公钥验证。主机复核短时凭据、发起人、构建结果、摘要及主线，按运行号一次性消费，串行处理请求。主机需要出站 HTTPS 访问 GitHub Actions OIDC、GitHub 公共 API。限流或无法确认时停止。无须仓库部署密钥或自托管 runner。
5. 核查 `journalctl -u 'nan-platform@*' --since '15 minutes ago'`、`readlink -f /opt/nan-table/current` 和 `systemctl is-active nan-table nan-table-poll.timer nan-table-queue.timer nan-table-wake.path`。403 核对身份、主线、时钟和签名，409 核对运行号、并发、主线变化、活动房间、兼容性和预检结果。若入口更新异常，恢复原 Nginx 配置并校验后 reload，停用 socket。停用前确认没有正在切换的任务。

## 跨提交复用构建

主机根据已安装版本的 `SHA256SUMS` 确定随包发布的文档、工具等文件。新包仍需通过 `compatible` 的完整文件集校验，不能自己指定比对范围。对不同提交，校验器比较 `web/`、`server/`、`sdk/`、`migrations/` 整棵 Git 树和生产清单中的其他源码。生成的 `dist/` 由前端、依赖和打包输入覆盖。其他输入包括 npm 清单与锁文件、构建配置、`tools/build.js`、`tools/production.js` 和 `.github/workflows/verify.yml`。引入新的生成步骤、外部源码目录或构建配置时，先同步审核主机的输入范围。

只展开有变化且含生产输入的混合目录，比较文件模式和 Git 对象 ID。树不完整或接口不可用时停止。若 main 在请求发出后或切换前发生变化，还要确认部署工作流本身未改变。检查期间主线再次移动则重新发起。运行号、OIDC、所有者、制品摘要、空闲和回退检查仍然生效。

单独升级校验器时，先核实合并提交和测试结果，备份原 `platform_gate.py` 并记录摘要。在同一目录以 root 所有、0644 权限原子替换该文件，核对安装后摘要。每次请求由 socket 启动新进程，无需重启大厅。异常时按同样方式原子恢复备份。

## 无感上线

主线合并不会安装主机脚本。维护者先核对生产清单与备份，备份并分别核对 platform_gate.py 与 platform_release.py 的摘要，在没有请求执行时成对替换，沿用 root 所有和 0644 权限。旧宿主首次升级先执行 preview，空闲时用 idle 切换，核实 /health 包含 platformHot=true 和与 dist/handlers.cjs 一致的 platformLogic。最后更新飞书助手，先演练再启用，保留原助手专用状态库。回退时先停新版助手，检查在途任务，恢复原部署器和助手。平台如需回退仍按下节执行。

safe 要求主机签名验证和精确制品绑定。纯前端仅允许 web/index.html 和 dist 下的 app.js、app.css、icons.svg。业务热换另外允许 server 下的 lobby、people、seating、matches 四个 JS 源文件及配对的 dist/handlers.cjs。主机复核其余字节相同后原子替换 current，健康检查触发当前服务重新读取入口，逐个核对静态资源和页面。失败时指回旧版再验收。不会产生第二个常驻服务。运行期间保留本次进程用过的旧发布目录，旧页的散列路径按需从原目录读取并复核摘要。

主机用 `/play/` 加 36 个零读取当前版本的静态入口。这个路径没有合法的对局 UUID，响应只替换资源哈希路径，并按主机开关加入 `nan-feedback`。部署器仍逐字节比对整页。大厅和合法 UUID 的对局入口保留各自的内联 `nan-config`。修改页面渲染时，构建后运行 `node --test tests/platform-shell.test.js` 同时检查两类入口。仅运行 preview 无法覆盖热切换时的页面比对。

业务更新在同一个 Node 进程按未结束的 match ID 保留原处理函数和页面，新局直接使用新版。SQLite、WebSocket、语音、计时器和机器人调度共用一份。核实 /health 的 platformLogic 与制品 SHA-256 一致。两版都有对局时返回 draining，助手等 platformCanRoll 再试，不开第三版。旧局结束后巡检回收旧模块。只替换前端不占业务版本名额。重启后只加载当前版本，禁止将破坏兼容的持久化、协议或权限变更放入热换模块。

其他兼容变动在有房间或对局时返回 waiting。只有飞书助手管理自动等待，GitHub 手动触发只检查本次。/health 的 platformIdle 仅是调度提示。主机最终以 SQLite 为准，切换前通过 /opt/nan-table/.switching 临时阻止创建新房，等已进入事务的请求结束再查一次。标记在结束后移除，异常中断留下的标记五分钟后失效。等待和预检不能记为上线。

## 切换与回退

主机持有游戏更新锁，在私有网络和数据库副本验证候选启动。允许新增 server 和 sdk 目录的 JS 模块与类型声明、tools/logs.js 及对应日志命令。迁移只允许连续追加、仅新建独立 STRICT 表的简单 SQL。以 014.sql 为例，主机会自动核对原结构、迁移记录和两张新表，再用旧版启动同一副本确认能回退。无需额外审批。新增模块和迁移都走完整切换。

使用当前版本相同锁文件的独立依赖副本，绝不执行安装脚本。需重启的正式切换先备份游戏媒体、暂停自动唤醒与定时器，桌游服务正常停止后再核对活动状态、备份 SQLite 和检查外键。切换 current 后核对健康、静态文件、游戏目录和当前发布摘要，最后恢复原有定时器。传统 idle 在复检发现新房间时中止切换并重新启动旧服务。

健康验收失败时回到原链接并启动旧版本。保留原数据库，避免用旧备份覆盖玩家新动作。备份目录 platform-前十二位提交号-随机后缀 内的 previous 标识旧版本，final.sqlite 和 table.sqlite.assets 用于人工恢复。若机器在切换中掉电，先暂停更新器和新写入，核实 previous 和当前链接、旧包文件及数据库兼容性，维护窗口内原子指回旧版本并启动，复核健康与定时器。涉及数据回滚须另行批准。定期核对磁盘容量，按站点备份策略保留回退版本。
