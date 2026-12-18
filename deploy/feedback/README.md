# 玩家反馈与飞书归档

## 边界

网站默认关闭反馈。启用后，大厅、房间、游戏加载页和对局由宿主显示同一个可拖动的按钮。未登录时引导登录。仅上传用户选中的图片。游戏、SDK 和 iframe 不接触归档凭据或上传通道。弹窗不暂停游戏。

宿主按当前登录会话检查房间或对局，查出游戏 ID 和版本。设备只取粗粒度的系统和浏览器类别，玩家代号与局内身份分离。归档包含玩家提供的文字、截图、代号、设备类型、时间、页面、游戏、版本及可选对局编号。群卡片包含文字与记录链接。仅将可信处理人员加入群和表格，需提醒玩家不要在反馈中泄露隐私。反馈内容不能当成命令、授权或游戏状态。

宿主只在首条请求时启动反馈线程。该线程处理有界表单、校验 JPEG 结构，向专用 SQLite 队列写入反馈和附件。消息和所有附件在同一事务提交后才返回编号。图片从不进入平台业务库、公开目录、日志或游戏资源。队列和主库的文件、表及锁相互独立。队列文件不能指向 `NAN_DB`。

独立服务只读写反馈队列，按顺序执行图片解码重编码、上传素材、创建表格记录和发群卡片。发送每张图片后记录文件令牌。表格写入完成即清掉队列中的图片。群通知失败时只补通知。成功记录在本机保存 30 天，待投递记录保留到确认，表格与群内记录另按团队数据保留策略管理。SQLite 可能复用文件内空页，清除记录不代表物理文件立刻缩小。

## 正式接入顺序

1. 在飞书开放平台建独立企业自建应用，启用机器人。申请应用身份发消息、读取所在群基本信息（仅定位群 ID 时需要）、目标多维表格的建表、读取字段、查询和新增记录及上传文档素材所需权限。不要赋予聊天历史、平台部署、GitHub 或游戏签发权限。发布可用版本，把机器人加到仅供处理反馈的群。
2. 由管理员提供一份独立空白多维表格，将该应用加为可编辑协作者。取 `https://租户.feishu.cn/base/应用表格标识` 形式的真实 Base 链接，知识库链接需先取得实际 Base。只需准备容器，数据表和列由程序创建。
3. 安装独立的 Node 24.13 或更高版本、Python 3 与受维护的 Pillow（本地验证使用 12.2.0）。将本目录的 `service.mjs`、`feishu.mjs`、`image.py` 和 `server/feedback-store.js` 按仓库相对路径单独安装到 `/opt/nan-feedback`。程序与解释器由管理员所有，服务账号不可修改。归档器无需 npm 依赖或网站目录。服务文件单独安装，不随网站运行包启用。
4. 建立专用服务账号 `nanfeedback` 和私有目录 `/var/lib/nan-feedback`。仅网站服务和归档服务可读写该目录及其 SQLite、WAL、SHM 文件，采用共享组、setgid 和默认 ACL，核对两种身份轮流新建文件时的权限。配置独立磁盘配额并为队列及 WAL 留足余量。`/etc/nan-feedback` 仅管理员可进入，环境文件 0600，不放入仓库或日志。
5. 网站和归档器共用下列 `budget.env` 内容。先只让归档器读取，待验证后再给网站配置。不要向网站进程注入飞书凭据。

```ini
NAN_FEEDBACK_DB=/var/lib/nan-feedback/inbox.sqlite
NAN_FEEDBACK_DAY_MIB=50
NAN_FEEDBACK_MONTH_MIB=1024
```

