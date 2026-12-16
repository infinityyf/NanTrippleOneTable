import { randomInt } from 'node:crypto'

// A command is synchronous. Only its already-consumed random prefix survives a pause.
// The pending choice is rebuilt from the unchanged table and the original action id.
let active
const pause = Symbol('reroll')
export function random(limit) {
  const session = active
  if (!session) return randomInt(limit)
  const i = session.cursor++
  if (i === session.trace.length) session.trace.push([limit, randomInt(limit)])
  if (session.trace[i][0] !== limit) throw Error('random replay mismatch')
  return session.trace[i][1]
}
export function chooseFaces(s, p, faces, why, bonus) {
  if (!active || !p || p.dead || !faces.length) return
  const rabbit = s.turn === p.seat && p.rabbit !== s.turnNo && p.bag.includes('rabbits_foot')
  const stone = p.bag.includes('lucky_stone')
  if (!rabbit && !stone) return
  const i = active.roll++
  const saved = active.choices[i]
  if (!saved) {
    active.offer = {
      type: 'reroll',
      seat: p.seat,
      title: why + ' · ' + faces.join(' / ') + (bonus ? '　+' + bonus : ''),
      faces,
      stone,
      rabbit,
      selected: [],
    }
    throw pause
  }
  for (const j of saved.indices) faces[j] = random(3)
  if (saved.kind === 'rabbit') p.rabbit = s.turnNo
  if (saved.kind === 'stone') p.bag.splice(p.bag.indexOf('lucky_stone'), 1)
  if (saved.kind) s.history.unshift(p.seat + ' 号使用' + (saved.kind === 'rabbit' ? '兔脚' : '幸运石') + '重掷')
}
export function execute(s, seat, id, run, resume) {
  if (!resume && !s.order.some((i) => s.people[i].bag.some((k) => k === 'lucky_stone' || k === 'rabbits_foot')))
    return run()
  const original = structuredClone(s)
  const tx = { seat, id, trace: [], choices: [], ...resume, cursor: 0, roll: 0 }
  if (active) throw Error('nested choice')
  active = tx
  try {
    run()
  } catch (e) {
    if (e !== pause) throw e
    for (const k of Object.keys(s)) delete s[k]
    Object.assign(s, original)
    s.queue.unshift({ ...tx.offer, command: { seat, id, trace: tx.trace, choices: tx.choices } })
  } finally {
    active = undefined
  }
}
export function offer(s, b, add, resume) {
  const choice = (label, fn, rank) => add(label, fn, '选择', { rank })
  function finish(kind, indices) {
    s.queue.shift()
    const tx = b.command
    tx.choices.push({ kind, indices })
    resume(tx)
  }
  choice('接受原点数', () => finish('', []), 20)
  if (b.rabbit)
    b.faces.forEach((v, i) =>
      choice('兔脚 · 重掷第 ' + (i + 1) + ' 枚（' + v + '）', () => finish('rabbit', [i]), v === 0 ? 62 : 0),
    )
  if (b.stone) {
    b.faces.forEach((v, i) => {
      const checked = b.selected.includes(i)
      choice(
        (checked ? '✓' : '○') + ' 幸运石 · 第 ' + (i + 1) + ' 枚（' + v + '）',
        () => {
          b.selected = checked ? b.selected.filter((j) => i !== j) : [...b.selected, i]
        },
        !checked && !v ? 43 : 0,
      )
    })
    if (b.selected.length)
      choice('弃幸运石，重掷 ' + b.selected.length + ' 枚', () => finish('stone', b.selected), 40)
  }
}
