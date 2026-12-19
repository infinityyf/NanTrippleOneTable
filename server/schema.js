import { z } from 'zod'

export const obj = z.strictObject
const str = z.string(),
  int = z.int(),
  bool = z.boolean(),
  id = z.uuid(),
  maybeId = id.nullable()
const trimmed = (n) =>
  z
    .string()
    .trim()
    .min(1)
    .max(n)
    .regex(/^[^\p{Cc}\p{Cf}]+$/u)
export const gameId = str.regex(/^[a-z][a-z0-9-]{1,39}$/)
export const version = str.regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/)
const entry = z
  .url()
  .max(500)
  .refine((value) => {
    const u = new URL(value)
    return !u.username && !u.password && !u.search && !u.hash && u.protocol === 'https:'
  }, '需要 HTTPS 固定入口')
export const manifest = obj({
  id: gameId,
  version,
  name: trimmed(24),
  description: trimmed(140),
  genre: trimmed(12),
  driver: gameId,
  theme: z.enum(['cubes', 'stones', 'cards']).optional(),
  entry: entry.optional(),
  sdk: z.literal(1),
})
export const game = manifest.extend({
  bot: z.literal(1).optional(),
  voice: z.literal(1).optional(),
  realtime: z.literal(1).optional(),
  minPlayers: int,
  maxPlayers: int,
  resourceFormat: z.literal(1).optional(),
  bundleId: str.regex(/^[0-9a-f]{32}$/).optional(),
})
export const files = obj({
  'index.html': str.min(1).max(65536),
  'client.js': str.min(1).max(200000),
  'game.css': str.max(60000).optional(),
})
const player = obj({ id, login: str, name: str, avatar: int, portrait:id.optional() })
const member = player.extend({ seat: int.nullable(), ready: bool, online: bool, away: z.literal(true).optional() })
const room = obj({
  id,
  code: str,
  host: id,
  revision: int,
  game: game.nullable(),
  matchId: maybeId,
  members: z.array(member),
  bots: z.array(obj({ seat: int, name: str, avatar: int, ready: z.literal(true) })),
  requests: z.array(player),
  invites: z.array(obj({ id, target: maybeId, expires: int, remaining: int })),
  messages: z.array(obj({ id: int, uid: id, text: str, created: int })),
})
const presence = z.enum(['online', 'offline'])
const visiblePlayer = player.extend({ online: bool, playing: obj({ id: gameId, name: str }).optional() })
const coverHash = str.regex(/^[a-f0-9]{64}$/)
const lobby = obj({
  me: visiblePlayer.extend({ presence }).nullable(),
  games: z.array(game.extend({ cover: coverHash.optional() })),
  gameCounts: z.array(obj({ id: gameId, rooms: int.nonnegative(), players: int.nonnegative() })),
  room: room.nullable(),
  expiredRoomId: id.optional(),
  resumable: z.array(obj({ matchId: id, code: str, name: str, seat: int })).optional(),
  pendingRoom: obj({ roomId: id, expires: int }).optional(),
  friends: z.array(visiblePlayer.extend({ status: z.enum(['accepted', 'incoming', 'outgoing']) })),
  invitations: z.array(obj({ id, roomId: id, code: str, sender: str, expires: int })),
  history: z.array(
    obj({ id, game: gameId, version, seat: int, score: int.nullable(), reason: str, ended: int, playedMs:int.nullable() }),
  ),
})
const actor = obj({ bot: z.literal(true).optional(), id: str, name: str, avatar: int, seat: int.nullable() })
export const view = obj({
  matchId: id,
  roomId: id,
  gameId,
  version,
  game,
  window: int,
  me: actor,
  players: z.array(actor),
  hostSeat: int.min(1).max(12).nullable(),
  status: z.enum(['active', 'finished', 'aborted']),
  canAct: bool,
  data: z.unknown(),
  results: z.array(obj({ seat: int, score: int.nullable() })),
})
const handle = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_]{3,24}$/)
const auth = { login: handle, password: z.string().min(8).max(128) }
const name = trimmed(18),
  avatar = int.min(0).max(7)
