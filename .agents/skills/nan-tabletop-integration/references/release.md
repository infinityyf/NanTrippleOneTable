# 完整游戏发布格式 1

每个工程单独维护自己的游戏 ID、package.json、锁文件、SDK 和规则契约。在独立目录运行 `npm ci`、`npm test` 和 `npm run build`。参考 [接口类型](../assets/starter/sdk/driver.d.ts) 和 [适配器](../assets/starter/runtime.js)。

- 需房主权限时按 [接口说明](contract.md) 更新 runtime.js，转发宿主顶层 `hostSeat`。本地脚手架可分别切换观察席位与模拟房主，正式身份由平台动态裁定。旧客户端字段缺失要禁用专属动作。
- 规则声明 min、max、action、view。玩家数为 1 至 12。setup 按实际升序 seats 初始化。reduce 接收本席 seat 和通过校验的 action，修改本次状态。project 为 null 观众与每席产生独立视图。仅操作输入和本局状态。随机数可使用 node:crypto。禁止文件、网络、数据库、账号访问、子进程和持久后台任务。
- 可选机器人接口需要 discovery.bots.format 为 1。规则实现 bot(view, seat) 并在 contract 声明 bot: 1。setup 接收 bots 席位数组。独立 op=bot 仅含 seats、seat 和本席 view，返回 {action} 或 {action:null}。只使用玩家可见信息，动作由普通 act 校验。测试非连续席位、首席机器人、非行动席等待和游戏结算。
- 执行端读取 globalThis.nanInput。op=setup 含 seats。op=project 另含 state。op=act 再含 seat、action。标准输出仅一个 JSON `{state,views,out}` 或 `{error:{code,message}}`。views 顺序为观众、每个真实席位。out 是空对象、`{private:true}` 或 `{scores:[...]}`。私密步骤只改本席视图。结算分按 seats 对应安全整数。局面上限 512 KiB，完整响应 2 MiB。工作进程随请求结束。
- dist/release.json 含 format=1、manifest、files、worker 和 contract。manifest 无 entry。files 为三件静态文件，worker 是单文件 ESM 源码。contract 含 min、max、action 和 view 两份 JSON Schema。整个 JSON 上限 2 MiB。可选 resources 字段见[资源规范](resources.md)，媒体文件随包分目录交付。参考 [构建脚本](../assets/starter/build.js)。宿主负责按版本运行和提交，禁止在数据库事务外自行写入平台数据。
- 版本发布后不可改写，修复也要提升 game.json 与 package.json 版本并更新锁文件。发布时旧局只继续到维护截止，由宿主统一回房。个人存档跨版本共享，按[更新清单](updates.md)在发布包顶层声明 compatibility。
- 平台维护者按项目核对 Ed25519 公钥。首次经授权可执行 `npm run keygen`，私钥仅保留在本项目签名环境。签名任务用 NAN_SIGNING_KEY 指向私钥，执行 `npm run sign`，交付 dist/release.json 与 dist/release.sig。不能改动已签名包的字节。签名只证明来源，平台需另行审核。普通网页 PR 仅可使用公开模板。
