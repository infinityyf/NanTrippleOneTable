import { kinds, items, block } from './world.js'
const round = (n) => Math.round(n * 1000) / 1000
const pairs = (o) => Object.entries(o).map(([k, v]) => [Number(k), v])

// A match places at most 4 * 12 objects. Five URL-safe characters encode
// kind (6), x (6), y (5), rotation (2), owner (5), id (6).
const digits = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
export function board(blocks) {
  let key = ''
  for (const b of blocks) {
    key +=
      digits[items[b.k].index] +
      digits[b.x] +
      digits[b.y | ((b.r & 1) << 5)] +
      digits[b.owner | ((b.r >> 1) << 5)] +
      digits[b.id]
  }
  return key
}
function decode(key) {
  const list = []
  for (let i = 0; i < key.length; i += 5) {
    const y = digits.indexOf(key[i + 2]),
      owner = digits.indexOf(key[i + 3])
    list.push(
      block(
        kinds[digits.indexOf(key[i])],
        digits.indexOf(key[i + 1]),
        y & 31,
        (y >> 5) | ((owner >> 5) << 1),
        owner & 31,
        digits.indexOf(key[i + 4]),
      ),
    )
  }
  return list
}
export function pack(s) {
  const result = s.phase === 'score' || s.phase === 'end'
  const race = s.phase === 'run' || result
  return {
    phase: s.phase,
    epoch: s.epoch,
    tick: s.tick,
    meta: [
      s.age,
      s.limit,
      s.time,
      s.slow,
      s.round,
      s.pass,
      s.map,
      s.mode,
      s.target,
      s.rounds,
      s.gravity,
      s.jumps,
      s.seconds,
      +s.sudden,
    ],
    after: s.after,
    label: s.label,
    winners: s.winners,
    box: s.phase === 'draft' || s.phase === 'build' ? s.box.map((k) => items[k].index) : [],
    blast: s.blast,
    blocks: board(s.blocks),
    fx: pairs(s.fx),
    damage: pairs(s.damage),
    bees: s.bees.map((a) => a.map(round)),
    shots: s.shots.map((a) => [round(a[0]), round(a[1]), round(a[2]), round(a[3]), a[4], a[5], a[6]]),
    players: s.players.map((p) => {
      const data = [p.seat, p.skin, p.score, p.pick, +p.placed, +p.ready, p.hand, +p.bot, p.vote]
      if (race)
        data.push(
          round(p.x),
          round(p.y),
          round(p.vx),
          round(p.vy),
          p.h,
          p.dir,
          p.ground,
          p.grace,
          p.stick,
          p.wall,
          p.buffer,
          p.lock,
          p.cool,
          p.keys,
          p.prev,
          +p.jet,
          p.cannon,
          p.aim ?? 0,
          p.dead,
          p.killer,
          p.finish,
          +p.out,
          p.seq,
          p.extra ?? 0,
          p.coins.length,
          p.wallId ?? 0,
        )
      return data
    }),
    reasons: s.phase === 'build' || s.phase === 'draft' ? s.players.map((p) => p.reason) : [],
    earnings: result ? s.players.map((p) => p.earn) : [],
  }
}
export function unpack(s, previous) {
  const [age, limit, time, slow, round, pass, map, mode, target, rounds, gravity, jumps, seconds, sudden] =
    s.meta
  return {
    phase: s.phase,
    epoch: s.epoch,
    tick: s.tick,
    age,
    limit,
    time,
    slow,
    round,
    pass,
    map,
    mode,
    target,
    rounds,
    gravity,
    jumps,
    seconds,
    sudden: !!sudden,
    after: s.after,
    label: s.label,
    winners: s.winners,
    blast: s.blast,
    bees: s.bees,
    shots: s.shots,
    board: s.blocks,
    blocks: previous?.board === s.blocks ? previous.blocks : decode(s.blocks),
    box: s.box.map((k) => kinds[k]),
    fx: Object.fromEntries(s.fx),
    damage: Object.fromEntries(s.damage),
    players: s.players.map((row, i) => {
      const [
        seat,
        skin,
        score,
        pick,
        placed,
        ready,
        hand,
        bot,
        vote,
        x,
        y,
        vx,
        vy,
        h,
        dir,
        ground,
        grace,
        stick,
        wall,
        buffer,
        lock,
        cool,
        keys,
        prev,
        jet,
        cannon,
        aim,
        dead,
        killer,
        finish,
        out,
        seq,
        extra,
        gold,
        wallId,
      ] = row
      return {
        seat,
        skin,
        score,
        pick,
        placed: !!placed,
        ready: !!ready,
        hand,
        bot: !!bot,
        vote,
        reason: s.reasons[i] ?? '',
        earn: s.earnings[i] ?? [],
        x,
        y,
        vx,
        vy,
        h,
        dir,
        ground,
        grace,
        stick,
        wall,
        buffer,
        lock,
        cool,
        keys,
        prev,
        jet,
        cannon,
        aim,
        dead,
        killer,
        finish,
        out,
        seq,
        extra,
        gold,
        wallId,
        coins: [],
      }
    }),
  }
}