const ok = obj({ ok: z.literal(true) })
// Room deltas contain only fields visible to every current member.
const chatChange = obj({ kind: z.literal('chat'), roomId: id, previous: int.nullable(), message: room.shape.messages.element })
const seatChange = obj({ kind: z.literal('seat'), roomId: id, previous: int, revision: int, uid: id, seat: int.nullable() })
const botChange = obj({ kind: z.literal('bots'), roomId: id, previous: int, revision: int, bots: room.shape.bots })
const token = str.regex(/^[a-zA-Z0-9_-]{43}$/)
const slot = str.regex(/^[a-zA-Z0-9_-]{1,48}$/)
const roomId = { roomId: id },
  guarded = { ...roomId, revision: int }
const session = { matchId: id },
  control = { ...session, controller: id }
const tablePlayer=obj({...session,seat:int.min(1).max(12),playerId:str.regex(/^[0-9a-f]{32}$/)})
const contact=z.union([obj({userId:id}),tablePlayer])
const move = { fromRoomId: id.optional() }
const ticket = z.union([obj({ inviteId: id }), obj({ token })])
const invite = obj({ id, token: token.nullable(), expires: int })
const choice = obj({ id: gameId, version })
const cmd = obj({ ...control, commandId: id, window: int.positive(), action: z.record(str, z.unknown()) })
const commandAck = obj({ commandId: id, window: int, finished: bool })
const save = obj({ revision: int, data: z.unknown(), updated: int.nullable() })
const spec = (summary, input, output = ok, access = 'member', method = 'POST') => ({
  summary,
  input,
  output,
  access,
  method,
})
const roomEdit = (summary, input, change) => ({
  ...spec(summary, input, ok.extend({ update: change.optional() })),
  roomUpdate: true,
  prefer: 'return=representation',
})
const statusItem = obj({
  id: gameId,
  game,
  cover: coverHash.nullable(),
  mode: z.enum(['online', 'draining', 'maintenance']),
  revision: int,
  deadline: int.nullable(),
  notice: str,
})
const logLevel = z.enum(['debug', 'info', 'warn', 'error'])
const logCategory = z.enum(['system', 'http', 'ws', 'voice', 'rule', 'bot', 'room', 'delivery', 'client'])
const logFilter = obj({
  since: int.nonnegative().optional(),
  until: int.nonnegative().optional(),
  levels: z.array(logLevel).min(1).max(4).optional(),
  categories: z.array(logCategory).min(1).max(9).optional(),
  source: z.enum(['site', 'delivery']).optional(),
  gameId: gameId.optional(),
  version: version.optional(),
  matchId: id.optional(),
  code: str.regex(/^[A-Z0-9_.-]{1,64}$/).optional(),
  event: str.regex(/^[a-zA-Z0-9_.-]{1,64}$/).optional(),
  search: str.trim().min(1).max(120).optional(),
  order: z.enum(['asc', 'desc']).optional(),
  limit: int.min(1).max(200).optional(),
  cursor: str.regex(/^[A-Za-z0-9_-]{1,180}$/).optional(),
})
const logEntry = z.object({
  ts: int,
  id: str,
  level: logLevel,
  cat: logCategory,
  event: str,
  source: z.enum(['site', 'delivery']),
  scope: z.enum(['ops', 'game']).optional(),
  gameId: str.optional(),
  version: str.optional(),
  matchId: str.optional(),
  op: str.optional(),
  code: str.optional(),
  status: int.optional(),
  ms: z.number().optional(),
  reqId: str.optional(),
  userId: str.optional(),
  roomId: str.optional(),
  msg: str.optional(),
  meta: z.record(str, z.unknown()).optional(),
})
const clientDetailValue = z.union([str.max(120), z.number().finite(), bool, z.null()])
const clientLogItem = obj({
  level: z.enum(['info', 'warn', 'error']),
  kind: z.enum(['error', 'unhandledrejection', 'sdk', 'network', 'render', 'custom']),
  event: str.regex(/^[a-zA-Z0-9_.-]{1,48}$/).optional(),
  code: str.regex(/^[A-Z0-9_.-]{1,48}$/).optional(),
  message: str.trim().min(1).max(300),
  stack: str.max(1500).optional(),
  detail: z
    .record(str.regex(/^[a-zA-Z0-9_.-]{1,32}$/), clientDetailValue)
    .refine((v) => Object.keys(v).length <= 8, '最多 8 个附加字段')
    .optional(),
})
const feedback = obj({
  commandId: z.uuidv4(),
  category: z.enum(['bug', 'performance', 'idea', 'other']),
  text: str.trim().min(1).max(500).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]+$/u),
  matchId: id.optional(),
  roomId: id.optional(),
})
const feedbackAck = obj({ number: str })
export const api = {
  feedback: spec('提交文字反馈，重复提交沿用原编号', feedback, feedbackAck),
  'feedback/images': {
    ...spec('提交反馈与一至两个 JPEG 附件，每个不超过 256 KiB，短片使用 4×4 帧图', feedback.extend({
      pictures: z.array(str.meta({ format: 'binary', contentMediaType: 'image/jpeg' })).min(1).max(2),
      motionMs: str.regex(/^(?:0|[1-9][0-9]{2,3})(?:,(?:0|[1-9][0-9]{2,3}))?$/)
        .describe('依次列出每个附件的毫秒数，静态图为 0，短片为 250 至 5000，全部静态时省略').optional(),
    }), feedbackAck),
    media: 'multipart/form-data',
  },
  'logs/query': spec(
    '按运维或游戏只读 Ed25519 签名分页查询脱敏服务日志',
    obj({
      role: z.enum(['ops', 'game']),
      gameId: gameId.optional(),
      query: logFilter.optional(),
      issuedAt: int.positive(),
      nonce: id,
      signature: str.regex(/^[A-Za-z0-9+/]{86}==$/),
    }),
    obj({
      entries: z.array(logEntry),
      nextCursor: str.nullable(),
      hasMore: bool,
      truncated: bool,
      serverTime: int,
    }),
    'signed',
  ),
  'logs/client': spec(
    '已登录宿主或游戏 iframe 上报客户端诊断日志',
    obj({
      source: z.enum(['host', 'game']),
      matchId: id.optional(),
      route: str.max(120).optional(),
      entries: z.array(clientLogItem).min(1).max(8),
    }),
    obj({ ok: z.literal(true), accepted: int, dropped: int }),
    'member',
  ),
  'games/sync': spec(
    '项目签名请求 check/status，独立审批签名 notify 仅唤醒单游戏队列',
    obj({
      gameId,
      action: z.enum(['check', 'status', 'notify']),
      issuedAt: int.positive(),
      signature: str.regex(/^[A-Za-z0-9+/]{86}==$/),
    }),
    obj({
      gameId,
      pending: bool,
      state: str,
      target: version.nullable(),
      updated: int.nullable(),
      detail: str,
    }),
    'publisher',
  ),
  'games/status': spec(
    '已发布游戏的运行状态与维护截止时间',
    obj({}),
    obj({ games: z.array(statusItem) }),
    'optional',
    'GET',
  ),
  state: spec('当前用户、目录、好友、房间和历史的统一快照', obj({}), lobby, 'optional', 'GET'),
  register: spec('注册并签发当前浏览器会话', obj({ ...auth, name }), ok, 'public'),
  login: spec('登录并替换本浏览器会话', obj(auth), ok, 'public'),
  logout: spec('注销本次或全部登录', obj({ all: bool.optional() })),
  'account/presence': spec('设置账号对外显示在线或离线', obj({ presence })),
  profile: spec('更新统一昵称与头像', obj({ name, avatar,photo:str.length(30976).regex(/^[A-Za-z0-9+/]+$/).nullable().optional() })),
  'friends/request': spec('通过账号、同房成员或当前对局席位申请好友', z.union([obj({ login: handle }),obj({roomId:id,userId:id}),tablePlayer])),
  'friends/accept': spec('接受好友申请', contact),
  'friends/remove': spec('解除好友或拒绝申请', contact),
  'matches/people':spec('宿主查看本局真人和好友状态',obj(session),obj({players:z.array(actor.extend({portrait:id.optional(),online:bool,status:z.enum(['none','self','incoming','outgoing','accepted'])}))})),
  'matches/time':spec('记录控制设备前台游玩时间',obj({...control,event:z.enum(['start','pulse','stop'])})),
  'account/time':spec('个人累计和分游戏时长（毫秒）',obj({}),obj({ms:int,games:z.array(obj({game:gameId,ms:int,sessions:int}))})),
  'rooms/create': {
    ...spec(
      '新建好友房，可预选游戏。Prefer 请求头可选取建房后的房间快照',
      obj({ ...move, game: choice.optional() }),
      obj({ roomId: id, code: str, room: room.optional() }),
    ),
    prefer: 'return=representation',
  },
  'rooms/apply': spec('凭房号或已确认好友申请加入', z.union([
    obj({ code: str.regex(/^[0-9]{6}$/), fromRoomId: id.optional() }),
    obj({ friendId: id, fromRoomId: id.optional() }),
  ])),
  'rooms/resume': spec('返回本人仍在进行的对局，恢复原席位与控制权', obj({ ...move, ...session }), obj({ controller: id })),
  'rooms/cancel': spec('撤回本人入房申请', obj({ ...roomId, expires: int })),
  'rooms/review': spec('处理入房申请', obj({ ...roomId, userId: id, allow: bool }), ok, 'host'),
  'rooms/invite': spec(
    '发送好友邀请或创建分享链接',
    obj({ ...roomId, target: id.optional(), uses: int.min(1).max(12).optional() }),
    invite,
  ),
  'invites/preview': spec(
    '预览有效邀请',
    ticket,
    obj({ roomId: id, code: str, sender: str, count: int, game: str.nullable(), expires: int }),
  ),
  'invites/accept': spec('兑换邀请进入或切换房间', z.union([obj({ ...move, inviteId: id }), obj({ ...move, token })])),
  'invites/revoke': spec('撤销或拒绝邀请', obj({ inviteId: id })),
  'rooms/select': spec(
    '保留真人座位并移除机器人，局中换游戏须确认当前局号',
    obj({ ...guarded, game: choice, abortMatchId: id.optional() }),
    ok,
    'host',
  ),
  'rooms/seat': roomEdit('选择空位或切换为旁观', obj({ ...guarded, seat: int.positive().nullable() }), seatChange),
  'rooms/bot': roomEdit('在指定空席加入或移除机器人', obj({ ...guarded, seat: int.min(1).max(12), add: bool }), botChange),
  'rooms/ready': spec('兼容旧版，入座自动就绪，此请求不改变状态', obj({ ...guarded, ready: bool })),
  'rooms/chat': roomEdit('发送同房短消息', obj({ ...roomId, text: trimmed(180) }), chatChange),
  'rooms/transfer': spec('转移房主', obj({ ...guarded, userId: id }), ok, 'host'),
  'rooms/leave': spec('退出房间，未结束的对局保留本人席位', obj(guarded)),
  'rooms/close': spec('解散等待室', obj(guarded), ok, 'host'),
  'rooms/start': {
    ...spec('创建对局，已入座房主可显式请求领取本席空闲控制权', obj(guarded), obj({ ...session, controller: id.optional() }), 'host'),
    prefer: 'nan-claim-if-free',
  },
  'matches/abort': spec('中止本房当前对局', obj(session), ok, 'host'),
  'matches/claim': spec(
    '取得本席控制权，自动进入仅可领取未被控制的座位',
    obj({ ...session, ifFree: z.literal(true).optional() }),
    obj({ controller: id.nullable() }),
  ),
  'matches/view': spec(
    '按访问者权限恢复个人视图',
    obj({ ...session, controller: id.nullable().optional() }),
    view,
  ),
  'matches/act': spec('提交局内动作，同命令 ID 幂等', cmd, commandAck, 'player'),
  'matches/receipt': spec('查询本人动作回执', obj({ ...session, commandId: id }), commandAck, 'player'),
  'saves/read': spec('读取本人当前游戏存档', obj({ ...session, slot }), save, 'player'),
  'saves/write': spec(
    '按修订号写入本人存档',
    obj({ ...control, slot, revision: int.nonnegative(), data: z.unknown() }),
    save,
    'player',
  ),
  'saves/list': spec(
    '列出本游戏的存档槽',
    obj(session),
    obj({ slots: z.array(obj({ slot, revision: int, updated: int })) }),
    'player',
  ),
  'saves/delete': spec(
    '按修订号删除本游戏的存档槽',
    obj({ ...control, slot, revision: int.positive() }),
    ok,
    'player',
  ),
}
export const errorBody = obj({ error: obj({ code: str, message: str, fields: z.array(str).optional() }) })
