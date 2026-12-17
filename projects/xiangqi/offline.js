import { mount } from './ui.js'
import { create, apply } from './match.js'
import { choose } from './bot.js'

let state,
  game = 0,
  revision = 0,
  timer
let opts = { mode: 0, side: 0, depth: 2 }
const botTurn = () => !opts.mode && state.turn !== opts.side && !state.result
const room = mount({
  options: () => ({ ...opts }),
  start,
  undo() {
    clearTimeout(timer)
    // Return to the previous human decision, preserving messages.
    const n = state.history.length - (opts.mode || state.turn !== opts.side ? 1 : 2)
    if (n < 0) return
    const old = state
    state = create()
    for (const move of old.history.slice(0, n))
      apply(state, state.seats[state.turn], { type: 'move', ...move })
    state.messages = old.messages
    publish()
  },
  act(action) {
    const seat = state.seats[opts.mode ? state.turn : opts.side]
    apply(state, seat, action)
    publish()
    if (action.type === 'move') schedule()
  },
})
function start(next) {
  clearTimeout(timer)
  game++
  opts = next
  state = create()
  publish()
  schedule()
}
function publish() {
  const players = state.seats.map((seat, i) => ({
    seat,
    name: opts.mode ? '棋手' + (i + 1) : i === opts.side ? '我' : '电脑',
    bot: !opts.mode && i !== opts.side,
  }))
  room.update({
    matchId: String(game),
    window: ++revision,
    players,
    me: players[opts.mode ? state.turn : opts.side],
    canAct: !state.result,
    status: state.result ? 'finished' : 'active',
    data: structuredClone(state),
  })
}
function schedule() {
  if (!botTurn()) return
  timer = setTimeout(() => {
    if (!botTurn()) return
    apply(state, state.seats[state.turn], choose(state, opts.depth))
    publish()
  }, 540)
}
start(opts)
