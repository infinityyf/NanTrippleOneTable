# 飞书平台上线助手

独立部署工具。原 nan-feishu-notify 仍然只读。上线助手通过飞书企业自建应用的长连接收取卡片事件，不监听公网端口。与网站进程、游戏签名器、数据库和主机校验器分离。安装此服务本身不切换网站版本。

## 操作

- 服务每 90 秒查一次当前 main 上最新的 Platform 主线构建。必须成功，且有唯一、有效的 platform 包。当前 main 只有游戏构建时，可在 Platform 的 main 上单独构建平台。无合格构建不发上线卡片。
- 初次初始化只登记固定管理员本人。点击群卡片的「管理名单」，管理员将在私聊收到当前群成员的名单。核对姓名和 Open ID 尾号，点授权或移除。每次修改后须重开名单，10 分钟失效。不能按昵称授权。重启不重置名单，换群、换应用或换管理员需要人工重新初始化独立数据库。
- 点击「空闲上线」或「重连上线」即批准卡片绑定的这一份构建。先执行 preview，成功后复核当前主线、运行次数、制品编号及 SHA-256、用户权限和群成员身份，再发起同版 idle 或 reconnect。idle 在存在未关闭房间时停止。reconnect 会短暂断开连接，保留房间和对局。已发出的工作流不会被之后的撤权自动撤销。离群期间不能部署，如不打算允许重新入群后恢复资格，请在离群前移除其权限。
- 只有新应用发出的原卡片有效。群卡片有效期 7 天，新的构建或演练切换到正式将使旧按钮失效。每次点击都复查身份和成员关系。正式上线结果由原开发通知工作流报告，主机校验和自动回退沿用 [原规则](../platform.md)。此功能不改变游戏发布或维护排期。
- GitHub 的发起者仍是仓库所有者。实际飞书操作者、操作和运行号在独立 SQLite 审计表保留 90 天。被授权者可以按两种模式触发正式部署，请谨慎维护名单。

## 配置

1. 由维护者单独安装已审核的此目录。在 Linux 上将 package.json、package-lock.json 及五个 mjs 文件安装至 /opt/nan-feishu-deploy，以非特权身份执行 npm ci --omit=dev --ignore-scripts，再由 root 接管程序与依赖的所有权。要求 Node 22.23.2 或更高且可用 node:sqlite。不要将任何环境文件、密钥、游戏包或网站运行目录放入程序包。将单元安装至 /etc/systemd/system 并执行 systemd-analyze verify 和 systemctl daemon-reload。
2. 在飞书开发者后台创建企业自建应用、添加机器人。只需要以应用身份发消息、查看群信息和群成员。使用仅限本组织的应用。将 FEISHU_APP_ID 和 FEISHU_APP_SECRET 设置在 /etc/nan-feishu-deploy/app.env。该目录仅 root 可进入，所有环境文件为 root 所有、权限 0600，每行一个变量。
3. 启动单元，默认 connect 只监听、无部署和发消息能力。在「事件与回调」里的「回调配置」使用长连接，添加新版 card.action.trigger，发布应用并将其加入目标群。不订阅聊天消息。用此环境执行 node service.mjs groups，只查看名称为「南桌游社 · 开发通知」的群编号和群主编号。人工确认对应的群与管理人，不按群名自动授权。
4. 在 settings.env 固定 FEISHU_CHAT_ID 和 FEISHU_OWNER_OPEN_ID。管理员必须是本应用的 Open ID。由所有者为 infinityyf/NanTrippleOneTable 单仓库创建短期细粒度令牌，Contents 只读、Actions 读写，设置为 github.env 中的 NAN_DEPLOY_TOKEN。此凭证可发起仓库工作流，不能给群成员或放入 CI 产物。到期前轮换。原 GitHub 部署工作流仍核查所有者、main 和首次运行，保留主机 OIDC 校验。新增可选 pin 输入，手工部署留空。
5. 设置 BRIDGE_COMMAND=check 并重启，检查只读访问。改为 BRIDGE_COMMAND=run，保持 NAN_FEISHU_LIVE=no 重启，验证演练卡片及管理员私聊。确认后才设 NAN_FEISHU_LIVE=yes 并重启，随后可启用开机启动。演练卡片不能转为正式按钮。不要用真实上线做连通性测试。

## 故障与停用

查看 systemctl status nan-feishu-deploy 和该单元的 journal。日志不打印请求或凭证。工作流返回未知、超时或服务中断时保留单次部署锁，不自动重发。停用先停止单元，核实 GitHub 和主机记录后再处理锁。在同一服务环境和状态目录执行 node service.mjs status 查看记录，核对后才使用 node service.mjs unlock 加精确指纹。resend 可废止当前消息并重新生成符合条件的群卡片。勿删除状态目录来解锁。停用只需停止本单元并撤销专用凭据，不影响原有通知和网站服务。
