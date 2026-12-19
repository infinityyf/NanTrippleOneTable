# 平台 HTTP 接口索引

由 npm run contracts 生成，请修改 server/schema.js 中的源契约。请求基址为 /api/v1/。参数必填，带 ? 的可选。完整类型见 [OpenAPI](openapi.json)，使用约定见 [接入手册](integration.md)。

| 方法 | 路径 | 权限 | 说明 | 输入字段 | 成功返回 |
|---|---|---|---|---|---|
| POST | feedback | member | 提交文字反馈，重复提交沿用原编号 | commandId, category, text, matchId?, roomId? | number |
| POST | feedback/images | member | 提交反馈与一至两个 JPEG 附件，每个不超过 256 KiB，短片使用 4×4 帧图 | commandId, category, text, matchId?, roomId?, pictures, motionMs? | number |
| POST | logs/query | signed | 按运维或游戏只读 Ed25519 签名分页查询脱敏服务日志 | role, gameId?, query?, issuedAt, nonce, signature | entries, nextCursor, hasMore, truncated, serverTime |
| POST | logs/client | member | 已登录宿主或游戏 iframe 上报客户端诊断日志 | source, matchId?, route?, entries | ok, accepted, dropped |
| POST | games/sync | publisher | 项目签名请求 check/status，独立审批签名 notify 仅唤醒单游戏队列 | gameId, action, issuedAt, signature | gameId, pending, state, target, updated, detail |
| GET | games/status | optional | 已发布游戏的运行状态与维护截止时间 | 无 | games |
| GET | state | optional | 当前用户、目录、好友、房间和历史的统一快照 | 无 | me, games, gameCounts, room, expiredRoomId?, resumable?, pendingRoom?, friends, invitations, history |
| POST | register | public | 注册并签发当前浏览器会话 | login, password, name | ok |
| POST | login | public | 登录并替换本浏览器会话 | login, password | ok |
| POST | logout | member | 注销本次或全部登录 | all? | ok |
| POST | account/presence | member | 设置账号对外显示在线或离线 | presence | ok |
| POST | profile | member | 更新统一昵称与头像 | name, avatar, photo? | ok |
| POST | friends/request | member | 通过账号、同房成员或当前对局席位申请好友 | login 或 roomId, userId 或 matchId, seat, playerId | ok |
| POST | friends/accept | member | 接受好友申请 | userId 或 matchId, seat, playerId | ok |
| POST | friends/remove | member | 解除好友或拒绝申请 | userId 或 matchId, seat, playerId | ok |
| POST | matches/people | member | 宿主查看本局真人和好友状态 | matchId | players |
| POST | matches/time | member | 记录控制设备前台游玩时间 | matchId, controller, event | ok |
| POST | account/time | member | 个人累计和分游戏时长（毫秒） | 无 | ms, games |
| POST | rooms/create | member | 新建好友房，可预选游戏。Prefer 请求头可选取建房后的房间快照 | fromRoomId?, game? | roomId, code, room? |
| POST | rooms/apply | member | 凭房号或已确认好友申请加入 | code, fromRoomId? 或 friendId, fromRoomId? | ok |
| POST | rooms/resume | member | 返回本人仍在进行的对局，恢复原席位与控制权 | fromRoomId?, matchId | controller |
| POST | rooms/cancel | member | 撤回本人入房申请 | roomId, expires | ok |
| POST | rooms/review | host | 处理入房申请 | roomId, userId, allow | ok |
| POST | rooms/invite | member | 发送好友邀请或创建分享链接 | roomId, target?, uses? | id, token, expires |
| POST | invites/preview | member | 预览有效邀请 | inviteId 或 token | roomId, code, sender, count, game, expires |
| POST | invites/accept | member | 兑换邀请进入或切换房间 | fromRoomId?, inviteId 或 fromRoomId?, token | ok |
| POST | invites/revoke | member | 撤销或拒绝邀请 | inviteId | ok |
| POST | rooms/select | host | 保留真人座位并移除机器人，局中换游戏须确认当前局号 | roomId, revision, game, abortMatchId? | ok |
| POST | rooms/seat | member | 选择空位或切换为旁观 | roomId, revision, seat | ok, update? |
| POST | rooms/bot | member | 在指定空席加入或移除机器人 | roomId, revision, seat, add | ok, update? |
| POST | rooms/ready | member | 兼容旧版，入座自动就绪，此请求不改变状态 | roomId, revision, ready | ok |
| POST | rooms/chat | member | 发送同房短消息 | roomId, text | ok, update? |
| POST | rooms/transfer | host | 转移房主 | roomId, revision, userId | ok |
| POST | rooms/leave | member | 退出房间，未结束的对局保留本人席位 | roomId, revision | ok |
| POST | rooms/close | host | 解散等待室 | roomId, revision | ok |
| POST | rooms/start | host | 创建对局，已入座房主可显式请求领取本席空闲控制权 | roomId, revision | matchId, controller? |
| POST | matches/abort | host | 中止本房当前对局 | matchId | ok |
| POST | matches/claim | member | 取得本席控制权，自动进入仅可领取未被控制的座位 | matchId, ifFree? | controller |
| POST | matches/view | member | 按访问者权限恢复个人视图 | matchId, controller? | matchId, roomId, gameId, version, game, window, me, players, hostSeat, status, canAct, data, results |
| POST | matches/act | player | 提交局内动作，同命令 ID 幂等 | matchId, controller, commandId, window, action | commandId, window, finished |
| POST | matches/receipt | player | 查询本人动作回执 | matchId, commandId | commandId, window, finished |
| POST | saves/read | player | 读取本人当前游戏存档 | matchId, slot | revision, data, updated |
| POST | saves/write | player | 按修订号写入本人存档 | matchId, controller, slot, revision, data | revision, data, updated |
| POST | saves/list | player | 列出本游戏的存档槽 | matchId | slots |
| POST | saves/delete | player | 按修订号删除本游戏的存档槽 | matchId, controller, slot, revision | ok |