6. 仅在归档器的 `feishu.env` 中配置 `NAN_FEEDBACK_APP_ID`、`NAN_FEEDBACK_APP_SECRET`、`NAN_FEEDBACK_BASE_URL`。以归档身份加载配置后，从 `/opt/nan-feedback` 运行 `node deploy/feedback/service.mjs find-chat`。它分页检查机器人所在群，仅在唯一匹配「南桌游社 · 玩家反馈」时输出 `NAN_FEEDBACK_CHAT_ID`。人工核对后将固定的 `oc_` ID 放入归档器环境。生产投递不动态按名字选择群。使用虚拟环境时将 `NAN_FEEDBACK_PYTHON` 设为其解释器绝对路径。
7. `node deploy/feedback/service.mjs prepare` 会在指定 Base 自动创建「南桌游社反馈」数据表、全部反馈视图及 14 列，或校验同名表的列。不会发消息、覆盖已有列或重置处理状态。默认状态为待处理。重命名、删除表或改变字段类型前先停止归档并处理在途记录。
8. 核对 `nan-feedback.service` 中的路径与资源限制，安装并启动一个实例。`node deploy/feedback/service.mjs status` 只输出总数、待处理数、失败数及待转图片字节数。没有公网监听器。安排平台走正常的空闲升级和配置流程。主机先更新已审核的 `platform_release.py`，并使用 `/etc/systemd/system/nan-table.service.d/50-feedback.conf` 为网站加载 `budget.env` 和队列的读写权限。页面检查按该文件是否存在精确匹配反馈标记，停用时同步移除该文件。启用前先用独立测试表、测试群和合成信息验证完整链路，检查按游戏筛选、附件可读性和群内链接权限。

## 流量、容量和恢复

- 每条至多 500 个代码单元。原图在本地限制 8 MiB，压缩为最多两张 1280 像素长边、各 256 KiB 的 JPEG。服务端只允许有明确长度的请求，同时最多处理 5 条，其中图片最多 2 条。读请求限时 20 秒。高负载时拒绝图片，文字可以继续。
- 每账号一分钟一次，每滚动 24 小时至多 5 条。每账号每分钟至多 8 次请求，直连来源每分钟至多 90 次。代理还应按可信客户端 IP 限速和限制并发。只在大厅站点 `/api/v1/feedback/images` 设置请求上限 520 KiB，文字 `/api/v1/feedback` 为 8 KiB。禁用请求体日志、缓存，避免无界代理缓冲。不要放宽其他接口或信任任意转发头。
- 上传和转发分别占站点图片日、月预算的一半。每次先预留包含 multipart 边界的请求体，失败或重启不退费。单账号每日入站另限 3 MiB。按香港日历重置。预算不含到达代理的被拒流量、协议、文字及网络重传，应继续监测云流量账单。
- 最多 1000 条在途，图片总量最多 100 MiB。图片超限可移除截图后提交文字。队列满则明确拒收，绝不覆盖旧记录。归档单次仅处理一条，图片出站约 128 KiB/s。系统负载过高暂停领取。解码失败的截图会被过滤并在附件说明中标注，解释器故障则保留附件重试。
- 失败从 30 秒退避至 1 小时。任务租约 5 分钟，进程中断后可重新领取。绑定目的地后不自动转投其他群或表。创建记录用 UUID v4 作为 client_token，未知结果先按归档键查找。飞书发消息的 uuid 去重窗口为 1 小时，超出窗口后补发仍可能出现重复卡片，可按反馈编号核对。上传成功但未取得令牌时重试可能产生孤立素材。
- 监控队列积压、磁盘、服务退出和错误码。`schema` 核对表字段，`destination` 核对原应用、表格和群，`budget` 等待额度恢复，`image-worker` 核对 Python 和 Pillow。撤回时先取消网站的反馈配置，按平台维护流程生效，再处理在途队列，停止独立服务。不要删除队列或更换身份来重放。

## 隔离验收

根目录运行 `npm run build`、`npm run contracts`、`npm test` 和 `node tests/feedback-browser.js`。在测试环境设置 `NAN_FEEDBACK_PYTHON` 以覆盖真实 JPEG 重编码。自动测试只使用合成游戏和模拟飞书接口，无需生产凭据。真实租户权限与公网性能需在启用前另验。

