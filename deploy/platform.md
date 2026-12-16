# 部署平台的主机端

日常操作见[部署平台](../docs/delivery.md#部署平台)。当前安装面向 Ubuntu、systemd、Nginx、Python 3.10+、发行版维护的 python3-jwt 和 python3-cryptography。只维护桌游站点。站点路径、域名、服务、账号与仓库数字身份固定在主机端。迁移时先独立审核这些值。

## 初次安装与升级

从已审核的平台提交独立安装，禁止从游戏包或在线请求执行安装命令。

1. 运行 `python3 -B deploy/test_platform.py`。核实运行包、当前版本的 SHA256SUMS、备份目录、更新锁、系统账号及单元。已有站点使用 /opt/nan-table/current、/var/lib/nan-table/live/table.sqlite、/var/backups/nan-table。当前版本和依赖须由 root 持有，nantable 只能读取。
2. 将 platform_gate.py 和 platform_release.py 安装到 /opt/nan-platform-gate，目录 0755、脚本 0644，均为 root 所有。脚本不在平台包内。将 nan-platform.socket 和 nan-platform@.service 安装到 /etc/systemd/system，执行 systemd-analyze verify、systemctl daemon-reload、systemctl enable --now nan-platform.socket。只开放本机 www-data 可写的 Unix socket。
3. 备份桌游 Nginx 配置。在 http 级定义 `limit_req_zone $binary_remote_addr zone=nan_platform:1m rate=6r/m;`。仅在大厅 HTTPS server 中 include 由 root 持有的 platform-location.conf。通过 nginx -t 再平滑 reload。禁止在游戏域名、HTTP 或其他网站添加此入口。不得记录授权头。先验证无凭据请求被拒绝，再由所有者发起 preview。
4. 接收子进程降权到 nobody。签名从 GitHub 固定发行方公钥验证。主机复核短时凭据、发起人、构建结果、摘要及主线，按运行号一次性消费，串行处理请求。主机需要出站 HTTPS 访问 GitHub Actions OIDC、GitHub 公共 API。限流或无法确认时停止。无须仓库部署密钥或自托管 runner。
5. 核查 `journalctl -u 'nan-platform@*' --since '15 minutes ago'`、`readlink -f /opt/nan-table/current` 和 `systemctl is-active nan-table nan-table-poll.timer nan-table-queue.timer nan-table-wake.path`。403 核对身份、主线、时钟和签名，409 核对运行号、并发、主线变化、活动房间、兼容性和预检结果。若入口更新异常，恢复原 Nginx 配置并校验后 reload，停用 socket。停用前确认没有正在切换的任务。

## 切换与回退

主机持有游戏更新锁，在私有网络和数据库副本验证候选启动。只有包内文件集合、迁移和依赖清单不变时才能走按钮。使用当前版本相同锁文件的独立依赖副本，绝不执行安装脚本。正式切换先备份游戏媒体、暂停自动唤醒与定时器，桌游服务正常停止后再核对活动状态、备份 SQLite 和检查外键。切换 current 后核对健康、静态文件、游戏目录和当前发布摘要，最后恢复原有定时器。空闲检查与停服之间新建的房间会使切换中止并重新启动旧服务。

健康验收失败时回到原链接并启动旧版本。保留原数据库，避免用旧备份覆盖玩家新动作。备份目录 platform-前十二位提交号-随机后缀 内的 previous 标识旧版本，final.sqlite 和 table.sqlite.assets 用于人工恢复。若机器在切换中掉电，先暂停更新器和新写入，核实 previous 和当前链接、旧包文件及数据库兼容性，维护窗口内原子指回旧版本并启动，复核健康与定时器。涉及数据回滚须另行批准。定期核对磁盘容量，按站点备份策略保留回退版本。
