import { randomInt } from 'node:crypto'
import { bestMove } from './master.js'
import { z } from 'zod'
import { ensure } from './runtime.js'

const axes=[[1,0],[0,1],[1,1],[1,-1]]
const inside=(x,y)=>x>=0&&x<15&&y>=0&&y<15
const coord = z.int().min(0).max(14)
const position = z.int().min(0).max(224)
const side = z.int().positive()
const kind = z.enum(['undo', 'draw', 'switch', 'shuffle'])
const message = z.string().trim().min(1).max(120).regex(/^[^\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+$/)

function finish(s, winner, reason) {
  s.offer = null
  s.winner = winner
  s.reason = reason
  return { scores: s.roster.map(p => Number(p === winner)) }
}

function winningLine(board, x, y, seat) {
  for (const [dx, dy] of axes) {
    const line = [y * 15 + x]
    for (const sign of [-1, 1]) {
      for (let k = sign; inside(x + k * dx, y + k * dy); k += sign) {
        const i = (y + k * dy) * 15 + x + k * dx
        if (board[i] !== seat) break
        if (sign < 0) line.unshift(i)
        else line.push(i)
      }
    }
    if (line.length >= 5) return line
  }
  return []
}

function place(s, seat, { x, y }) {
  ensure(!s.chooser, 'PICK_COLOR', '请先选择执子颜色')
  ensure(!s.offer, 'NEGOTIATING', '请先处理桌上的请求')
  ensure(s.turn === seat, 'OUT_OF_TURN', '请等待对手落子')
  const index = y * 15 + x
  ensure(!s.board[index], 'OCCUPIED', '此处已有棋子')
  s.locked = true
  s.board[index] = seat
  s.moves.push(index)
  s.last = [x, y]
  s.turn = s.seats.find(p => p !== seat)
  s.line = winningLine(s.board, x, y, seat)
  if (s.line.length) return finish(s, seat, 'five')
  if (s.moves.length === 225) return finish(s, 0, 'full')
  return {}
}

function startColors(s, black) {
  if (black !== s.seats[0]) {
    s.seats.reverse()
    s.requests.reverse()
  }
  s.turn = s.seats[0]
  s.chooser = null
  s.locked = true
  return {}
}

function negotiate(s, seat, action) {
  if (action.type === 'offer') {
    ensure(!s.offer, 'BUSY', '已有请求待处理')
    const count = action.kind === 'undo' ? (s.turn === seat ? 2 : 1) : 0
    ensure(s.moves.length >= count, 'NO_MOVE', '你还没有落子')
    const i = s.seats.indexOf(seat)
    ensure(!s.chooser, 'PICK_COLOR', '请先选择执子颜色')
    if (['switch', 'shuffle'].includes(action.kind)) {
      ensure(!s.locked && !s.bots.length && !s.asked.includes(seat), 'LOCKED', '本局已确定先后手或已发起过选边')
      s.asked.push(seat)
    } else {
      ensure(s.requests[i] > 0, 'LIMIT', '本局请求次数已用完')
      s.requests[i]--
    }
    s.offer = { seat, kind: action.kind, count }
    return {}
  }
  const offer = s.offer
  ensure(offer, 'NO_OFFER', '请求已失效')
  ensure(action.type === 'cancel' ? offer.seat === seat : offer.seat !== seat,
    'WRONG_SEAT', '请由相应玩家处理请求')
  s.offer = null
  if (action.type === 'cancel' || !action.accept) return {}
  if (offer.kind === 'switch') return startColors(s, s.seats[1])
  if (offer.kind === 'shuffle') return startColors(s, s.seats[randomInt(2)])
  if (offer.kind === 'draw') return finish(s, 0, 'agreed')
  for (let n = 0; n < offer.count; n++) s.board[s.moves.pop()] = 0
  const last = s.moves.at(-1)
  s.last = last === undefined ? null : [last % 15, Math.floor(last / 15)]
  s.turn = offer.seat
  return {}
}

export default {
  min: 2, max: 2,
  bot(view, seat) {
    if (view.winner !== null || !view.seats.includes(seat)) return null
    if (view.offer) return view.offer.seat === seat ? null : { type: 'answer', accept: view.offer.kind === 'undo' }
    if (view.chooser || view.turn !== seat) return null
    const pos = bestMove(view.board, seat)
    return pos < 0 ? null : { type: 'place', x: pos % 15, y: Math.floor(pos / 15) }
  },
  action: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('color'), color: z.enum(['black', 'white', 'random']) }),
    z.strictObject({ type: z.literal('place'), x: coord, y: coord }),
    z.strictObject({ type: z.literal('offer'), kind }),
    z.strictObject({ type: z.literal('answer'), accept: z.boolean() }),
    z.strictObject({ type: z.literal('cancel') }),
    z.strictObject({ type: z.literal('resign') }),
    z.strictObject({ type: z.literal('chat'), text: message }),
  ]),
  view: z.strictObject({
    seats: z.array(side).length(2), turn: side,
    chooser: side.nullable(), locked: z.boolean(), asked: z.array(side).max(2),
    board: z.array(z.int()).length(225), last: z.tuple([coord, coord]).nullable(),
    winner: z.int().nullable(), reason: z.enum(['five', 'full', 'resign', 'agreed']).nullable(),
    line: z.array(position).max(15), moves: z.array(position).max(225),
    offer: z.strictObject({ seat: side, kind, count: z.int().min(0).max(2) }).nullable(),
    requests: z.array(z.int()).length(2),
    chat: z.array(z.strictObject({ seat: side, text: message, id: side })).max(30),
  }),
  setup: ({ seats, bots = [] }) => ({
    seats, roster: seats.slice(), bots, locked: false, asked: [],
    chooser: bots.length === 1 ? seats.find(p => !bots.includes(p)) : null, turn: seats[0], board: Array(225).fill(0), last: null, winner: null,
    reason: null, moves: [], line: [], offer: null, requests: [3, 3], chat: [],
  }),
  project: ({ bots, roster, ...publicState }) => publicState,
  reduce(s, { seat, action }) {
    ensure(s.seats.includes(seat), 'WRONG_SEAT', '旁观者不能操作')
    ensure(s.winner === null, 'FINISHED', '本局已结束')
    if (action.type === 'color') {
      ensure(!s.locked && s.chooser === seat, 'LOCKED', '仅人机局的真人可在开局选边')
      const black = action.color === 'random' ? s.seats[randomInt(2)] :
        action.color === 'black' ? seat : s.bots[0]
      return startColors(s, black)
    }
    if (action.type === 'place') return place(s, seat, action)
    if (action.type === 'resign') return finish(s, s.seats.find(p => p !== seat), 'resign')
    if (action.type === 'chat') {
      ensure(!s.bots.includes(seat), 'MUTED', 'AI 不能发言')
      s.chat.push({ seat, text: action.text, id: (s.chat.at(-1)?.id ?? 0) + 1 })
      if (s.chat.length > 30) s.chat.shift()
      return {}
    }
    return negotiate(s, seat, action)
  },
}