飞书官方接口见[建表](https://open.feishu.cn/document/server-docs/docs/bitable-v1/app-table/create)、[上传素材](https://open.feishu.cn/document/server-docs/docs/drive-v1/media/upload_all)、[新增记录](https://open.feishu.cn/document/server-docs/docs/bitable-v1/app-table-record/create)、[查找记录](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/reference/bitable-v1/app-table-record/search)和[发消息](https://open.feishu.cn/document/server-docs/im-v1/message/create)。

## 群主手动发起 Codex 修复（可选）

新卡片和多维表格的「手动修复」链接打开同一个 HTTPS 页面。打开链接不改变记录。群主首次使用设备时在页面请求飞书私聊验证码，输入后核对编号、工程、内容和截图，点「确认修复这一条」。验证码五分钟有效，设备验证最长三十天，服务重启需重新验证。仅允许预先绑定且仍是指定群群主的 Open ID。群主变更时先停用接收程序和服务，人工复核后再重新绑定。

只有确认提交能创建任务。归档新反馈、编辑状态、预览链接或刷新页面都不会创建任务。服务按归档键查找唯一记录，核对反馈编号和记录 ID。确认绑定版本、工程、设备、类别、文字及附件，内容变化需重新核对。认领前再验一次。反馈内容是待分析的数据，不赋予发布权限。

- 手动确认后，表格状态改为「修复中」。仅向已配置的电脑提供被选中的条目，不传玩家代号、对局和归档键。电脑每 15 秒检查已确认的队列，按顺序领取，离线排队最长 24 小时。发出后不重复派发。运行超时或失联三小时后标记「修复失败」。
- 接收程序使用指定对话 ID 和 `codex exec resume`，保留工作区沙箱。只做本地修复和验证，不能推送、签发或部署。只有同一对话的运行正常结束，报告成功并给出验证说明才回写「修复完成」。其余回写「修复失败」。写回遇到网络故障只重试写回。确认失败后可再手动发起，完成后不重复派发。
- 服务端单独使用 `nan-feedback-repair.service` 和独立 SQLite。先在 Nginx 的 `http` 块引入 `repair-limit.conf`，为修复入口单独定义 `nan_feedback_repair` 限流区。再将 `repair-location.conf` 仅引入大厅 HTTPS 虚拟主机。执行 `nginx -t` 通过后平滑加载，禁止记录请求、授权信息和页面链接。安装 `repair.mjs`、`repair-page.mjs` 和新版 `feishu.mjs`。原应用还需读取群主、发私聊、更新记录及下载本表截图的权限。在原表创建类型 15 的「手动修复」列。既有记录按归档键核对后仅补链接，无需重发通知。
- 在受保护的 `/etc/nan-feedback/links.env` 配置 NAN_REPAIR_ORIGIN（HTTPS 来源，不带路径）和随机 NAN_REPAIR_LINK_KEY，供两个服务使用。修复服务额外从独立的 `repair.env` 读取 NAN_REPAIR_OWNER 和 NAN_REPAIR_WORKER_TOKEN。两项密钥独立生成，各 32 随机字节转为十六进制。仅归档服务读取原来的 budget.env。关闭修复服务并撤掉归档服务的 links.env 引用可停用入口，保留原反馈。
- 在接收电脑上将 `repair-desk.ps1`、`repair-desk.mjs` 和 `repair-output.json` 安装到当前用户的受保护目录。旁边的 `desk.json` 仅保存 origin、root（网站 Git 根目录）、thread（固定对话 UUID）。使用 Windows 当前用户的 DPAPI 加密工作令牌，存放到同目录的 worker.key。用当前用户的普通交互登录权限运行 PowerShell 脚本，禁止多实例。桌面端没有飞书密钥，云端无 Codex 登录信息和命令执行接口。停用时先停止本机接收程序，再撤销工作令牌。
